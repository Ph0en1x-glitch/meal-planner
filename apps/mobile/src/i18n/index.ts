import AsyncStorage from "@react-native-async-storage/async-storage";
import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";

import cs from "./cs.json";
import en from "./en.json";
import ru from "./ru.json";

/**
 * UI strings. Keys are namespaced by feature at the top level of each JSON file:
 * common.*, tabs.*, onboarding.*, menu.*, recipe.*, list.*, pantry.*, family.*, today.*, howto.*, feedback.*.
 * The three files must have identical key sets (enforced by i18n.test.ts).
 */
export type Language = "ru" | "cs" | "en";
export const LANGUAGES: readonly Language[] = ["ru", "cs", "en"];
export const LANGUAGE_STORAGE_KEY = "mp.language";

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

/** Device locale → app language: `cs*` → cs, `ru*` → ru, anything else → en. */
export function languageFromLocale(tag: string | null | undefined): Language {
  const lower = (tag ?? "").toLowerCase();
  if (lower.startsWith("cs")) return "cs";
  if (lower.startsWith("ru")) return "ru";
  return "en";
}

function deviceLanguage(): Language {
  try {
    const first = getLocales()[0];
    return languageFromLocale(first?.languageTag ?? first?.languageCode);
  } catch {
    return "en";
  }
}

async function storedLanguage(): Promise<Language | null> {
  try {
    const value = await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

/** Initialise i18next from the persisted language, else the device locale. Safe to call twice. */
export async function initI18n(): Promise<Language> {
  const lng = (await storedLanguage()) ?? deviceLanguage();
  if (!i18n.isInitialized) {
    await i18n.use(initReactI18next).init({
      resources: { ru: { translation: ru }, cs: { translation: cs }, en: { translation: en } },
      lng,
      fallbackLng: "en",
      supportedLngs: [...LANGUAGES],
      interpolation: { escapeValue: false },
      returnNull: false,
    });
  } else if (i18n.language !== lng) {
    await i18n.changeLanguage(lng);
  }
  return lng;
}

/** Switch the UI language now (every `t()` re-renders) and remember it on the device. */
export async function setLanguage(lang: Language): Promise<void> {
  await i18n.changeLanguage(lang);
  try {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Persisting is best effort; the in-session switch already happened.
  }
}

/** The current UI language; re-renders the caller when it changes. */
export function useLanguage(): Language {
  const { i18n: instance } = useTranslation();
  const lang = instance.resolvedLanguage ?? instance.language;
  return isLanguage(lang) ? lang : "en";
}

export { i18n, useTranslation };
