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
const pages = []
const open = async (options) => { const t = await frame.open(options); pages.push(t); return t }
const play = async (t, cells, way) => { for (const c of cells) { await t.settled(); await t.press(t.cell(c), way) } await t.settled() }
const boardOf = async (t) => (await t.look()).board
const marks = (board, mark) => [...board].filter((m) => m === mark).length
const repeatEnter = async (t, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) await t.page.keyboard.down('Enter') }
const WAYS = ['mouse', 'touch', 'Enter', 'Space']
const POINTS = [[0.5, 0.5], [0.04, 0.04], [0.96, 0.04], [0.04, 0.96], [0.96, 0.96]]

const checks = {
  async A1() {
    for (let c = 1; c <= 9; c++) for (const where of POINTS) {
      const t = await open({ computer: [c === 9 ? 1 : 9] })
      await t.press('#start', 'mouse', where)
      await t.press(t.cell(c), 'mouse', where)
      const { board, status } = await t.look()
      assert.equal(board, [...'.........'].map((m, i) => (i === c - 1 ? 'o' : m)).join(''))
      assert.match(status, /コンピューターの番/)
      await t.close()
    }
    return '9マス×5点'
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
      await t.press('#start')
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
    const [a, b] = [won(true), lost(false)]
    const t = await open({ computer: [...a.computer, ...b.computer] })
    await t.press('#start'); await play(t, a.human)
    await t.press('#again'); await play(t, b.human)
    const history = await t.history()
    const waits = []
    history.forEach((h, n) => { if (/コンピューターの番/.test(h.text)) waits.push(Math.round(history[n + 1].at - h.at)) })
    assert.equal(waits.length, a.computer.length + b.computer.length)
    assert.ok(waits.every((w) => w >= 300 && w <= 1000), waits.join())
    return `${waits.join('・')} ミリ秒（コンピューターの先手を含む）`
  },

  async A4() {
    // 押した側と押さない側を、次のゲームの終わりまで同じに進めて、移り変わりを比べる
    const first = { human: [1, 2, 3], computer: [4, 5] }
    const second = lost(false)
    const run = async (at, target) => {
      const t = await open({ computer: [...first.computer, ...second.computer] })
      const poke = async (state) => { if (state === at) for (const way of WAYS) await t.press(t.cell(target), way) }
      await poke('はじめる前'); await sleep(1500)
      await t.press('#start')
      await t.press(t.cell(1)); await poke('コンピューターの番'); await sleep(1500)
      await poke('遊ぶ人の番'); await sleep(1500)
      await play(t, [2, 3]); await poke('終局後'); await sleep(1500)
      await t.press('#again'); await play(t, second.human)
      const history = (await t.history()).map((h) => `${h.look} ${h.text}`)
      assert.deepEqual(t.errors, [])
      await t.close()
      return history
    }
    const base = await run()
    const pokes = [['はじめる前', 5], ['コンピューターの番', 9], ['コンピューターの番', 1], ['遊ぶ人の番', 1], ['遊ぶ人の番', 4], ['終局後', 9], ['終局後', 1], ['終局後', 4]]
    for (const [at, target] of pokes) assert.deepEqual(await run(at, target), base, `${at}に${target}`)

    for (const way of WAYS) {
      const t = await open({ computer: [4, 5, 9] })
      await t.press('#start', way)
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
      await t.press('#start'); await play(t, [1, 2, 3])
      await t.page.focus('#again'); await repeatEnter(t, 1800); await t.page.keyboard.up('Enter')
      assert.equal(await boardOf(t), '........x', 'もう一度遊ぶから押し続ける')
      await t.close()
    }
    for (const way of WAYS) {
      const t = await open({ computer: [9] })
      await t.press('#start'); await t.press(t.cell(1))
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
      await t.press('#start')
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
      await t.press('#start')
      await t.ways[way].down(t.cell(1)); await t.press(t.cell(5), 'Enter'); await t.settled()
      await t.ways[way].up(); await sleep(1000)
      assert.equal(await boardOf(t), '....o...x', `Aを押したままBに置く（${way}）`)
      await t.close()
    }
    return `比べ${pokes.length}通り（各4つの押し方）、二度押し・押し続け・持ち越し・Aを押したままB`
  },

  async A5() {
    const game = drawn(true)
    const t = await open({ computer: game.computer })
    await t.press('#start')
    for (const [n, c] of game.human.entries()) {
      await t.settled()
      if ([0, 2, 4].includes(n)) {
        const before = await t.look()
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
      await t.press('#start'); await play(t, mine)
      await t.page.mouse.move(1, 1)
      const shot = async (selector) => { const b = await t.box(selector); return t.page.screenshot({ clip: b, encoding: 'base64' }) }
      const cells = []
      const style = (n) => t.page.$eval(t.cell(n), (e) => ['', '::before', '::after'].map((p) => { const s = getComputedStyle(e, p || null); return [...s].map((k) => `${k}:${s.getPropertyValue(k)}`).join(';') }).join('|'))
      const board = await boardOf(t)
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
      const walk = (node) => { (node.role === 'button' ? names : others).push(`${node.role} ${node.name} ${node.disabled ?? ''}`); node.children?.forEach(walk) }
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
    await t.press('#start'); assert.equal(await buttons(), '')
    await t.press(t.cell(1)); assert.equal(await buttons(), '')
    await play(t, [2, 3]); assert.equal(await buttons(), 'again')
    await sleep(5000); assert.equal(await boardOf(t), 'oooxx....')
    await t.press('#again')
    assert.equal(await boardOf(t), '.........'); assert.equal(await buttons(), '')

    const stay = async (name, computer, before, last, act, board) => {
      const p = await open({ computer })
      await p.press('#start'); await play(p, before)
      await act(p, last); await p.settled(); await sleep(600)
      const l = await p.look()
      assert.equal(l.board, board, name); assert.equal(l.buttons, 'again', name)
      await p.close()
    }
    const hold = async (p, c) => { await p.page.focus(p.cell(c)); await repeatEnter(p, 1900); await p.page.keyboard.up('Enter') }
    await stay('Enter で勝って押し続ける', [4, 5], [1, 2], 3, hold, 'oooxx....')
    await stay('押し続けるあいだに負ける', [4, 5, 6], [1, 2], 9, hold, 'oo.xxx..o')
    for (const way of WAYS) await stay(`勝つマスを二度（${way}）`, [4, 5], [1, 2], 3, async (p, c) => { await p.press(p.cell(c), way); await p.press(p.cell(c), way) }, 'oooxx....')
    return '4つの状態のボタン、5秒待ち、押し続け2通り、二度押し4通り'
  },

  async A12() {
    const games = [won(true), lost(false), drawn(true), won(false)]
    const t = await open({ computer: games.flatMap((g) => g.computer) })
    const firsts = []
    for (const [n, g] of games.entries()) {
      await t.press(n ? '#again' : '#start')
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

  async A15() {
    const texts = new Set()
    for (const [width, height] of [[360, 640], [1280, 800]]) {
      const games = [won(true), lost(false), drawn(true)]
      const t = await open({ width, height, computer: games.flatMap((g) => g.computer) })
      const place = await t.box('#board')
      const same = async () => { assert.deepEqual(await t.box('#board'), place); texts.add((await t.look()).status) }
      await same()
      for (const [n, g] of games.entries()) {
        await t.press(n ? '#again' : '#start'); await same()
        for (const c of g.human) { await t.settled(); await same(); await t.press(t.cell(c)); await same() }
        await t.settled(); await same()
      }
      await t.close()
    }
    assert.deepEqual([...texts].sort(), ['はじめるを押してください', 'あなたの番です（あなたは ○）', 'コンピューターの番です', 'コンピューターが先に置きました。あなたの番です（あなたは ○）', 'あなたの勝ち', 'あなたの負け', '引き分け'].sort())
    return `7つの文、盤面の四角は同じ`
  },

  async A16() {
    const games = [won(true), lost(false)]
    const t = await open({ computer: [...games.flatMap((g) => g.computer)] })
    const at = () => t.page.evaluate(() => document.activeElement.id || document.activeElement.dataset.cell || '')
    const outlined = async (name) => {
      assert.ok(await t.page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }), `${name} の焦点`)
      await t.page.screenshot({ path: `${SHOTS}/A16-${name}.png` })
    }
    const go = async (want) => {
      for (let n = 0; n < 12 && (await at()) !== want; n++) {
        const back = Number(await at()) > Number(want)
        if (back) await t.page.keyboard.down('Shift')
        await t.page.keyboard.press('Tab')
        if (back) await t.page.keyboard.up('Shift')
      }
      assert.equal(await at(), want)
    }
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
    await c.clickOnly('#start'); await c.clickOnly(c.cell(1)); await c.clickOnly(c.cell(2)); await sleep(1500)
    assert.equal(await boardOf(c), 'o..x.....', 'コンピューターの番の click だけ')
    await c.clickOnly(c.cell(2)); await c.settled(); await c.clickOnly(c.cell(3)); await c.clickOnly('#again'); await c.settled()
    assert.equal(await boardOf(c), '........x')
    return 'キーボードだけで2ゲーム、読み上げの木、click だけ。焦点の画像は目で見る'
  },

  async A17() {
    for (const [width, height] of [[360, 640], [1280, 800]]) {
      const games = [won(true), lost(false)]
      const t = await open({ width, height, computer: games.flatMap((g) => g.computer) })
      const fits = async (name) => {
        const bad = await t.page.evaluate((points) => {
          const out = []
          const root = document.documentElement
          if (root.scrollWidth > innerWidth || root.scrollHeight > innerHeight) out.push('文書が画面を超える')
          for (const e of document.querySelectorAll('.cell, #start, #again, #status')) {
            if (e.hidden) continue
            const r = e.getBoundingClientRect()
            const label = e.id || e.dataset.cell
            if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${label} が画面の外`)
            if (e.id === 'status') { if (e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth) out.push('一行がはみ出す'); continue }
            if (r.width < 44 || r.height < 44) out.push(`${label} が小さい`)
            for (const [x, y] of points) if (document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)?.closest('button') !== e) out.push(`${label} に当たらない ${x},${y}`)
          }
          return out
        }, POINTS)
        assert.deepEqual(bad, [], `${width}×${height} ${name}`)
        await t.page.screenshot({ path: `${SHOTS}/A17-${width}-${name}.png` })
      }
      await fits('はじめる前')
      await t.press('#start'); await fits('遊ぶ人の番'); await play(t, games[0].human); await fits('終局後')
      await t.press('#again'); await fits('コンピューターの番'); await t.settled(); await fits('いちばん長い文')
      await play(t, games[1].human); await fits('負け')
      await t.close()
    }
    return '2つの大きさ×6場面'
  },

  async A18() {
    const games = [won(true), lost(false)]
    const t = await open()
    assert.equal(await t.page.evaluate(() => self.origin), 'null')
    await t.close()
    const p = await open({ computer: games.flatMap((g) => g.computer) })
    for (const [n, g] of games.entries()) { await p.press(n ? '#again' : '#start'); await play(p, g.human) }
    assert.equal((await p.look()).status, 'あなたの負け')
    assert.deepEqual(p.errors, [])
    return '2ゲーム、エラー0件'
  },

  async A19() {
    const games = [won(true), lost(false)]
    const t = await open({ computer: games.flatMap((g) => g.computer) })
    for (const [n, g] of games.entries()) { await t.press(n ? '#again' : '#start'); await play(t, g.human) }
    assert.deepEqual([...t.requests].sort(), ['', 'press.js', 'rules.js', 'style.css', 'ui.js'])
    assert.equal(await t.page.$$eval('input, textarea, [contenteditable]', (all) => all.length), 0)
    return `取りに行ったのは ${t.requests.map((r) => r || 'index.html').join('・')}`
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
  for (const t of pages.splice(0)) if (!t.page.isClosed()) await t.close()
}
await frame.close()
process.exit(failed ? 1 : 0)
