/* eslint-disable max-classes-per-file -- One error vocabulary for draft authoring. */
import type { DraftViolation } from "@pp/common"

/** The draft moved on: another writer got there first. `revision` is the current one. */
export class DraftChangedError extends Error {
  constructor(readonly revision: number) {
    super(`draft_changed (revision ${revision})`)
  }
}

export class DraftVersionNotFoundError extends Error {}

/** The version or question does not exist, or the question belongs elsewhere. */
export class DraftQuestionNotFoundError extends Error {}

export class PublishedVersionMutationError extends Error {}

export class DraftNodeNotFoundError extends Error {
  constructor(readonly kind: "section" | "group" | "question", readonly id: string) {
    super(`${kind} ${id} not found in this draft`)
  }
}

export class DraftExistsError extends Error {}

export class QuizNotFoundError extends Error {}

export class QuizPublishedError extends Error {}

export class OnlyVersionError extends Error {}

export class NoPublishedVersionError extends Error {}

export class SlugTakenError extends Error {}

export class MathQuestionLockedError extends Error {}

export class QuestionKeyTakenError extends Error {}

export class MediaNotFoundError extends Error {}

export class InvalidOrderError extends Error {}

/** The change would leave a figure or playback rule broken: nothing is written. */
export class DraftRuleError extends Error {
  constructor(readonly violations: DraftViolation[]) {
    super(violations.map((v) => v.rule).join(", "))
  }
}
