import type { AdminQuestion } from "@pp/common"
import { useEffect, useRef, useState } from "react"
import { listAdminQuestions } from "./admin-api.js"

/** First page for a search (debounced by the caller), then pages appended on demand. */
export function useQuestionSearch(search: string) {
  const [items, setItems] = useState<AdminQuestion[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const latest = useRef(0)

  async function load(next: string | null, append: boolean): Promise<void> {
    latest.current += 1

    const ticket = latest.current

    setLoading(true)
    setError(false)

    try {
      const page = await listAdminQuestions({
        limit: 20,
        ...(search ? { search } : {}),
        ...(next ? { cursor: next } : {}),
      })

      if (ticket === latest.current) {
        setItems((current) =>
          append ? [...current, ...page.items] : page.items,
        )
        setCursor(page.nextCursor)
      }
    } catch {
      if (ticket === latest.current) {
        setError(true)
      }
    } finally {
      if (ticket === latest.current) {
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    void load(null, false)
    // A new search starts again from the first page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  return {
    items,
    loading,
    error,
    hasMore: cursor !== null,
    more: () => load(cursor, true),
  }
}
