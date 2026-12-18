# Raciona

Raciona — сбалансированный рацион на неделю для всей семьи: меню, остатки и один список покупок. / A balanced weekly ration for the family: meals, leftovers and one shopping list.

## Мобильное приложение / Mobile app

### Для автора: установка APK на Android

1. Откройте на телефоне ссылку на APK (её присылает разработчик; сборка: `eas build -p android --profile preview`).
2. Скачайте файл. Когда Android спросит, разрешите установку из неизвестных источников для браузера или файлового менеджера.
3. Откройте скачанный файл и нажмите «Установить». Обновления контента приходят сами (канал `preview`).

### Для девушки: iPhone и Expo Go

1. Установите бесплатное приложение **Expo Go** из App Store. Возможно, понадобится бесплатный аккаунт Expo: автор приглашает его в свой аккаунт Expo (expo.dev → Members), и тогда проект открывается в Expo Go после входа в этот аккаунт.
2. Откройте ссылку на проект (или отсканируйте QR-код камерой iPhone), которую пришлёт автор. Приложение загрузится в Expo Go.
3. Автор создаёт код семьи у себя: вкладка «Семья» → «Пригласить» (код действует 7 дней).
4. На стартовом экране нажмите «У меня есть код семьи», введите свой e-mail, затем 6-значный код из письма, затем код семьи (8 символов). Откроется общее меню.

Вход по e-mail (и поэтому семьи) работает только после того, как в Supabase настроен SMTP Brevo и заново запущен `npm run auth:configure` (см. docs/backend.md, «Email and sign-in»).

### Для разработчика

- `npm run app:env` — записывает `apps/mobile/.env.local` (URL проекта и публичный anon-ключ; файл в gitignore).
- `npm run app:test` — тесты приложения.
- `npm run app:screens` — снимки экранов.
- `npm run app:e2e` — сквозной тест на живом бэкенде (анонимный пользователь удаляется в конце).
- `npm run scripts:test` — юнит-тесты хелперов скриптов.
- Сборка APK: `cd apps/mobile && eas build -p android --profile preview`.
- OTA-обновление: `cd apps/mobile && eas update --channel preview --environment preview` (переменные берутся из окружения EAS `preview`).

Первый раз: `eas login`, затем `eas init`. Конфиг динамический (`app.config.ts`), поэтому `eas init` не может сам записать projectId: скопируйте показанный id в `apps/mobile/eas-project.json` (`{ "projectId": "<id>" }`) и закоммитьте — он не секретный. Из него берутся `extra.eas.projectId` и `updates.url`; переменная `EAS_PROJECT_ID` его переопределяет. Android-сборка сверяет обновления по версии приложения (`appVersion`), iOS в Expo Go — по рантайму SDK (`exposdk:58.0.0`). Облачные сборки не видят `.env.local`, поэтому переменные задаются в EAS (anon-ключ публичный, но в git не хранится; сборка без `EXPO_PUBLIC_SUPABASE_ANON_KEY` падает сразу):

```
eas env:create --name EXPO_PUBLIC_SUPABASE_URL --value "https://<ref>.supabase.co" --environment preview --visibility plaintext
eas env:create --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "<anon key>" --environment preview --visibility sensitive
```

(то же для `--environment production`). Значения возьмите из `apps/mobile/.env.local`.

### English (short)

- **Author (Android):** open the APK link, download it, allow installs from unknown sources when asked, install.
- **Girlfriend (iPhone):** install Expo Go from the App Store (she may need a free Expo account invited to the author's Expo account to open the project), then open the project link or scan the QR code. The author creates a code in Семья → «Пригласить»; she taps «У меня есть код семьи», enters her email, then the 6-digit code from the email, then the family code.
- **Email sign-in, and therefore families, works only after Brevo SMTP is set in the Supabase dashboard and `npm run auth:configure` is re-run.**
- **Developer:** `npm run app:env`, `npm run app:test`, `npm run app:screens`, `npm run app:e2e`; build with `eas build -p android --profile preview`; publish updates with `eas update --channel preview --environment preview`. After `eas init`, put the project id into `apps/mobile/eas-project.json`. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` as EAS environment variables with `eas env:create` (see above); never commit the key.
