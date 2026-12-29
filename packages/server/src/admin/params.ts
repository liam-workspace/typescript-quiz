import { HttpStatus } from "@nestjs/common"
import { ProblemException } from "../attempts/problem.exception.js"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: string): boolean => UUID_PATTERN.test(value)

const notFound = (type: string, title: string): ProblemException =>
  new ProblemException({ type, title, status: HttpStatus.NOT_FOUND })

export const learnerNotFound = () => notFound("learner_not_found", "No such learner exists.")

export const testNotFound = () => notFound("test_not_found", "No such test exists.")

export const apiTokenNotFound = () => notFound("api_token_not_found", "No such API token exists.")
