import { playTurn } from './compiled/gomoku.js'

const row = (side, xs, y) => xs.map(x => ({ x, y, side }))
function reply(marks) { return playTurn({ turn: 'writing', marks }, { type: 'reply' }) }

// 1) player has four in a row -> Kanshan must block one end
let m = reply(row('player', [3, 4, 5, 6], 7))
let last = m.marks.at(-1)
console.log('block player four  ->', JSON.stringify(last), '| turn:', m.turn, '| OK:', last.side === 'kanshan' && last.y === 7 && (last.x === 2 || last.x === 7))

// 2) Kanshan has four -> must complete five and win
m = reply(row('kanshan', [3, 4, 5, 6], 7))
last = m.marks.at(-1)
console.log('kanshan completes  ->', JSON.stringify(last), '| turn:', m.turn, '| OK:', m.turn === 'lost' && last.y === 7 && (last.x === 2 || last.x === 7))

// 3) player open three -> must block (or make a stronger threat)
m = reply(row('player', [4, 5, 6], 7))
last = m.marks.at(-1)
console.log('block open three   ->', JSON.stringify(last), '| turn:', m.turn)

// 4) full player flow: ready -> player -> writing -> reply -> player turn
let g = playTurn({ turn: 'turning', marks: [] }, { type: 'ready' })
console.log('after ready turn:', g.turn)
g = playTurn(g, { type: 'play', x: 7, y: 7 })
console.log('after player move turn:', g.turn, '| marks:', g.marks.length)
g = playTurn(g, { type: 'reply' })
console.log('after AI reply turn:', g.turn, '| marks:', g.marks.length, '| last:', JSON.stringify(g.marks.at(-1)))
