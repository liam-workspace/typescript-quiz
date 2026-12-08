import type { JSX } from "react"

export function LoadingList({ noun }: { readonly noun: string }): JSX.Element {
  return (
    <div
      className="stack"
      role="status"
      aria-busy="true"
      aria-label={`Loading ${noun}`}
    >
      <div className="skel" />
      <div className="skel" />
      <div className="skel" />
    </div>
  )
}
