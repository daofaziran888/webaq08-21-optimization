// 键盘可达性：年度筛选后定位末期空项，目标行保持可见；
// 用 Tab 把焦点移到「送交审读」按钮，验证滚动中焦点不丢失，回车完成送审。
import { launch, seededPage, scrollTarget } from './harness.mjs'

const BASE = process.env.BASE_URL
const TARGET_ID = 7000

async function bringIntoView(page, target, id) {
  if (target.kind === 'window') {
    await page.evaluate((rowId) => {
      document.querySelector(`tr[data-testid="row-${rowId}"]`)?.scrollIntoView({ block: 'center' })
    }, id)
  } else {
    await page.evaluate((rowId) => {
      document.querySelector('[data-testid="virtual-table"]')?.dispatchEvent(
        new CustomEvent('virtual:scroll-to', { detail: { id: rowId, block: 'center' } }),
      )
    }, id)
  }
  await page.waitForTimeout(700)
}

async function rowVisible(page, id) {
  return page.evaluate((rowId) => {
    const el = document.querySelector(`tr[data-testid="row-${rowId}"]`)
    if (!el) return false
    const virtual = document.querySelector('[data-testid="virtual-table"]')
    const containerTop = virtual ? virtual.getBoundingClientRect().top : 0
    const height = virtual ? virtual.clientHeight : window.innerHeight
    const rect = el.getBoundingClientRect()
    const top = rect.top - containerTop
    return rect.height > 0 && top < height && rect.bottom - containerTop > 0
  }, id)
}

const browser = await launch()
const { page } = await seededPage(browser, { width: 900, height: 700, baseURL: BASE })
const target = await scrollTarget(page)

// 1) 年度筛选并查询（键盘填输入框并回车提交）。
await page.click('[data-testid="filter-公报年度"]')
await page.keyboard.type('2026')
await page.keyboard.press('Enter')
await page.waitForTimeout(500)
const totalText = await page.locator('.page-foot span').first().innerText()

// 2) 定位末期空项并确认可见。
await bringIntoView(page, target, TARGET_ID)
const visibleBefore = await rowVisible(page, TARGET_ID)
if (!visibleBefore) throw new Error('末期空项未进入视口')

// 3) 用 Tab 把焦点移到目标行的「送交审读」按钮。
await page.click(`tr[data-testid="row-${TARGET_ID}"] td`)
let focusedTestId = ''
for (let i = 0; i < 60; i += 1) {
  await page.keyboard.press('Tab')
  focusedTestId = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '')
  if (focusedTestId === `action-${TARGET_ID}-送交审读`) break
}
if (focusedTestId !== `action-${TARGET_ID}-送交审读`) {
  throw new Error(`键盘未能聚焦送审按钮，最后焦点：${focusedTestId}`)
}

// 4) 焦点保持：来回滚动后 activeElement 仍是该按钮（虚拟行不回收焦点行）。
const focusBefore = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))
await page.mouse.wheel(0, -400)
await page.waitForTimeout(350)
await page.mouse.wheel(0, 400)
await page.waitForTimeout(350)
const focusAfter = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))
const focusKept = focusBefore === focusAfter && focusAfter === `action-${TARGET_ID}-送交审读`
const visibleAfterScroll = await rowVisible(page, TARGET_ID)

// 5) 回车执行送审（空项可直接送审）。
await page.keyboard.press('Enter')
await page.waitForTimeout(500)
const statusAfter = await page.getAttribute(`tr[data-testid="row-${TARGET_ID}"]`, 'data-status')

console.log(JSON.stringify({
  build: BASE,
  totalText,
  visibleBefore,
  focusKept,
  visibleAfterScroll,
  statusAfter,
  passed: Boolean(visibleBefore) && focusKept && Boolean(visibleAfterScroll) && statusAfter === '待审读',
}, null, 2))

await page.context().close()
await browser.close()
