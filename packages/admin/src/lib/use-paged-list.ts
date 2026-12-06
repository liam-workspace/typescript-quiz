import { useEffect, useRef, useState } from "react"

export interface Page<T> {
  readonly items: readonly T[]
  readonly nextCursor: string | null
}

export interface PagedList<T> {
  readonly items: readonly T[]
  readonly hasMore: boolean
  readonly loading: boolean
  // The last "load more" failed. The rows already shown stay.
  readonly failed: boolean
  readonly loadMore: () => void
}

// The first page comes from the route loader; later pages are read on demand.
// Give the component using it a `key` that changes with the filters, so a new
// filter starts from its own first page.
export function usePagedList<T>(
  first: Page<T>,
  readPage: (cursor: string) => Promise<Page<T>>,
): PagedList<T> {
  const [items, setItems] = useState<readonly T[]>(first.items)
  const [cursor, setCursor] = useState<string | null>(first.nextCursor)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  // A ref, not state: two taps in one frame must not start two reads.
  const reading = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  function loadMore(): void {
    if (cursor === null || reading.current) {
      return
    }

    reading.current = true
    setLoading(true)
    setFailed(false)
    readPage(cursor)
      .then((page) => {
        if (mounted.current) {
          setItems((current) => [...current, ...page.items])
          setCursor(page.nextCursor)
        }
      })
      .catch(() => {
        if (mounted.current) {
          setFailed(true)
        }
      })
      .finally(() => {
        reading.current = false

        if (mounted.current) {
          setLoading(false)
        }
      })
  }

  return { items, hasMore: cursor !== null, loading, failed, loadMore }
}
