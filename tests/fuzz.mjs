// でたらめな重ね操作。別に書いた決まり（押し始めの場面と相手が同じ時だけ、1つ置ける）と、1操作ごとに比べる
//   node tests/fuzz.mjs 種 ミリ秒
import { launch, sleep } from './frame.mjs'
const [seed0, ms] = process.argv.slice(2).map(Number)
let s=seed0; const R=()=>{s=(s*1664525+1013904223)>>>0;return s/2**32}; const I=n=>Math.floor(R()*n)
const f=await launch(); const t=await f.open({}); await t.page.evaluate(()=>{window.n_=0;let b=[...document.querySelectorAll('.cell')].map(c=>c.dataset.mark||'.').join('')+document.getElementById('status').textContent;new MutationObserver(()=>{const x=[...document.querySelectorAll('.cell')].map(c=>c.dataset.mark||'.').join('')+document.getElementById('status').textContent;if(x!==b){b=x;n_++}}).observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true})})
const st=async()=>({...(await t.look()),n:await t.page.evaluate(()=>n_)})
const held={}; let ops=0,placed=0,carried=0,bad=[]
const O=b=>[...b].filter(m=>m==='o').length
const end=Date.now()+ms
while(Date.now()<end && bad.length<5){ ops++
 const way=['mouse','touch','Enter','Space'][I(4)], other=Object.keys(held).filter(w=>w!==way)
 const before=await st()
 if(!held[way]){ const over=/勝ち|負け|引き/.test(before.status), pre=/はじめる/.test(before.status)
  const target=(over||pre)&&R()<.6?(pre?'#start':'#again'):`[data-cell="${1+I(9)}"]`
  if(/Enter|Space/.test(way)&&(held.Enter||held.Space)) continue
  await t.ways[way].down(target); held[way]={target,n:before.n}
  await sleep(I(3)?I(60):I(700))
  const a=await st(); const legal=way==='Enter'&&held.Enter.n===before.n
  // Enter は押した時に click。ほかは押し始めでは置かれない
  if(O(a.board)>O(before.board)&&!legal) bad.push(`${way}の押し始めで置かれた ${before.board}→${a.board}`)
  if(O(a.board)>O(before.board)) placed++
 } else { const h=held[way]; delete held[way]; await t.ways[way].up(); await sleep(way==='touch'?60:40)
  const a=await st(); const same=h.n===before.n
  if(!same) carried++
  if(O(a.board)>O(before.board)){ placed++; if(!same) bad.push(`${way} 場面が変わったあとの離しで置かれた ${before.board}→${a.board} (${h.n}→${before.n})`)
   const i=[...a.board].findIndex((m,k)=>m==='o'&&before.board[k]!=='o'); if(h.target!==`[data-cell="${i+1}"]`) bad.push(`${way} 別のマスに置かれた`) }
  if(/はじめる|もう一度/.test(h.target)===false&&O(a.board)-O(before.board)>1) bad.push('2つ置かれた') }
}
console.log(JSON.stringify({seed:seed0,ops,placed,carried,errors:t.errors,bad})); await f.close(); process.exit(bad.length || t.errors.length ? 1 : 0)
