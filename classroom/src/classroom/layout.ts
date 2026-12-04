import { seatPosition, seating } from './seating'
// Metres. Looking at the board, +X is right and -Z is forward.
const leftX=-4.2, rightX=5.45
export const room = {
  leftX, rightX, centerX:(leftX+rightX)/2, width:rightX-leftX, depth: 10.2, height: 3.55, wall: 0.16,
  sill: 0.95, lintel: 3.03,
  windows: [[-4.54, -1.83], [-1.49, 1.24], [1.58, 4.32]],
  rearDoor: { start: 3.37, end: 4.77, height: 2.79 },
  frontDoor: { start:-4.70, end:-3.44, height:2.36 },
  corridorWindows:[[-2.98,-.38],[.10,2.83]],
  corridorWidth:2.35,
  board: { width: 5.72, height: 1.31, centerY: 1.72 }
} as const

const userSeat=seatPosition(seating.user.row,seating.user.column)
const eyeZ=userSeat.z+seating.chairOffset+0.09
const sampleDesk=seatPosition(1,6)
export const views = {
  studentSide: {eye:[sampleDesk.x+.90,1.20,sampleDesk.z-.54], aim:[sampleDesk.x,.90,sampleDesk.z+.27],fov:43},
  studentBack: {eye:[sampleDesk.x+.63,1.35,sampleDesk.z+1.27], aim:[sampleDesk.x,.89,sampleDesk.z+.29],fov:47},
  seated: { eye: [userSeat.x,1.19,eyeZ], aim: [userSeat.x+0.105,0.945,eyeZ-1.28], fov: 55 },
  doorway: { eye: [room.rightX-.07, 1.66, 4.52], aim: [-1.67, 0.74, -4.2], fov: 45 },
  corridor: { eye: [room.leftX+.43,1.99,.16], aim:[room.rightX,1.38,.05], fov:47 },
  hallway: { eye:[room.rightX+1.91,1.62,6.6], aim:[room.rightX+.38,1.38,-2.1], fov:58 },
  interior: { eye: [0.85, 1.61, 3.68], aim: [-0.58, 1.49, -4.4], fov: 62 },
  seating: { eye: [-0.96, 2.32, 3.55], aim: [-2.72, 0.78, 1.05], fov: 56 }
} as const
export type ViewName = keyof typeof views
