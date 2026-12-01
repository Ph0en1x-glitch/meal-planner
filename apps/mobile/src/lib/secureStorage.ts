import * as SecureStore from "expo-secure-store";

/**
 * Supabase auth storage on top of expo-secure-store. SecureStore warns (and on some Android versions
 * fails) above 2048 bytes per value, and a session JSON is usually larger, so long values are split:
 * `key` (the head) holds `chunks:<n>:<gen>` and `key.<gen>.0` .. `key.<gen>.<n-1>` hold the parts.
 * A write puts the new chunks under a fresh generation, then switches the head, then deletes the old
 * chunks, so a crash at any step leaves either the old or the new session readable.
 * Session JSON is ASCII, so CHUNK_SIZE characters stay under the byte limit.
 */
export const CHUNK_SIZE = 1800;
const META = "chunks:";

type Head = { n: number; gen: string };

function parseHead(head: string | null): Head | null {
  if (!head?.startsWith(META)) return null;
  const [n, gen] = head.slice(META.length).split(":");
  const count = Number(n);
  return Number.isInteger(count) && count > 0 && gen ? { n: count, gen } : null;
}

const chunkKey = (key: string, gen: string, i: number) => `${key}.${gen}.${i}`;
const newGen = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function removeChunks(key: string, head: Head | null): Promise<void> {
  if (!head) return;
  for (let i = 0; i < head.n; i++) await SecureStore.deleteItemAsync(chunkKey(key, head.gen, i));
}

export const chunkedSecureStorage = {
  async getItem(key: string): Promise<string | null> {
    const raw = await SecureStore.getItemAsync(key);
    if (raw === null || !raw.startsWith(META)) return raw;
    const head = parseHead(raw);
    if (!head) return null;
    const parts: string[] = [];
    for (let i = 0; i < head.n; i++) {
      const part = await SecureStore.getItemAsync(chunkKey(key, head.gen, i));
      if (part === null) return null; // should not happen with the write order below
      parts.push(part);
    }
    return parts.join("");
  },

  async setItem(key: string, value: string): Promise<void> {
    const old = parseHead(await SecureStore.getItemAsync(key));
    if (value.length <= CHUNK_SIZE && !value.startsWith(META)) {
      await SecureStore.setItemAsync(key, value);
    } else {
      const gen = newGen();
      const n = Math.ceil(value.length / CHUNK_SIZE);
      for (let i = 0; i < n; i++) {
        await SecureStore.setItemAsync(chunkKey(key, gen, i), value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
      }
      await SecureStore.setItemAsync(key, `${META}${n}:${gen}`);
    }
    await removeChunks(key, old);
  },

  async removeItem(key: string): Promise<void> {
    const old = parseHead(await SecureStore.getItemAsync(key));
    await SecureStore.deleteItemAsync(key);
    await removeChunks(key, old);
  },
};
