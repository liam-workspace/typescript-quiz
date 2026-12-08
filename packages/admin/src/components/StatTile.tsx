import { Link } from "@tanstack/react-router"
import type { JSX } from "react"

export interface StatTileProps {
  readonly label: string
  readonly value: number
  readonly to: "/quizzes" | "/learners" | "/results"
  readonly status?: "draft" | "published"
}

// The number comes second in the markup and last on screen (the tile is a
// column-reverse flex box), so a screen reader hears "Drafts 3".
export function StatTile({
  label,
  value,
  to,
  status,
}: StatTileProps): JSX.Element {
  // The space between label and number is ignored by the flex layout, but
  // keeps "Drafts 7" from reading "Drafts7".
  const count = new Intl.NumberFormat("en").format(value)

  return (
    <Link to={to} search={status ? { status } : undefined} className="tile">
      <span className="meta">{label}</span> <b className="num">{count}</b>
    </Link>
  )
}
