// Physically based materials with procedural metal finishes, a cutaway plane
// and a "fade everything else" control. No textures: every stripe, swirl and
// casting grain is computed from the part's own coordinates.
import * as THREE from 'three';

export const shared = {
  uBg: { value: new THREE.Color(0.02, 0.08, 0.06) },
  uGlow: { value: new THREE.Color(1, 0.6, 0.2) },
  // Cutaway plane in the coordinates of the assembled object: keep n.p < d
  uCut: { value: new THREE.Vector4(1, 0, 0, 1e6) },
  uSection: { value: new THREE.Color(0.8, 0.2, 0.1) },
  uHatch: { value: 1 },
};

const FINISH = { none: 0, turned: 1, stripes: 2, perlage: 3, brushed: 4, cast: 5, sunray: 6, knurl: 7, wood: 8, weave: 9, leather: 10, board: 11 };

const PARS = /* glsl */ `
varying vec3 vObj; varying vec3 vObjN; varying vec3 vHome;
uniform vec3 uBg; uniform vec3 uGlow; uniform vec4 uCut; uniform vec3 uSection; uniform float uHatch;
uniform float uDim; uniform float uHi; uniform int uFinish; uniform vec4 uFin; uniform vec3 uTint;
uniform mat3 normalMatrix; vec3 evAlbedo;
float evHash(float n){ return fract(sin(n*127.1)*43758.5453); }
float evHash3(vec3 p){ p=fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float evNoise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
 return mix(mix(mix(evHash3(i),evHash3(i+vec3(1,0,0)),f.x),mix(evHash3(i+vec3(0,1,0)),evHash3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(evHash3(i+vec3(0,0,1)),evHash3(i+vec3(1,0,1)),f.x),mix(evHash3(i+vec3(0,1,1)),evHash3(i+vec3(1,1,1)),f.x),f.y),f.z); }
// Direction of the brush marks (object space); tilt is a small normal offset.
vec3 evTangent(vec3 p, vec3 n, out vec3 tilt, out float rough){
  tilt=vec3(0.); rough=1.; evAlbedo=vec3(1.);
  float flat_=smoothstep(.8,.95,abs(n.z));
  vec3 around=normalize(cross(vec3(0,0,1),vec3(p.xy,0.)+vec3(1e-5,0,0)));
  if(uFinish==1){ return around; }
  if(uFinish==6){ // brushed outwards from the centre, like a dial
    vec3 rad=normalize(vec3(p.xy,0.)+vec3(1e-5,0,0));
    return flat_>.5?rad:around; }
  if(uFinish==2){ // Geneva stripes: broad waves, each brushed in shallow arcs
    vec2 d=vec2(cos(uFin.y),sin(uFin.y)); vec2 e=vec2(-d.y,d.x);
    float x=dot(p.xy,d)/uFin.x; float f=fract(x)-.5;
    tilt=vec3(d*f*uFin.z,0.)*flat_;
    rough=1.+.35*(abs(f)*2.);
    vec2 t=normalize(e+d*f*1.1);
    return flat_>.5?vec3(t,0.):vec3(e,0.); }
  if(uFinish==3){ // perlage: overlapping turned spots
    vec2 q=p.xy/uFin.x; float best=-1.; vec2 bc=vec2(0.);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 c=floor(q)+vec2(float(i),float(j));
      c.x+=mod(c.y,2.)*.5; vec2 r=q-c-.5; if(dot(r,r)<.52){ float o=c.x*2.+c.y*61.; if(best<-.5||o>best){best=o;bc=r;} } }
    tilt=vec3(bc*uFin.z,0.)*flat_;
    return flat_>.5?normalize(vec3(-bc.y,bc.x,0.)+vec3(1e-5)):around; }
  if(uFinish==4){ vec3 b=abs(uFin.x)>.5?vec3(1,0,0):abs(uFin.y)>.5?vec3(0,1,0):vec3(0,0,1); return normalize(b-n*dot(b,n)+vec3(1e-5)); }
  if(uFinish==5){ float s=uFin.x;
    vec3 g=vec3(evNoise(p*s+7.),evNoise(p*s+19.),evNoise(p*s+31.))-.5;
    g+=.6*(vec3(evNoise(p*s*2.7+3.),evNoise(p*s*2.7+11.),evNoise(p*s*2.7+23.))-.5);
    tilt=g*uFin.z; rough=1.+.25*(evNoise(p*s*.35)-.5); return around; }
  if(uFinish==7){ float a=atan(p.y,p.x)*uFin.x, z=p.z*uFin.y; float u=abs(fract(a+z)-.5), v=abs(fract(a-z)-.5);
    vec3 rad=normalize(vec3(p.xy,0.)+vec3(1e-5,0,0));
    tilt=(around*(sign(fract(a+z)-.5)*.5+sign(fract(a-z)-.5)*.5)+vec3(0,0,1)*(sign(fract(a+z)-.5)*.5-sign(fract(a-z)-.5)*.5))*uFin.z*(1.-flat_);
    return around; }
  if(uFinish==8){ float s=uFin.x; vec3 q=p*s; float n0=evNoise(q*vec3(1.,.16,1.)*2.)*1.6; float r=length(q.xz+n0*.35)*3.2+evNoise(q*vec3(7.,.5,7.))*.5;
    float g=smoothstep(.0,.9,fract(r))*(1.-smoothstep(.9,1.,fract(r))); float f=evNoise(q*vec3(38.,1.6,38.));
    evAlbedo=vec3(.74+.3*g)*(.86+.24*f); rough=.9+.3*f; return vec3(0.,1.,0.); }
  if(uFinish==9){ vec3 a=abs(n); vec2 u=a.z>a.x&&a.z>a.y?p.xy:a.x>a.y?p.zy:p.xz; u*=uFin.x; vec2 c=fract(u)-.5; float k=mod(floor(u.x)+floor(u.y),2.);
    float fw=clamp(1.2-fwidth(u.x)*1.6,0.,1.); vec2 t=k>.5?vec2(c.x,0.):vec2(0.,c.y);
    vec3 tt=a.z>a.x&&a.z>a.y?vec3(t,0.):a.x>a.y?vec3(0.,t.y,t.x):vec3(t.x,0.,t.y); tilt=tt*uFin.z*fw;
    evAlbedo=vec3(1.-.22*fw*smoothstep(.3,.5,max(abs(c.x),abs(c.y)))); return around; }
  if(uFinish==10){ vec3 q=p*uFin.x; vec3 g=vec3(evNoise(q),evNoise(q+19.),evNoise(q+31.))-.5; tilt=g*uFin.z; evAlbedo=vec3(.9+.2*evNoise(q*.31)); return around; }
  if(uFinish==11){ vec3 a=abs(n); vec2 u=(a.z>a.x&&a.z>a.y?p.xy:a.x>a.y?p.zy:p.xz)*uFin.x; float fw=clamp(1.3-fwidth(u.x)*2.,0.,1.);
    vec2 g=floor(u), f=fract(u)-.5; float h=evHash(g.x*7.+g.y*113.), w=evHash(g.y*3.+floor(u.x/5.)*17.);
    float tr=step(.45,w)*(1.-smoothstep(.10,.16,abs(f.y))); float pad=step(.86,h)*(1.-smoothstep(.26,.32,length(f)));
    evAlbedo=mix(vec3(1.),vec3(1.55,1.5,1.2),tr*.45*fw); evAlbedo=mix(evAlbedo,vec3(3.2,2.4,1.1),pad*fw); return around; }
  return around;
}
`;

const CUT = /* glsl */ `
#ifdef EV_CUT
  if(dot(vHome,uCut.xyz)>uCut.w) discard;
#endif
`;

const CUT_DEPTH = /* glsl */ `
#ifdef EV_CUT
  gl_FragDepth=gl_FragCoord.z;
  if(!gl_FrontFacing){
    // This pixel looks through the cut into the inside of a solid. Paint it as
    // the section face, and give it the depth of the cutting plane.
    vec3 dir=vHome-uEye; float t=(uCut.w-dot(uEye,uCut.xyz))/dot(dir,uCut.xyz);
    vec3 q=uEye+dir*t; vec4 c=uVP*vec4(q+uShift,1.); gl_FragDepth=clamp(c.z/c.w*.5+.5,0.,1.);
    vec3 ax=abs(uCut.x)>.5?vec3(0,1,1):abs(uCut.y)>.5?vec3(1,0,1):vec3(1,1,0);
    float s=(ax.x*q.x+ax.y*q.y+ax.z*q.z)/uHatchW; float w=fwidth(s)*1.2;
    float line=smoothstep(.36-w,.36,abs(fract(s)-.5));
    vec3 face=mix(uSection*.9+.1*uTint,uSection*.45,line*uHatch*clamp(1.4-w*3.,0.,1.));
    gl_FragColor=vec4(mix(face,uBg,uDim*.92)+uHi*.12*uGlow,1.);
  }
#endif
`;

function patch(material, u) {
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vObj; varying vec3 vObjN; varying vec3 vHome; uniform vec3 uShift;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vObj=position; vObjN=normal;
vec4 evW=vec4(transformed,1.);
#ifdef USE_INSTANCING
 evW=instanceMatrix*evW;
#endif
vHome=(modelMatrix*evW).xyz-uShift;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}\nuniform vec3 uShift; uniform vec3 uEye; uniform mat4 uVP; uniform float uHatchW;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${CUT}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
vec3 evTilt; float evRough; vec3 evT=evTangent(vObj,normalize(vObjN),evTilt,evRough); roughnessFactor*=evRough; diffuseColor.rgb*=evAlbedo;`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin
        .replace(/mat3 tbn = getTangentFrame\([\s\S]*?\);\s*#endif/, `vec3 evTv=normalize(normalMatrix*evT);
 evTv=normalize(evTv-normal*dot(evTv,normal)); mat3 tbn=mat3(evTv,cross(normal,evTv),normal);
#endif`))
      .replace('#include <normal_fragment_maps>', `normal=normalize(normal+(normalMatrix*evTilt)*(gl_FrontFacing?1.:-1.));`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
irradiance*=.62; // the soft boxes are for reflections; the key light does the shaping`)
      .replace('#include <opaque_fragment>', `
float evNV=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
#ifdef EV_CLEAR
 // clear parts: see-through face on, bright at the edges and in highlights
 float evL=dot(totalSpecular,vec3(.3,.6,.1));
 diffuseColor.a=clamp(mix(diffuseColor.a,.82,pow(1.-evNV,2.6))+evL*.9,0.,1.);
#endif
outgoingLight=mix(outgoingLight,uBg*(.72+.5*evNV),uDim);
outgoingLight+=uGlow*uHi*(.10+.9*pow(1.-evNV,2.5));
#include <opaque_fragment>`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${CUT_DEPTH}`);
  };
  material.customProgramCacheKey = () => `ev-${material.type}`;
}

/** Depth material for shadows that respects the cutaway. */
export function shadowMaterial(u) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uCut: shared.uCut, uShift: u.uShift });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHome; uniform vec3 uShift;')
      .replace('#include <project_vertex>', `#include <project_vertex>
vec4 evW=vec4(transformed,1.);
#ifdef USE_INSTANCING
 evW=instanceMatrix*evW;
#endif
vHome=(modelMatrix*evW).xyz-uShift;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHome; uniform vec4 uCut;')
      .replace('#include <clipping_planes_fragment>', CUT);
  };
  m.customProgramCacheKey = () => 'ev-shadow';
  return m;
}

const lin = (hex) => new THREE.Color(hex); // three converts sRGB hex to linear

/**
 * Material recipes. Each is a function so that every part gets its own copy
 * (parts fade and glow independently) while sharing one compiled program.
 */
function recipe(props, finish = 'none', fin = [0, 0, 0, 0]) {
  return () => {
    const u = {
      uDim: { value: 0 }, uHi: { value: 0 }, uShift: { value: new THREE.Vector3() },
      uEye: { value: new THREE.Vector3() }, uVP: { value: new THREE.Matrix4() },
      uFinish: { value: FINISH[finish] }, uFin: { value: new THREE.Vector4(...fin) },
      uTint: { value: lin(props.color ?? '#888') }, uHatchW: { value: 1 },
    };
    const m = new THREE.MeshPhysicalMaterial({ metalness: 1, roughness: 0.3, anisotropy: 0.001, ...props });
    m.userData.u = u;
    if (props.transparent && props.depthWrite === false) m.defines = { ...m.defines, EV_CLEAR: 1 };
    patch(m, u);
    return m;
  };
}

export const MAT = {
  // watch
  rhodium: (w = 3, a = 0.5) => recipe({ color: '#d9d6cf', roughness: 0.3, anisotropy: 0.65 }, 'stripes', [w, a, 0.12, 0]),
  plateMetal: (s = 1.5) => recipe({ color: '#cfcac0', roughness: 0.33, anisotropy: 0.6 }, 'perlage', [s, 0, 0.045, 0]),
  gilt: () => recipe({ color: '#e0ae5c', roughness: 0.25, anisotropy: 0.6 }, 'turned'),
  brass: () => recipe({ color: '#d8a548', roughness: 0.3, anisotropy: 0.55 }, 'turned'),
  brassBrushed: (axis = [0, 0, 1]) => recipe({ color: '#d2a04a', roughness: 0.34, anisotropy: 0.6 }, 'brushed', [...axis, 0]),
  steel: () => recipe({ color: '#c9ccd1', roughness: 0.22, anisotropy: 0.5 }, 'turned'),
  polished: () => recipe({ color: '#d8dade', roughness: 0.09 }),
  brushedSteel: (axis = [0, 0, 1]) => recipe({ color: '#b9bdc4', roughness: 0.36, anisotropy: 0.75 }, 'brushed', [...axis, 0]),
  blued: () => recipe({ color: '#1b3f9e', roughness: 0.24, anisotropy: 0.3 }, 'turned'),
  sunray: (color = '#e9e4d8') => recipe({ color, roughness: 0.42, metalness: 0.55, anisotropy: 0.55 }, 'sunray'),
  ruby: () => recipe({ color: '#c4082f', metalness: 0, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, emissive: '#5a0010', emissiveIntensity: 0.7, ior: 1.77 }),
  crystal: () => recipe({ color: '#ffffff', metalness: 0, roughness: 0.02, transparent: true, opacity: 0.04, ior: 1.77, depthWrite: false, specularIntensity: 1 }),
  spring: () => recipe({ color: '#9fb0c9', roughness: 0.2 }),
  black: () => recipe({ color: '#17181a', metalness: 0.2, roughness: 0.4 }),
  // engine
  cast: (color = '#b9bab8', s = 0.9) => recipe({ color, roughness: 0.52, metalness: 0.9 }, 'cast', [s, 0, 0.16, 0]),
  machined: () => recipe({ color: '#cdd0d3', roughness: 0.26, anisotropy: 0.6 }, 'turned'),
  iron: () => recipe({ color: '#8c8a88', roughness: 0.42, anisotropy: 0.4 }, 'turned'),
  copper: () => recipe({ color: '#c9774a', roughness: 0.3, anisotropy: 0.4 }, 'turned'),
  ceramic: () => recipe({ color: '#f3f1ea', metalness: 0, roughness: 0.18, clearcoat: 0.8 }),
  paint: (color) => recipe({ color, metalness: 0.0, roughness: 0.36, clearcoat: 0.7, clearcoatRoughness: 0.18 }),
  gasket: (color = '#4c5a52') => recipe({ color, metalness: 0, roughness: 0.8 }),
  // photographed objects: the colour comes from the picture
  photo: {
    polished_metal: (c) => recipe({ color: c, roughness: 0.12 }),
    brushed_metal: (c) => recipe({ color: c, roughness: 0.34, anisotropy: 0.7 }, 'brushed', [0, 1, 0, 0]),
    cast_metal: (c, k) => recipe({ color: c, roughness: 0.5, metalness: 0.9 }, 'cast', [55 / k, 0, 0.14, 0]),
    painted: (c) => recipe({ color: c, metalness: 0, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.15 }),
    glossy_plastic: (c) => recipe({ color: c, metalness: 0, roughness: 0.22, clearcoat: 0.5, clearcoatRoughness: 0.12 }),
    matte_plastic: (c, k) => recipe({ color: c, metalness: 0, roughness: 0.55 }, 'cast', [260 / k, 0, 0.035, 0]),
    rubber: (c) => recipe({ color: c, metalness: 0, roughness: 0.8 }),
    clear_glass: (c) => recipe({ color: c, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.07, depthWrite: false, specularIntensity: 1 }),
    clear_plastic: (c) => recipe({ color: c, metalness: 0, roughness: 0.12, transparent: true, opacity: 0.13, depthWrite: false }),
    liquid: (c) => recipe({ color: c, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.72 }),
    wood: (c, k) => recipe({ color: c, metalness: 0, roughness: 0.55, clearcoat: 0.15 }, 'wood', [7 / k, 0, 0, 0]),
    fabric: (c, k) => recipe({ color: c, metalness: 0, roughness: 0.95 }, 'weave', [130 / k, 0, 0.5, 0]),
    leather: (c, k) => recipe({ color: c, metalness: 0, roughness: 0.6 }, 'leather', [150 / k, 0, 0.3, 0]),
    paper: (c) => recipe({ color: c, metalness: 0, roughness: 0.92 }),
    ceramic: (c) => recipe({ color: c, metalness: 0, roughness: 0.16, clearcoat: 0.8 }),
    foam: (c, k) => recipe({ color: c, metalness: 0, roughness: 1 }, 'leather', [220 / k, 0, 0.6, 0]),
    circuit_board: (c, k) => recipe({ color: c, metalness: 0.1, roughness: 0.45, clearcoat: 0.3 }, 'board', [46 / k, 0, 0, 0]),
    copper: (c) => recipe({ color: c, roughness: 0.26, anisotropy: 0.4 }, 'turned'),
    light: (c) => recipe({ color: c, metalness: 0, roughness: 0.3, emissive: c, emissiveIntensity: 1.4 }),
  },
};
