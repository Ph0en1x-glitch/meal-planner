import { useEffect } from "react";
import type { StyleProp, ViewStyle } from "react-native";

import { Snackbar } from "../../components/Snackbar";
import { useTranslation } from "../../i18n";
import { useTodayPick } from "./useTodayPick";

/** How long an undo's error stays up. */
const MESSAGE_MS = 3500;

/**
 * «Блюдо заменено · Вернуть» after a reroll, and the undo's error if it fails (the previous dish no
 * longer fits). The menu pins it above the tab bar, outside the page scroll, like the week's toast.
 */
export function TodaySnackbar({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation();
  const pick = useTodayPick();
  const { undoError, dismissUndoError } = pick;

  useEffect(() => {
    if (!undoError) return;
    const timer = setTimeout(dismissUndoError, MESSAGE_MS);
    return () => clearTimeout(timer);
    // dismissUndoError changes every render; the timer belongs to the message.
  }, [undoError]); // eslint-disable-line react-hooks/exhaustive-deps

  if (pick.undo) {
    return (
      <Snackbar
        style={style}
        testID="today-undo-bar"
        text={t("today.undo.text")}
        actionLabel={t("today.undo.action")}
        actionTestID="today-undo"
        onAction={pick.undoReroll}
        actionDisabled={pick.busy}
      />
    );
  }
  if (undoError) return <Snackbar style={style} testID="today-undo-error" text={undoError} />;
  return null;
}
