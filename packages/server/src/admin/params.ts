import { HttpStatus } from "@nestjs/common"
import type { Clock } from "@pp/common"
import { ProblemException } from "../attempts/problem.exception.js"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: string): boolean => UUID_PATTERN.test(value)

/** The server's calendar day (UTC): the "today" that decides overdue. */
export const calendarDay = (clock: Clock): string => clock.now().toISOString().slice(0, 10)

const notFound = (type: string, title: string): ProblemException =>
  new ProblemException({ type, title, status: HttpStatus.NOT_FOUND })

export const learnerNotFound = () => notFound("learner_not_found", "No such learner exists.")

export const testNotFound = () => notFound("test_not_found", "No such test exists.")
