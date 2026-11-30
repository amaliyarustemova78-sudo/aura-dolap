// Yazı tiplerini paketten www/fonts içine kopyalar ve fonts.css üretir (internetsiz çalışsın diye).
const fs = require('fs'), path = require('path');
const kok = path.join(__dirname, '..');
const out = path.join(kok, 'www', 'fonts');
fs.mkdirSync(out, { recursive: true });
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const istek = [
  ['cormorant-garamond', 'Cormorant Garamond', 600, 'normal'],
  ['nunito', 'Nunito', 400, 'normal'], ['nunito', 'Nunito', 700, 'normal']
];
let css = '';
for (const [paket, aile, agirlik, stil] of istek) {
  for (const [alt, aralik] of [['latin', LATIN], ['latin-ext', LATIN_EXT]]) {
    const ad = `${paket}-${alt}-${agirlik}-${stil}.woff2`;
    const kaynak = path.join(kok, 'node_modules', '@fontsource', paket, 'files', ad);
    if (!fs.existsSync(kaynak)) { console.warn('yazı tipi yok, atlandı:', ad); continue; }
    fs.copyFileSync(kaynak, path.join(out, ad));
    css += `@font-face{font-family:"${aile}";font-style:${stil};font-weight:${agirlik};font-display:swap;src:url(fonts/${ad}) format("woff2");unicode-range:${aralik}}\n`;
  }
}
fs.writeFileSync(path.join(kok, 'www', 'fonts.css'), css);
console.log('yazı tipleri hazır:', css.split('\n').filter(Boolean).length, 'tanım');
