import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useRef, useState, type JSX } from "react"
import { MathFrame } from "../components/MathFrame.js"
import { NewRequestForm } from "../components/NewRequestForm.js"
import { createMathGenerationRequest } from "../lib/math-candidates-api.js"
import { describeMathError } from "../lib/math-errors.js"
import {
  MATH_PATTERNS,
  validateRequestForm,
  type RequestFormErrors,
  type RequestFormValues,
} from "../lib/math-patterns.js"
import type { MathRequestInput } from "../lib/math-types.js"
import { showToast } from "../lib/toast.js"

export function NewRequestScreen({
  send,
}: {
  readonly send: (input: MathRequestInput) => Promise<void>
}): JSX.Element {
  const [pattern, setPattern] = useState<string>(MATH_PATTERNS[0].code)
  const [errors, setErrors] = useState<RequestFormErrors>({})
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)

  const submit = async (values: RequestFormValues) => {
    const result = validateRequestForm(values)

    if (!result.ok) {
      setErrors(result.errors)

      return
    }

    // A second press while the first is in flight must not queue a second batch.
    if (inflight.current) {
      return
    }

    inflight.current = true
    setErrors({})
    setBusy(true)

    try {
      await send(result.input)
    } catch (error) {
      setErrors({ form: describeMathError(error) })
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  return (
    <MathFrame tab="requests">
      <h2 className="h2">New request</h2>
      <p className="sub">Four question patterns are available today.</p>
      <NewRequestForm
        pattern={pattern}
        onPatternChange={setPattern}
        errors={errors}
        busy={busy}
        onSubmit={(values) => {
          void submit(values)
        }}
      />
    </MathFrame>
  )
}

export const Route = createFileRoute("/_shell/candidates/new")({
  component: NewRequestRoute,
})

function NewRequestRoute() {
  const navigate = useNavigate()
  const send = async (input: MathRequestInput) => {
    await createMathGenerationRequest(input)
    showToast("Request sent.")
    await navigate({ to: "/candidates" })
  }

  return <NewRequestScreen send={send} />
}
