/** Hand text to the browser as a file download. Nothing is sent anywhere. */
export function saveTextFile(
  filename: string,
  text: string,
  type: string,
): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement("a")

  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 0)
}
