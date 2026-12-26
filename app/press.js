'use strict'
// 操作の見張り（B1・B2）。押し始めた時の場面と、click が届いた時の場面が違えば、その click を捨てる。
// serial() は、場面が変わるたびに変わる値を返す関数。
const watchPresses = (serial) => {
  const pointers = new Map() // 指・マウス：pointerId → 押し始め
  const keys = new Map() // Enter・スペース：code → 押し始め

  const controlOf = (event) => event.target.closest?.('button, label, input') ?? null
  const pressOf = (event) => ({ serial: serial(), control: controlOf(event) })
  const forget = (map, id, delay) => {
    const press = map.get(id)
    setTimeout(() => { if (map.get(id) === press) map.delete(id) }, delay)
  }
  const on = (type, listener) => document.addEventListener(type, listener, true)

  on('pointerdown', (event) => pointers.set(event.pointerId, pressOf(event)))
  on('pointercancel', (event) => pointers.delete(event.pointerId))
  // 指の click は、離したあとの setTimeout(0) より後に届く。click が来ない押し（外で離すなど）だけを、ここで忘れる
  on('pointerup', (event) => forget(pointers, event.pointerId, 1000))

  on('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (!event.repeat) keys.set(event.code, pressOf(event))
    // 押し始めを見ていない繰り返し（押したまま窓を離れて戻ったなど）は、受けない押し始めとする
    else if (!keys.has(event.code)) keys.set(event.code, { serial: null, control: null })
  })
  // スペースの click は、keyup の処理のあとに届く
  on('keyup', (event) => forget(keys, event.code, 0))
  window.addEventListener('blur', () => keys.clear())

  on('click', (event) => {
    let presses
    if (event.detail > 0) {
      const own = pointers.get(event.pointerId)
      presses = own ? [own] : [...pointers.values()]
      if (own) pointers.delete(event.pointerId)
      else pointers.clear()
    } else {
      presses = [...keys.values()]
    }
    // 覚えがなければ、click だけの操作（読み上げソフトなど）として、今の場面で決める
    const now = pressOf(event)
    if (presses.every((p) => p.serial === now.serial && p.control === now.control)) return
    event.preventDefault()
    event.stopImmediatePropagation()
  })
}
