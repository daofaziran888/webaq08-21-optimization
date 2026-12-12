import { beforeEach, describe, expect, it } from 'vitest'

import {
  createEntry,
  deliverSnapshot,
  exportEntries,
  fillSupplement,
  listEntries,
  returnForSupplement,
  reviewerSubmitSupplement,
  runAction,
  stageExport,
  stagedExports,
  supplementFor,
} from '@/api/local-service'
import { saveRows, __resetStoreCache } from '@/data/local-store'
import { listSnapshots, listSupplements, setOperator, __resetSupplementState } from '@/data/supplement-store'
import type { EntryRow } from '@/data/types'

function indexRow(id: number, patch: Partial<EntryRow> = {}): EntryRow {
  return {
    id,
    status: '拟稿',
    pending: true,
    abnormal: false,
    公报年度: '2026',
    期号: String(id),
    收录条目: id === 7 ? '' : `条目正文${id}`,
    索引标识: `IDX-${String(id).padStart(4, '0')}`,
    经手编辑: '编目员甲',
    登记日期: '2026-11-01',
    备注: '',
    ...patch,
  }
}

function seedIndex(rows: EntryRow[]): void {
  saveRows('index', rows)
}

function parseCsv(content: string): string[][] {
  const text = content.replace(/^﻿/, '')
  return text.split('\n').map((line) => {
    const cells: string[] = []
    let current = ''
    let quoted = false
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') {
            current += '"'
            i += 1
          } else {
            quoted = false
          }
        } else {
          current += ch
        }
      } else if (ch === '"') {
        quoted = true
      } else if (ch === ',') {
        cells.push(current)
        current = ''
      } else {
        current += ch
      }
    }
    cells.push(current)
    return cells
  })
}

beforeEach(() => {
  __resetSupplementState()
  __resetStoreCache()
  seedIndex([
    indexRow(1, { 期号: '1' }),
    indexRow(2, { 公报年度: '2025', 期号: '1' }),
    indexRow(3, { 期号: '10' }),
    indexRow(4, { 期号: '2' }),
    indexRow(5, { 期号: '3' }),
    indexRow(6, { 期号: '4', status: '待审读', pending: true }),
    indexRow(7, { 期号: '5', status: '待审读', pending: true }),
    indexRow(8, { 公报年度: '2025', 期号: '2', status: '待审读', pending: true, 收录条目: '' }),
  ])
  setOperator('复核员A')
})

describe('索引目录列表排序', () => {
  it('同年度筛选下按期号数值升序，正反浏览顺序一致', () => {
    const payload = listEntries('index', { 公报年度: '2026' })
    const issues = payload.items.map((row) => String(row['期号']))
    expect(issues).toEqual(['1', '2', '3', '4', '5', '10'])
    expect([...issues].reverse()).toEqual(['10', '5', '4', '3', '2', '1'])
    expect(payload.total).toBe(6)
  })

  it('未查询的筛选条件不会影响导出：导出使用已查询条件', () => {
    const payload = listEntries('index', { 公报年度: '2026' })
    expect(payload.items).toHaveLength(6)
    const exported = exportEntries('index', { 公报年度: '2026' })
    const table = parseCsv(exported.content)
    // 表头 + 6 条 2026 年记录，不含 2025 年数据
    expect(table).toHaveLength(7)
    expect(table.slice(1).every((row) => row.includes('2026'))).toBe(true)
  })
})

describe('空项直接送审', () => {
  it('空项可直接送交审读，导出文件写明待审读及所缺内容', () => {
    const result = runAction('index', 7, '送交审读', '复核员A')
    expect(result.ok).toBe(true)
    const row = listEntries('index', { 公报年度: '2026' }).items.find((item) => Number(item.id) === 7)
    expect(row?.status).toBe('待审读')
    expect(String(row?.['实际送审人'])).toBe('复核员A')

    const table = parseCsv(exportEntries('index', { 公报年度: '2026' }).content)
    const header = table[0]
    const emptyRow = table.find((cells) => cells[0] === '7')!
    const statusIdx = header.indexOf('收录情况')
    const noteIdx = header.indexOf('待办说明')
    expect(emptyRow[header.indexOf('收录条目')]).toBe('')
    expect(emptyRow[statusIdx]).toContain('待审读')
    expect(emptyRow[noteIdx]).toContain('缺少收录内容')
    expect(emptyRow[header.indexOf('实际送审人')]).toBe('复核员A')
  })

  it('待审读且非空的记录不能交回补录', () => {
    const result = returnForSupplement(6, '编目员甲')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('收录内容完整')
  })
})

describe('交回补录工作流', () => {
  it('交回后清单保留空项并写明待补录与接办编目员；待补录阶段不能送审', () => {
    const result = returnForSupplement(7, '编目员乙', '复核员A')
    expect(result.ok).toBe(true)
    const draft = supplementFor(7)
    expect(draft?.status).toBe('待补录')
    expect(draft?.cataloguer).toBe('编目员乙')
    expect(draft?.returnedBy).toBe('复核员A')

    const table = parseCsv(exportEntries('index', { 公报年度: '2026' }).content)
    const header = table[0]
    const emptyRow = table.find((cells) => cells[0] === '7')!
    expect(emptyRow[header.indexOf('收录情况')]).toContain('待补录')
    expect(emptyRow[header.indexOf('待办说明')]).toContain('编目员乙')

    // 通用送审入口在待补录阶段必须被拦截
    const blocked = runAction('index', 7, '送交审读', '编目员乙')
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain('待补录')
    // 重复交回也被拦截
    expect(returnForSupplement(7, '编目员丙').ok).toBe(false)
  })

  it('路径一：编目员补录并送审，重下清单显示补录正文与实际送审人', () => {
    returnForSupplement(7, '编目员乙', '复核员A')
    const result = fillSupplement(7, '补录的完整收录正文', 'submit', '编目员乙')
    expect(result.ok).toBe(true)
    const draft = supplementFor(7)!
    expect(draft.status).toBe('已送审')
    expect(draft.submittedBy).toBe('编目员乙')

    const rows = listEntries('index', { 公报年度: '2026' }).items
    const row = rows.find((item) => Number(item.id) === 7)!
    expect(String(row['收录条目'])).toBe('补录的完整收录正文')
    expect(String(row['实际送审人'])).toBe('编目员乙')

    const table = parseCsv(exportEntries('index', { 公报年度: '2026' }).content)
    const header = table[0]
    const updated = table.find((cells) => cells[0] === '7')!
    expect(updated[header.indexOf('补录正文')]).toBe('补录的完整收录正文')
    expect(updated[header.indexOf('收录情况')]).toContain('已补录送审')
  })

  it('路径二：先确认补录待复核送审，再由原复核员送审；补录阶段复核员抢先送审无效', () => {
    returnForSupplement(7, '编目员乙', '复核员A')
    const confirm = fillSupplement(7, '确认补录的正文', 'confirm', '编目员乙')
    expect(confirm.ok).toBe(true)
    expect(supplementFor(7)?.status).toBe('待复核送审')

    // 复核员在编目员确认前若点通用送审，仍然没有入口；此时只有复核送审可用
    const blocked = runAction('index', 7, '送交审读', '复核员A')
    expect(blocked.ok).toBe(false)

    // 编目员不能自己复核送审，必须交还原复核员
    setOperator('编目员乙')
    const wrongActor = reviewerSubmitSupplement(7, '编目员乙')
    expect(wrongActor.ok).toBe(false)
    expect(wrongActor.message).toContain('原复核员')
    expect(supplementFor(7)?.status).toBe('待复核送审')
    expect(supplementFor(7)?.submittedBy).toBe('')
  })

  it('路径二正常办理：原复核员执行复核送审后清单含新内容且状态已送审', () => {
    returnForSupplement(7, '编目员乙', '复核员A')
    fillSupplement(7, '确认补录的正文', 'confirm', '编目员乙')
    const result = reviewerSubmitSupplement(7, '复核员A')
    expect(result.ok).toBe(true)
    const draft = supplementFor(7)!
    expect(draft.status).toBe('已送审')
    expect(draft.submittedBy).toBe('复核员A')
    const table = parseCsv(exportEntries('index', { 公报年度: '2026' }).content)
    const header = table[0]
    const updated = table.find((cells) => cells[0] === '7')!
    expect(updated[header.indexOf('收录条目')]).toBe('确认补录的正文')
    expect(updated[header.indexOf('实际送审人')]).toBe('复核员A')
  })

  it('已写作待审读后不能再交回；已送审的补录不能被新交回覆盖', () => {
    runAction('index', 7, '送交审读', '复核员A')
    // 没有进行中的补录事项时，空的待审读项可交回一次
    expect(returnForSupplement(7, '编目员乙', '复核员A').ok).toBe(true)
    fillSupplement(7, '正文', 'submit', '编目员乙')
    const again = returnForSupplement(7, '编目员丙', '复核员A')
    expect(again.ok).toBe(false)
  })
})

describe('同号两份登记的冲突隔离', () => {
  it('补录只提交到原事项，另一份同号稿保持原编目员且未送审', () => {
    // id=7（待审读空项，编目员甲的事项）与 id=20 同年度同期号、不同收录内容
    const current = listEntries('index').items
    saveRows('index', [
      ...current,
      indexRow(20, { 期号: '5', 收录条目: '另一位编目员的同号稿', 经手编辑: '编目员丙', status: '拟稿' }),
    ])
    returnForSupplement(7, '编目员乙', '复核员A')
    const result = fillSupplement(7, '原事项的补录正文', 'submit', '编目员乙')
    expect(result.ok).toBe(true)

    const rows = listEntries('index', { 公报年度: '2026' }).items
    const original = rows.find((row) => Number(row.id) === 7)!
    const other = rows.find((row) => Number(row.id) === 20)!
    expect(String(original['收录条目'])).toBe('原事项的补录正文')
    expect(String(original['实际送审人'])).toBe('编目员乙')
    // 同号的另一份稿完全不受影响
    expect(String(other['收录条目'])).toBe('另一位编目员的同号稿')
    expect(other.status).toBe('拟稿')
    expect(String(other['经手编辑'])).toBe('编目员丙')
    expect(other['实际送审人']).toBeUndefined()
  })

  it('原事项年度/期号变化时补录提交报原页冲突，不写入任何记录', () => {
    returnForSupplement(7, '编目员乙', '复核员A')
    const rows = listEntries('index').items
    const target = rows.find((row) => Number(row.id) === 7)!
    saveRows('index', rows.map((row) => (Number(row.id) === 7 ? { ...row, 期号: '99' } : row)))
    const result = fillSupplement(7, '试图写入的正文', 'submit', '编目员乙')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('原页冲突')
    const draft = supplementFor(7)!
    expect(draft.status).toBe('待补录')
    const after = listEntries('index').items.find((row) => Number(row.id) === 7)!
    expect(String(after['收录条目'])).toBe('')
    expect(target).toBeDefined()
  })
})

describe('暂缓交付的清单快照', () => {
  it('旧文件内容在生成时固定，交付时不含之后的改动', () => {
    const { snapshot } = stageExport('index', { 公报年度: '2026' })
    const before = parseCsv(snapshot.content)
    expect(before).toHaveLength(7)

    // 生成后再补录并送审
    runAction('index', 7, '送交审读', '复核员A')
    returnForSupplement(7, '编目员乙', '复核员A')
    fillSupplement(7, '快照之后才补录的正文', 'submit', '编目员乙')

    const stored = stagedExports('index').find((item) => item.id === snapshot.id)!
    const fixed = parseCsv(stored.content)
    const header = fixed[0]
    const staleRow = fixed.find((cells) => cells[0] === '7')!
    // 旧文件仍是生成时的空项状态
    expect(staleRow[header.indexOf('收录条目')]).toBe('')
    expect(stored.rowCount).toBe(6)

    // 新导出包含补录结果
    const fresh = parseCsv(exportEntries('index', { 公报年度: '2026' }).content)
    const freshRow = fresh.find((cells) => cells[0] === '7')!
    expect(freshRow[header.indexOf('收录条目')]).toBe('快照之后才补录的正文')

    // 旧文件交付时下载的是固定快照（Node 环境打桩浏览器下载 API）
    const stubs = globalThis as unknown as Record<string, unknown>
    stubs.document = { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } }
    stubs.Blob = class Blob { constructor(public parts: unknown[], public opts: unknown) {} }
    stubs.URL = { createObjectURL: () => 'blob:stub', revokeObjectURL() {} }
    const delivered = deliverSnapshot(snapshot.id)
    expect(delivered.ok).toBe(true)
  })

  it('另一年度暂填未查询不会混入清单', () => {
    // 已查询 2026；输入框暂填 2025 但未提交（filters 仍只有 2026）
    const exported = exportEntries('index', { 公报年度: '2026' })
    const table = parseCsv(exported.content)
    expect(table.slice(1).every((row) => row.includes('2026'))).toBe(true)
    expect(table.slice(1).some((row) => row.includes('2025'))).toBe(false)
  })
})

describe('登记允许空收录条目', () => {
  it('只填年度与期号即可登记，空项保留在清单中', () => {
    const result = createEntry('index', {
      公报年度: '2026',
      期号: '88',
      收录条目: '   ',
      索引标识: '',
      经手编辑: '编目员甲',
      登记日期: '2026-12-01',
      备注: '',
    })
    expect(result.ok).toBe(true)
    const rows = listEntries('index', { 公报年度: '2026' }).items
    const created = rows.find((row) => String(row['期号']) === '88')!
    expect(String(created['收录条目']).trim()).toBe('')
  })
})

describe('存储卫生', () => {
  it('补录与快照各自独立持久化，条目数据不受影响', () => {
    returnForSupplement(7, '编目员乙', '复核员A')
    stageExport('index', { 公报年度: '2026' })
    expect(listSupplements()).toHaveLength(1)
    expect(listSnapshots()).toHaveLength(1)
    expect(() => exportEntries('index', { 公报年度: '2026' })).not.toThrow()
  })
})
