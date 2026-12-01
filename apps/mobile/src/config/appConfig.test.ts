// app.config.ts: delivery settings (EAS Update) and the build-time anon-key guard.
import type { ExpoConfig } from "expo/config";

const ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ENV };
  jest.resetModules();
});

function load(env: Record<string, string | undefined>): ExpoConfig {
  process.env = { ...ENV, EAS_BUILD: undefined, EAS_PROJECT_ID: undefined, ...env };
  let config!: ExpoConfig;
  jest.isolateModules(() => {
    config = (require("../../app.config") as { default: ExpoConfig }).default;
  });
  return config;
}

it("reads the EAS project id from eas-project.json (null for now: no updates url)", () => {
  expect(require("../../eas-project.json")).toEqual({ projectId: null });
  const config = load({});
  expect(config.updates).toEqual({});
  expect(config.extra).toEqual({});
});

it("uses the project id for extra.eas.projectId and the updates url", () => {
  const config = load({ EAS_PROJECT_ID: "11111111-2222-3333-4444-555555555555" });
  expect(config.extra).toEqual({ eas: { projectId: "11111111-2222-3333-4444-555555555555" } });
  expect(config.updates).toEqual({ url: "https://u.expo.dev/11111111-2222-3333-4444-555555555555" });
});

it("android follows the app version; iOS (Expo Go) uses the SDK runtime", () => {
  const config = load({});
  expect(config.android?.runtimeVersion).toEqual({ policy: "appVersion" });
  expect(config.ios?.runtimeVersion).toEqual({ policy: "sdkVersion" });
});

it("refuses an EAS build without the anon key", () => {
  expect(() => load({ EAS_BUILD: "true", EXPO_PUBLIC_SUPABASE_ANON_KEY: "" })).toThrow(/EXPO_PUBLIC_SUPABASE_ANON_KEY/);
  expect(() => load({ EAS_BUILD: "true", EXPO_PUBLIC_SUPABASE_ANON_KEY: "anon" })).not.toThrow();
  expect(() => load({ EXPO_PUBLIC_SUPABASE_ANON_KEY: "" })).not.toThrow();
});

it("uses white splash and the olive adaptive icon background", () => {
  const config = load({});
  const splash = config.plugins?.find((p) => Array.isArray(p) && p[0] === "expo-splash-screen") as [string, { backgroundColor: string }];
  expect(splash[1].backgroundColor).toBe("#FFFFFF");
  expect(config.android?.adaptiveIcon).toEqual({
    backgroundColor: "#4E7A26",
    foregroundImage: "./assets/android-icon-foreground.png",
    monochromeImage: "./assets/android-icon-monochrome.png",
  });
  expect(splash[1]).toMatchObject({ image: "./assets/splash-icon.png" });
});
