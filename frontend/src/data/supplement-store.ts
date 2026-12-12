import type { ExportSnapshot, SupplementDraft } from './types'

// 索引目录补录台账与导出快照，各自独立存放在 localStorage 中，
// 与业务条目数据 (gazette-edit-desk:entries) 分开，避免污染既有模块。
const SUPPLEMENT_KEY = 'gazette-edit-desk:index-supplements'
const SNAPSHOT_KEY = 'gazette-edit-desk:export-snapshots'
const OPERATOR_KEY = '__operator__'

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) {
    // Node 单测环境没有 localStorage，使用进程内兜底，保证纯逻辑可测。
    return (memory.get(key) as T) ?? fallback
  }
  const raw = window.localStorage.getItem(key)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    memory.set(key, value)
    return
  }
  window.localStorage.setItem(key, JSON.stringify(value))
}

const memory = new Map<string, unknown>()

// ---------- 补录台账 ----------

export function listSupplements(): SupplementDraft[] {
  const drafts = readJson<SupplementDraft[]>(SUPPLEMENT_KEY, [])
  return Array.isArray(drafts) ? drafts : []
}

export function findSupplement(indexId: number): SupplementDraft | undefined {
  return listSupplements().find((draft) => draft.indexId === indexId)
}

export function findOpenSupplement(indexId: number): SupplementDraft | undefined {
  return listSupplements().find(
    (draft) => draft.indexId === indexId && draft.status !== '已送审',
  )
}

export function saveSupplement(draft: SupplementDraft): void {
  const drafts = listSupplements().filter((item) => item.id !== draft.id)
  drafts.push(draft)
  writeJson(SUPPLEMENT_KEY, drafts)
}

// ---------- 导出快照（暂缓交付） ----------

export function listSnapshots(): ExportSnapshot[] {
  const items = readJson<ExportSnapshot[]>(SNAPSHOT_KEY, [])
  return Array.isArray(items) ? items : []
}

export function findSnapshot(id: number): ExportSnapshot | undefined {
  return listSnapshots().find((item) => item.id === id)
}

export function latestSnapshot(module?: string): ExportSnapshot | undefined {
  const items = listSnapshots()
    .filter((item) => !module || item.module === module)
    .sort((a, b) => b.id - a.id)
  return items[0]
}

export function saveSnapshot(snapshot: ExportSnapshot): void {
  const items = listSnapshots().filter((item) => item.id !== snapshot.id)
  items.push(snapshot)
  writeJson(SNAPSHOT_KEY, items)
}

export function removeSnapshot(id: number): void {
  writeJson(SNAPSHOT_KEY, listSnapshots().filter((item) => item.id !== id))
}

export function nextSnapshotId(): number {
  return listSnapshots().reduce((max, item) => Math.max(max, item.id), 0) + 1
}

// ---------- 当前操作员（编目员 / 复核员切换） ----------

// 当前操作员是「每个标签页/窗口」独立的内存态：不落 localStorage/sessionStorage，
// 因此两个窗口各自署名，互不覆盖；刷新后回到未署名，需重新选择身份。
export function getOperator(): string {
  return String(memory.get(OPERATOR_KEY) ?? '')
}

export function setOperator(name: string): void {
  memory.set(OPERATOR_KEY, name.trim())
}

/** 仅供测试：清空进程内的补录台账、快照与署名。 */
export function __resetSupplementState(): void {
  memory.clear()
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(SUPPLEMENT_KEY)
    window.localStorage.removeItem(SNAPSHOT_KEY)
  }
}
