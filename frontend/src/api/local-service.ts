import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import {
  findOpenSupplement,
  findSnapshot,
  findSupplement,
  getOperator,
  latestSnapshot,
  listSupplements,
  listSnapshots,
  nextSnapshotId,
  removeSnapshot,
  saveSnapshot,
  saveSupplement,
} from '@/data/supplement-store'
import type {
  ActionResult,
  EntryRow,
  ExportSnapshot,
  ModuleMeta,
  OverviewResult,
  PageResult,
  SupplementDraft,
} from '@/data/types'
import { contentStatus, isEmptyContent, rowAvailability, sortByIssue, todoNote } from '@/domain/catalog-index'
import { domainFor } from '@/domain'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']
const INDEX_KEY = 'index'

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  // 索引目录在同一年度筛选下按期号排序，正反浏览顺序一致。
  const ordered = key === INDEX_KEY ? sortByIssue(matched) : matched
  return { items: ordered, total: ordered.length, page: 1, size: ordered.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

function updateRow(key: string, id: number, patch: Partial<EntryRow>): EntryRow[] {
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    throw new Error(`没有找到编号为 ${id} 的${moduleMeta(key).entity}`)
  }
  const next = [...rows]
  next[index] = { ...rows[index], ...patch } as EntryRow
  saveRows(key, next)
  return next
}

export function runAction(
  key: string,
  id: number,
  action: string,
  operator: string = getOperator(),
): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  // 索引目录：已有进行中的补录事项时，通用送审入口必须让位于工作流，
  // 避免编目员在「待补录/待复核送审」阶段绕过复核流程。
  if (key === INDEX_KEY && action === '送交审读') {
    const draft = findOpenSupplement(id)
    if (draft) {
      return { ok: false, message: rowAvailability(rows[index], draft).reason }
    }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  // 记录实际送审人：导出清单与重开的台账都要能查到。
  if (key === INDEX_KEY && action === '送交审读') {
    updated['实际送审人'] = operator || '未署名'
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

// ================= 索引目录：交回补录工作流 =================

function nowText(): string {
  return new Date().toISOString()
}

function nextSupplementId(): number {
  return listSupplements().reduce((max, item) => Math.max(max, item.id), 0) + 1
}

/** 复核员把缺收录内容的待审读空项交回编目员补录。 */
export function returnForSupplement(
  id: number,
  cataloguer: string,
  operator: string = getOperator(),
): ActionResult {
  const rows = listRows(INDEX_KEY)
  const row = rows.find((item) => Number(item.id) === id)
  if (!row) return { ok: false, message: `没有找到编号为 ${id} 的索引目录记录` }
  if (row.status !== '待审读') {
    return { ok: false, message: '只有「待审读」的记录才能交回补录' }
  }
  if (!isEmptyContent(row)) {
    return { ok: false, message: '该记录收录内容完整，不需要补录' }
  }
  const existing = findOpenSupplement(id)
  if (existing) {
    if (existing.status === '待补录') {
      return { ok: false, message: `该事项已写明待补录，由编目员「${existing.cataloguer}」接办，不能重复交回` }
    }
    return { ok: false, message: '该补录事项已在处理中，不能再次交回' }
  }
  const draft: SupplementDraft = {
    id: nextSupplementId(),
    indexId: id,
    year: String(row['公报年度'] ?? ''),
    issue: String(row['期号'] ?? ''),
    content: '',
    cataloguer: cataloguer.trim() || String(row['经手编辑'] ?? '编目员'),
    returnedBy: operator || '复核员',
    submittedBy: '',
    approved: false,
    status: '待补录',
    createdAt: nowText(),
    updatedAt: nowText(),
  }
  saveSupplement(draft)
  return { ok: true, message: `已交回编目员「${draft.cataloguer}」补录，状态：待补录` }
}

/** 编目员补齐内容：mode=submit 一并送审；mode=confirm 先确认补录，交原复核员送审。 */
export function fillSupplement(
  id: number,
  content: string,
  mode: 'submit' | 'confirm',
  operator: string = getOperator(),
): ActionResult {
  const text = content.trim()
  if (!text) return { ok: false, message: '补录的收录内容不能为空' }
  const draft = findOpenSupplement(id)
  if (!draft) return { ok: false, message: '该记录没有待处理的补录事项' }
  if (draft.status !== '待补录') {
    return { ok: false, message: `补录事项当前为「${draft.status}」，不能再补录` }
  }
  // 同号冲突防护：补录稿件只能提交到交回时绑定的原事项（原行仍在、年度期号未变）。
  const row = listRows(INDEX_KEY).find((item) => Number(item.id) === id)
  if (!row) {
    return { ok: false, message: '原事项已不存在，无法提交补录，请在原记录上重新办理' }
  }
  if (String(row['公报年度'] ?? '') !== draft.year || String(row['期号'] ?? '') !== draft.issue) {
    return { ok: false, message: '原页冲突：年度或期号已变化，请在原事项上确认后再送审' }
  }
  draft.content = text
  draft.updatedAt = nowText()
  if (mode === 'submit') {
    draft.status = '已送审'
    draft.approved = true
    // 一并送审的实际送审人是接办补录的编目员；署名缺失时回退到台账接办人。
    draft.submittedBy = draft.cataloguer
    saveSupplement(draft)
    updateRow(INDEX_KEY, id, {
      '收录条目': text,
      '实际送审人': draft.submittedBy,
      status: '待审读',
      pending: true,
    })
    return { ok: true, message: `补录内容已随原事项送审，实际送审人：${draft.submittedBy}` }
  }
  draft.status = '待复核送审'
  saveSupplement(draft)
  return { ok: true, message: '补录内容已确认，等待原复核员送审' }
}

/** 原复核员对「待复核送审」事项执行最后的送审。 */
export function reviewerSubmitSupplement(
  id: number,
  operator: string = getOperator(),
): ActionResult {
  const draft = findOpenSupplement(id)
  if (!draft) return { ok: false, message: '该记录没有待复核送审的补录事项' }
  if (draft.status !== '待复核送审') {
    return { ok: false, message: `补录事项当前为「${draft.status}」，不能复核送审` }
  }
  // 待复核送审只能由交回该事项的原复核员接手，编目员不能自己送审。
  if (operator && draft.returnedBy && operator !== draft.returnedBy) {
    return { ok: false, message: `该事项由复核员「${draft.returnedBy}」交回，需由原复核员送审` }
  }
  const row = listRows(INDEX_KEY).find((item) => Number(item.id) === id)
  if (!row) return { ok: false, message: '原事项已不存在，无法送审' }
  if (String(row['公报年度'] ?? '') !== draft.year || String(row['期号'] ?? '') !== draft.issue) {
    return { ok: false, message: '原页冲突：请在原事项上核准补录正文后再送审' }
  }
  draft.status = '已送审'
  draft.approved = true
  draft.submittedBy = operator || draft.returnedBy
  draft.updatedAt = nowText()
  saveSupplement(draft)
  updateRow(INDEX_KEY, id, {
    '收录条目': draft.content,
    '实际送审人': draft.submittedBy,
    status: '待审读',
    pending: true,
  })
  return { ok: true, message: `补录正文已送审，实际送审人：${draft.submittedBy}` }
}

/** 给页面用：查某条索引记录的补录事项（含已送审）。 */
export function supplementFor(id: number): SupplementDraft | undefined {
  return findSupplement(id)
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

// 索引目录导出时追加的工作流列。
const INDEX_EXTRA_COLUMNS = ['收录情况', '待办说明', '补录正文', '实际送审人']

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const baseHeader = ['id', ...meta.fields, 'status']
  const header = key === INDEX_KEY ? [...baseHeader, ...INDEX_EXTRA_COLUMNS] : baseHeader
  const lines = [header.map(csvCell).join(',')]
  const rows = key === INDEX_KEY
    ? sortByIssue(filterRows(listRows(key), filters))
    : filterRows(listRows(key), filters)
  for (const row of rows) {
    const base = [row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status]
    if (key === INDEX_KEY) {
      const draft = findSupplement(Number(row.id))
      base.push(
        contentStatus(row, draft),
        todoNote(row, draft),
        draft?.content ?? '',
        String(row['实际送审人'] ?? draft?.submittedBy ?? ''),
      )
    }
    lines.push(base.map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: '\uFEFF' + lines.join('\n') }
}

function triggerDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

/** 立即下载：按页面「已查询」的条件生成最新清单。 */
export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  triggerDownload(filename, content)
}

// ================= 暂缓交付的导出快照 =================

/** 试办：生成清单但先不交付，内容在这一刻固定。 */
export function stageExport(
  key: string,
  filters: Record<string, string> = {},
): { snapshot: ExportSnapshot; rowCount: number } {
  const { filename, content } = exportEntries(key, filters)
  const rowCount = filterRows(listRows(key), filters).length
  const snapshot: ExportSnapshot = {
    id: nextSnapshotId(),
    module: key,
    filename,
    content,
    rowCount,
    filters: { ...filters },
    createdAt: nowText(),
  }
  saveSnapshot(snapshot)
  return { snapshot, rowCount }
}

export function stagedExports(module?: string): ExportSnapshot[] {
  return listSnapshots()
    .filter((item) => !module || item.module === module)
    .sort((a, b) => b.id - a.id)
}

export function latestStagedExport(module?: string): ExportSnapshot | undefined {
  return latestSnapshot(module)
}

/** 交付此前暂缓的旧文件：下载的是生成时固定的内容，不含之后的数据变化。 */
export function deliverSnapshot(id: number): ActionResult {
  const snapshot = findSnapshot(id)
  if (!snapshot) return { ok: false, message: '没有找到这份暂缓交付的清单' }
  triggerDownload(snapshot.filename, snapshot.content)
  return { ok: true, message: `已交付 ${snapshot.filename}（${snapshot.rowCount} 条，生成于 ${snapshot.createdAt}）` }
}

export function discardSnapshot(id: number): void {
  removeSnapshot(id)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
