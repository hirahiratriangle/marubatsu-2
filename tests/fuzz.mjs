// でたらめな重ね操作（マス・ボタン・選ぶ所を、マウス・指・Enter・スペース・click だけで、重ねて押す・離す・繰り返す）。
// 画面の外側（window の capture）で、届いた出来事と前後の画面を全部記録し、要件の「状態と操作」の表と B2 から別に書いた決まりと、click ごとに比べる。
//   node tests/fuzz.mjs 種 ミリ秒
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { launch, sleep } from './frame.mjs'
vm.runInThisContext(readFileSync(new URL('../app/rules.js', import.meta.url), 'utf8'))
const Rules = vm.runInThisContext('Rules')
const [seed, ms] = process.argv.slice(2).map(Number)
let s = seed
const R = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 }
const I = (n) => Math.floor(R() * n)
const pick = (all) => all[I(all.length)]

const f = await launch()
const t = await f.open({})
await t.page.evaluate(() => {
  const see = () => ({ board: [...document.querySelectorAll('.cell')].map((c) => c.dataset.mark || '.').join(''), text: document.getElementById('status').textContent, choice: choice_(), score: score_(), shown: [...document.querySelectorAll('#start, #again')].filter((b) => b.offsetParent).map((b) => b.id).join() })
  window.log_ = [{ type: '画面', see: see() }]
  const name = (e) => { const b = e.target.closest?.('button'); return b ? b.dataset.cell || b.dataset.chooseMark || b.dataset.chooseLevel || b.id : '' }
  let last = JSON.stringify(see())
  new MutationObserver(() => { const now = JSON.stringify(see()); if (now !== last) { last = now; log_.push({ type: '画面', see: JSON.parse(now) }) } }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'keyup', 'click']) addEventListener(type, (e) => log_.push({ type, on: name(e), id: e.pointerId, key: e.key, repeat: e.repeat, detail: e.detail, trusted: e.isTrusted }), true)
})
const OPTIONS = ['o', 'x', 'weak', 'normal', 'strong']
const selector = (n) => (/^\d$/.test(n) ? t.cell(n) : OPTIONS.includes(n) ? t.option(n) : `#${n}`)
const held = {}
const end = Date.now() + ms
let ops = 0
while (Date.now() < end) {
  ops++
  const { buttons, board } = await t.look()
  const free = [...board].flatMap((m, i) => (m === '.' ? [i + 1] : []))
  const target = () => { const r = R(); return String(r < 0.3 ? pick(OPTIONS) : buttons && r < 0.75 ? buttons : r < 0.9 && free.length ? pick(free) : 1 + I(9)) }
  const way = pick(['mouse', 'touch', 'Enter', 'Space', 'only', 'repeat'])
  if (way === 'only') { if (R() < 0.3) await t.clickOnly(selector(target())) }
  else if (way === 'repeat') { if (held.Enter) { if (R() < 0.3) await t.page.focus(selector(target())); await t.page.keyboard.down('Enter') } }
  else if (held[way]) { delete held[way]; await t.ways[way].up() }
  else { held[way] = true; await t.ways[way].down(selector(target()), [0.1 + 0.8 * R(), 0.1 + 0.8 * R()]) }
  await sleep(R() < 0.6 ? I(60) : I(700))
}
for (const way of Object.keys(held)) await t.ways[way].up()
await sleep(1200)
const log = await t.page.evaluate(() => log_)

// ここから照らし合わせ。操作の正しさは、記録だけから決める
const bad = []
const count = { click: 0, 効いた: 0, 持ち越しを捨てた: 0, 場面で何も起きない: 0, キーを重ねて効かない: 0, 終局: 0, コンピューターの手: 0 }
const NAMES = { o: '○', x: '×', weak: 'よわい', normal: 'ふつう', strong: 'つよい（勝てません）' }
const flip = (m) => (m === 'o' ? 'x' : 'o')
let choice = { mark: 'o', level: 'normal' }
let game = null // { mark, level, first, board }
let score = [0, 0, 0]
let scene = 0
const start = {} // 押し始め：指・マウスは id、キーは名前
const down = new Set()
const state = () => { if (!game) return '前'; const r = Rules.judge(game.board); if (r.over) return '後'; return (game.board.filter(Boolean).length % 2 === 0) === game.first ? '自分' : '相手' }
const text = () => {
  const st = state()
  if (st === '前') return 'はじめるを押してください'
  if (st === '後') { const { winner } = Rules.judge(game.board); return winner === null ? '引き分け' : winner === game.mark ? 'あなたの勝ち' : 'あなたの負け' }
  if (st === '相手') return 'コンピューターの番です'
  return `${!game.first && game.board.filter(Boolean).length === 1 ? 'コンピューターが先に置きました。' : ''}あなたの番です（あなたは ${NAMES[game.mark]}）`
}
const expected = () => {
  const st = state(); const usable = st === '前' || st === '後'
  return { board: (game?.board ?? Array(9).fill(null)).map((m) => m ?? '.').join(''), text: text(), choice: Object.entries(NAMES).map(([v, n]) => n + (v === choice.mark || v === choice.level ? '＊' : '') + (usable ? '' : '（使えない）')).join(' '), score: score.join('-'), shown: { 前: 'start', 後: 'again' }[st] ?? '' }
}
const counted = () => { if (state() !== '後') return; count.終局++; const { winner } = Rules.judge(game.board); score[winner === null ? 2 : winner === game.mark ? 0 : 1]++ }
const act = (on) => { // 表のとおりに1つ動かす。何か変われば true
  const st = state()
  if (/^\d$/.test(on)) { if (st !== '自分' || game.board[on - 1]) return false; game.board[on - 1] = game.mark; scene++; counted(); return true }
  if (on === 'start' && st === '前') { game = { ...choice, first: true, board: Array(9).fill(null) }; scene++; return true }
  if (on === 'again' && st === '後') { game = { ...choice, first: !game.first, board: Array(9).fill(null) }; scene++; return true }
  if (OPTIONS.includes(on) && (st === '前' || st === '後')) { const before = JSON.stringify(choice); choice = /^[ox]$/.test(on) ? { ...choice, mark: on } : { ...choice, level: on }; return before !== JSON.stringify(choice) }
  return false
}
let key = null
let pending = null // 直前の click で変わるはずか
const settle = (e) => { if (pending) { bad.push(`効くはずの操作が効かない：${pending}（次は ${e?.type}）`); pending = null } }
for (const [n, e] of log.entries()) {
  if (bad.length > 4) break
  if (e.type === '画面') {
    if (JSON.stringify(e.see) === JSON.stringify(expected())) { pending = null; continue }
    settle(e)
    // 操作でなければ、コンピューターの手だけがありうる
    const i = game && [...e.see.board].findIndex((m, k) => m !== (game.board[k] ?? '.'))
    if (state() === '相手' && i >= 0) {
      if (!Rules.candidates(game.board, flip(game.mark), game.level).includes(i)) bad.push(`${game.level} の打ってよいマスでない ${i + 1}`)
      game.board[i] = flip(game.mark); scene++; count.コンピューターの手++; counted()
    }
    if (JSON.stringify(e.see) !== JSON.stringify(expected())) bad.push(`${n}：画面 ${JSON.stringify(e.see)}／決まり ${JSON.stringify(expected())}／前の出来事 ${JSON.stringify(log.slice(Math.max(0, n - 6), n).filter((x) => x.type !== '画面'))}`)
    continue
  }
  settle(e)
  if (e.type === 'pointerdown') start[e.id] = { scene, on: e.on }
  if (e.type === 'keydown') { key = e.key; if (!e.repeat) { start[e.key] = { scene, on: e.on }; down.add(e.key) } }
  if (e.type === 'keyup') { key = e.key }
  if (e.type === 'click') {
    count.click++
    const from = !e.trusted ? { scene, on: e.on } : e.detail > 0 ? start[e.id] : start[key]
    if (!from) { bad.push(`${n}：押し始めの分からない click ${JSON.stringify(e)}`); continue }
    // キーを重ねて押しているあいだの、キーと click だけの操作は、効かないことがある（設計の「残る事実」）
    const stale = e.detail === 0 && [...down].some((k) => start[k].scene !== scene || start[k].on !== e.on)
    if (from.scene !== scene || from.on !== e.on) { count.持ち越しを捨てた++ }
    else if (stale) count.キーを重ねて効かない++
    else if (act(e.on)) { count.効いた++; pending = JSON.stringify(e) }
    else count.場面で何も起きない++
  }
  if (e.type === 'keyup') { // スペースの click は keyup のあとに届く
    const next = log.slice(n + 1, n + 2)[0]
    if (!(e.key === ' ' && next?.type === 'click' && next.trusted && next.detail === 0)) down.delete(e.key); else start[e.key].leaving = true
  } else for (const k of [...down]) if (start[k].leaving) down.delete(k)
}
console.log(JSON.stringify({ seed, ops, ...count, score, errors: t.errors, bad }, null, 1))
await f.close()
process.exit(bad.length || t.errors.length ? 1 : 0)
