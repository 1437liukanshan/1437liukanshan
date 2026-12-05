import { blankPage, setText, PAGE_CHARS } from './diarytest/store.js'

function chk(label, p) {
  const ok = p.stamps.length === p.text.length
  console.log(label, JSON.stringify(p.text), 'stamps', p.stamps.length, ok ? 'OK' : 'MISMATCH')
  if (!ok) process.exitCode = 1
}
let p = blankPage()
chk('empty', p)
p = setText(p, 'abc'); chk('append abc', p)
p = setText(p, 'abcdef'); chk('append def', p)
p = setText(p, 'abef'); chk('delete cd', p)
p = setText(p, 'abXYef'); chk('insert XY', p)
p = setText(p, 'abXYe'); chk('delete f', p)
p = setText(p, 'x'.repeat(PAGE_CHARS + 40)); chk('over cap', p)
console.log('cap length', p.text.length, 'capacity', PAGE_CHARS)

// fade opacity for a char stamped now, delay 3s
const delay = 3000, stamp = Date.now()
for (const age of [0, 1500, 3000, 3200, 3700, 5000]) {
  const op = age <= delay ? 1 : Math.max(0, 1 - (age - delay) / 700)
  console.log('age', age, '-> opacity', op.toFixed(2))
}
