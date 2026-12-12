<template>
  <div
    ref="containerRef"
    class="vt-scroll table-scroll"
    data-testid="virtual-table"
    @scroll.passive="onScroll"
    @focusin="onFocusIn"
    @focusout="onFocusOut"
  >
    <table class="data-table vt-table">
      <colgroup>
        <col v-for="column in columns" :key="column" />
        <col />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th v-for="column in columns" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr aria-hidden="true" class="vt-spacer">
          <td :colspan="colSpan" :style="{ height: `${topPad}px` }"></td>
        </tr>
        <tr
          v-for="row in visibleRows"
          :id="`vt-row-${row.id}`"
          :key="String(row.id)"
          :data-testid="`row-${row.id}`"
          :data-status="String(row.status)"
        >
          <td v-for="column in columns" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in actionsFor(row)"
              :key="action.name"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action.name}`"
              :disabled="action.disabled"
              :title="action.title ?? ''"
              @click="emit('action', action.name, row)"
            >
              {{ action.name }}
            </button>
          </td>
        </tr>
        <tr aria-hidden="true" class="vt-spacer">
          <td :colspan="colSpan" :style="{ height: `${bottomPad}px` }"></td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="colSpan" class="empty-state">{{ emptyText }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { EntryRow } from '@/data/types'

export type RowAction = { name: string; disabled?: boolean; title?: string }

const props = withDefaults(
  defineProps<{
    rows: EntryRow[]
    columns: string[]
    actions: string[]
    emptyText: string
    actionProvider?: (row: EntryRow) => RowAction[]
    estimate?: number
  }>(),
  // 长条目会折成 2~3 行，默认估算取偏大值；真实测量后会被平均行高取代。
  { estimate: 56 },
)

const emit = defineEmits<{ action: [action: string, row: EntryRow] }>()

const colSpan = computed(() => props.columns.length + 2)
const containerRef = ref<HTMLDivElement | null>(null)

// ---- 视口与滚动位置 ----
const scrollTop = ref(0)
const viewHeight = ref(600)
const widthVersion = ref(0)
let lastWidth = 0
let rafId = 0
let widthChanged = false

// ---- 动态行高：长条目折行后行高变大，按真实测量值缓存 ----
const heightMap = new Map<number, number>()
const heightVersion = ref(0)
// 已测量行的平均高度，用于未测量区段，显著降低远距离累计偏差。
const avgHeight = ref(props.estimate)
const OVERSCAN = 8

// ---- 键盘焦点：获得焦点的行始终保留在 DOM 中，不会因虚拟滚动失焦 ----
const focusedId = ref<number | null>(null)

// ---- 末行锚点：稳定渲染时持续记录视口内最靠近底边的行，
// 视口宽度变化的瞬间用它恢复位置（此刻记录的仍是旧布局）。 ----
let lastAnchor: { id: number; gap: number } | null = null
let pendingAnchor: { id: number; gap: number } | null = null

const offsets = computed<number[]>(() => {
  // 依赖 heightVersion，行高测量更新后重新计算累计偏移。
  void heightVersion.value
  const fallback = avgHeight.value
  const result = new Array<number>(props.rows.length + 1)
  result[0] = 0
  for (let i = 0; i < props.rows.length; i += 1) {
    const id = Number(props.rows[i].id)
    result[i + 1] = result[i] + (heightMap.get(id) ?? fallback)
  }
  return result
})

const totalHeight = computed(() => offsets.value[props.rows.length] ?? 0)

function upperBound(target: number): number {
  const arr = offsets.value
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid] <= target) lo = mid + 1
    else hi = mid
  }
  return lo
}

function lowerBound(target: number): number {
  const arr = offsets.value
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid] < target) lo = mid + 1
    else hi = mid
  }
  return lo
}

const range = computed(() => {
  // widthVersion 作为依赖：视口宽度变化后强制重算并触发重测行高。
  void widthVersion.value
  const count = props.rows.length
  if (count === 0) return { start: 0, end: 0 }
  let start = Math.max(0, upperBound(scrollTop.value) - 1 - OVERSCAN)
  let end = Math.min(count, lowerBound(scrollTop.value + viewHeight.value) + OVERSCAN)
  if (focusedId.value !== null) {
    const idx = props.rows.findIndex((row) => Number(row.id) === focusedId.value)
    if (idx >= 0) {
      start = Math.min(start, idx)
      end = Math.max(end, idx + 1)
    }
  }
  return { start, end }
})

const visibleRows = computed(() => props.rows.slice(range.value.start, range.value.end))
const topPad = computed(() => offsets.value[range.value.start] ?? 0)
const bottomPad = computed(() => totalHeight.value - (offsets.value[range.value.end] ?? 0))

function actionsFor(row: EntryRow): RowAction[] {
  if (props.actionProvider) return props.actionProvider(row)
  return props.actions.map((name) => ({ name }))
}

function onScroll() {
  const el = containerRef.value
  if (!el || rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    if (containerRef.value) scrollTop.value = containerRef.value.scrollTop
  })
}

function onFocusIn(event: FocusEvent) {
  const tr = (event.target as HTMLElement | null)?.closest('tr[data-testid^="row-"]')
  if (tr) {
    const match = tr.getAttribute('data-testid')?.match(/^row-(.+)$/)
    if (match) focusedId.value = Number(match[1])
  }
}

function onFocusOut() {
  focusedId.value = null
}

function raf(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

/** 某行相对滚动容器顶边的真实位置；未渲染时返回 null。 */
function rowRectInContainer(id: number): { top: number; bottom: number; height: number } | null {
  const el = containerRef.value
  const rowEl = el?.querySelector<HTMLElement>(`tr[data-testid="row-${id}"]`)
  if (!el || !rowEl) return null
  const containerTop = el.getBoundingClientRect().top
  const rect = rowEl.getBoundingClientRect()
  return { top: rect.top - containerTop, bottom: rect.bottom - containerTop, height: rect.height }
}

// 测量当前渲染行的真实高度，刷新平均高度，并在稳定期持续记录末行锚点。
function measureRows() {
  const el = containerRef.value
  if (!el) return
  const rowEls = el.querySelectorAll<HTMLElement>('tr[data-testid^="row-"]')
  let changed = false
  let sum = 0
  let count = 0
  const containerTop = el.getBoundingClientRect().top
  let bestAnchor: { id: number; gap: number } | null = null
  rowEls.forEach((rowEl) => {
    const testid = rowEl.getAttribute('data-testid') ?? ''
    const id = Number(testid.replace('row-', ''))
    const rect = rowEl.getBoundingClientRect()
    if (rect.height <= 0) return
    const prev = heightMap.get(id)
    if (prev === undefined || Math.abs(prev - rect.height) > 0.5) {
      heightMap.set(id, rect.height)
      changed = true
    }
    sum += rect.height
    count += 1
    // 稳定渲染（非宽度变化处理中）才更新连续锚点。
    if (!widthChanged) {
      const bottom = rect.bottom - containerTop
      if (bottom <= viewHeight.value + 1) {
        const gap = viewHeight.value - bottom
        if (!bestAnchor || gap < bestAnchor.gap) {
          bestAnchor = { id, gap }
        }
      }
    }
  })
  if (count > 0) {
    // 与历史平均做轻量融合，避免单次采样抖动。
    const sample = sum / count
    avgHeight.value = avgHeight.value === props.estimate ? sample : avgHeight.value * 0.6 + sample * 0.4
  }
  if (bestAnchor) lastAnchor = bestAnchor
  if (changed) heightVersion.value += 1
}

// 把目标行收敛到指定位置。未渲染时以视口内「真实测量过的相邻行」为基点，
// 用平均行高估计剩余距离，每轮窗口都向目标靠近，规避纯估算的累计误差与死循环。
async function convergeRow(id: number, mode: 'center' | 'bottom-gap' | 'top', gap = 0) {
  const el = containerRef.value
  if (!el) return
  const idx = props.rows.findIndex((row) => Number(row.id) === id)
  if (idx < 0) return
  const desiredPosition =
    mode === 'center' ? viewHeight.value / 2 : mode === 'bottom-gap' ? viewHeight.value - gap : 0
  let lastScrollTop = -1
  for (let i = 0; i < 24; i += 1) {
    await nextTick()
    await raf()
    measureRows()
    const rect = rowRectInContainer(id)
    if (rect) {
      // 目标已渲染：按真实位置精确校正。
      const current = mode === 'center' ? rect.top + rect.height / 2 : mode === 'bottom-gap' ? rect.bottom : rect.top
      const delta = current - desiredPosition
      if (Math.abs(delta) < 0.75) return
      el.scrollTop = Math.max(0, el.scrollTop + delta)
      scrollTop.value = el.scrollTop
      continue
    }
    // 目标未渲染：取离目标最近的已渲染行作为真实锚点。
    const start = range.value.start
    const end = range.value.end
    if (end <= start) return
    const anchorIdx = Math.min(Math.max(idx, start), end - 1)
    const anchorRect = rowRectInContainer(Number(props.rows[anchorIdx].id))
    if (!anchorRect) {
      el.scrollTop = el.scrollTop // 触发一次重绘后下一轮再试
      continue
    }
    const indexDistance = idx - anchorIdx
    const estimatedPosition =
      indexDistance >= 0
        ? anchorRect.top + indexDistance * avgHeight.value
        : anchorRect.top + indexDistance * avgHeight.value
    const next = el.scrollTop + (estimatedPosition - desiredPosition)
    el.scrollTop = Math.max(0, next)
    scrollTop.value = el.scrollTop
    // 到达滚动边界仍未渲染（目标在数据末端之外）时停止，避免空转。
    if (Math.abs(el.scrollTop - lastScrollTop) < 0.5 && i > 2) return
    lastScrollTop = el.scrollTop
  }
}

// 宽度变化后：按记录的末行锚点恢复其相对视口底边的位置。
let anchoring = false
async function applyAnchor() {
  if (!widthChanged || !pendingAnchor || !containerRef.value || anchoring) return
  anchoring = true
  const anchor = pendingAnchor
  try {
    await convergeRow(anchor.id, 'bottom-gap', anchor.gap)
  } finally {
    widthChanged = false
    pendingAnchor = null
    anchoring = false
  }
}

// 行数据或渲染窗口变化后测量真实行高，并在宽度重排后应用锚定。
watch([visibleRows, heightVersion, range], () => {
  measureRows()
  void applyAnchor()
}, { flush: 'post' })

// 视口尺寸变化：高度变化更新窗口；宽度变化时旧布局锚点已在持续测量中记录。
let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  const el = containerRef.value
  if (!el) return
  viewHeight.value = el.clientHeight || 600
  lastWidth = el.clientWidth
  resizeObserver = new ResizeObserver(() => {
    viewHeight.value = el.clientHeight || viewHeight.value
    if (el.clientWidth !== lastWidth) {
      lastWidth = el.clientWidth
      // 此刻 lastAnchor 仍是旧布局下的末行；清空行高缓存以新宽度重测。
      pendingAnchor = lastAnchor
      widthChanged = true
      heightMap.clear()
      widthVersion.value += 1
    }
  })
  resizeObserver.observe(el)
  el.addEventListener('virtual:scroll-to', onScrollToEvent)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  if (rafId) cancelAnimationFrame(rafId)
  containerRef.value?.removeEventListener('virtual:scroll-to', onScrollToEvent)
})

// 数据整体更换（筛选/重查）后重置焦点与锚点。
watch(
  () => props.rows,
  () => {
    focusedId.value = null
    lastAnchor = null
  },
)

/** 把指定行滚动到可视区（默认居中），通过真实位置迭代收敛。 */
async function scrollToId(id: number, block: 'start' | 'center' | 'end' = 'center') {
  if (block === 'start') {
    await convergeRow(id, 'top')
    return
  }
  if (block === 'end') {
    await convergeRow(id, 'bottom-gap', 0)
    return
  }
  await convergeRow(id, 'center')
}

defineExpose({ scrollToId })

// 允许外部（页面"定位条目"或自动化）通过自定义事件把指定行滚动进视口。
function onScrollToEvent(event: Event) {
  const detail = (event as CustomEvent<{ id?: number; block?: 'start' | 'center' | 'end' }>).detail
  if (detail && typeof detail.id === 'number') {
    void scrollToId(detail.id, detail.block ?? 'center')
  }
}
</script>

<style scoped>
.vt-scroll {
  /* 虚拟滚动由组件自身管理纵向滚动，限制高度避免整页渲染全部行。 */
  max-height: min(70vh, 620px);
  overflow: auto;
}

.vt-table {
  table-layout: fixed;
}

.vt-table thead th {
  position: sticky;
  top: 0;
  z-index: 2;
}

.vt-spacer td {
  padding: 0 !important;
  border: 0 !important;
  line-height: 0;
}
</style>
