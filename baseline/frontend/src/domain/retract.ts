import type { EntryRow } from '@/data/types'

export const MODULE = 'retract'
export const ENTITY = '撤回更正'
export const NAME = '撤回更正'
export const OPERATION_TERM = "提交更正"
export const FIELDS = ["撤回理由", "更正事项", "更正日期", "更正标识", "经手编辑", "登记日期", "备注"]
export const REQUIRED_FIELDS = ["撤回理由", "更正事项", "更正日期"]
export const STATUS_ORDER = ["拟稿", "待审读", "已核准", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"提交更正": "已核准", "送交审读": "待审读", "申请撤回": "已撤回"}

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
