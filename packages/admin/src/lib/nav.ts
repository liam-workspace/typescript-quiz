import type { LinkProps } from "@tanstack/react-router"
import type { IconName } from "../components/Icon.js"

export interface NavItem {
  readonly to: NonNullable<LinkProps["to"]>
  readonly label: string
  readonly icon: IconName
  readonly exact?: true
  // On the phone tab bar; the rest live in the More sheet.
  readonly phone: boolean
}

// Typing `to` against the route tree means an item cannot be added before its
// route exists, so each screen task inserts its own item here.
export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "Overview", icon: "home", exact: true, phone: true },
  { to: "/quizzes", label: "Quizzes", icon: "book", phone: true },
  { to: "/learners", label: "Learners", icon: "users", phone: true },
  { to: "/results", label: "Results", icon: "chart", phone: true },
  { to: "/questions", label: "Questions", icon: "list", phone: false },
  { to: "/media", label: "Media", icon: "image", phone: false },
  { to: "/candidates", label: "Math", icon: "calc", phone: false },
  { to: "/tokens", label: "API tokens", icon: "lock", phone: false },
]

const TITLES = new Map([
  ["", "Overview"],
  ["quizzes", "Quizzes"],
  ["learners", "Learners"],
  ["results", "Results"],
  ["questions", "Questions"],
  ["media", "Media"],
  ["candidates", "Math"],
  ["tokens", "API tokens"],
])

// Screens one level down that are tabs of their parent, not child pages.
const TAB_PAGES = new Set(["results/summary"])

export function topBarFor(pathname: string): {
  title: string
  back: string | null
} {
  const [first = "", ...rest] = pathname.split("/").filter(Boolean)
  const isChild = rest.length > 0 && !TAB_PAGES.has([first, ...rest].join("/"))

  return {
    title: TITLES.get(first) ?? "Admin",
    back: TITLES.has(first) && isChild ? `/${first}` : null,
  }
}
