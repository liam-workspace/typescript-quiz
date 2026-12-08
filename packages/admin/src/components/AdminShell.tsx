import { Link } from "@tanstack/react-router"
import type { JSX, ReactNode } from "react"
import type { NavItem } from "../lib/nav.js"
import { Icon } from "./Icon.js"

export interface AdminShellProps {
  readonly items: readonly NavItem[]
  readonly userName: string
  readonly title: string
  readonly onBack: (() => void) | null
  readonly onOpenAccount: () => void
  readonly onOpenMore: () => void
  readonly moreActive: boolean
  readonly children: ReactNode
}

function NavLink({ item }: { readonly item: NavItem }): JSX.Element {
  return (
    <Link to={item.to} activeOptions={{ exact: item.exact === true }}>
      <Icon name={item.icon} />
      {item.label}
    </Link>
  )
}

export function AdminShell({
  items,
  userName,
  title,
  onBack,
  onOpenAccount,
  onOpenMore,
  moreActive,
  children,
}: AdminShellProps): JSX.Element {
  return (
    <div className="ashell">
      <nav className="side" aria-label="Admin">
        <div className="mark">
          <b>P</b>
          <span>
            Primary Practice
            <br />
            <small>Admin</small>
          </span>
        </div>
        {items.map((item) => (
          <NavLink key={item.to} item={item} />
        ))}
        <button type="button" onClick={onOpenAccount}>
          <Icon name="user" />
          {userName}
        </button>
      </nav>
      <header className="abar">
        {onBack ? (
          <button
            type="button"
            className="iconbtn"
            aria-label="Back"
            onClick={onBack}
          >
            <Icon name="back" />
          </button>
        ) : null}
        <span className="where">{title}</span>
        <button
          type="button"
          className="iconbtn"
          aria-label="Account"
          onClick={onOpenAccount}
        >
          <Icon name="user" />
        </button>
      </header>
      <main className="scroll" data-scroll="main">
        {children}
      </main>
      <nav className="atabs" aria-label="Admin">
        {items
          .filter((item) => item.phone)
          .map((item) => (
            <NavLink key={item.to} item={item} />
          ))}
        <button
          type="button"
          aria-current={moreActive ? "page" : undefined}
          onClick={onOpenMore}
        >
          <Icon name="dots" />
          More
        </button>
      </nav>
    </div>
  )
}
