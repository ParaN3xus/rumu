<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, type Component } from 'vue'
import Sidebar from './components/Sidebar.vue'
import AuthGate from './components/AuthGate.vue'
import { auth } from './lib/auth'
import ChatView from './components/chat/ChatView.vue'
import AssistantsPage from './components/pages/AssistantsPage.vue'
import LibraryPage from './components/pages/LibraryPage.vue'
import ProjectsPage from './components/pages/ProjectsPage.vue'
import SettingsPage from './components/pages/SettingsPage.vue'
import Lightbox from './components/Lightbox.vue'
import DropOverlay from './components/DropOverlay.vue'
import Toasts from './components/Toasts.vue'
import SessionSearch from './components/chat/SessionSearch.vue'
import StopConfirm from './components/chat/StopConfirm.vue'
import Modal from './components/ui/Modal.vue'
import { t } from './i18n'
import { closePanels, itemDialog, layout, leaveItem, WIDE } from './lib/layout'
import { SWAP } from './lib/motion'
import { closePage, sheetOf, type Page } from './lib/router'
import { state } from './lib/store'

const PAGES: Record<Page, Component> = {
  decks: LibraryPage,
  workspaces: ProjectsPage,
  assistants: AssistantsPage,
  projects: ProjectsPage,
  settings: SettingsPage,
}

// Below lg the sidebar is a drawer; the header button in ChatView toggles it
// and the scrim below sits over the chat. Keep the open state honest when the
// viewport crosses that breakpoint.
let lg: MediaQueryList | null = null

function onBreakpoint(): void {
  layout.wide = lg?.matches ?? false
  if (layout.wide) layout.sidebarOpen = false
}

/** Settings beside the sidebar: a dialog over the desk, not a sheet. */
const settingsDialog = computed(() => layout.wide && state.page?.page === 'settings')
/** The page on the chat's sheet, if any. */
const sheetPage = computed(() => (settingsDialog.value ? null : state.page))

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  if (state.drawers.length) return
  if (layout.searchOpen) layout.searchOpen = false
  else if (settingsDialog.value) closePage()
  else if (itemDialog()) leaveItem()
  else closePanels()
}

onMounted(() => {
  lg = window.matchMedia(WIDE)
  onBreakpoint()
  lg.addEventListener('change', onBreakpoint)
  window.addEventListener('keydown', onKey)
})

onBeforeUnmount(() => {
  lg?.removeEventListener('change', onBreakpoint)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <AuthGate v-if="auth.status !== 'ready'" />
  <!-- Two sheets of paper on the canvas: the sessions (a card at lg, the
       drawer below it) and the chat — the one the conversation is written on.
       Everything about the open session (its tabs, branches, cards in play,
       the side pane beside the conversation) lives on that sheet; below lg
       the sidebar overlays the chat, leaving it alone on screen. A
       management page (the library, the workspaces, …) takes the chat's
       place while its route is open; the chat stays mounted beneath it, so
       its draft and scroll survive. The cards share one 16px gutter on every
       side, so the desk reads as an even grid. The row is the desk's height,
       not its content's: an auto row made every layout anywhere in the chat
       measure the whole timeline to size it. -->
  <div
    v-else
    class="desk grid h-full grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-x-4 lg:pr-4"
  >
    <Sidebar
      class="fixed inset-y-0 left-0 z-50 w-[min(86vw,300px)] border-r border-line-soft bg-canvas transition-transform duration-300 ease-soft lg:static lg:z-auto lg:my-4 lg:ml-4 lg:w-auto lg:translate-x-0 lg:rounded-sheet lg:border-0 lg:bg-surface lg:shadow-card lg:ring-1 lg:ring-line"
      :class="layout.sidebarOpen ? 'translate-x-0 shadow-pop' : '-translate-x-full lg:translate-x-0'"
      :inert="!layout.sidebarOpen && !layout.wide ? '' : undefined"
      :aria-hidden="!layout.sidebarOpen && !layout.wide ? 'true' : undefined"
    />
    <!-- the chat and the pages share one cell, so a switch cross-fades -->
    <Transition v-bind="SWAP">
      <ChatView v-show="!sheetPage" class="col-start-1 row-start-1 lg:col-start-2" />
    </Transition>
    <Transition v-bind="SWAP">
      <component
        :is="PAGES[sheetPage.page]"
        v-if="sheetPage"
        :key="sheetOf(sheetPage.page)"
        class="col-start-1 row-start-1 lg:col-start-2"
      />
    </Transition>
    <!-- settings at lg: a dialog over the desk, which stays as it was -->
    <Modal
      :open="settingsDialog"
      :label="t('settings.title')"
      :z="55"
      wrapper-class="p-8"
      panel-class="h-[min(48rem,100%)] w-[min(64rem,100%)] rounded-sheet"
      @close="closePage"
    >
      <SettingsPage modal />
    </Modal>
    <Lightbox />
    <SessionSearch />
    <StopConfirm />
    <Toasts />
    <!-- a file dropped anywhere in the app lands in the composer -->
    <DropOverlay />

    <Transition
      enter-active-class="transition-opacity duration-300"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-200"
      leave-to-class="opacity-0"
    >
      <div
        v-if="layout.sidebarOpen"
        class="fixed inset-0 z-40 bg-scrim lg:hidden"
        @click="layout.sidebarOpen = false"
      />
    </Transition>
  </div>
</template>
