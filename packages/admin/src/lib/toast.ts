export type ToastIcon =
  | "check"
  | "alert"
  | "wifioff"
  | "refresh"
  | "archive"
  | "trash"

export interface ToastSnapshot {
  readonly id: number
  readonly message: string
  readonly icon: ToastIcon
}

let current: ToastSnapshot | null = null
let nextId = 1
let timer: ReturnType<typeof setTimeout> | undefined = undefined
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of [...listeners]) {
    listener()
  }
}

export const toastStore = {
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  },
  getSnapshot: (): ToastSnapshot | null => current,
}

export function showToast(message: string, icon: ToastIcon = "check"): void {
  clearTimeout(timer)
  current = { id: nextId, message, icon }
  nextId += 1
  emit()
  timer = setTimeout(() => {
    current = null
    emit()
  }, 3800)
}
