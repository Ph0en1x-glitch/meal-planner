import "react-native-url-polyfill/auto";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import Constants from "expo-constants";
import { Platform } from "react-native";

import { chunkedSecureStorage } from "./secureStorage";

/**
 * The one Supabase client. URL and public anon key come from apps/mobile/.env.local
 * (written by `npm run app:env`, inlined by Expo as EXPO_PUBLIC_*), with `extra` in app.config as a
 * fallback. Never a service_role key.
 */
type Extra = { supabaseUrl?: string; supabaseAnonKey?: string };
const extra = (Constants.expoConfig?.extra ?? {}) as Extra;

export const SUPABASE_URL: string =
  process.env.EXPO_PUBLIC_SUPABASE_URL || extra.supabaseUrl || "https://ssmrmhapfpoflqtwccgr.supabase.co";

const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || extra.supabaseAnonKey || "";
if (!anonKey && __DEV__) {
  console.warn("Supabase anon key missing: run `npm run app:env` to write apps/mobile/.env.local");
}

export const supabase = createClient(SUPABASE_URL, anonKey || "missing-anon-key", {
  auth: {
    // SecureStore is native-only; the web build (screenshots) keeps the session in localStorage.
    storage: Platform.OS === "web" ? AsyncStorage : chunkedSecureStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
