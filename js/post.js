// Post-processing: depth-based height fog with sun in-scattering, screen-space god rays,
// and a moody colour grade (split toning, contrast, film grain, vignette).
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export class FogPass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null }, tDepth: { value: null },
        uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
        uFogColor: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uDensity: { value: 0.012 }, uFalloff: { value: 0.045 }, uSunUV: { value: new THREE.Vector2(0.5, 0.5) }, uRays: { value: 0 }, uTime: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse, tDepth;
        uniform mat4 uProjInv, uCamWorld; uniform vec3 uCamPos, uFogColor, uSunColor, uSunDir;
        uniform float uDensity, uFalloff, uRays, uTime; uniform vec2 uSunUV;
        varying vec2 vUv;
        vec3 worldAt(vec2 uv, float d) {
          vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); v /= v.w;
          return (uCamWorld * v).xyz;
        }
        void main() {
          vec4 col = texture2D(tDiffuse, vUv);
          float d = texture2D(tDepth, vUv).x;
          bool sky = d >= 0.99999;
          vec3 wp = worldAt(vUv, sky ? 0.9999 : d);
          vec3 rd = normalize(wp - uCamPos);
          float L = sky ? 2500.0 : length(wp - uCamPos);
          // exponential height fog integrated along the view ray (reference height ~2)
          float k = uFalloff, h0 = uCamPos.y - 2.0;
          float fog = abs(rd.y) > 1e-3 ? uDensity * exp(-k * h0) * (1.0 - exp(-k * rd.y * L)) / (k * rd.y) : uDensity * exp(-k * h0) * L;
          fog += min(L, 700.0) * 0.0006;
          fog = max(fog, 0.0);
          float T = exp(-fog);
          if (sky) T = mix(T, 1.0, 0.35);
          float sunAmt = pow(max(dot(rd, uSunDir), 0.0), 5.0);
          vec3 fc = mix(uFogColor, uSunColor * 1.15, sunAmt * 0.55);
          vec3 c = col.rgb * T + fc * (1.0 - T);
          // god rays: march toward the sun, counting unoccluded sky
          if (uRays > 0.001) {
            vec2 dir = (uSunUV - vUv); float len = length(dir);
            vec2 stp = dir / 28.0; vec2 p = vUv + stp * fract(sin(dot(vUv, vec2(12.9898, 78.233)) + uTime) * 43758.5453);
            float acc = 0.0, w = 1.0;
            for (int i = 0; i < 28; i++) {
              if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) acc += step(0.99999, texture2D(tDepth, p).x) * w;
              w *= 0.955; p += stp;
            }
            acc /= 14.0;
            float fall = exp(-len * 2.2);
            c += uSunColor * acc * fall * uRays;
          }
          gl_FragColor = vec4(c, col.a);
        }`,
      depthWrite: false, depthTest: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }
  update(env, t) {
    const u = this.material.uniforms, cam = this.camera;
    u.uProjInv.value.copy(cam.projectionMatrixInverse); u.uCamWorld.value.copy(cam.matrixWorld); u.uCamPos.value.copy(cam.position);
    u.uFogColor.value.copy(env.fogColor); u.uSunColor.value.copy(env.sunColor);
    u.uSunDir.value.copy(env.sunUp ? env.sunDir : env.moonDir);
    u.uDensity.value = env.fogDensity; u.uFalloff.value = env.fogFalloff; u.uTime.value = t % 100;
    // sun position on screen for the rays
    const sp = new THREE.Vector3().copy(cam.position).addScaledVector(env.sunDir, 500).project(cam);
    u.uSunUV.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).dot(env.sunDir);
    const golden = 1 + 1.5 * Math.exp(-Math.pow(env.sunDir.y / 0.18, 2));
    u.uRays.value = env.sunDir.y > -0.03 && sp.z < 1 ? Math.max(0, facing) * 0.32 * golden * (1 - env.cloud * 0.85) : 0;
  }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture; u.tDepth.value = readBuffer.depthTexture;
    if (this.renderToScreen) renderer.setRenderTarget(null);
    else { renderer.setRenderTarget(writeBuffer); if (this.clear) renderer.clear(); }
    this.fsQuad.render(renderer);
  }
  dispose() { this.material.dispose(); this.fsQuad.dispose(); }
}

/** Colour grade in linear HDR, before tone mapping. */
export const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uNight: { value: 0 }, uVig: { value: 0.38 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uNight, uVig; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uTime * 13.7) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // split toning: cool teal shadows, warm highlights
      vec3 shadowTint = mix(vec3(0.86, 0.97, 1.08), vec3(0.75, 0.88, 1.2), uNight);
      vec3 hiTint = vec3(1.06, 1.0, 0.9);
      float k = smoothstep(0.05, 0.9, l);
      c *= mix(shadowTint, hiTint, k);
      // slightly muted greens and an earthy palette
      c = mix(vec3(l), c, mix(0.9, 0.62, uNight));
      // gentle S-curve contrast in log-ish space
      c = pow(c, vec3(1.06));
      // vignette + grain
      vec2 d = vUv - 0.5; c *= 1.0 - dot(d, d) * uVig * 2.2;
      c += (hash(vUv * 1000.0) - 0.5) * 0.012 * (0.6 + uNight * 0.5);
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};
