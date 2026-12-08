import type { JSX } from "react"

export interface LoadMoreProps {
  readonly noun: string
  readonly hasMore: boolean
  readonly loading: boolean
  readonly failed: boolean
  readonly onLoadMore: () => void
}

export function LoadMore({
  noun,
  hasMore,
  loading,
  failed,
  onLoadMore,
}: LoadMoreProps): JSX.Element | null {
  if (!hasMore && !failed) {
    return null
  }

  return (
    <div className="stack">
      {failed ? (
        <p role="alert" className="err">
          Could not load more {noun}. Try again.
        </p>
      ) : null}
      {hasMore ? (
        <button
          type="button"
          className="btn sec"
          disabled={loading}
          aria-busy={loading}
          onClick={onLoadMore}
        >
          {loading ? `Loading more ${noun}…` : `Load more ${noun}`}
        </button>
      ) : null}
    </div>
  )
}
