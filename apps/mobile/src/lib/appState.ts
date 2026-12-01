import { AppState, type AppStateStatus } from "react-native";

/** Calls `listener` each time the app comes back to the foreground (AppState → "active"). */
export function subscribeResume(listener: () => void): () => void {
  let last: AppStateStatus | string | null | undefined = AppState.currentState;
  const sub = AppState.addEventListener("change", (next) => {
    const resumed = next === "active" && last !== "active";
    last = next;
    if (resumed) listener();
  });
  return () => sub.remove();
}
