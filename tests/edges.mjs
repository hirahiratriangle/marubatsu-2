// 端と角・残り1マス・焦点を戻さない二度押し・窓を離れる・二本指を、枠の画面で確かめる。手で流す（名前を渡すと、それだけ流す）
//   node tests/edges.mjs [もう一度の端 …]
import assert from 'node:assert/strict'
import { launch, sleep } from './frame.mjs'
const f = await launch()
const P = { 中央: [.5,.5], 左上: [.04,.04], 右上: [.96,.04], 左下: [.04,.96], 右下: [.96,.96] }
const S = { human: [1,2,3], computer: [4,5] }
let failed = 0
const run = async (name, fn) => { const b=Date.now(); try { console.log(`通った ${name}：${await fn()} (${Date.now()-b}ms)`) } catch (e) { failed++; console.log(`落ちた ${name}：${String(e.message).split('\n').slice(0,12).join(' / ')}`) } }
const only = process.argv.slice(2)
const T = {
 async 端の指とキー() { let n=0
  for (const [w,h] of [[360,640],[1280,800]]) for (const way of ['touch','Enter','Space','mouse']) for (const [pn,p] of Object.entries(P)) {
   if (/Enter|Space/.test(way) && pn!=='中央') continue
   if (way==='mouse' && w===360) continue
   for (let c=1;c<=9;c++) { const o=c===9?1:9
    const t=await f.open({width:w,height:h,computer:[o]}); await t.press('#start',way,p); assert.equal((await t.look()).buttons,'',`${way} ${pn} はじめる`)
    await t.press(t.cell(c),way,p); const l=await t.look()
    assert.equal(l.board,[...'.........'].map((m,i)=>i===c-1?'o':m).join(''),`${w} ${way} ${pn} マス${c}`); assert.match(l.status,/コンピューターの番/)
    await t.until(()=>/あなたの番/.test(document.getElementById('status').textContent)); assert.equal((await t.look()).board,[...'.........'].map((m,i)=>i===c-1?'o':i===o-1?'x':m).join('')); n++; await t.close() } }
  return `${n}通り` },
 async もう一度の端() { let n=0
  for (const way of ['mouse','touch']) for (const [pn,p] of Object.entries(P)) { const t=await f.open({computer:[4,5,9]}); await t.press('#start'); for (const c of S.human){await t.settled();await t.press(t.cell(c))}
   assert.equal((await t.look()).status,'あなたの勝ち'); await t.press('#again',way,p); assert.equal((await t.look()).board,'.........',way+pn); await t.settled(); assert.equal((await t.look()).board,'........x'); n++; await t.close() }
  return `${n}通り` },
 async 何も起きないの端() { let n=0
  for (const way of ['mouse','touch']) for (const [pn,p] of Object.entries(P)) { const t=await f.open({computer:[4,5]}); const no=async(c,b,s)=>{const k=await t.look();await t.press(t.cell(c),way,p);const l=await t.look();assert.equal(l.board,k.board,`${way}${pn}${s}${c}`);assert.equal(l.status,k.status);n++}
   for(let c=1;c<=9;c++) await no(c,0,'前')
   await t.press('#start'); await t.press(t.cell(1)); await no(1,0,'相手'); await no(9,0,'相手'); await t.settled(); await sleep(700); assert.equal((await t.look()).board,'o..x.....')
   await no(1,0,'自分'); await no(4,0,'自分'); await t.press(t.cell(2)); await t.settled(); await t.press(t.cell(3)); for(let c=1;c<=9;c++) await no(c,0,'後'); await sleep(1200); assert.equal((await t.look()).board,'oooxx....'); await t.close() }
  return `${n}押し` },
 async A5_番と印を見てから() { // 引き分けの手順：o1 x2 o3 x5 o8 x4 o6 x9 o7 -> 
  const H=[1,3,8,6,7], C=[2,5,4,9]; const t=await f.open({computer:[...C]}); await t.press('#start'); const seen=[]
  for (const [i,c] of H.entries()) { await t.settled(); const b=await t.look(); assert.match(b.status,/あなたの番/); assert.equal([...b.board].filter(m=>m!=='.').length,i*2)
   await sleep(5000); assert.deepEqual(await t.look(),b); seen.push(9-i*2); await t.press(t.cell(c)); assert.equal((await t.look()).board[c-1],'o') }
  const e=await t.look(); assert.equal(e.status,'引き分け'); return `残り${seen.join('・')}マスの番で5秒ずつ。最後は${e.status}` },
 async A7_焦点を戻さない二度() { let r=[]
  for (const way of ['Enter','Space']) { const t=await f.open({computer:[4,5]}); await t.press('#start'); for(const c of [1,2]){await t.settled();await t.press(t.cell(c))} await t.settled(); await t.page.focus(t.cell(3)); await t.page.keyboard.press(way); await t.page.keyboard.press(way); await t.page.keyboard.press(way); await sleep(1000); const l=await t.look(); assert.equal(l.board,'oooxx....'); assert.equal(l.buttons,'again'); r.push(way+' 焦点'+l.focus); await t.close() }
  return r.join() },
 async 窓を離れる() { const r=[]
  for (const way of ['Enter','Space','mouse']) { const t=await f.open({computer:[9,8]}); await t.press('#start'); await t.press(t.cell(1)); await t.ways[way].down(t.cell(5)); const o=await f.open({}); await o.page.bringToFront(); await sleep(800); await t.page.bringToFront(); await t.settled(); await t.ways[way].up(); await sleep(700); const l=await t.look(); assert.equal(l.board,'o.......x',way); await t.press(t.cell(5),way); assert.equal((await t.look()).board,'o...o...x',way+'押し直し'); r.push(way); await t.close(); await o.close() }
  return r.join() },
 async 二本指() { const t=await f.open({computer:[9,8]}); await t.press('#start'); const a=await t.point(t.cell(1)), b=await t.point(t.cell(5)); const s=(type,p)=>t.cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p})
  const A={...a,id:1},B={...b,id:2}
  await s('touchStart',[A]); await s('touchStart',[A,B]); await sleep(30); await s('touchEnd',[A]); await s('touchEnd',[]); await sleep(60); const l=(await t.look()).board; assert.ok([...l].filter(m=>m==='o').length<=1,l)
  await sleep(1200); const m=(await t.look()).board; assert.ok([...m].filter(x=>x==='o').length<=1,m)
  await t.settled(); const free=m[4]==='.'?5:2; await t.press(t.cell(free),'touch'); const n=(await t.look()).board; assert.equal(n[free-1],'o',`そのあと1本指で置けない ${m}→${n}`)
  return `二本同時：${l} → 1.2秒後 ${m} → 1本指で${free}：${n}` },
}
for (const k of only.length?only:Object.keys(T)) await run(k,T[k])
await f.close(); process.exit(failed ? 1 : 0)
