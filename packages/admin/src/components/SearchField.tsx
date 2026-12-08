import type { JSX } from "react"

export interface SearchFieldProps {
  readonly id: string
  readonly label: string
  // The search now in force. Change the component's `key` when it changes.
  readonly value: string
  readonly onSearch: (value: string) => void
}

// Searches when the admin presses Enter or the phone's search key, so a half
// typed word never reloads the list.
export function SearchField({
  id,
  label,
  value,
  onSearch,
}: SearchFieldProps): JSX.Element {
  return (
    <form
      className="search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault()

        const typed = new FormData(event.currentTarget).get("q")

        onSearch(typeof typed === "string" ? typed.trim() : "")
      }}
    >
      <label className="sr" htmlFor={id}>
        {label}
      </label>
      <input
        className="input"
        type="search"
        id={id}
        name="q"
        placeholder={label}
        defaultValue={value}
        maxLength={200}
      />
    </form>
  )
}
