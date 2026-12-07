import { useBlocker } from "@tanstack/react-router"

/**
 * Holds in-app navigation while there are unsaved changes and hands the decision to the
 * caller (which shows a ConfirmDialog). No `beforeunload`: the browser Back button is out of scope.
 */
export function useUnsavedPrompt(dirty: boolean): {
  blocked: boolean
  stay: () => void
  leave: () => void
} {
  const blocker = useBlocker({
    shouldBlockFn: () => dirty,
    enableBeforeUnload: false,
    withResolver: true,
  })

  return {
    blocked: blocker.status === "blocked",
    stay: () => blocker.reset?.(),
    leave: () => blocker.proceed?.(),
  }
}
