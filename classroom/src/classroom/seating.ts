// All positions refer to the centre of a desktop. Row 1 is closest to the board.
export const seating = {
  // Facing the board: single | three adjoining desks | three | single.
  columns: [-3.01, -1.34, -.64, .06, 1.26, 1.96, 2.66, 4.33],
  rows: 6,
  firstRowZ: -2.42,
  rowPitch: 1.06,
  deskWidth: 0.68,
  deskDepth: 0.46,
  deskHeight: 0.76,
  chairOffset: 0.42,
  fox: { row: 4, column: 1 },
  user: { row: 5, column: 1 }
} as const

export function seatPosition(row: number, column: number) {
  return { x: seating.columns[column-1], z: seating.firstRowZ + (row-1)*seating.rowPitch }
}

export const seats = Array.from({length: seating.rows}, (_,r) =>
  seating.columns.map((_,c) => ({row: r+1, column: c+1, ...seatPosition(r+1,c+1)}))
).flat()

export function chairPose(seat:typeof seats[number],index:number) {
  const fixed=seat.column===seating.user.column && (seat.row===seating.user.row || seat.row===seating.fox.row)
  return {
    x:seat.x + (fixed ? 0 : .016*Math.cos(index*1.8)),
    z:seat.z + seating.chairOffset + (fixed ? 0 : .034+.045*Math.sin(seat.row*5.1+seat.column)),
    yaw:fixed ? 0 : Math.sin(index*4.6)*.092
  }
}
