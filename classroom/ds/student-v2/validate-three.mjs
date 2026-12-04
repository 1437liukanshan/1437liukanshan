// Validate the GLB loads in the exact loader ClassroomPeople uses (three + GLTFLoader),
// with minimal DOM stubs so texture creation does not throw in Node.
import { readFileSync } from 'node:fs'

// three.js references `self` (and friends) at module top level; provide them before import.
globalThis.self = globalThis
globalThis.window = globalThis
class FakeImage {
  constructor() { this.width = 0; this.height = 0 }
  set src(v) { this._src = v; this.width = 1024; this.height = 1024; if (this.onload) this.onload() }
  get src() { return this._src }
  decode() { return Promise.resolve() }
  close() {}
}
globalThis.Image = FakeImage
globalThis.document = { createElementNS: () => new FakeImage() }
if (typeof globalThis.createImageBitmap === 'undefined') globalThis.createImageBitmap = async () => ({ width: 1024, height: 1024, close() {} })

const THREE = await import('file:///C:/Users/12702/Documents/Codex/2026-11-24/github-git-git-gitignore-feature-classroom/outputs/classroom/node_modules/three/build/three.module.js')
const { GLTFLoader } = await import('file:///C:/Users/12702/Documents/Codex/2026-11-24/github-git-git-gitignore-feature-classroom/outputs/classroom/node_modules/three/examples/jsm/loaders/GLTFLoader.js')

const glbPath = process.argv[2]
const buf = readFileSync(glbPath)
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)

const loader = new GLTFLoader()
loader.parse(ab, '', gltf => {
  const scene = gltf.scene
  const figure = scene.children[0]
  console.log('scene children:', scene.children.length, '| child type:', figure.type, '| name:', figure.name)
  const geo = figure.geometry
  console.log('position:', geo.attributes.position.count, '| normal:', geo.attributes.normal.count, '| uv:', geo.attributes.uv.count, '| index:', geo.index.count, '| tris:', geo.index.count / 3)
  console.log('material is MeshStandardMaterial:', figure.material.isMeshStandardMaterial, '| has map:', !!(figure.material.map))
  const box = new THREE.Box3().setFromObject(scene)
  const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3())
  console.log('bounds size (m):', s.x.toFixed(3), s.y.toFixed(3), s.z.toFixed(3), '| center:', c.x.toFixed(3), c.y.toFixed(3), c.z.toFixed(3))
  console.log('RESULT: OK')
}, err => { console.log('RESULT: ERROR', err && (err.message || err)) })
