const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

import { CHUNK_SIZE, chunkedSecureStorage as s } from "./secureStorage";

beforeEach(() => mockStore.clear());

it("stores a short value as one entry", async () => {
  await s.setItem("sb-x-auth-token", "short");
  expect([...mockStore.keys()]).toEqual(["sb-x-auth-token"]);
  await expect(s.getItem("sb-x-auth-token")).resolves.toBe("short");
});

it("chunks a long value, reads it back, and cleans up chunks", async () => {
  const long = "a".repeat(CHUNK_SIZE * 2 + 10);
  await s.setItem("k", long);
  expect(mockStore.size).toBe(4); // meta + 3 chunks
  for (const v of mockStore.values()) expect(v.length).toBeLessThanOrEqual(CHUNK_SIZE);
  await expect(s.getItem("k")).resolves.toBe(long);
  await s.setItem("k", "small");
  expect([...mockStore.keys()]).toEqual(["k"]);
  await s.removeItem("k");
  expect(mockStore.size).toBe(0);
  await expect(s.getItem("k")).resolves.toBeNull();
});
