import {createHash} from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');

function eventIdentity(event) {
  const params = event.message?.params || {};
  return JSON.stringify([event.type, event.turnId || params.turnId || params.turn?.id || null,
    event.id || params.item?.id || params.itemId || event.request?.key || null,
    event.message?.method || null, event.id || params.item?.id ? null : event.at || null]);
}

const PROCESS_ITEM_TYPES = new Set([
  'commandExecution', 'toolCall', 'toolOutput', 'mcpToolCall',
  'fileChange', 'webSearch', 'reasoning', 'subAgentActivity'
]);
const PROCESS_RAW_METHODS = new Set([
  'item/commandExecution/terminalInteraction',
  'turn/moderationMetadata'
]);
const COMPLETED_TURN_STATUSES = new Set(['completed', 'failed', 'interrupted', 'stopped']);

function deferLargeCommandOutput(event, maxOutputChars, maxCommandChars = 1000) {
  if (event?.type !== 'codex') return event;
  const item = event.message?.params?.item;
  if (!item || item.type !== 'commandExecution') return event;
  if (['inProgress', 'running'].includes(item.status)) return event;
  const aggLen = typeof item.aggregatedOutput === 'string' ? item.aggregatedOutput.length : 0;
  const outLen = typeof item.output === 'string' ? item.output.length : 0;
  const maxLen = Math.max(aggLen, outLen);
  const deferOut = maxLen > maxOutputChars;
  const stripActions = Array.isArray(item.commandActions) && JSON.stringify(item.commandActions).length > 512;
  const deferCmd = typeof item.command === 'string' && item.command.length > maxCommandChars;
  if (!deferOut && !stripActions && !deferCmd) return event;
  const nextItem = { ...item };
  if (deferOut) {
    delete nextItem.aggregatedOutput;
    delete nextItem.output;
    nextItem.outputDeferred = true;
    nextItem.outputLength = maxLen;
  }
  if (stripActions) {
    delete nextItem.commandActions;
  }
  if (deferCmd) {
    nextItem.command = `${item.command.slice(0, maxCommandChars)}…`;
    nextItem.commandDeferred = true;
  }
  return {
    ...event,
    message: {
      ...event.message,
      params: {
        ...event.message.params,
        item: nextItem
      }
    }
  };
}

function isCollapsibleProcessEvent(event) {
  if (event?.type !== 'codex') return false;
  const method = event.message?.method || '';
  if (PROCESS_RAW_METHODS.has(method)) return true;
  const item = event.message?.params?.item;
  if (!item || !PROCESS_ITEM_TYPES.has(item.type)) return false;
  if (item.questions?.length || item.images?.length) return false;
  return true;
}

function isCompletedCollapsibleProcessEvent(event) {
  if (!isCollapsibleProcessEvent(event)) return false;
  const item = event.message?.params?.item;
  if (item && ['inProgress', 'running'].includes(item.status)) return false;
  return true;
}

export function summarizeHistoryEvents(events, optionsOrMaxChars = 512) {
  if (!Array.isArray(events)) return [];
  const opts = (optionsOrMaxChars && typeof optionsOrMaxChars === 'object')
    ? optionsOrMaxChars
    : { maxOutputChars: Number(optionsOrMaxChars) || 512 };
  const maxOutputChars = Number(opts.maxOutputChars ?? 512);
  const maxCommandChars = Number(opts.maxCommandChars ?? 1000);
  const maxRunningProcessItems = Number.isInteger(opts.maxRunningProcessItems) && opts.maxRunningProcessItems >= 0
    ? opts.maxRunningProcessItems
    : 16;
  const collapse = Boolean(opts.collapseCompletedTurns && Array.isArray(opts.turns));
  if (!collapse) {
    return events.map(event => deferLargeCommandOutput(event, maxOutputChars, maxCommandChars));
  }
  const completedTurnIds = new Set(
    opts.turns
      .filter(t => t?.id && COMPLETED_TURN_STATUSES.has(t.status))
      .map(t => t.id)
  );
  const activeCollapsibleByTurn = new Map();
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const turnId = ev?.turnId || ev?.message?.params?.turnId || ev?.message?.params?.turn?.id || null;
    if (!turnId || completedTurnIds.has(turnId)) continue;
    if (!isCompletedCollapsibleProcessEvent(ev)) continue;
    let list = activeCollapsibleByTurn.get(turnId);
    if (!list) { list = []; activeCollapsibleByTurn.set(turnId, list); }
    list.push(i);
  }
  const earlierCollapseIndices = new Map();
  for (const [turnId, indices] of activeCollapsibleByTurn) {
    if (indices.length > 24 && indices.length > maxRunningProcessItems) {
      const cut = indices.length - maxRunningProcessItems;
      earlierCollapseIndices.set(turnId, new Set(indices.slice(0, cut)));
    }
  }
  const stubIndexByTurn = new Map();
  const earlierStubByTurn = new Map();
  const output = [];
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const turnId = event?.turnId || event?.message?.params?.turnId || event?.message?.params?.turn?.id || null;
    if (turnId && completedTurnIds.has(turnId) && isCollapsibleProcessEvent(event)) {
      const existing = stubIndexByTurn.get(turnId);
      if (existing) {
        existing.count++;
        existing.stub.message.params.item.deferredWorkCount = existing.count;
      } else {
        const stub = {
          type: 'codex',
          sessionId: event.sessionId,
          turnId,
          at: event.at,
          message: {
            method: 'item/completed',
            params: {
              threadId: event.message?.params?.threadId || null,
              turnId,
              item: {
                id: `work-summary:${turnId}`,
                type: 'turnWorkSummary',
                status: 'completed',
                deferredWorkCount: 1,
                at: event.at
              }
            }
          }
        };
        stubIndexByTurn.set(turnId, { stub, count: 1 });
        output.push(stub);
      }
      continue;
    }
    if (turnId && earlierCollapseIndices.get(turnId)?.has(i)) {
      const existing = earlierStubByTurn.get(turnId);
      if (existing) {
        existing.count++;
        existing.stub.message.params.item.deferredWorkCount = existing.count;
      } else {
        const stub = {
          type: 'codex',
          sessionId: event.sessionId,
          turnId,
          at: event.at,
          message: {
            method: 'item/completed',
            params: {
              threadId: event.message?.params?.threadId || null,
              turnId,
              item: {
                id: `work-summary:${turnId}:earlier`,
                type: 'turnWorkSummary',
                status: 'completed',
                deferredWorkCount: 1,
                earlierOnly: true,
                at: event.at
              }
            }
          }
        };
        earlierStubByTurn.set(turnId, { stub, count: 1 });
        output.push(stub);
      }
      continue;
    }
    output.push(deferLargeCommandOutput(event, maxOutputChars, maxCommandChars));
  }
  return output;
}

// Keep only small manifests, never duplicate the full history for each cursor.
export class HistorySync {
  constructor({maxEntries = 64, maxBytes = 8 * 1024 * 1024, maxManifestEntries = 48} = {}) {
    this.maxEntries = maxEntries; this.maxBytes = maxBytes; this.maxManifestEntries = maxManifestEntries;
    this.snapshots = new Map(); this.manifestCache = new Map(); this.bytes = 0;
  }
  response(value, window, baseCursor, cacheKey = null) {
    let keys, hashes, sizes, cursor;
    const cachedManifest = cacheKey && this.manifestCache.get(cacheKey);
    if (cachedManifest && cachedManifest.keys.length === value.events.length) {
      ({ keys, hashes, sizes, cursor } = cachedManifest);
      this.manifestCache.delete(cacheKey);
      this.manifestCache.set(cacheKey, cachedManifest);
    } else {
      const counts = new Map();
      keys = []; hashes = []; sizes = [];
      for (const event of value.events) {
        const identity = eventIdentity(event), occurrence = counts.get(identity) || 0;
        counts.set(identity, occurrence + 1);
        const key = hash(identity + ':' + occurrence).slice(0, 32), json = JSON.stringify(event);
        keys.push(key); hashes.push(hash(json)); sizes.push(Buffer.byteLength(json));
      }
      const {events: _events, ...metadata} = value;
      cursor = hash(JSON.stringify([value.sessionId, window, keys, hashes, metadata]));
      if (cacheKey) {
        this.manifestCache.set(cacheKey, { keys, hashes, sizes, cursor });
        while (this.manifestCache.size > this.maxManifestEntries) {
          this.manifestCache.delete(this.manifestCache.keys().next().value);
        }
      }
    }
    const {events, ...metadata} = value;
    const previous = this.snapshots.get(baseCursor);
    const full = {...value, historySync:{kind:'full', cursor, keys}};
    let result = full;
    if (previous?.sessionId === value.sessionId && previous.window === window) {
      const before = new Map(previous.keys.map((key, index) => [key, previous.hashes[index]]));
      const changed = keys.flatMap((key, index) => before.get(key) === hashes[index] ? [] : [index]);
      const reordered = keys.length !== previous.keys.length || keys.some((key, index) => key !== previous.keys[index]);
      const deltaBytes = changed.reduce((sum, index) => sum + sizes[index] + 36, 0) + (reordered ? keys.length * 36 : 0);
      const fullBytes = sizes.reduce((sum, size) => sum + size + 36, 0);
      if (deltaBytes < fullBytes || !changed.length && !reordered) {
        result = {...metadata, events:changed.map(index => events[index]),
          historySync:{kind:'delta', baseCursor, cursor, keys:changed.map(index => keys[index]), ...(reordered ? {order:keys} : {})}};
      }
    }
    const manifest = {sessionId:value.sessionId, window, keys, hashes};
    const bytes = Buffer.byteLength(JSON.stringify(manifest));
    const old = this.snapshots.get(cursor);
    if (old) { this.bytes -= old.bytes; this.snapshots.delete(cursor); }
    if (bytes <= this.maxBytes) {
      this.snapshots.set(cursor, {...manifest, bytes}); this.bytes += bytes;
      while (this.snapshots.size > this.maxEntries || this.bytes > this.maxBytes) {
        const oldest = this.snapshots.keys().next().value;
        this.bytes -= this.snapshots.get(oldest).bytes; this.snapshots.delete(oldest);
      }
    }
    return result;
  }
  stats() { return {entries:this.snapshots.size, bytes:this.bytes}; }
}
