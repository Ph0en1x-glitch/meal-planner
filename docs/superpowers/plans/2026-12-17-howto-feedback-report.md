# Part 4e: how-to tutorial and «Вопросы и предложения» (report)

Date: 2026-12-17 · Branch: `feat/help` · Spec: `docs/superpowers/specs/2026-12-17-howto-feedback-design.md`

## What was built

### «Как пользоваться» (how-to tutorial)
- **`src/features/howto/howtoFlag.ts`** stores one flag per user and per mode in AsyncStorage: `mp.howtoSeen.<week|today>.<userId>`. It follows the pattern of `onboardingFlag.ts`: an in-memory map, listeners and `useSyncExternalStore`. `useHowtoAuto(mode, enabled)` returns `{ visible, dismiss }`. It shows the tutorial only for a signed-in user whose flag has been read as "not seen". If the flag cannot be read, it counts as seen, so the app never nags.
- **`src/features/howto/HowtoOverlay.tsx`** is a transparent RN `Modal` with an ink-tinted backdrop and a white card (radius 27) pinned to the bottom. It has progress dots, which carry the screen-reader label «Шаг N из M». It also has «Пропустить», plus «Далее» that becomes «Начать» on the last screen. Each screen fades in, and the system back button closes the overlay.
- **`src/features/howto/demos.tsx`** holds the looping demos. Each is drawn with react-native-svg and animated by Reanimated: one shared value `t` loops from 0 to 1 (`withRepeat(withTiming)`), and every element reads it through clamped keyframes.
  - Week: the swipe carousel (the same geometry as the hero: 0.6 side scale and rotation), tap → the plate grows, swipe down → a new plate and the «Вернуть» snackbar, and the shared list (a tick, a strike-through and a family avatar).
  - Today: the questions (chips selected in turn, then a plate pops in), and swipe down → a new plate → tap.
  - With `useReducedMotion()`, `t` is fixed at a still "pose" that shows the gesture midway.
  - Every demo is a single accessible `image` with its own description (`howto.*.a11y`).
- **Auto-open:**
  - In `MenuScreen` (week mode), it opens once a plan is on screen. It does not open over the empty "make a menu" state.
  - In `TodayScreen`, it opens once the pick query has settled. The questions sheet, which onboarding's "today" finish requests, waits until the tutorial is closed, so only one modal is open at a time.
- **Reopen:** Семья → «Как пользоваться» opens the tutorial for the Меню mode currently in use (week by default) and marks that mode as seen when it is closed.

### «Вопросы и предложения» (feedback)
- **`src/config/feedback.ts`** holds `FEEDBACK_EMAIL = "phoenix.it.contact@gmail.com"` and two pure functions, `feedbackBody(info)` and `feedbackMailto(info)`. The body is three blank lines, then `— <Служебная информация> —`, `App: <version>`, `Platform: <OS> <version>` and `Language: <lang>`. The subject and body are percent-encoded with `encodeURIComponent`.
- **`src/features/family/Feedback.tsx`**:
  - `useFeedback()` builds the URL from `expo-constants` (`expoConfig.version`), `Platform.OS`/`Platform.Version` and the app language, then calls `Linking.openURL`.
  - If that rejects (no mail app), `<FeedbackFallback>` shows the address, which is selectable, with «Скопировать» (`expo-clipboard`) and «Скопировано» feedback.
- **Семья rows:** Войти по коду · Настройки · **Как пользоваться** · **Вопросы и предложения** · О приложении.

### i18n
- The new namespaces `howto.*` and `feedback.*` are in ru, cs and en, and they are on the allowlist in `i18n.test.ts`. The subject is «Planeat — вопрос или предложение» / «Planeat — dotaz nebo návrh» / «Planeat — question or suggestion», as the spec says.

## Native-module constraint
- No dependency was added. `apps/mobile/package.json`, the root `package.json` and `package-lock.json` are unchanged (`git diff --quiet HEAD` passes).
- The new code imports only react-native, reanimated, react-native-svg, safe-area-context, expo-constants, expo-clipboard and AsyncStorage, which are already installed.

## Tests (TDD)
- `src/config/feedback.test.ts` (5 tests): the address, the encoded subject, the escaping of `& = ? # +`, the order of the body and the service block, and `?` for unknown values.
- `src/features/howto/howto.test.tsx` (9 tests):
  - next and skip;
  - the 4 week screens and 2 today screens, with «Начать» closing;
  - the screen-reader label;
  - shown once per mode and not again after dismissal, including after a simulated restart;
  - week and today flags kept apart, and per-user flags;
  - the real `MenuScreen`: shown over a week with a plan, not shown over the empty week, and not shown again after «Начать»;
  - today mode: the tutorial comes before the requested questions sheet, which opens after the skip.
  - A mutation check confirmed that the gating tests fail when the gating is removed.
- `src/features/family/family.test.tsx` (+5 tests): reopening from Семья (also when already seen, starting from screen 1), the today tutorial when the mode is today, mailto with the right subject and body (en and ru), and the copy fallback when `openURL` rejects.
- The shared Reanimated jest mock gained `withRepeat`, `withSequence`, `withDelay`, `Easing`, `useReducedMotion` and `FadeIn`/`FadeOut`. The family test files now mock Reanimated.
- Results: `npm run app:test` passes 45 suites and 362 tests (343 before this work). `tsc --noEmit` is clean.

## Screenshots
- `scripts/app-screens.mjs` gained `HELP_ROUTES`:
  - `menu-howto`, `menu-howto-tap`, `menu-howto-down` and `menu-howto-list` (week, with «Далее» pressed n times);
  - `menu-today-howto` and `menu-today-howto-plate`;
  - `family-rows`, `family-howto` (live animation), and `family-feedback` (`window.open` throws, so the fallback card shows).
- The howto shots emulate reduced motion, so each frame is the still pose.
- Every other signed-in route now sets both tutorial flags, so existing shots are unchanged. I checked this on `menu` and `menu-today`, and the full default set of 29 shots ran with no page errors.
- Files are in `apps/mobile/.screens/` (ru), with en and cs samples in `.screens/en/` and `.screens/cs/`.

## Concerns / follow-ups
- **Brand name:** the subject uses «Planeat» as the spec says, but `common.appName` is still «Меню на неделю» / «Weekly Menu», so the brand name is inconsistent.
- **Android 11+:** on newer Android versions, `Linking.openURL("mailto:…")` normally opens the chooser. If there is no mail app, it rejects and the fallback shows. Only the web build and jest were tested, not a device.
- **Animations on device:** they have been checked only on the web export and in jest. Frame pacing on a real Android device is unverified.
- **Web focus ring:** on web, the Modal focuses «Пропустить» first and draws a focus ring around it. This happens only on web.

## Review fixes (second pass)

1. **Questions vs. the tutorial.** `useHowtoAuto` now also returns `ready`, which is true when there is no user or the flag has been read. On «Сегодня», the questions sheet that onboarding asks for opens only when the pick query has settled, `ready` is true and the tutorial is not showing. So the sheet never opens first and then gets covered.
   - I did not use the suggested `enabled && …`, because the load-error state also disables the tutorial (fix 4), and that would block the sheet there.
   - Tests: the questions stay closed while `todayGet` is pending; and they stay closed while the flag read is held, after which the tutorial opens first.
2. **Week vs. the new-menu sheet.** The week tutorial waits while the new-menu sheet is open, and for `SHEET_CLOSE_MS` (350 ms) after it closes. Test: the flag read is held, the sheet opens, then the flag read is released. The tutorial stays hidden until 350 ms after «Отмена».
3. **Focus.** `useHowtoAuto` is gated on expo-router's `useIsFocused`, so neither auto-tutorial opens on a screen that is not in focus. The menu test mock gained a `focus` switch. Test: nothing shows while unfocused; the tutorial opens once the screen is focused.
4. **Load error.** The «Сегодня» tutorial is not enabled while the query is in error. Test included.
5. **Copy fallback.** The card at the bottom of Семья is replaced by the screen's existing `useConfirm` dialog, so it is visible wherever the page is scrolled. The dialog has the title, the address, «Скопировать» (copies the address) and «Отмена». Tests cover both the dialog shown when opening mail fails and no dialog when it succeeds. The unused `feedback.copied` key is removed.
6. **Platform line.** `platformLabel()` gives «Android 14 (API 34)» from a small built-in table of API levels 21–36, and «Android API N» for a level outside the table. On iOS it gives «iOS 17.4». Tested.
7. **Screen-reader text.** `howto.today.plate.a11y` now mentions the tap that opens the recipe, in ru, cs and en.

Mutation checks: removing the sheet gate, the questions gate or the error gate each makes a test fail.

Results: 45 suites and 369 tests pass, and tsc is clean. Dependencies are unchanged. I retook `menu`, `menu-today`, `menu-howto`, `menu-today-howto`, `menu-today-howto-plate` and `family-feedback` (which now shows the dialog) and looked at them.
