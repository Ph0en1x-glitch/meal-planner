import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { useSyncExternalStore } from "react";

import { ApiError, isRetryable } from "./errors";
import { executeOp, type QueuedOp } from "./ops";

export type { QueuedOp } from "./ops";

/**
 * Offline write queue (check-offs and pantry edits). Ops are persisted in AsyncStorage and replayed
 * FIFO when online. A network failure (or 5xx/401/408/429) stops the replay and keeps the rest; any
 * other 4xx drops that op with a warning and continues.
 */
const QUEUE_KEY = "mp.offlineQueue.v1";

let queue: QueuedOp[] = [];
let loaded: Promise<void> | null = null;
let persistChain: Promise<void> = Promise.resolve();
let flushChain: Promise<void> = Promise.resolve();

function ensureLoaded(): Promise<void> {
  loaded ??= AsyncStorage.getItem(QUEUE_KEY)
    .then((raw) => {
      const saved: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(saved)) queue = [...(saved as QueuedOp[]), ...queue];
    })
    .catch(() => {});
  return loaded;
}

function persist(): Promise<void> {
  const snapshot = JSON.stringify(queue);
  persistChain = persistChain.then(() => AsyncStorage.setItem(QUEUE_KEY, snapshot)).catch(() => {});
  return persistChain;
}

export async function enqueue(op: QueuedOp): Promise<void> {
  await ensureLoaded();
  queue.push(op);
  await persist();
}

async function replay(): Promise<void> {
  await ensureLoaded();
  while (queue.length > 0 && online) {
    const op = queue[0]!;
    try {
      await executeOp(op);
    } catch (err) {
      if (isRetryable(err)) return;
      console.warn(`offlineQueue: dropped ${op.kind} (${err instanceof ApiError ? `${err.status} ${err.code}` : String(err)})`);
    }
    queue.shift();
    await persist();
  }
}

/** Replay queued ops in order. Calls are serialized; each replays whatever is queued when it runs. */
export function flush(): Promise<void> {
  flushChain = flushChain.then(replay, replay);
  return flushChain;
}

/** Queued ops not yet sent (a copy). */
export function pendingOps(): QueuedOp[] {
  return [...queue];
}

/** Drop every queued op (sign-out or switching user: the ops belong to the previous household). */
export async function clearQueue(): Promise<void> {
  await ensureLoaded();
  queue = [];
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
