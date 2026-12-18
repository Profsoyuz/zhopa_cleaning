import * as THREE from 'three';

export type Грязь = 'слизь' | 'пыль';

export function наложитьГрязь(material: THREE.Material, dirt: Грязь, cleanMask: THREE.Texture, cleanTexture?: THREE.Texture): THREE.Material {
  const copy = material.clone();
  const uniforms = {
    uDirtKind: { value: dirt === 'слизь' ? 0 : 1 },
    uStyle: { value: 1 },
    uCleanMask: { value: cleanMask },
    uCleanTexture: { value: cleanTexture ?? null },
    uHasCleanTexture: { value: cleanTexture ? 1 : 0 },
    uForceClean: { value: 0 },
    uWrapperMatrixInv: { value: new THREE.Matrix4() }
  };
  copy.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uWrapperMatrixInv;\nattribute vec2 cleanUv;\nvarying vec2 vCleanUv;\nvarying vec3 vWorldPoint;\nvarying vec3 vWorldNormal;');
    shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCleanUv = cleanUv;\nvWorldPoint = (uWrapperMatrixInv * modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldNormal = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vCleanUv;
varying vec3 vWorldPoint;
uniform int uDirtKind;
uniform float uStyle;
uniform sampler2D uCleanMask;
uniform sampler2D uCleanTexture;
uniform int uHasCleanTexture;
uniform int uForceClean;
float dirtNoise(vec3 p) { return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
float smoothNoise(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(dirtNoise(cell), dirtNoise(cell + vec3(1,0,0)), f.x);
  float b = mix(dirtNoise(cell + vec3(0,1,0)), dirtNoise(cell + vec3(1,1,0)), f.x);
  float c = mix(dirtNoise(cell + vec3(0,0,1)), dirtNoise(cell + vec3(1,0,1)), f.x);
  float d = mix(dirtNoise(cell + vec3(0,1,1)), dirtNoise(cell + vec3(1,1,1)), f.x);
  return mix(mix(a,b,f.y), mix(c,d,f.y), f.z);
}
`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
float dirtPattern = smoothNoise(vWorldPoint * (uDirtKind == 0 ? 5.5 : 8.0));
float gritPattern = smoothNoise(vWorldPoint * (uDirtKind == 0 ? 18.0 : 24.0));
float rawCleaned = texture2D(uCleanMask, vCleanUv).r;
float cleanProgress = smoothstep(0.04, 0.88, rawCleaned);
float resistance = gritPattern * 0.18;
float cleaned = uForceClean == 1 ? 1.0 : smoothstep(resistance, resistance + 0.68, cleanProgress);
float dirtMask = 0.0;
if (uHasCleanTexture == 1) {
#ifdef USE_MAP
  vec3 cleanColor = texture2D(uCleanTexture, vMapUv).rgb;
  diffuseColor.rgb = mix(diffuseColor.rgb, cleanColor, cleaned);
#endif
} else {
  float dirtStrength = smoothstep(0.22, 0.72, dirtPattern);
  float dirtFilm = (uDirtKind == 0 ? 0.28 : 0.22) + dirtStrength * (uDirtKind == 0 ? 0.64 : 0.54);
  float procProgress = smoothstep(0.05, 0.90, rawCleaned);
  float procResistance = mix(gritPattern * 0.15, 0.14 + gritPattern * 0.18, dirtStrength);
  float procCleaned = uForceClean == 1 ? 1.0 : smoothstep(procResistance, procResistance + 0.58, procProgress);
  dirtMask = dirtFilm * (1.0 - procCleaned);
}
vec3 dirtTint = uDirtKind == 0 ? vec3(0.19, 0.28, 0.16) : vec3(0.47, 0.39, 0.29);
diffuseColor.rgb = mix(diffuseColor.rgb, dirtTint, dirtMask);
vec3 grayTone = vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
diffuseColor.rgb = mix(diffuseColor.rgb, mix(grayTone, diffuseColor.rgb, 1.3) * vec3(1.06, 1.025, 0.94), uStyle * 0.6);
`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.22, dirtMask * (uDirtKind == 0 ? 1.0 : 0.0));');
  };
  copy.customProgramCacheKey = () => `болотная-грязь-v8-${dirt}-${cleanTexture ? 'с-текстурой-очистки' : 'обычная'}`;
  (copy as THREE.Material & { userData: Record<string, unknown> }).userData.cleanUniforms = uniforms;
  return copy;
}

export function обновитьГрязь(materials: THREE.Material[], dirt: Грязь, stylized = true) {
  const uniformsOf = (material: THREE.Material) => (material as THREE.Material & { userData: { cleanUniforms?: Record<string, { value: unknown }> } }).userData.cleanUniforms;
  for (const mat of materials) {
    const u = uniformsOf(mat);
    if (!u) continue;
    u.uDirtKind.value = dirt === 'слизь' ? 0 : 1;
    u.uStyle.value = stylized ? 1 : 0;
  }
}

export function установитьЗавершение(materials: THREE.Material[], завершено: boolean) {
  for (const material of materials) {
    const uniforms = (material as THREE.Material & { userData: { cleanUniforms?: Record<string, { value: unknown }> } }).userData.cleanUniforms;
    if (uniforms?.uForceClean) uniforms.uForceClean.value = завершено ? 1 : 0;
  }
}

export function обновитьМатрицуОбъекта(materials: THREE.Material[], inverseWrapperMatrix: THREE.Matrix4) {
  for (const material of materials) {
    const uniforms = (material as THREE.Material & { userData: { cleanUniforms?: Record<string, { value: unknown }> } }).userData.cleanUniforms;
    const target = uniforms?.uWrapperMatrixInv?.value;
    if (target instanceof THREE.Matrix4) target.copy(inverseWrapperMatrix);
  }
}
