import type {
  DraftOrder,
  VersionDetail,
  VersionGroup,
  VersionQuestion,
  VersionSection,
} from "@pp/common"
import type { NodeRef } from "./node-ref.js"

export interface FoundNode {
  section?: VersionSection
  group?: VersionGroup
  question?: VersionQuestion
}

export function findNode(
  detail: VersionDetail,
  ref: NodeRef,
): FoundNode | null {
  if (ref.kind === "settings") {
    return {}
  }

  for (const section of detail.sections) {
    if (ref.kind === "s" && section.id === ref.id) {
      return { section }
    }

    for (const group of section.groups) {
      if ((ref.kind === "g" || ref.kind === "nq") && group.id === ref.id) {
        return { section, group }
      }

      const question = group.questions.find((item) => item.id === ref.id)

      if (ref.kind === "q" && question) {
        return { section, group, question }
      }
    }
  }

  return null
}

function swapped(
  ids: readonly string[],
  id: string,
  direction: -1 | 1,
): string[] | null {
  const from = ids.indexOf(id)
  const to = from + direction

  if (from < 0 || to < 0 || to >= ids.length) {
    return null
  }

  const next = [...ids]

  ;[next[from], next[to]] = [next[to], next[from]]

  return next
}

/** The reorder request that moves one item a step; null at an end or for an unknown id. */
// oxlint-disable-next-line max-params -- the plan fixes this four-argument signature for its callers and tests
export function moveInOrder(
  detail: VersionDetail,
  kind: "s" | "g" | "q",
  id: string,
  direction: -1 | 1,
): DraftOrder | null {
  if (kind === "s") {
    const sections = swapped(
      detail.sections.map((section) => section.id),
      id,
      direction,
    )

    return sections ? { sections } : null
  }

  for (const section of detail.sections) {
    if (kind === "g") {
      const groups = swapped(
        section.groups.map((group) => group.id),
        id,
        direction,
      )

      if (groups) {
        return { groups: { [section.id]: groups } }
      }
    } else {
      for (const group of section.groups) {
        const questions = swapped(
          group.questions.map((question) => question.id),
          id,
          direction,
        )

        if (questions) {
          return { questions: { [group.id]: questions } }
        }
      }
    }
  }

  return null
}

export function outlineLabel(detail: VersionDetail): Map<string, string> {
  const labels = new Map<string, string>()
  let number = 0

  for (const section of detail.sections) {
    for (const group of section.groups) {
      for (const question of group.questions) {
        number += 1
        labels.set(
          question.id,
          `${String(number)}. ${question.prompt.replace(/\s+/gu, " ").trim()}`,
        )
      }
    }
  }

  return labels
}
