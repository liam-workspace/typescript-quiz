import type { ApiTokenSummary } from "@pp/common"
import { createFileRoute } from "@tanstack/react-router"
import { type JSX, useEffect, useState } from "react"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { ErrorState } from "../components/ErrorState.js"
import { FormField } from "../components/FormField.js"
import { LoadingList } from "../components/LoadingList.js"
import { NewTokenCard } from "../components/NewTokenCard.js"
import { PageHead } from "../components/PageHead.js"
import { Sheet } from "../components/Sheet.js"
import { TokenList } from "../components/TokenList.js"
import { apiTokensApi, type TokensApi } from "../lib/api-tokens.js"
import { useOnline } from "../lib/network.js"
import { showToast } from "../lib/toast.js"

export const Route = createFileRoute("/_shell/tokens")({
  component: TokensRoute,
})

function TokensRoute() {
  return <TokensScreen />
}

const LIFETIMES = [30, 90, 180, 365] as const

interface NewTokenFormProps {
  readonly busy: boolean
  // Why the last attempt failed, or null.
  readonly failure: string | null
  readonly onCreate: (input: { name: string; expiresInDays: number }) => void
}

function NewTokenForm({
  busy,
  failure,
  onCreate,
}: NewTokenFormProps): JSX.Element {
  const [name, setName] = useState("")
  const [days, setDays] = useState(90)
  const [missing, setMissing] = useState(false)

  return (
    <form
      className="stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()

        if (name.trim() === "") {
          setMissing(true)

          return
        }

        onCreate({ name: name.trim(), expiresInDays: days })
      }}
    >
      <FormField
        label="Name"
        hint="Where you will use it, such as Claude Code on the laptop."
        error={missing ? "Give the token a name." : null}
      >
        {(control) => (
          <input
            {...control}
            className="input"
            maxLength={100}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setMissing(false)
            }}
          />
        )}
      </FormField>
      <FormField label="Expires after" error={failure}>
        {(control) => (
          <select
            {...control}
            className="input"
            value={days}
            onChange={(event) => {
              setDays(Number(event.target.value))
            }}
          >
            {LIFETIMES.map((value) => (
              <option key={value} value={value}>
                {value} days
              </option>
            ))}
          </select>
        )}
      </FormField>
      <button className="btn" type="submit" disabled={busy} aria-busy={busy}>
        Create token
      </button>
    </form>
  )
}

function TokensContent({
  tokens,
  failed,
  offline,
  onRetry,
  onRevoke,
}: {
  readonly tokens: ApiTokenSummary[] | null
  readonly failed: boolean
  readonly offline: boolean
  readonly onRetry: () => void
  readonly onRevoke: (token: ApiTokenSummary) => void
}): JSX.Element {
  if (failed) {
    return <ErrorState noun="API tokens" offline={offline} onRetry={onRetry} />
  }

  if (tokens === null) {
    return <LoadingList noun="API tokens" />
  }

  if (tokens.length === 0) {
    return (
      <div className="card empty">
        <p className="h2">No API tokens yet</p>
        <p className="sub">Make one to connect Claude or a script.</p>
      </div>
    )
  }

  return <TokenList tokens={tokens} onRevoke={onRevoke} />
}

export function TokensScreen({
  api = apiTokensApi,
}: {
  readonly api?: TokensApi
}): JSX.Element {
  const [tokens, setTokens] = useState<ApiTokenSummary[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // Held in this component's state only, until Done or leaving the page.
  const [made, setMade] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ApiTokenSummary | null>(null)
  const online = useOnline()
  const reload = () => {
    setRefresh((n) => n + 1)
  }

  useEffect(() => {
    let current = true

    api.list().then(
      (page) => {
        if (current) {
          setTokens(page.items)
          setFailed(false)
        }
      },
      () => {
        if (current) {
          setFailed(true)
        }
      },
    )

    return () => {
      current = false
    }
  }, [api, refresh])

  async function create(input: {
    name: string
    expiresInDays: number
  }): Promise<void> {
    setBusy(true)
    setFailure(null)

    try {
      const created = await api.create(input)

      setMade(created.token)
      setCreating(false)
      reload()
    } catch {
      setFailure("Could not create the token. Try again.")
    } finally {
      setBusy(false)
    }
  }

  async function revoke(token: ApiTokenSummary): Promise<void> {
    setBusy(true)

    try {
      await api.revoke(token.id)
      showToast("Token revoked.")
      setRevoking(null)
      reload()
    } catch {
      showToast("Could not revoke the token. Try again.", "alert")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wrap stack lg">
      <PageHead
        title="API tokens"
        sub="A token acts as you in the quiz admin. Keep it secret and revoke it when you stop using it."
        actions={
          <button
            type="button"
            className="btn"
            onClick={() => {
              setFailure(null)
              setCreating(true)
            }}
          >
            New token
          </button>
        }
      />
      {made ? (
        <NewTokenCard
          token={made}
          onDone={() => {
            setMade(null)
          }}
        />
      ) : null}
      <TokensContent
        tokens={tokens}
        failed={failed}
        offline={!online}
        onRetry={reload}
        onRevoke={setRevoking}
      />
      <Sheet open={creating} onOpenChange={setCreating} title="New API token">
        <NewTokenForm
          busy={busy}
          failure={failure}
          onCreate={(input) => {
            void create(input)
          }}
        />
      </Sheet>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevoking(null)
          }
        }}
        title="Revoke this token?"
        text={`Anything using “${revoking?.name ?? ""}” stops working at once.`}
        confirmLabel="Revoke token"
        danger
        busy={busy}
        onConfirm={() => {
          if (revoking) {
            void revoke(revoking)
          }
        }}
      />
    </div>
  )
}
