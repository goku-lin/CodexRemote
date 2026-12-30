// Image drafts stay on this device until Send is pressed. IndexedDB holds the
// original Blob so large images do not exhaust localStorage's text quota.
export class LocalImages {
  constructor(factory=typeof indexedDB==='undefined' ? null : indexedDB, {isDisabled=()=>false}={}){this.factory=factory;this.isDisabled=isDisabled;}
  async database(){
    if(!this.factory)return null;
    this.opening ||= new Promise(resolve=>{
      const request=this.factory.open('codex-relay-image-drafts',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('images');
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve(null);
      request.onblocked=()=>resolve(null);
    });
    return this.opening;
  }
  async request(mode,operation){
    try{
      const db=await this.database();if(!db)return;
      return await new Promise(resolve=>{
        const transaction=db.transaction('images',mode),request=operation(transaction.objectStore('images'));
        transaction.oncomplete=()=>resolve(request.result);transaction.onerror=transaction.onabort=()=>resolve(undefined);
      });
    }catch{/* keep the selected file in memory if browser storage is unavailable */}
  }
  put(id,file){if(this.isDisabled?.())return Promise.resolve();return this.request('readwrite',store=>store.put(file,id));}
  get(id){return this.request('readonly',store=>store.get(id));}
  delete(id){return this.request('readwrite',store=>store.delete(id));}
  async clearAll(){
    try{
      const opening=this.opening;this.opening=null;
      if(opening){const db=await opening.catch(()=>null);if(db){await new Promise(resolve=>{try{const tx=db.transaction('images','readwrite');tx.objectStore('images').clear();tx.oncomplete=tx.onerror=tx.onabort=()=>resolve();}catch{resolve();}});try{db.close();}catch{}}}
      if(this.factory?.deleteDatabase){
        await Promise.race([
          new Promise(resolve=>{try{const req=this.factory.deleteDatabase('codex-relay-image-drafts');req.onsuccess=req.onerror=req.onblocked=()=>resolve();}catch{resolve();}}),
          new Promise(resolve=>setTimeout(resolve,1200))
        ]);
      }
    }catch{/* ignore cleanup errors */}
  }
}
