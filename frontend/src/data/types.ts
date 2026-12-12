/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}

/** 索引目录「交回补录」台账：一条空项对应一笔补录事项。 */
export type SupplementDraft = {
  id: number
  indexId: number
  year: string
  issue: string
  content: string
  cataloguer: string
  returnedBy: string
  submittedBy: string
  approved: boolean
  status: '待补录' | '待复核送审' | '已送审'
  createdAt: string
  updatedAt: string
}

/** 暂缓交付的导出清单快照：内容在生成时固定，后续数据变化不影响旧文件。 */
export type ExportSnapshot = {
  id: number
  module: string
  filename: string
  content: string
  rowCount: number
  filters: Record<string, string>
  createdAt: string
}
