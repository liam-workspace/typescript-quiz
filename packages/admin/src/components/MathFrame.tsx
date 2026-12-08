import { Link } from "@tanstack/react-router"
import type { JSX, ReactNode } from "react"

const TABS = [
  { key: "requests", to: "/candidates", label: "Requests" },
  { key: "review", to: "/candidates/review", label: "Review" },
  { key: "import", to: "/candidates/import", label: "Make a quiz" },
] as const

export function MathFrame({
  tab,
  children,
}: {
  readonly tab: (typeof TABS)[number]["key"]
  readonly children: ReactNode
}): JSX.Element {
  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title break" tabIndex={-1} data-title>
            Math questions
          </h1>
          <p className="sub">Generated, checked, then approved by you.</p>
        </div>
        <div className="actions">
          <Link className="btn" to="/candidates/new">
            New request
          </Link>
        </div>
      </div>
      <nav className="seg" aria-label="Math views">
        {TABS.map((entry) => (
          <Link
            key={entry.key}
            to={entry.to}
            activeOptions={{ exact: true }}
            aria-current={tab === entry.key ? "page" : undefined}
          >
            {entry.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  )
}

export function MathEmpty({
  title,
  text,
  children,
}: {
  readonly title: string
  readonly text?: string
  readonly children?: ReactNode
}): JSX.Element {
  return (
    <div className="card empty">
      <p className="h2">{title}</p>
      {text ? <p className="sub">{text}</p> : null}
      {children}
    </div>
  )
}
