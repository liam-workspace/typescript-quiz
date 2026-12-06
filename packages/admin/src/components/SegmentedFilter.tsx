import type { JSX } from "react"

export interface SegmentOption<V extends string> {
  readonly value: V
  readonly label: string
}

export interface SegmentedFilterProps<V extends string> {
  readonly label: string
  readonly options: ReadonlyArray<SegmentOption<V>>
  readonly value: V
  readonly onChange: (value: V) => void
}

export function SegmentedFilter<V extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedFilterProps<V>): JSX.Element {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => {
            onChange(option.value)
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
