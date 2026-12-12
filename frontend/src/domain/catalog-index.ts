import type { EntryRow, SupplementDraft } from '@/data/types'

export const MODULE = 'index'
export const ENTITY = '索引目录'
export const NAME = '索引目录'
export const OPERATION_TERM = '编目'
export const FIELDS = ['公报年度', '期号', '收录条目', '索引标识', '经手编辑', '登记日期', '备注']
// 收录条目允许为空：空项正是「交回补录 / 待审读」业务流的起点。
export const REQUIRED_FIELDS = ['公报年度', '期号']
export const STATUS_ORDER = ['拟稿', '待审读', '已核准', '已撤回']
export const ACTION_RULES: Record<string, string> = { 编目: '已核准', 送交审读: '待审读', 申请撤回: '已撤回' }

// 索引目录在通用动作之外的补充工作流动作。
export const INDEX_ACTIONS = ['送交审读', '交回补录', '补录并送审', '确认补录', '复核送审'] as const

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function isEmptyContent(row: EntryRow): boolean {
  return String(row['收录条目'] ?? '').trim() === ''
}

/** 期号按数值排序，非纯数字时回退到字符串比较。正反浏览都使用同一顺序。 */
function issueRank(value: unknown): number | string {
  const text = String(value ?? '').trim()
  const numeric = Number.parseInt(text, 10)
  return Number.isFinite(numeric) && String(numeric) === text ? numeric : text
}

export function sortByIssue(rows: EntryRow[]): EntryRow[] {
  return [...rows].sort((a, b) => {
    const ia = issueRank(a['期号'])
    const ib = issueRank(b['期号'])
    if (typeof ia === 'number' && typeof ib === 'number') return ia - ib
    return String(ia).localeCompare(String(ib), 'zh-Hans-CN')
  })
}

export type RowAvailability = {
  canSubmitReview: boolean
  canReturn: boolean
  canSupplement: boolean
  canReviewSubmit: boolean
  reason: string
}

/** 某一行在当前补录台账下能执行哪些工作流动作（纯函数，便于单测）。 */
export function rowAvailability(row: EntryRow, draft: SupplementDraft | undefined): RowAvailability {
  const pendingReview = row.status === '待审读'
  const approved = row.status === '已核准'
  const empty = isEmptyContent(row)
  if (draft?.status === '待补录') {
    return {
      canSubmitReview: false,
      canReturn: false,
      canSupplement: true,
      canReviewSubmit: false,
      reason: '该事项已写明待补录，编目员补齐前不能送审。',
    }
  }
  if (draft?.status === '待复核送审') {
    return {
      canSubmitReview: false,
      canReturn: false,
      canSupplement: false,
      canReviewSubmit: true,
      reason: '编目员已补录，等待原复核员送审。',
    }
  }
  if (draft?.status === '已送审') {
    return {
      canSubmitReview: false,
      canReturn: false,
      canSupplement: false,
      canReviewSubmit: false,
      reason: '该事项的补录稿件已实际送审。',
    }
  }
  return {
    // 没有进行中的补录事项时，空项也允许直接送审（送审后再下载即显示待审读与缺录说明）。
    canSubmitReview: !pendingReview && !approved,
    canReturn: pendingReview && empty,
    canSupplement: false,
    canReviewSubmit: false,
    reason: '',
  }
}

/** 导出清单中对空收录条目的状态说明。 */
export function contentStatus(row: EntryRow, draft: SupplementDraft | undefined): string {
  if (draft?.status === '已送审') return `已补录送审（${draft.submittedBy || draft.cataloguer}）`
  if (draft?.status === '待复核送审') return `待复核送审（补录：${draft.cataloguer}）`
  if (draft?.status === '待补录') return `待补录（接办：${draft.cataloguer}）`
  if (!isEmptyContent(row)) return '完整'
  if (row.status === '待审读') return `缺收录条目（待审读）`
  return '缺收录条目'
}

/** 导出清单中的待办说明列。 */
export function todoNote(row: EntryRow, draft: SupplementDraft | undefined): string {
  if (!isEmptyContent(row)) return ''
  if (draft?.status === '已送审') {
    return `补录正文已送审，实际送审人：${draft.submittedBy || '—'}`
  }
  if (draft?.status === '待复核送审') {
    return `待原复核员 ${draft.returnedBy} 送审，接办编目员：${draft.cataloguer}`
  }
  if (draft?.status === '待补录') {
    return `待补录，负责接办的编目员：${draft.cataloguer}`
  }
  if (row.status === '待审读') return '待审读，缺少收录内容'
  return '缺少收录内容'
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
