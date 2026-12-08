import { listAllAdminLearners } from "./admin-api.js"
import type { AdminLearnerSummary } from "./api-types.js"
import { shortId } from "./format.js"

export interface LearnerDirectory {
  readonly nameOf: (learnerId: string) => string
}

const NAME_PAGES = 5

// The result rows carry a learner id and no name, so names come from the
// learner list. An id that is not in it still gets a stable label.
export function directoryOf(
  learners: readonly AdminLearnerSummary[],
): LearnerDirectory {
  const names = new Map(
    learners.map((learner) => [learner.id, learner.displayName]),
  )

  return { nameOf: (id) => names.get(id) ?? `Learner ${shortId(id)}` }
}

// A failed or partial read degrades to short ids; it never fails the screen.
export async function loadLearnerDirectory(): Promise<LearnerDirectory> {
  try {
    const { items } = await listAllAdminLearners(NAME_PAGES)

    return directoryOf(items)
  } catch {
    return directoryOf([])
  }
}
