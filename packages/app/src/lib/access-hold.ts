export type HoldReason = "student_disabled" | "role_not_granted"

const KEY = "pp.access-hold"
const REASONS: readonly string[] = ["student_disabled", "role_not_granted"]

/**
 * The two refusals that say "this ACCOUNT may not use the app right now", not
 * "this request is wrong". Everything else that is a 403 (`not_your_attempt`,
 * `admin_required`, ...) stays final. Work refused for these two is HELD, never
 * discarded: the pause can be lifted, and the child's answers must survive it.
 */
export function holdReasonOf(status: number, body: unknown): HoldReason | null {
  if (
    status !== 403 ||
    typeof body !== "object" ||
    body === null ||
    !("type" in body)
  ) {
    return null
  }

  const { type } = body

  return typeof type === "string" && REASONS.includes(type)
    ? (type as HoldReason)
    : null
}

type Storage_ = Pick<Storage, "getItem" | "setItem" | "removeItem">

export interface AccessHoldStore {
  get(): HoldReason | null
  hold(reason: HoldReason): void
  release(): void
  subscribe(listener: () => void): () => void
}

/**
 * Persisted so a reload still knows. Losing it is harmless: the next request
 * is refused again and holds again. Storage may be blocked or missing; the
 * store then works in memory.
 */
export function createAccessHoldStore(
  storage: Storage_ | null,
): AccessHoldStore {
  const listeners = new Set<() => void>()
  const read = (): HoldReason | null => {
    try {
      const value = storage?.getItem(KEY) ?? null

      return value !== null && REASONS.includes(value)
        ? (value as HoldReason)
        : null
    } catch {
      return null
    }
  }
  let current: HoldReason | null = read()

  function set(next: HoldReason | null): void {
    if (next === current) {
      return
    }

    current = next

    try {
      if (next === null) {
        storage?.removeItem(KEY)
      } else {
        storage?.setItem(KEY, next)
      }
    } catch {
      // Memory is enough.
    }

    for (const listener of [...listeners]) {
      listener()
    }
  }

  return {
    get: () => current,
    hold: (reason) => {
      set(reason)
    },
    release: () => {
      set(null)
    },
    subscribe(listener) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
  }
}

function browserStorage(): Storage_ | null {
  try {
    return globalThis.localStorage
  } catch {
    return null
  }
}

export const accessHold: AccessHoldStore =
  createAccessHoldStore(browserStorage())
