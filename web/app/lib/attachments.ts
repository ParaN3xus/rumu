// Attachments: images and files — the placement rule and the blob store.
//
// A content's text carries anchors: `[Image #N]` names the N-th image
// (1-based). The first valid anchor of an image places it; repeated,
// out-of-range or malformed anchors stay literal text. An image with no
// anchor follows all of the text, in order, and the files follow those: a
// file is named to the model, not shown, so it has no anchor. This mirrors
// `Content::segments` in rumu-core exactly — the model projection,
// transcripts and this UI all follow it.
//
// The web composer itself never places anchors mid-text: like the Claude and
// ChatGPT web apps, a message's images lead it (`withLeadingAnchors`), and
// the draft the user types is plain text.

import { rumu } from './api'
import type { Attachment, AttachmentKind, Content } from './types'

/** Where an attachment's bytes live: the content-addressed blob store. */
export function blobUrl(hash: string): string {
  return `${rumu.base}/blobs/${hash}`
}

/** Where a prompt's image (or an MCP result's) is copied in the session's
 *  `@scratch`: `.inbox/attachments/<hash prefix>.<ext>`. Mirrors
 *  `Attachment::scratch_path` in rumu-core, for an image. */
export function scratchPath(a: Attachment): string {
  const sub = a.mime.slice(a.mime.indexOf('/') + 1)
  return `.inbox/attachments/${a.hash.slice(0, 12)}.${sub === 'jpeg' ? 'jpg' : sub}`
}

/** The kind of an attachment. Records written before kinds existed are
 *  images, and a draft kept (or a machine running a version) from before
 *  files were told apart from text calls a file a document. */
export function kindOf(a: Attachment): AttachmentKind {
  const kind = a.kind as AttachmentKind | 'document' | undefined
  return kind === 'document' ? 'file' : (kind ?? 'image')
}

/** The text behind the anchors of the images in `attachments` — the form
 *  every web-composed message takes. The anchors touch: the projection cuts
 *  the text at each one, and a whitespace-only piece between two images
 *  would be an empty text block (Anthropic rejects those). */
export function withLeadingAnchors(text: string, attachments: Attachment[]): string {
  const images = attachments.filter((a) => kindOf(a) !== 'file')
  if (!images.length) return text
  const head = images.map((_, i) => `[Image #${i + 1}]`).join('')
  return text ? `${head}\n${text}` : head
}

/** The text a user typed: a message's text without the anchors it leads
 *  with (`withLeadingAnchors`'s inverse). A message sent while files had
 *  anchors of their own leads with `[Document #N]` too. */
export function typedText(text: string, attachments: Attachment[]): string {
  if (!attachments.length) return text
  return text.replace(/^(\[(Image|Document) #\d+\])+\n?/, '')
}

/** One piece of a content, in reading order: text, an image — `n` is its
 *  1-based number among the images, `anchored` false when its anchor was
 *  missing from the text and it follows the text instead — or a file. */
export type ContentSegment =
  | { type: 'text'; text: string }
  | { type: 'image'; n: number; attachment: Attachment; anchored: boolean }
  | { type: 'file'; attachment: Attachment }

/** Split a content into text and attachments, in reading order (see the
 *  module comment for the rule). Never emits an empty text segment. */
export function contentSegments(content: Content): ContentSegment[] {
  const text = content.text
  const items = content.attachments ?? []
  const images = items.filter((a) => kindOf(a) !== 'file')
  const placed = new Set<number>()
  const out: ContentSegment[] = []
  const anchor = /\[Image #([1-9]\d*)\]/g
  let last = 0
  for (const m of text.matchAll(anchor)) {
    const n = Number(m[1])
    // A repeated or out-of-range anchor stays literal text.
    if (n > images.length || placed.has(n)) continue
    if (last < m.index) out.push({ type: 'text', text: text.slice(last, m.index) })
    placed.add(n)
    out.push({ type: 'image', n, attachment: images[n - 1]!, anchored: true })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  images.forEach((attachment, i) => {
    if (!placed.has(i + 1)) out.push({ type: 'image', n: i + 1, attachment, anchored: false })
  })
  for (const attachment of items) {
    if (kindOf(attachment) === 'file') out.push({ type: 'file', attachment })
  }
  return out
}

/** An attachment as plain text — the form text-only readers (previews, the
 *  clipboard) see it in. A file has no pixels, so it is named alone. */
export function attachmentPlaceholder(a: Attachment): string {
  const kind = kindOf(a)
  if (kind === 'file') return a.name ? `[file: ${a.name}]` : '[file]'
  const at = a.name ? `${a.name} ${a.width}×${a.height}` : `${a.width}×${a.height}`
  return `[${kind}: ${at}]`
}

/** The content with every attachment as its placeholder — `Content::rendered`. */
export function renderedContent(content: Content | undefined): string {
  if (!content?.attachments?.length) return content?.text ?? ''
  let out = ''
  for (const seg of contentSegments(content)) {
    if (seg.type === 'text') {
      out += seg.text
    } else {
      const inline = seg.type === 'image' && seg.anchored
      if (!inline && out !== '' && !out.endsWith('\n')) out += '\n'
      out += attachmentPlaceholder(seg.attachment)
    }
  }
  return out
}

/** Whether a file opens like an image the server takes (PNG, JPEG, GIF,
 *  WebP) — read from its first bytes rather than the type the browser
 *  guessed from its name. Only such a file gets a local preview; the server
 *  decides what an upload is, the same way. */
export async function isImageFile(file: File): Promise<boolean> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0))
  return (
    (b[0] === 0x89 && at(1, 'PNG')) ||
    (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
    at(0, 'GIF8') ||
    (at(0, 'RIFF') && at(8, 'WEBP'))
  )
}

/**
 * Upload a file to the blob store (`POST /blobs`, same origin). The server
 * sniffs the bytes: an image is normalized once (max 2000px edge, 20 MiB in)
 * and any other file is stored as it is (64 MiB at most); the JSON
 * `Attachment` naming the stored blob comes back. A refusal is a 400
 * carrying `{error}`.
 */
export async function uploadBlob(file: File, signal?: AbortSignal): Promise<Attachment> {
  const res = await fetch(`${rumu.base}/blobs?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
    signal,
  })
  const data = (await res.json().catch(() => null)) as (Partial<Attachment> & { error?: string }) | null
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`.trim() || 'upload failed')
  // A file has no pixels: zero is a valid width and height.
  if (
    !data ||
    typeof data.hash !== 'string' ||
    typeof data.width !== 'number' ||
    typeof data.height !== 'number'
  ) {
    throw new Error('malformed upload response')
  }
  return data as Attachment
}
