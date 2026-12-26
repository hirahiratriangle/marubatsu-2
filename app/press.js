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
    if (press) press.released = true
    setTimeout(() => { if (map.get(id) === press) map.delete(id) }, delay)
  }
  const on = (type, listener) => document.addEventListener(type, listener, true)

  // click になるのは主のボタン（button が 0）だけ。別のボタンを押したままだと、主のボタンの上げ下げは pointermove で届く
  on('pointerdown', (event) => { if (event.button === 0) pointers.set(event.pointerId, pressOf(event)) })
  on('pointermove', (event) => {
    if (event.button !== 0) return
    if (event.buttons & 1) {
      // まだ離していない覚えは、上書きしない（動かしただけでも button を 0 で届けるブラウザがあっても、押し始めがずれない）
      const held = pointers.get(event.pointerId)
      if (!held || held.released) pointers.set(event.pointerId, pressOf(event))
    } else forget(pointers, event.pointerId, 1000)
  })
  on('pointercancel', (event) => pointers.delete(event.pointerId))
  // 指の click は、離したあとの setTimeout(0) より後に届く。click が来ない押し（外で離すなど）だけを、ここで忘れる
  on('pointerup', (event) => forget(pointers, event.pointerId, 1000))

  on('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (!event.repeat) keys.set(event.code, pressOf(event))
    // 押し始めを見ていない繰り返し（押したまま窓を離れて戻ったなど）は、受けない押し始めとする
    else if (!keys.has(event.code)) keys.set(event.code, { serial: null, control: null })
  })
  on('keyup', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    // 押し始めを見ていない離しも同じ（Firefox は、窓を離れて戻ったあとの離しだけで click を出す）
    if (!keys.has(event.code)) keys.set(event.code, { serial: null, control: null })
    // スペースの click は、keyup の処理のあとに届く
    forget(keys, event.code, 0)
  })
  window.addEventListener('blur', () => keys.clear())

  on('click', (event) => {
    let presses
    if (event.detail > 0) {
      const own = pointers.get(event.pointerId)
      presses = own ? [own] : [...pointers.values()]
      if (own) pointers.delete(event.pointerId)
      // どの押しの click か分からない時は、離し終えた覚えだけを消す（押している途中の指の覚えは残す）
      else for (const [id, press] of pointers) if (press.released) pointers.delete(id)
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
