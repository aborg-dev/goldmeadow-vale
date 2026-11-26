// Procedural low-resolution "pixel" textures, applied with nearest-neighbour filtering through
// triplanar mapping so no UVs are needed. They modulate the existing vertex/instance colours, giving
// low-poly surfaces the crunchy hand-painted look of planks, stone, bark, needles and soil.
import * as THREE from 'three';

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const clamp = (v) => Math.max(0, Math.min(255, v));

function canvasTex(size, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = size[0]; c.height = size[1];
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size[0], size[1]);
  const px = (x, y, v) => { x = ((x % size[0]) + size[0]) % size[0]; y = ((y % size[1]) + size[1]) % size[1]; const k = (y * size[0] + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = clamp(v); img.data[k + 3] = 255; };
  const get = (x, y) => { x = ((x % size[0]) + size[0]) % size[0]; y = ((y % size[1]) + size[1]) % size[1]; return img.data[(y * size[0] + x) * 4]; };
  for (let i = 0; i < size[0] * size[1]; i++) img.data[i * 4 + 3] = 255;
  draw(px, get, size[0], size[1]);
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = opts.noMips ? THREE.NearestFilter : THREE.NearestMipmapLinearFilter;
  t.generateMipmaps = !opts.noMips;
  t.anisotropy = 4;
  return t;
}
const noiseFill = (px, w, h, base, amp) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px(x, y, base + (rnd() - 0.5) * amp); };

const T = {};
function build() {
  if (T.ground) return;
  // soil / turf: speckles, small tufts and pebbles
  T.ground = canvasTex([64, 64], (px, get, w, h) => {
    noiseFill(px, w, h, 128, 26);
    for (let i = 0; i < 90; i++) { const x = rnd() * w | 0, y = rnd() * h | 0, l = 2 + rnd() * 3 | 0, v = rnd() < 0.5 ? 150 : 104; for (let k = 0; k < l; k++) px(x, y - k, v + k * 4); }
    for (let i = 0; i < 26; i++) { const x = rnd() * w | 0, y = rnd() * h | 0; px(x, y, 92); px(x + 1, y, 100); px(x, y + 1, 110); }
    for (let i = 0; i < 12; i++) { const x = rnd() * w | 0, y = rnd() * h | 0; px(x, y, 165); px(x + 1, y, 150); }
  });
  // rock: blotches + cracks
  T.rock = canvasTex([64, 64], (px, get, w, h) => {
    noiseFill(px, w, h, 128, 14);
    for (let i = 0; i < 40; i++) { const cx = rnd() * w, cy = rnd() * h, r = 2 + rnd() * 6, v = (rnd() - 0.5) * 36; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y < r * r) px(cx + x | 0, cy + y | 0, get(cx + x | 0, cy + y | 0) + v); }
    for (let i = 0; i < 7; i++) { let x = rnd() * w, y = rnd() * h; const dx = rnd() - 0.5, dy = rnd() - 0.5; for (let k = 0; k < 18; k++) { px(x | 0, y | 0, 70); x += dx * 2 + (rnd() - 0.5); y += dy * 2 + (rnd() - 0.5); } }
  });
  // planks: horizontal boards with seams, grain and nails
  T.planks = canvasTex([64, 64], (px, get, w, h) => {
    for (let b = 0; b < 4; b++) {
      const shade = 118 + (rnd() - 0.5) * 30, y0 = b * 16;
      for (let y = 0; y < 16; y++) for (let x = 0; x < w; x++) px(x, y0 + y, shade + (rnd() - 0.5) * 12 + Math.sin((x + b * 13) * 0.35 + y * 0.9) * 6);
      for (let x = 0; x < w; x++) { px(x, y0, 72); px(x, y0 + 15, 92); }
      for (let g = 0; g < 4; g++) { const gy = y0 + 2 + rnd() * 12 | 0, gx = rnd() * w | 0, l = 8 + rnd() * 20 | 0; for (let k = 0; k < l; k++) px(gx + k, gy, shade - 22); }
      const joint = rnd() * w | 0; for (let y = 1; y < 15; y++) px(joint, y0 + y, 78);
      px(joint + 3, y0 + 4, 60); px(joint + 3, y0 + 11, 60); px(joint - 3, y0 + 4, 60); px(joint - 3, y0 + 11, 60);
    }
  });
  // dressed stone blocks with mortar
  T.bricks = canvasTex([64, 64], (px, get, w, h) => {
    for (let row = 0; row < 4; row++) {
      const off = row % 2 ? 10 : 0;
      for (let col = -1; col < 3; col++) {
        const x0 = col * 21 + off, v = 128 + (rnd() - 0.5) * 34;
        for (let y = 1; y < 16; y++) for (let x = 1; x < 21; x++) px(x0 + x, row * 16 + y, v + (rnd() - 0.5) * 16 - (y > 13 || x > 18 ? 14 : 0) + (y < 3 ? 10 : 0));
        for (let y = 0; y < 16; y++) px(x0, row * 16 + y, 78);
      }
      for (let x = 0; x < w; x++) px(x, row * 16, 74);
    }
  });
  // lime plaster: soft mottling, the odd crack
  T.plaster = canvasTex([64, 64], (px, get, w, h) => {
    noiseFill(px, w, h, 132, 10);
    for (let i = 0; i < 30; i++) { const cx = rnd() * w, cy = rnd() * h, r = 3 + rnd() * 7, v = (rnd() - 0.5) * 16; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y < r * r) px(cx + x | 0, cy + y | 0, get(cx + x | 0, cy + y | 0) + v); }
    for (let i = 0; i < 3; i++) { let x = rnd() * w, y = rnd() * h; for (let k = 0; k < 10; k++) { px(x | 0, y | 0, 96); x += (rnd() - 0.3) * 2; y += rnd() * 1.5; } }
  });
  // roof shingles / slates
  T.shingle = canvasTex([64, 64], (px, get, w, h) => {
    for (let row = 0; row < 8; row++) {
      const off = row % 2 ? 4 : 0;
      for (let col = -1; col < 9; col++) {
        const v = 124 + (rnd() - 0.5) * 40;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) px(col * 8 + off + x, row * 8 + y, v + (rnd() - 0.5) * 10 + (y > 5 ? -26 : 0) + (x === 7 ? -30 : 0));
      }
    }
  });
  // bark: vertical furrows
  T.bark = canvasTex([32, 64], (px, get, w, h) => {
    for (let x = 0; x < w; x++) { const v = 122 + (rnd() - 0.5) * 40; for (let y = 0; y < h; y++) px(x, y, v + (rnd() - 0.5) * 18 + Math.sin(y * 0.4 + x) * 6); }
    for (let i = 0; i < 14; i++) { const x = rnd() * w | 0, y = rnd() * h | 0, l = 4 + rnd() * 14 | 0; for (let k = 0; k < l; k++) px(x + (k % 5 === 0 ? 1 : 0), y + k, 64); }
  });
  // needles / leaves: clumps of light and dark
  T.leaves = canvasTex([64, 64], (px, get, w, h) => {
    noiseFill(px, w, h, 112, 24);
    for (let i = 0; i < 140; i++) { const x = rnd() * w | 0, y = rnd() * h | 0, v = rnd() < 0.55 ? 160 : 72, l = 1 + rnd() * 3 | 0; for (let k = 0; k < l; k++) { px(x + k, y + k, v); px(x - k, y + k, v - 10); } }
  });
  // cobblestones: rounded setts in staggered rows, lit from the top-left, with dark mortar between
  T.cobble = canvasTex([64, 64], (px, get, w, h) => {
    noiseFill(px, w, h, 52, 10);
    for (let row = 0; row < 8; row++) {
      let x = row % 2 ? -4 : 0;
      while (x < w) {
        const sw = 6 + (rnd() * 4 | 0), y0 = row * 8, v = 118 + (rnd() - 0.5) * 50;
        for (let y = 1; y < 7; y++) for (let k = 1; k < sw; k++) {
          const ex = Math.min(k - 1, sw - 1 - k), ey = Math.min(y - 1, 6 - y);
          if (ex + ey < 1) continue; // round the corners
          const lit = (y < 3 ? 14 : y > 5 ? -18 : 0) + (k < 3 ? 8 : k > sw - 3 ? -12 : 0);
          px(x + k, y0 + y, v + lit + (rnd() - 0.5) * 14);
        }
        x += sw;
      }
    }
  });
  // herringbone brick: 2:1 bricks laid in a zig-zag, with mortar lines
  T.herring = canvasTex([64, 64], (px, get, w, h) => {
    const S = 4, shade = new Map();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const a = Math.floor(x / S), b = Math.floor(y / S), k = (((a - b) % 4) + 4) % 4;
      let x0, y0;
      if (k === 0) { x0 = a * S; y0 = b * S; } else if (k === 1) { x0 = (a - 1) * S; y0 = b * S; } else if (k === 2) { x0 = a * S; y0 = (b - 1) * S; } else { x0 = a * S; y0 = b * S; }
      const id = x0 * 131 + y0 * 7 + k;
      if (!shade.has(id)) shade.set(id, 128 + (rnd() - 0.5) * 40);
      const edge = x === x0 || y === y0;
      px(x, y, edge ? 70 : shade.get(id) + (rnd() - 0.5) * 12 + (y === y0 + 1 ? 8 : 0));
    }
  });
  // fabric / skin: a subtle weave
  T.fabric = canvasTex([32, 32], (px, get, w, h) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px(x, y, 128 + ((x + y) % 2 ? 6 : -6) + (rnd() - 0.5) * 16);
  });
}

// ---------------- material injection ----------------
const shared = { tex: null };
const KIND = { ground: 0, rock: 1, planks: 2, bricks: 3, plaster: 4, shingle: 5, bark: 6, leaves: 7, fabric: 8, atlas: 9, cobble: 10, herring: 11 };
const SCALE = { herring: 0.5, cobble: 0.42, ground: 0.55, rock: 0.35, planks: 0.5, bricks: 0.42, plaster: 0.4, shingle: 0.6, bark: 0.9, leaves: 0.6, fabric: 1.6, atlas: 0.5 };
const STRENGTH = { herring: 1.3, cobble: 1.55, ground: 1.5, rock: 1.4, planks: 1.25, bricks: 1.25, plaster: 0.9, shingle: 1.35, bark: 1.4, leaves: 1.6, fabric: 0.55, atlas: 1.2 };

const GLSL_TRI = `
vec3 triSample(sampler2D t, vec3 p, vec3 n, float sc) {
  vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z + 1e-4);
  vec3 a = texture2D(t, p.zy * sc).rgb, b = texture2D(t, p.xz * sc).rgb, c = texture2D(t, p.xy * sc).rgb;
  return a * w.x + b * w.y + c * w.z;
}`;

const DITHER = `
float bayer4(vec2 p) {
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y * 4;
  float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[i] + 0.5) / 16.0;
}`;

/**
 * Give a Lambert material a pixel texture. kind: one of KIND. space: 'world' (static scenery; terrain and
 * props) or 'local' (moving / instanced boxes: the texture sticks to the object and follows its scale).
 */
export function texturize(mat, kind, space = 'world') {
  if (typeof document === 'undefined') return mat; // headless world build (no canvas)
  if (!mat || mat.userData.pix) return mat;
  build();
  mat.userData.pix = kind;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.onBeforeCompile = (sh, r) => {
    if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev(sh, r);
    sh.uniforms.tPix = { value: kind === 'atlas' ? T.planks : T[kind] };
    if (kind === 'ground') sh.uniforms.tPixB = { value: T.rock };
    if (kind === 'atlas') { sh.uniforms.tPixB = { value: T.bricks }; sh.uniforms.tPixC = { value: T.plaster }; sh.uniforms.tPixD = { value: T.fabric }; }
    sh.vertexShader = 'varying vec3 vPixP; varying vec3 vPixN; varying vec3 vPixW;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec4 pw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          pw = instanceMatrix * pw;
        #endif
        vPixW = (modelMatrix * pw).xyz;
        ${space === 'local' ? `
        mat4 pm = modelMatrix;
        #ifdef USE_INSTANCING
          pm = modelMatrix * instanceMatrix;
        #endif
        vec3 sc = vec3(length(pm[0].xyz), length(pm[1].xyz), length(pm[2].xyz));
        vPixP = position * sc + vec3(pm[3].x * 0.37, pm[3].y * 0.11, pm[3].z * 0.23);
        vPixN = normal;` : `
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vPixP = wp.xyz;
        mat3 nm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          nm = nm * mat3(instanceMatrix);
        #endif
        vPixN = normalize(nm * normal);`}
      }`);
    const atlasPick = kind === 'atlas' ? `
      vec3 ic = vec3(1.0);
      #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
        ic = vColor;
      #endif
      float mx = max(ic.r, max(ic.g, ic.b)), mn = min(ic.r, min(ic.g, ic.b)), sat = (mx - mn) / max(mx, 1e-3);
      vec3 px;
      if (sat < 0.16 && mx < 0.78) px = triSample(tPixB, vPixP, vPixN, 0.42);           // grey -> stone blocks
      else if (mx > 0.68 && sat < 0.4) px = triSample(tPixC, vPixP, vPixN, 0.4);        // pale -> plaster
      else if (ic.r >= ic.g && ic.g >= ic.b && mx < 0.7) px = triSample(tPix, vPixP, vPixN, 0.5); // browns -> planks
      else px = triSample(tPixD, vPixP, vPixN, 1.2);
    ` : `vec3 px = triSample(tPix, vPixP, vPixN, ${SCALE[kind].toFixed(3)});`;
    sh.fragmentShader = 'uniform sampler2D tPix;' + (kind === 'atlas' ? 'uniform sampler2D tPixB; uniform sampler2D tPixC; uniform sampler2D tPixD;' : kind === 'ground' ? 'uniform sampler2D tPixB;' : '') +
      '\nvarying vec3 vPixP; varying vec3 vPixN; varying vec3 vPixW;\n' + GLSL_TRI + DITHER + '\n' +
      sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        ${atlasPick}
        ${kind === 'ground' ? `
        // steep ground turns to rock
        float steep = smoothstep(0.55, 0.8, 1.0 - abs(vPixN.y));
        px = mix(px, triSample(tPixB, vPixP, vPixN, 0.3) * vec3(0.92), steep);` : ''}
        diffuseColor.rgb *= max(mix(vec3(1.0), px * 2.0, ${STRENGTH[kind].toFixed(2)}), vec3(0.25));
        // fade out (dithered) whatever is right in front of the camera, so it never fills the screen
        ${kind === 'ground' ? '' : `float camFade = smoothstep(${kind === 'leaves' ? '2.2, 5.0' : kind === 'bark' ? '1.4, 3.6' : '0.5, 1.3'}, distance(vPixW, cameraPosition));
        if (camFade < 0.999 && camFade < bayer4(gl_FragCoord.xy)) discard;`}
      }`);
  };
  mat.customProgramCacheKey = () => prevKey() + '|pix_' + kind + '_' + space;
  mat.needsUpdate = true;
  return mat;
}
