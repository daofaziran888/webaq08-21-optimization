// 生成 7500 条索引目录记录：年度混合、长短条目混排、末尾保留一个空项。
const LONG_POOL = [
  '收录国务院各部委本年度公开发布的行政法规与规范性文件全文，包括修订条文、附件目录及施行日期说明',
  '汇总省级人民政府公报目录条目，按发文字号排列，长条目用于模拟编目时折成两到三行的真实排版',
  '编录人事任免、机构调整、行政区划变更等政务信息，附原文标题与发文单位全称，供后续审读核对',
]

export function buildIndexRows(total = 7500, yearMain = 2026) {
  const rows = []
  const emptyId = 7000 // 2026 年末段的空项（旧记录，缺收录内容）
  for (let i = 1; i <= total; i += 1) {
    const isMainYear = i <= 7000
    const year = isMainYear ? String(yearMain) : String(yearMain - 1)
    const issue = String(((i - 1) % 24) + 1)
    const long = i % 3 === 0 // 三分之一为长条目，制造混合行高
    const content = i === emptyId
      ? ''
      : long
        ? `${LONG_POOL[i % LONG_POOL.length]}（编号 ${String(i).padStart(5, '0')}）`.repeat(1 + (i % 3))
        : `收录条目${String(i).padStart(5, '0')}`
    rows.push({
      id: i,
      status: '拟稿',
      pending: true,
      abnormal: false,
      公报年度: year,
      期号: issue,
      收录条目: content,
      索引标识: `IDX-${String(i).padStart(5, '0')}`,
      经手编辑: i % 2 === 0 ? '编目员甲' : '编目员乙',
      登记日期: '2026-11-01',
      备注: long ? '长条目' : '',
    })
  }
  return rows
}

export const STORAGE_KEY = 'gazette-edit-desk:entries'
export const SUPPLEMENT_KEY = 'gazette-edit-desk:index-supplements'
export const SNAPSHOT_KEY = 'gazette-edit-desk:export-snapshots'

export function parseCsv(buffer) {
  const text = buffer.toString('utf-8').replace(/^﻿/, '')
  const lines = text.split('\n')
  return lines.filter(Boolean).map((line) => {
    const cells = []
    let cur = ''
    let quoted = false
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') {
            cur += '"'
            i += 1
          } else quoted = false
        } else cur += ch
      } else if (ch === '"') quoted = true
      else if (ch === ',') {
        cells.push(cur)
        cur = ''
      } else cur += ch
    }
    cells.push(cur)
    return cells
  })
}

export function percentile(sorted, p) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[idx]
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return percentile(sorted, 50)
}
