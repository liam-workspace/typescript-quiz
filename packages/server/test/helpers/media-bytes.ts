const pad = (head: readonly number[], text: string): Buffer => Buffer.concat([Buffer.from(head), Buffer.from(text)])
const riff = (kind: string, text: string): Buffer =>
  Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from(kind), Buffer.from(text)])

/** Real leading signatures, with a caller text after them so distinct tests get distinct checksums. */
export const mp3 = (text = ""): Buffer => pad([0x49, 0x44, 0x33], text)

export const mp3Frame = (text = ""): Buffer => pad([0xff, 0xfb], text)

export const wav = (text = ""): Buffer => riff("WAVE", text)

export const png = (text = ""): Buffer => pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], text)

export const jpeg = (text = ""): Buffer => pad([0xff, 0xd8, 0xff], text)

export const webp = (text = ""): Buffer => riff("WEBP", text)
