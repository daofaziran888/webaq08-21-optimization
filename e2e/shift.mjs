// 视口缩窄位移对比（同一 900×700 → 780×700 步骤），分别在独立页面测量：
// A. 滚到尾段，缩窄后测量末行（视口内最底行）相对滚动容器顶边的位移，并确认仍在容器视口内；
// B. 干净页面定位末期空项 7000，缩窄后确认它仍在容器视口内并记录位移。
// 判定：优化版位移应小于相同步骤下的基线位移（基线实测约 3.34px 末行位移）。
import { launch, seededPage, scrollTarget, getScrollState, setScrollTop } from './harness.mjs'

const BASE = process.env.BASE_URL
const EMPTY_ID = 7000

// 统一以「滚动容器」为坐标系；基线版滚动容器是窗口/文档，优化版是虚拟表格容器。
async function containerInfo(page) {
  return page.evaluate(() => {
    const virtual = document.querySelector('[data-testid="virtual-table"]')
    if (virtual) {
      const top = virtual.getBoundingClientRect().top
      return { virtual: true, top, height: virtual.clientHeight, selector: '[data-testid="virtual-table"]' }
    }
    return { virtual: false, top: 0, height: window.innerHeight, selector: null }
  })
}

async function visibleRows(page, info) {
  return page.evaluate((ctx) => {
    return [...document.querySelectorAll('tr[data-testid^="row-"]')]
      .map((el) => {
        const rect = el.getBoundingClientRect()
        const top = rect.top - ctx.top
        const bottom = rect.bottom - ctx.top
        return { id: Number(el.getAttribute('data-testid').replace('row-', '')), top, bottom, visible: bottom > 0 && top < ctx.height }
      })
      .filter((r) => r.visible)
  }, info)
}

async function rowRect(page, id, info) {
  return page.evaluate(([rowId, ctx]) => {
    const el = document.querySelector(`tr[data-testid="row-${rowId}"]`)
    if (!el) return null
    const rect = el.getBoundingClientRect()
    return { top: rect.top - ctx.top, bottom: rect.bottom - ctx.top, height: rect.height }
  }, [id, info])
}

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

async function partA(browser) {
  const { page } = await seededPage(browser, { width: 900, height: 700, baseURL: BASE })
  const target = await scrollTarget(page)
  const info = await containerInfo(page)
  const state = await getScrollState(page, target)
  await setScrollTop(page, target, state.max)
  await page.waitForTimeout(800)
  const visible = await visibleRows(page, info)
  const anchorRow = visible.reduce((acc, r) => (!acc || r.bottom > acc.bottom ? r : acc), null)
  if (!anchorRow) throw new Error('尾段没有可见行')
  const before = await rowRect(page, anchorRow.id, info)
  await page.setViewportSize({ width: 780, height: 700 })
  await page.waitForTimeout(900)
  const infoAfter = await containerInfo(page)
  const after = await rowRect(page, anchorRow.id, infoAfter)
  await page.context().close()
  if (!after) throw new Error('缩窄后锚定行脱离 DOM')
  return {
    rowId: anchorRow.id,
    beforeTop: Number(before.top.toFixed(3)),
    afterTop: Number(after.top.toFixed(3)),
    topShiftCssPx: Number(Math.abs(after.top - before.top).toFixed(3)),
    staysInViewport: after.bottom > 0 && after.top < infoAfter.height,
  }
}

async function partB(browser) {
  const { page } = await seededPage(browser, { width: 900, height: 700, baseURL: BASE })
  const target = await scrollTarget(page)
  const info = await containerInfo(page)
  await bringIntoView(page, target, EMPTY_ID)
  const before = await rowRect(page, EMPTY_ID, info)
  if (!before || !(before.bottom > 0 && before.top < info.height)) {
    throw new Error(`末期空项未能定位到容器视口：${JSON.stringify(before)}`)
  }
  await page.setViewportSize({ width: 780, height: 700 })
  await page.waitForTimeout(900)
  const infoAfter = await containerInfo(page)
  const after = await rowRect(page, EMPTY_ID, infoAfter)
  await page.context().close()
  return {
    rowId: EMPTY_ID,
    beforeTop: Number(before.top.toFixed(3)),
    afterTop: after ? Number(after.top.toFixed(3)) : null,
    topShiftCssPx: after ? Number(Math.abs(after.top - before.top).toFixed(3)) : null,
    staysInViewport: Boolean(after && after.bottom > 0 && after.top < infoAfter.height),
  }
}

const browser = await launch()
const bottomAnchor = await partA(browser)
const emptyRow = await partB(browser)
await browser.close()

console.log(JSON.stringify({ build: BASE, bottomAnchor, emptyRow }, null, 2))
