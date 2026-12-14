import { Filter, GlProgram, UniformGroup } from 'pixi.js'
import type { Point, Zone } from '../../shared/world'

/** Full-canvas post pass. All sprites and ground are projected together,
 * while readouts are projected on the CPU and stay at native text resolution. */
const vertex = [
  'precision highp float;',
  'in vec2 aPosition;',
  'out vec2 vScreen;',
  'uniform vec4 uOutputFrame;',
  'uniform vec4 uOutputTexture;',
  'void main() {',
  '  vScreen = aPosition;',
  '  vec2 p = uOutputFrame.xy + aPosition * uOutputFrame.zw;',
  '  vec2 ndc = 2.0 * p / uOutputTexture.xy - 1.0;',
  '  gl_Position = vec4(ndc.x, ndc.y * uOutputTexture.z, 0.0, 1.0);',
  '}',
].join('\n')
const fragment = `
precision highp float;
in vec2 vScreen;
uniform sampler2D uTexture;
uniform vec4 uOutputFrame;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uLens;
uniform vec4 uScene;
uniform vec4 uFraming;
uniform vec2 uPerimeter;
out vec4 finalColor;

vec3 sampleWorld(vec2 p) {
    return texture(uTexture,clamp(p,uInputClamp.xy,uInputClamp.zw)).rgb;
}

// Luminance-preserving shoulder. Keep hot metal separated from white and
// let the brightest points roll gently towards neutral.
vec3 printCurve(vec3 c) {
    c = max(c,vec3(0.0));
    float bright = max(c.r,max(c.g,c.b));
    float excess = max(bright-0.69,0.0);
    float white = min(bright,0.69) + excess/(1.0+excess*2.14);
    return c * (white / max(bright,0.001));
}

void main() {
    vec2 screen = vScreen;
    float rise = uLens.x;
    float base = uLens.y;
    float perspective = 1.0/(base+rise*screen.y);
    vec2 rect = vec2(0.5+(screen.x-0.5)*base*perspective,screen.y*perspective);
    vec2 uv = rect*uOutputFrame.zw*uInputSize.zw;
    float plaza = uScene.x;
    float caldera = uScene.y;
    float t = uScene.z;
    float night = uScene.w;

    vec2 off = screen-vec2(0.50,0.51);
    float r2 = dot(off * vec2(1.0,0.86),off);
    float farField = 1.0 - smoothstep(0.0,0.388,screen.y);
    float nearField = smoothstep(0.656,1.018,screen.y);
    float peripheral = smoothstep(0.125,0.32,r2);
    float outOfFocus = max(max(farField*0.98,nearField),peripheral*0.65);
    // Keep the sky in focus beyond the soft bank of cloud at the terrace.
    float skyline=1.-smoothstep(.104,.257,screen.y);
    outOfFocus*=1.-.86*skyline;
    vec2 stepSize = uInputSize.zw * max(0.72,uLens.z) * (2.86+1.2*plaza) * outOfFocus;
    vec3 c = sampleWorld(uv);
    if (outOfFocus > 0.065) {
        // Eight bilinear taps on a rotated aperture and an underweighted
        // centre. Avoid an extra pair of full-screen blur render targets.
        vec3 near4 = sampleWorld(uv+stepSize*vec2(.47,.17)) + sampleWorld(uv+stepSize*vec2(-.47,-.17))
                   + sampleWorld(uv+stepSize*vec2(-.17,.47)) + sampleWorld(uv+stepSize*vec2(.17,-.47));
        vec3 far4 = sampleWorld(uv+stepSize*vec2(.49,.90)) + sampleWorld(uv+stepSize*vec2(-.49,-.90))
                  + sampleWorld(uv+stepSize*vec2(.90,-.49)) + sampleWorld(uv+stepSize*vec2(-.90,.49));
        c = mix(c,c*.115+near4*.137+far4*.08425,smoothstep(.06,.46,outOfFocus));
    } else if (r2 < .052) {
        vec2 px=uInputSize.zw;
        vec3 neighbors=sampleWorld(uv+vec2(px.x,0.))+sampleWorld(uv-vec2(px.x,0.))
                       +sampleWorld(uv+vec2(0.,px.y))+sampleWorld(uv-vec2(0.,px.y));
        c += (c-neighbors*.25) * (.39 * (1.0-smoothstep(.012,.052,r2)));
    }

    float luma = dot(c,vec3(.2126,.7152,.0722));
    float shadows = 1.0 - smoothstep(.12,.76,luma);
    float whites = smoothstep(.36,.92,luma);
    float focus = exp(-15.0*dot(off,off));
    float horizon = (1.0-screen.y)*(1.0-screen.y)*(1.-.74*skyline);
    float outer = smoothstep(.015,.335,r2);
    float slant = screen.x - screen.y * .365;
    float shade = smoothstep(.08,.58,slant) + .51*nearField;
    float edge = 1.0-outer*.174;
    // Cloud shadows cross the ground at world speed, with a second softer
    // shadow drifting across the first. The sunlit lane moves with neither HUD nor camera.
    vec2 along=rect*uFraming.zw+uFraming.xy;
    float slice=along.x-.96*along.y;
    float cloud1=smoothstep(-.44,.91,sin(.304*slice+.32*sin(along.y*.7)+.13*t+1.3));
    float cloud2=.5+.5*sin(.65*slice+.18*sin(along.x*.91)+.15*t);
    float dark=(1.-.77*cloud1-.23*cloud2)*(1.-.82*focus)*smoothstep(.04,.36,screen.y);
    vec3 shadeTint=mix(vec3(.27,.179,.096),vec3(.31,.248,.14),plaza);
    c*=1.-shadeTint*dark;
    float sunPath=exp(-13.*abs(slant-.179));
    float bounce=exp(-7.*abs(slant-.007))*(1.-screen.y);


    if(caldera>.5) {
        // Blue fill below an iron-red skylight. Preserve the colours of
        // the squad, live warning telegraphs and the green extraction gate.
        float stone = smoothstep(.018,.135,c.r-c.g) * (1.0-smoothstep(.56,.83,c.r));
        vec3 obsidian = c * vec3(.69,.56,.78) + vec3(-.025,.003,.047);
        c = mix(c,obsidian,stone*.86);
        c = c*1.105 - .045 + vec3(.014,.035,.074)*shadows;
        float ember = smoothstep(.24,.72,c.r-c.b)*smoothstep(.52,.86,c.r);
        c += vec3(.178,.038,.004)*ember;
        c *= .73 + .27*focus + .13*whites;
        c = mix(c,vec3(.25,.14,.21),.17*horizon+.055*nearField);
        c+=vec3(.30,.074,.011)*(sunPath*.48+bounce)*horizon;
        c+=vec3(.063,.011,.005)*sunPath*focus;
        c+=vec3(.009,.031,.049)*dark;
        c+=vec3(.02,.053,.099)*smoothstep(.09,.94,slant)*horizon;
        c += vec3(.044,.007,.0)*horizon + vec3(-.02,.014,.031)*shadows*nearField;
        c += vec3(.099,.027,.013) * pow(max(0.0,1.0-abs(slant-.13)),5.0) * horizon;
    } else {
        // Sunlight on marble, open-sky fill in shadow. Preserve neutral
        // skin and saturated character pigments at the focus plane.
        c=mix(vec3(luma),c,1.025+plaza*.11);
        c=c*1.135-.068;
        c+=vec3(.003,.032,.052)*shadows;
        c+=vec3(.036,.015,-.019)*whites;
        // Gold and teal meet on the centre stage. Darken the fill on the
        // right of the square without lifting or bleaching the armour.
        c*=1.0-.139*outer+.026*focus;
        c+=(vec3(-.055,-.018,.009)*shadows + vec3(.041,.009,-.024)*whites)*plaza;
        c*=vec3(1.)-vec3(.22,.146,.079)*shade*plaza;
        float cloud = smoothstep(.0,.85,slant+0.092*sin(screen.y*4.2+t*.089));
        float fill = clamp(horizon*(.16+cloud*.164)+nearField*.055,0.,.57);
        c=mix(c,mix(vec3(.92,.817,.675),vec3(.48,.63,.667),cloud),fill*(.31+.33*plaza));
        float shaft1 = exp(-84.0*pow(abs(slant-.107+sin(t*.09)*.018),2.0));
        float shaft2 = exp(-380.0*pow(abs(slant-.246+sin(t*.07)*.008),2.0));
        float shaft3 = exp(-1390.0*pow(abs(slant-.19),2.0));
        c+=vec3(1.,.791,.43)*(shaft1*.194+shaft2*.126+shaft3*.074)*(1.0-screen.y)*plaza;
        float sparks=exp(-.5*abs(sin(slant*111.+t*.12)*5.));
        c+=vec3(1.,.72,.30)*(bounce*.13+sunPath*.21)*(1.-screen.y)*(.71+.29*sparks);
        c+=vec3(.011,.026,.036)*dark;
        c=mix(c,c*vec3(.87,.924,1.02)+vec3(.0,.006,.026),night*.52);
    }
    // Diffuse glare and veiling light sit above the world. Keep black
    // levels open while giving sunlit masonry and amber rims separation.
    float glint=exp(-16.*abs(slant-.13)-3.*screen.y);
    c+=mix(vec3(1.,.66,.28),vec3(.97,.185,.04),caldera)*glint*.19;
    c=mix(c,sampleWorld(uv)*vec3(1.02,1.012,1.025),skyline*.78*max(plaza,caldera));
    float glitter = pow(max(0.,1.-abs(slant-.202)*3.39),4.) * smoothstep(.2,.54,screen.y);
    c+=glitter*vec3(.169,.099,.026)*plaza*(.2+.80*whites);
    // World-space barrier with a constant-width filament across all radii.
    float border=length(along*vec2(1.,1.6))-uPerimeter.x;
    float danger=uPerimeter.y;
    float threshold=clamp(1.22*uFraming.z/uOutputFrame.z,.012,.039);
    if(border>-.83 && uPerimeter.x>0.) {
      vec3 boundary=mix(mix(vec3(.22,.84,1.),vec3(1.,.53,.17),caldera),vec3(1.,.14,.035),danger);
      float air=smoothstep(.168,.289,rect.y);
      float distanceToEdge=abs(border);
      float line=1.-smoothstep(.009,.02+threshold,distanceToEdge);
      float wave=.69+.18*sin(.89*along.x+.47*along.y-t*1.3);
      c=mix(c,c*vec3(.43,.53,.66)+boundary*.082,air*smoothstep(0.,1.4,border));
      c+=boundary*air*(.79*line+.34*exp(-distanceToEdge*5.5)*wave);
      c+=danger*boundary*air*.13*smoothstep(.01,1.,border);
    }
    c = max(vec3(0.), c * edge);
    c=mix(c,min(c,1.)*min(c,1.)*(3.-2.*min(vec3(1.),c)),.245);
    c=printCurve(c*1.043+vec3(.011,.008,.017));
    // Sub-LSB dither in the fog gradients, stationary under reduced motion.
    float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    finalColor=vec4(c+(grain-.5)/255.0,1.0);
}
`

export class FocusPlane {
  protected width = 1
  protected height = 1
  protected rise = 0
  protected base = 1
  align(w: number, h: number, zone: Zone, focus: number, enabled: boolean) {
    this.width = w
    this.height = h
    this.rise = enabled ? (zone === 'city' ? 0.346 : 0.266) : 0
    this.base = 1 - this.rise * focus
  }
  screen(x: number, y: number): Point {
    const scale = 1 / Math.max(0.5, 1 - (this.rise * y) / this.height)
    return { x: this.width * 0.5 + (x - this.width * 0.5) * scale, y: y * this.base * scale }
  }
  ground(p: Point): Point {
    const scale = 1 / (this.base + (this.rise * p.y) / this.height)
    return { x: this.width * 0.5 + (p.x - this.width * 0.5) * this.base * scale, y: p.y * scale }
  }
}
export class StageLens extends FocusPlane {
  readonly filter?: Filter
  private optics = new Float32Array([0, 1, 1, 0])
  private scene = new Float32Array(4)
  private framing = new Float32Array(4)
  private bounds = new Float32Array(2)
  perimeter(radius: number, breach: boolean) {
    this.bounds[0] = radius
    this.bounds[1] = Number(breach)
  }
  constructor(webgl: boolean) {
    super()
    if (!webgl) return
    this.filter = new Filter({
      glProgram: GlProgram.from({ vertex, fragment, name: 'realm-camera' }),
      resources: {
        stageUniforms: new UniformGroup({
          uLens: { value: this.optics, type: 'vec4<f32>' },
          uPerimeter: { value: this.bounds, type: 'vec2<f32>' },
          uFraming: { value: this.framing, type: 'vec4<f32>' },
          uScene: { value: this.scene, type: 'vec4<f32>' },
        }),
      },
      resolution: 'inherit',
      padding: 0,
      antialias: 'off',
      clipToViewport: true,
    })
  }
  update(w: number, h: number, zone: Zone, focus: number, t: number, night: number) {
    this.align(w, h, zone, focus, !!this.filter)
    this.optics[0] = this.rise
    this.optics[1] = this.base
    this.optics[2] = Math.min(h / 1080, 1.58)
    this.scene[0] = +(zone === 'city')
    this.scene[1] = +(zone === 'red' || zone === 'black')
    this.scene[2] = t
    this.scene[3] = night
  }
  world(x: number, y: number, z: number) {
    this.framing.set([-x / z, -y / z, this.width / z, this.height / z])
  }
}
