import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";

import { i18n, initI18n, type Language } from "../../../i18n";

/**
 * Render with a fresh React Query client and i18next in `lang`. The calling test file must mock
 * AsyncStorage and expo-localization (jest.mock is per file).
 */
export async function renderWithProviders(ui: ReactElement, { lang = "en" }: { lang?: Language } = {}) {
  await initI18n();
  await i18n.changeLanguage(lang);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </QueryClientProvider>,
  );
}
