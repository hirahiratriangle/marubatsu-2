// 押したまま窓を離れ、戻ってから離す操作を、枠の画面で確かめる（#1 A4・A11、B2）。手で流す
//   node tests/edges.mjs
import assert from 'node:assert/strict'
import { launch, sleep } from './frame.mjs'

const f = await launch()
const pressed = (t, value) => t.page.$eval(t.option(value), (e) => e.getAttribute('aria-pressed') === 'true')
const play = async (t, cells) => { for (const c of cells) { await t.settled(); await t.press(t.cell(c)) } }

const checks = {
  // 押したまま別の画面へ移り、戻ってから離す
  async 窓を離れる() {
    const away = async (t, ms) => {
      await t.page.evaluate(() => { window.left_ = 0; addEventListener('blur', () => window.left_++); addEventListener('visibilitychange', () => window.left_++) })
      const other = await f.open({})
      await other.page.bringToFront(); await sleep(ms); await t.page.bringToFront()
      assert.ok(await t.page.evaluate(() => window.left_) > 0, '窓を離れていない')
      return other
    }
    for (const way of ['Enter', 'Space', 'mouse']) {
      // コンピューターの番に、空きマスを押し始める
      const a = await f.open({ computer: [9, 8] })
      await a.choose(['weak']); await a.press('#start'); await a.press(a.cell(1))
      await a.ways[way].down(a.cell(5))
      assert.match((await a.look()).status, /コンピューターの番/)
      const x = await away(a, 1500); await a.settled(); await a.ways[way].up(); await sleep(700)
      assert.equal((await a.look()).board, 'o.......x', `マス（${way}）`)
      await a.press(a.cell(5), way)
      assert.equal((await a.look()).board, 'o...o...x', `マスを押し直す（${way}）`)
      await a.close(); await x.close()
      // コンピューターの番に、選ぶ所を押し始め、離れているあいだに終局する
      const b = await f.open({ computer: [4, 5, 6] })
      await b.choose(['weak']); await b.press('#start'); await play(b, [1, 2, 9])
      await b.ways[way].down(b.option('x'))
      assert.match((await b.look()).status, /コンピューターの番/)
      const y = await away(b, 1500); await b.settled()
      assert.equal((await b.look()).status, 'あなたの負け')
      await b.ways[way].up(); await sleep(300)
      assert.equal(await pressed(b, 'x'), false, `選ぶ所（${way}）`)
      await b.press(b.option('x'), way)
      assert.ok(await pressed(b, 'x'), `選ぶ所を押し直す（${way}）`)
      assert.deepEqual([...a.errors, ...b.errors], [])
      await b.close(); await y.close()
    }
    return 'Enter・スペース・マウスで、マスと選ぶ所'
  },
}

let failed = 0
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks)) {
  try { console.log(`通った ${name}：${await checks[name]()}`) } catch (error) { failed++; console.log(`落ちた ${name}：${error.message}`) }
}
await f.close()
process.exit(failed ? 1 : 0)
