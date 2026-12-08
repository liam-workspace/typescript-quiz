export type NodeRef =
  | { kind: "settings" }
  | { kind: "s" | "g" | "q" | "nq"; id: string }

export function parseNode(text: string | undefined): NodeRef | null {
  if (text === "settings") {
    return { kind: "settings" }
  }

  const match = /^(nq|[sgq]):([0-9A-Za-z-]+)$/u.exec(text ?? "")

  return match ? { kind: match[1] as "s" | "g" | "q", id: match[2] } : null
}

export const nodeText = (ref: NodeRef): string =>
  ref.kind === "settings" ? "settings" : `${ref.kind}:${ref.id}`
