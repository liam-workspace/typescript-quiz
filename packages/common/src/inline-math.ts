import type { ContentBlock } from "./interchange/test-document.js"

export type InlineMathResult =
  | { ok: true; blocks: ContentBlock[] }
  | { ok: false; message: string }

/** Text and formulas flattened for search and the legacy flat `prompt` column. */
export function blocksText(blocks: readonly ContentBlock[]): string {
  return blocks
    .map((b) => (b.kind === "text" ? b.value : b.tex))
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim()
}

/** `What is $\frac{1}{4}$?` into blocks. Inline formulas only (display false). */
export function parseInlineMath(source: string): InlineMathResult {
  const parts = source.split("$")

  if (parts.length % 2 === 0) {
    return { ok: false, message: "A formula is missing its closing $ sign." }
  }

  const blocks: ContentBlock[] = []

  for (const [index, part] of parts.entries()) {
    if (index % 2 === 0) {
      if (part !== "") {
        blocks.push({ kind: "text", value: part })
      }
    } else if (part.trim() === "") {
      return { ok: false, message: "A formula between $ signs is empty." }
    } else {
      blocks.push({ kind: "math", tex: part.trim(), display: false })
    }
  }

  return { ok: true, blocks }
}

/** Blocks back to editor text; a display formula comes back inline. */
export function formatInlineMath(
  blocks: readonly ContentBlock[] | null | undefined,
  fallback: string,
): string {
  if (!blocks || blocks.length === 0) {
    return fallback
  }

  return blocks
    .map((b) => (b.kind === "text" ? b.value : `$${b.tex}$`))
    .join("")
}

/** The `prompt` text and `promptBlocks` to send: blocks only when a formula exists. */
export function inlineToPayload(
  source: string,
):
  | { ok: true; text: string; blocks: ContentBlock[] | null }
  | { ok: false; message: string } {
  const parsed = parseInlineMath(source)

  if (!parsed.ok) {
    return parsed
  }

  if (!parsed.blocks.some((b) => b.kind === "math")) {
    return { ok: true, text: source.trim(), blocks: null }
  }

  return { ok: true, text: blocksText(parsed.blocks), blocks: parsed.blocks }
}
