import os from 'node:os';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {normalizePermissionFromPolicy} from './relay-options.mjs';

const require = createRequire(import.meta.url);
let sqliteModule = undefined;
function loadDatabaseSync() {
  if (sqliteModule !== undefined) return sqliteModule;
  try { sqliteModule = require('node:sqlite').DatabaseSync || null; }
  catch { sqliteModule = null; }
  return sqliteModule;
}

const normalized=value=>String(value || '').replaceAll('\\','/').replace(/\/+$/,'').toLowerCase();

// Desktop keeps project membership separately from the historical thread cwd.
// Read only project fields; never rewrite Desktop state or an execution cwd.
export function attachDesktopProjects(threads,state) {
  const projects=new Map(Object.values(state?.['local-projects'] || {}).filter(p=>p?.id && typeof p.name==='string' && p.rootPaths?.some(root=>typeof root==='string' && root)).map(p=>[p.id,p]));
  const groups=new Map(),projectsById=new Map();
  for(const project of projects.values()) {
    const roots=project.rootPaths.filter(root=>typeof root==='string' && root);
    const key=JSON.stringify([project.name,normalized(roots[0]),[...new Set(roots.map(normalized))].sort()]);
    let group=groups.get(key);
    if(!group){group={id:project.id,name:project.name,cwd:roots[0]};groups.set(key,group);}
    else (group.aliases ||= []).push(project.id);
    projectsById.set(project.id,group);
  }
  const assignments=state?.['thread-project-assignments'] || {};
  const hosts=state?.['thread-project-membership-host-ids'] || {};
  const projectless=new Set(state?.['projectless-thread-ids'] || []);
  return threads.map(thread=>{
    if(!thread?.id || projectless.has(thread.id) || hosts[thread.id] && hosts[thread.id]!=='local')return thread;
    const assignment=assignments[thread.id];
    let project=assignment?.projectKind==='local' ? projectsById.get(assignment.projectId) : null;
    // An explicit assignment (including a deleted project) takes precedence.
    if(!assignment){
      const cwd=normalized(thread.cwd);
      const candidates=new Set([...projects.values()].filter(p=>p.rootPaths.some(root=>normalized(root)===cwd)).map(p=>projectsById.get(p.id)));
      if(candidates.size===1)[project]=candidates;
    }
    return project ? {...thread,relayProject:project} : thread;
  });
}

export async function readDesktopProjects(threads,home=process.env.CODEX_HOME || path.join(os.homedir(),'.codex')) {
  try{return attachDesktopProjects(threads,JSON.parse((await readFile(path.join(home,'.codex-global-state.json'),'utf8')).replace(/^\ufeff/,'')));}
  catch(error){if(['ENOENT','EACCES','EPERM'].includes(error.code) || error instanceof SyntaxError)return threads;throw error;}
}

// Read Desktop's authoritative per-thread sandbox_policy/approval_mode from
// state_5.sqlite in strict readOnly mode and always close the handle promptly.
export function attachDesktopThreadPermissions(threads, home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')) {
  if (!Array.isArray(threads) || !threads.length) return threads;
  const DatabaseSync = loadDatabaseSync();
  if (!DatabaseSync) return threads;
  const ids = [...new Set(threads.map(thread => thread?.id).filter(Boolean))];
  if (!ids.length) return threads;
  const dbPath = path.join(home, 'state_5.sqlite');
  let db = null;
  const byId = new Map();
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = db.prepare(`SELECT id, sandbox_policy, approval_mode FROM threads WHERE id IN (${placeholders})`).all(...chunk);
      for (const row of rows) {
        const perm = normalizePermissionFromPolicy(row.sandbox_policy, row.approval_mode);
        if (perm) byId.set(row.id, perm);
      }
    }
  } catch {
    return threads;
  } finally {
    try { db?.close(); } catch {}
  }
  if (!byId.size) return threads;
  return threads.map(thread => {
    const perm = thread?.id ? byId.get(thread.id) : null;
    return perm ? { ...thread, nativePermission: perm } : thread;
  });
}

export function readDesktopThreadPermission(threadId, home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')) {
  if (!threadId) return null;
  const [enriched] = attachDesktopThreadPermissions([{ id: threadId }], home);
  return enriched?.nativePermission || null;
}
