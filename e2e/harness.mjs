import { chromium } from 'playwright-core'
import { STORAGE_KEY, buildIndexRows } from './seed-data.mjs'

export const CHROMIUM = '/usr/bin/chromium'

export async function launch() {
  return chromium.launch({
    executablePath: CHROMIUM,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
  })
}

// 新开一个已播种 7500 条索引记录的上下文/页面。
export async function seededPage(browser, { width = 900, height = 700, baseURL } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    acceptDownloads: true,
  })
  const opened = await openSeededPage(context, { baseURL })
  return { context, page: opened.page, prompts: opened.prompts }
}

// 同一上下文（共享 localStorage）里再开一个标签页，模拟真实的「两个窗口」。
export async function openSeededPage(context, { baseURL } = {}) {
  await context.addInitScript(
    ([key, payload]) => {
      // 仅在首次播种；之后的 reload / 跳转必须保留业务改动，不能被种子覆盖。
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, JSON.stringify(payload))
      }
    },
    [STORAGE_KEY, { index: buildIndexRows() }],
  )
  const page = await context.newPage()
  const prompts = []
  page.__prompts = prompts
  page.on('dialog', async (dialog) => {
    const answer = prompts.length ? prompts.shift() : dialog.defaultValue()
    if (dialog.type() === 'prompt') await dialog.accept(answer)
    else await dialog.dismiss()
  })
  await page.goto(`${baseURL}/index`)
  await page.waitForSelector('[data-testid="virtual-table"], .table-scroll', { timeout: 15000 })
  return { page, prompts }
}

// 在已播种上下文里开第二个共享存储的标签页。
export async function secondPage(first, { baseURL }) {
  const opened = await openSeededPage(first.context, { baseURL })
  return { context: first.context, page: opened.page, prompts: opened.prompts }
}

// 返回页面上真正负责纵向滚动的元素（优化版是虚拟容器，基线版是窗口）。
export async function scrollTarget(page) {
  const virtual = await page.$('[data-testid="virtual-table"]')
  if (virtual) return { kind: 'element', handle: virtual, selector: '[data-testid="virtual-table"]' }
  return { kind: 'window', handle: null, selector: null }
}

export async function getScrollState(page, target) {
  if (target.kind === 'window') {
    return page.evaluate(() => ({ top: window.scrollY, height: window.innerHeight, max: document.documentElement.scrollHeight }))
  }
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    return { top: el.scrollTop, height: el.clientHeight, max: el.scrollHeight }
  }, target.selector)
}

export async function setScrollTop(page, target, value) {
  if (target.kind === 'window') {
    await page.evaluate((v) => window.scrollTo(0, v), value)
  } else {
    await page.evaluate(([sel, v]) => { document.querySelector(sel).scrollTop = v }, [target.selector, value])
  }
}

export async function wheelAt(page, target, deltaY) {
  const box = target.kind === 'element'
    ? await target.handle.boundingBox()
    : { x: 450, y: 350, width: 1, height: 1 }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, deltaY)
}

// 收集一段时间内的 rAF 帧间隔（毫秒）。
export async function collectFrames(page, durationMs) {
  return page.evaluate(
    (duration) =>
      new Promise((resolve) => {
        const deltas = []
        let last = performance.now()
        const start = last
        const tick = (now) => {
          deltas.push(now - last)
          last = now
          if (now - start >= duration) resolve(deltas)
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
    durationMs,
  )
}

export async function rowCountInDom(page) {
  return page.evaluate(() => document.querySelectorAll('tr[data-testid^="row-"]').length)
}

export async function clickWhenReady(page, selector, timeout = 5000) {
  await page.waitForSelector(selector, { state: 'visible', timeout })
  await page.click(selector)
}
