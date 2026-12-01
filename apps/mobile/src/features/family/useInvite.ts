import { router } from "expo-router";
import { useCallback, useState } from "react";

import { createInvite } from "../../data/api/family";
import { ApiError } from "../../data/errors";
import { useTranslation } from "../../i18n";
import { isOfflineError } from "./errors";

export const ACCOUNT_FOR_INVITE = "/family/account?next=invite";

/** Create an invite code; an `account_required` answer routes to the account step instead of an error. */
export function useInvite() {
  const { t } = useTranslation();
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setCode(await createInvite());
    } catch (err) {
      if (err instanceof ApiError && err.code === "account_required") router.push(ACCOUNT_FOR_INVITE);
      else setError(isOfflineError(err) ? t("family.account.errors.offline") : t("family.invite.error"));
    } finally {
      setBusy(false);
    }
  }, [t]);

  return { code, busy, error, create };
}
