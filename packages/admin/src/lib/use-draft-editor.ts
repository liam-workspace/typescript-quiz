import type { VersionDetail } from "@pp/common"
import { useRef, useState } from "react"
import { describeProblem, problemOf } from "./problem.js"
import { getVersion } from "./quiz-api.js"

export const BUSY_RETRIES = 2

export const BUSY_DELAY_MS = 300

export interface DraftEditor {
  detail: VersionDetail
  busy: boolean
  error: string | null
  /** The newer revision another writer saved, while this screen still shows the old one. */
  conflict: number | null
  /** One write at a time: a call made while another is running is ignored and returns false. */
  apply(change: (revision: number) => Promise<unknown>): Promise<boolean>
  reload(): Promise<boolean>
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

async function runWithRetry(
  change: (revision: number) => Promise<unknown>,
  revision: number,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- each retry must wait for the previous attempt to fail
      await change(revision)

      return
    } catch (caught) {
      if (problemOf(caught)?.type !== "busy_try_again" || attempt >= BUSY_RETRIES) {
        throw caught
      }

      // oxlint-disable-next-line no-await-in-loop -- the pause is the point of the retry
      await pause(BUSY_DELAY_MS)
    }
  }
}

export function useDraftEditor(initial: VersionDetail): DraftEditor {
  const [detail, setDetail] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<number | null>(null)
  const inFlight = useRef(false)

  async function reload(): Promise<boolean> {
    try {
      setDetail(await getVersion(initial.versionId))
      setConflict(null)
      setError(null)

      return true
    } catch (caught) {
      setError(describeProblem(caught))

      return false
    }
  }

  async function apply(
    change: (revision: number) => Promise<unknown>,
  ): Promise<boolean> {
    if (inFlight.current) {
      return false
    }

    inFlight.current = true
    setBusy(true)
    setError(null)

    try {
      await runWithRetry(change, detail.revision)
      setDetail(await getVersion(initial.versionId))
      setConflict(null)

      return true
    } catch (caught) {
      const problem = problemOf(caught)

      if (problem?.type === "draft_changed") {
        setConflict(problem.revision ?? detail.revision + 1)
      } else {
        setError(describeProblem(caught))
      }

      return false
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return { detail, busy, error, conflict, apply, reload }
}
