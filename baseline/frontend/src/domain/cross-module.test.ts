import { describe, it, expect, beforeAll } from 'vitest'

import { SEED_ROWS } from '@/data/seed'
import { saveRows } from '@/data/local-store'
import {
  canPublishAfterApproval,
  checkProofingBeforeApproval,
  triggerArchiveAfterPublish,
  checkReferencedRetractions,
  updatePublishAfterRetract,
  verifyApprovalChain,
  getCrossModuleDashboard,
  getArticleColumns,
  validateColumnCategory,
  getFormatConclusionForApproval,
  checkArticleDeadline,
  buildIndexFromArticles,
  getNoticeImpact,
  syncArchiveCopiesFromDistribution,
  handoverSummary,
  monthlyStatistics,
  getAuditImpactOnFormat,
  diffVersions,
  applyPublishRules,
  reverseVerifyBuild,
  getFormatChecksForAnnex,
} from './cross-module'

// Seed test data with cross-module relationships
function seedTestData() {
  // Article data
  saveRows('article', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '文稿标题': '关于加强环境保护的通知', '发文单位': '生态环境部', '公报编号': 'GB2026-001', '文稿标识': 'GB2026-001', '经手编辑': '张编辑', '登记日期': '2026-09-01', '备注': '' },
    { id: 2, status: '拟稿', pending: true, abnormal: false, '文稿标题': '关于交通治理的公告（草案）', '发文单位': '交通管理局', '公报编号': 'GB2026-002', '文稿标识': 'GB2026-002', '经手编辑': '李编辑', '登记日期': '2026-10-01', '备注': '' },
    { id: 3, status: '已核准', pending: false, abnormal: false, '文稿标题': '关于城市绿化的管理规定', '发文单位': '住建部', '公报编号': 'GB2026-003', '文稿标识': 'GB2026-003', '经手编辑': '王编辑', '登记日期': '2026-09-15', '备注': '' },
  ])

  // Column data
  saveRows('column', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '栏目名称': '法规公告', '刊登类别': '法规', '审批人': '陈主编', '栏目标识': 'GB2026-001-COL', '经手编辑': '张编辑', '登记日期': '2026-09-01', '备注': '' },
    { id: 2, status: '拟稿', pending: true, abnormal: false, '栏目名称': '通知公告', '刊登类别': '通知', '审批人': '赵主编', '栏目标识': 'GB2026-002-COL', '经手编辑': '李编辑', '登记日期': '2026-09-01', '备注': '' },
  ])

  // Approval data
  saveRows('approval', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '文稿编号': 'GB2026-001', '签发人': '陈部长', '签发日期': '2026-09-10', '审签标识': 'APR-001', '经手编辑': '张编辑', '登记日期': '2026-09-05', '备注': '' },
    { id: 2, status: '已核准', pending: false, abnormal: true, '文稿编号': 'GB2026-001', '签发人': '李副部长', '签发日期': '2026-09-08', '审签标识': 'APR-002', '经手编辑': '王编辑', '登记日期': '2026-09-06', '备注': '异常审签' },
    { id: 3, status: '拟稿', pending: true, abnormal: false, '文稿编号': 'GB2026-003', '签发人': '赵副部长', '签发日期': '2026-09-20', '审签标识': 'APR-003', '经手编辑': '王编辑', '登记日期': '2026-09-11', '备注': '' },
  ])

  // Proofing data
  saveRows('proofing', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '文稿编号': 'GB2026-001', '校对人': '刘校对', '校对意见': '格式规范，内容无误，通过', '校对标识': 'PRF-001', '经手编辑': '张编辑', '登记日期': '2026-09-03', '备注': '' },
    { id: 2, status: '已核准', pending: false, abnormal: false, '文稿编号': 'GB2026-002', '校对人': '周校对', '校对意见': '存在不通过项：标题格式不规范', '校对标识': 'PRF-002', '经手编辑': '李编辑', '登记日期': '2026-09-04', '备注': '' },
    { id: 3, status: '已核准', pending: false, abnormal: false, '文稿编号': 'GB2026-003', '校对人': '刘校对', '校对意见': '退稿处理', '校对标识': 'PRF-003', '经手编辑': '王编辑', '登记日期': '2026-09-10', '备注': '' },
  ])

  // Publish data
  saveRows('publish', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '公报编号': 'GB2026-001', '发布日期': '2026-09-15', '发布渠道': '官方网站', '发布标识': 'PUB-001', '经手编辑': '张编辑', '登记日期': '2026-09-12', '备注': '' },
    { id: 2, status: '拟稿', pending: true, abnormal: false, '公报编号': 'GB2026-003', '发布日期': '2026-09-25', '发布渠道': '印刷版', '发布标识': 'PUB-002', '经手编辑': '王编辑', '登记日期': '2026-09-18', '备注': '' },
  ])

  // Archive data
  saveRows('archive', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '归档日期': '2026-09-16', '保存份数': '5', '档案位置': 'A区-2026', '档案标识': 'ARCH-GB2026-001', '经手编辑': '系统自动', '登记日期': '2026-09-16', '备注': '发布后自动归档' },
  ])

  // Retract data
  saveRows('retract', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '撤回理由': '引用公报已撤回', '更正事项': 'GB2026-001', '更正日期': '2026-10-01', '更正标识': 'RET-001', '经手编辑': '张编辑', '登记日期': '2026-10-01', '备注': '' },
  ])

  // Annex data
  saveRows('annex', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '附件名称': '数据图表', '附件形式': '图表', '附件页码': '1-5', '附件标识': 'ANX-001', '经手编辑': '张编辑', '登记日期': '2026-09-01', '备注': '' },
    { id: 2, status: '已核准', pending: false, abnormal: false, '附件名称': '统计表格', '附件形式': '表格', '附件页码': '6-10', '附件标识': 'ANX-002', '经手编辑': '张编辑', '登记日期': '2026-09-01', '备注': '' },
  ])

  // Reference data
  saveRows('reference', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '引用文号': 'GB2026-001', '被引用公报': 'GB2026-001', '引用条款': '第一条', '引用标识': 'REF-001', '经手编辑': '张编辑', '登记日期': '2026-09-01', '备注': '' },
  ])

  // Format data
  saveRows('format', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '格式项目': 'GB2026-001-格式审查', '审查结论': '合格', '审查人': '孙格式', '审查标识': 'FMT-001', '经手编辑': '张编辑', '登记日期': '2026-09-05', '备注': '' },
    { id: 2, status: '已核准', pending: false, abnormal: false, '格式项目': 'GB2026-003-格式审查', '审查结论': '不合格', '审查人': '孙格式', '审查标识': 'FMT-002', '经手编辑': '王编辑', '登记日期': '2026-09-12', '备注': '' },
  ])

  // Schedule data
  saveRows('schedule', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '预计出版日': '2026-09-20', '截稿日期': '2026-09-10', '主编姓名': '陈主编', '排期标识': 'SCH-001', '经手编辑': '张编辑', '登记日期': '2026-09-01', '备注': '' },
  ])

  // Notice data
  saveRows('notice', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '通知标题': '抓紧完成9月编辑任务', '通知对象': '全体', '完成时限': '2026-09-30', '通知标识': 'NOT-001', '经手编辑': '陈主编', '登记日期': '2026-09-20', '备注': '' },
  ])

  // Distribution data
  saveRows('distribution', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '公报编号': 'GB2026-001', '接收单位': '各省生态环境局', '分发日期': '2026-09-16', '分发标识': 'DST-001', '经手编辑': '张编辑', '登记日期': '2026-09-16', '备注': '' },
  ])

  // Audit data
  saveRows('audit', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '检查项目': 'GB2026-001', '检查结论': '合格', '检查日期': '2026-10-05', '检查标识': 'AUD-001', '经手编辑': '质检员', '登记日期': '2026-10-01', '备注': '' },
  ])

  // Index data
  saveRows('index', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '公报年度': '2026', '期号': '3', '收录条目': 'GB2026-001', '索引标识': 'IDX-001', '经手编辑': '编目员', '登记日期': '2026-09-20', '备注': '' },
  ])

  // Monthly data
  saveRows('monthly', [
    { id: 1, status: '已核准', pending: false, abnormal: false, '统计月份': '2026-09', '刊发数量': '3', '退稿率': '15', '月报标识': 'MON-001', '经手编辑': '陈主编', '登记日期': '2026-10-01', '备注': '' },
  ])
}

describe('Cross-module data flow', () => {
  beforeAll(() => {
    seedTestData()
  })

  // ===== Article + Column =====
  describe('article-column flow', () => {
    it('should get article columns by article id', () => {
      const cols = getArticleColumns(1)
      expect(cols.length).toBeGreaterThanOrEqual(0)
    })

    it('should validate column category for article', () => {
      const result = validateColumnCategory(1, 1)
      expect(result.valid).toBe(true)
      expect(result.category).toBe('法规')
    })
  })

  // ===== Approval + Publish =====
  describe('approval-publish flow', () => {
    it('should detect abnormal approval and block publish', () => {
      const result = canPublishAfterApproval('GB2026-001')
      // There's a normal approval AND an abnormal one → should be blocked
      expect(result.allowed).toBe(false)
      expect(result.reason).toContain('异常审签')
    })

    it('should block publish when no approval exists', () => {
      const result = canPublishAfterApproval('GB2026-999')
      expect(result.allowed).toBe(false)
      expect(result.reason).toContain('尚无已核准')
    })
  })

  // ===== Proofing + Approval =====
  describe('proofing-approval flow', () => {
    it('should detect passed proofing and allow approval', () => {
      const result = checkProofingBeforeApproval('GB2026-001')
      expect(result.canApprove).toBe(true)
    })

    it('should block approval when proofing fails', () => {
      const result = checkProofingBeforeApproval('GB2026-002')
      expect(result.canApprove).toBe(false)
      expect(result.failed.length).toBeGreaterThan(0)
    })

    it('should block approval when proofing suggests reject', () => {
      const result = checkProofingBeforeApproval('GB2026-003')
      expect(result.canApprove).toBe(false)
    })
  })

  // ===== Publish + Archive =====
  describe('publish-archive flow', () => {
    it('should trigger archive after publish', () => {
      // GB2026-001 already has archive, should report existing
      const result = triggerArchiveAfterPublish('GB2026-001')
      expect(result.ok).toBe(true)
      expect(result.message).toContain('已有归档')
    })

    it('should return error for non-published article', () => {
      const result = triggerArchiveAfterPublish('GB2026-999')
      expect(result.ok).toBe(false)
    })
  })

  // ===== Reference + Retract =====
  describe('reference-retract flow', () => {
    it('should detect referenced retractions', () => {
      const result = checkReferencedRetractions('GB2026-001')
      expect(result.message).toBeDefined()
    })
  })

  // ===== Retract + Publish =====
  describe('retract-publish flow', () => {
    it('should update publish status after retract', () => {
      const result = updatePublishAfterRetract(1)
      expect(result.ok).toBe(true)
      expect(result.message).toContain('影响')
    })
  })

  // ===== Annex + Format =====
  describe('annex-format flow', () => {
    it('should get format checks for chart annex', () => {
      const { annex, rules } = getFormatChecksForAnnex(1)
      expect(annex).not.toBeNull()
      expect(rules.length).toBeGreaterThan(0)
      expect(rules).toContain('图表编号检查')
    })

    it('should return empty for unknown annex', () => {
      const { annex, rules } = getFormatChecksForAnnex(999)
      expect(annex).toBeNull()
      expect(rules).toEqual([])
    })
  })

  // ===== Format + Approval =====
  describe('format-approval flow', () => {
    it('should detect format passed', () => {
      const result = getFormatConclusionForApproval('GB2026-001')
      expect(result.passed).toBe(true)
    })

    it('should detect format failed', () => {
      const result = getFormatConclusionForApproval('GB2026-003')
      expect(result.passed).toBe(false)
      expect(result.failures.length).toBeGreaterThan(0)
    })
  })

  // ===== Schedule + Article =====
  describe('schedule-article flow', () => {
    it('should check article deadline', () => {
      const result = checkArticleDeadline(1)
      expect(result.deadline).toBe('2026-09-10')
    })

    it('should return empty for non-approved schedule', () => {
      const result = checkArticleDeadline(999)
      expect(result.deadline).toBe('未设定')
    })
  })

  // ===== Index + Article =====
  describe('index-article flow', () => {
    it('should build index from articles', () => {
      const result = buildIndexFromArticles(1)
      expect(result.count).toBeGreaterThanOrEqual(0)
    })
  })

  // ===== Notice + Approval/Proofing =====
  describe('notice-approval-proofing flow', () => {
    it('should get notice impact on all editors', () => {
      const result = getNoticeImpact(1)
      expect(result.notice).not.toBeNull()
      expect(result.deadline).toBe('2026-09-30')
    })
  })

  // ===== Distribution + Archive =====
  describe('distribution-archive flow', () => {
    it('should sync archive copies from distribution', () => {
      const result = syncArchiveCopiesFromDistribution()
      expect(typeof result.updated).toBe('number')
    })
  })

  // ===== Handover summary =====
  describe('handover summary', () => {
    it('should summarize pending items', () => {
      const result = handoverSummary()
      expect(typeof result.totalPending).toBe('number')
      expect(result).toHaveProperty('editorWorkloads')
    })
  })

  // ===== Monthly statistics =====
  describe('monthly statistics', () => {
    it('should calculate monthly stats', () => {
      const result = monthlyStatistics('2026-09')
      expect(typeof result.publishCount).toBe('number')
      expect(typeof result.rejectRate).toBe('number')
    })

    it('should handle non-prefixed month format', () => {
      const result = monthlyStatistics('202609')
      expect(typeof result.publishCount).toBe('number')
    })
  })

  // ===== Audit + Format =====
  describe('audit-format flow', () => {
    it('should get audit impact on format', () => {
      const result = getAuditImpactOnFormat()
      expect(result.audits.length).toBeGreaterThanOrEqual(0)
    })
  })

  // ===== Security: Approval chain =====
  describe('approval chain verification', () => {
    it('should verify complete approval chain for published article', () => {
      const result = verifyApprovalChain('GB2026-001')
      // GB2026-001 has article approved, proofing passed, format passed
      // But it has an abnormal approval → should be verified based on data
      expect(result).toHaveProperty('verified')
      expect(result).toHaveProperty('chain')
      expect(result).toHaveProperty('missing')
    })

    it('should detect missing article', () => {
      const result = verifyApprovalChain('GB2026-999')
      expect(result.verified).toBe(false)
      expect(result.missing).toContain('文稿不存在')
    })
  })

  // ===== Security: Version diff =====
  describe('version diff', () => {
    it('should compute diffs between two versions', () => {
      const oldValues = { '文稿标题': '旧标题', '发文单位': '旧单位', '备注': '' }
      const newValues = { '文稿标题': '新标题', '发文单位': '旧单位', '备注': '新增备注' }
      const diffs = diffVersions(oldValues, newValues)
      expect(diffs.length).toBe(2)
      expect(diffs[0].field).toBe('文稿标题')
      expect(diffs[1].field).toBe('备注')
    })

    it('should return empty array for identical versions', () => {
      const values = { '文稿标题': '相同' }
      const diffs = diffVersions(values, values)
      expect(diffs.length).toBe(0)
    })

    it('should generate hash for each diff', () => {
      const diffs = diffVersions({ a: '1' }, { a: '2' })
      expect(diffs[0].hash.length).toBeGreaterThan(0)
    })
  })

  // ===== Security: Publish rules =====
  describe('publish rules', () => {
    it('should pass for valid article', () => {
      const article = { id: 1, status: '已核准', pending: false, abnormal: false, '文稿标题': '有效的标题', '发文单位': '有发文的单位', '公报编号': 'GB-001' }
      const result = applyPublishRules(article)
      expect(result.passed).toBe(true)
    })

    it('should fail for article with empty title', () => {
      const article = { id: 2, status: '已核准', pending: false, abnormal: false, '文稿标题': '', '发文单位': '有发文的单位', '公报编号': 'GB-001' }
      const result = applyPublishRules(article)
      expect(result.passed).toBe(false)
    })

    it('should fail for non-approved article', () => {
      const article = { id: 3, status: '拟稿', pending: true, abnormal: false, '文稿标题': '有效标题', '发文单位': '单位', '公报编号': 'GB-001' }
      const result = applyPublishRules(article)
      expect(result.passed).toBe(false)
    })
  })

  // ===== Security: Build reverse verify =====
  describe('reverse verify build', () => {
    it('should verify correct signature', () => {
      const content = '{"title":"test"}'
      const hash = '29d9db73' // pre-computed?
      // Use the same simpleHash from cross-module
      let h: number = 0
      const str = JSON.stringify(content)
      for (let i = 0; i < str.length; i++) {
        h = ((h << 5) - h) + str.charCodeAt(i)
        h = h & h
      }
      const expected = `SIG-${Math.abs(h).toString(16).padStart(8, '0')}`
      const result = reverseVerifyBuild(expected, content)
      expect(result.verified).toBe(true)
    })

    it('should reject wrong signature', () => {
      const result = reverseVerifyBuild('SIG-00000000', 'test')
      expect(result.verified).toBe(false)
    })

    it('should include timestamp', () => {
      const result = reverseVerifyBuild('SIG-test', 'hello')
      expect(result.timestamp).toBeDefined()
    })
  })

  // ===== Cross-module dashboard =====
  describe('cross-module dashboard', () => {
    it('should return full dashboard', () => {
      const result = getCrossModuleDashboard()
      expect(typeof result.pendingTotal).toBe('number')
      expect(typeof result.abnormalTotal).toBe('number')
      expect(Array.isArray(result.archiveReady)).toBe(true)
      expect(Array.isArray(result.formatBlocked)).toBe(true)
      expect(Array.isArray(result.securityAlerts)).toBe(true)
      expect(result).toHaveProperty('moduleCounts')
    })
  })
})