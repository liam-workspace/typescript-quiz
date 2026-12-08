import { Link, createFileRoute } from "@tanstack/react-router"
import { useState, type JSX } from "react"
import { EmptyState } from "../components/EmptyState.js"
import { ErrorState } from "../components/ErrorState.js"
import { Icon } from "../components/Icon.js"
import { InviteSheet } from "../components/InviteSheet.js"
import { LearnerStatusChip } from "../components/LearnerStatusChip.js"
import { LoadMore } from "../components/LoadMore.js"
import { LoadingList } from "../components/LoadingList.js"
import { PageHead } from "../components/PageHead.js"
import { levelLabel } from "../lib/assignment-state.js"
import { authConsoleUrl } from "../lib/auth-console.js"
import { formatCalendarDay, localToday } from "../lib/day.js"
import { initialOf } from "../lib/format.js"
import {
  learnersApi,
  type AdminLearnerPage,
  type LearnersApi,
} from "../lib/learners-api.js"
import { useOnline } from "../lib/network.js"
import { showToast } from "../lib/toast.js"
import { usePagedList } from "../lib/use-paged-list.js"
import { useResource } from "../lib/use-resource.js"

// A timestamp is an instant: show the day it falls on in the admin's own zone.
function localDay(instant: string): string {
  const at = new Date(instant)

  return Number.isNaN(at.getTime())
    ? "Unknown date"
    : formatCalendarDay(localToday(at))
}

function copyAddress(url: string): void {
  void globalThis.navigator.clipboard.writeText(url).then(
    () => {
      showToast("Address copied.")
    },
    () => {
      showToast("Could not copy. Select the address instead.", "alert")
    },
  )
}

interface LearnerListProps {
  readonly api: LearnersApi
  readonly search: string
  readonly first: AdminLearnerPage
}

// Remounted (by `key`) for every search, so each starts from its own first page.
function LearnerList({ api, search, first }: LearnerListProps): JSX.Element {
  const list = usePagedList(first, (cursor) => api.list({ search, cursor }))

  return (
    <>
      {list.items.length === 0 ? (
        <EmptyState
          icon="users"
          title="No learners found"
          text={
            search.trim() === ""
              ? "Learners appear here after their first sign-in."
              : "Try another name or email."
          }
        />
      ) : (
        <div className="list">
          <div className="item table listhead" aria-hidden="true">
            <span className="ticon" />
            <span>Learner</span>
            <span className="cols">
              <span>Access</span>
              <span>Attempts</span>
              <span>Last attempt</span>
            </span>
          </div>
          {list.items.map((learner) => (
            <Link
              key={learner.id}
              to="/learners/$learnerId"
              params={{ learnerId: learner.id }}
              className="item table"
            >
              <span className="avatar" style={{ width: 44, height: 44 }}>
                {initialOf(learner.displayName)}
              </span>
              <span className="name">
                <strong>{learner.displayName}</strong>
                <br />
                <span className="meta break">
                  {learner.email} · {levelLabel(learner.level)}
                </span>
              </span>
              <span className="cols">
                <LearnerStatusChip disabled={learner.disabled} />
                <span className="meta">{learner.attemptCount}</span>
                <span className="meta">
                  {learner.lastAttemptAt
                    ? localDay(learner.lastAttemptAt)
                    : "None yet"}
                </span>
              </span>
              <span className="end">
                <Icon name="chev" />
              </span>
            </Link>
          ))}
        </div>
      )}
      <LoadMore
        noun="learners"
        hasMore={list.hasMore}
        loading={list.loading}
        failed={list.failed}
        onLoadMore={list.loadMore}
      />
    </>
  )
}

export function LearnersScreen({
  api = learnersApi,
}: {
  readonly api?: LearnersApi
}): JSX.Element {
  const [search, setSearch] = useState("")
  const [invite, setInvite] = useState(false)
  const online = useOnline()
  // A slow answer to an earlier keystroke is dropped by useResource.
  const first = useResource(() => api.list({ search, cursor: null }), search)
  const inviteUrl = authConsoleUrl("/admin/users/new")

  return (
    <div className="wrap stack lg">
      <PageHead
        title="Learners"
        sub="A learner appears after their first sign-in."
        actions={
          <button
            type="button"
            className="btn"
            onClick={() => {
              setInvite(true)
            }}
          >
            Invite
          </button>
        }
      />
      <div className="filters">
        <div className="search">
          <label className="sr" htmlFor="learner-search">
            Search name or email
          </label>
          <input
            className="input"
            type="search"
            id="learner-search"
            placeholder="Search name or email"
            maxLength={200}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
            }}
          />
        </div>
      </div>
      {first.state === "loading" ? <LoadingList noun="learners" /> : null}
      {first.state === "error" || first.state === "missing" ? (
        <ErrorState noun="learners" offline={!online} onRetry={first.reload} />
      ) : null}
      {first.state === "ready" && first.data ? (
        <LearnerList
          key={search}
          api={api}
          search={search}
          first={first.data}
        />
      ) : null}
      <InviteSheet
        open={invite}
        onOpenChange={setInvite}
        url={inviteUrl}
        onCopy={() => {
          copyAddress(inviteUrl)
        }}
      />
    </div>
  )
}

export const Route = createFileRoute("/_shell/learners/")({
  component: () => <LearnersScreen />,
})
