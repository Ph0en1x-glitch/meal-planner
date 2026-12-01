const mockStore = new Map<string, string>();
const mockFail = { setAfter: Infinity, deleteAfter: Infinity };
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    if (mockFail.setAfter-- <= 0) throw new Error("crash");
    mockStore.set(k, v);
  }),
  deleteItemAsync: jest.fn(async (k: string) => {
    if (mockFail.deleteAfter-- <= 0) throw new Error("crash");
    mockStore.delete(k);
  }),
}));

import { CHUNK_SIZE, chunkedSecureStorage as s } from "./secureStorage";

beforeEach(() => {
  mockStore.clear();
  mockFail.setAfter = Infinity;
  mockFail.deleteAfter = Infinity;
});

it("stores a short value as one entry", async () => {
  await s.setItem("sb-x-auth-token", "short");
  expect([...mockStore.keys()]).toEqual(["sb-x-auth-token"]);
  await expect(s.getItem("sb-x-auth-token")).resolves.toBe("short");
});

it("chunks a long value, reads it back, and cleans up chunks", async () => {
  const long = "a".repeat(CHUNK_SIZE * 2 + 10);
  await s.setItem("k", long);
  expect(mockStore.size).toBe(4); // head + 3 chunks
  for (const v of mockStore.values()) expect(v.length).toBeLessThanOrEqual(CHUNK_SIZE);
  await expect(s.getItem("k")).resolves.toBe(long);
  await s.setItem("k", "small");
  expect([...mockStore.keys()]).toEqual(["k"]);
  await s.removeItem("k");
  expect(mockStore.size).toBe(0);
  await expect(s.getItem("k")).resolves.toBeNull();
});

it("a crash while writing the new chunks keeps the old session readable", async () => {
  const v1 = "1".repeat(CHUNK_SIZE * 2 + 5);
  const v2 = "2".repeat(CHUNK_SIZE * 2 + 7);
  await s.setItem("k", v1);
  mockFail.setAfter = 2; // two new chunks written, then crash before the third chunk and the head
  await expect(s.setItem("k", v2)).rejects.toThrow("crash");
  await expect(s.getItem("k")).resolves.toBe(v1);
});

it("a crash while deleting the old chunks leaves the new session readable", async () => {
  const v1 = "1".repeat(CHUNK_SIZE * 2 + 5);
  const v2 = "2".repeat(CHUNK_SIZE + 7);
  await s.setItem("k", v1);
  mockFail.deleteAfter = 0;
  await expect(s.setItem("k", v2)).rejects.toThrow("crash");
  await expect(s.getItem("k")).resolves.toBe(v2);
  mockFail.deleteAfter = Infinity;
  await s.setItem("k", "small"); // a later write still cleans up
  await expect(s.getItem("k")).resolves.toBe("small");
});
