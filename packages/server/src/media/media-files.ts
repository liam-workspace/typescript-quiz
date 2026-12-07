import { createHash } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { resolve, sep } from "node:path"
import type { MediaKind } from "@pp/db/admin"

/**
 * The inverse of `media.controller.ts`'s MIME_TYPES: the serving route picks a
 * Content-Type from the stored file's EXTENSION, so an unknown extension would be
 * served as application/octet-stream and `<audio>` would refuse it. SVG is
 * deliberately absent: raw author SVG is never stored or served as a file.
 */
export const EXTENSION_BY_MIME: Readonly<
  Record<string, { kind: MediaKind; extension: string } | undefined>
> = {
  "audio/mpeg": { kind: "audio", extension: "mp3" },
  "audio/wav": { kind: "audio", extension: "wav" },
  "image/png": { kind: "image", extension: "png" },
  "image/jpeg": { kind: "image", extension: "jpg" },
  "image/webp": { kind: "image", extension: "webp" },
}

export const checksumOf = (buffer: Buffer): string =>
  createHash("sha256").update(buffer).digest("hex")

export const storedNameFor = (checksum: string, extension: string): string =>
  `${checksum}.${extension}`

export async function writeMediaFile(
  mediaRootResolved: string,
  storedName: string,
  buffer: Buffer,
): Promise<void> {
  const target = resolve(mediaRootResolved, storedName)

  if (!target.startsWith(mediaRootResolved + sep)) {
    throw new Error(`resolved media path escaped mediaRoot: ${target}`)
  }

  await mkdir(mediaRootResolved, { recursive: true })
  await writeFile(target, buffer)
}

// oxlint-disable-next-line no-control-regex -- stripping control characters from a filename is the point
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/gu
const MAX_ORIGINAL_NAME = 200

export function cleanOriginalName(name: unknown): string | null {
  if (typeof name !== "string") {
    return null
  }

  const base =
    name.replace(CONTROL_CHARACTERS, "").split(/[\\/]/u).pop()?.trim() ?? ""

  return base === "" ? null : base.slice(0, MAX_ORIGINAL_NAME)
}
