import { Rectangle, RenderTexture, Texture, type WebGLRenderer } from 'pixi.js'
import { FAMILIES, type Family } from '../../shared/world'
import { loadPerformer, type Performer } from './performers'
import type { Performance } from './choreography'
import { articulate } from './gestures'
import { Fabric } from './costume'

export const span = 1.72
export const foot = 0.5 + 0.5 / span
const atlasSize = 2048
const elevation = 0.365
const cos = Math.cos(elevation),
  sin = Math.sin(elevation)
type GL = WebGL2RenderingContext
type Skin = {
  vao: WebGLVertexArrayObject
  vertices: WebGLBuffer[]
  index: number
  count: number
  map: WebGLTexture
}
type AtlasCell = { tex: Texture; box: Rectangle }
const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 joint;
layout(location=4) in vec4 weight;
uniform mat4 bones[20];
uniform vec4 angles;
uniform vec4 stage;
out vec2 vUV;
out vec3 n;
out vec3 position;
out float bindY;
void main(){
 bindY=point.y;
 ivec4 j=ivec4(joint);
 mat4 skin=weight.x*bones[j.x]+weight.y*bones[j.y]+weight.z*bones[j.z]+weight.w*bones[j.w];
 vec3 p=(skin*vec4(point,1.)).xyz;
 mat3 pitch=mat3(1,0,0,0,angles.z,angles.w,0,-angles.w,angles.z);
 mat3 yaw=mat3(angles.x,0,-angles.y,0,1,0,angles.y,0,angles.x);
 mat3 spin=yaw*pitch;
 p.y-=stage.x+.456;
 p=spin*p;
 p.y+=.456+stage.y;
 p.z+=stage.w;
 n=spin*mat3(skin)*normal;
 vUV=uv;
 position=p;
 // The contact plane must recede at the same rate as the paving,
 // while the head and shoulders are viewed with a long portrait lens.
 float footDepth=mix(.625,stage.z,smoothstep(.015,.35,p.y));
 float height=p.y-p.z*footDepth;
 gl_Position=vec4(2.*p.x/${span},2.*(.5-height)/${span},-(p.z+p.y*stage.z)*.63,1.);
}`
const fragment = `#version 300 es
precision highp float;
in vec2 vUV;
in vec3 n;
in vec3 position;
in float bindY;
uniform vec4 fabric;
uniform sampler2D costume;
uniform vec4 light;
uniform vec3 accent;
out vec4 result;
void main(){
 vec3 base=texture(costume,vUV,-.64).rgb;
 float chest=smoothstep(.38,.49,bindY)*(1.-smoothstep(.61,.715,bindY));
 float chroma=max(base.r,max(base.g,base.b))-min(base.r,min(base.g,base.b));
 vec3 dye=fabric.rgb*(.54*max(base.r,max(base.g,base.b))+.68*dot(base,vec3(.27,.64,.09)));
 base=mix(base,dye,fabric.a*chest*smoothstep(.06,.24,chroma));
 vec3 N=normalize(n);
 vec3 eye=normalize(vec3(0.,.395,1.));
 // The scan has diffuse colour baked in. Shade in linear space with
 // separate distant sun, bounce from the floor, and event-driven hand light.
 vec3 sun=normalize(vec3(-.72,.76,-.41));
 vec3 key=mix(vec3(1.,.76,.43),vec3(1.,.38,.115),light.z);
 vec3 bounce=mix(vec3(1.,.63,.32),vec3(1.,.198,.045),light.z);
 vec3 dome=mix(vec3(.62,.84,1.12),vec3(.48,.69,1.18),light.z);
 float ndv=clamp(dot(N,eye),0.,1.);
 float keyLight=smoothstep(-.2,.87,dot(N,sun));
 float face=smoothstep(-.55,.95,dot(N,normalize(vec3(-.31,.42,.83))));
 float grazing=pow(1.-ndv,2.5);
 float top=.42+.58*max(N.y,0.);
 float rim=pow(max(dot(N,sun),0.),2.)*(.36+1.4*grazing);
 vec3 material=pow(base,vec3(2.18));
 float shade=.42+.58*smoothstep(.008,.243,position.y);
 vec3 env=dome*(.24+.51*top)+bounce*max(-N.y,0.)*(.34+light.z*.55);
 vec3 lighting=env + vec3(.61,.51,.445)*face+key*keyLight*.76;
 vec3 paint=material*lighting*shade;
 // A tight lobe for the metal and a grazing sheen for cloth and hair.
 float lacquer=pow(max(dot(N,normalize(sun+eye)),0.),36.);
 paint+=key*(.06+.38*base)*rim+key*lacquer*(.14+.24*chest);
 paint+=vec3(.12,.31,.52)*grazing*max(0.,N.x)*(.37+light.z*.28);
 paint+=accent*((.081+.235*light.x)*grazing+.002*light.w);
 // Localise the energy light to the hands, keeping the face readable.
 float gear=1.-smoothstep(.11,.38,abs(bindY-.49));
 paint+=accent*light.x*(.006+.165*keyLight)*gear;
 float guardHair=smoothstep(.62,.79,bindY);
 float bevel=pow(max(0.,dot(N,normalize(vec3(-.83,.52,.15)))),4.);
 float silk=pow(max(dot(N,normalize(vec3(-.7,.48,.46))),0.),8.);
 paint+=key*(bevel*(.05+.27*grazing)*(.54+guardHair)+silk*chest*.076);
 paint+=dome*pow(max(0.,dot(N,normalize(vec3(.73,.64,.18)))),7.)*.096;
 paint*=1.-.115*(1.-face)*(1.-grazing);
 paint+=vec3(.08,.061,.039)*material*guardHair*face;
 paint+=vec3(.48,.18,.047)*light.y*(.04+.19*face+grazing);
 paint=pow(max(paint,vec3(0.)),vec3(1./2.2));
 result=vec4(paint/(1.+max(vec3(0.),paint-.87)*.79),1.);
}`
function compile(gl: GL) {
  const program = gl.createProgram()!
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getAttachedShaders(program)?.map((s) => gl.getShaderInfoLog(s))
    gl.deleteProgram(program)
    throw Error('Character lighting ' + info?.join('\n'))
  }
  return program
}
function upload(gl: GL, actor: Performer): Skin {
  const geometry = actor.mesh.geometry
  const vao = gl.createVertexArray()!
  const vertices: WebGLBuffer[] = []
  gl.bindVertexArray(vao)
  const send = (target: number, data: ArrayBufferView) => {
    const b = gl.createBuffer()!
    vertices.push(b)
    gl.bindBuffer(target, b)
    gl.bufferData(target, data, gl.STATIC_DRAW)
  }
  const index = geometry.index!
  send(gl.ELEMENT_ARRAY_BUFFER, index.array)
  const attrs = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']
  for (let i = 0; i < attrs.length; i++) {
    const attr = geometry.getAttribute(attrs[i])
    const type =
      attr.array instanceof Float32Array
        ? gl.FLOAT
        : attr.array instanceof Uint16Array
          ? gl.UNSIGNED_SHORT
          : gl.UNSIGNED_BYTE
    send(gl.ARRAY_BUFFER, attr.array)
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, attr.itemSize, type, attr.normalized, 0, 0)
  }
  const map = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, map)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, actor.map.image as TexImageSource)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.generateMipmap(gl.TEXTURE_2D)
  return {
    vao,
    vertices,
    index: index.array instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
    count: index.count,
    map,
  }
}

/** Render actual skinned characters directly into a single GPU atlas. Tiles
 * are submitted by the existing depth-sorted Pixi scene just like scenery.
 * No readPixels, canvas upload, second WebGL context or CPU skinning pass. */
class Pass {
  readonly atlas = RenderTexture.create({
    width: atlasSize,
    height: atlasSize,
    mipLevelCount: 3,
    mipmapFilter: 'linear',
  })
  readonly cells: AtlasCell[] = []
  readonly depth: WebGLRenderbuffer
  readonly frame: WebGLFramebuffer
  readonly program: WebGLProgram
  readonly uniforms: Record<string, WebGLUniformLocation | null> = {}
  readonly skins = new Map<Family, Skin>()
  private surface?: WebGLTexture
  private active = false
  count = 0
  private next = 1
  private extras = 9
  constructor(
    private renderer: WebGLRenderer,
    private gl: GL,
  ) {
    this.program = compile(gl)
    this.depth = gl.createRenderbuffer()!
    this.frame = gl.createFramebuffer()!
    for (const name of ['bones[0]', 'stage', 'angles', 'light', 'accent', 'fabric'])
      this.uniforms[name] = gl.getUniformLocation(this.program, name)
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, atlasSize, atlasSize)
    gl.bindRenderbuffer(gl.RENDERBUFFER, null)
    const tile = (x: number, y: number, n: number) => {
      const box = new Rectangle(x, y, n, n)
      this.cells.push({ box, tex: new Texture({ source: this.atlas.source, frame: box }) })
    }
    tile(0, 0, 640)
    for (let i = 0; i < 8; i++) tile(640 + (i % 4) * 320, Math.floor(i / 4) * 320, 320)
    for (let i = 0; i < 112; i++) tile((i % 14) * 144, 640 + Math.floor(i / 14) * 144, 144)
    for (let i = 0; i < 42; i++) tile((i % 21) * 96, 1792 + Math.floor(i / 21) * 96, 96)
  }
  begin() {
    this.active = true
    const gl = this.gl
    this.surface = this.renderer.texture.getGlSource(this.atlas.source).texture
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.surface, 0)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth)
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.STENCIL_TEST)
    gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LESS)
    gl.depthMask(true)
    gl.disable(gl.CULL_FACE)
    gl.colorMask(true, true, true, true)
    gl.clearColor(0, 0, 0, 0)
    gl.clearDepth(1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.useProgram(this.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindSampler(0, null)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.enable(gl.SCISSOR_TEST)
  }
  draw(
    rig: Performer,
    family: Family,
    p: Performance,
    priority: number,
    colour: number,
    hot: boolean,
    variation: number,
    fabric?: Float32Array,
  ) {
    const cell =
      this.cells[priority === 2 ? 0 : priority === 1 && this.next < 9 ? this.next++ : this.extras++]
    if (!cell) return
    if (!this.active) this.begin()
    const gl = this.gl
    let skin = this.skins.get(family)
    if (!skin) {
      skin = upload(gl, rig)
      this.skins.set(family, skin)
    }
    rig.pose(p.phase, p.time, p.motion, p.run, p.yawDiff)
    const ground = articulate(rig, family, p)
    const ca = Math.cos(p.yaw),
      sa = Math.sin(p.yaw)
    const angle = p.tumble * Math.PI * 2 - p.fall * 1.39
    const cp = Math.cos(angle),
      sp = Math.sin(angle)
    const lift = p.air - 0.18 * p.fall
    const { x, y, width: w } = cell.box,
      u = this.uniforms
    gl.viewport(x, y, w, w)
    gl.scissor(x + 2, y + 2, w - 4, w - 4)
    gl.uniformMatrix4fv(u['bones[0]'], false, rig.mesh.skeleton.boneMatrices!)
    gl.uniform4f(u.angles, ca, sa, cp, sp)
    gl.uniform4f(u.stage, ground, lift, sin / cos, 0)
    gl.uniform4f(u.light, p.energy, p.blink, hot ? 1 : 0, variation)
    if (fabric) gl.uniform4fv(u.fabric, fabric)
    else gl.uniform4f(u.fabric, 0, 0, 0, 0)
    gl.uniform3f(u.accent, ((colour >> 16) & 255) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255)
    gl.bindTexture(gl.TEXTURE_2D, skin.map)
    gl.bindVertexArray(skin.vao)
    gl.drawElements(gl.TRIANGLES, skin.count, skin.index, 0)
    this.count++
    const palm = rig.palm(p.action === 'attack' && p.direction < 0 ? 'L' : 'R')
    const dy = palm.y - ground - 0.456,
      z = palm.z * cp + dy * sp
    const shoe = (side: 'R' | 'L') => {
      const sole = rig.sole(side)
      return {
        x: ca * sole.x + sa * sole.z,
        y: (ca * sole.z - sa * sole.x) * 0.625,
        clearance: Math.max(0, sole.y - ground + lift),
      }
    }
    return {
      soles: [shoe('L'), shoe('R')],
      tex: cell.tex,
      behind: ca * z - sa * palm.x < -0.048,
      x: ca * palm.x + sa * z,
      y: -(dy * cp - palm.z * sp + 0.456 + lift) + ((ca * z - sa * palm.x) * sin) / cos,
    }
  }
  finish() {
    if (this.active) {
      const gl = this.gl
      gl.bindVertexArray(null)
      gl.disable(gl.SCISSOR_TEST)
      gl.disable(gl.DEPTH_TEST)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.bindTexture(gl.TEXTURE_2D, this.surface!)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.bindTexture(gl.TEXTURE_2D, null)
      gl.useProgram(null)
      this.renderer.resetState()
    }
    this.active = false
    const count = this.count
    this.count = 0
    this.next = 1
    this.extras = 9
    return count
  }
  destroy() {
    const gl = this.gl
    for (const s of this.skins.values()) {
      gl.deleteTexture(s.map)
      gl.deleteVertexArray(s.vao)
      for (const v of s.vertices) gl.deleteBuffer(v)
    }
    gl.deleteFramebuffer(this.frame)
    gl.deleteRenderbuffer(this.depth)
    gl.deleteProgram(this.program)
    for (const { tex } of this.cells) tex.destroy(false)
    this.atlas.destroy(true)
  }
}

export class Stage {
  private fabric = new Fabric()
  private pass?: Pass
  private cast = new Map<Family, Performer>()
  private disposed = false
  private pending: Family[] = [...FAMILIES]
  private canvas: HTMLCanvasElement
  constructor(private renderer: WebGLRenderer) {
    this.canvas = renderer.canvas as HTMLCanvasElement
    if (typeof WebGL2RenderingContext === 'undefined' || !(renderer.gl instanceof WebGL2RenderingContext))
      return
    this.init()
    if (!this.pass) return
    this.canvas.addEventListener('webglcontextrestored', this.init)
    for (let i = 0; i < 2; i++) void this.queue()
  }
  private init = () => {
    this.pass?.destroy()
    this.pass = undefined
    try {
      this.pass = new Pass(this.renderer, this.renderer.gl as WebGL2RenderingContext)
    } catch (error) {
      console.warn('Using stills until graphics recover', error)
    }
  }
  private async queue() {
    while (!this.disposed && this.pending.length) {
      const family = this.pending.shift()!
      try {
        const rig = await loadPerformer(family)
        if (this.disposed) rig.destroy()
        else this.cast.set(family, rig)
      } catch (e) {
        console.warn('Costume unavailable', family, e)
      }
    }
  }
  draw(family: Family, p: Performance, priority: number, colour: string, hot: boolean, art?: number) {
    const rig = this.cast.get(family)
    if (!rig || this.disposed || !this.pass) return
    return this.pass.draw(
      rig,
      family,
      p,
      priority,
      parseInt(colour.slice(1), 16),
      hot,
      art == null ? 0 : (art % 17) / 16,
      this.fabric.get(art),
    )
  }
  finish() {
    this.canvas.dataset.rigs = String(this.pass?.finish() ?? 0)
    this.canvas.dataset.families = String(this.cast.size)
  }
  destroy() {
    this.disposed = true
    this.canvas.removeEventListener('webglcontextrestored', this.init)
    this.pass?.destroy()
    for (const actor of this.cast.values()) actor.destroy()
    this.cast.clear()
  }
}
