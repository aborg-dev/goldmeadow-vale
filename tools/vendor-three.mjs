// Copies the parts of three.js the game uses from node_modules into vendor/three, so the site
// works on static hosting (GitHub Pages) without npm. Run with: npm run vendor
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'three');
const dst = join(root, 'vendor', 'three');
const FILES = {
  'build/three.module.min.js': 'three.module.min.js',
  'LICENSE': 'LICENSE',
};
for (const f of ['EffectComposer', 'RenderPass', 'ShaderPass', 'UnrealBloomPass', 'OutputPass', 'Pass', 'MaskPass']) FILES[`examples/jsm/postprocessing/${f}.js`] = `addons/postprocessing/${f}.js`;
for (const f of ['CopyShader', 'LuminosityHighPassShader', 'OutputShader', 'FXAAShader']) FILES[`examples/jsm/shaders/${f}.js`] = `addons/shaders/${f}.js`;
FILES['examples/jsm/utils/BufferGeometryUtils.js'] = 'addons/utils/BufferGeometryUtils.js';

const version = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8')).version;
rmSync(dst, { recursive: true, force: true });
for (const [from, to] of Object.entries(FILES)) {
  mkdirSync(dirname(join(dst, to)), { recursive: true });
  cpSync(join(src, from), join(dst, to));
}
console.log(`Vendored three.js ${version}: ${Object.keys(FILES).length} files -> vendor/three/`);
