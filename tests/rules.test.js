'use strict'
// 画面の要らない条件（A2 の判定・A8）。app/rules.js を、画面と同じファイルのまま読む。
// 比べる相手は、D2・D3・D5 から、行と列の座標で別に書いた決まり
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

test('A8 よわいは、空いているマスの全部に打ち、ほかには打たない', () => {
  assert.equal(TURNS.length, 9040)
  for (const [board, mark] of TURNS) {
    const empty = [...board.keys()].filter((i) => board[i] === null)
    let calls = 0
    const chosen = empty.map((_, n) => Rules.choose(board, mark, 'weak', () => { calls++; return (n + 0.5) / empty.length }))
    assert.equal(calls, empty.length, '乱数は1手に1回')
    assert.deepEqual([...new Set(chosen)].sort(), empty)
    for (const edge of [0, 1 - 2 ** -53]) assert.ok(empty.includes(Rules.choose(board, mark, 'weak', () => edge)))
  }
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
