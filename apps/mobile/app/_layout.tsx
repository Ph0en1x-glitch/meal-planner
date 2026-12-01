import { useFonts } from "expo-font";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { I18nextProvider } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { useAuth } from "../src/auth/auth";
import { AuthProvider } from "../src/auth/AuthProvider";
import { useGateOnboardingDone } from "../src/features/profile/existingHousehold";
import { followSignOut } from "../src/features/profile/onboardingFlag";
import { gateRedirect } from "../src/features/profile/routeGate";
import { i18n, initI18n } from "../src/i18n";
import { fontAssets, tokens } from "../src/theme";

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [i18nReady, setI18nReady] = useState(false);

  useEffect(() => {
    initI18n()
      .catch(() => {})
      .finally(() => setI18nReady(true));
  }, []);

  const ready = (fontsLoaded || fontError !== null) && i18nReady;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <I18nextProvider i18n={i18n}>
      <SafeAreaProvider>
        <AuthProvider>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: tokens.bg } }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="onboarding" />
            <Stack.Screen name="family/join" />
          </Stack>
          <RouteGate />
        </AuthProvider>
      </SafeAreaProvider>
    </I18nextProvider>
  );
}

/**
 * Signed out, or onboarding not finished → /onboarding; finished → the tabs (see gateRedirect).
 * An email user without the flag whose household already has a plan counts as onboarded.
 * Covers the screen while the flag loads or a redirect is pending, so the wrong screen never flashes.
 */
function RouteGate() {
  const auth = useAuth();
  const onboardingDone = useGateOnboardingDone();
  const segments = useSegments();
  const router = useRouter();
  const target = gateRedirect(auth, onboardingDone, segments);

  useEffect(() => followSignOut(), []);

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  if (onboardingDone !== null && !target) return null;
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: tokens.bg }]} />;
}
