// 枠の画面で、受け入れ条件を確かめる（docs/requirements/1-marubatsu.md の「確かめ方：」）。手で流す。
//   node tests/screens.mjs           全部
//   node tests/screens.mjs A4 A7     選んで流す
// 画像は SHOTS（なければ $RUNNER_TEMP/screens）に置く。リポジトリには入れない。
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import vm from 'node:vm'
import { launch, sleep } from './frame.mjs'

const SHOTS = process.env.SHOTS ?? `${process.env.RUNNER_TEMP}/screens`
mkdirSync(SHOTS, { recursive: true })
vm.runInThisContext(readFileSync(new URL('../app/rules.js', import.meta.url), 'utf8'))
const Rules = vm.runInThisContext('Rules')

// 条件に合うゲームの手順（マス1〜9）を、しらみつぶしで1つ見つける
const find = (humanFirst, test) => {
  const walk = (game) => {
    if (Rules.turnOf(game) === null) return test(game, Rules.judge(Rules.boardOf(game))) ? game : null
    for (let i = 0; i < 9; i++) {
      const next = Rules.play(game, Rules.turnOf(game), i)
      const found = next !== game && walk(next)
      if (found) return found
    }
    return null
  }
  const game = walk({ humanMark: 'o', level: 'weak', humanFirst, moves: [] })
  assert.ok(game, '手順が見つからない')
  const cells = game.moves.map((i) => i + 1)
  const of = (human) => cells.filter((_, n) => (n % 2 === 0) === (humanFirst === human))
  return { human: of(true), computer: of(false) }
}
const human = 'o'
const won = (humanFirst) => find(humanFirst, (g, r) => r.winner === human)
const lost = (humanFirst) => find(humanFirst, (g, r) => r.winner === 'x')
const drawn = (humanFirst) => find(humanFirst, (g, r) => r.winner === null)

const frame = await launch()
const extra = [] // 引数を変えて開いた Chrome
const pages = []
// 画面は、1枚ごとに別の Chrome で開く。同じ Chrome で何枚も開くと、裏に回った画面で、指とマウスの返事が何秒も遅れるか、来ない。
// 閉じた画面の Chrome は、次の画面に使い回す
const chromes = [frame]
const idle = [frame]
const open = async (options) => {
  let own = idle.pop()
  if (!own) { own = await launch(); chromes.push(own) }
  const t = await own.open(options)
  const { close } = t
  let closed = false
  t.close = async () => { if (closed) return; closed = true; await close(); idle.push(own) }
  pages.push(t)
  return t
}
const play = async (t, cells, way) => { for (const c of cells) { await t.settled(); await t.press(t.cell(c), way) } await t.settled() }
const boardOf = async (t) => (await t.look()).board
const marks = (board, mark) => [...board].filter((m) => m === mark).length
const repeatEnter = async (t, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) await t.page.keyboard.down('Enter') }
// 手順の決まった盤面を作る時は、「よわい」を選んでから始める（はじめの「ふつう」では、打たせられない手がある）
const begin = async (t, { mark, way, where } = {}) => { await t.choose(mark ? ['weak', mark] : ['weak']); await t.press('#start', way, where) }
// 遊ぶ人は、いつもいちばん小さい番号の空きマスを押して、終局まで進める
const finish = async (t) => {
  for (;;) {
    await t.settled()
    const { board, buttons } = await t.look()
    if (buttons === 'again') return
    await t.press(t.cell(board.indexOf('.') + 1))
  }
}
// いくつかずつ並べて流す。時間を測る確かめには使わない
const together = async (items, run, size = 6) => {
  const rest = [...items.entries()]
  const results = []
  await Promise.all(Array.from({ length: size }, async () => { while (rest.length) { const [n, item] = rest.shift(); results[n] = await run(item, n) } }))
  return results
}
// 並べて流すと、押し始めが遅れて、ねらった番を過ぎることがある。過ぎたら結果に数えず、やり直す
class Late extends Error {}
let retries = 0
const retry = async (run) => {
  for (let n = 0; ; n++) {
    try { return await run() } catch (error) { if (!(error instanceof Late) || n === 9) throw error; retries++ }
  }
}
const scenes = (history) => history.map((h) => `${h.look} ${h.text} ${h.choice} ${h.score}`)
// 最後のゲームで置かれたマスを、順に（移り変わりの記録から）
const lastGame = (history) => {
  let from = history.length - 1
  while (history[from].look !== '.........') from--
  const placed = []
  for (const { look } of history.slice(from)) [...look].forEach((m, i) => { if (m !== '.' && !placed.some((p) => p.cell === i + 1)) placed.push({ cell: i + 1, mark: m }) })
  return placed
}
// 強さの見分けの表（乱数0。要件「確かめに使う画面」）
const TABLE = {
  human: { press: [1, 4], weak: [2, 3], normal: [2, 7], strong: [5, 7] },
  computer: { press: [2, 5], weak: [1, 3, 4], normal: [1, 3, 8], strong: [1, 4, 7] },
}
const assertGame = async (t, first, mark, level) => {
  for (const c of TABLE[first].press) { await t.settled(); await t.press(t.cell(c)) }
  await t.settled()
  const placed = lastGame(await t.history())
  const of = (m) => placed.filter((p) => p.mark === m).map((p) => p.cell)
  const name = `${first} が先手・${mark}・${level}`
  assert.deepEqual(of(mark), TABLE[first].press, name)
  assert.deepEqual(of(mark === 'o' ? 'x' : 'o'), TABLE[first][level], name)
}
const NAMES = { o: '○', x: '×', weak: 'よわい', normal: 'ふつう', strong: 'つよい（勝てません）' }
const choiceText = (chosen, usable) => Object.entries(NAMES).map(([value, name]) => name + (chosen.includes(value) ? '＊' : '') + (usable ? '' : '（使えない）')).join(' ')
const WAYS = ['mouse', 'touch', 'Enter', 'Space']
const POINTS = [[0.5, 0.5], [0.04, 0.04], [0.96, 0.04], [0.04, 0.96], [0.96, 0.96]]
// 「押す」の全部：マウスと指は5点、キーは焦点を当てて
const PUSHES = [...['mouse', 'touch'].flatMap((way) => POINTS.map((where) => [way, where])), ['Enter'], ['Space']]

// A17・A20：見える・押せる
const fitting = async (id, selector) => {
  for (const [width, height] of [[360, 640], [1280, 800]]) {
    const games = [won(true), lost(false)]
    const t = await open({ width, height, computer: games.flatMap((g) => g.computer) })
    const fits = async (name) => {
      if (id === 'A20') await t.page.evaluate(() => { for (const e of ['wins', 'losses', 'draws']) document.getElementById(e).textContent = '888' })
      const bad = await t.page.evaluate((points, selector) => {
        const out = []
        const root = document.documentElement
        if (root.scrollWidth > innerWidth || root.scrollHeight > innerHeight) out.push('文書が画面を超える')
        for (const e of document.querySelectorAll(selector)) {
          if (e.hidden) continue
          const r = e.getBoundingClientRect()
          const label = e.id || e.dataset.cell || e.textContent
          if (!r.width || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${label} が画面の外`)
          if (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1) if (e.clientWidth && !e.matches('.cell')) out.push(`${label} の文字がはみ出す`)
          if (!e.matches('button')) {
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            if (!e.contains(top)) out.push(`${label} が隠れる`)
            continue
          }
          if (r.width < 44 || r.height < 44) out.push(`${label} が小さい`)
          for (const [x, y] of points) if (document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)?.closest('button') !== e) out.push(`${label} に当たらない ${x},${y}`)
        }
        return out
      }, POINTS, selector)
      assert.deepEqual(bad, [], `${width}×${height} ${name}`)
      await t.page.screenshot({ path: `${SHOTS}/${id}-${width}-${name}.png` })
    }
    await t.choose(['weak', 'x']); await fits('はじめる前')
    await t.press('#start'); await fits('遊ぶ人の番'); await play(t, games[0].human); await fits('終局後')
    await t.press('#again'); await fits('コンピューターの番'); await t.settled(); await fits('いちばん長い文')
    await play(t, games[1].human); await fits('負け')
    await t.close()
  }
  return '2つの大きさ×6場面'
}

const checks = {
  async A1() {
    const cases = Array.from({ length: 9 }, (_, i) => i + 1).flatMap((c) => PUSHES.flatMap(([way, where]) => (where && where !== POINTS[0] ? ['o'] : ['o', 'x']).map((mark) => [c, way, where, mark])))
    await together(cases, ([c, way, where, mark]) => retry(async () => {
      const t = await open({ computer: [c === 9 ? 1 : 9] })
      await begin(t, { mark })
      await t.press(t.cell(c), way, where)
      const placed = (await t.history()).find((h) => h.look !== '.........')
      assert.equal(placed?.look, [...'.........'].map((m, i) => (i === c - 1 ? mark : m)).join(''), `マス${c} ${way} ${where} ${mark}`)
      assert.match(placed.text, /コンピューターの番/)
      await t.settled()
      assert.equal(marks(await boardOf(t), mark), 1)
      assert.deepEqual(t.errors, [])
      await t.close()
    }))
    return `${cases.length}回（9マス×マウスと指の5点・Enter・スペース。○ と ×）`
  },

  async A2() {
    const cases = Rules.LINES.map((line, n) => [`列${n}`, find(true, (g, r) => r.winner === human && r.lines.join() === `${n}`), 'あなたの勝ち', [n]])
    const add = (name, text, test, humanFirst = true) => {
      let lines
      const game = find(humanFirst, (g, r) => test(g, r) && ((lines = r.lines), true))
      cases.push([name, game, text, lines])
    }
    add('2本同時', 'あなたの勝ち', (g, r) => r.winner === human && r.lines.length === 2)
    add('9手目の勝ち', 'あなたの勝ち', (g, r) => r.winner === human && r.lines.length === 1 && g.moves.length === 9)
    add('負け', 'あなたの負け', (g, r) => r.winner === 'x')
    add('引き分け', '引き分け', (g, r) => r.winner === null)
    for (const [name, game, text, lines] of cases) {
      const t = await open({ computer: game.computer })
      await begin(t)
      await play(t, game.human)
      assert.equal((await t.look()).status, text, name)
      const shown = await t.page.evaluate(() => ({
        lines: [...document.querySelectorAll('[data-line]')].filter((l) => getComputedStyle(l).display !== 'none').map((l) => Number(l.dataset.line)),
        cells: [...document.querySelectorAll('.cell')].filter((c) => parseFloat(getComputedStyle(c).borderTopWidth) > 4).map((c) => Number(c.dataset.cell) - 1),
      }))
      assert.deepEqual(shown.lines, lines, name)
      assert.deepEqual(shown.cells, [...new Set(lines.flatMap((n) => Rules.LINES[n]))].sort(), name)
      await t.page.screenshot({ path: `${SHOTS}/A2-${name}.png` })
      await t.close()
    }
    return `${cases.length}局。画像は目で見る`
  },

  async A3() {
    const notes = []
    for (const rate of [1, 4]) for (const level of ['weak', 'normal', 'strong']) for (const first of ['human', 'computer']) {
      const t = await open(first === 'computer' ? { computer: won(true).computer } : {})
      if (first === 'computer') { await begin(t); await play(t, won(true).human) }
      await t.page.evaluate(() => {
        Math.random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
        // 画面が強さの計算を呼んだ時の一行（遊ぶ人の番に計算しないこと、手の良し悪しを画面が見ないこと）
        window.calls_ = []
        for (const name of ['choose', 'candidates']) { const real = Rules[name]; Rules[name] = (...all) => { window.calls_.push(`${name} ${document.getElementById('status').textContent}`); return real(...all) } }
      })
      await t.cdp.send('Emulation.setCPUThrottlingRate', { rate })
      await t.choose([level])
      const from = (await t.history()).length
      await t.press(first === 'computer' ? '#again' : '#start')
      await finish(t)
      const history = (await t.history()).slice(from)
      const waits = history.flatMap((h, n) => (/コンピューターの番/.test(h.text) ? [Math.round(history[n + 1].at - h.at)] : []))
      const mine = lastGame(history).filter((p) => p.mark === 'x').length
      assert.equal(waits.length, mine)
      assert.ok(waits.every((w) => w >= 300 && w <= 1000), `${level} ${first} ${rate}分の1：${waits.join()}`)
      assert.deepEqual(await t.page.evaluate(() => window.calls_), Array(mine).fill('choose コンピューターの番です'))
      assert.deepEqual(t.errors, [])
      notes.push(`${rate === 1 ? '' : '遅い'}${NAMES[level].slice(0, 3)}${first === 'computer' ? '後手' : '先手'} ${Math.min(...waits)}〜${Math.max(...waits)}`)
      await t.close()
    }
    return `${notes.join('、')} ミリ秒`
  },

  async A4() {
    // 押した側と押さない側を、次のゲームの終わりまで同じに進めて、移り変わりを比べる
    const first = { human: [1, 2, 3], computer: [4, 5] }
    const second = lost(false)
    const TURN = { はじめる前: /はじめる/, コンピューターの番: /コンピューターの番/, 遊ぶ人の番: /あなたの番/, 終局後: /あなたの勝ち/ }
    const run = ([at, target, pushes]) => retry(async () => {
      const t = await open({ computer: [...first.computer, ...second.computer] })
      const poke = async (state) => {
        if (state !== at) return
        const from = (await t.presses()).length
        for (const [way, where] of pushes) await t.press(t.cell(target), way, where)
        const presses = (await t.presses()).slice(from)
        assert.equal(presses.length, pushes.length)
        if (!presses.every((p) => TURN[at].test(p.text))) throw new Late(`${at} に届かない`)
      }
      await t.choose(['weak'])
      await poke('はじめる前'); await sleep(1500)
      await t.press('#start')
      await t.press(t.cell(1)); await poke('コンピューターの番'); await sleep(1500)
      await poke('遊ぶ人の番'); await sleep(1500)
      await play(t, [2, 3]); await poke('終局後'); await sleep(1500)
      await t.press('#again'); await play(t, second.human)
      const history = scenes(await t.history())
      assert.deepEqual(t.errors, [])
      await t.close()
      return history
    })
    const base = await run([])
    assert.match(base.at(-1), /あなたの負け.*1-1-0$/)
    const pokes = [['はじめる前', 5], ['コンピューターの番', 9], ['コンピューターの番', 1], ['遊ぶ人の番', 1], ['遊ぶ人の番', 4], ['終局後', 9], ['終局後', 1], ['終局後', 4]]
    // コンピューターの番は短いので、押し方を分けて流す
    const groups = [PUSHES.slice(0, 5), PUSHES.slice(5, 7), PUSHES.slice(7, 10), PUSHES.slice(10)]
    const cases = pokes.flatMap(([at, target]) => groups.map((pushes) => [at, target, pushes]))
    await together(cases, async (item) => assert.deepEqual(await run(item), base, `${item[0]}に${item[1]}（${item[2].map((p) => p[0])}）`))

    for (const way of WAYS) {
      const t = await open({ computer: [4, 5, 9] })
      await begin(t, { way })
      if (way === 'mouse') await t.page.mouse.click(180, 388)
      else if (way === 'touch') await t.page.touchscreen.tap(180, 388)
      else await t.page.keyboard.press(way)
      await sleep(800)
      assert.equal(await boardOf(t), '.........', `はじめるを二度（${way}）`)
      await play(t, [1, 2, 3])
      await t.press('#again', way)
      if (way === 'mouse') await t.page.mouse.click(180, 388)
      else if (way === 'touch') await t.page.touchscreen.tap(180, 388)
      else await t.page.keyboard.press(way)
      await t.settled(); await sleep(800)
      assert.equal(await boardOf(t), '........x', `もう一度遊ぶを二度（${way}）`)
      assert.deepEqual(t.errors, [])
      await t.close()
    }
    for (const [from, count] of [['#start', 0], ['[data-cell="1"]', 1]]) {
      const t = await open({ computer: [9] })
      await t.choose(['weak'])
      if (count) await t.press('#start')
      await t.page.focus(from)
      await repeatEnter(t, 1800)
      await t.page.keyboard.up('Enter'); await sleep(700)
      assert.equal(marks(await boardOf(t), 'o'), count, `${from} から押し続ける`)
      await t.close()
    }
    // ボタンから押し続けたまま、コンピューターが先手のゲームへ入る
    {
      const t = await open({ computer: [4, 5, 9] })
      await begin(t); await play(t, [1, 2, 3])
      await t.page.focus('#again'); await repeatEnter(t, 1800); await t.page.keyboard.up('Enter')
      assert.equal(await boardOf(t), '........x', 'もう一度遊ぶから押し続ける')
      await t.close()
    }
    for (const way of WAYS) {
      const t = await open({ computer: [9] })
      await begin(t); await t.press(t.cell(1))
      await t.ways[way].down(t.cell(5))
      assert.match((await t.look()).status, /コンピューターの番/)
      await t.settled()
      if (way === 'Enter') await repeatEnter(t, 300)
      await t.ways[way].up(); await sleep(1000)
      assert.equal(await boardOf(t), 'o.......x', `持ち越し（${way}）`)
      await t.close()
    }
    // マウスの別のボタンを押したままにすると、左の押し始めは pointerdown で届かない
    for (const button of ['right', 'middle', 'back']) {
      const t = await open({ computer: [9, 8] })
      await begin(t)
      const at = await t.point(t.cell(1)); await t.page.mouse.move(at.x, at.y); await t.page.mouse.down({ button })
      await t.press(t.cell(1))
      await t.ways.mouse.down(t.cell(5))
      assert.match((await t.look()).status, /コンピューターの番/)
      await t.settled()
      await t.ways.mouse.up(); await sleep(1000)
      assert.equal(await boardOf(t), 'o.......x', `持ち越し（${button} を押したままの左）`)
      await t.press(t.cell(5))
      assert.equal(await boardOf(t), 'o...o...x', `${button} を押したままの左で、押し直す`)
      await t.page.mouse.up({ button })
      await t.close()
    }
    for (const way of ['mouse', 'touch']) {
      const t = await open({ computer: [9] })
      await begin(t)
      await t.ways[way].down(t.cell(1)); await t.press(t.cell(5), 'Enter'); await t.settled()
      await t.ways[way].up(); await sleep(1000)
      assert.equal(await boardOf(t), '....o...x', `Aを押したままBに置く（${way}）`)
      await t.close()
    }
    return `比べ${pokes.length}通り（各マウスと指の5点・Enter・スペース）、二度押し・押し続け・持ち越し・Aを押したままB`
  },

  async A5() {
    const game = drawn(true)
    const t = await open({ computer: game.computer })
    await begin(t)
    for (const [n, c] of game.human.entries()) {
      await t.settled()
      if ([0, 2, 4].includes(n)) {
        const before = await t.look()
        assert.match(before.status, /あなたの番/)
        assert.equal(marks(before.board, '.'), 9 - n * 2)
        await sleep(5000)
        assert.deepEqual(await t.look(), before, `${n * 2}手のあと`)
      }
      await t.press(t.cell(c))
    }
    return '0手・4手・8手（残り1マス）のあとに5秒'
  },

  async A6() {
    const cases = { win: [[1, 2], [4, 9]], block: [[6, 2], [7, 9]], plain: [[6, 2], [4, 9]] }
    const seen = {}
    for (const [name, [mine, computer]] of Object.entries(cases)) {
      const t = await open({ computer })
      await begin(t); await play(t, mine)
      await t.page.mouse.move(1, 1)
      const shot = async (selector) => { const b = await t.box(selector); return t.page.screenshot({ clip: b, encoding: 'base64' }) }
      const cells = []
      const style = (n) => t.page.$eval(t.cell(n), (e) => ['', '::before', '::after'].map((p) => { const s = getComputedStyle(e, p || null); return [...s].map((k) => `${k}:${s.getPropertyValue(k)}`).join(';') }).join('|'))
      const board = await boardOf(t)
      assert.equal(board, { win: 'oo.x....x', block: '.o...ox.x', plain: '.o.x.o..x' }[name])
      const focus = (await t.look()).focus
      // 盤面の外は、上・下・左・右の帯を全部撮る（ボタンの場所は、出ていないと幅が0なので、要素では切り取れない）
      const b = await t.box('#board')
      const strips = [[0, 0, 360, b.y], [0, b.y + b.height, 360, 640 - b.y - b.height], [0, b.y, b.x, b.height], [b.x + b.width, b.y, 360 - b.x - b.width, b.height]]
      const around = []
      for (const [x, y, width, height] of strips) around.push(await t.page.screenshot({ clip: { x, y, width, height }, encoding: 'base64' }))
      const outside = [await t.page.evaluate(() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('.cell').forEach((c) => c.remove()); return m.outerHTML }), ...around, focus]
      const tree = await t.page.accessibility.snapshot({ interestingOnly: false })
      const names = []
      const others = []
      const walk = (node) => { (node.role === 'button' && names.length < 9 ? names : others).push(`${node.role} ${node.name} ${node.disabled ?? ''} ${node.pressed ?? ''}`); node.children?.forEach(walk) }
      walk(tree)
      outside.push(others.join('\n'))
      for (let n = 1; n <= 9; n++) cells.push({ html: await t.page.$eval(t.cell(n), (e) => e.outerHTML), name: names[n - 1], style: await style(n), image: await shot(t.cell(n)) })
      for (let n = 1; n <= 9; n++) if (board[n - 1] === '.') {
        const p = await t.point(t.cell(n)); await t.page.mouse.move(p.x, p.y)
        cells[n - 1].hover = [await style(n), await shot(t.cell(n))]
        await t.page.mouse.move(1, 1)
      }
      // マウスのあとの focus() では焦点の枠が出ないので、キーを一度使ってから当てる
      await t.page.keyboard.press('Shift')
      for (let n = 1; n <= 9; n++) if (board[n - 1] === '.') {
        await t.page.focus(t.cell(n))
        assert.ok(await t.page.$eval(t.cell(n), (e) => e.matches(':focus-visible')), `マス${n}の焦点の枠`)
        cells[n - 1].focus = [await style(n), await shot(t.cell(n))]
      }
      const plain = (n) => cells[n - 1].html.replace(/data-cell="\d"/, '').replace(/\d行\d列/, '')
      const empties = [...board].flatMap((m, i) => (m === '.' ? [i + 1] : []))
      assert.equal(new Set(empties.map(plain)).size, 1, '空きマスどうしの属性')
      seen[name] = { board, cells, outside }
      await t.close()
    }
    let compared = 0
    for (const name of ['win', 'block']) {
      seen[name].outside.forEach((o, i) => assert.equal(o, seen.plain.outside[i], `${name} のマスの外 ${i}`))
      for (let i = 0; i < 9; i++) if (seen[name].board[i] === seen.plain.board[i]) { compared++; for (const key of Object.keys(seen.plain.cells[i])) assert.deepEqual(seen[name].cells[i][key], seen.plain.cells[i][key], `${name} マス${i + 1} ${key}`) }
    }
    return `同じ中身の${compared}マスと、マスの外を比べた`
  },

  async A7() {
    const t = await open({ computer: [4, 5, 9] })
    const buttons = async () => (await t.look()).buttons
    assert.equal(await buttons(), 'start')
    await begin(t); assert.equal(await buttons(), '')
    await t.press(t.cell(1)); assert.equal(await buttons(), '')
    await play(t, [2, 3]); assert.equal(await buttons(), 'again')
    await sleep(5000); assert.equal(await boardOf(t), 'oooxx....')
    await t.press('#again')
    assert.equal(await boardOf(t), '.........'); assert.equal(await buttons(), '')

    const stay = async (name, computer, before, last, act, board) => {
      const p = await open({ computer })
      await begin(p); await play(p, before)
      await act(p, last); await p.settled(); await sleep(600)
      const l = await p.look()
      assert.equal(l.board, board, name); assert.equal(l.buttons, 'again', name)
      await p.close()
    }
    const hold = async (p, c) => { await p.page.focus(p.cell(c)); await repeatEnter(p, 1900); await p.page.keyboard.up('Enter') }
    await stay('Enter で勝って押し続ける', [4, 5], [1, 2], 3, hold, 'oooxx....')
    await stay('押し続けるあいだに負ける', [4, 5, 6], [1, 2], 9, hold, 'oo.xxx..o')
    for (const way of WAYS) await stay(`勝つマスを二度（${way}）`, [4, 5], [1, 2], 3, async (p, c) => { await p.press(p.cell(c), way); if (/Enter|Space/.test(way)) await p.page.keyboard.press(way); else await p.press(p.cell(c), way) }, 'oooxx....')
    await together(PUSHES, async ([way, where]) => {
      const p = await open({ computer: [4, 5, 9] })
      await begin(p); await play(p, [1, 2, 3])
      await p.press('#again', way, where)
      const looks = (await p.history()).map((h) => h.look)
      assert.equal(looks[looks.lastIndexOf('oooxx....') + 1], '.........', `もう一度遊ぶ（${way} ${where}）`)
      await p.settled()
      assert.equal(await boardOf(p), '........x')
      await p.close()
    })
    return '4つの状態のボタン、「もう一度遊ぶ」を12の押し方、5秒待ち、押し続け2通り、二度押し4通り'
  },

  async A12() {
    const games = [won(true), lost(false), drawn(true), won(false)]
    const t = await open({ computer: games.flatMap((g) => g.computer) })
    const firsts = []
    for (const [n, g] of games.entries()) {
      await (n ? t.press('#again') : begin(t))
      await t.settled()
      const l = await t.look()
      firsts.push(marks(l.board, 'x') ? 'コンピューター' : '遊ぶ人')
      if (n % 2) assert.match(l.status, /コンピューターが先/); else assert.doesNotMatch(l.status, /コンピューターが先/)
      await play(t, g.human)
      assert.equal((await t.look()).status, ['あなたの勝ち', 'あなたの負け', '引き分け', 'あなたの勝ち'][n])
    }
    assert.deepEqual(firsts, ['遊ぶ人', 'コンピューター', '遊ぶ人', 'コンピューター'])
    return firsts.join('→')
  },

  async A11() {
    const other = { o: 'x', x: 'o' }
    // (1) 何も選ばずに始める。戻る用の控えを切った Chrome で、別のページから戻った時も同じ
    const cold = await launch(['--disable-features=BackForwardCache'])
    extra.push(cold)
    for (const back of [false, true]) {
      const t = await cold.open({ computer: 'lowest' })
      if (back) {
        await t.choose(['x', 'strong'])
        await t.page.goto('about:blank'); await t.page.goBack({ waitUntil: 'load' })
      }
      assert.equal((await t.look()).choice, choiceText(['o', 'normal'], true), back ? '戻った時' : '開いた時')
      await t.press('#start'); await assertGame(t, 'human', 'o', 'normal')
      await t.close()
    }
    await cold.close()
    // (2)(4) はじめる前と終局後に選ぶ。終局後は、前のゲームと違う印と強さにする。そのあと何も変えずに次へ
    const LEVELS = ['weak', 'normal', 'strong']
    const cases = ['o', 'x'].flatMap((mark) => LEVELS.flatMap((level) => LEVELS.filter((l) => l !== level).map((before) => [mark, level, before])))
    await together(cases, async ([mark, level, before], n) => {
      const t = await open({ computer: 'lowest' })
      await t.choose([other[mark], before], WAYS[n % 4])
      await t.press('#start'); await assertGame(t, 'human', other[mark], before); await finish(t)
      await t.choose([mark, level], WAYS[(n + 1 + Math.floor(n / 4)) % 4])
      await t.press('#again'); await assertGame(t, 'computer', mark, level); await finish(t)
      const { choice } = await t.look()
      assert.equal(choice, choiceText([mark, level], true))
      await t.press('#again'); await assertGame(t, 'human', mark, level); await finish(t)
      assert.equal((await t.look()).choice, choice)
      assert.deepEqual(t.errors, [])
      await t.close()
    })
    // (3) 終局後に変えた場合と変えない場合
    const [kept, changed] = await together([false, true], async (change) => {
      const t = await open({ computer: 'lowest' })
      await t.press('#start'); await finish(t)
      const writes = await t.page.evaluate(() => window.writes_)
      if (change) await t.choose(['x', 'strong', 'o', 'weak', 'x'])
      assert.equal(await t.page.evaluate(() => window.writes_), writes, '一行をもう一度書いた')
      const { board, status, score } = await t.look()
      await t.press('#again'); await t.settled()
      const next = await t.look()
      await t.close()
      return { board, status, score, first: marks(next.board, '.') === 8 && /コンピューターが先/.test(next.status) }
    })
    assert.deepEqual(changed, kept); assert.ok(kept.first)
    // (5) ゲーム中の操作。1つの対局で、コンピューターの番・遊ぶ人の番に押してすぐ離し、終局をまたいで1つだけ押し続ける
    const play5 = (way, value) => retry(async () => {
      const t = await open({ computer: 'lowest' })
      const arrow = /Arrow/.test(way)
      const target = value && t.option(arrow ? (NAMES[value].length === 1 ? 'o' : 'weak') : value)
      const down = async () => { if (arrow) { await t.page.focus(target); await t.page.keyboard.down(way) } else await t.ways[way].down(target) }
      const up = () => (arrow ? t.page.keyboard.up(way) : t.ways[way].up())
      const poke = async (hold) => {
        if (!way) return hold && t.settled()
        await down()
        if (hold) {
          if (/mouse|touch/.test(way)) await t.settled()
          else while (!/負け/.test((await t.look()).status)) { await t.page.keyboard.down(way); await sleep(30) }
        }
        await up(); await sleep(60)
      }
      await begin(t)
      await t.press(t.cell(9)); await poke(); await t.settled(); await poke()
      await t.press(t.cell(8)); await t.settled()
      await t.press(t.cell(6)); await poke(true); await sleep(300)
      if (way) {
        const got = (await t.presses()).filter((p) => Object.values(NAMES).includes(p.target)).slice(1).map((p) => p.text.slice(0, 3))
        assert.equal(got.length, 3)
        if (got.join() !== 'コンピ,あなた,コンピ') throw new Late(got.join())
      }
      assert.equal((await t.look()).status, 'あなたの負け')
      await t.press('#again'); await play(t, [9, 8])
      assert.equal((await t.look()).score, '0-2-0')
      const history = scenes(await t.history())
      assert.deepEqual(t.errors, [])
      await t.close()
      return history
    })
    const base = await play5()
    assert.ok(base.some((h) => h.includes(`コンピューターの番です ${choiceText(['o', 'weak'], false)}`)))
    const pokes = [...WAYS, 'ArrowRight', 'ArrowDown', 'ArrowLeft'].flatMap((way) => ['x', 'normal', 'strong'].slice(0, /Arrow/.test(way) ? 2 : 3).map((value) => [way, value]))
    await together(pokes, async ([way, value]) => assert.deepEqual(await play5(way, value), base, `ゲーム中に ${value} を ${way}`), 5)
    for (const way of ['mouse', 'touch']) for (const value of ['x', 'strong']) {
      const t = await open({ computer: 'lowest' })
      await begin(t); await play(t, [9, 8, 6])
      await t.ways[way].down(t.option(value)); await t.press('#again', 'Enter'); await t.ways[way].up(); await sleep(100)
      assert.equal((await t.look()).choice, choiceText(['o', 'weak'], false), `終局後に ${value} を押し始め、始めてから離す（${way}）`)
      await play(t, [9, 8])
      assert.equal((await t.look()).choice, choiceText(['o', 'weak'], true))
      await t.close()
    }
    // 使えない見た目は、使える時と違う。選んでいるものは、どちらでも見分けられる
    // (2)(6) 選べる時は、どの押し方の、どの場所でも、click だけでも選べる。読み上げの木
    const t = await open({ computer: 'lowest' })
    const tree = async (chosen, usable) => {
      const nodes = []
      const walk = (node) => { nodes.push(node); node.children?.forEach(walk) }
      walk(await t.page.accessibility.snapshot({ interestingOnly: false }))
      for (const [name, values] of [['あなたの印', ['o', 'x']], ['強さ', LEVELS]]) {
        const group = nodes.find((n) => n.role === 'group' && n.name === name)
        const inside = []
        const collect = (node) => { if (node.role === 'button') inside.push([node.name, Boolean(node.pressed), Boolean(node.disabled)]); node.children?.forEach(collect) }
        collect(group)
        assert.deepEqual(inside, values.map((v) => [NAMES[v], chosen.includes(v), !usable]), name)
      }
    }
    const styles = () => t.page.$$eval('.option', (all) => all.map((e) => { const s = getComputedStyle(e); return `${s.borderTopStyle} ${s.borderTopWidth}` }))
    const seen = []
    const all = async (name) => {
      for (const [value, away] of [['x', 'o'], ['o', 'x'], ['weak', 'normal'], ['normal', 'strong'], ['strong', 'weak']]) {
        for (const [way, where] of PUSHES) {
          await t.clickOnly(t.option(away))
          assert.ok((await t.look()).choice.includes(`${NAMES[away]}＊`), `${name} ${away} を click だけで`)
          await t.press(t.option(value), way, where)
          assert.ok((await t.look()).choice.includes(`${NAMES[value]}＊`), `${name} ${value} を ${way} ${where}`)
        }
      }
      await t.choose(['o', 'weak'])
      await tree(['o', 'weak'], true)
      seen.push(await styles())
      await t.page.screenshot({ path: `${SHOTS}/A11-${name}.png` })
    }
    await all('はじめる前')
    await t.press('#start'); await tree(['o', 'weak'], false)
    seen.push(await styles()); await t.page.screenshot({ path: `${SHOTS}/A11-ゲーム中.png` })
    await play(t, [9, 8, 6]); await all('終局後')
    assert.deepEqual(seen, ['solid', 'dashed', 'solid'].map((line) => [5, 2, 5, 2, 2].map((w) => `${line} ${w}px`)))
    await t.close()
    return `始め方2通り、選び直し${cases.length}通り、ゲーム中の操作${pokes.length}通り、始めてから離す4通り、選べる時の押し方${2 * 5 * PUSHES.length}回、読み上げの木（番を過ぎてやり直した数 ${retries}）`
  },

  async A13() {
    // 先手は交代する。「もう一度遊ぶ」のたびに先手が入れ替わるので、奇数番目は遊ぶ人が先手
    const kinds = ['勝ち', '負け', '引き分け']
    const make = { 勝ち: won, 負け: lost, 引き分け: drawn }
    const plan = [['o', '勝ち'], ['o', '負け'], ['o', '引き分け'], ['x', '勝ち'], ['x', '負け'], ['x', '引き分け'], ['o', '負け'], ['x', '負け']].map(([mark, kind], n) => ({ mark, kind, game: make[kind](n % 2 === 0) }))
    const t = await open({ computer: plan.flatMap((p) => p.game.computer) })
    const score = async () => (await t.look()).score.split('-').map(Number)
    assert.deepEqual(await score(), [0, 0, 0])
    assert.match(await t.page.$eval('main', (e) => e.innerText), /読み込み直すと成績は消えます/)
    const expected = [0, 0, 0]
    for (const [n, { mark, kind, game }] of plan.entries()) {
      if (n) await t.choose([mark === 'o' ? 'x' : 'o', 'strong', 'normal', 'weak', mark])
      else await t.choose([mark, 'weak'])
      assert.deepEqual(await score(), expected, '選び直した直後')
      await t.press(n ? '#again' : '#start')
      for (const c of game.human) { await t.settled(); assert.deepEqual(await score(), expected, `${n + 1}局目の途中`); await t.press(t.cell(c)) }
      await t.settled()
      assert.ok((await t.look()).status.endsWith(kind), `${n + 1}局目 ${kind}`)
      expected[kinds.indexOf(kind)]++
      assert.deepEqual(await score(), expected, `${n + 1}局目 ${mark} ${kind}`)
      for (let c = 1; c <= 9; c++) await t.press(t.cell(c), WAYS[c % 4])
      await sleep(700)
      assert.deepEqual(await score(), expected, '終局後に押す・待つ')
    }
    assert.deepEqual(t.errors, [])
    // 印と強さを変えたまま、次のゲームを終える
    await t.page.evaluate(() => { Math.random = () => 0 })
    await t.choose(['o', 'strong']); assert.deepEqual(await score(), expected)
    await t.press('#again'); await finish(t)
    const { status } = await t.look()
    expected[kinds.findIndex((k) => status.endsWith(k))]++
    assert.deepEqual(await score(), expected, '強さを変えたあと')
    await t.page.reload({ waitUntil: 'load' })
    assert.deepEqual(await score(), [0, 0, 0], '読み込み直し')
    await t.close()
    return `${plan.length + 1}局（最後は ${expected.join('・')}）、選び直した直後、終局後の9マス、読み込み直し`
  },

  async A14() {
    const makes = { 勝ち: won, 負け: lost, 引き分け: drawn }
    const cases = ['o', 'x'].flatMap((mark) => ['weak', 'normal', 'strong'].flatMap((level) => Object.keys(makes).map((kind) => ({ mark, level, kind }))))
    const results = await together(cases, async ({ mark, level, kind }) => {
      const games = [true, false, true].map((first) => makes[kind](first))
      const t = await open({ computer: games.flatMap((g) => g.computer) })
      for (const [n, g] of games.entries()) { await (n ? t.press('#again') : begin(t, { mark })); await play(t, g.human) }
      const before = await t.look()
      assert.equal(before.score, { 勝ち: '3-0-0', 負け: '0-3-0', 引き分け: '0-0-3' }[kind])
      await t.choose([level])
      await t.page.evaluate(() => { let seed = 20261; Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647 })
      const from = (await t.history()).length
      await t.press('#again'); await finish(t); await t.press('#again'); await finish(t)
      const after = (await t.history()).slice(from)
      assert.deepEqual(t.errors, [])
      const firsts = after.filter((h, n) => h.look === '.........' && after[n - 1]?.look !== h.look).map((h) => h.text.slice(0, 3))
      assert.deepEqual(firsts, ['コンピ', 'あなた'])
      await t.close()
      return [before.choice, ...after.map((h) => `${h.look} ${h.text} ${h.choice}`)]
    })
    for (let n = 0; n < cases.length; n += 3) {
      const name = `${cases[n].mark} ${cases[n].level}`
      assert.deepEqual(results[n + 1], results[n], `${name} 3勝と3敗`); assert.deepEqual(results[n + 2], results[n], `${name} 3勝と3引き分け`)
    }
    return `印2つ×強さ3つ×（3勝・3敗・3引き分け）の、4・5ゲーム目`
  },

  async A15() {
    const texts = {}
    for (const [width, height] of [[360, 640], [1280, 800]]) for (const mark of ['o', 'x']) {
      const games = [won(true), lost(false), drawn(true)]
      const t = await open({ width, height, computer: games.flatMap((g) => g.computer) })
      const place = await t.box('#board')
      const same = async () => {
        assert.deepEqual(await t.box('#board'), place)
        // 文字ごとの位置から、折れた所のすぐ前の文字を集める
        const { text, breaks, inside } = await t.page.evaluate(() => {
          const status = document.getElementById('status')
          const walker = document.createTreeWalker(status, NodeFilter.SHOW_TEXT)
          const letters = []
          for (let node; (node = walker.nextNode());) for (let i = 0; i < node.length; i++) {
            const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1)
            const { top, left, right } = range.getBoundingClientRect()
            letters.push({ letter: node.data[i], top, inside: left >= 0 && right <= innerWidth })
          }
          return { text: status.textContent, inside: letters.every((l) => l.inside), breaks: letters.flatMap((l, i) => (i && Math.abs(l.top - letters[i - 1].top) > 4 ? [letters[i - 1].letter] : [])) }
        })
        assert.ok(breaks.length <= 1 && breaks.every((l) => l === '。'), `「${text}」が「${breaks}」のあとで折れる`)
        assert.ok(inside, `「${text}」が画面の横へはみ出す`)
        texts[text] = (texts[text] ?? 0) + breaks.length
      }
      await same()
      await t.choose(['weak', mark]); await same()
      for (const [n, g] of games.entries()) {
        await t.press(n ? '#again' : '#start'); await same()
        for (const c of g.human) { await t.settled(); await same(); await t.press(t.cell(c)); await same() }
        await t.settled(); await same()
      }
      await t.close()
    }
    const mine = ['○', '×'].flatMap((m) => ['', 'コンピューターが先に置きました。'].map((before) => `${before}あなたの番です（あなたは ${m}）`))
    assert.deepEqual(Object.keys(texts).sort(), ['はじめるを押してください', 'コンピューターの番です', 'あなたの勝ち', 'あなたの負け', '引き分け', ...mine].sort())
    return `9つの文、盤面の四角は同じ。折れたのは ${Object.keys(texts).filter((k) => texts[k]).join('／')}`
  },

  async A16() {
    const games = [won(true), lost(false)]
    const t = await open({ computer: [...games.flatMap((g) => g.computer)] })
    const at = () => t.page.evaluate(() => { const e = document.activeElement; return e.id || e.dataset.cell || e.dataset.chooseMark || e.dataset.chooseLevel || '' })
    const outlined = async (name) => {
      assert.ok(await t.page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }), `${name} の焦点`)
      await t.page.screenshot({ path: `${SHOTS}/A16-${name}.png` })
    }
    const go = async (want) => {
      const ORDER = [...'123456789', 'start', 'again', 'o', 'x', 'weak', 'normal', 'strong']
      for (let n = 0; n < 20 && (await at()) !== want; n++) {
        const back = ORDER.indexOf(await at()) > ORDER.indexOf(want)
        if (back) await t.page.keyboard.down('Shift')
        await t.page.keyboard.press('Tab')
        if (back) await t.page.keyboard.up('Shift')
      }
      assert.equal(await at(), want)
    }
    await go('weak'); await outlined('よわい'); await t.page.keyboard.press('Space')
    for (const [n, g] of games.entries()) {
      const button = n ? 'again' : 'start'
      await go(button); await outlined(button); await t.page.keyboard.press(n ? 'Space' : 'Enter')
      await outlined(`盤面${n}`)
      for (const [k, c] of g.human.entries()) { await t.settled(); await go(String(c)); await outlined(`マス${c}`); await t.page.keyboard.press(k % 2 ? 'Space' : 'Enter') }
      await t.settled()
      assert.equal((await t.look()).status, n ? 'あなたの負け' : 'あなたの勝ち')
    }
    const nodes = []
    const walk = (node) => { nodes.push(node); node.children?.forEach(walk) }
    walk(await t.page.accessibility.snapshot({ interestingOnly: false }))
    const names = nodes.filter((n) => n.role === 'button').map((n) => n.name).slice(0, 9)
    const board = await boardOf(t)
    assert.deepEqual(names, [...board].map((m, i) => `${Math.floor(i / 3) + 1}行${(i % 3) + 1}列 ${{ o: '○', x: '×', '.': '空き' }[m]}`))
    assert.ok(nodes.some((n) => n.role === 'status'))
    await t.close()

    const c = await open({ computer: [4, 5, 9] })
    await c.clickOnly(c.option('weak')); await c.clickOnly('#start'); await c.clickOnly(c.cell(1)); await c.clickOnly(c.cell(2)); await sleep(1500)
    assert.equal(await boardOf(c), 'o..x.....', 'コンピューターの番の click だけ')
    await c.clickOnly(c.cell(2)); await c.settled(); await c.clickOnly(c.cell(3)); await c.clickOnly('#again'); await c.settled()
    assert.equal(await boardOf(c), '........x')
    return 'キーボードだけで2ゲーム、読み上げの木、click だけ。焦点の画像は目で見る'
  },

  async A17() { return fitting('A17', '.cell, #start, #again, #status') },

  // 成績は、3つとも3桁にして見る
  async A20() { return fitting('A20', '.cell, #start, #again, #status, .option, #mark-name, #level-name, #score, #note') },

  async A18() {
    const games = [won(true), lost(false)]
    const t = await open()
    assert.equal(await t.page.evaluate(() => self.origin), 'null')
    await t.close()
    const p = await open({ computer: games.flatMap((g) => g.computer) })
    for (const [n, g] of games.entries()) { await (n ? p.press('#again') : begin(p)); await play(p, g.human) }
    assert.equal((await p.look()).status, 'あなたの負け')
    assert.deepEqual(p.errors, [])
    return '2ゲーム、エラー0件'
  },

  async A19() {
    const games = [won(true), lost(false)]
    const t = await open({ computer: games.flatMap((g) => g.computer) })
    for (const [n, g] of games.entries()) { await (n ? t.press('#again') : begin(t)); await play(t, g.human) }
    assert.deepEqual([...t.requests].sort(), ['', 'press.js', 'rules.js', 'style.css', 'ui.js'])
    assert.equal(await t.page.$$eval('input, textarea, [contenteditable]', (all) => all.length), 0)
    return `取りに行ったのは ${t.requests.map((r) => r || 'index.html').join('・')}`
  },

  async A21() {
    for (const scheme of ['light', 'dark']) {
      const t = await open({ computer: [4, 5, 9] })
      await t.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-color-scheme', value: scheme }] })
      assert.ok(await t.page.evaluate((s) => matchMedia('(forced-colors: active)').matches && matchMedia(`(prefers-color-scheme: ${s})`).matches, scheme))
      const shots = []
      const shot = async (name) => shots.push([name, await t.page.screenshot({ encoding: 'base64' })])
      const focus = async (selector, name) => {
        await t.page.keyboard.press('Shift'); await t.page.focus(selector)
        const o = await t.page.$eval(selector, (e) => { const s = getComputedStyle(e); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), color: s.outlineColor, back: getComputedStyle(document.body).backgroundColor } })
        assert.ok(o.style === 'solid' && o.width >= 2 && o.color !== o.back, `${name} の焦点`)
        await shot(name)
      }
      await focus('#start', 'はじめる前・はじめるに焦点')
      await t.choose(['weak'], 'Space'); await focus(t.option('x'), 'はじめる前・×に焦点')
      await t.press('#start'); await t.press(t.cell(1)); await t.settled(); await t.press(t.cell(2)); await t.settled()
      await focus(t.cell(3), 'ゲーム中・マス3に焦点')
      await focus(t.option('x'), 'ゲーム中・×に焦点（使えない）')
      const colors = await t.page.evaluate(() => {
        const of = (s, p) => getComputedStyle(document.querySelector(s), p)
        return { cross: of('[data-mark="x"]', '::before').backgroundColor, ring: of('[data-mark="o"]', '::before').borderTopColor, cell: of('[data-mark="x"]').backgroundColor, edges: [...document.querySelectorAll('.cell')].map((c) => getComputedStyle(c).borderTopColor) }
      })
      assert.ok(colors.cross !== colors.cell && colors.ring !== colors.cell, `印と地の色が同じ（${scheme}）`)
      assert.equal(new Set(colors.edges).size, 1, `マスの縁の色が揃わない（${scheme}）`)
      await t.press(t.cell(3)); await shot('終局後・勝ち')
      assert.equal(await t.page.$$eval('.cell, #again', (all) => new Set(all.map((e) => getComputedStyle(e).borderTopColor)).size), 1, `終局後の縁の色が揃わない（${scheme}）`)
      await focus('#again', '終局後・もう一度遊ぶに焦点')
      await t.close()
      const sheet = await open({ width: 1080, height: 1320 })
      await sheet.page.goto('about:blank')
      await sheet.page.evaluate((all) => { document.body.style.cssText = 'margin:0;display:grid;grid-template-columns:repeat(3,360px)'; for (const [name, data] of all) { const f = document.createElement('div'); f.textContent = name; f.append(Object.assign(new Image(360, 640), { src: `data:image/png;base64,${data}` })); document.body.append(f) } }, shots)
      await sleep(200); await sheet.page.screenshot({ path: `${SHOTS}/A21-${scheme}.png` })
      await sheet.close()
    }
    return '明・暗の各6場面。画像は目で見る'
  },
}

const chosen = process.argv.slice(2)
for (const id of chosen) assert.ok(checks[id], `${id} は枠の道具にない`)
const git = (command) => execSync(`git ${command}`, { encoding: 'utf8' }).trim()
console.log(`版 ${git('rev-parse --short HEAD')}${git('status --porcelain app tests') ? '（コミットしていない変更あり）' : ''}`)
let failed = 0
for (const id of chosen.length ? chosen : Object.keys(checks)) {
  const began = Date.now()
  try {
    const note = await checks[id]()
    console.log(`通った ${id}（${Math.round((Date.now() - began) / 1000)}秒）：${note}`)
  } catch (error) {
    failed++
    console.log(`落ちた ${id}：${error.message}`)
  }
  for (const t of pages.splice(0)) await t.close()
}
for (const chrome of [...extra, ...chromes]) await chrome.close().catch(() => {})
process.exit(failed ? 1 : 0)
