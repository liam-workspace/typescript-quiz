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

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff]
const ID3_SIGNATURE = [0x49, 0x44, 0x33]
const MP3_SYNC_MASK = 0xe0

const startsWith = (buffer: Buffer, signature: readonly number[], offset = 0): boolean =>
  buffer.length >= offset + signature.length &&
  signature.every((byte, index) => buffer[offset + index] === byte)

const hasTag = (buffer: Buffer, offset: number, tag: string): boolean =>
  buffer.length >= offset + tag.length && buffer.toString("latin1", offset, offset + tag.length) === tag

/**
 * The type the bytes actually are, from their leading signature, or null when
 * they are none of the accepted types. The declared multipart Content-Type is
 * client-controlled; this is what the stored file is served as.
 */
export function detectMediaType(buffer: Buffer): string | null {
  if (startsWith(buffer, PNG_SIGNATURE)) {
    return "image/png"
  }

  if (startsWith(buffer, JPEG_SIGNATURE)) {
    return "image/jpeg"
  }

  if (hasTag(buffer, 0, "RIFF") && hasTag(buffer, 8, "WEBP")) {
    return "image/webp"
  }

  if (hasTag(buffer, 0, "RIFF") && hasTag(buffer, 8, "WAVE")) {
    return "audio/wav"
  }

  const frameSync = buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & MP3_SYNC_MASK) === MP3_SYNC_MASK

  return startsWith(buffer, ID3_SIGNATURE) || frameSync ? "audio/mpeg" : null
}

export const bytesMatchMime = (buffer: Buffer, mimeType: string): boolean =>
  detectMediaType(buffer) === mimeType.toLowerCase()
