import type {
  AdminMediaItem,
  AdminMediaPage,
  UploadTicketStatus,
} from "@pp/common"
import { ApiError, apiFetch, authedFetch, parseResponse } from "./api-client.js"
import { readProblem } from "./problem.js"

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

const KINDS: Record<string, "audio" | "image"> = {
  mp3: "audio",
  wav: "audio",
  png: "image",
  jpg: "image",
  jpeg: "image",
  webp: "image",
}

export const kindOfFile = (file: File): "audio" | "image" | null =>
  KINDS[file.name.split(".").pop()?.toLowerCase() ?? ""] ?? null

/** The prototype's wording; null means the file may be sent. */

export function checkUpload(
  file: File,
  expected?: "audio" | "image",
): string | null {
  const kind = kindOfFile(file)

  if (!kind) {
    return `${file.name} is not a supported type.`
  }

  if (expected && kind !== expected) {
    return expected === "audio"
      ? "This upload expects a recording (MP3 or WAV)."
      : "This upload expects a picture (PNG, JPEG or WebP)."
  }

  return file.size > MAX_UPLOAD_BYTES
    ? `${file.name} is larger than 20 MB.`
    : null
}

// An ApiError, so describeProblem() and the sign-in redirect treat an upload like any other call.
export class UploadFailure extends ApiError {
  public readonly type: string

  public constructor(status: number, type: string, title: string) {
    super({ type, title, status }, status, title)
    this.type = type
  }
}

export type UploadedMedia = AdminMediaItem & { duplicate: boolean }

export async function uploadMedia(input: {
  file: File
  kind: "audio" | "image"
  ticketId?: string
}): Promise<UploadedMedia> {
  const body = new FormData()

  body.set("kind", input.kind)

  if (input.ticketId) {
    body.set("ticketId", input.ticketId)
  }

  body.set("file", input.file)

  const response = await authedFetch()("/api/admin/media", {
    method: "POST",
    body,
  }).catch(() => null)

  if (!response) {
    throw new UploadFailure(
      0,
      "network",
      "The upload failed. Check your connection and choose the file again.",
    )
  }

  return parseResponse<UploadedMedia>(response, (failure, status) => {
    const problem = readProblem(failure)

    return new UploadFailure(
      status,
      problem?.type ?? "error",
      problem?.title ?? "The upload failed.",
    )
  })
}

export const listMedia = (
  query: {
    kind?: "audio" | "image"
    search?: string
    cursor?: string | null
    limit?: number
  } = {},
) => {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(query)) {
    const text = String(value ?? "")

    if (text !== "") {
      params.set(key, text)
    }
  }

  return apiFetch<AdminMediaPage>(
    `/admin/media${params.size > 0 ? `?${params}` : ""}`,
  )
}

export const previewUrl = (id: string) =>
  apiFetch<{ url: string; expiresAt: string }>(
    `/admin/media/${encodeURIComponent(id)}/preview-url`,
  )

export const getUploadTicket = (id: string) =>
  apiFetch<UploadTicketStatus>(
    `/admin/media/upload-tickets/${encodeURIComponent(id)}`,
  )
