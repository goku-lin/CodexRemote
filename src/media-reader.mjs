import {mkdir,open,readdir,readFile,rename,stat,unlink,utimes,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {localFilePath} from './local-file-path.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {decodeImage,imageMime,MAX_IMAGE_BYTES} from './media.mjs';
import {mediaKind,mediaName} from '../public/media-types.js';

export const MEDIA_CHUNK_BYTES=256 * 1024;
export const DIRECT_RANGE_BYTES=4 * 1024 * 1024;
const MAX_MEDIA_BYTES=512 * 1024 * 1024;
const FASTSTART_BYPASS_BYTES=3 * 1024 * 1024;
const DISK_CACHE_NAME_RE=/^[a-f0-9]{64}-[a-z0-9_-]+\.(?:webp|mp4)$/;

function mimeFor(bytes,ref) {
  const image=imageMime(bytes);if(image)return image;
  if(bytes.subarray(0,3).toString()==='ID3' || bytes[0]===0xff && (bytes[1]&0xe0)===0xe0)return 'audio/mpeg';
  if(bytes.subarray(0,4).toString()==='RIFF' && bytes.subarray(8,12).toString()==='WAVE')return 'audio/wav';
  if(bytes.subarray(0,4).toString()==='OggS')return 'audio/ogg';
  if(bytes.subarray(4,8).toString()==='ftyp')return mediaKind(ref)==='audio' ? 'audio/mp4' : 'video/mp4';
  if(bytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))return 'video/webm';
  throw new Error('不支持该附件的文件格式。');
}

export async function hasFastStartMoov(file) {
  const handle=await open(file,'r');
  try {
    const info=await handle.stat();
    const len=Math.min(128 * 1024,info.size);
    const buf=Buffer.alloc(len);
    const {bytesRead}=await handle.read(buf,0,len,0);
    const slice=buf.subarray(0,bytesRead);
    let offset=0;
    while(offset+8<=slice.length) {
      const size=slice.readUInt32BE(offset);
      const type=slice.subarray(offset+4,offset+8).toString('latin1');
      if(type==='moov')return true;
      if(type==='mdat')return false;
      let boxSize=size;
      if(size===1) {
        if(offset+16>slice.length)break;
        boxSize=Number(slice.readBigUInt64BE(offset+8));
      } else if(size===0) {
        break;
      }
      if(!Number.isFinite(boxSize) || boxSize<8 || offset+boxSize>slice.length)break;
      offset+=boxSize;
    }
    return false;
  } finally {
    await handle.close();
  }
}

export class MediaReader {
  constructor({
    thumbnail=makeThumbnail,
    videoPoster=makeVideoPoster,
    videoStream=makeVideoStream,
    maxEntries=256,
    maxBytes=48 * 1024 * 1024,
    maxConcurrentPreviews=2,
    maxConcurrentStreams=2,
    cacheDir=null,
    diskCacheMaxBytes=256 * 1024 * 1024,
    diskCacheMaxFiles=1200,
  }={}) {
    Object.assign(this,{
      thumbnail,
      videoPoster,
      videoStream,
      maxEntries,
      maxBytes,
      maxConcurrentPreviews,
      maxConcurrentStreams,
      cacheDir,
      diskCacheMaxBytes,
      diskCacheMaxFiles,
    });
    this.previews=new Map();
    this.pending=new Map();
    this.pendingStreams=new Map();
    this.bytes=0;
    this.activePreviews=0;
    this.previewQueue=[];
    this.activeStreams=0;
    this.streamQueue=[];
    this.lastPruneAt=0;
  }

  diskPath(name) {
    if(!this.cacheDir || !DISK_CACHE_NAME_RE.test(name))return null;
    return path.join(this.cacheDir,name);
  }

  async readDiskBytes(name) {
    const target=this.diskPath(name);
    if(!target)return null;
    try {
      const data=await readFile(target);
      if(!data.length)return null;
      const now=new Date();
      utimes(target,now,now).catch(()=>{});
      return data;
    } catch {
      return null;
    }
  }

  async writeDiskBytes(name,bytes) {
    const target=this.diskPath(name);
    if(!target || !bytes?.length)return;
    const tmp=`${target}.${randomUUID()}.tmp`;
    try {
      await mkdir(this.cacheDir,{recursive:true});
      await writeFile(tmp,bytes);
      await rename(tmp,target);
      this.schedulePruneDiskCache();
    } catch {
      await unlink(tmp).catch(()=>{});
    }
  }

  schedulePruneDiskCache() {
    if(!this.cacheDir)return;
    const now=Date.now();
    if(now-this.lastPruneAt<30_000)return;
    this.lastPruneAt=now;
    void (async()=>{
      try {
        const names=await readdir(this.cacheDir);
        const files=[];
        let totalBytes=0;
        for(const name of names) {
          if(name.endsWith('.tmp'))continue;
          const full=path.join(this.cacheDir,name);
          try {
            const st=await stat(full);
            if(!st.isFile())continue;
            files.push({full,size:st.size,mtimeMs:st.mtimeMs});
            totalBytes+=st.size;
          } catch {}
        }
        if(totalBytes<=this.diskCacheMaxBytes && files.length<=this.diskCacheMaxFiles)return;
        files.sort((a,b)=>a.mtimeMs-b.mtimeMs);
        let count=files.length;
        for(const item of files) {
          if(totalBytes<=this.diskCacheMaxBytes && count<=this.diskCacheMaxFiles)break;
          await unlink(item.full).catch(()=>{});
          totalBytes-=item.size;
          count--;
        }
      } catch {}
    })();
  }

  async info(source,cwd,ref) {
    if(source.dataUrl) {
      const {bytes,mime}=decodeImage(source.dataUrl);
      return {size:bytes.length,mime,name:mediaName(ref),version:createHash('sha256').update(bytes).digest('hex'),bytes};
    }
    if(!source.path)throw new Error('附件不存在。');
    const file=localFilePath(source.path,cwd);
    const entry=await stat(file);
    if(!entry.isFile() || !entry.size || entry.size>MAX_MEDIA_BYTES)throw new Error('附件为空或超过 512 MB。');
    const handle=await open(file,'r');let header;
    try{header=Buffer.alloc(Math.min(64,entry.size));await handle.read(header,0,header.length,0);}finally{await handle.close();}
    const mime=mimeFor(header,ref);
    if(mime.startsWith('image/') && entry.size>MAX_IMAGE_BYTES)throw new Error('图片超过 10 MB。');
    return {file,size:entry.size,mime,name:mediaName(ref),version:createHash('sha256').update(file+':'+entry.size+':'+entry.mtimeMs+':'+entry.ctimeMs).digest('hex')};
  }

  cachePreviewInMemory(key,bytes) {
    if(this.previews.has(key)) {
      this.bytes-=this.previews.get(key).length;
      this.previews.delete(key);
    }
    this.previews.set(key,bytes);
    this.bytes+=bytes.length;
    while(this.previews.size>this.maxEntries || this.bytes>this.maxBytes) {
      const oldest=this.previews.keys().next().value;
      this.bytes-=this.previews.get(oldest).length;
      this.previews.delete(oldest);
    }
  }

  async readPreviewBytes(source,cwd,ref,{variant='sm',version}={}) {
    const safeVariant=variant==='lg' ? 'lg' : 'sm';
    const info=await this.info(source,cwd,ref);
    if(version && version!==info.version)throw new Error('附件已更新，请重新打开。');
    if(!info.mime.startsWith('image/') && !info.mime.startsWith('video/'))throw new Error('该附件不支持小图预览。');
    const {bytes:embedded,file,...metadata}=info;
    const key=`${info.version}:${safeVariant}`;
    const diskName=`${info.version}-${safeVariant}.webp`;
    let preview=this.previews.get(key);
    if(preview) {
      this.previews.delete(key);
      this.previews.set(key,preview);
    } else {
      if(!this.pending.has(key)) {
        if(this.pending.size>=64)throw new Error('预览生成中，请稍后重试。');
        const job=(async()=>{
          const cached=await this.readDiskBytes(diskName);
          if(cached && cached.length<=2*1024*1024 && imageMime(cached)==='image/webp') {
            this.cachePreviewInMemory(key,cached);
            return cached;
          }
          if(this.activePreviews>=this.maxConcurrentPreviews)await new Promise(resolve=>this.previewQueue.push(resolve));
          else this.activePreviews++;
          try {
            let bytes;
            if(info.mime.startsWith('video/')) {
              bytes=await this.videoPoster(file,{variant:safeVariant});
            } else if(this.thumbnail===makeThumbnail && file && !embedded) {
              bytes=await makeThumbnail({file,variant:safeVariant});
            } else {
              const image=embedded || await this.readBytes(file,0,info.size);
              bytes=await this.thumbnail(image,{variant:safeVariant});
            }
            if(imageMime(bytes)!=='image/webp' || bytes.length>2*1024*1024)throw new Error('预览图片无效。');
            this.cachePreviewInMemory(key,bytes);
            this.writeDiskBytes(diskName,bytes).catch(()=>{});
            return bytes;
          } finally {
            const next=this.previewQueue.shift();if(next)next();else this.activePreviews--;
          }
        })();
        this.pending.set(key,job);
        job.finally(()=>this.pending.delete(key)).catch(()=>{});
      }
      preview=await this.pending.get(key);
    }
    return {metadata,bytes:preview,variant:safeVariant};
  }

  async prepareVideoStream(source,cwd,ref,{version}={}) {
    const info=await this.info(source,cwd,ref);
    if(version && version!==info.version)throw new Error('附件已更新，请重新打开。');
    if(!info.mime.startsWith('video/') || !info.file)throw new Error('该附件不支持视频流。');
    if(info.mime==='video/mp4' && info.size<=FASTSTART_BYPASS_BYTES && await hasFastStartMoov(info.file)) {
      return {file:info.file,size:info.size,mime:'video/mp4',version:info.version,name:info.name,transcoded:false};
    }
    if(!this.cacheDir) {
      return {file:info.file,size:info.size,mime:info.mime,version:info.version,name:info.name,transcoded:false};
    }
    const diskName=`${info.version}-stream.mp4`;
    const outPath=this.diskPath(diskName);
    if(!outPath) {
      return {file:info.file,size:info.size,mime:info.mime,version:info.version,name:info.name,transcoded:false};
    }
    try {
      const st=await stat(outPath);
      if(st.isFile() && st.size>0) {
        const now=new Date();
        utimes(outPath,now,now).catch(()=>{});
        return {file:outPath,size:st.size,mime:'video/mp4',version:info.version,name:info.name,transcoded:true};
      }
    } catch {}
    if(!this.pendingStreams.has(info.version)) {
      const job=(async()=>{
        if(this.activeStreams>=this.maxConcurrentStreams)await new Promise(resolve=>this.streamQueue.push(resolve));
        else this.activeStreams++;
        const tmpPath=`${outPath}.${randomUUID()}.tmp`;
        try {
          try {
            const existing=await stat(outPath);
            if(existing.isFile() && existing.size>0) {
              return {file:outPath,size:existing.size,mime:'video/mp4',version:info.version,name:info.name,transcoded:true};
            }
          } catch {}
          await mkdir(this.cacheDir,{recursive:true});
          await this.videoStream(info.file,tmpPath);
          await rename(tmpPath,outPath);
          this.schedulePruneDiskCache();
          const st=await stat(outPath);
          if(!st.isFile() || !st.size)throw new Error('empty transcoded video');
          return {file:outPath,size:st.size,mime:'video/mp4',version:info.version,name:info.name,transcoded:true};
        } catch {
          await unlink(tmpPath).catch(()=>{});
          return {file:info.file,size:info.size,mime:info.mime,version:info.version,name:info.name,transcoded:false};
        } finally {
          const next=this.streamQueue.shift();if(next)next();else this.activeStreams--;
        }
      })();
      this.pendingStreams.set(info.version,job);
      job.finally(()=>this.pendingStreams.delete(info.version)).catch(()=>{});
    }
    return this.pendingStreams.get(info.version);
  }

  async read(source,cwd,ref,{action='info',offset=0,length=MEDIA_CHUNK_BYTES,version,variant='sm',stream=false}={}) {
    const info=await this.info(source,cwd,ref);
    if(version && version!==info.version)throw new Error('附件已更新，请重新打开。');
    const {bytes:embedded,file,...metadata}=info;
    if(action==='preview') {
      const {metadata:previewMeta,bytes:preview}=await this.readPreviewBytes(source,cwd,ref,{variant,version});
      return {...previewMeta,mime:'image/webp',size:preview.length,body:preview.toString('base64')};
    }
    if(stream && info.mime.startsWith('video/') && file) {
      const target=await this.prepareVideoStream(source,cwd,ref,{version:info.version});
      if(action==='info')return {...metadata,mime:target.mime,size:target.size,transcoded:target.transcoded};
      if(action!=='read' || !Number.isSafeInteger(offset) || offset<0 || offset>=target.size || !Number.isSafeInteger(length) || length<1 || length>MEDIA_CHUNK_BYTES)throw new Error('附件读取范围无效。');
      const size=Math.min(length,target.size-offset);
      const bytes=await this.readBytes(target.file,offset,size);
      if(bytes.length!==size)throw new Error('附件已更新，请重新打开。');
      return {...metadata,mime:target.mime,size:target.size,transcoded:target.transcoded,offset,body:bytes.toString('base64')};
    }
    if(action==='info')return metadata;
    if(action!=='read' || !Number.isSafeInteger(offset) || offset<0 || offset>=info.size || !Number.isSafeInteger(length) || length<1 || length>MEDIA_CHUNK_BYTES)throw new Error('附件读取范围无效。');
    const size=Math.min(length,info.size-offset);
    const bytes=embedded ? embedded.subarray(offset,offset+size) : await this.readBytes(file,offset,size);
    if(bytes.length!==size)throw new Error('附件已更新，请重新打开。');
    return {...metadata,offset,body:bytes.toString('base64')};
  }

  async readBytes(file,offset,length) {
    const handle=await open(file,'r');
    try{const bytes=Buffer.alloc(length);let read=0;while(read<length){const result=await handle.read(bytes,read,length-read,offset+read);if(!result.bytesRead)break;read+=result.bytesRead;}return bytes.subarray(0,read);}
    finally{await handle.close();}
  }
}

export function makeThumbnail(input,{variant='sm'}={}) {
  const isFileObj=Boolean(input && typeof input==='object' && typeof input.file==='string');
  const resolvedVariant=isFileObj ? (input.variant==='lg' ? 'lg' : 'sm') : (variant==='lg' ? 'lg' : 'sm');
  const maxDim=resolvedVariant==='lg' ? 1600 : 480;
  const quality=resolvedVariant==='lg' ? '82' : '62';
  const vf=`scale=w='min(${maxDim},iw)':h='min(${maxDim},ih)':force_original_aspect_ratio=decrease`;
  const args=isFileObj
    ? ['-hide_banner','-loglevel','error','-nostdin','-i',input.file,'-frames:v','1','-vf',vf,'-c:v','libwebp','-quality',quality,'-f','webp','pipe:1']
    : ['-hide_banner','-loglevel','error','-nostdin','-i','pipe:0','-frames:v','1','-vf',vf,'-c:v','libwebp','-quality',quality,'-f','webp','pipe:1'];
  return new Promise((resolve,reject)=>{
    const child=spawn(process.env.CODEX_RELAY_FFMPEG || 'ffmpeg',args,{windowsHide:true,stdio:[isFileObj?'ignore':'pipe','pipe','pipe']});
    const chunks=[];let size=0,failed=false;
    const fail=error=>{if(failed)return;failed=true;clearTimeout(timer);child.kill();reject(error);};
    const timer=setTimeout(()=>fail(new Error('预览生成超时，请重试或打开原图。')),12000);
    child.on('error',()=>fail(new Error('图片预览需要 FFmpeg；可使用“原图”。')));
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024)fail(new Error('预览图片过大。'));else chunks.push(chunk);});
    child.stderr.resume();
    if(!isFileObj)child.stdin.on('error',()=>{});
    child.on('close',code=>{clearTimeout(timer);if(failed)return;if(code!==0)reject(new Error('无法生成预览，可重试或打开原图。'));else resolve(Buffer.concat(chunks));});
    if(!isFileObj)child.stdin.end(input);
  });
}

function runVideoPosterAttempt(file,vf,seek) {
  const args=['-hide_banner','-loglevel','error','-nostdin',...(seek?['-ss',seek]:[]),'-i',file,'-frames:v','1','-vf',vf,'-c:v','libwebp','-quality','65','-f','webp','pipe:1'];
  return new Promise((resolve,reject)=>{
    const child=spawn(process.env.CODEX_RELAY_FFMPEG || 'ffmpeg',args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const chunks=[];let size=0,failed=false;
    const fail=error=>{if(failed)return;failed=true;clearTimeout(timer);child.kill();reject(error);};
    const timer=setTimeout(()=>fail(new Error('视频封面生成超时。')),12000);
    child.on('error',()=>fail(new Error('视频封面需要 FFmpeg。')));
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024)fail(new Error('视频封面过大。'));else chunks.push(chunk);});
    child.stderr.resume();
    child.on('close',code=>{clearTimeout(timer);if(failed)return;if(code!==0)reject(new Error('无法生成视频封面。'));else resolve(Buffer.concat(chunks));});
  });
}

export async function makeVideoPoster(file,{variant='sm'}={}) {
  const maxDim=variant==='lg' ? 1280 : 640;
  const vf=`scale=w='min(${maxDim},iw)':h='min(${maxDim},ih)':force_original_aspect_ratio=decrease`;
  try {
    const out=await runVideoPosterAttempt(file,vf,'0.2');
    if(out.length && imageMime(out)==='image/webp')return out;
  } catch {}
  return runVideoPosterAttempt(file,vf,'');
}

export function makeVideoStream(inputFile,outputFile) {
  const args=[
    '-hide_banner','-loglevel','error','-nostdin','-y',
    '-i',inputFile,
    '-map','0:v:0','-map','0:a:0?',
    '-vf',"scale='min(1280,trunc(iw/2)*2)':-2",
    '-c:v','libx264','-preset','veryfast','-crf','26','-pix_fmt','yuv420p',
    '-c:a','aac','-b:a','96k','-ac','2',
    '-movflags','+faststart',
    '-f','mp4',
    outputFile,
  ];
  return new Promise((resolve,reject)=>{
    const child=spawn(process.env.CODEX_RELAY_FFMPEG || 'ffmpeg',args,{windowsHide:true,stdio:['ignore','ignore','pipe']});
    let stderr='',failed=false;
    const fail=error=>{if(failed)return;failed=true;clearTimeout(timer);child.kill();unlink(outputFile).catch(()=>{});reject(error);};
    const timer=setTimeout(()=>fail(new Error('视频转码超时。')),60_000);
    child.on('error',()=>fail(new Error('视频转码需要 FFmpeg。')));
    child.stderr.on('data',chunk=>{if(stderr.length<2000)stderr+=String(chunk);});
    child.on('close',code=>{
      clearTimeout(timer);
      if(failed)return;
      if(code!==0){unlink(outputFile).catch(()=>{});reject(new Error(stderr.trim() || '视频转码失败。'));}
      else resolve(outputFile);
    });
  });
}
