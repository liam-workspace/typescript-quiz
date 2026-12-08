import type {
  AdminMediaItem,
  StimulusInput,
  VersionDetail,
  VersionGroup,
  VersionQuestion,
  VersionSection,
} from "@pp/common"
import { useEffect, useRef, useState, type JSX } from "react"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { GroupForm } from "../components/GroupForm.js"
import {
  LearnerPreview,
  type PreviewStimulus,
} from "../components/LearnerPreview.js"
import { LockedQuestion } from "../components/LockedQuestion.js"
import { MediaPicker } from "../components/MediaPicker.js"
import { QuestionFormView } from "../components/QuestionFormView.js"
import { SectionForm } from "../components/SectionForm.js"
import { SettingsForm } from "../components/SettingsForm.js"
import { Sheet } from "../components/Sheet.js"
import { findNode } from "./draft-order.js"
import {
  checkGroupForm,
  formFromGroup,
  settledGroup,
  toStimulus,
} from "./group-form.js"
import { checkUpload, listMedia, uploadMedia } from "./media-api.js"
import type { NodeRef } from "./node-ref.js"
import { describeProblem } from "./problem.js"
import {
  checkQuestionForm,
  emptyQuestionForm,
  figureFromForm,
  formFromQuestion,
  toAddBody,
  toPatchBody,
  type FormProblem,
  type QuestionForm,
} from "./question-form.js"
import {
  addQuestion,
  patchDraft,
  removeGroup,
  removeQuestion,
  removeSection,
  updateGroup,
  updateQuestion,
  updateSection,
} from "./quiz-api.js"
import {
  checkSectionForm,
  formFromSection,
  settledSection,
  toSectionChanges,
} from "./section-form.js"
import { showToast } from "./toast.js"
import type { DraftEditor } from "./use-draft-editor.js"
import { useNodeForm } from "./use-node-form.js"

export interface NodeEditorProps {
  readonly editor: DraftEditor
  readonly node: NodeRef | null
  readonly onDirty: (dirty: boolean) => void
  readonly onNode: (ref: NodeRef | null) => void
}

const heading = (text: string): JSX.Element => (
  <h1 className="title" tabIndex={-1} data-title>
    {text}
  </h1>
)

function SettingsEditor({ editor, onDirty }: NodeEditorProps): JSX.Element {
  const { detail } = editor
  const form = useNodeForm(
    { title: detail.title, level: detail.level },
    onDirty,
  )

  return (
    <>
      {heading("Quiz title and level")}
      <SettingsForm
        value={form.value}
        onChange={form.set}
        busy={editor.busy}
        error={form.value.title.trim() === "" ? "Enter a title." : undefined}
        onSave={() => {
          if (form.value.title.trim() !== "") {
            void editor
              .apply((revision) =>
                patchDraft(detail.versionId, {
                  revision,
                  title: form.value.title.trim(),
                  level: form.value.level,
                }),
              )
              .then((out) => {
                if (out) {
                  form.set({ ...form.value, title: form.value.title.trim() })
                  showToast("Saved.")
                }
              })
          }
        }}
      />
    </>
  )
}

function SectionEditor({
  editor,
  onDirty,
  onNode,
  section,
}: NodeEditorProps & { readonly section: VersionSection }): JSX.Element {
  const form = useNodeForm(formFromSection(section), onDirty)
  const [problems, setProblems] = useState<ReturnType<typeof checkSectionForm>>(
    [],
  )
  const [confirm, setConfirm] = useState(false)
  const minutes = Math.round(editor.detail.durationSeconds / 60)

  async function save(): Promise<void> {
    const issues = checkSectionForm(form.value)

    setProblems(issues)

    if (issues.length > 0) {
      return
    }

    const changes = toSectionChanges(form.value, section)

    if (Object.keys(changes).length === 0) {
      showToast("Nothing to change.")

      return
    }

    if (
      await editor.apply((revision) =>
        updateSection(editor.detail.versionId, section.id, {
          revision,
          ...changes,
        }),
      )
    ) {
      form.set(settledSection(form.value))
      showToast("Section saved.")
    }
  }

  return (
    <>
      {heading("Section")}
      <SectionForm
        value={form.value}
        onChange={form.set}
        onSave={() => void save()}
        onRemove={() => setConfirm(true)}
        busy={editor.busy}
        problems={problems}
        quizMinutes={minutes}
      />
      <ConfirmDialog
        open={confirm}
        title="Remove this section?"
        text="The section and everything in it will be removed from the draft. Published versions are not affected."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        danger
        onOpenChange={setConfirm}
        onConfirm={() => {
          setConfirm(false)
          void editor
            .apply((revision) =>
              removeSection(editor.detail.versionId, section.id, revision),
            )
            .then((out) => {
              if (out) {
                onNode(null)
                showToast("Removed.", "trash")
              }
            })
        }}
      />
    </>
  )
}

function GroupEditor({
  editor,
  onDirty,
  onNode,
  group,
  section,
}: NodeEditorProps & {
  readonly group: VersionGroup
  readonly section: VersionSection | undefined
}): JSX.Element {
  const sectionMaxPlays = section?.playback?.maxPlays ?? null
  const form = useNodeForm(formFromGroup(group), onDirty)
  const [problems, setProblems] = useState<ReturnType<typeof checkGroupForm>>(
    [],
  )
  const [confirm, setConfirm] = useState(false)
  const [picking, setPicking] = useState(false)
  const [library, setLibrary] = useState<AdminMediaItem[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const mediaKind = form.value.kind === "audio" ? "audio" : "image"

  useEffect(() => {
    if (picking) {
      void listMedia({ kind: mediaKind, limit: 100 }).then(
        (page) => setLibrary(page.items),
        () => setLibrary([]),
      )
    }
  }, [picking, mediaKind])

  async function save(): Promise<void> {
    const issues = checkGroupForm(form.value, sectionMaxPlays)

    setProblems(issues)

    if (issues.length > 0) {
      return
    }

    const stimulus: StimulusInput | null = toStimulus(form.value)

    if (
      await editor.apply((revision) =>
        updateGroup(editor.detail.versionId, group.id, { revision, stimulus }),
      )
    ) {
      form.set(settledGroup(form.value))
      showToast("Group saved.")
    }
  }

  async function upload(file: File): Promise<void> {
    const refusal = checkUpload(file, mediaKind)

    if (refusal) {
      setUploadError(refusal)

      return
    }

    setUploading(true)
    setUploadError(null)

    try {
      const made = await uploadMedia({ file, kind: mediaKind })

      form.set({ ...form.value, mediaFilename: made.filename })
      setPicking(false)
      showToast(`${made.originalName ?? made.filename} uploaded and chosen.`)
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : describeProblem(error),
      )
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      {heading("Question group")}
      <GroupForm
        value={form.value}
        onChange={form.set}
        onSave={() => void save()}
        onRemove={() => setConfirm(true)}
        onPickMedia={() => {
          setUploadError(null)
          setPicking(true)
        }}
        busy={editor.busy}
        problems={problems}
        sectionMaxPlays={sectionMaxPlays}
        questionCount={group.questions.length}
      />
      <Sheet
        open={picking}
        onOpenChange={setPicking}
        title={
          mediaKind === "audio" ? "Choose a recording" : "Choose a picture"
        }
      >
        <MediaPicker
          items={library}
          kind={mediaKind}
          busy={uploading}
          uploadError={uploadError}
          onUploadFile={(file) => void upload(file)}
          onPick={(filename) => {
            form.set({ ...form.value, mediaFilename: filename })
            setPicking(false)
          }}
        />
      </Sheet>
      <ConfirmDialog
        open={confirm}
        title="Remove this group?"
        text="The group and its questions will be removed from the draft. Published versions are not affected."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        danger
        onOpenChange={setConfirm}
        onConfirm={() => {
          setConfirm(false)
          void editor
            .apply((revision) =>
              removeGroup(editor.detail.versionId, group.id, revision),
            )
            .then((out) => {
              if (out) {
                onNode(null)
                showToast("Removed.", "trash")
              }
            })
        }}
      />
    </>
  )
}

function QuestionPreview({
  form,
  stimulus,
}: {
  readonly form: QuestionForm
  readonly stimulus: PreviewStimulus | undefined
}): JSX.Element {
  return (
    <LearnerPreview
      prompt={form.prompt}
      type={form.type}
      figure={figureFromForm(form.figure)}
      choices={form.choices}
      {...(stimulus ? { stimulus } : {})}
    />
  )
}

function RemoveQuestionDialog({
  editor,
  id,
  open,
  onOpenChange,
  onNode,
}: Pick<NodeEditorProps, "editor" | "onNode"> & {
  readonly id: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}): JSX.Element {
  return (
    <ConfirmDialog
      open={open}
      title="Remove this question?"
      text="The question will be removed from the draft. Published versions are not affected."
      confirmLabel="Remove"
      cancelLabel="Cancel"
      danger
      onOpenChange={onOpenChange}
      onConfirm={() => {
        onOpenChange(false)
        void editor
          .apply((revision) =>
            removeQuestion(editor.detail.versionId, id, revision),
          )
          .then((out) => {
            if (out) {
              onNode(null)
              showToast("Removed.", "trash")
            }
          })
      }}
    />
  )
}

function LockedEditor({
  editor,
  onNode,
  question,
}: NodeEditorProps & { readonly question: VersionQuestion }): JSX.Element {
  const [confirm, setConfirm] = useState(false)

  return (
    <>
      {heading("Question")}
      <LockedQuestion question={question} onRemove={() => setConfirm(true)} />
      <RemoveQuestionDialog
        editor={editor}
        id={question.id}
        open={confirm}
        onOpenChange={setConfirm}
        onNode={onNode}
      />
    </>
  )
}

function QuestionEditor({
  editor,
  onDirty,
  onNode,
  node,
}: Omit<NodeEditorProps, "node"> & {
  readonly node: { readonly kind: "q" | "nq"; readonly id: string }
}): JSX.Element {
  const found = findNode(editor.detail, node)
  const isNew = node.kind === "nq"
  const form = useNodeForm(
    isNew || !found?.question
      ? emptyQuestionForm()
      : formFromQuestion(found.question),
    onDirty,
  )
  const [problems, setProblems] = useState<readonly FormProblem[]>([])
  const [confirm, setConfirm] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  // Set while a save of this form's current value is running or has just succeeded. Typing clears it,
  // so the saved values replace the form only when nothing was typed since the click.
  const settling = useRef<{ readonly revision: number } | null>(null)
  const { revision } = editor.detail
  const saved =
    isNew || !found?.question ? null : formFromQuestion(found.question)
  const stimulus = found?.group?.stimulus
  const preview: PreviewStimulus | undefined = stimulus
    ? {
        kind: stimulus.type,
        title: stimulus.title,
        bodyText: stimulus.bodyText,
      }
    : undefined

  useEffect(() => {
    if (settling.current && settling.current.revision !== revision && saved) {
      settling.current = null
      form.set(saved)
    }
    // The draft moved on: take what the server now holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision])

  async function save(): Promise<void> {
    const issues = checkQuestionForm(form.value)

    setProblems(issues)

    if (issues.length > 0) {
      return
    }

    const { versionId } = editor.detail

    if (isNew) {
      const made = await editor.apply((current) =>
        addQuestion(versionId, toAddBody(form.value, node.id, current)),
      )

      if (made) {
        showToast("Question saved.")
        onNode({ kind: "q", id: made.id })
      }

      return
    }

    settling.current = { revision }

    if (
      !(await editor.apply((current) =>
        updateQuestion(versionId, node.id, {
          ...toPatchBody(form.value, current),
          revision: current,
        }),
      ))
    ) {
      settling.current = null
    } else {
      showToast("Question saved.")
    }
  }

  return (
    <div className="questionpane">
      {heading(isNew ? "New question" : "Question")}
      <QuestionFormView
        value={form.value}
        onChange={(next) => {
          settling.current = null
          form.set(next)
          setProblems([])
        }}
        onSave={() => void save()}
        onRemove={() => setConfirm(true)}
        onPreview={() => setPreviewing(true)}
        busy={editor.busy}
        problems={
          editor.error
            ? [...problems, { field: "server", message: editor.error }]
            : problems
        }
        isNew={isNew}
      />
      <aside className="preview" aria-label="Learner preview">
        <div className="stack">
          <h2 className="eyebrow">What learners see</h2>
          <QuestionPreview form={form.value} stimulus={preview} />
        </div>
      </aside>
      <Sheet
        open={previewing}
        onOpenChange={setPreviewing}
        title="What learners see"
      >
        <QuestionPreview form={form.value} stimulus={preview} />
      </Sheet>
      <RemoveQuestionDialog
        editor={editor}
        id={node.id}
        open={confirm}
        onOpenChange={setConfirm}
        onNode={onNode}
      />
    </div>
  )
}

/** True when the selected node is shown by the question form, which lists the draft's error in its own alert region. */
export function showsErrorInForm(
  detail: VersionDetail,
  node: NodeRef | null,
): boolean {
  const found = node && node.kind !== "settings" ? findNode(detail, node) : null

  return node?.kind === "nq"
    ? Boolean(found?.group)
    : node?.kind === "q" &&
        Boolean(found?.question) &&
        found?.question?.locked !== true
}

/** The form for whatever the outline has selected. A node that is gone says so. */
export function NodeEditor(props: NodeEditorProps): JSX.Element {
  const { node, editor } = props

  if (!node) {
    return (
      <div className="card empty">
        <p className="h2">Choose something to edit</p>
        <p className="sub">
          Pick a section, group or question from the outline.
        </p>
      </div>
    )
  }

  if (node.kind === "settings") {
    return <SettingsEditor {...props} />
  }

  const found = findNode(editor.detail, node)

  if (node.kind === "s" && found?.section) {
    return <SectionEditor key={node.id} {...props} section={found.section} />
  }

  if (node.kind === "g" && found?.group) {
    return (
      <GroupEditor
        key={node.id}
        {...props}
        group={found.group}
        section={found.section}
      />
    )
  }

  if (node.kind === "q" && found?.question) {
    return found.question.locked ? (
      <LockedEditor key={node.id} {...props} question={found.question} />
    ) : (
      <QuestionEditor
        key={`q:${node.id}`}
        {...props}
        node={{ kind: "q", id: node.id }}
      />
    )
  }

  if (node.kind === "nq" && found?.group) {
    return (
      <QuestionEditor
        key={`nq:${node.id}`}
        {...props}
        node={{ kind: "nq", id: node.id }}
      />
    )
  }

  return <p className="meta">That item is no longer in this draft.</p>
}
