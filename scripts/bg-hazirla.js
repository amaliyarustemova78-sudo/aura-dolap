// Arka plan silme modelini (internetsiz çalışan küçük model) uygulamaya paketler.
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const kok = path.join(__dirname, '..');
const hedef = path.join(kok, 'www', 'bg');
execSync('npx esbuild scripts/bg-giris.js --bundle --format=iife --minify --outfile=www/vendor-bg.js', { cwd: kok, stdio: 'inherit' });
const D = path.join(kok, 'node_modules', '@imgly', 'background-removal-data', 'dist');
const res = JSON.parse(fs.readFileSync(path.join(D, 'resources.json'), 'utf8'));
const keep = ['/models/small', '/onnxruntime-web/ort-wasm-simd.wasm', '/onnxruntime-web/ort-wasm.wasm'];
fs.rmSync(hedef, { recursive: true, force: true }); fs.mkdirSync(hedef, { recursive: true });
const out = {}; let toplam = 0;
keep.forEach(k => {
  out[k] = res[k];
  res[k].chunks.forEach(c => { fs.copyFileSync(path.join(D, c.hash), path.join(hedef, c.hash)); toplam += fs.statSync(path.join(hedef, c.hash)).size; });
});
fs.writeFileSync(path.join(hedef, 'resources.json'), JSON.stringify(out));
console.log('arka plan modeli hazır:', (toplam / 1e6).toFixed(1), 'MB');
