import * as THREE from 'three';
import { dataTex, fbm, noise2, paintPixels } from './paint';

// Northern lights for the supporter set: curtains of light that drift through the table, the dice
// and the bowl. The light lives in world space, so it runs on from one thing to the next, and a
// rolling die passes through it. One small painted texture and two reads of it per pixel.

/** Seconds. Scenes move it on with their idle animation; with reduced motion it stands still. */
export const auroraTime = { value: 40 };

/** Red: a soft field, the curtains hang on one of its level lines. Green: fine rays. */
function field() {
  const p = paintPixels(256, 256, (u, v, out) => {
    out[0] = 255 * Math.min(1, Math.max(0, 0.5 + (fbm(u, v, 2, 3, 3, 71) - 0.5) * 1.7));
    out[1] = 255 * noise2(u, v, 48, 2, 73);
  });
  return dataTex(p.canvas, true);
}
let shared: THREE.Texture | null = null;

export interface Aurora {
  /** Brightness of the curtains. */
  glow: number;
  /** Texture tiles per world unit: small numbers make wide curtains. */
  freq: number;
  /** How fast a curtain fades upward from its sharp lower edge. */
  fall: number;
  /** Self-light of the bright painted parts (stars, glyphs, gilding). */
  self: number;
}

const HEAD = /* glsl */ `
uniform sampler2D uField;
uniform float uTime;
uniform vec4 uAurora;
varying vec3 vAurora;
`;
const LIGHT = /* glsl */ `
{
  vec2 q = (vAurora.xz + vAurora.y * vec2(0.8, 0.6)) * uAurora.y;
  float n = texture2D(uField, q + uTime * vec2(0.006, 0.0025)).r * 0.66
          + texture2D(uField, q * 1.9 + vec2(0.37, 0.11) - uTime * vec2(0.009, 0.0)).r * 0.34;
  float d = n - 0.46;
  float ray = 0.45 + 1.1 * texture2D(uField, vec2(q.x * 1.3 + n * 0.4, q.y * 0.4 + uTime * 0.012)).g;
  float curtain = smoothstep(-0.02, 0.015, d) * exp(-max(d, 0.0) * uAurora.z) * ray;
  vec3 tint = mix(vec3(0.10, 1.0, 0.46), vec3(0.08, 0.62, 0.95), smoothstep(0.02, 0.12, d));
  tint = mix(tint, vec3(0.55, 0.16, 0.95), smoothstep(0.10, 0.24, d));
  float lit = smoothstep(0.28, 0.62, dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)));
  #ifdef USE_EMISSIVEMAP
    curtain *= texture2D(emissiveMap, vEmissiveMapUv).g;
  #endif
  totalEmissiveRadiance = tint * curtain * uAurora.x * (1.0 - lit) + diffuseColor.rgb * lit * uAurora.w;
}
`;

type Lit = THREE.MeshStandardMaterial & { auroraField?: THREE.Texture | null };

/** Lights a material with the aurora; the green channel of its emissive map says where it shows. */
export function setAurora(m: Lit, a: Aurora | null | undefined) {
  if (!a) {
    if (!m.auroraField) return;
    m.auroraField = null;
    m.onBeforeCompile = () => {};
    m.customProgramCacheKey = () => '';
    m.needsUpdate = true;
    return;
  }
  // a property of the material, so freeing the scene frees the texture with the others
  const map = (m.auroraField = shared ??= field());
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uField: { value: map }, uTime: auroraTime, uAurora: { value: new THREE.Vector4(a.glow, a.freq, a.fall, a.self) } });
    s.vertexShader = 'varying vec3 vAurora;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvAurora = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = HEAD + s.fragmentShader.replace('#include <emissivemap_fragment>', LIGHT);
  };
  m.customProgramCacheKey = () => 'aurora';
  m.needsUpdate = true;
}
