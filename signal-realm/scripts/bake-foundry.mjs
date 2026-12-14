// Offline prop pass. Orthographic SDF sculpting with a shared setting sun,
// cool skylight, bent light at the rim and volcanic cracks in the basalt.
// Run with Node + Playwright. No external artwork or build-time GL required.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = 'game-client/public/foundry'
mkdirSync(dir, { recursive: true })
const shader = `#version 300 es
precision highp float;
uniform float seed;
uniform float side;
out vec4 color;
float hash(vec3 x) {
  x=fract(x*.1031);
  x+=dot(x,x.yzx+33.33);
  return fract((x.x+x.y)*x.z);
}
float noise(vec3 p) {
  vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
  mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
  mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
  mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z);
}
float fbm(vec3 x) {return .57*noise(x)+.265*noise(2.15*x)+.125*noise(x*4.6)+.04*noise(x*13.);}
float hex(vec2 q) {
  q=abs(q);
  return max(q.x*.8660254+q.y*.5,q.y);
}
float bevel(vec2 x,float r){return length(max(x+r,0.))+min(max(x.x,x.y)+r,0.)-r;}
float box(vec3 p,vec3 halfSize){vec3 x=abs(p)-halfSize;return max(x.x,max(x.y,x.z));}
float basalt(vec3 p){
  vec3 a=p;
  float lean=seed==1.?-.35:seed==3.?.25:.1;
  p.x+=p.y*lean;
  if(seed==1.)p.y*=1.44;
  if(seed==3.)p.y*=1.78;
  if(seed==2.)p.z*=1.31;
  p.z-=p.y*.085;
  p+=.03*(noise(p*9.+seed)-.5);
  float erosion=noise(p*5.1+seed)*.109+noise(p*16.+3.)*.069+noise(p*47.)*.024;
  float body=length(a.xz*vec2(1.,1.14))-.945+erosion;
  // Two staggered triangular sublattices give irregular polygonal columns.
  float d=3.;
  for(int k=0;k<2;k++){
    vec2 cell=vec2(.46,.797);
    vec2 q=p.xz+cell*(.5*float(k))+vec2(.086,.1)*seed;
    vec2 id=floor(q/cell+.5);
    vec2 u=q-cell*id;
    vec2 o=p.xz-u;
    float v=hash(vec3(id+5.8,seed+float(k)));
    float l=length(o);
    float height=.104+(1.48-l*1.36)*(.55+.48*v);
    height*=.73+.29*sin(seed*2.2+o.x*4.)+.35*(1.-v);
    if(l>.565)height=.024+.26*v*v;
    height=min(height,1.42);
    float r=.166+.063*v+.016*noise(p*19.)-.05*p.y;
    float cut=p.y-height+dot(u,vec2(sin(35.*v)*.61,.36))+.037*noise(p*14.);
    float pillar=bevel(vec2(hex(u.yx)-r,cut),.032);
    d=min(d,pillar);
  }
  float apron=max(p.y+.012-(.92-length(p.xz))*.4+.13*noise(p*14.)-.074*noise(p*29.),body);
  d=min(d,apron);
  return max(max(d,body+.031*noise(a*15.)), -a.y);
}
float door(vec3 p){
  vec3 q=p-vec3(0,.777,0);
  float rad=length(q.xy);
  float a=atan(q.y,q.x);
  float gate=bevel(vec2(abs(rad-.661)-.097,abs(q.z)-.118),.024);
  float segment=bevel(vec2(abs(rad-.678)-.083,abs(q.z)-.157),.022);
  segment=max(segment, .039-abs(sin(a*9.)));
  gate=min(gate,segment);
  gate=min(gate,bevel(vec2(abs(rad-.56)-.032,abs(q.z)-.13),.012));
  gate=min(gate,bevel(vec2(abs(rad-.81)-.015,abs(q.z)-.054),.009));
  vec3 f=p;f.x=abs(f.x);
  gate=min(gate,box(f-vec3(.615,.276,.01),vec3(.115,.232,.214))-.028);
  gate=min(gate,box(f-vec3(.7,.17,.018),vec3(.13,.093,.238))-.018);
  gate=min(gate,box(f-vec3(.603,.293,.228),vec3(.05,.117,.024))-.016);
  vec2 e=p.xz*vec2(1.,1.72);
  float oct=max(max(abs(e.x),abs(e.y)),dot(abs(e),vec2(.707)));
  gate=min(gate,bevel(vec2(oct-.939,abs(p.y-.022)-.022),.008));
  gate=min(gate,bevel(vec2(oct-.873,abs(p.y-.074)-.029),.012));
  return gate;
}
float field(vec3 p){
  if(seed<0.)return door(p);
  if(seed==4.){
    float d=max(p.y-.26+.14*noise(p*14.),length(p.xz)-.74+.1*noise(p*12.));
    for(int i=0;i<7;i++){
      float k=float(i)*2.4;
      float r=float(i)/11.;
      float h=i==0?1.29:1.20-.116*float(i);
      vec2 center=p.xz-vec2(cos(k),sin(k))*r*(.68+.74*p.y);
      float b=hex(center)-.186+.08*r;
      d=min(d,max(b,p.y-h+.21+1.68*b));
    }
    return max(d,-p.y);
  }
  return basalt(p);
}
float bump(vec3 p){
  vec3 r=p*vec3(15,56,18);
  return field(p)+(seed<0.?.00044:.009)*(fbm(r)+.38*noise(r*5.));
}
vec3 normalAt(vec3 p){
  vec2 s=vec2(.002,0);
  return normalize(vec3(bump(p+s.xyy)-bump(p-s.xyy),bump(p+s.yxy)-bump(p-s.yxy),bump(p+s.yyx)-bump(p-s.yyx)));
}
vec3 shading(vec3 p,vec3 eye){
  vec3 sun=normalize(vec3(-.78,.72,-.49)),n=normalAt(p);
  vec3 v=reflect(-eye,n);
  float ao=0.,vis=1.;
  for(int j=1;j<=6;j++){
    float k=float(j)*.044;
    ao+=max(0.,k-field(p+n*k))*.94;
    vis=min(vis,clamp(field(p+n*.014+sun*k*1.65)*7./k,0.,1.));
  }
  ao=clamp(1.-ao,.08,1.)*smoothstep(-.032,.11,p.y);
  vec3 light=vec3(.5,.67,.96)*(.29+.85*max(n.y,0.)+.33*max(n.x,0.))*ao;
  light+=vec3(1.64,1.03,.57)*max(dot(n,sun),0.)*vis;
  float edge=pow(1.-abs(dot(n,eye)),3.1);
  float glint=pow(max(0.,dot(v,sun)),15.)*vis;
  vec3 coat=vec3(.22,.239,.31)*(.45+1.15*fbm(p*18.));
  vec3 emission=vec3(0.);
  float relief=fbm(10.*p);
  if(seed<0.){
    vec3 q=p-vec3(0,.777,0);
    float r=length(q.xy);
    float a=atan(q.y,q.x);
    vec3 metal=vec3(.12,.19,.26);
    vec3 gold=vec3(.94,.53,.213);
    bool fillet=abs(r-.746)<.012||abs(r-.573)<.009||abs(r-.81)<.016||abs(p.y-.097)<.007;
    coat=fillet?gold:mix(metal,vec3(.71,.66,.56),smoothstep(.65,.83,r)*.79);
    if(abs(p.x)>.47 && p.y<.5 && p.z>.16)coat=abs(abs(p.x)-.62)<.018?gold:metal;
    if(p.y<.103)coat=fillet?gold:metal;
    if(p.y>.115&&abs(r-.627)<.019&&abs(sin(a*9.))>.16&&p.z>.15 || r<.551&&p.y>.19&&q.z<.14 || p.z>.261 && abs(p.y-.29)<.08 && abs(abs(p.x)-.61)<.022)
      emission=vec3(.22,.975,.8);
    if(p.y>.125)emission+=vec3(.15,.66,.55)*exp(-abs(r-.532)*15.);
    if(r>.72&&r<.746&&abs(cos(a*54.))>.87&&p.z>.15)emission+=vec3(.56,.31,.083);
    coat*=.685+.55*fbm(p*89.);
    glint+=.47*pow(max(0.,dot(v,normalize(vec3(-.53,.84,.23)))),12.);
  }else{
    vec3 strata=p+noise(p*9.)*.036;
    float bands=abs(fract(strata.y*18.+strata.x*2.+strata.z*2.)-.5);
    coat*=.57+.45*smoothstep(.009,.081,bands)+.28*noise(96.*p);
    vec3 hot=vec3(1.,.29,.032);
    float a=abs(noise(vec3(4.,2.,3.)*strata+seed+relief*.24)-.47);
    float crack=max(0.,1.-a*22.)*smoothstep(.36,.77,relief+.19-p.y*.6);
    emission=hot*(crack*1.37+.26*exp(-15.*a))*(1.-smoothstep(.18,.75,p.y));
    emission+=hot*(.33+relief)*exp(-p.y*14.)*smoothstep(.37,.77,relief+.17*noise(p*21.));
    if(seed==4.&&p.y>.187){
      vec3 crystal=mix(vec3(.24,.081,.008),vec3(1.,.65,.216),smoothstep(.1,.81,p.y));
      coat=crystal*vec3(1.4,1.,.94);
      emission=crystal*(.33+.49*pow(1.-abs(dot(n,eye)),2.)+.56*max(n.y,0.));
      emission+=vec3(.54,.35,.04)*(.5+.5*sin(38.*p.y+12.*n.z))*.19;
    }
    emission+=hot*max(0.,-n.y)*.48;
  }
  return coat*(light+.09)+emission+vec3(1.,.65,.31)*(edge*vis*.46+glint*.74)+vec3(.08,.18,.32)*edge*ao;
}
void main(){
  vec2 uv=gl_FragCoord.xy/side;
  vec3 eye=normalize(vec3(0,.48,1));
  float scale=seed<0.?2.23:2.06;
  vec3 base=vec3((uv.x-.5)*scale,(uv.y-.225)*scale,0.)+2.3*eye;
  float t=0.; vec3 p;
  for(int i=0;i<92;i++){
    p=base-eye*t;
    float d=field(p);
    if(d<.00067)break;
    if(t>3.75||p.y<-.02){discard;}
    t+=max(.00055,d*.7);
  }
  if(field(p)>.003)discard;
  color=vec4(shading(p,eye),1.);
}
`
const trunk =
  shader.slice(0, shader.indexOf('float basalt')) +
  `
vec3 local(vec3 p) {
  p.xz=mat2(.912,-.410,.410,.912)*p.xz;
  return vec3(abs(p.x),p.y,abs(p.z));
}
float panel(vec3 p,vec3 size){
 vec3 q=abs(p)-size;
 return length(max(q,vec3(0.)))+min(max(q.x,max(q.y,q.z)),0.);
}
float field(vec3 p){
  vec3 q=local(p);
  float shell=panel(q-vec3(0,.414,0),vec3(.674,.316,.361))-.044;
  float lid=panel(q-vec3(0,.771,0),vec3(.701,.128,.382))-.035;
  float base=panel(q-vec3(0,.098,0),vec3(.715,.049,.396))-.022;
  float band=panel(q-vec3(.498,.494,0),vec3(.063,.444,.41))-.029;
  float lock=panel(q-vec3(.0,.613,.43),vec3(.154,.154,.039))-.024;
  float runner=panel(q-vec3(.66,.453,.326),vec3(.069,.436,.092))-.027;
  float hard=min(min(runner,lock),min(band,base));
  return min(hard,min(shell,lid));
}
vec3 shading(vec3 p,vec3 eye){
  vec2 a=vec2(.002,0);
  vec3 n=normalize(vec3(field(p+a.xyy)-field(p-a.xyy),field(p+a.yxy)-field(p-a.yxy),field(p+a.yyx)-field(p-a.yyx)));
  vec3 q=local(p);
  vec3 sky=normalize(vec3(-.66,.79,-.29)),view=reflect(-eye,n);
  float wrap=.53+.49*dot(sky,n);
  float ao=1.;
  for(int i=1;i<6;i++){float d=.03*float(i);ao-=max(0.,d-field(p+d*n))*2.;}
  vec3 bronze=vec3(.91,.55,.21),steel=vec3(.156,.226,.315),inlay=vec3(.065,.12,.16);
  bool band=abs(q.x-.498)<.092 && (q.z>.411||q.y>.919);
  bool cap=q.z>.43&&q.x<.18&&abs(q.y-.615)<.21;
  float l=length(q.xy-vec2(0,.614));
  float k=abs(q.x-.498);
  vec3 finish=(q.y>.147&&q.y<.59)?steel*.84:steel;
  if(seed==6.)finish*=vec3(2.4,1.12,.57);
  if(q.y>.677||band||cap)finish=bronze;
  if(q.y>.892&&!band)finish*=.78;
  if(q.x>.565||q.y<.158)finish=inlay;
  if(band)finish=k>.043?bronze:steel;
  if(q.y>.297&&q.y<.54 && q.x<.371 && abs(fract((q.y+q.x*.38)*25.)-.5)<.10)finish*=.22;
  if(cap)finish=l>.131?bronze:l>.112?steel:inlay;
  if(abs(q.x-.665)<.026 && abs(q.y-.536)<.25)finish=bronze;
  if(q.x>.748&&q.z<.38&&q.y>.205)finish=steel;
  vec3 lamp=seed==5.?vec3(.42,1.,.92):vec3(1.,.87,.26);
  vec3 emission=lamp*.53*exp(-55.*abs(q.y-.622));
  if(abs(q.y-.627)<.015||cap&&(abs(l-.095)<.012||l<.047)||band&&k<.013&&q.y>.7)emission+=lamp;
  float gloss=pow(max(0.,dot(view,normalize(vec3(-.461,.944,.14)))),18.);
  float rim=pow(max(0.,dot(n,sky)),4.)*pow(1.-abs(dot(n,eye)),1.8);
  finish*=.748+.57*fbm(116.*p);
  return finish*(.59+.54*wrap)*ao+emission+vec3(.98,.85,.51)*(rim+.6*gloss);
}
` +
  shader.slice(shader.indexOf('void main()'))
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === 'win32' ? { channel: 'msedge' } : {}),
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage()
  for (const n of process.argv.includes('--chest') ? [5, 6] : [-1, 0, 1, 2, 3, 4, 5, 6]) {
    const result = await page.evaluate(
      ({ shader, n }) => {
        const canvas = document.createElement('canvas')
        const side = 768
        canvas.width = canvas.height = side
        const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false })
        const program = gl.createProgram()
        for (const [type, source] of [
          [
            gl.VERTEX_SHADER,
            '#version 300 es\nvoid main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.,0.,1.);}',
          ],
          [gl.FRAGMENT_SHADER, shader],
        ]) {
          const s = gl.createShader(type)
          gl.shaderSource(s, source)
          gl.compileShader(s)
          if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
          gl.attachShader(program, s)
        }
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
        gl.useProgram(program)
        gl.uniform1f(gl.getUniformLocation(program, 'side'), side)
        gl.uniform1f(gl.getUniformLocation(program, 'seed'), n)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        const data = canvas.toDataURL('image/webp', 0.935)
        gl.getExtension('WEBGL_lose_context')?.loseContext()
        return data.split(',')[1]
      },
      { shader: n >= 5 ? trunk : shader, n },
    )
    const file =
      dir +
      '/' +
      (n < 0 ? 'gate' : n === 6 ? 'treasure' : n === 5 ? 'cache' : n === 4 ? 'quartz' : 'basalt' + n) +
      '.webp'
    writeFileSync(file, Buffer.from(result, 'base64'))
    console.log(file, result.length)
  }
} finally {
  await browser.close()
}
