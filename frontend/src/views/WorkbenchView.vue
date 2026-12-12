<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
        <button v-if="isIndex" class="btn" data-testid="stage-export" type="button" @click="stageRows">
          暂缓交付
        </button>
      </div>
    </header>

    <div v-if="isIndex" class="operator-bar">
      <label>
        <span>当前操作员（实际送审 / 交回署名）</span>
        <input
          v-model="operator"
          data-testid="operator"
          placeholder="填写编目员或复核员姓名"
          @change="persistOperator"
        />
      </label>
      <button class="btn ghost" type="button" data-testid="operator-apply" @click="persistOperator">应用署名</button>
    </div>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <!-- Cross-module interaction panel -->
    <details class="cross-module-panel" open>
      <summary class="cm-header">跨模块数据流 · 安全审计 {{ crossState.length > 0 ? `(${crossState.length}项)` : '' }}</summary>
      <div class="cm-body">
        <div v-for="item in crossState" :key="item.key" class="cm-item" :class="item.severity">
          <span class="cm-label">{{ item.label }}</span>
          <span class="cm-value">{{ item.value }}</span>
          <span v-if="item.action" class="cm-action">
            <button class="link" type="button" @click="runCrossAction(item)">{{ item.action }}</button>
          </span>
        </div>
        <div v-if="!crossState.length" class="cm-empty">当前模块暂无跨模块数据流提示</div>
      </div>
    </details>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="draftFilters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <VirtualTable
      :rows="rows"
      :columns="meta.fields"
      :actions="meta.actions"
      :action-provider="isIndex ? indexActionProvider : undefined"
      :empty-text="`暂无${meta.name}数据，可先登记${meta.entity}`"
      @action="handleAction"
    />

    <div v-if="isIndex && staged.length" class="staged-panel" data-testid="staged-panel">
      <h4>暂缓交付的清单（旧文件内容固定，交付时不混入之后的改动）</h4>
      <ul>
        <li v-for="snapshot in staged" :key="snapshot.id" :data-testid="`staged-${snapshot.id}`">
          <span>{{ snapshot.filename }} · {{ snapshot.rowCount }} 条 · 生成于 {{ formatTime(snapshot.createdAt) }}</span>
          <button class="btn" type="button" :data-testid="`deliver-${snapshot.id}`" @click="deliver(snapshot.id)">
            交付旧文件
          </button>
          <button class="btn ghost" type="button" :data-testid="`discard-${snapshot.id}`" @click="discard(snapshot.id)">
            作废
          </button>
        </li>
      </ul>
    </div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="requiredFields.includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="crossMessage" class="cross-info">{{ crossMessage }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import VirtualTable, { type RowAction } from '@/components/VirtualTable.vue'
import {
  createEntry,
  deliverSnapshot,
  discardSnapshot,
  downloadEntries,
  fillSupplement,
  listEntries,
  moduleMeta,
  returnForSupplement,
  reviewerSubmitSupplement,
  runAction as applyAction,
  stagedExports,
  stageExport,
  supplementFor,
} from '@/api/local-service'
import { getOperator, setOperator } from '@/data/supplement-store'
import type { EntryRow, ExportSnapshot } from '@/data/types'
import { rowAvailability, REQUIRED_FIELDS } from '@/domain/catalog-index'
import {
  canPublishAfterApproval,
  checkProofingBeforeApproval,
  updatePublishAfterRetract,
  checkReferencedRetractions,
  verifyApprovalChain,
  syncArchiveCopiesFromDistribution,
  monthlyStatistics,
} from '@/domain/cross-module'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const isIndex = props.moduleKey === 'index'
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const crossMessage = ref('')
// 输入框里的条件与「已查询」条件分离：未点查询的输入不会进入导出。
const draftFilters = ref<Record<string, string>>({})
const committedFilters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const requiredFields = isIndex ? REQUIRED_FIELDS : meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const operator = ref(getOperator())
const staged = ref<ExportSnapshot[]>([])

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])

interface CrossItem { key: string; label: string; value: string; severity: 'info' | 'warn' | 'error'; action?: string; actionArgs?: Record<string, unknown> }

const crossState = computed<CrossItem[]>(() => {
  const items: CrossItem[] = []
  const key = meta.key

  if (key === 'approval') {
    for (const row of rows.value) {
      const code = String(row['文稿编号'] ?? '')
      if (code) {
        const pf = checkProofingBeforeApproval(code)
        items.push({
          key: `proofing-${code}`,
          label: `校对→审签 (${code})`,
          value: pf.message,
          severity: pf.canApprove ? 'info' : 'warn',
          action: !pf.canApprove && pf.failed.length > 0 ? '查看校对失败详情' : undefined,
        })
      }
    }
  }

  if (key === 'publish') {
    for (const row of rows.value) {
      const code = String(row['公报编号'] ?? '')
      if (code) {
        const ap = canPublishAfterApproval(code)
        items.push({
          key: `approval-${code}`,
          label: `审签→发布 (${code})`,
          value: ap.reason,
          severity: ap.allowed ? 'info' : 'warn',
        })
      }
    }
  }

  if (key === 'retract') {
    for (const row of rows.value) {
      if (row.status === '已核准') {
        const pid = Number(row.id)
        items.push({
          key: `retract-publish-${pid}`,
          label: `撤回→发布 (ID:${pid})`,
          value: '撤回完成后将更新发布登记状态',
          severity: 'warn',
          action: '执行关联发布更新',
          actionArgs: { fn: 'updatePublishAfterRetract', id: pid },
        })
      }
    }
    if (rows.value.length === 0) {
      for (const row of rows.value) {
        items.push({
          key: `ref-check`,
          label: '引用撤回检查',
          value: '检查被引用公报是否已撤回',
          severity: 'info',
        })
        break
      }
    }
  }

  if (key === 'archive') {
    for (const row of rows.value) {
      const code = String(row['档案标识'] ?? '') || String(row['备注'] ?? '')
      items.push({
        key: `dist-archive-${row.id}`,
        label: `分发→归档`,
        value: '分发完成后关联归档保存份数',
        severity: 'info',
        action: '同步分发份数',
        actionArgs: { fn: 'syncArchiveCopiesFromDistribution' },
      })
      break
    }
  }

  if (key === 'format') {
    items.push({
      key: 'format-approval-link',
      label: '格式审查→审签',
      value: '格式审查不合格则禁止签发',
      severity: 'info',
    })
  }

  if (key === 'schedule') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      items.push({
        key: `deadline-${row.id}`,
        label: `截稿日期`,
        value: `截稿日：${String(row['截稿日期'] ?? '-')}，检查文稿提交时限`,
        severity: 'info',
      })
      break
    }
  }

  if (key === 'handover') {
    items.push({
      key: 'handover-summary',
      label: '待处理汇总',
      value: '汇总所有待处理文稿、审签、校对与发布登记',
      severity: 'info',
    })
  }

  if (key === 'monthly') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const month = String(row['统计月份'] ?? '')
      if (month) {
        const stats = monthlyStatistics(month)
        items.push({
          key: `stats-${month}`,
          label: `统计：${month}`,
          value: `刊发${stats.publishCount}篇，退稿率${stats.rejectRate}%`,
          severity: 'info',
        })
      }
      break
    }
  }

  if (key === 'audit') {
    items.push({
      key: 'audit-format-link',
      label: '质量检查→格式审查',
      value: '质量检查结论影响格式审查规则的严格程度',
      severity: 'info',
    })
  }

  // Security audit for article
  if (key === 'article') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const code = String(row['公报编号'] ?? row['文稿标识'] ?? '')
      if (code) {
        const chain = verifyApprovalChain(code)
        items.push({
          key: `security-${code}`,
          label: `安全审核 (${code})`,
          value: chain.verified ? '审核链完整' : chain.missing.join('；'),
          severity: chain.verified ? 'info' : 'error',
        })
      }
    }
  }

  if (key === 'column') {
    items.push({
      key: 'column-article-link',
      label: '栏目→文稿',
      value: '栏目刊登类别决定文稿归类',
      severity: 'info',
    })
  }

  if (key === 'annex') {
    items.push({
      key: 'annex-format-link',
      label: '附件→格式审查',
      value: '附件形式决定格式审查的审查项目',
      severity: 'info',
    })
  }

  if (key === 'reference') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const code = String(row['引用文号'] ?? '')
      if (code) {
        const rr = checkReferencedRetractions(code)
        items.push({
          key: `ref-retract-${code}`,
          label: `引用→撤回 (${code})`,
          value: rr.message,
          severity: rr.needsCorrection ? 'error' : 'info',
        })
      }
    }
  }

  if (key === 'notice') {
    items.push({
      key: 'notice-flow-link',
      label: '通知→审签/校对',
      value: '编务通知下达后影响审签和校对流程',
      severity: 'info',
    })
  }

  return items
})

function runCrossAction(item: CrossItem) {
  crossMessage.value = ''
  try {
    const fn = String(item.actionArgs?.fn ?? '')
    if (fn === 'updatePublishAfterRetract') {
      const result = updatePublishAfterRetract(Number(item.actionArgs?.id))
      crossMessage.value = result.message
    } else if (fn === 'syncArchiveCopiesFromDistribution') {
      const result = syncArchiveCopiesFromDistribution()
      crossMessage.value = `同步了${result.updated}条分发份数`
    }
    void reload()
  } catch (error) {
    crossMessage.value = error instanceof Error ? error.message : '跨模块操作失败'
  }
}
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function persistOperator() {
  setOperator(operator.value)
  crossMessage.value = `署名已应用：${operator.value || '（未署名）'}`
}

// ---- 索引目录行内工作流动作的可用性 ----
function indexActionProvider(row: EntryRow): RowAction[] {
  const draft = supplementFor(Number(row.id))
  const availability = rowAvailability(row, draft)
  const isDraft = row.status === '拟稿'
  const isWithdrawn = row.status === '已撤回'
  const reviewDraft = supplementFor(Number(row.id))
  // 待复核送审只能由交回该事项的原复核员办理；署名不符时禁用。
  const wrongReviewer =
    availability.canReviewSubmit &&
    Boolean(operator.value) &&
    Boolean(reviewDraft?.returnedBy) &&
    operator.value !== reviewDraft?.returnedBy
  return [
    { name: '编目', disabled: !isDraft, title: isDraft ? '' : '仅拟稿记录可以编目' },
    {
      name: '送交审读',
      disabled: !availability.canSubmitReview,
      title: availability.canSubmitReview ? '' : availability.reason,
    },
    {
      name: '交回补录',
      disabled: !availability.canReturn,
      title: availability.canReturn ? '' : '仅待审读且收录内容为空的记录可以交回',
    },
    {
      name: '补录并送审',
      disabled: !availability.canSupplement,
      title: availability.canSupplement ? '' : '只有待补录事项可以补录',
    },
    {
      name: '确认补录',
      disabled: !availability.canSupplement,
      title: availability.canSupplement ? '' : '只有待补录事项可以确认补录',
    },
    {
      name: '复核送审',
      disabled: !availability.canReviewSubmit || wrongReviewer,
      title: wrongReviewer
        ? `该事项需由原复核员「${reviewDraft?.returnedBy}」送审`
        : availability.canReviewSubmit
          ? ''
          : availability.reason || '只有待复核送审事项可以送审',
    },
    { name: '申请撤回', disabled: isWithdrawn, title: isWithdrawn ? '已撤回' : '' },
  ]
}

async function handleAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const id = Number(row.id)
    if (action === '交回补录') {
      const cataloguer = window.prompt('请输入负责接办的编目员', String(row['经手编辑'] ?? '编目员'))
      if (cataloguer === null) return
      const result = returnForSupplement(id, cataloguer, operator.value)
      if (!result.ok) throw new Error(result.message)
      crossMessage.value = result.message
      await reload()
      return
    }
    if (action === '补录并送审' || action === '确认补录') {
      const content = window.prompt('请补录收录内容')
      if (content === null) return
      const result = fillSupplement(id, content, action === '补录并送审' ? 'submit' : 'confirm', operator.value)
      if (!result.ok) throw new Error(result.message)
      crossMessage.value = result.message
      await reload()
      return
    }
    if (action === '复核送审') {
      const result = reviewerSubmitSupplement(id, operator.value)
      if (!result.ok) throw new Error(result.message)
      crossMessage.value = result.message
      await reload()
      return
    }
    const result = await applyAction(meta.key, id, action, operator.value)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

function resetFilters() {
  draftFilters.value = {}
  committedFilters.value = {}
  void reload()
}

// 导出始终按「已查询」的条件；输入框里尚未查询的内容不会进入清单。
async function exportRows() {
  errorMessage.value = ''
  try {
    downloadEntries(meta.key, committedFilters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function stageRows() {
  errorMessage.value = ''
  try {
    const { snapshot, rowCount } = stageExport(meta.key, committedFilters.value)
    staged.value = stagedExports(meta.key)
    crossMessage.value = `清单已暂缓交付：${snapshot.filename}（${rowCount} 条），交付前保留生成时内容`
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '暂缓交付失败'
  }
}

function deliver(id: number) {
  const result = deliverSnapshot(id)
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  crossMessage.value = result.message
  staged.value = stagedExports(meta.key)
}

function discard(id: number) {
  discardSnapshot(id)
  staged.value = stagedExports(meta.key)
}

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  // 点「查询」后条件才生效；未查询的输入只留在输入框里。
  committedFilters.value = { ...draftFilters.value }
  try {
    const payload = await listEntries(meta.key, committedFilters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    if (isIndex) staged.value = stagedExports(meta.key)
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

// 仅按「已查询条件」重读数据，不触碰输入框里尚未提交的内容（用于跨窗口同步）。
async function reloadSilently() {
  const current = ++requestNumber
  try {
    const payload = await listEntries(meta.key, committedFilters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    if (isIndex) staged.value = stagedExports(meta.key)
  } catch {
    // 跨窗口同步失败时保留当前视图，下次查询自然纠正。
  }
}

const STORAGE_KEYS = [
  'gazette-edit-desk:entries',
  'gazette-edit-desk:index-supplements',
  'gazette-edit-desk:export-snapshots',
]
function onStorage(event: StorageEvent) {
  if (event.key && STORAGE_KEYS.includes(event.key)) {
    void reloadSilently()
  }
}

onMounted(() => {
  void reload()
  window.addEventListener('storage', onStorage)
})

onBeforeUnmount(() => {
  window.removeEventListener('storage', onStorage)
})
</script>

<style scoped>
.operator-bar {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 12px;
}
.operator-bar span {
  display: block;
  font-size: 12px;
  color: var(--muted);
  margin-bottom: 4px;
}
.operator-bar input {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
  min-width: 220px;
}
.staged-panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 16px;
  margin-top: 10px;
}
.staged-panel h4 {
  margin: 0 0 8px;
  font-size: 14px;
}
.staged-panel ul {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.staged-panel li {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 13px;
}
</style>
