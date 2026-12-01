import type { ExpoConfig } from "expo/config";

import easProject from "./eas-project.json";

// Only Expo Go-compatible modules; the plugins below are all bundled in Expo Go.
// The Supabase URL and public anon key come from .env.local (EXPO_PUBLIC_*, written by `npm run app:env`)
// or, on EAS, from the EAS environment variables of the build/update environment.

// A cloud build without the anon key would ship an app that cannot reach Supabase: fail early.
if (process.env.EAS_BUILD && !process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY) {
  throw new Error("EXPO_PUBLIC_SUPABASE_ANON_KEY is missing: add it to the EAS environment (preview / production) before building.");
}

/**
 * The EAS project id is not secret and lives in the committed eas-project.json (`{ "projectId": null }`
 * until `eas init` has been run once; then paste the id there). EAS_PROJECT_ID overrides it.
 */
const projectId: string | null = process.env.EAS_PROJECT_ID || (easProject as { projectId: string | null }).projectId;
const config: ExpoConfig = {
  name: "Meal Planner",
  slug: "meal-planner",
  owner: "phoenixincs-team",
  scheme: "mealplanner",
  version: "1.0.0",
  orientation: "portrait",
  // Icons and splash are rendered from assets/src/plate.svg: `node apps/mobile/assets/src/render.mjs`.
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  backgroundColor: "#FFFFFF",
  ios: {
    supportsTablet: false,
    runtimeVersion: { policy: "sdkVersion" }, // resolves to "exposdk:58.0.0", the runtime Expo Go accepts
  },
  android: {
    package: "app.mealplanner",
    adaptiveIcon: {
      backgroundColor: "#4E7A26",
      foregroundImage: "./assets/android-icon-foreground.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    runtimeVersion: { policy: "appVersion" },
  },
  web: {
    bundler: "metro",
    output: "single",
    favicon: "./assets/favicon.png",
  },
  plugins: [
    "expo-router",
    "expo-font",
    "expo-localization",
    "expo-image",
    [
      "expo-splash-screen",
      { image: "./assets/splash-icon.png", imageWidth: 200, resizeMode: "contain", backgroundColor: "#FFFFFF" },
    ],
  ],
  experiments: {
    typedRoutes: false,
  },
  // Android installs the preview APK: updates match its app version. iOS runs only in Expo Go, which
  // loads an EAS Update only when the update's runtime is the SDK runtime ("exposdk:58.0.0").
  runtimeVersion: { policy: "appVersion" },
  updates: projectId ? { url: `https://u.expo.dev/${projectId}` } : {},
  extra: projectId ? { eas: { projectId } } : {},
};


export default config;
