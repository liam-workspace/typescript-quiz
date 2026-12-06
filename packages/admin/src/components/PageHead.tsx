import type { JSX, ReactNode } from "react"

export interface PageHeadProps {
  readonly title: ReactNode
  readonly sub?: ReactNode
  // Buttons and links for this page, such as "New quiz". Later plans fill it.
  readonly actions?: ReactNode
}

// The title is what the shell focuses after a navigation (`data-title`).
export function PageHead({ title, sub, actions }: PageHeadProps): JSX.Element {
  return (
    <div className="pagehead">
      <div className="grow">
        <h1 className="title break" tabIndex={-1} data-title>
          {title}
        </h1>
        {sub ? <p className="sub">{sub}</p> : null}
      </div>
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  )
}
