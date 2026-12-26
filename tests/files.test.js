'use strict'
// app/ の中の文字の検査（A18・A19 の、画面の要らない部分）
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const APP = join(__dirname, '../app')
const names = readdirSync(APP, { recursive: true }).sort()
const text = names.map((name) => [name, readFileSync(join(APP, name), 'utf8')])

const none = (patterns) => {
  for (const [name, body] of text) for (const pattern of patterns) assert.doesNotMatch(body, pattern, `${name} に ${pattern}`)
}

test('app/ にあるのは、画面が読むファイルだけ', () => {
  const html = readFileSync(join(APP, 'index.html'), 'utf8')
  const used = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => u !== 'data:,')
  assert.deepEqual(names, ['index.html', ...used].sort())
})
test('A18 保存の仕組み・確認の窓・フォームの送信がない', () => none([
  /localStorage|sessionStorage|indexedDB|document\.cookie|\bcaches\b/, /\b(alert|confirm|prompt)\s*\(/, /<form|\.submit\(|requestSubmit/i]))
test('A19 外の URL・通信・ページの移動がない', () => none([
  /https?:|wss?:/i, /["'(][ \t]*\/\//, /@import|\bimport\b/, /\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|EventSource|RTCPeer/,
  /\blocation\b|window\.open|postMessage/, /\beval\b|new Function|innerHTML|insertAdjacentHTML/]))
test('A19 文字を入れる欄がない', () => {
  none([/<textarea/i, /contenteditable/i])
  for (const [name, body] of text) for (const [tag] of body.matchAll(/<input[^>]*>/gi)) assert.match(tag, /type="radio"/, `${name} の ${tag}`)
})
