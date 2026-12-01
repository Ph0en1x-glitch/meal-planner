import * as SecureStore from "expo-secure-store";

/**
 * Supabase auth storage on top of expo-secure-store. SecureStore warns (and on some Android versions
 * fails) above 2048 bytes per value, and a session JSON is usually larger, so long values are split:
 * `key` holds `chunks:<n>` and `key.0` .. `key.<n-1>` hold the parts. Session JSON is ASCII, so
 * CHUNK_SIZE characters stay under the byte limit.
 */
export const CHUNK_SIZE = 1800;
const META = "chunks:";

async function chunkCount(key: string): Promise<number> {
  const head = await SecureStore.getItemAsync(key);
  if (head?.startsWith(META)) {
    const n = Number(head.slice(META.length));
    return Number.isInteger(n) && n > 0 ? n : 0;
  }
  return 0;
}

async function removeChunks(key: string, n: number): Promise<void> {
  for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(`${key}.${i}`);
}

export const chunkedSecureStorage = {
  async getItem(key: string): Promise<string | null> {
    const head = await SecureStore.getItemAsync(key);
    if (head === null || !head.startsWith(META)) return head;
    const n = await chunkCount(key);
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const part = await SecureStore.getItemAsync(`${key}.${i}`);
      if (part === null) return null; // torn write: treat as no session
      parts.push(part);
    }
    return parts.join("");
  },

  async setItem(key: string, value: string): Promise<void> {
    await removeChunks(key, await chunkCount(key));
    if (value.length <= CHUNK_SIZE && !value.startsWith(META)) {
      await SecureStore.setItemAsync(key, value);
      return;
    }
    const n = Math.ceil(value.length / CHUNK_SIZE);
    for (let i = 0; i < n; i++) {
      await SecureStore.setItemAsync(`${key}.${i}`, value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
    }
    await SecureStore.setItemAsync(key, `${META}${n}`);
  },

  async removeItem(key: string): Promise<void> {
    await removeChunks(key, await chunkCount(key));
    await SecureStore.deleteItemAsync(key);
  },
};
