// Renderer, studio lighting and the post pass (ambient occlusion from the depth
// buffer, tone mapping, coloured backdrop).
import * as THREE from 'three';
import { shared } from '../lib/materials.js';

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

const AO_FS = /* glsl */ `
#include <common>
varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uInvP; uniform mat4 uP; uniform vec2 uRes; uniform float uRadius;
vec3 pos(vec2 uv){ float d=texture2D(tDepth,uv).x; vec4 q=uInvP*vec4(uv*2.-1.,d*2.-1.,1.); return q.xyz/q.w; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
  float d0=texture2D(tDepth,vUv).x; if(d0>=1.){ gl_FragColor=vec4(1.,1.,0.,1.); return; }
  vec3 p=pos(vUv); vec2 e=1./uRes;
  vec3 l=p-pos(vUv-vec2(e.x,0.)), r=pos(vUv+vec2(e.x,0.))-p, b=p-pos(vUv-vec2(0.,e.y)), t=pos(vUv+vec2(0.,e.y))-p;
  vec3 dx=abs(l.z)<abs(r.z)?l:r, dy=abs(b.z)<abs(t.z)?b:t;
  vec3 n=normalize(cross(dx,dy));
  float scale=uRadius*uP[1][1]*.5/-p.z; // radius as a fraction of the screen height
  float a=ign(gl_FragCoord.xy)*6.2831853; float occ=0.;
  const int N=16;
  for(int i=0;i<N;i++){
    float k=(float(i)+.5)/float(N); float rr=scale*k; float th=a+float(i)*2.39996323;
    vec2 uv=vUv+vec2(cos(th)*uRes.y/uRes.x,sin(th))*rr;
    vec3 v=pos(uv)-p; float vv=dot(v,v), vn=dot(v,n);
    float f=max(uRadius*uRadius-vv,0.)/(uRadius*uRadius);
    occ+=f*max((vn-.012*uRadius)/(sqrt(vv)+.02*uRadius),0.);
  }
  float ao=pow(clamp(1.-occ*2.4/float(N),0.,1.),1.35);
  gl_FragColor=vec4(ao,clamp(-p.z*.001,0.,1.),0.,1.);
}`;

const BLUR_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uStep; uniform float uSharp;
void main(){ vec2 c=texture2D(tAO,vUv).xy; float s=c.x, w=1.;
 for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 q=texture2D(tAO,vUv+uStep*float(i)).xy;
  float k=exp(-float(i*i)*.16)*exp(-abs(q.y-c.y)*uSharp); s+=q.x*k; w+=k; }
 gl_FragColor=vec4(s/w,c.y,0.,1.); }`;

const FINAL_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tAO; uniform vec3 uTop; uniform vec3 uLow; uniform float uAspect; uniform float uExposure; uniform vec2 uSpot; uniform float uUseAO;
vec3 neutral(vec3 c){ const float S=.8-.04, D=.15; float x=min(c.r,min(c.g,c.b)); float o=x<.08?x-6.25*x*x:.04; c-=o;
 float p=max(c.r,max(c.g,c.b)); if(p<S) return c; float d=1.-S; float q=1.-d*d/(p+d-S); c*=q/p; float g=1.-1./(D*(p-q)+1.); return mix(c,vec3(q),g); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
 vec4 c=texture2D(tColor,vUv); float ao=mix(1.,texture2D(tAO,vUv).x,uUseAO);
 vec2 q=(vUv-uSpot)*vec2(uAspect,1.); float g=smoothstep(0.,1.15,length(q));
 vec3 bg=mix(uTop,uLow,g);
 vec3 col=c.a>0.?c.rgb/c.a:vec3(0.);
 col=neutral(col*uExposure*mix(vec3(ao),vec3(1.),.12*col));
 vec3 o=mix(bg,col,clamp(c.a,0.,1.));
 o+=(ign(gl_FragCoord.xy)-.5)/255.;
 gl_FragColor=sRGBTransferOETF(vec4(o,1.));
}`;

function studio(tint) {
  // A dark room with softboxes: what the metals reflect.
  const s = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { t: { value: tint } },
      vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 d; uniform vec3 t; void main(){ float h=d.y*.5+.5; vec3 c=mix(t*.45+.075,vec3(.24)+t*.3,smoothstep(.15,1.,h)); gl_FragColor=vec4(c,1.); }',
    }),
  );
  s.add(room);
  const panel = (w, h, x, y, z, i, c = 0xffffff) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  panel(9, 6, 2, 11, 5, 7.5);
  panel(3, 11, -11, 2, 4, 6, 0xfff1e0);
  panel(2, 12, 11, 1, 2, 7, 0xe8f1ff);
  panel(10, 1.6, 0, 3, 12, 3.2);
  panel(7, 3, -4, 5, -11, 4);
  panel(3, 8, 9, 0, -9, 3.5, 0xffe9d0);
  panel(12, 4, 0, -11, 3, 0.9);
  return s;
}

export class Stage {
  constructor(canvas, { context = null, pixelRatio = 1, quality = 'high' } = {}) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, context: context ?? undefined, antialias: false, alpha: false, powerPreference: 'high-performance' }));
    r.setPixelRatio(pixelRatio);
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(0x000000, 0);
    r.info.autoReset = false;
    this.quality = quality;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(22, 1, 1, 4000);
    this.key = new THREE.DirectionalLight(0xfff6ea, 3.0);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.radius = 5;
    this.fill = new THREE.DirectionalLight(0xdfe9ff, 0.5);
    this.scene.add(this.key, this.key.target, this.fill, this.fill.target);
    this.pmrem = new THREE.PMREMGenerator(r);

    const rt = (o) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.main = rt({ samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.ao = [rt({ type: THREE.HalfFloatType }), rt({ type: THREE.HalfFloatType })];
    const mat = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
    const v = (x) => ({ value: x });
    this.aoMat = mat(AO_FS, { tDepth: v(this.main.depthTexture), uInvP: v(new THREE.Matrix4()), uP: v(new THREE.Matrix4()), uRes: v(new THREE.Vector2()), uRadius: v(3) });
    this.blurMat = mat(BLUR_FS, { tAO: v(null), uStep: v(new THREE.Vector2()), uSharp: v(900) });
    this.finalMat = mat(FINAL_FS, {
      tColor: v(this.main.texture), tAO: v(this.ao[0].texture), uTop: v(new THREE.Color()), uLow: v(new THREE.Color()),
      uAspect: v(1), uExposure: v(1), uSpot: v(new THREE.Vector2(0.5, 0.56)), uUseAO: v(1),
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finalMat);
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene().add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(w, h) {
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.main.setSize(s.x, s.y);
    const k = 0.5;
    for (const t of this.ao) t.setSize(Math.max(1, Math.round(s.x * k)), Math.max(1, Math.round(s.y * k)));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.finalMat.uniforms.uAspect.value = w / h;
  }

  /** Colours and light for one object. */
  setLook({ top, low, glow, section, scale = 20, exposure = 1 }) {
    const f = this.finalMat.uniforms;
    f.uTop.value.set(top); f.uLow.value.set(low); f.uExposure.value = exposure;
    shared.uBg.value.set(top).lerp(new THREE.Color(low), 0.35);
    shared.uGlow.value.set(glow);
    shared.uSection.value.set(section ?? glow);
    this.unit = scale;
    this.aoMat.uniforms.uRadius.value = scale * 0.13;
    this.envTarget?.dispose();
    this.envTarget = this.pmrem.fromScene(studio(shared.uBg.value.clone()), 0.012, 0.1, 100);
    this.scene.environment = this.envTarget.texture;
  }

  /** Fit the key light's shadow box round a sphere and light it from above left. */
  light(center, radius, dir = new THREE.Vector3(-0.45, 0.8, 0.65)) {
    const d = dir.clone().normalize();
    this.key.position.copy(center).addScaledVector(d, radius * 3);
    this.key.target.position.copy(center);
    this.fill.position.copy(center).add(new THREE.Vector3(1, 0.1, 0.6).multiplyScalar(radius * 3));
    this.fill.target.position.copy(center);
    const c = this.key.shadow.camera;
    c.left = c.bottom = -radius; c.right = c.top = radius; c.near = radius; c.far = radius * 5;
    c.updateProjectionMatrix();
    this.key.shadow.normalBias = radius * 0.0012;
    this.key.shadow.bias = -0.0004;
  }

  draw(root) {
    const r = this.renderer, cam = this.camera;
    r.info.reset();
    cam.updateMatrixWorld();
    const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    root?.traverse((o) => {
      const p = o.userData.part;
      if (!p) return;
      const u = o.material.userData.u;
      u.uDim.value = p.dim; u.uHi.value = p.hi;
      u.uShift.value.copy(p.outer.position);
      u.uEye.value.copy(cam.position).sub(p.outer.position);
      u.uVP.value.copy(vp);
      u.uHatchW.value = this.unit * 0.075;
    });
    r.setRenderTarget(this.main);
    r.clear();
    r.render(this.scene, cam);
    const useAO = this.quality !== 'low';
    this.finalMat.uniforms.uUseAO.value = useAO ? 1 : 0;
    if (useAO) {
      const a = this.aoMat.uniforms;
      a.uInvP.value.copy(cam.projectionMatrixInverse); a.uP.value.copy(cam.projectionMatrix);
      a.uRes.value.set(this.ao[0].width, this.ao[0].height);
      this.pass(this.aoMat, this.ao[0]);
      const b = this.blurMat.uniforms;
      b.uSharp.value = 1000 / (this.unit * 0.06);
      b.tAO.value = this.ao[0].texture; b.uStep.value.set(1 / this.ao[0].width, 0); this.pass(this.blurMat, this.ao[1]);
      b.tAO.value = this.ao[1].texture; b.uStep.value.set(0, 1 / this.ao[0].height); this.pass(this.blurMat, this.ao[0]);
    }
    this.pass(this.finalMat, null);
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }
}
