import type { ContentBlock } from "@pp/common"
import "katex/dist/katex.min.css"
import { useTranslation } from "react-i18next"
import { renderTex } from "../lib/formula.js"

type MathBlock = Extract<ContentBlock, { kind: "math" }>

function renderMathBlock({ tex, display }: MathBlock): string | null {
  return renderTex(tex, display)
}

export function canRenderMathContent(blocks: readonly ContentBlock[]): boolean {
  return blocks.every(
    (block) => block.kind === "text" || renderMathBlock(block) !== null,
  )
}

export function MathContent({
  blocks,
}: {
  readonly blocks: readonly ContentBlock[]
}) {
  const { t } = useTranslation("runner")

  return (
    <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2">
      {blocks.map((block, index) => {
        if (block.kind === "text") {
          return (
            <span key={index} className="wrap-anywhere whitespace-pre-wrap">
              {block.value}
            </span>
          )
        }

        const markup = renderMathBlock(block)

        if (markup === null) {
          return (
            <span key={index} role="alert" className="text-bad">
              {t("math.formulaError", {
                defaultValue: "This formula could not be rendered.",
              })}
            </span>
          )
        }

        return (
          <span
            key={index}
            className={
              block.display
                ? "block max-w-full basis-full overflow-x-auto"
                : "max-w-full overflow-x-auto"
            }
            // Only KaTeX's output with trust disabled enters the DOM as markup.
            // eslint-disable-next-line react/no-danger
            dangerouslySetInnerHTML={{ __html: markup }}
          />
        )
      })}
    </span>
  )
}
