import { gameUrl } from '../../shared/game-path'
import {
  MathUtils,
  MeshStandardMaterial,
  Quaternion,
  SkinnedMesh,
  Vector3,
  type AnimationClip,
  type Skeleton,
  type Texture,
} from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { Family } from '../../shared/battle-types'
import { gaitTracks, palmProbes } from './cast/gait'
import { fitSleeves } from './cast/sleeves'
import { legSolver, type FootMotion } from './cast/footwork'

export interface Performer {
  mesh: SkinnedMesh
  map: Texture
  /** Right foot strike at phase 0, left at .5. time is absolute seconds. */
  pose(phase: number, time: number, motion: number, run: number, yawDiff?: number): void
  /** Call after upper-body overlays. Updates the skin palette in unit-height space. */
  ground(actor?: FootMotion): number
  /** Shoe contact in mesh space. XZ follow the shoe, Y is its lowest skinned point. */
  sole(side: 'R' | 'L'): Vector3
  /** Borrowed until the next call on the same side, in model coordinates after ground(). */
  palm(side: 'R' | 'L'): Vector3
  /** Immutable elbow-to-palm unit axis in the sculpt's forearm bind frame. */
  palmBind(side: 'R' | 'L'): Vector3
  palmLength(side: 'R' | 'L'): number
  destroy(): void
}

const cycle = (x: number) => x - Math.floor(x)

function tracks(family: Family, clips: AnimationClip[], skeleton: Skeleton, kind: 'Idle' | 'Walk' | 'Run') {
  const clip = clips.find((c) => c.name === kind)
  if (!clip) throw new Error(family + ' is missing ' + kind)
  const channels = gaitTracks(family, clip, skeleton)
  const interpolants = new Map(channels.map((track) => [track.name, track.InterpolantFactoryMethodLinear()]))
  return { interpolants, duration: clip.duration }
}

// Probe the sole extremities with several pitch and roll angles. Reading
// only these weighted vertices avoids CPU skinning the entire body per draw.
function soleVertices(mesh: SkinnedMesh, side: string) {
  const { position, skinIndex } = mesh.geometry.attributes
  const probes = new Set<number>()
  const foot = new Set(
    ['Thigh', 'Shin', 'Foot'].map((name) => mesh.skeleton.bones.findIndex((b) => b.name === name + side)),
  )
  const candidates: number[] = []
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < 0.12 && foot.has(skinIndex.getX(i))) candidates.push(i)
  }
  if (!candidates.length) throw new Error('No shoe vertices on ' + mesh.name + ' ' + side)
  for (const pitch of [-2, -1.08, -0.7, -0.42, -0.25, -0.095, 0, 0.095, 0.25, 0.42, 0.7, 1.08, 2]) {
    for (const roll of [-0.18, -0.049, 0, 0.049, 0.18]) {
      let vertex = 0,
        min = Infinity
      for (const i of candidates) {
        const y = position.getY(i) + position.getZ(i) * pitch + position.getX(i) * roll
        if (y < min) {
          min = y
          vertex = i
        }
      }
      probes.add(vertex)
    }
  }
  return [...probes]
}

/** One mutable palette per family. Actors are sampled sequentially, so no pose
 * may depend on the preceding one, including bones without a channel in Idle. */
export async function loadPerformer(family: Family): Promise<Performer> {
  const gltf = await new GLTFLoader().loadAsync(gameUrl('actors/' + family + '.glb'))
  return bindPerformer(family, gltf)
}

export function bindPerformer(family: Family, gltf: GLTF): Performer {
  const root = clone(gltf.scene)
  const mesh = root.getObjectByName(family + '_Skin')
  if (
    !(mesh instanceof SkinnedMesh) ||
    !(mesh.material instanceof MeshStandardMaterial) ||
    !mesh.material.map
  )
    throw new Error('Invalid performer ' + family)
  const material = mesh.material,
    map = material.map
  if (!map) throw new Error('Missing texture for ' + family)
  gltf.scene.traverse((node) => {
    if (node instanceof SkinnedMesh) node.skeleton.dispose()
  })
  fitSleeves(family, mesh)
  const skeleton: Skeleton = mesh.skeleton
  const palms = palmProbes(family, mesh)
  const handAxis = (side: 'R' | 'L') =>
    new Vector3()
      .fromBufferAttribute(mesh.geometry.attributes.position, palms[side])
      .applyMatrix4(skeleton.boneInverses[skeleton.bones.findIndex((bone) => bone.name === 'Fore' + side)])
  const palmAxes = { R: handAxis('R'), L: handAxis('L') }
  const palmLengths = { R: palmAxes.R.length(), L: palmAxes.L.length() }
  palmAxes.R.normalize()
  palmAxes.L.normalize()
  const solve = legSolver(mesh)
  const probes = { R: soleVertices(mesh, 'R'), L: soleVertices(mesh, 'L') }
  const idle = tracks(family, gltf.animations, skeleton, 'Idle')
  const walk = tracks(family, gltf.animations, skeleton, 'Walk')
  const run = tracks(family, gltf.animations, skeleton, 'Run')
  const bindings = skeleton.bones.map((bone) => {
    const position = bone.position.clone(),
      rotation = bone.quaternion.clone()
    const bind = (suffix: string) => {
      const key = bone.name + '.' + suffix
      return {
        idle: idle.interpolants.get(key),
        walk: walk.interpolants.get(key),
        run: run.interpolants.get(key),
      }
    }
    return { bone, position, rotation, q: bind('quaternion'), p: bind('position') }
  })
  const posQuat = new Quaternion(),
    rq = new Quaternion(),
    rp = new Vector3(),
    pos = new Vector3()
  const hand = { L: new Vector3(), R: new Vector3() }
  const soles = { R: new Vector3(), L: new Vector3() }
  const footprint = (side: 'R' | 'L') => {
    const shoe = soles[side].set(0, Infinity, 0)
    for (const vertex of probes[side]) {
      mesh.getVertexPosition(vertex, pos)
      shoe.y = Math.min(shoe.y, pos.y)
      shoe.x += pos.x
      shoe.z += pos.z
    }
    shoe.x /= probes[side].length
    shoe.z /= probes[side].length
    return shoe.y
  }
  return {
    mesh,
    map,
    pose(phase, time, motion, runAmount, yawDiff = 0) {
      const move = MathUtils.clamp(motion, 0, 1),
        sprint = MathUtils.clamp(runAmount, 0, 1)
      // Backpedalling and cross-steps stay lower and quieter above the
      // waist than a forward sprint. Keep the foot timing independent.
      const drive = sprint * (0.28 + 0.72 * Math.max(0, Math.cos(yawDiff)))
      const t = cycle(time / idle.duration) * idle.duration
      const tw = cycle(phase) * walk.duration,
        tr = cycle(phase) * run.duration
      for (const { bone, rotation, position, q, p } of bindings) {
        bone.scale.set(1, 1, 1)
        if (q.idle) bone.quaternion.fromArray(q.idle.evaluate(t))
        else bone.quaternion.copy(rotation)
        if (p.idle) bone.position.fromArray(p.idle.evaluate(t))
        else bone.position.copy(position)
        if (move === 0) continue
        if (q.walk && q.run) {
          if (drive === 1) rq.fromArray(q.run.evaluate(tr))
          else {
            rq.fromArray(q.walk.evaluate(tw))
            if (drive > 0) rq.slerp(posQuat.fromArray(q.run.evaluate(tr)), drive)
          }
          bone.quaternion.slerp(rq, move)
        }
        if (p.walk || p.run) {
          if (p.walk) rp.fromArray(p.walk.evaluate(tw))
          else rp.copy(position)
          if (p.run) rp.lerp(pos.fromArray(p.run.evaluate(tr)), drive)
          bone.position.lerp(rp, move)
        }
      }
      if (move > 0) solve(cycle(phase), move, sprint, yawDiff)
    },
    ground(actor) {
      if (actor) solve.anchor(actor)
      root.updateMatrixWorld(true)
      skeleton.update()
      return Math.min(footprint('R'), footprint('L'))
    },
    sole(side) {
      return soles[side]
    },
    palm(side) {
      return mesh.getVertexPosition(palms[side], hand[side])
    },
    palmLength(side) {
      return palmLengths[side]
    },
    palmBind(side) {
      return palmAxes[side]
    },
    destroy() {
      mesh.geometry.dispose()
      skeleton.dispose()
      material.dispose()
      map.dispose()
      const image: unknown = map.image
      if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close()
    },
  }
}
