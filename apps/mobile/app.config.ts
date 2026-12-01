import type { ExpoConfig } from "expo/config";

// Only Expo Go-compatible modules; the plugins below are all bundled in Expo Go.
// The Supabase URL and public anon key are added to `extra` in Task 3 (fetched by a script,
// never committed by hand).
const config: ExpoConfig = {
  name: "Meal Planner",
  slug: "meal-planner",
  scheme: "mealplanner",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  backgroundColor: "#FFFFFF",
  ios: {
    supportsTablet: false,
  },
  android: {
    package: "app.mealplanner",
    adaptiveIcon: {
      backgroundColor: "#4E7A26",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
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
    [
      "expo-splash-screen",
      { image: "./assets/splash-icon.png", imageWidth: 200, resizeMode: "contain", backgroundColor: "#FFFFFF" },
    ],
  ],
  experiments: {
    typedRoutes: false,
  },
  runtimeVersion: { policy: "appVersion" },
  // `eas init` writes the real project id (into app.json/app.config); until then both are empty.
  // EAS_PROJECT_ID can also be provided via the environment.
  updates: process.env.EAS_PROJECT_ID ? { url: `https://u.expo.dev/${process.env.EAS_PROJECT_ID}` } : {},
  extra: process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {},
};

export default config;
