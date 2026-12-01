# Meal Planner

## Мобильное приложение / Mobile app

### Для автора: установка APK на Android

1. Откройте на телефоне ссылку на APK (её присылает разработчик; сборка: `eas build -p android --profile preview`).
2. Скачайте файл. Когда Android спросит, разрешите установку из неизвестных источников для браузера или файлового менеджера.
3. Откройте скачанный файл и нажмите «Установить». Обновления контента приходят сами (канал `preview`).

### Для девушки: iPhone и Expo Go

1. Установите бесплатное приложение **Expo Go** из App Store.
2. Откройте ссылку на проект (или отсканируйте QR-код камерой iPhone), которую пришлёт разработчик. Приложение загрузится в Expo Go.
3. Войдите по e-mail (одноразовый код) или продолжайте анонимно.

### Для разработчика

- `npm run app:env` — записывает `apps/mobile/.env.local` (URL проекта и публичный anon-ключ; файл в gitignore).
- `npm run app:test` — тесты приложения.
- `npm run app:screens` — снимки экранов.
- `npm run app:e2e` — сквозной тест на живом бэкенде (анонимный пользователь удаляется в конце).
- `npm run scripts:test` — юнит-тесты хелперов скриптов.
- Сборка APK: `cd apps/mobile && eas build -p android --profile preview`.
- OTA-обновление: `cd apps/mobile && eas update --channel preview`.

Первый раз: `eas login`, `eas init` (запишет projectId; можно также задать `EAS_PROJECT_ID`). Облачные сборки не видят `.env.local`, поэтому переменные задаются в EAS (anon-ключ публичный, но в git не хранится):

```
eas env:create --name EXPO_PUBLIC_SUPABASE_URL --value "https://<ref>.supabase.co" --environment preview --visibility plaintext
eas env:create --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "<anon key>" --environment preview --visibility sensitive
```

(то же для `--environment production`). Значения возьмите из `apps/mobile/.env.local`.

### English (short)

- **Author (Android):** open the APK link, download it, allow installs from unknown sources when asked, install.
- **Girlfriend (iPhone):** install Expo Go from the App Store, then open the project link or scan the QR code.
- **Developer:** `npm run app:env`, `npm run app:test`, `npm run app:screens`, `npm run app:e2e`; build with `eas build -p android --profile preview`; publish updates with `eas update --channel preview`. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` as EAS environment variables with `eas env:create` (see above); never commit the key.
