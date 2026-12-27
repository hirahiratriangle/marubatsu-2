'use strict'
// まるばつゲームの決まり。画面には触らない。test.sh も、この同じファイルを読む。
// 盤面は長さ9の並び（左上から右下へ）。空きは null、印は 'o' か 'x'。
const Rules = (() => {
  // D2：横3・縦3・斜め2。画面の線（index.html の data-line）も、この順
  const LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ]

  const other = (mark) => (mark === 'o' ? 'x' : 'o')

  const emptyCells = (board) => [...board.keys()].filter((i) => board[i] === null)

  // D2・D3：そろった列（LINES の番号）、勝った印、終わったか
  const judge = (board) => {
    const lines = [...LINES.keys()].filter((n) => {
      const [a, b, c] = LINES[n]
      return board[a] !== null && board[a] === board[b] && board[a] === board[c]
    })
    const winner = lines.length ? board[LINES[lines[0]][0]] : null
    return { lines, winner, over: winner !== null || !board.includes(null) }
  }

  const put = (board, cell, mark) => board.with(cell, mark)

  // mark が置けば、mark の列がそろうマスの全部
  const finishing = (board, mark) => emptyCells(board).filter((i) => judge(put(board, i, mark)).winner === mark)

  // 双方が最善を尽くしたときの結果を、mark から見た 1（勝ち）・0（引き分け）・-1（負け）で返す。次に打つのは turn
  // 一度読んだ盤面は known に覚える。毎回終わりまで読むと、遅い CPU の1手目が1秒を超える（R3）。
  // known は1手ごとに作って捨てる。残すと、印や先手が変わった次のゲームで、同じ盤面の手番が逆になる
  const outcome = (board, mark, turn, known) => {
    const key = board.map((m) => m ?? '.').join('')
    if (!known.has(key)) known.set(key, readOutcome(board, mark, turn, known))
    return known.get(key)
  }
  const readOutcome = (board, mark, turn, known) => {
    const { over, winner } = judge(board)
    if (over) return winner === null ? 0 : winner === mark ? 1 : -1
    const results = emptyCells(board).map((i) => outcome(put(board, i, turn), mark, other(turn), known))
    return turn === mark ? Math.max(...results) : Math.min(...results)
  }

  // D7：結果がいちばん良くなる手の全部（手数の長さは見ない）
  const bestMoves = (board, mark) => {
    const cells = emptyCells(board)
    const known = new Map()
    const results = cells.map((i) => outcome(put(board, i, mark), mark, other(mark), known))
    return cells.filter((_, n) => results[n] === Math.max(...results))
  }

  // 先に当てはまるもの（空でない最初の並び）
  const firstOf = (...lists) => {
    for (const make of lists) {
      const cells = make()
      if (cells.length) return cells
    }
  }

  // コンピューターの打ってよいマス（番号順）。強さごとに、盤面と自分の印だけから決める
  const CANDIDATES = {
    weak: (board) => emptyCells(board), // D5
    // D6
    normal: (board, mark) => firstOf(
      () => finishing(board, mark),
      () => finishing(board, other(mark)),
      () => emptyCells(board),
    ),
    strong: (board, mark) => { // D7
      const wins = finishing(board, mark)
      if (wins.length) return wins
      const best = bestMoves(board, mark)
      return firstOf(
        () => finishing(board, other(mark)).filter((i) => best.includes(i)),
        () => best,
      )
    },
  }
  const candidates = (board, mark, level) => CANDIDATES[level](board, mark)

  // 乱数は、候補の数によらず、1手にちょうど1回使う
  const choose = (board, mark, level, random) => {
    const cells = candidates(board, mark, level)
    return cells[Math.floor(random() * cells.length)]
  }

  // ゲーム1つの記録。盤面・手番・勝敗は、ここから毎回計算する。
  // 先手は、前のゲームと入れ替わる（R4）
  const newGame = (previous, humanMark, level) => ({
    humanMark,
    level,
    humanFirst: previous ? !previous.humanFirst : true,
    moves: [],
  })

  const markOf = (game, who) => (who === 'human' ? game.humanMark : other(game.humanMark))

  const boardOf = (game) => {
    const first = markOf(game, game.humanFirst ? 'human' : 'computer')
    const board = Array(9).fill(null)
    game.moves.forEach((cell, n) => { board[cell] = n % 2 === 0 ? first : other(first) })
    return board
  }

  // 'human'・'computer'、終わっていれば null
  const turnOf = (game) => {
    if (judge(boardOf(game)).over) return null
    return (game.moves.length % 2 === 0) === game.humanFirst ? 'human' : 'computer'
  }

  // D4：終局したゲームだけを、そのゲームの印で数える
  const tally = (games) => {
    const score = { win: 0, loss: 0, draw: 0 }
    for (const game of games) {
      const { over, winner } = judge(boardOf(game))
      if (over) score[winner === null ? 'draw' : winner === game.humanMark ? 'win' : 'loss']++
    }
    return score
  }

  // who の番で、空いているマスのときだけ、1手進めたゲームを返す。ほかは同じゲームを返す
  const play = (game, who, cell) =>
    turnOf(game) === who && boardOf(game)[cell] === null
      ? { ...game, moves: [...game.moves, cell] }
      : game

  return { LINES, other, judge, candidates, choose, newGame, markOf, boardOf, turnOf, tally, play }
})()
