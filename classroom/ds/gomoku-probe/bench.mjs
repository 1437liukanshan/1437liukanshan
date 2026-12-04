import { GomokuSolution } from '@algorithm.ts/gomoku'

const T = 15
function make(pieces) {
  const s = new GomokuSolution({ MAX_ROW: T, MAX_COL: T, MAX_ADJACENT: 5, MAX_DISTANCE_OF_NEIGHBOR: 2 })
  s.init(pieces.map(([r, c, p]) => ({ r, c, p })))
  return s
}
function run(name, pieces, next) {
  const t0 = performance.now()
  const [r, c] = make(pieces).minimaxSearch(next)
  const ms = performance.now() - t0
  console.log(name, '-> move (r,c)=', r, c, '  ', ms.toFixed(1), 'ms')
  return [r, c]
}

// A: Kanshan (1) has four in a row, must complete five.
run('A win   (1 has r7 c3-6)', [[7, 3, 1], [7, 4, 1], [7, 5, 1], [7, 6, 1], [8, 8, 0], [9, 9, 0]], 1)
// B: player (0) has four in a row, AI must block.
run('B block (0 has r7 c3-6)', [[7, 3, 0], [7, 4, 0], [7, 5, 0], [7, 6, 0], [8, 8, 1], [0, 0, 1]], 1)
// C: player open three, AI should block.
run('C block open three (0 r7 c4-6)', [[7, 4, 0], [7, 5, 0], [7, 6, 0], [8, 8, 1], [9, 9, 1], [1, 1, 0]], 1)
// D: split three (0 r7 c4,5,6 with gap? use r7 c4,c5,c7)
run('D block split three', [[7, 4, 0], [7, 5, 0], [7, 7, 0], [8, 8, 1], [9, 9, 1]], 1)
// E: mid-game speed
run('E midgame speed', [[7, 7, 0], [7, 8, 1], [8, 8, 0], [6, 6, 1], [8, 7, 0], [6, 7, 1], [9, 9, 0], [5, 5, 1], [9, 6, 0], [4, 4, 1]], 1)
// F: first move
run('F first move', [], 0)
