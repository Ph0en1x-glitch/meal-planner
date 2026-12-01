/**
 * Test doubles shared by the data-layer tests. Use from a jest.mock factory, e.g.
 *   jest.mock("../lib/supabase", () => require("../data/testing/mocks").supabaseModule);
 * State lives on globalThis so it survives jest.resetModules() (used to simulate an app reload).
 */

type Result = { data?: unknown; error?: unknown; status?: number };
export type QueryCall = { table: string; ops: [string, unknown[]][] };

type MockState = {
  calls: QueryCall[];
  /** Results for awaited query builders, in order; a function may return a promise (to hold a request). */
  results: (Result | (() => Promise<Result>))[];
  rpcResults: Result[];
  storage: Map<string, string>;
  netListeners: Set<(s: { isConnected: boolean | null; isInternetReachable: boolean | null }) => void>;
  channels: MockChannel[];
};

export type MockChannel = {
  topic: string;
  handlers: { filter: Record<string, string>; cb: (payload: unknown) => void }[];
  statusCb?: (status: string, err?: Error) => void;
  on: (type: string, filter: Record<string, string>, cb: (payload: unknown) => void) => MockChannel;
  subscribe: (cb?: (status: string, err?: Error) => void) => MockChannel;
};

function makeChannel(topic: string): MockChannel {
  const ch: MockChannel = {
    topic,
    handlers: [],
    on(_type, filter, cb) {
      ch.handlers.push({ filter, cb });
      return ch;
    },
    subscribe(cb) {
      ch.statusCb = cb;
      return ch;
    },
  };
  mockState.channels.push(ch);
  return ch;
}

/** Deliver a postgres_changes payload to every handler of `ch` whose event matches. */
export function emitChange(ch: MockChannel, payload: { eventType: string; new?: unknown; old?: unknown }) {
  for (const h of ch.handlers) if (h.filter.event === "*" || h.filter.event === payload.eventType) h.cb(payload);
}

const g = globalThis as unknown as { __mpMock?: MockState };
export const mockState: MockState = (g.__mpMock ??= {
  calls: [],
  results: [],
  rpcResults: [],
  storage: new Map(),
  netListeners: new Set(),
  channels: [],
});
mockState.channels ??= [];

const BUILDER_METHODS = [
  "select", "insert", "update", "delete", "eq", "in", "ilike", "order", "limit", "single", "maybeSingle", "not",
];

function builder(table: string) {
  const entry: QueryCall = { table, ops: [] };
  mockState.calls.push(entry);
  const b: Record<string, unknown> = {};
  for (const m of BUILDER_METHODS) {
    b[m] = (...args: unknown[]) => {
      entry.ops.push([m, args]);
      return b;
    };
  }
  b.then = (onOk: (r: Result) => unknown, onErr?: (e: unknown) => unknown) => {
    const next = mockState.results.shift();
    return Promise.resolve(typeof next === "function" ? next() : next)
      .then((r) => ({ data: null, error: null, status: 200, ...(r ?? {}) }))
      .then(onOk, onErr);
  };
  return b;
}

export const mockSupabase = {
  from: jest.fn(builder),
  rpc: jest.fn(async (..._args: unknown[]) => ({ data: null, error: null, status: 200, ...(mockState.rpcResults.shift() ?? {}) })),
  functions: { invoke: jest.fn() },
  channel: jest.fn((topic: string) => makeChannel(topic)),
  removeChannel: jest.fn(),
  auth: {
    getSession: jest.fn(),
    updateUser: jest.fn(),
    signInWithOtp: jest.fn(),
    verifyOtp: jest.fn(),
    signInAnonymously: jest.fn(),
    signOut: jest.fn(),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
    startAutoRefresh: jest.fn(),
    stopAutoRefresh: jest.fn(),
  },
};

export const TEST_SUPABASE_URL = "https://ssmrmhapfpoflqtwccgr.supabase.co";
export const TEST_AUTH_STORAGE_KEY = "sb-ssmrmhapfpoflqtwccgr-auth-token";
/** The auth storage adapter, backed by mockState.storage (as AsyncStorage is). */
export const mockAuthStorage = {
  getItem: jest.fn(async (k: string) => mockState.storage.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockState.storage.set(k, v)),
  removeItem: jest.fn(async (k: string) => void mockState.storage.delete(k)),
};
export const supabaseModule = {
  supabase: mockSupabase,
  SUPABASE_URL: TEST_SUPABASE_URL,
  AUTH_STORAGE_KEY: TEST_AUTH_STORAGE_KEY,
  authStorage: mockAuthStorage,
};

export const asyncStorageModule = {
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockState.storage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => void mockState.storage.set(k, v)),
    removeItem: jest.fn(async (k: string) => void mockState.storage.delete(k)),
  },
};

export const netInfoModule = {
  __esModule: true,
  default: {
    addEventListener: jest.fn((cb: (s: { isConnected: boolean | null; isInternetReachable: boolean | null }) => void) => {
      mockState.netListeners.add(cb);
      return () => mockState.netListeners.delete(cb);
    }),
    fetch: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  },
};

/** Simulate a connectivity change reported by NetInfo. */
export function setConnected(connected: boolean) {
  for (const l of mockState.netListeners) l({ isConnected: connected, isInternetReachable: connected });
}

export function resetMocks() {
  mockState.calls.length = 0;
  mockState.results.length = 0;
  mockState.rpcResults.length = 0;
  mockState.storage.clear();
  mockState.netListeners.clear();
  mockState.channels.length = 0;
  jest.clearAllMocks();
}

/** A Response-like object as carried by supabase-js FunctionsHttpError.context. */
export function httpErrorContext(status: number, body: unknown) {
  return { status, json: async () => body, clone() { return this; } };
}
