<script setup lang="ts">
// Center column, the one paper sheet on the canvas: the shell around the
// open session's view. On wide screens the open sessions run as tabs along
// its top edge (SessionTabs) and say which one is in view; below lg the
// header carries the session's title and who it runs as instead. Under
// them, the view tabs and, beside them, who the session runs as (wide) and
// the project it is in. The composer card sits at the foot (BranchChat); the
// view between them is the
// conversation (ConversationView), the raw trajectory (TraceView), its usage
// statistics (StatsView) or its sub-agents as a diagram (BranchGraph). The
// content column is capped at --col-max (main.css), centered. On phones and
// in portrait the sheet drops its card edges and becomes the page (main.css).
//
// Beside the conversation, under the tabs, the open session's side pane:
// an artifact, a sub-agent, a background task's output or a plugin's panel.
// At xl it is the sheet's right half, behind a rule, so the tabs above span
// both (they switch the pane with the session); below xl it rises over the
// desk as a sheet of its own. The column eases open and shut (fr tracks
// interpolate) instead of snapping the conversation to half its width, and
// the sheet clips the pane while it slides in (motion.ts, SIDE_SHEET).
//
// The landing page picks the new session's assistant and project in a row of
// their own above the composer. On a phone the composer sits at the foot of
// the page, where it stays once the session opens; wider, the hero and the
// composer are centered together.
import { computed } from 'vue'
import { t } from '../../i18n'
import { assistantCat } from '../../lib/assistantFace'
import { connected, isBusy, state } from '../../lib/store'
import { layout, toggleSidebar } from '../../lib/layout'
import { openArtifact } from '../../lib/artifacts'
import { openPanelOf } from '../../lib/plugins'
import { SIDE_SHEET } from '../../lib/motion'
import { openPage } from '../../lib/router'
import BranchChat from './BranchChat.vue'
import CardDrawer from './CardDrawer.vue'
import Composer from './Composer.vue'
import ConversationView from './ConversationView.vue'
import TraceView from './TraceView.vue'
import StatsView from './StatsView.vue'
import BranchGraph from './BranchGraph.vue'
import ViewTabs from './ViewTabs.vue'
import Welcome from './Welcome.vue'
import SessionPickers from './SessionPickers.vue'
import SessionProject from './SessionProject.vue'
import SessionTabs from './SessionTabs.vue'
import AgentPanel from './AgentPanel.vue'
import ArtifactPanel from './ArtifactPanel.vue'
import TaskOutputPanel from './TaskOutputPanel.vue'
import PluginPanel from '../plugins/PluginPanel.vue'
import AssistantAvatar from '../brand/AssistantAvatar.vue'
import RumuMark from '../brand/RumuMark.vue'
import Icon from '../ui/Icon.vue'

/** The side pane's place: an overlay below xl, the sheet's right half at xl,
 *  where its header lines up with the view tabs' row (lg:h-9.75 + its rule). */
const SIDE =
  'fixed inset-2 z-45 shadow-pop sm:inset-3 xl:static xl:z-auto xl:rounded-none xl:border-l xl:border-line-soft xl:shadow-none xl:[&>header]:h-10 xl:[&>header]:min-h-0'

/** What the side pane shows, if anything: an artifact first, then a
 *  sub-agent, a background task's output, a plugin's panel. */
const side = computed(() => {
  if (state.sessionId && openArtifact.value) return 'artifact'
  if (state.agentView && state.branches[state.agentView]) return 'agent'
  if (state.taskDetail && state.tasks[state.taskDetail]) return 'task'
  if (state.sessionId && openPanelOf()) return 'plugin'
  return null
})

/** The open session's assistant, by name. */
const scope = computed(() => {
  const s = state.session
  if (!s) return null
  const assistant = state.assistants.find((a) => a.id === s.assistant)
  return {
    assistant: s.assistant,
    assistantName: assistant?.name ?? s.assistant.slice(0, 8),
    cat: assistantCat(assistant ?? { id: s.assistant }),
  }
})
</script>

<template>
  <section
    class="sheet m-2 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-sheet bg-surface sm:m-3 lg:mx-0 lg:my-4"
  >
    <!-- wide: the open sessions as tabs, in place of the title row -->
    <SessionTabs class="max-lg:hidden" />
    <!-- the conversation and, at xl, the side pane beside it -->
    <div
      class="flex min-h-0 flex-1 flex-col xl:grid xl:grid-rows-[minmax(0,1fr)] xl:overflow-x-clip xl:transition-[grid-template-columns] xl:duration-350 xl:ease-in-out"
      :class="
        side ? 'xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' : 'xl:grid-cols-[minmax(0,1fr)_minmax(0,0fr)]'
      "
    >
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <header class="flex-none px-4 sm:px-6" :class="{ 'border-b border-line-soft': state.sessionId }">
          <div class="flex items-center gap-2 lg:hidden" :class="state.sessionId ? 'min-h-14' : 'min-h-16'">
            <!-- the sessions sidebar is a drawer below lg -->
            <button
              class="icon-btn -ml-1.5 size-8 flex-none lg:hidden"
              :title="t('chat.header.sessions')"
              :aria-label="t('chat.header.openSessions')"
              :aria-expanded="layout.sidebarOpen"
              @click="toggleSidebar"
            >
              <Icon name="menu" :size="16" />
            </button>
            <Transition
              mode="out-in"
              enter-active-class="transition duration-300 ease-soft"
              enter-from-class="translate-y-1 opacity-0"
              leave-active-class="transition duration-150"
              leave-to-class="opacity-0"
            >
              <button
                v-if="scope"
                :key="scope.assistant"
                type="button"
                class="-my-1 flex flex-none items-center rounded-[9px] transition-transform duration-200 ease-soft hover:-translate-y-px"
                :title="scope.assistantName"
                :aria-label="scope.assistantName"
                @click="openPage('assistants', scope.assistant)"
              >
                <AssistantAvatar :id="scope.assistant" :cat="scope.cat" :size="30" />
              </button>
            </Transition>
            <Transition
              mode="out-in"
              enter-active-class="transition duration-300 ease-soft"
              enter-from-class="translate-y-1 opacity-0"
              leave-active-class="transition duration-150"
              leave-to-class="opacity-0"
            >
              <span
                :key="state.sessionId ?? ''"
                class="min-w-0 truncate text-title font-bold"
                :title="state.session?.title"
              >
                {{ state.session?.title || (state.sessionId ? t('common.untitled') : '') }}
              </span>
            </Transition>
            <span class="ml-auto flex min-w-0 flex-none items-center gap-2">
              <Transition
                enter-active-class="transition duration-200 ease-soft"
                enter-from-class="translate-x-1 opacity-0"
                leave-active-class="transition duration-200"
                leave-to-class="opacity-0"
              >
                <span
                  v-if="isBusy"
                  class="mr-1 inline-flex items-center gap-2 text-micro font-semibold text-brand-strong"
                >
                  <span class="dot-live size-1.5 rounded-full bg-brand" />
                  <span class="hidden sm:inline">{{ t('chat.header.running') }}</span>
                </span>
              </Transition>
            </span>
          </div>
          <div v-if="state.sessionId" class="flex gap-4 lg:h-9.75 lg:items-end">
            <ViewTabs class="flex-none" />
            <span class="ml-auto flex min-w-0 items-center gap-1.5 pb-1.5">
              <!-- wide, the title row is gone: who the session runs as sits here -->
              <button
                v-if="scope"
                type="button"
                class="scope-tag max-lg:hidden"
                :title="scope.assistantName"
                @click="openPage('assistants', scope.assistant)"
              >
                <AssistantAvatar :id="scope.assistant" :cat="scope.cat" :size="14" />
                <span class="truncate">{{ scope.assistantName }}</span>
              </button>
              <SessionProject />
            </span>
          </div>
        </header>

        <Transition
          mode="out-in"
          enter-active-class="transition duration-300 ease-soft"
          enter-from-class="translate-y-2 opacity-0"
          leave-active-class="transition duration-150 ease-soft"
          leave-to-class="-translate-y-1 opacity-0"
        >
          <!-- landing: the composer is the one thing to touch -->
          <div
            v-if="!state.sessionId && !state.booting"
            key="landing"
            class="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-3 pt-1 pb-3 sm:justify-center sm:px-4 sm:pb-10"
          >
            <div class="flex w-full max-w-[var(--col-max)] flex-1 flex-col sm:flex-none">
              <Welcome class="my-auto sm:my-0" />
              <div class="mt-8 mb-2 flex min-w-0 items-center gap-1.5 px-1.5">
                <SessionPickers />
              </div>
              <Composer />
            </div>
          </div>

          <!-- booting straight into a session (a refresh on `/s/<id>`): hold the
           sheet with a quietly breathing wordmark rather than flashing the
           landing page while the tree loads -->
          <div
            v-else-if="!state.sessionId"
            key="booting"
            class="flex min-h-0 flex-1 items-center justify-center"
          >
            <RumuMark :height="30" live :offline="!connected" />
          </div>

          <!-- the open session: its view + the composer at the foot of the sheet -->
          <BranchChat v-else key="chat">
            <template #default="{ composerOf }">
              <!-- a view switch: the new view settles in, the old one goes at once -->
              <Transition
                enter-active-class="transition-[opacity,translate] duration-300 ease-soft"
                enter-from-class="translate-y-1.5 opacity-0"
              >
                <ConversationView v-if="state.view === 'chat'" :composer-of="composerOf" />
                <TraceView v-else-if="state.view === 'trace'" />
                <StatsView v-else-if="state.view === 'stats'" />
                <BranchGraph v-else />
              </Transition>
            </template>
          </BranchChat>
        </Transition>
      </div>
      <Transition v-bind="SIDE_SHEET">
        <ArtifactPanel v-if="side === 'artifact'" key="artifact" :class="SIDE" />
        <AgentPanel v-else-if="side === 'agent'" key="agent" :class="SIDE" />
        <TaskOutputPanel v-else-if="side === 'task'" key="task" :class="SIDE" />
        <PluginPanel v-else-if="side === 'plugin'" key="plugin" :class="SIDE" />
      </Transition>
    </div>

    <CardDrawer />
  </section>
</template>
