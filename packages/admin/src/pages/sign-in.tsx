import { createFileRoute, redirect } from "@tanstack/react-router"
import { useState } from "react"
import { Icon } from "../components/Icon.js"
import { hasSession, startSignIn } from "../lib/auth.js"

export interface SignInScreenProps {
  readonly onSignIn: () => void
  readonly starting: boolean
  readonly failed?: boolean
}

export function SignInScreen({
  onSignIn,
  starting,
  failed,
}: SignInScreenProps) {
  return (
    <main className="hero">
      <div className="logo deep" aria-hidden="true">
        P
      </div>
      <h1 className="title" tabIndex={-1} data-title>
        Primary Practice Admin
      </h1>
      <p className="sub">Manage quizzes, media, learners and results.</p>
      {failed ? (
        <p role="alert" className="notice bad">
          <Icon name="alert" />
          <span>
            We could not reach the sign-in service. Check your connection and
            try again.
          </span>
        </p>
      ) : null}
      <button
        type="button"
        className="btn big block"
        disabled={starting}
        aria-busy={starting}
        onClick={onSignIn}
      >
        {starting ? "Opening sign-in…" : "Sign in"}
      </button>
      <p className="reason">
        You will be taken to auth.icovn.me to sign in. Your account needs the
        quiz admin role.
      </p>
    </main>
  )
}

export const Route = createFileRoute("/sign-in")({
  beforeLoad: () => {
    if (hasSession()) {
      redirect({ href: "/", replace: true, throw: true })
    }
  },
  component: function SignInRoute() {
    const [starting, setStarting] = useState(false)
    const [failed, setFailed] = useState(false)

    return (
      <SignInScreen
        starting={starting}
        failed={failed}
        onSignIn={() => {
          setStarting(true)
          setFailed(false)
          startSignIn().catch(() => {
            setStarting(false)
            setFailed(true)
          })
        }}
      />
    )
  },
})
