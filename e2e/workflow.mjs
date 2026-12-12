// 双窗口业务流：两个窗口查询同年度；编目员编目末期、复核员下载清单、
// 交回补录的两条路径、暂缓交付/旧文件、同号两份登记的冲突隔离。
import { launch, seededPage, secondPage } from './harness.mjs'
import { STORAGE_KEY, SUPPLEMENT_KEY, buildIndexRows, parseCsv } from './seed-data.mjs'

const BASE = process.env.BASE_URL
const TARGET = 7000 // 空项
const YEAR = '2026'

function assert(condition, message) {
  if (!condition) throw new Error(`断言失败：${message}`)
}

async function openTwoWindows(browser) {
  const a = await seededPage(browser, { baseURL: BASE })
  // 第二个标签页与第一个共享同一浏览器上下文与 localStorage，模拟真实双窗口。
  const b = await secondPage(a, { baseURL: BASE })
  for (const { page } of [a, b]) {
    await page.fill('[data-testid="filter-公报年度"]', YEAR)
    await page.click('[data-testid="query"]')
    await page.waitForTimeout(300)
  }
  return { winA: a, winB: b }
}

async function downloadCsv(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    page.click('[data-testid="export"]'),
  ])
  const stream = await download.createReadStream()
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return parseCsv(Buffer.concat(chunks))
}

function rowById(table, id) {
  const header = table[0]
  const row = table.find((cells) => cells[0] === String(id))
  assert(row, `清单缺少 id=${id} 的行`)
  return { header, row }
}

async function setOperator(page, name) {
  await page.fill('[data-testid="operator"]', name)
  await page.click('[data-testid="operator-apply"]')
}

// 虚拟滚动下先把目标行定位进视口，再操作其行内按钮。
async function bringTargetIntoView(page, id) {
  const hasVirtual = await page.$('[data-testid="virtual-table"]')
  if (!hasVirtual) {
    await page.evaluate((rowId) => {
      document.querySelector(`tr[data-testid="row-${rowId}"]`)?.scrollIntoView({ block: 'center' })
    }, id)
  } else {
    await page.evaluate((rowId) => {
      document.querySelector('[data-testid="virtual-table"]').dispatchEvent(
        new CustomEvent('virtual:scroll-to', { detail: { id: rowId, block: 'center' } }),
      )
    }, id)
  }
  await page.waitForTimeout(750)
  await page.waitForSelector(`tr[data-testid="row-${id}"]`, { state: 'attached', timeout: 8000 })
  await page.waitForTimeout(250)
}

async function clickAction(page, id, name) {
  await bringTargetIntoView(page, id)
  const selector = `tr[data-testid="row-${id}"] [data-testid="action-${id}-${name}"]`
  await page.waitForSelector(selector, { state: 'visible', timeout: 5000 })
  const disabled = await page.getAttribute(selector, 'disabled')
  assert(disabled === null, `动作「${name}」按钮处于禁用状态`)
  await page.click(selector)
  await page.waitForTimeout(300)
}

async function isDisabled(page, id, name) {
  await bringTargetIntoView(page, id)
  const selector = `tr[data-testid="row-${id}"] [data-testid="action-${id}-${name}"]`
  await page.waitForSelector(selector, { state: 'visible', timeout: 5000 })
  return (await page.getAttribute(selector, 'disabled')) !== null
}

async function statusOf(page, id) {
  await bringTargetIntoView(page, id)
  return page.getAttribute(`tr[data-testid="row-${id}"]`, 'data-status')
}

async function runScenarios() {
  const browser = await launch()
  const results = {}

  // ---- 场景 1：直接送审，再下载应读到待审读及所缺内容 ----
  {
    const { winA, winB } = await openTwoWindows(browser)
    await setOperator(winA.page, '复核员A')
    // 窗口 B 暂填另一年度但不查询
    await winB.page.fill('[data-testid="filter-公报年度"]', '2025')
    // 窗口 A 直接对空项送审
    await clickAction(winA.page, TARGET, '送交审读')
    assert((await statusOf(winA.page, TARGET)) === '待审读', '直接送审后状态应为待审读')
    // 窗口 A 实际下载（仍按已查询的 2026）
    const table = await downloadCsv(winA.page)
    const { header, row } = rowById(table, TARGET)
    assert(row[header.indexOf('收录条目')] === '', '空项的收录条目列应为空')
    assert(row[header.indexOf('收录情况')].includes('待审读'), '收录情况应写明待审读')
    assert(row[header.indexOf('待办说明')].includes('缺少收录内容'), '待办说明应写明所缺内容')
    assert(row[header.indexOf('实际送审人')] === '复核员A', '应记录实际送审人')
    // 全年数据：7000 条 2026，不含 2025
    assert(table.length === 7001, `清单应含 2026 全年 7000 条，实际 ${table.length - 1}`)
    assert(table.slice(1).every((r) => r.includes(YEAR)), '不应混入另一年度')
    results.directSubmit = 'ok'
    await winA.context.close()
  }

  // ---- 场景 2：交回 → 待补录 → 编目员补录并送审（路径一） ----
  {
    const { winA, winB } = await openTwoWindows(browser)
    await setOperator(winA.page, '复核员A')
    await clickAction(winA.page, TARGET, '送交审读')
    // 交回，prompt 输入接办编目员
    winA.prompts.push('编目员乙')
    await clickAction(winA.page, TARGET, '交回补录')
    const table = await downloadCsv(winA.page)
    const { header, row } = rowById(table, TARGET)
    assert(row[header.indexOf('收录情况')].includes('待补录'), '应写明待补录')
    assert(row[header.indexOf('待办说明')].includes('编目员乙'), '应写明接办编目员')
    // 待补录阶段通用送审被禁用
    assert(await isDisabled(winA.page, TARGET, '送交审读'), '待补录阶段不能直接送审')
    // 另一窗口刷新后通过 storage 同步读到台账，同样不能送审
    await winB.page.reload()
    await winB.page.waitForTimeout(400)
    await winB.page.fill('[data-testid="filter-公报年度"]', YEAR)
    await winB.page.click('[data-testid="query"]')
    await winB.page.waitForTimeout(300)
    assert(await isDisabled(winB.page, TARGET, '送交审读'), '另一窗口同样不能送审')
    // 编目员补录并送审
    await setOperator(winB.page, '编目员乙')
    winB.prompts.push('补录后的完整收录正文')
    await clickAction(winB.page, TARGET, '补录并送审')
    // 窗口 A 重新下载读到补录正文与实际送审人
    await winA.page.reload()
    await winA.page.waitForTimeout(400)
    const after = await downloadCsv(winA.page)
    const r = rowById(after, TARGET)
    assert(r.row[r.header.indexOf('收录条目')] === '补录后的完整收录正文', '应读到补录正文')
    assert(r.row[r.header.indexOf('收录情况')].includes('已补录送审'), '应为已补录送审')
    assert(r.row[r.header.indexOf('实际送审人')] === '编目员乙', '实际送审人应为编目员乙')
    results.returnPathOne = 'ok'
    await winA.context.close()
  }

  // ---- 场景 3：交回 → 确认补录（待复核送审）→ 原复核员送审（路径二） ----
  {
    const { winA, winB } = await openTwoWindows(browser)
    await setOperator(winA.page, '复核员A')
    await clickAction(winA.page, TARGET, '送交审读')
    winA.prompts.push('编目员乙')
    await clickAction(winA.page, TARGET, '交回补录')
    await setOperator(winB.page, '编目员乙')
    winB.prompts.push('确认补录的正文内容')
    await clickAction(winB.page, TARGET, '确认补录')
    // 待复核送审：编目员窗口的复核送审按钮因署名不是原复核员而禁用
    assert(await isDisabled(winB.page, TARGET, '复核送审'), '编目员身份不能执行原复核员的复核送审')
    // 原复核员 A 重新署名后可执行复核送审
    await setOperator(winA.page, '复核员A')
    assert((await isDisabled(winA.page, TARGET, '复核送审')) === false, '原复核员可执行复核送审')
    await clickAction(winA.page, TARGET, '复核送审')
    await winA.page.waitForTimeout(300)
    const table = await downloadCsv(winA.page)
    const r = rowById(table, TARGET)
    assert(r.row[r.header.indexOf('收录条目')] === '确认补录的正文内容', '清单应有新内容')
    assert(r.row[r.header.indexOf('收录情况')].includes('已补录送审'), '补录后应已送审')
    assert(r.row[r.header.indexOf('实际送审人')] === '复核员A', '实际送审人应为原复核员')
    results.returnPathTwo = 'ok'
    await winA.context.close()
  }

  // ---- 场景 4：暂缓交付 → 旧文件固定 → 交付后再下载含新送审 ----
  {
    const { winA } = await openTwoWindows(browser)
    await setOperator(winA.page, '复核员A')
    // 生成旧文件并暂缓
    await winA.page.click('[data-testid="stage-export"]')
    await winA.page.waitForTimeout(300)
    const stagedId = await winA.page.getAttribute('[data-testid="staged-panel"] li[data-testid^="staged-"]', 'data-testid')
    const id = stagedId.replace('staged-', '')
    // 之后才办理：送审 + 交回 + 补录送审
    await clickAction(winA.page, TARGET, '送交审读')
    winA.prompts.push('编目员乙')
    await clickAction(winA.page, TARGET, '交回补录')
    winA.prompts.push('旧文件之后才补录的正文')
    await clickAction(winA.page, TARGET, '补录并送审')
    // 等待跨窗口/重渲染稳定，再交付暂缓的旧文件
    await winA.page.waitForTimeout(600)
    await winA.page.waitForSelector(`[data-testid="deliver-${id}"]`, { state: 'visible', timeout: 8000 })
    // 复核员先把当前事项送审状态确认后，交付旧文件：旧文件内容仍是生成时的空项
    const [oldDownload] = await Promise.all([
      winA.page.waitForEvent('download', { timeout: 10000 }),
      winA.page.click(`[data-testid="deliver-${id}"]`),
    ])
    const chunks = []
    for await (const chunk of await oldDownload.createReadStream()) chunks.push(chunk)
    const oldTable = parseCsv(Buffer.concat(chunks))
    const oldRow = rowById(oldTable, TARGET)
    assert(oldRow.row[oldRow.header.indexOf('收录条目')] === '', '交付的旧文件应保留生成时的空项')
    assert(oldRow.row[oldRow.header.indexOf('收录情况')] === '缺收录条目', '旧文件状态固定，不含之后的送审')
    // 交付后立即从同一窗口再下载：应是本次补录送审后的新内容
    const fresh = await downloadCsv(winA.page)
    const freshRow = rowById(fresh, TARGET)
    assert(freshRow.row[freshRow.header.indexOf('收录条目')] === '旧文件之后才补录的正文', '再下载应含补录正文')
    assert(freshRow.row[freshRow.header.indexOf('实际送审人')] === '编目员乙', '再下载应含实际送审人')
    results.stagedDelivery = 'ok'
    await winA.context.close()
  }

  // ---- 场景 5：同号两份登记，补录只提交本次交回的那份 ----
  {
    const { winA, winB } = await openTwoWindows(browser)
    // 追加一份同年度同期号、不同收录内容、属于另一编目员的同号稿
    await winA.page.evaluate(([key, targetId]) => {
      const data = JSON.parse(window.localStorage.getItem(key))
      const base = data.index.find((r) => r.id === targetId)
      data.index.push({
        ...base,
        id: 9001,
        收录条目: '另一位编目员的同号稿正文',
        经手编辑: '编目员丙',
        状态: undefined,
        status: '拟稿',
        pending: true,
        abnormal: false,
      })
      window.localStorage.setItem(key, JSON.stringify(data))
    }, [STORAGE_KEY, TARGET])
    await winA.page.reload()
    await winA.page.waitForTimeout(400)
    await winA.page.fill('[data-testid="filter-公报年度"]', YEAR)
    await winA.page.click('[data-testid="query"]')
    await winA.page.waitForTimeout(300)
    await setOperator(winA.page, '复核员A')
    await clickAction(winA.page, TARGET, '送交审读')
    winA.prompts.push('编目员乙')
    await clickAction(winA.page, TARGET, '交回补录')
    winA.prompts.push('原事项的补录正文')
    await clickAction(winA.page, TARGET, '补录并送审')
    const table = await downloadCsv(winA.page)
    const mine = rowById(table, TARGET)
    const other = rowById(table, 9001)
    assert(mine.row[mine.header.indexOf('收录条目')] === '原事项的补录正文', '原事项应更新为本次补录稿件')
    assert(mine.row[mine.header.indexOf('实际送审人')] === '编目员乙', '原事项记录本次送审人')
    assert(other.row[other.header.indexOf('收录条目')] === '另一位编目员的同号稿正文', '同号另一份稿内容不变')
    assert(other.row[other.header.indexOf('status')] === '拟稿', '同号另一份稿仍未送审')
    assert(other.row[other.header.indexOf('实际送审人')] === '', '同号另一份稿不应有送审人')
    // 另一窗口刷新后同样可查
    await winB.page.reload()
    await winB.page.waitForTimeout(400)
    await winB.page.fill('[data-testid="filter-公报年度"]', YEAR)
    await winB.page.click('[data-testid="query"]')
    await winB.page.waitForTimeout(300)
    const tableB = await downloadCsv(winB.page)
    assert(rowById(tableB, 9001).row[rowById(tableB, 9001).header.indexOf('status')] === '拟稿', '另一窗口确认同号稿仍属原编目员')
    results.sameIssueIsolation = 'ok'
    await winA.context.close()
  }

  await browser.close()
  console.log(JSON.stringify({ passed: true, results }, null, 2))
}

runScenarios().catch((error) => {
  console.error(error)
  process.exit(1)
})
