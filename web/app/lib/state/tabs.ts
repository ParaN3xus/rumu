// The sessions open as tabs above the chat, left to right, and the ones
// opened lately, newest first (search lists them before anything is typed);
// both remembered in this browser. Opening a session opens its tab (right of
// the one in view). A session only looked at (picked from a list) opens in
// the preview tab, which the next one looked at takes over; writing in it,
// or opening it to keep, keeps it. Past MAX_TABS, the tab least lately
// viewed among those with nothing left to do closes by itself: the session
// stays where it was found, so nothing is lost.

import { reactive, watch } from 'vue'
import type { SessionView, StatsRange } from '../router'
import type { Artifact, BranchId, NodeId, SessionId, SessionInfo, TaskId } from '../types'
import { rememberPlace } from './scrollPlace'

/** What a tab shows when it is left, so going back shows it again: the view
 *  and the panel beside the chat. (Where its conversation was read is the
 *  scroll place, kept per session.) */
export interface TabState {
  view: SessionView
  statsRange: StatsRange | null
  viewAgent: BranchId | null
  artifact: NodeId | Artifact | null
  agentView: BranchId | null
  taskDetail: TaskId | null
  panelBack: BranchId | null
}

/** The open tabs' states, for this page's life. */
export const tabStates: Record<SessionId, TabState> = {}

const KEY = 'rumu.tabs'
const RECENT_KEY = 'rumu.recent'
const PREVIEW_KEY = 'rumu.tabs.preview'

/** How many lately opened sessions are remembered. */
const RECENT = 20

/** How many tabs stay open before settled ones close by themselves. */
export const MAX_TABS = 8

function load(key: string): SessionId[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export const tabs = reactive<{ ids: SessionId[]; recent: SessionId[]; preview: SessionId | null }>({
  ids: load(KEY),
  recent: load(RECENT_KEY),
  preview: localStorage.getItem(PREVIEW_KEY),
})

watch(
  () => tabs.ids,
  (ids) => localStorage.setItem(KEY, JSON.stringify(ids)),
  { deep: true },
)
watch(
  () => tabs.recent,
  (ids) => localStorage.setItem(RECENT_KEY, JSON.stringify(ids)),
  { deep: true },
)
watch(
  () => tabs.preview,
  (id) => (id ? localStorage.setItem(PREVIEW_KEY, id) : localStorage.removeItem(PREVIEW_KEY)),
)

/** Open `id`'s tab, right of `after`'s (at the end when that has none),
 *  and put it first among the lately opened. Unless `keep`, a new tab is
 *  the preview, in place of the one before. */
export function addTab(id: SessionId, after: SessionId | null, keep: boolean): void {
  tabs.recent = [id, ...tabs.recent.filter((x) => x !== id)].slice(0, RECENT)
  if (tabs.ids.includes(id)) {
    if (keep) keepTab(id)
    return
  }
  const afterAt = after ? tabs.ids.indexOf(after) : -1
  let at = afterAt < 0 ? tabs.ids.length : afterAt + 1
  if (!keep && tabs.preview && tabs.ids.includes(tabs.preview)) {
    if (tabs.ids.indexOf(tabs.preview) < at) at--
    dropTab(tabs.preview)
  }
  tabs.ids.splice(at, 0, id)
  if (!keep) tabs.preview = id
}

/** Keep `id`'s tab: no longer the preview. */
export function keepTab(id: SessionId): void {
  if (tabs.preview === id) tabs.preview = null
}

/** Take `id`'s tab off; the tab now in its place (else the one before it),
 *  for a closed tab that was in view. */
export function dropTab(id: SessionId): SessionId | null {
  const at = tabs.ids.indexOf(id)
  if (at < 0) return null
  tabs.ids.splice(at, 1)
  if (tabs.preview === id) tabs.preview = null
  delete tabStates[id]
  rememberPlace(id, null)
  return tabs.ids[at] ?? tabs.ids[at - 1] ?? null
}

/** Keep only the tabs (and lately opened) of sessions that still exist. */
export function pruneTabs(sessions: SessionInfo[]): void {
  const known = new Set(sessions.map((s) => s.id))
  const kept = tabs.ids.filter((id) => known.has(id))
  if (kept.length !== tabs.ids.length) tabs.ids = kept
  const recent = tabs.recent.filter((id) => known.has(id))
  if (recent.length !== tabs.recent.length) tabs.recent = recent
  if (tabs.preview && !tabs.ids.includes(tabs.preview)) tabs.preview = null
}

/** Close the tabs least lately viewed among `settled` until no more than
 *  MAX_TABS are open. */
export function trimTabs(settled: (id: SessionId) => boolean): void {
  const viewed = (id: SessionId): number => {
    const i = tabs.recent.indexOf(id)
    return i < 0 ? Infinity : i
  }
  const candidates = tabs.ids.filter(settled).sort((a, b) => viewed(b) - viewed(a))
  for (const id of candidates) {
    if (tabs.ids.length <= MAX_TABS) break
    dropTab(id)
  }
}
