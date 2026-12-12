// 性能对比：同一浏览器/设备、同一 7500 条数据与滚轮节奏，比较两个生产构建。
// 指标：各滚动轮「帧间隔第 95 百分位数」的中位数；优化版应至少下降 1/4。
import { launch, seededPage, scrollTarget, getScrollState, setScrollTop, wheelAt, collectFrames, rowCountInDom } from './harness.mjs'
import { percentile, median } from './seed-data.mjs'

const BASE = process.env.BASE_URL
const STEPS = 30 // 单方向滚轮步数
const WHEEL_DELTA = 420
const STEP_GAP_MS = 40
const ROUNDS = 5

async function measureOnce(browser, label) {
  const { page } = await seededPage(browser, { baseURL: BASE })
  const target = await scrollTarget(page)
  const initialRows = await rowCountInDom(page)
  const initialDomNodes = await page.evaluate(() => document.getElementsByTagName('*').length)

  // 预热：滚到底再回顶，触发懒样式与行高测量。
  const state0 = await getScrollState(page, target)
  await setScrollTop(page, target, state0.max)
  await page.waitForTimeout(250)
  await setScrollTop(page, target, 0)
  await page.waitForTimeout(250)

  const roundP95 = []
  const allDeltas = []
  for (let round = 0; round < ROUNDS; round += 1) {
    await setScrollTop(page, target, 0)
    await page.waitForTimeout(150)
    const deltas = []
    const collect = collectFrames(page, STEPS * 2 * STEP_GAP_MS + 400)
    for (let i = 0; i < STEPS; i += 1) {
      await wheelAt(page, target, WHEEL_DELTA)
      await page.waitForTimeout(STEP_GAP_MS)
    }
    for (let i = 0; i < STEPS; i += 1) {
      await wheelAt(page, target, -WHEEL_DELTA)
      await page.waitForTimeout(STEP_GAP_MS)
    }
    const frames = await collect
    deltas.push(...frames)
    allDeltas.push(...frames)
    const sorted = [...deltas].sort((a, b) => a - b)
    roundP95.push(percentile(sorted, 95))
  }

  const metric = median(roundP95)
  const result = {
    label,
    initialRows,
    initialDomNodes,
    roundP95: roundP95.map((v) => Number(v.toFixed(2))),
    metric: Number(metric.toFixed(2)),
    overallP95: Number(percentile([...allDeltas].sort((a, b) => a - b), 95).toFixed(2)),
    overallMedian: Number(median(allDeltas).toFixed(2)),
  }
  await page.context().close()
  return result
}

const browser = await launch()
// 交替顺序跑两轮，降低系统噪声与先后偏差。
const runs = []
for (let run = 0; run < 2; run += 1) {
  runs.push(await measureOnce(browser, `run${run + 1}`))
}
await browser.close()

const summary = {
  build: BASE,
  runs,
  medianOfRoundP95: Number(median(runs.map((r) => r.metric)).toFixed(2)),
}
console.log(JSON.stringify(summary, null, 2))
