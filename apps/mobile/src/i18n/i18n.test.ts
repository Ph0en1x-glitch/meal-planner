import ru from "./ru.json";
import cs from "./cs.json";
import en from "./en.json";

type Tree = { [k: string]: string | Tree };

function leaves(tree: Tree, prefix = ""): [string, unknown][] {
  return Object.entries(tree).flatMap(([k, v]) =>
    v !== null && typeof v === "object"
      ? leaves(v as Tree, `${prefix}${k}.`)
      : [[`${prefix}${k}`, v] as [string, unknown]],
  );
}

const NAMESPACES = ["common", "tabs", "onboarding", "menu", "recipe", "list", "pantry", "family", "today", "howto", "feedback"];
const files = { ru, cs, en } as Record<string, Tree>;

describe("translations", () => {
  const keySets = Object.fromEntries(
    Object.entries(files).map(([lang, tree]) => [lang, leaves(tree).map(([k]) => k).sort()]),
  );

  it("have identical deep key sets in ru, cs and en", () => {
    expect(keySets.cs).toEqual(keySets.ru);
    expect(keySets.en).toEqual(keySets.ru);
    expect(keySets.ru?.length).toBeGreaterThan(0);
  });

  it("have no empty or non-string values", () => {
    for (const [lang, tree] of Object.entries(files)) {
      for (const [key, value] of leaves(tree)) {
        expect({ lang, key, ok: typeof value === "string" && value.trim().length > 0 }).toEqual({
          lang, key, ok: true,
        });
      }
    }
  });

  it("only use feature namespaces at the top level", () => {
    for (const tree of Object.values(files)) {
      for (const ns of Object.keys(tree)) expect(NAMESPACES).toContain(ns);
    }
  });

  it("name all four tabs", () => {
    for (const tree of Object.values(files)) {
      expect(Object.keys(tree.tabs as Tree).sort()).toEqual(["family", "list", "menu", "pantry"]);
    }
  });
});

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "cs-CZ", languageCode: "cs" }] }));

describe("language selection", () => {
  // Imported lazily so the mocks above apply.
  const mod = () => require("./index") as typeof import("./index");
  const storage = () => {
    const m = require("@react-native-async-storage/async-storage");
    return (m.default ?? m) as {
      getItem(k: string): Promise<string | null>;
      setItem(k: string, v: string): Promise<void>;
      clear(): Promise<void>;
    };
  };

  beforeEach(() => storage().clear());

  it("maps device locales: cs* → cs, ru* → ru, else en", () => {
    const { languageFromLocale } = mod();
    expect(languageFromLocale("cs-CZ")).toBe("cs");
    expect(languageFromLocale("cs")).toBe("cs");
    expect(languageFromLocale("ru-RU")).toBe("ru");
    expect(languageFromLocale("uk-UA")).toBe("en");
    expect(languageFromLocale("de")).toBe("en");
    expect(languageFromLocale(undefined)).toBe("en");
  });

  it("starts from the device locale when nothing is stored", async () => {
    const { initI18n, i18n } = mod();
    await initI18n();
    expect(i18n.language).toBe("cs");
    expect(i18n.t("tabs.menu")).toBe(cs.tabs.menu);
  });

  it("switches mid-session and persists the choice", async () => {
    const { initI18n, setLanguage, i18n, LANGUAGE_STORAGE_KEY } = mod();
    await initI18n();
    await setLanguage("ru");
    expect(i18n.language).toBe("ru");
    expect(i18n.t("tabs.list")).toBe(ru.tabs.list);
    expect(await storage().getItem(LANGUAGE_STORAGE_KEY)).toBe("ru");
  });

  it("prefers the persisted language over the device locale", async () => {
    const { initI18n, i18n, LANGUAGE_STORAGE_KEY } = mod();
    await storage().setItem(LANGUAGE_STORAGE_KEY, "en");
    await initI18n();
    expect(i18n.language).toBe("en");
  });
});
