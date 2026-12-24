/**
 * A PDF written by hand: lines, boxes and Helvetica on fixed pages — all the
 * printed logbook needs, in a few kilobytes and with nothing to download, so
 * it works with no signal. The two fonts are the ones every PDF reader has
 * built in, so no font file travels in the document either.
 *
 * Coordinates are points from the TOP LEFT, as a page is read; PDF's own run
 * from the bottom, and that is turned round here and nowhere else.
 */

/** Helvetica's own widths (AFM), 1/1000 em, from the space to "~". */
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
]
/** What the built-in fonts' encoding has beyond Latin-1. */
const WINANSI: Record<string, number> = { "€": 0x80, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 }

/** The text as the fonts can show it: an accent they lack is dropped, a character they lack is "?". */
export function pdfText(text: string): string {
  let out = ""
  for (const ch of text.replace(/\s+/g, " ")) {
    const code = ch.codePointAt(0)!
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) out += ch
    else if (WINANSI[ch]) out += String.fromCharCode(WINANSI[ch])
    else {
      const plain = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      out += /^[\x20-\x7e]+$/.test(plain) ? plain : "?"
    }
  }
  return out
}

/** How wide a text is set, in points. */
export function textWidth(text: string, size: number, bold = false): number {
  const table = bold ? BOLD : REGULAR
  let w = 0
  for (const ch of pdfText(text)) w += table[ch.charCodeAt(0) - 32] ?? 556
  return (w * size) / 1000
}

/** Cut to a width, with an ellipsis. */
export function clipText(text: string, width: number, size: number, bold = false): string {
  if (textWidth(text, size, bold) <= width) return text
  let cut = text
  while (cut && textWidth(`${cut}…`, size, bold) > width) cut = cut.slice(0, -1)
  return cut ? `${cut.trimEnd()}…` : ""
}

/** Over two lines at most, broken between words, the second cut where it still does not fit. */
export function twoLines(text: string, width: number, size: number): string[] {
  if (textWidth(text, size) <= width) return [text]
  const words = text.split(" ")
  let first = ""
  while (words.length > 0 && textWidth(first ? `${first} ${words[0]}` : words[0], size) <= width) first = first ? `${first} ${words.shift()}` : words.shift()!
  // One word longer than the line is cut where it stands.
  return first ? (words.length > 0 ? [first, clipText(words.join(" "), width, size)] : [first]) : [clipText(text, width, size)]
}

const n = (v: number) => String(Math.round(v * 100) / 100)

export interface TextStyle {
  size?: number
  bold?: boolean
  /** 0 black … 1 white. */
  grey?: number
  align?: "left" | "right" | "center"
}

export class PdfPage {
  readonly ops: string[] = []
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}

  /** `x` is the left, right or middle, by `align`; `y` the baseline. */
  text(text: string, x: number, y: number, { size = 7, bold = false, grey = 0, align = "left" }: TextStyle = {}): this {
    const shown = pdfText(text)
    if (!shown.trim()) return this
    const w = align === "left" ? 0 : textWidth(text, size, bold)
    const at = align === "right" ? x - w : align === "center" ? x - w / 2 : x
    const escaped = shown.replace(/[\\()]/g, (c) => `\\${c}`)
    this.ops.push(`${n(grey)} g BT /${bold ? "B" : "R"} ${n(size)} Tf ${n(at)} ${n(this.height - y)} Td (${escaped}) Tj ET`)
    return this
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.4, grey = 0): this {
    this.ops.push(`${n(grey)} G ${n(width)} w ${n(x1)} ${n(this.height - y1)} m ${n(x2)} ${n(this.height - y2)} l S`)
    return this
  }

  fill(x: number, y: number, w: number, h: number, grey: number): this {
    this.ops.push(`${n(grey)} g ${n(x)} ${n(this.height - y - h)} ${n(w)} ${n(h)} re f`)
    return this
  }

  /** One pen stroke through its points. */
  stroke(points: readonly { x: number; y: number }[], width = 0.6): this {
    if (points.length === 0) return this
    const [a, ...rest] = points
    const to = rest.length > 0 ? rest : [{ x: a.x + 0.1, y: a.y }]
    this.ops.push(`0 G ${n(width)} w 1 J 1 j ${n(a.x)} ${n(this.height - a.y)} m ${to.map((p) => `${n(p.x)} ${n(this.height - p.y)} l`).join(" ")} S`)
    return this
  }
}

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff)

/** Zlib, which is what `/FlateDecode` reads — null where the browser has no `CompressionStream`. */
async function deflate(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null
  try {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return null
  }
}

/** The document: its pages, and a title the reader shows. */
export async function writePdf(pages: readonly PdfPage[], title: string): Promise<Uint8Array> {
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let at = 0
  const put = (b: Uint8Array | string) => {
    const bytes = typeof b === "string" ? latin1(b) : b
    parts.push(bytes)
    at += bytes.length
  }
  const object = (id: number, body: () => void) => {
    offsets[id] = at
    put(`${id} 0 obj\n`)
    body()
    put("\nendobj\n")
  }
  const FIRST = 6
  put("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
  object(1, () => put("<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>"))
  object(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${FIRST + i * 2} 0 R`).join(" ")}] >>`))
  object(3, () => put("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"))
  object(4, () => put("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"))
  object(5, () => put(`<< /Title (${pdfText(title).replace(/[\\()]/g, (c) => `\\${c}`)}) >>`))
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]
    object(FIRST + i * 2, () =>
      put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.width)} ${n(p.height)}] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents ${FIRST + i * 2 + 1} 0 R >>`),
    )
    const plain = latin1(p.ops.join("\n"))
    const packed = await deflate(plain)
    const body = packed ?? plain
    object(FIRST + i * 2 + 1, () => {
      put(`<< /Length ${body.length}${packed ? " /Filter /FlateDecode" : ""} >>\nstream\n`)
      put(body)
      put("\nendstream")
    })
  }
  const xref = at
  const count = FIRST + pages.length * 2
  put(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let id = 1; id < count; id++) put(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`)
  put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`)

  const out = new Uint8Array(at)
  let o = 0
  for (const b of parts) {
    out.set(b, o)
    o += b.length
  }
  return out
}
