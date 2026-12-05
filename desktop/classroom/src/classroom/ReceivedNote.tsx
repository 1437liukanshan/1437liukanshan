import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Euler, Group, Matrix4, Quaternion, Vector3 } from 'three'
import { FoldedNote } from './FoldedNote'

const deskSpot = new Vector3(-.171, .0005, .108)
const deskRotation = new Quaternion().setFromEuler(new Euler(0, -.17, 0))
export function ReceivedNote({ origin, taking, seated, onTakingChange, interactive, onNoteActive, reply, onWrite, throwing, onThrown }: {
  origin: Matrix4, taking: boolean, seated: boolean, onTakingChange: (active: boolean) => void,
  interactive: boolean, onNoteActive: (active: boolean) => void, reply: string, onWrite: () => void,
  throwing: number, onThrown: () => void
}) {
  const base = useRef<Group>(null), note = useRef<Group>(null)
  const start = useMemo(() => ({ position: new Vector3(), rotation: new Quaternion() }), [])
  const backTarget = useMemo(() => ({ position: new Vector3(), rotation: new Quaternion() }), [])
  const since = useRef(0)
  const returning = useRef(false), returnSince = useRef(0), lastThrow = useRef(0)
  const invalidate = useThree(state => state.invalidate)
  function settle() {
    note.current!.position.copy(deskSpot)
    note.current!.quaternion.copy(deskRotation)
  }
  useLayoutEffect(() => {
    if (taking && seated) {
      base.current!.updateWorldMatrix(true, false)
      const local = base.current!.matrixWorld.clone().invert().multiply(origin)
      local.decompose(start.position, start.rotation, new Vector3())
      note.current!.position.copy(start.position)
      note.current!.quaternion.copy(start.rotation)
      since.current = performance.now()
    } else {
      settle()
      if (taking) onTakingChange(false)
    }
    invalidate()
  }, [origin, taking, seated, start, onTakingChange, invalidate])
  // 扔回：从桌面沿反方向飞回刘看山手里，落地后由父组件清掉纸条
  useLayoutEffect(() => {
    if (!throwing || throwing === lastThrow.current) return
    lastThrow.current = throwing
    if (!note.current || !base.current) return
    base.current.updateWorldMatrix(true, false)
    const local = base.current.matrixWorld.clone().invert().multiply(origin)
    local.decompose(backTarget.position, backTarget.rotation, new Vector3())
    note.current.position.copy(deskSpot)
    note.current.quaternion.copy(deskRotation)
    returning.current = true
    returnSince.current = performance.now()
    invalidate()
  }, [throwing, origin, backTarget, invalidate])
  useFrame(() => {
    if (returning.current) {
      const t = Math.min(1, (performance.now() - returnSince.current) / 620)
      const sheet = note.current!
      sheet.position.lerpVectors(deskSpot, backTarget.position, t)
      sheet.position.y += .24 * 4 * t * (1 - t)
      sheet.quaternion.slerpQuaternions(deskRotation, backTarget.rotation, t * t * (3 - 2 * t))
      sheet.rotateZ(-.22 * Math.sin(2 * Math.PI * t))
      if (t >= 1) { returning.current = false; onThrown() }
      else invalidate()
      return
    }
    if (!taking || !seated) return
    const t = Math.min(1, (performance.now() - since.current) / 740)
    const sheet = note.current!
    sheet.position.lerpVectors(start.position, deskSpot, t)
    sheet.position.y += .21 * 4 * t * (1 - t)
    sheet.quaternion.slerpQuaternions(start.rotation, deskRotation, t * t * (3 - 2 * t))
    sheet.rotateZ(.17 * Math.sin(2 * Math.PI * t))
    if (t >= 1) { settle(); onTakingChange(false) }
    else invalidate()
  })
  return <group ref={base}>
    <group ref={note}><FoldedNote interactive={interactive} onActiveChange={onNoteActive} reply={reply} onWrite={onWrite}/></group>
  </group>
}
