(function (root) {
'use strict';
// Düz duvar / zemin önünde çekilmiş parça fotoğrafının arka planını siler.
// Kenarlardan başlayıp arka plana benzeyen renkleri doldurarak (flood fill) şeffaf yapar.
function loadImg(src) {
  return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = src; });
}

function cut(src, opts) {
  opts = opts || {};
  var tol = opts.tol || 28, max = opts.max || 640;
  return loadImg(src).then(function (img) {
    var sc = Math.min(1, max / Math.max(img.width, img.height));
    var W = Math.max(8, Math.round(img.width * sc)), H = Math.max(8, Math.round(img.height * sc));
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, W, H);
    var im = cx.getImageData(0, 0, W, H), d = im.data, N = W * H;

    // Kenar renklerini kümele (duvar + zemin gibi en fazla birkaç ton)
    var seeds = [], centers = [];
    function px(i) { return [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]; }
    function dist(a, b) { var r = a[0] - b[0], g = a[1] - b[1], bb = a[2] - b[2]; return Math.sqrt(r * r * 0.9 + g * g * 1.2 + bb * bb * 0.9); }
    for (var x = 0; x < W; x++) { seeds.push(x); seeds.push((H - 1) * W + x); }
    for (var y = 0; y < H; y++) { seeds.push(y * W); seeds.push(y * W + W - 1); }
    seeds.forEach(function (i) {
      var c = px(i), hit = null;
      for (var k = 0; k < centers.length; k++) if (dist(c, centers[k].c) < tol) { hit = centers[k]; break; }
      if (hit) { hit.n++; for (var j = 0; j < 3; j++) hit.c[j] += (c[j] - hit.c[j]) / hit.n; }
      else if (centers.length < 6) centers.push({ c: c.slice(), n: 1 });
    });
    var total = seeds.length;
    centers = centers.filter(function (k) { return k.n > total * 0.04; });
    if (!centers.length) return { url: src, ok: false };
    // Açık renk (beyaz duvar) zeminde kesmek yerine kartta "multiply" karışımı kullanılır:
    // beyaz zemin kart rengine karışır, açık renkli kıyafet delinmez.
    var light = centers.every(function (k) { var c = k.c, mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]); return (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) > 200 && mx - mn < 28; });
    if (light) return { url: src, ok: false, light: true };

    function bgLike(i) { var c = px(i); for (var k = 0; k < centers.length; k++) if (dist(c, centers[k].c) < tol * 1.25) return true; return false; }
    var mask = new Uint8Array(N), stack = [];
    seeds.forEach(function (i) { if (!mask[i] && bgLike(i)) { mask[i] = 1; stack.push(i); } });
    while (stack.length) {
      var i = stack.pop(), x0 = i % W, c0 = px(i);
      var nb = [x0 > 0 ? i - 1 : -1, x0 < W - 1 ? i + 1 : -1, i - W, i + W];
      for (var t = 0; t < 4; t++) {
        var n = nb[t];
        if (n < 0 || n >= N || mask[n]) continue;
        var cn = px(n);
        // komşuya yumuşak geçiş: hem arka plana benzemeli hem de ani renk değişimi olmamalı
        if (dist(cn, c0) < tol * 0.45 && bgLike(n)) { mask[n] = 1; stack.push(n); }
      }
    }
    var removed = 0; for (var q = 0; q < N; q++) removed += mask[q];
    var frac = removed / N;
    if (frac < 0.06 || frac > 0.93) return { url: src, ok: false };

    // Kenarları yumuşat (3x3 ortalama) ve şeffaflığı uygula
    var minX = W, minY = H, maxX = 0, maxY = 0;
    for (var yy = 0; yy < H; yy++) for (var xx = 0; xx < W; xx++) {
      var idx = yy * W + xx, s = 0, c = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var X = xx + dx, Y = yy + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        s += mask[Y * W + X]; c++;
      }
      var a = Math.round(255 * (1 - s / c));
      d[idx * 4 + 3] = a;
      if (a > 40) { if (xx < minX) minX = xx; if (yy < minY) minY = yy; if (xx > maxX) maxX = xx; if (yy > maxY) maxY = yy; }
    }
    if (maxX <= minX || maxY <= minY) return { url: src, ok: false };
    cx.putImageData(im, 0, 0);
    var pad = 6; minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad); maxX = Math.min(W - 1, maxX + pad); maxY = Math.min(H - 1, maxY + pad);
    var out = document.createElement('canvas'); out.width = maxX - minX + 1; out.height = maxY - minY + 1;
    out.getContext('2d').drawImage(cv, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
    return { url: out.toDataURL('image/png'), ok: true, removed: frac };
  });
}
root.AuraCut = { cut: cut, loadImg: loadImg };
})(typeof window !== 'undefined' ? window : this);
