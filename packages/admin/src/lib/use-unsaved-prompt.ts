import { useBlocker } from "@tanstack/react-router"

/**
 * Holds in-app navigation that would leave the dirty form (another page, or another `?node=`)
 * and hands the decision to the caller (which shows a ConfirmDialog). Navigation that stays on
 * the same node is not held. No `beforeunload`: the browser Back button is out of scope.
 */
export function useUnsavedPrompt(dirty: boolean): {
  blocked: boolean
  stay: () => void
  leave: () => void
} {
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty &&
      (current.pathname !== next.pathname ||
        (current.search as { node?: unknown }).node !==
          (next.search as { node?: unknown }).node),
    enableBeforeUnload: false,
    withResolver: true,
  })

  return {
    blocked: blocker.status === "blocked",
    stay: () => blocker.reset?.(),
    leave: () => blocker.proceed?.(),
  }
}
