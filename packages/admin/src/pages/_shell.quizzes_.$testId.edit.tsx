import type { VersionDetail } from "@pp/common"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { useEffect, useRef, useState, type JSX } from "react"
import { flushSync } from "react-dom"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { ConflictBanner } from "../components/ConflictBanner.js"
import { Icon } from "../components/Icon.js"
import { OutlineTree } from "../components/OutlineTree.js"
import { getAdminTest } from "../lib/admin-api.js"
import type { AdminTestDetail } from "../lib/api-types.js"
import { moveInOrder } from "../lib/draft-order.js"
import { NodeEditor, showsErrorInForm } from "../lib/node-editors.js"
import { nodeText, parseNode, type NodeRef } from "../lib/node-ref.js"
import {
  addGroup,
  addSection,
  getVersion,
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
  const [dirty, setDirty] = useState(false)
  // Bumped when the author takes the latest draft, so a form drops what was typed.
  const [loads, setLoads] = useState(0)

  useEffect(() => {
    validateDraft(detail.versionId).then(
      (out) => setProblems(out.violations.length),
      () => setProblems(null),
    )
  }, [detail.versionId, detail.revision])

  const prompt = useUnsavedPrompt(dirty)
  const outline = useRef<HTMLDivElement>(null)
  const rememberMove = useMoveFocus(outline, detail, editor.busy)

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

    if ((await editor.apply(sent)) !== null) {
      setAnnouncement(`Moved ${direction === -1 ? "up" : "down"}. Order saved.`)
    }
  }

  async function loadLatest(): Promise<void> {
    if (await editor.reload()) {
      setLoads((n) => n + 1)
    }
  }

  async function add(kind: "s" | "g" | "q", parentId: string): Promise<void> {
    if (kind === "s") {
      const made = await editor.apply((revision) =>
        addSection(detail.versionId, {
          revision,
          title: "New section",
          type: "vocabulary",
          durationSeconds: 300,
          navigation: "free",
          allowAnswerChange: true,
        }),
      )

      if (made) {
        onNode({ kind: "s", id: made.id })
      }
    } else if (kind === "g") {
      const made = await editor.apply((revision) =>
        addGroup(detail.versionId, { revision, sectionId: parentId }),
      )

      if (made) {
        onNode({ kind: "g", id: made.id })
      }
    } else {
      onNode({ kind: "nq", id: parentId })
    }
  }

  // What an editor does after finishing (add, remove) leaves nothing unsaved behind it.
  const afterAction = (ref: NodeRef | null): void => {
    flushSync(() => setDirty(false))
    onNode(ref)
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
            onAdd={(kind, parentId) => void add(kind, parentId)}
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
            {editor.error && !showsErrorInForm(detail, node) ? (
              <p className="notice bad" role="alert">
                <Icon name="alert" />
                {editor.error}
              </p>
            ) : null}
            <NodeEditor
              key={loads}
              editor={editor}
              node={node}
              onDirty={setDirty}
              onNode={afterAction}
            />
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
          // Leaving drops what was typed: the form that held it goes away.
          setDirty(false)
          prompt.leave()
        }}
      />
    </main>
  )
}
