// 你画我猜核心逻辑回归：题库解析、抽题、判题、重播时间线与回合状态。
// 不需要浏览器和三维场景，直接跑 TypeScript 源文件。
//   npm run check:drawguess
import assert from 'node:assert/strict'
import { parseBank, parseQuestion, pickQuestion } from '../src/classroom/drawguess/bank.ts'
import { normalizeAnswer, judgeGuess } from '../src/classroom/drawguess/judge.ts'
import { planReplay, drawnSegments, REPLAY_OPTIONS } from '../src/classroom/drawguess/replay.ts'
import { applyDrawEvent } from '../src/classroom/drawguess/game.ts'
import { initialDrawState, RIGHT_LINES, WRONG_LINES, INVITE_LINES, EMPTY_TEXT } from '../src/classroom/drawguess/game.ts'

let passed = 0
let failed = 0
function check(name, fn) {
  try {
    fn()
    passed++
    console.log('PASS  ' + name)
  } catch (err) {
    failed++
    console.log('FAIL  ' + name + '\n      ' + err.message)
  }
}

const seq = values => { let index = 0; return () => values[index++ % values.length] }
const reduce = (state, event, random = Math.random) => applyDrawEvent(state, event, random)

function question(page, answer, accept = []) {
  return {
    id: 'q' + page,
    page,
    answer,
    accept,
    aspect: 1.6,
    createdAt: '2026-11-27T00:00:00.000Z',
    updatedAt: '2026-11-27T00:00:00.000Z',
    strokes: [{ startMs: 0, points: [[0.1, 0.1, 0], [0.2, 0.2, 16], [0.3, 0.3, 32]] }]
  }
}

/* ---------------- 判题 ---------------- */

check('标准答案完全匹配', () => assert.equal(judgeGuess('猫咪', question(1, '猫咪')), true))
check('忽略首尾空格与无关标点', () => {
  assert.equal(judgeGuess('  猫咪  ', question(1, '猫咪')), true)
  assert.equal(judgeGuess('猫咪。', question(1, '猫咪')), true)
  assert.equal(judgeGuess('猫、咪！', question(1, '猫咪')), true)
  assert.equal(judgeGuess('"猫咪"?', question(1, '猫咪')), true)
})
check('可接受答案也算对', () => assert.equal(judgeGuess('小猫', question(1, '猫咪', ['小猫', '咪咪'])), true))
check('英文忽略大小写与全角', () => {
  assert.equal(judgeGuess('Cat', question(1, 'cat')), true)
  assert.equal(judgeGuess('ＣＡＴ', question(1, 'cat')), true)
})
check('部分文字重合不算对', () => {
  assert.equal(judgeGuess('猫', question(1, '猫咪')), false)
  assert.equal(judgeGuess('猫咪咪', question(1, '猫咪')), false)
  assert.equal(judgeGuess('猫咪猫', question(1, '猫咪')), false)
})
check('空输入不算对', () => {
  assert.equal(judgeGuess('', question(1, '猫咪')), false)
  assert.equal(judgeGuess('   ', question(1, '猫咪')), false)
  assert.equal(judgeGuess('。', question(1, '猫咪')), false)
})
check('normalizeAnswer 去掉标点与空白', () => {
  assert.equal(normalizeAnswer(' 咖 啡。'), '咖啡')
  assert.equal(normalizeAnswer('Ice-Cream!'), 'icecream')
})

/* ---------------- 重播时间线 ---------------- */

check('短笔迹保持原始时长与顺序', () => {
  const plan = planReplay([{ startMs: 0, points: [[0, 0, 0], [0.5, 0.5, 16], [1, 1, 32]] }])
  assert.equal(plan.segments.length, 2)
  assert.equal(plan.durationMs, 32)
  assert.equal(plan.scale, 1)
  assert.deepEqual(plan.strokes[0].points.map(point => point[2]), [0, 16, 32])
  assert.deepEqual(plan.segments.map(segment => segment.endMs), [16, 32])
})

check('单点笔迹按墨点处理', () => {
  const plan = planReplay([{ startMs: 0, points: [[0.5, 0.5, 0]] }])
  assert.equal(plan.segments.length, 1)
  assert.equal(plan.segments[0].endMs, 0)
  assert.equal(plan.segments[0].x1, plan.segments[0].x2)
})

check('笔间长停顿被压缩', () => {
  const plan = planReplay([
    { startMs: 0, points: [[0, 0, 0], [0.1, 0.1, 16]] },
    { startMs: 60000, points: [[0.2, 0.2, 0], [0.3, 0.3, 16]] }
  ])
  const gap = plan.strokes[1].startMs - (plan.strokes[0].startMs + 16)
  assert.ok(gap <= REPLAY_OPTIONS.maxStrokeGap + 1, 'gap=' + gap)
  assert.ok(gap >= REPLAY_OPTIONS.minStrokeGap - 1, 'gap=' + gap)
  assert.ok(plan.durationMs < 1500, 'duration=' + plan.durationMs)
})

check('笔内长停顿被压缩', () => {
  const plan = planReplay([{ startMs: 0, points: [[0, 0, 0], [0.5, 0.5, 9000]] }])
  assert.ok(plan.durationMs <= REPLAY_OPTIONS.maxPointGap, 'duration=' + plan.durationMs)
})

check('超长画作整体加速到目标时长', () => {
  const strokes = []
  for (let index = 0; index < 40; index++) {
    strokes.push({ startMs: index * 3000, points: [[index / 40, 0.5, 0], [index / 40 + 0.01, 0.5, 700]] })
  }
  const plan = planReplay(strokes)
  assert.ok(plan.durationMs <= REPLAY_OPTIONS.targetDuration * 1.05, 'duration=' + plan.durationMs)
  assert.ok(plan.scale >= REPLAY_OPTIONS.minScale && plan.scale <= 1)
})

check('线段随时间顺序展开', () => {
  const plan = planReplay([{ startMs: 0, points: [[0, 0, 0], [0.1, 0.1, 40], [0.2, 0.2, 80], [0.3, 0.3, 120]] }])
  assert.equal(drawnSegments(plan, -1), 0)
  assert.equal(drawnSegments(plan, 39), 0)
  assert.equal(drawnSegments(plan, 40), 1)
  assert.equal(drawnSegments(plan, 79), 1)
  assert.equal(drawnSegments(plan, 80), 2)
  assert.equal(drawnSegments(plan, 120), 3)
  assert.equal(drawnSegments(plan, 99999), 3)
})

check('不会一次性显示完整图像', () => {
  const plan = planReplay([
    { startMs: 0, points: [[0, 0, 0], [0.2, 0.2, 200], [0.4, 0.4, 400]] },
    { startMs: 800, points: [[0.6, 0.6, 0], [0.8, 0.8, 200]] }
  ])
  assert.equal(drawnSegments(plan, 250), 2)
  assert.ok(drawnSegments(plan, 250) < plan.segments.length)
  assert.equal(drawnSegments(plan, 2000), plan.segments.length)
})

check('杂乱时间戳不会打乱线段顺序', () => {
  const plan = planReplay([
    { startMs: 500, points: [[0.1, 0.1, 0], [0.2, 0.2, -40], [0.3, 0.3, 10]] },
    { startMs: 0, points: [[0.4, 0.4, 0], [0.5, 0.5, 20]] }
  ])
  const times = plan.segments.map(segment => segment.endMs)
  for (let index = 1; index < times.length; index++) assert.ok(times[index] >= times[index - 1] - 1e-9, 'endMs 必须递增')
})

/* ---------------- 题库解析与抽题 ---------------- */

check('丢弃损坏题目并按页码排序', () => {
  const pages = parseBank({ version: 1, pages: [question(3, '树'), { page: 2, answer: '' }, question(1, '太阳'), null] })
  assert.equal(pages.length, 2)
  assert.deepEqual(pages.map(page => page.page), [1, 3])
})

check('越界坐标被过滤，题目仍可解析', () => {
  const parsed = parseQuestion({
    page: 1, answer: '云', accept: [],
    strokes: [{ startMs: 0, points: [[0.1, 0.1, 0], [2, 0.5, 10], [0.3, 0.3, 20]] }]
  })
  assert.ok(parsed)
  assert.equal(parsed.strokes[0].points.length, 2)
})

check('没有有效笔迹的题目被丢弃', () => {
  assert.equal(parseQuestion({ page: 1, answer: '云', strokes: [] }), null)
  assert.equal(parseQuestion({ page: 1, answer: '云', strokes: [{ startMs: 0, points: [] }] }), null)
})

check('抽题优先不重复，出完一轮后不立刻重复', () => {
  const pages = [question(1, '太阳'), question(2, '云'), question(3, '树')]
  const first = pickQuestion(pages, [], null, seq([0]))
  const second = pickQuestion(pages, first.used, first.question.id, seq([0]))
  const third = pickQuestion(pages, second.used, second.question.id, seq([0]))
  const fourth = pickQuestion(pages, third.used, third.question.id, seq([0]))
  assert.deepEqual([first.question.page, second.question.page, third.question.page], [1, 2, 3])
  assert.equal(fourth.roundDone, true)
  assert.notEqual(fourth.question.id, third.question.id)
  assert.deepEqual(fourth.used, [fourth.question.id])
})

/* ---------------- 回合状态 ---------------- */

const bank3 = [question(1, '太阳', ['日头']), question(2, '云'), question(3, '树')]

check('载入题库后开始第一题', () => {
  const state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  assert.equal(state.phase, 'drawing')
  assert.equal(state.current.answer, '太阳')
  assert.equal(state.used.length, 1)
  assert.equal(state.drawn, false)
  assert.equal(state.message.kind, 'invite')
  assert.ok(INVITE_LINES.includes(state.message.text))
})

check('空题库给出友好提示而不是报错', () => {
  const state = reduce(initialDrawState, { type: 'loaded', questions: [] })
  assert.equal(state.phase, 'empty')
  assert.equal(state.message.kind, 'empty')
  assert.equal(state.message.text, EMPTY_TEXT)
})

check('题库读取失败给出提示', () => {
  const state = reduce(initialDrawState, { type: 'failed', message: '题库读取失败（HTTP 404）' })
  assert.equal(state.phase, 'empty')
  assert.equal(state.message.kind, 'error')
})

check('猜错可以继续猜，台词不连续重复', () => {
  let state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  state = reduce(state, { type: 'guess', text: '月亮' }, seq([0]))
  assert.equal(state.phase, 'drawing')
  assert.equal(state.message.kind, 'wrong')
  const first = state.message.text
  state = reduce(state, { type: 'guess', text: '星星' }, seq([0]))
  assert.equal(state.phase, 'drawing')
  assert.notEqual(state.message.text, first)
  assert.ok(WRONG_LINES.includes(state.message.text))
})

check('猜对进入反馈状态', () => {
  let state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  state = reduce(state, { type: 'guess', text: ' 太阳。' }, seq([1]))
  assert.equal(state.phase, 'guessed')
  assert.equal(state.message.kind, 'right')
  assert.ok(RIGHT_LINES.includes(state.message.text))
  assert.equal(state.current.answer, '太阳')
})

check('猜对后不再接受提交', () => {
  let state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  state = reduce(state, { type: 'guess', text: '太阳' }, seq([0]))
  assert.equal(reduce(state, { type: 'guess', text: '太阳' }, seq([0])), state)
})

check('跳过题目显示答案', () => {
  let state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  state = reduce(state, { type: 'reveal' })
  assert.equal(state.phase, 'revealed')
  assert.equal(state.message.kind, 'answer')
  assert.ok(state.message.text.includes('太阳'))
})

check('下一题换题并重置播放', () => {
  let state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  state = reduce(state, { type: 'drawn' })
  const before = state.current.id
  state = reduce(state, { type: 'next' }, seq([0]))
  assert.notEqual(state.current.id, before)
  assert.equal(state.phase, 'drawing')
  assert.equal(state.drawn, false)
  assert.equal(state.replay, 2)
  assert.equal(state.used.length, 2)
})

check('重新播放只重置动画', () => {
  let state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  state = reduce(state, { type: 'drawn' })
  const after = reduce(state, { type: 'replay' })
  assert.equal(after.replay, 2)
  assert.equal(after.drawn, false)
  assert.equal(after.current.id, state.current.id)
  assert.equal(after.phase, 'drawing')
})

check('播完标记 drawn，且只标记一次', () => {
  let state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  state = reduce(state, { type: 'drawn' })
  assert.equal(state.drawn, true)
  assert.equal(reduce(state, { type: 'drawn' }), state)
})

check('退出后回到初始状态', () => {
  let state = reduce(initialDrawState, { type: 'loaded', questions: bank3 }, seq([0]))
  state = reduce(state, { type: 'quit' })
  assert.deepEqual(state, initialDrawState)
})

console.log(`\n${passed} 项通过` + (failed ? `，${failed} 项失败` : '，全部通过'))
if (failed) process.exitCode = 1
