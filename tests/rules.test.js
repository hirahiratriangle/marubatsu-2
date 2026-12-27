'use strict'
// 画面の要らない条件（A2 の判定・A8〜A10）。app/rules.js を、画面と同じファイルのまま読む。
// 比べる相手は、D2・D3・D5〜D7 から、行と列の座標で別に書いた決まり
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')
vm.runInThisContext(readFileSync(join(__dirname, '../app/rules.js'), 'utf8'))
const Rules = vm.runInThisContext('Rules')

const row = (i) => Math.floor(i / 3)
const column = (i) => i % 3
const aligned = (cells) =>
  [row, column].some((of) => cells.every((i) => of(i) === of(cells[0]))) ||
  cells.every((i) => row(i) === column(i)) || cells.every((i) => row(i) + column(i) === 2)
const TRIPLES = []
for (let a = 0; a < 9; a++) for (let b = a + 1; b < 9; b++) for (let c = b + 1; c < 9; c++) if (aligned([a, b, c])) TRIPLES.push([a, b, c])
const doneBy = (board, mark) => TRIPLES.filter((cells) => cells.every((i) => board[i] === mark))
const count = (board, mark) => board.filter((m) => m === mark).length

// 3^9 通りから、first が先手で到達できる盤面だけを残す
const reachable = (board, first) => {
  const second = first === 'o' ? 'x' : 'o'
  const lead = count(board, first) - count(board, second)
  const [won, lost] = [doneBy(board, first).length > 0, doneBy(board, second).length > 0]
  return (lead === 1 && !lost) || (lead === 0 && !won)
}
const ALL = Array.from({ length: 3 ** 9 }, (_, n) => Array.from({ length: 9 }, (_, i) => [null, 'o', 'x'][Math.floor(n / 3 ** i) % 3]))
const BOARDS = ALL.filter((board) => reachable(board, 'o') || reachable(board, 'x'))
const finished = (board) => doneBy(board, 'o').length > 0 || doneBy(board, 'x').length > 0 || !board.includes(null)
// コンピューターの番になりうる（盤面, コンピューターの印）
const TURNS = BOARDS.filter((board) => !finished(board)).flatMap((board) => ['o', 'x'].flatMap((mark) => {
  const lead = count(board, mark === 'o' ? 'x' : 'o') - count(board, mark)
  return lead === 0 || lead === 1 ? [[board, mark]] : []
}))

test('A2 到達できる全部の盤面で、勝った印・そろった列・終局が決まりと同じ', () => {
  assert.equal(TRIPLES.length, 8)
  assert.equal(BOARDS.length, 8533)
  for (const board of BOARDS) {
    const { lines, winner, over } = Rules.judge(board)
    const [o, x] = [doneBy(board, 'o'), doneBy(board, 'x')]
    assert.equal(winner, o.length ? 'o' : x.length ? 'x' : null)
    assert.equal(over, finished(board))
    assert.deepEqual(lines.map((n) => [...Rules.LINES[n]].sort().join('')).sort(), [...o, ...x].map((c) => c.join('')).sort())
  }
})

const enemy = (mark) => (mark === 'o' ? 'x' : 'o')
const placed = (board, cell, mark) => board.map((m, i) => (i === cell ? mark : m))
const emptyOf = (board) => [...board.keys()].filter((i) => board[i] === null)
// mark が次に置けば、mark の列がそろうマス
const completing = (board, mark) => emptyOf(board).filter((i) => doneBy(placed(board, i, mark), mark).length > 0)
// D7：turn が次に打ち、双方が最善を尽くしたときの、turn から見た結果（1 勝ち・0 引き分け・-1 負け）
const values = new Map()
const valueFor = (board, turn) => {
  const key = board.map((m) => m ?? '.').join('') + turn
  if (!values.has(key)) {
    values.set(key, doneBy(board, enemy(turn)).length ? -1
      : !board.includes(null) ? 0
      : Math.max(...emptyOf(board).map((i) => -valueFor(placed(board, i, turn), enemy(turn)))))
  }
  return values.get(key)
}
const best = (board, mark) => emptyOf(board).filter((i) => -valueFor(placed(board, i, mark), enemy(mark)) === valueFor(board, mark))
const first = (...lists) => lists.find((cells) => cells.length > 0)
const ALLOWED = {
  weak: (board) => emptyOf(board), // D5
  normal: (board, mark) => first(completing(board, mark), completing(board, enemy(mark)), emptyOf(board)), // D6
  strong: (board, mark) => first( // D7
    completing(board, mark), completing(board, enemy(mark)).filter((i) => best(board, mark).includes(i)), best(board, mark)),
}

// 乱数を細かく動かして、実際に選ばれるマスの集まりを見る。候補は1〜9個なので、どの分け方の真ん中も入れる
const RANDOMS = [0, 1 - 2 ** -53, ...Array.from({ length: 9 }, (_, k) => Array.from({ length: k + 1 }, (_, n) => (n + 0.5) / (k + 1))).flat()]
const chosenBy = (board, mark, level) => {
  let calls = 0
  const cells = new Set(RANDOMS.map((r) => Rules.choose(board, mark, level, () => { calls++; return r })))
  assert.equal(calls, RANDOMS.length, '乱数は1手に1回')
  return [...cells].sort()
}
for (const [id, level, name] of [['A8', 'weak', 'よわい'], ['A9', 'normal', 'ふつう'], ['A10', 'strong', 'つよい']]) {
  test(`${id} ${name}は、打ってよいマスの全部に打ち、ほかには打たない`, () => {
    assert.equal(TURNS.length, 9040)
    for (const [board, mark] of TURNS) assert.deepEqual(chosenBy(board, mark, level), ALLOWED[level](board, mark), `${mark} ${board.map((m) => m ?? '.').join('')}`)
  })
}

// 遊ぶ人の全部の手と、コンピューターの打ちうる手の全部をたどり、遊ぶ人が勝つ手順を数える
const humanWins = (mark, humanFirst, level) => {
  const known = new Map()
  const walk = (game) => {
    const board = Rules.boardOf(game)
    const key = board.map((m) => m ?? '.').join('')
    if (known.has(key)) return known.get(key)
    const turn = Rules.turnOf(game)
    let wins
    if (turn === null) wins = doneBy(board, mark).length ? 1 : 0
    else {
      const cells = turn === 'human' ? emptyOf(board) : chosenBy(board, enemy(mark), level)
      wins = cells.reduce((sum, cell) => sum + walk(Rules.play(game, turn, cell)), 0)
    }
    known.set(key, wins)
    return wins
  }
  return walk({ ...Rules.newGame(undefined, mark, level), humanFirst })
}
for (const [id, level, name, possible] of [['A9', 'normal', 'ふつうには、勝つ手順がある', true], ['A10', 'strong', 'つよいには、勝つ手順がない', false]]) {
  test(`${id} ${name}（どちらの印・どちらの先手でも）`, () => {
    for (const mark of ['o', 'x']) for (const humanFirst of [true, false]) {
      const wins = humanWins(mark, humanFirst, level)
      assert.equal(wins > 0, possible, `遊ぶ人が ${mark}・${humanFirst ? '先手' : '後手'}：${wins}通り`)
    }
  })
}

test('A13 成績は、終局したゲームだけを、そのゲームの遊ぶ人の印から見て1つずつ数える', () => {
  const kinds = { win: 0, loss: 0, draw: 0 }
  const games = []
  for (const mark of ['o', 'x']) for (const humanFirst of [true, false]) {
    const seen = new Set()
    const walk = (game) => {
      const board = Rules.boardOf(game)
      const key = board.join()
      if (seen.has(key)) return
      seen.add(key)
      const expected = { win: 0, loss: 0, draw: 0 }
      if (finished(board)) {
        const kind = doneBy(board, mark).length ? 'win' : doneBy(board, enemy(mark)).length ? 'loss' : 'draw'
        expected[kind]++
        kinds[kind]++
        games.push(game)
      }
      assert.deepEqual(Rules.tally([game]), expected)
      if (!finished(board)) for (const i of emptyOf(board)) walk(Rules.play(game, Rules.turnOf(game), i))
    }
    walk({ ...Rules.newGame(undefined, mark, 'weak'), humanFirst })
  }
  assert.ok(Object.values(kinds).every((n) => n > 0))
  // 印の違うゲームを混ぜて並べても、終わっていないゲームが最後にあっても、足し合わせになる
  assert.deepEqual(Rules.tally([...games, Rules.newGame(games.at(-1), 'o', 'strong')]), kinds)
})

test('自分の番の空きマスのほかには、1手も進まない。先手はゲームごとに入れ替わる', () => {
  for (const mark of ['o', 'x']) {
    let previous
    for (const first of ['human', 'computer', 'human']) {
      const start = Rules.newGame(previous, mark, 'weak')
      assert.equal(Rules.turnOf(start), first)
      const seen = new Set()
      const walk = (game) => {
        const board = Rules.boardOf(game)
        const key = board.map((m) => m ?? '.').join('')
        if (seen.has(key)) return
        seen.add(key)
        const turn = Rules.turnOf(game)
        assert.equal(turn === null, finished(board))
        for (const who of ['human', 'computer']) for (let i = 0; i < 9; i++) {
          const next = Rules.play(game, who, i)
          if (who !== turn || board[i] !== null) { assert.equal(next, game); continue }
          const expected = [...board]
          expected[i] = (who === 'human') === (mark === 'o') ? 'o' : 'x'
          assert.deepEqual(Rules.boardOf(next), expected)
          walk(next)
        }
      }
      walk(start)
      previous = start
    }
  }
})
