import type { VersionDetail } from "@pp/common"
import { useEffect, useRef, type JSX } from "react"
import { outlineLabel } from "../lib/draft-order.js"
import type { NodeRef } from "../lib/node-ref.js"
import { Icon, type IconName } from "./Icon.js"

type Kind = "s" | "g" | "q"

export interface OutlineTreeProps {
  readonly detail: VersionDetail
  readonly selected: NodeRef | null
  readonly onSelect: (ref: NodeRef) => void
  readonly onMove: (kind: Kind, id: string, direction: -1 | 1) => void
  readonly onAdd: (kind: Kind, parentId: string) => void
  readonly hrefFor: (node: string) => string
  readonly busy?: boolean
}

interface NodeSpec {
  readonly cls: string
  readonly kind: Kind
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly index: number
  readonly count: number
}

const SECTION_ICON: Record<string, IconName> = {
  listening: "headphones",
  reading: "book",
  math: "calc",
  geometry: "shapes",
  grammar: "list",
  vocabulary: "pen",
}

function groupIcon(type: string | undefined): IconName {
  if (type === undefined) {
    return "list"
  }

  return type === "audio" ? "headphones" : "image"
}

export function OutlineTree({
  detail,
  selected,
  onSelect,
  onMove,
  onAdd,
  hrefFor,
  busy = false,
}: OutlineTreeProps): JSX.Element {
  const labels = outlineLabel(detail)
  const nav = useRef<HTMLElement>(null)
  const moved = useRef<{ key: string; direction: -1 | 1 } | null>(null)

  useEffect(() => {
    if (busy || moved.current === null) {
      return
    }

    const { key, direction } = moved.current
    const find = (wanted: -1 | 1): HTMLButtonElement | null =>
      nav.current?.querySelector<HTMLButtonElement>(
        `[data-move="${key}:${String(wanted)}"]`,
      ) ?? null
    const same = find(direction)
    const target = same && !same.disabled ? same : find(direction === -1 ? 1 : -1)

    moved.current = null
    target?.focus()
  }, [busy, detail])

  const isCurrent = (kind: Kind, id: string): boolean =>
    selected?.kind === kind && "id" in selected && selected.id === id

  const renderNode = (spec: NodeSpec): JSX.Element => (
    <div className={`node ${spec.cls}`}>
      <a
        href={hrefFor(`${spec.kind}:${spec.id}`)}
        aria-current={isCurrent(spec.kind, spec.id) ? "true" : undefined}
        onClick={(event) => {
          event.preventDefault()
          onSelect({ kind: spec.kind, id: spec.id })
        }}
      >
        <Icon name={spec.icon} size="sm" />
        <span>{spec.label}</span>
      </a>
      <button
        className="iconbtn"
        type="button"
        aria-label={`Move ${spec.label} up`}
        data-move={`${spec.kind}:${spec.id}:-1`}
        disabled={busy || spec.index === 0}
        onClick={() => {
          moved.current = { key: `${spec.kind}:${spec.id}`, direction: -1 }
          onMove(spec.kind, spec.id, -1)
        }}
      >
        <Icon name="up" size="sm" />
      </button>
      <button
        className="iconbtn"
        type="button"
        aria-label={`Move ${spec.label} down`}
        data-move={`${spec.kind}:${spec.id}:1`}
        disabled={busy || spec.index >= spec.count - 1}
        onClick={() => {
          moved.current = { key: `${spec.kind}:${spec.id}`, direction: 1 }
          onMove(spec.kind, spec.id, 1)
        }}
      >
        <Icon name="down" size="sm" />
      </button>
    </div>
  )

  return (
    <nav className="stack" aria-label="Draft outline" ref={nav}>
      <a
        className="btn ghost"
        href={hrefFor("settings")}
        aria-current={selected?.kind === "settings" ? "true" : undefined}
        onClick={(event) => {
          event.preventDefault()
          onSelect({ kind: "settings" })
        }}
      >
        <Icon name="pen" size="sm" />
        Quiz title and level
      </a>
      {detail.sections.map((section, sectionIndex) => (
        <div className="sectionblock" key={section.id}>
          {renderNode({
            cls: "sec",
            kind: "s",
            id: section.id,
            icon: SECTION_ICON[section.type] ?? "list",
            label: `${section.title} · ${String(Math.round(section.durationSeconds / 60))} min`,
            index: sectionIndex,
            count: detail.sections.length,
          })}
          {section.groups.map((group, groupIndex) => (
            <div key={group.id}>
              {renderNode({
                cls: "grp",
                kind: "g",
                id: group.id,
                icon: groupIcon(group.stimulus?.type),
                label: group.stimulus
                  ? (group.stimulus.title ??
                    group.stimulus.mediaFilename ??
                    `${group.stimulus.type} material`)
                  : "Questions without material",
                index: groupIndex,
                count: section.groups.length,
              })}
              {group.questions.map((question, questionIndex) => (
                <div key={question.id}>
                  {renderNode({
                    cls: "que",
                    kind: "q",
                    id: question.id,
                    icon: question.locked ? "lock" : "chev",
                    label: labels.get(question.id) ?? question.prompt,
                    index: questionIndex,
                    count: group.questions.length,
                  })}
                </div>
              ))}
              <div className="node que">
                <button className="addrow" type="button" onClick={() => onAdd("q", group.id)}>
                  <Icon name="plus" size="sm" />
                  Add question
                </button>
              </div>
            </div>
          ))}
          <div className="node grp">
            <button className="addrow" type="button" onClick={() => onAdd("g", section.id)}>
              <Icon name="plus" size="sm" />
              Add question group
            </button>
          </div>
        </div>
      ))}
      <button className="btn sec block" type="button" onClick={() => onAdd("s", "")}>
        <Icon name="plus" size="sm" />
        Add section
      </button>
    </nav>
  )
}
