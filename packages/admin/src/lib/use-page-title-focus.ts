import { useEffect, useRef } from "react"

export function usePageTitleFocus(pathname: string): void {
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false

      return
    }

    document
      .querySelector<HTMLElement>("[data-title]")
      ?.focus({ preventScroll: true })
  }, [pathname])
}
