import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { useSyncExternalStore } from "react";

import { ApiError, isRetryable } from "./errors";
import { executeOp, isQueuedOp, type QueuedOp } from "./ops";

export type { QueuedOp } from "./ops";

/**
 * Offline write queue (check-offs and pantry edits). Ops are persisted in AsyncStorage and replayed
 * FIFO when online. A network failure (or 5xx/401/408/429) stops the replay and keeps the rest; any
 * other 4xx drops that op (rejecting its caller and emitting a `dropped` event) and continues.
 *
 * `enqueue` resolves `{ queued: true }` at once when offline, and otherwise settles with the op's own
 * result: `{ queued: false }` once written, a rejection with the ApiError if the server refused it,
 * or `{ queued: true }` if it stays queued (network failure, or an earlier op blocked the replay).
 */
export type WriteResult = { queued: boolean };

const QUEUE_KEY = "mp.offlineQueue.v2";

type Entry = { id: number; op: QueuedOp };
type Waiter = { resolve: (r: WriteResult) => void; reject: (e: unknown) => void };

let queue: Entry[] = [];
let nextId = 1;
/** Bumped by clearQueue; a replay that started under an older generation stops touching the queue. */
let generation = 0;
const waiters = new Map<number, Waiter>();
let loaded: Promise<void> | null = null;
let persistChain: Promise<void> = Promise.resolve();
let flushChain: Promise<void> = Promise.resolve();

function ensureLoaded(): Promise<void> {
  loaded ??= AsyncStorage.getItem(QUEUE_KEY)
    .then((raw) => {
      const saved: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(saved)) {
        queue = [...saved.filter(isQueuedOp).map((op) => ({ id: nextId++, op })), ...queue];
      }
    })
    .catch(() => {});
  return loaded;
}

function persist(): Promise<void> {
  const snapshot = JSON.stringify(queue.map((e) => e.op));
  persistChain = persistChain.then(() => AsyncStorage.setItem(QUEUE_KEY, snapshot)).catch(() => {});
  return persistChain;
}

function settle(id: number, fn: (w: Waiter) => void) {
  const w = waiters.get(id);
  if (!w) return;
  waiters.delete(id);
  fn(w);
}

/** The replay stopped with ops left: their callers learn they are queued. */
function settleRemainingAsQueued() {
  for (const e of queue) settle(e.id, (w) => w.resolve({ queued: true }));
}

// --- dropped events -------------------------------------------------------------------------

type DroppedListener = (op: QueuedOp, error: ApiError) => void;
const droppedListeners = new Set<DroppedListener>();

/** Notified when the server refuses a queued op (e.g. to toast and invalidate queries). */
export function subscribeDropped(listener: DroppedListener): () => void {
  droppedListeners.add(listener);
  return () => droppedListeners.delete(listener);
}

// --- queue ----------------------------------------------------------------------------------

export async function enqueue(op: QueuedOp): Promise<WriteResult> {
  await ensureLoaded();
  const entry = { id: nextId++, op };
  queue.push(entry);
  // Register the waiter before awaiting the persist: meanwhile a running replay may send this op, or
  // clearQueue may drop it, and either settles the waiter (a waiter added later would never settle).
  const result = online ? new Promise<WriteResult>((resolve, reject) => waiters.set(entry.id, { resolve, reject })) : null;
  result?.catch(() => {}); // may reject before the caller awaits it; the caller still gets the rejection
  await persist();
  if (!result) return { queued: true };
  void flush();
  return result;
}

async function replay(): Promise<void> {
  await ensureLoaded();
  const gen = generation;
  while (queue.length > 0) {
    if (!online) return settleRemainingAsQueued();
    const entry = queue[0]!;
    let failure: unknown = null;
    try {
      await executeOp(entry.op);
    } catch (err) {
      failure = err;
    }
    if (gen !== generation) return; // cleared meanwhile: the entry is gone, leave the new queue alone
    if (failure !== null && isRetryable(failure)) return settleRemainingAsQueued();
    queue.shift();
    await persist();
    if (failure === null) {
      settle(entry.id, (w) => w.resolve({ queued: false }));
      continue;
    }
    const error = failure instanceof ApiError ? failure : new ApiError("internal", undefined, String(failure));
    console.warn(`offlineQueue: dropped ${entry.op.kind} (${error.status} ${error.code})`);
    settle(entry.id, (w) => w.reject(error));
    droppedListeners.forEach((l) => l(entry.op, error));
  }
}

/** Replay queued ops in order. Calls are serialized; each replays whatever is queued when it runs. */
export function flush(): Promise<void> {
  flushChain = flushChain.then(replay, replay);
  return flushChain;
}

/** Queued ops not yet sent (a copy). */
export function pendingOps(): QueuedOp[] {
  return queue.map((e) => e.op);
}

/**
 * Drop every queued op (sign-out, switching user or household: the ops belong to the previous one).
 * Safe during a replay: the op in flight finishes, but the replay leaves the queue alone afterwards,
 * so ops enqueued after this call are kept. Callers still waiting get ApiError("cancelled").
 */
export async function clearQueue(): Promise<void> {
  await ensureLoaded();
  generation++;
  const cleared = queue;
  queue = [];
  for (const e of cleared) settle(e.id, (w) => w.reject(new ApiError("cancelled")));
  await persist();
}

// --- connectivity ---------------------------------------------------------------------------

let online = true;
const onlineListeners = new Set<() => void>();

function setOnline(next: boolean) {
  if (next === online) return;
  online = next;
  onlineListeners.forEach((l) => l());
  if (next) void flush();
}

export function isOnline(): boolean {
  return online;
}

export function subscribeOnline(listener: () => void): () => void {
  onlineListeners.add(listener);
  return () => onlineListeners.delete(listener);
}

/** Start following NetInfo; replays the queue on every reconnect. Returns the unsubscribe. */
export function startNetworkWatch(): () => void {
  return NetInfo.addEventListener((s) => setOnline(s.isConnected !== false && s.isInternetReachable !== false));
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, isOnline, isOnline);
}

/** Throw ApiError("offline") when the device is offline (for calls that must not be queued). */
export function assertOnline(): void {
  if (!online) throw new ApiError("offline", 0);
}
