// "npx cap add android" sonrası Android projesine Aura Dolap ayarlarını uygular.
const fs = require('fs'), path = require('path');
const kok = path.join(__dirname, '..');
const app = path.join(kok, 'android', 'app');
const res = path.join(app, 'src', 'main', 'res');
function oku(p) { return fs.readFileSync(p, 'utf8'); }
function yaz(p, s) { fs.writeFileSync(p, s); console.log('güncellendi:', path.relative(kok, p)); }

// 1) Kamera izni (fotoğraf çekmek için)
const manifest = path.join(app, 'src', 'main', 'AndroidManifest.xml');
let m = oku(manifest);
if (!m.includes('android.permission.CAMERA')) {
  m = m.replace('</manifest>', '    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>');
  yaz(manifest, m);
}

// 2) Sürüm numarası: package.json sürümü + derleme numarası
const surum = require(path.join(kok, 'package.json')).version;
const derleme = parseInt(process.env.GITHUB_RUN_NUMBER || '1', 10);
const gradle = path.join(app, 'build.gradle');
let g = oku(gradle);
g = g.replace(/versionCode\s+\d+/, 'versionCode ' + derleme).replace(/versionName\s+"[^"]*"/, 'versionName "' + surum + '"');
yaz(gradle, g);

// 3) Simgeler ve açılış rengi
const b64 = (ad) => Buffer.from(oku(path.join(kok, 'ikon', ad + '.png.b64')).trim(), 'base64');
const onPlan = b64('on-plan'), tam = b64('tam'), acilis = b64('acilis');
let sayac = 0;
for (const d of fs.readdirSync(res)) {
  const klasor = path.join(res, d);
  if (d.startsWith('mipmap-') && d !== 'mipmap-anydpi-v26') {
    fs.writeFileSync(path.join(klasor, 'ic_launcher.png'), tam);
    fs.writeFileSync(path.join(klasor, 'ic_launcher_round.png'), tam);
    fs.writeFileSync(path.join(klasor, 'ic_launcher_foreground.png'), onPlan);
    sayac++;
  }
  if (d.startsWith('drawable') && fs.existsSync(path.join(klasor, 'splash.png'))) {
    fs.writeFileSync(path.join(klasor, 'splash.png'), acilis);
  }
}
console.log('simge klasörü:', sayac);
const arka = path.join(res, 'values', 'ic_launcher_background.xml');
if (fs.existsSync(arka)) yaz(arka, oku(arka).replace(/#[0-9A-Fa-f]{6}/, '#6D1A36'));
