import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook } from "@testing-library/react-native";
import type { ReactElement, ReactNode } from "react";
import { I18nextProvider } from "react-i18next";

import { i18n, initI18n, type Language } from "../../../i18n";

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });

function Providers({ children, queryClient }: { children: ReactNode; queryClient: QueryClient }) {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
    </QueryClientProvider>
  );
}

/** Render with a fresh React Query client and i18next in `lang` (the test file mocks AsyncStorage + expo-localization). */
export async function renderMenu(ui: ReactElement, { lang = "en" }: { lang?: Language } = {}) {
  await initI18n();
  await i18n.changeLanguage(lang);
  const queryClient = client();
  return render(<Providers queryClient={queryClient}>{ui}</Providers>);
}

/** `seed` fills the fresh query client before the hook mounts (e.g. a cached plan). */
export async function renderMenuHook<T>(hook: () => T, { seed }: { seed?: (queryClient: QueryClient) => void } = {}) {
  await initI18n();
  await i18n.changeLanguage("en");
  const queryClient = client();
  seed?.(queryClient);
  return renderHook(hook, { wrapper: ({ children }) => <Providers queryClient={queryClient}>{children}</Providers> });
}
