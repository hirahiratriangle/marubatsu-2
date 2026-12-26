// 枠の画面を開く道具（要件「確かめに使う画面」）。app/ を 127.0.0.1 から
// `Content-Security-Policy: sandbox allow-scripts` 付き・CORS の許可なしで配り、Chrome で開く。
// 条件ごとの確かめ（screens.mjs など）は、これを呼ぶ。Chrome が要るので test.sh では流さず、手で流す。
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '../app')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }
const { AGENTORG_SHOT_DIR: dir, CHROME: executablePath } = process.env
if (!dir || !executablePath) throw new Error('AGENTORG_SHOT_DIR と CHROME が要ります（起こす仕組みの中で流してください）')
const puppeteer = createRequire(resolve(dir, 'package.json'))('puppeteer-core')

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export const launch = async () => {
  const server = createServer(async (request, response) => {
    const path = resolve(APP, '.' + new URL(request.url, 'http://x').pathname.replace(/\/$/, '/index.html'))
    try {
      if (!path.startsWith(APP + sep)) throw new Error('app/ の外')
      const body = await readFile(path)
      response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Content-Security-Policy': 'sandbox allow-scripts' })
      response.end(body)
    } catch { response.writeHead(404).end() }
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  // Chrome は、変わった所だけを描き足す時に、斜めの線の縁の色がわずかに変わることがある（同じ場面を続けて撮っても、画像が2種類になる）。
  // 画像どうしを比べられるように、いつも全体を描かせる
  const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--disable-partial-raster'] })
  return {
    open: (options) => open(browser, `http://127.0.0.1:${server.address().port}/`, options),
    close: async () => { await browser.close(); server.close() },
  }
}

// computer：コンピューターに打たせるマス（1〜9）を順に並べたもの（「よわい」用。Math.random を、読み込みの前に差し替える）。
// 使い切ったあとに乱数が要ると、画面のエラーになる。渡さなければ、ふつうの乱数のまま
const open = async (browser, url, { width = 360, height = 640, computer } = {}) => {
  const page = await browser.newPage()
  const errors = []
  const requests = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('request', (r) => r.url().startsWith('data:') || requests.push(r.url().replace(url, '')))
  page.on('dialog', (d) => { errors.push(`確認の窓：${d.message()}`); d.dismiss() })
  await page.setViewport({ width, height, hasTouch: true })
  await page.evaluateOnNewDocument((queue) => {
    if (queue) {
      Math.random = () => {
        if (!queue.length) throw new Error('用意した乱数が足りない')
        const empty = [...document.querySelectorAll('.cell')].filter((c) => c.dataset.mark === '').map((c) => Number(c.dataset.cell))
        const want = queue.shift()
        if (!empty.includes(want)) throw new Error(`マス${want}は空いていない`)
        return (empty.indexOf(want) + 0.5) / empty.length
      }
    }
    // 盤面・一行・ボタンの移り変わりを、時刻つきで記録する
    window.history_ = []
    addEventListener('DOMContentLoaded', () => {
      const note = () => {
        const look = [...document.querySelectorAll('.cell')].map((c) => c.dataset.mark || '.').join('')
        const text = document.getElementById('status').textContent
        const last = window.history_.at(-1)
        if (last?.look !== look || last?.text !== text) window.history_.push({ look, text, at: performance.now() })
      }
      note()
      new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
    })
  }, computer ?? null)
  await page.goto(url, { waitUntil: 'load' })

  const cdp = await page.createCDPSession()
  const cell = (n) => `[data-cell="${n}"]`
  const box = (selector) => page.$eval(selector, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })
  // where：[横, 縦] の割合。中央は [0.5, 0.5]
  const point = async (selector, [fx, fy] = [0.5, 0.5]) => {
    const b = await box(selector)
    return { x: b.x + b.width * fx, y: b.y + b.height * fy }
  }
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  // 押し方4つ：押し始め（down）と離し（up）を分けて送る
  const ways = {
    mouse: {
      down: async (s, where) => { const p = await point(s, where); await page.mouse.move(p.x, p.y); await page.mouse.down() },
      up: () => page.mouse.up(),
    },
    touch: { down: async (s, where) => touch('touchStart', [await point(s, where)]), up: () => touch('touchEnd', []) },
    Enter: { down: async (s) => { if (s) await page.focus(s); await page.keyboard.down('Enter') }, up: () => page.keyboard.up('Enter') },
    Space: { down: async (s) => { if (s) await page.focus(s); await page.keyboard.down('Space') }, up: () => page.keyboard.up('Space') },
  }
  const look = () => page.evaluate(() => ({
    board: [...document.querySelectorAll('.cell')].map((c) => c.dataset.mark || '.').join(''),
    status: document.getElementById('status').textContent,
    buttons: [...document.querySelectorAll('#start, #again')].filter((b) => b.offsetParent).map((b) => b.id).join(),
    focus: document.activeElement.id || document.activeElement.dataset.cell || document.activeElement.tagName,
  }))
  const until = (test, arg) => page.waitForFunction(test, { timeout: 5000, polling: 20 }, arg)
  return {
    page, cdp, errors, requests, cell, box, point, ways, look, until,
    press: async (selector, way = 'mouse', where) => { await ways[way].down(selector, where); await ways[way].up(); await sleep(way === 'touch' ? 60 : 20) },
    clickOnly: (selector) => page.$eval(selector, (e) => e.click()),
    // 遊ぶ人の番か、終局になるまで待つ
    settled: () => until(() => /あなたの番|勝ち|負け|引き分け/.test(document.getElementById('status').textContent)),
    history: () => page.evaluate(() => window.history_),
    close: () => page.close(),
  }
}
