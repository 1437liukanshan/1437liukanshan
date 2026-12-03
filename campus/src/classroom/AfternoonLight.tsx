import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { PMREMGenerator } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

// +X points away from the windows and -Z points toward the blackboard.
// A low sun behind the rear window casts the mullions across the rows.
export function AfternoonLight() {
  const { gl, scene, invalidate } = useThree()
  useEffect(()=>{
    const generator = new PMREMGenerator(gl)
    const roomLight = new RoomEnvironment()
    const reflection = generator.fromScene(roomLight, .04)
    const previous = scene.environment, strength = scene.environmentIntensity
    scene.environment = reflection.texture
    scene.environmentIntensity = .046
    roomLight.dispose()
    generator.dispose()
    invalidate()
    return ()=>{
      scene.environment = previous
      scene.environmentIntensity = strength
      reflection.dispose()
    }
  },[gl,scene,invalidate])
  return <>
    <color attach="background" args={['#ffdea9']}/>
    <fog attach="fog" args={['#dac7aa', 9, 52]}/>
    <hemisphereLight args={['#e7e6eb', '#ac8a76', 0.67]}/>
    <pointLight position={[-3.85, 2.35, -2.7]} color="#ffd6a3" intensity={8} decay={2}/>
    <pointLight position={[-3.85, 2.35, 2.7]} color="#ffe1af" intensity={8} decay={2}/>
    <pointLight position={[-1.3,.53,-2.5]} color="#eab68e" intensity={3.5} decay={2}/>
    <directionalLight position={[-12, 4.5, 6]} color="#ffc18e" intensity={4.15} castShadow shadow-radius={3.2}
      shadow-mapSize-width={2048} shadow-mapSize-height={2048}
      shadow-camera-left={-7.4} shadow-camera-right={7.4}
      shadow-camera-top={5} shadow-camera-bottom={-5}
      shadow-camera-near={1} shadow-camera-far={25}
      shadow-bias={-0.00012} shadow-normalBias={0.008}/>
  </>
}
