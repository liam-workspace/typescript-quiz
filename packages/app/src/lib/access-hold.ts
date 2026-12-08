import { currentSubject } from "./attempt/owner.js"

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

interface StoredHold {
  readonly reason: HoldReason
  /** The learner the refusal was for; another account never sees this hold. */
  readonly sub: string | null
}

function parseHold(raw: string | null): StoredHold | null {
  if (raw === null) {
    return null
  }

  try {
    const value: unknown = JSON.parse(raw)

    if (
      typeof value === "object" &&
      value !== null &&
      "reason" in value &&
      typeof value.reason === "string" &&
      REASONS.includes(value.reason) &&
      "sub" in value &&
      (value.sub === null || typeof value.sub === "string")
    ) {
      return { reason: value.reason as HoldReason, sub: value.sub }
    }
  } catch {
    // Not ours (or an older bare value): no hold. The next refusal re-holds.
  }

  return null
}

/**
 * Persisted so a reload still knows. Losing it is harmless: the next request
 * is refused again and holds again. Storage may be blocked or missing; the
 * store then works in memory.
 *
 * Keyed by `sub`: the hold records which learner was refused and is only seen
 * while that learner is the signed-in one, so a sibling who signs in on the
 * same phone is not shown "Your practice is paused" on the other's behalf.
 */
export function createAccessHoldStore(
  storage: Storage_ | null,
  currentSub: () => string | null = currentSubject,
): AccessHoldStore {
  const listeners = new Set<() => void>()
  const read = (): StoredHold | null => {
    try {
      return parseHold(storage?.getItem(KEY) ?? null)
    } catch {
      return null
    }
  }
  let current: StoredHold | null = read()

  function set(next: StoredHold | null): void {
    if (next?.reason === current?.reason && next?.sub === current?.sub) {
      return
    }

    current = next

    try {
      if (next === null) {
        storage?.removeItem(KEY)
      } else {
        storage?.setItem(KEY, JSON.stringify(next))
      }
    } catch {
      // Memory is enough.
    }

    for (const listener of [...listeners]) {
      listener()
    }
  }

  return {
    get: () =>
      current !== null && current.sub === currentSub() ? current.reason : null,
    hold: (reason) => {
      set({ reason, sub: currentSub() })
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
