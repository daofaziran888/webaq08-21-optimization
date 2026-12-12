import type { EntryRow } from '@/data/types'

export const MODULE = 'index'
export const ENTITY = '索引目录'
export const NAME = '索引目录'
export const OPERATION_TERM = '编目'
export const FIELDS = ['公报年度', '期号', '收录条目', '索引标识', '经手编辑', '登记日期', '备注']
export const REQUIRED_FIELDS = ['公报年度', '期号', '收录条目']
export const STATUS_ORDER = ['拟稿', '待审读', '已核准', '已撤回']
export const ACTION_RULES: Record<string, string> = { 编目: '已核准', 送交审读: '待审读', 申请撤回: '已撤回' }

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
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
