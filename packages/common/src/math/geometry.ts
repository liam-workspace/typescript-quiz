/** A figure a generated geometry question carries. Whole numbers only. */
export type GeometryFigure =
  | { readonly kind: "rect"; readonly w: number; readonly h: number }
  | { readonly kind: "triangle"; readonly a: number; readonly b: number }

export type GeometryFamily = "rectangle_area" | "triangle_third_angle"

/** How a correct choice is written; the figure checker compares these exactly. */
export const GEOMETRY_ANSWER_SUFFIX: Record<GeometryFamily, string> = {
  rectangle_area: " cm²",
  triangle_third_angle: "°",
}

export const GEOMETRY_CONSTRAINTS: Record<
  GeometryFamily,
  { min: number; max: number; nonNegative: boolean }
> = {
  rectangle_area: { min: 0, max: 500, nonNegative: true },
  triangle_third_angle: { min: 0, max: 180, nonNegative: true },
}

export const GEOMETRY_TAG: Record<GeometryFamily, string> = {
  rectangle_area: "area",
  triangle_third_angle: "angles",
}

export function isGeometryFamily(family: string): family is GeometryFamily {
  return family === "rectangle_area" || family === "triangle_third_angle"
}

// The upper bound matches the figure validator's drawable range.
const whole = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value > 0 &&
  value <= 100_000

/** Returns the figure when it fits the family exactly, otherwise throws. */
export function geometryFigure(
  family: GeometryFamily,
  figure: unknown,
): GeometryFigure {
  if (typeof figure !== "object" || figure === null || Array.isArray(figure)) {
    throw new Error("a figure is required")
  }

  const record = figure as Record<string, unknown>
  const kind = family === "rectangle_area" ? "rect" : "triangle"
  const keys = kind === "rect" ? "h,kind,w" : "a,b,kind"

  if (record.kind !== kind || Object.keys(record).sort().join() !== keys) {
    throw new Error("the figure does not fit the question family")
  }

  if (kind === "rect") {
    const { w, h } = record

    if (!whole(w) || !whole(h)) {
      throw new Error("figure sizes must be whole numbers above zero")
    }

    return { kind, w, h }
  }

  const { a, b } = record

  if (!whole(a) || !whole(b)) {
    throw new Error("figure sizes must be whole numbers above zero")
  }

  if (a + b >= 180) {
    throw new Error("the angles must add up to less than 180")
  }

  return { kind, a, b }
}

/** The answer, recomputed from the figure's own numbers. */
export function geometryAnswer(
  family: GeometryFamily,
  figure: unknown,
): number {
  const f = geometryFigure(family, figure)

  return f.kind === "rect" ? f.w * f.h : 180 - f.a - f.b
}

// A number followed by the degree sign, not the tail of a longer number.
const hasDegrees = (text: string, value: number): boolean =>
  new RegExp(`(?<![\\d.])${value}°`, "u").test(text)

/**
 * Checks the question text for what the learner needs to see. The wording
 * must say what is asked, and a triangle's text must repeat its two angles.
 */
export function geometryPromptErrors(
  family: GeometryFamily,
  figure: unknown,
  prompt: string,
): string[] {
  const f = geometryFigure(family, figure)
  const text = prompt.toLowerCase()

  if (f.kind === "rect") {
    return text.includes("area")
      ? []
      : ["The question text does not ask for the area."]
  }

  return text.includes("third angle") &&
    hasDegrees(text, f.a) &&
    hasDegrees(text, f.b)
    ? []
    : ["The angles in the question text do not match the figure."]
}
