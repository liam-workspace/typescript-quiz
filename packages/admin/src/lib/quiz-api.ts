import type {
  AddQuestionInput,
  AddSectionInput,
  DraftMutation,
  DraftOrder,
  QuizLevel,
  StimulusInput,
  TestDocument,
  UpdateSectionInput,
  ValidationResult,
  VersionDetail,
} from "@pp/common"
import { apiFetch } from "./api-client.js"

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined
    ? {}
    : {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
})

const seg = encodeURIComponent

const draft = (versionId: string) => `/admin/drafts/${seg(versionId)}`

export interface QuizCreated {
  testId: string
  versionId: string
  version: number
  revision: number
  slug: string
}

export interface Created {
  id: string
  revision: number
}

export type SectionBody = AddSectionInput & { revision: number }

export const createQuiz = (input: {
  title: string
  slug?: string
  level?: QuizLevel | null
}) => apiFetch<QuizCreated>("/admin/tests", json("POST", input))

export const importQuiz = (document: TestDocument) =>
  apiFetch<{
    testId: string
    versionId: string
    version: number
    revision: number
  }>("/admin/tests/import", json("POST", document))

export const exportQuiz = (testId: string, version?: number) =>
  apiFetch<TestDocument>(
    `/admin/tests/${seg(testId)}/export${version === undefined ? "" : `?version=${version}`}`,
  )

export const getVersion = (versionId: string) =>
  apiFetch<VersionDetail>(`/admin/versions/${seg(versionId)}`)

export const validateDraft = (versionId: string) =>
  apiFetch<ValidationResult>(`${draft(versionId)}/validation`)

export const reviseQuiz = (testId: string) =>
  apiFetch<{
    testId: string
    versionId: string
    version: number
    revision: number
  }>(`/admin/tests/${seg(testId)}/draft`, json("POST"))

export const deleteDraft = (testId: string, revision: number) =>
  apiFetch<{
    testId: string
    deletedVersion: number
    releasedCandidates: number
  }>(`/admin/tests/${seg(testId)}/draft?revision=${revision}`, json("DELETE"))

export const deleteQuiz = (testId: string) =>
  apiFetch<{ testId: string; releasedCandidates: number }>(
    `/admin/tests/${seg(testId)}`,
    json("DELETE"),
  )

export const setArchived = (testId: string, archived: boolean) =>
  apiFetch<{ testId: string; archived: boolean; archivedAt: string | null }>(
    `/admin/tests/${seg(testId)}/archive`,
    json(archived ? "PUT" : "DELETE"),
  )

export const publishQuiz = (testId: string, revision: number) =>
  apiFetch<{
    testId: string
    versionId: string
    version: number
    publishedAt: string
  }>(`/admin/tests/${seg(testId)}/publish`, json("POST", { revision }))

export const patchDraft = (
  versionId: string,
  body: { revision: number; title?: string; level?: QuizLevel | null },
) => apiFetch<DraftMutation>(draft(versionId), json("PATCH", body))

export const addSection = (versionId: string, body: SectionBody) =>
  apiFetch<Created>(`${draft(versionId)}/sections`, json("POST", body))

export const updateSection = (
  versionId: string,
  sectionId: string,
  body: UpdateSectionInput & { revision: number },
) =>
  apiFetch<DraftMutation>(
    `${draft(versionId)}/sections/${seg(sectionId)}`,
    json("PATCH", body),
  )

export const removeSection = (
  versionId: string,
  sectionId: string,
  revision: number,
) =>
  apiFetch<DraftMutation>(
    `${draft(versionId)}/sections/${seg(sectionId)}?revision=${revision}`,
    json("DELETE"),
  )

export const addGroup = (
  versionId: string,
  body: { revision: number; sectionId: string; stimulus?: StimulusInput },
) => apiFetch<Created>(`${draft(versionId)}/groups`, json("POST", body))

export const updateGroup = (
  versionId: string,
  groupId: string,
  body: { revision: number; stimulus: StimulusInput | null },
) =>
  apiFetch<DraftMutation>(
    `${draft(versionId)}/groups/${seg(groupId)}`,
    json("PATCH", body),
  )

export const removeGroup = (
  versionId: string,
  groupId: string,
  revision: number,
) =>
  apiFetch<DraftMutation>(
    `${draft(versionId)}/groups/${seg(groupId)}?revision=${revision}`,
    json("DELETE"),
  )

export const addQuestion = (
  versionId: string,
  body: AddQuestionInput & { revision: number; groupId: string },
) =>
  apiFetch<{ id: string; questionKey: string; revision: number }>(
    `${draft(versionId)}/questions`,
    json("POST", body),
  )

export const updateQuestion = (
  versionId: string,
  questionId: string,
  body: Record<string, unknown> & { revision: number },
) =>
  apiFetch<DraftMutation & { id: string }>(
    `${draft(versionId)}/questions/${seg(questionId)}`,
    json("PATCH", body),
  )

export const removeQuestion = (
  versionId: string,
  questionId: string,
  revision: number,
) =>
  apiFetch<DraftMutation>(
    `${draft(versionId)}/questions/${seg(questionId)}?revision=${revision}`,
    json("DELETE"),
  )

export const reorderDraft = (
  versionId: string,
  body: DraftOrder & { revision: number },
) => apiFetch<DraftMutation>(`${draft(versionId)}/order`, json("PUT", body))
