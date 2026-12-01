/** A stand-in for expo-router's router in screen tests: jest.mock("expo-router", () => ({ useRouter: () => router })). */
export const router = { navigate: jest.fn(), push: jest.fn(), replace: jest.fn(), back: jest.fn() };
