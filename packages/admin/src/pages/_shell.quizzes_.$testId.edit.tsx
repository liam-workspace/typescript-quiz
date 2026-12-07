import type { VersionDetail } from "@pp/common"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { useEffect, useMemo, useRef, useState, type JSX } from "react"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { ConflictBanner } from "../components/ConflictBanner.js"
import { Icon } from "../components/Icon.js"
import { OutlineTree } from "../components/OutlineTree.js"
import {
  SettingsForm,
  type SettingsFormValue,
} from "../components/SettingsForm.js"
import { getAdminTest } from "../lib/admin-api.js"
import type { AdminTestDetail } from "../lib/api-types.js"
import { findNode, moveInOrder } from "../lib/draft-order.js"
import { nodeText, parseNode, type NodeRef } from "../lib/node-ref.js"
import {
  getVersion,
  patchDraft,
  reorderDraft,
  validateDraft,
} from "../lib/quiz-api.js"
import { useMoveFocus } from "../lib/use-move-focus.js"
import { useDraftEditor } from "../lib/use-draft-editor.js"
import { useUnsavedPrompt } from "../lib/use-unsaved-prompt.js"

export const Route = createFileRoute("/_shell/quizzes_/$testId/edit")({
  validateSearch: (search: Record<string, unknown>): { node?: string } =>
    typeof search.node === "string" ? { node: search.node } : {},
  loader: async ({ params }) => {
    const test = await getAdminTest(params.testId)

    if (!test.draftVersionId) {
      // oxlint-disable-next-line only-throw-error -- the router's redirect is thrown by design
      throw redirect({ to: "/quizzes/$testId", params })
    }

    return { test, detail: await getVersion(test.draftVersionId) }
  },
  component: EditorRoute,
})

function EditorRoute(): JSX.Element {
  const { test, detail } = Route.useLoaderData()
  const { node } = Route.useSearch()
  const navigate = useNavigate()

  return (
    <DraftEditorScreen
      test={test}
      initial={detail}
      node={parseNode(node)}
      onNode={(ref) =>
        void navigate({
          to: "/quizzes/$testId/edit",
          params: { testId: test.id },
          search: ref ? { node: nodeText(ref) } : {},
          replace: true,
        })
      }
    />
  )
}

export interface DraftEditorScreenProps {
  readonly test: Pick<AdminTestDetail, "id" | "title">
  readonly initial: VersionDetail
  readonly node: NodeRef | null
  readonly onNode: (ref: NodeRef | null) => void
}

function problemChip(problems: number | null): string {
  if (problems === null) {
    return "Checking"
  }

  if (problems === 0) {
    return "Ready to publish"
  }

  return `${String(problems)} ${problems === 1 ? "problem" : "problems"}`
}

/** The editor: outline on the left, the selected node's form in the middle, and (later tasks) a learner preview. */
export function DraftEditorScreen({
  test,
  initial,
  node,
  onNode,
}: DraftEditorScreenProps): JSX.Element {
  const editor = useDraftEditor(initial)
  const { detail } = editor
  const [problems, setProblems] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState("")
  const saved = useMemo<SettingsFormValue>(
    () => ({ title: detail.title, level: detail.level }),
    [detail.title, detail.level],
  )
  const [typed, setTyped] = useState<SettingsFormValue | null>(null)
  const settings = typed ?? saved

  useEffect(() => {
    validateDraft(detail.versionId).then(
      (out) => setProblems(out.violations.length),
      () => setProblems(null),
    )
  }, [detail.versionId, detail.revision])

  const dirty =
    settings.title !== saved.title || settings.level !== saved.level
  const prompt = useUnsavedPrompt(dirty)
  const outline = useRef<HTMLDivElement>(null)
  const rememberMove = useMoveFocus(outline, detail, editor.busy)
  const found = node ? findNode(detail, node) : null

  async function move(
    kind: "s" | "g" | "q",
    id: string,
    direction: -1 | 1,
  ): Promise<void> {
    const order = moveInOrder(detail, kind, id, direction)

    if (!order) {
      return
    }

    const sent = (revision: number): Promise<unknown> => {
      rememberMove(kind, id, direction)

      return reorderDraft(detail.versionId, { revision, ...order })
    }

    if (await editor.apply(sent)) {
      setAnnouncement(`Moved ${direction === -1 ? "up" : "down"}. Order saved.`)
    }
  }

  async function loadLatest(): Promise<void> {
    if (await editor.reload()) {
      setTyped(null)
    }
  }

  async function save(): Promise<void> {
    const title = settings.title.trim()

    if (title !== "" && (await editor.apply((revision) => patchDraft(detail.versionId, { revision, title, level: settings.level })))) {
      setTyped(null)
    }
  }

  const status = `Draft v${String(detail.version)} · revision ${String(detail.revision)} · ${dirty ? "unsaved changes" : "saved"}`

  return (
    <main className="editorwrap">
      <div className="edhead">
        <div className="grow">
          <strong className="break">{test.title}</strong>
          <p className="meta" role="status">
            {status}
          </p>
        </div>
        <span className="chip">{problemChip(problems)}</span>
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <div className="editor" data-sel={node ? 1 : 0}>
        <div className="outline" ref={outline}>
          <OutlineTree
            detail={detail}
            busy={editor.busy}
            selected={node}
            onSelect={onNode}
            onMove={(kind, id, direction) => void move(kind, id, direction)}
            onAdd={() => undefined}
            hrefFor={(text) => `?node=${text}`}
          />
        </div>
        <section className="detail" aria-label="Edit">
          <div className="wrap narrow stack lg">
            {editor.conflict !== null ? (
              <ConflictBanner
                savedRevision={editor.conflict}
                onLoadLatest={() => void loadLatest()}
              />
            ) : null}
            {editor.error ? (
              <p className="notice bad" role="alert">
                <Icon name="alert" />
                {editor.error}
              </p>
            ) : null}
            {node?.kind === "settings" ? (
              <>
                <h1 className="title" tabIndex={-1} data-title>
                  Quiz title and level
                </h1>
                <SettingsForm
                  value={settings}
                  onChange={setTyped}
                  busy={editor.busy}
                  error={settings.title.trim() === "" ? "Enter a title." : undefined}
                  onSave={() => void save()}
                />
              </>
            ) : (
              <div className="card empty">
                <p className="h2">Choose something to edit</p>
                <p className="sub">Pick a section, group or question from the outline.</p>
              </div>
            )}
            {found === null && node ? (
              <p className="meta">That item is no longer in this draft.</p>
            ) : null}
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={prompt.blocked}
        onOpenChange={(open) => {
          if (!open) {
            prompt.stay()
          }
        }}
        title="Leave without saving?"
        text="You have unsaved changes. If you leave now they are lost."
        confirmLabel="Leave"
        cancelLabel="Stay"
        danger
        onConfirm={() => {
          setTyped(null)
          prompt.leave()
        }}
      />
    </main>
  )
}
