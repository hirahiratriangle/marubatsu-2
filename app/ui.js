'use strict'
;(() => {
  const COMPUTER_WAIT = 500 // R3：0.3秒以上1秒以内
  const SIGN = { o: '○', x: '×' }

  const status = document.getElementById('status')
  const board = document.getElementById('board')
  const cells = [...board.querySelectorAll('.cell')]
  const lines = [...board.querySelectorAll('[data-line]')]
  const start = document.getElementById('start')
  const again = document.getElementById('again')
  const options = [...document.querySelectorAll('.option')].map((button) => ({
    button,
    part: button.dataset.chooseMark ? { mark: button.dataset.chooseMark } : { level: button.dataset.chooseLevel },
  }))

  // 状態はこれだけ。いまのゲームは最後の1つで、画面に出すものは、すべてここから計算する
  let games = []
  // 次のゲームの印と強さ。始める時に、ゲームへ写す。画面の表示は、ここから描くだけで、読み戻さない
  let choice = { mark: 'o', level: 'normal' }
  const current = () => games.at(-1)
  const serial = () => `${games.length}-${current()?.moves.length ?? 0}`

  // 選べるのは、はじめる前と終局後だけ（R5）
  const canChoose = () => !current() || Rules.turnOf(current()) === null
  const isChosen = (part) => Object.entries(part).every(([name, value]) => choice[name] === value)

  const messageOf = (game) => {
    if (!game) return 'はじめるを押してください'
    const { over, winner } = Rules.judge(Rules.boardOf(game))
    if (over) {
      if (winner === null) return '引き分け'
      return winner === game.humanMark ? 'あなたの勝ち' : 'あなたの負け'
    }
    if (Rules.turnOf(game) === 'computer') return 'コンピューターの番です'
    const computerWasFirst = !game.humanFirst && game.moves.length === 1
    return `${computerWasFirst ? 'コンピューターが先に置きました。' : ''}あなたの番です（あなたは ${SIGN[game.humanMark]}）`
  }

  // 成績は、終局したゲームを、そのゲームの印で数える（D4）
  const resultOf = (game) => {
    const { over, winner } = Rules.judge(Rules.boardOf(game))
    if (!over) return null
    if (winner === null) return 'draw'
    return winner === game.humanMark ? 'win' : 'loss'
  }

  const render = () => {
    const game = current()
    const marks = game ? Rules.boardOf(game) : Array(9).fill(null)
    const { over, lines: done } = Rules.judge(marks)
    const humanTurn = game !== undefined && Rules.turnOf(game) === 'human'

    cells.forEach((cell, i) => {
      const mark = marks[i]
      cell.dataset.mark = mark ?? ''
      cell.setAttribute('aria-label', `${Math.floor(i / 3) + 1}行${(i % 3) + 1}列 ${mark ? SIGN[mark] : '空き'}`)
      cell.setAttribute('aria-disabled', String(!(humanTurn && mark === null)))
      cell.classList.toggle('won', done.some((n) => Rules.LINES[n].includes(i)))
    })
    lines.forEach((line, n) => line.classList.toggle('shown', done.includes(n)))
    start.hidden = game !== undefined
    again.hidden = !over
    // 同じ文を書き直すと、読み上げがもう一度知らせるおそれがあるので、変わった時だけ書く。文ごとに折れないかたまりにする（A15）
    const message = messageOf(game)
    if (status.textContent !== message) {
      status.replaceChildren(...message.split(/(?<=。)/).map((text) => Object.assign(document.createElement('span'), { textContent: text })))
    }
    for (const { button, part } of options) {
      button.setAttribute('aria-pressed', String(isChosen(part)))
      button.setAttribute('aria-disabled', String(!canChoose()))
    }
    const results = games.map(resultOf)
    for (const [id, result] of [['wins', 'win'], ['losses', 'loss'], ['draws', 'draw']]) {
      document.getElementById(id).textContent = results.filter((r) => r === result).length
    }
  }

  const update = (game, isNew) => {
    if (game === current()) return
    games = isNew ? [...games, game] : [...games.slice(0, -1), game]
    render()
    if (Rules.turnOf(game) === 'computer') waitForComputer()
  }

  const waitForComputer = () => {
    const reserved = serial()
    setTimeout(() => {
      if (serial() !== reserved) return
      const game = current()
      const mark = Rules.markOf(game, 'computer')
      const cell = Rules.choose(Rules.boardOf(game), mark, game.level, () => Math.random())
      update(Rules.play(game, 'computer', cell), false)
    }, COMPUTER_WAIT)
  }

  const startGame = () => {
    // 押したボタンが消える前に、焦点を盤面の入れ物へ移す。特定のマスへは移さない（B4、二度押し）
    board.focus({ preventScroll: true })
    update(Rules.newGame(current(), choice.mark, choice.level), true)
  }

  watchPresses(serial)
  cells.forEach((cell, i) => cell.addEventListener('click', () => {
    if (current()) update(Rules.play(current(), 'human', i), false)
  }))
  for (const { button, part } of options) {
    button.addEventListener('click', () => {
      if (!canChoose() || isChosen(part)) return
      choice = { ...choice, ...part }
      render()
    })
  }
  start.addEventListener('click', () => { if (!current()) startGame() })
  again.addEventListener('click', () => { if (current() && Rules.turnOf(current()) === null) startGame() })
  render()
})()
