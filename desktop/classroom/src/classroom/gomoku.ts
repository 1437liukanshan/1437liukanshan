// Gomoku rules and AI for the classroom game.
// AI: @algorithm.ts/gomoku (MIT, Copyright (c) 2020-2023 guanghechen) — alpha-beta search
// over a shape score map. Vendored via npm dependency; see LICENSE in that package.
import { GomokuSolution } from '@algorithm.ts/gomoku'

export const gridSize=15
export type Mark={x:number,y:number,side:'player'|'kanshan'}
export type Turn='turning'|'player'|'writing'|'won'|'lost'|'draw'
export type Match={turn:Turn,marks:Mark[]}
export const freshMatch:Match={turn:'turning',marks:[]}
const axes=[[1,0],[0,1],[1,1],[1,-1]]

function lineLength(marks:Mark[],move:Mark){
  return Math.max(...axes.map(([dx,dy])=>{
    let count=1
    for(const sign of [-1,1]){
      let x=move.x+sign*dx,y=move.y+sign*dy
      while(marks.some(m=>m.x===x && m.y===y && m.side===move.side)){
        count++; x+=sign*dx; y+=sign*dy
      }
    }
    return count
  }))
}
function place(match:Match,move:Mark):Match{
  const marks=[...match.marks,move]
  if(lineLength(match.marks,move)>=5)return {marks,turn:move.side==='player'?'won':'lost'}
  if(marks.length===gridSize*gridSize)return {marks,turn:'draw'}
  return {marks,turn:move.side==='player'?'writing':'player'}
}

// Ask the open-source engine for Kanshan's reply. Player = 0, Kanshan = 1.
function engineMove(marks:Mark[]):Mark|undefined{
  try{
    const solution=new GomokuSolution({MAX_ROW:gridSize,MAX_COL:gridSize,MAX_ADJACENT:5,MAX_DISTANCE_OF_NEIGHBOR:2})
    solution.init(marks.map(m=>({r:m.y,c:m.x,p:m.side==='player'?0:1})))
    const [r,c]=solution.minimaxSearch(1)
    if(r>=0 && c>=0)return {x:c,y:r,side:'kanshan'}
  }catch{/* fall through to a safe legal move */}
  // Fallback: the empty spot closest to the centre.
  let best:Mark|undefined,bestDistance=Infinity
  for(let y=0;y<gridSize;y++)for(let x=0;x<gridSize;x++){
    if(marks.some(m=>m.x===x && m.y===y))continue
    const distance=Math.hypot(x-7,y-7)
    if(distance<bestDistance){bestDistance=distance;best={x,y,side:'kanshan'}}
  }
  return best
}

export type GameEvent={type:'reset'|'ready'|'reply'}|{type:'play',x:number,y:number}
export function playTurn(match:Match,event:GameEvent):Match{
  if(event.type==='reset')return freshMatch
  if(event.type==='ready')return match.turn==='turning'?{...match,turn:'player'}:match
  if(event.type==='play'){
    const {x,y}=event
    if(match.turn!=='player' || ![x,y].every(v=>Number.isInteger(v)&&v>=0&&v<gridSize) || match.marks.some(m=>m.x===x&&m.y===y))return match
    return place(match,{x,y,side:'player'})
  }
  if(match.turn!=='writing')return match
  const move=engineMove(match.marks)
  return move?place(match,move):{...match,turn:'draw'}
}
