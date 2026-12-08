(function (root) {
'use strict';
// Arka plan silme:
// 1) Cihazdaki yapay zeka modeli (AuraBG, internetsiz) parçayı arka plandan ayırır.
// 2) Beyaz ya da düz açık renk duvar önünde, kenarlardan doldurma (flood fill) ile açık renk kıyafetlerin delinmesi önlenir.
// Model yüklenemezse yalnızca 2. yöntem kullanılır.
var MAX = 720;

function loadImg(src) {
  return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = src; });
}
function blobToDataURL(b) { return new Promise(function (res) { var f = new FileReader(); f.onload = function () { res(f.result); }; f.readAsDataURL(b); }); }
function dist(d, i, c) { var r = d[i * 4] - c[0], g = d[i * 4 + 1] - c[1], b = d[i * 4 + 2] - c[2]; return Math.sqrt(r * r * 0.9 + g * g * 1.2 + b * b * 0.9); }

// Kenar renklerini kümeler; zemin düz mü, açık renk mi?
function border(d, W, H, tol) {
  var seeds = [], centers = [];
  for (var x = 0; x < W; x++) { seeds.push(x); seeds.push((H - 1) * W + x); }
  for (var y = 0; y < H; y++) { seeds.push(y * W); seeds.push(y * W + W - 1); }
  seeds.forEach(function (i) {
    var c = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]], hit = null;
    for (var k = 0; k < centers.length; k++) if (dist(d, i, centers[k].c) < tol) { hit = centers[k]; break; }
    if (hit) { hit.n++; for (var j = 0; j < 3; j++) hit.c[j] += (c[j] - hit.c[j]) / hit.n; }
    else if (centers.length < 6) centers.push({ c: c, n: 1 });
  });
  var big = centers.filter(function (k) { return k.n > seeds.length * 0.04; });
  var covered = big.reduce(function (a, k) { return a + k.n; }, 0) / seeds.length;
  var light = big.length > 0 && covered > 0.8 && big.every(function (k) {
    var c = k.c, mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    return (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) > 185 && mx - mn < 32;
  });
  return { seeds: seeds, centers: big, light: light, uniform: covered > 0.8 };
}

// Kenardan başlayıp zemine benzeyen pikselleri işaretler (1 = zemin)
function flood(d, W, H, b, tol) {
  var N = W * H, mask = new Uint8Array(N), stack = [];
  function bg(i) { for (var k = 0; k < b.centers.length; k++) if (dist(d, i, b.centers[k].c) < tol) return true; return false; }
  b.seeds.forEach(function (i) { if (!mask[i] && bg(i)) { mask[i] = 1; stack.push(i); } });
  while (stack.length) {
    var i = stack.pop(), x0 = i % W;
    var nb = [x0 > 0 ? i - 1 : -1, x0 < W - 1 ? i + 1 : -1, i - W, i + W];
    for (var t = 0; t < 4; t++) {
      var n = nb[t]; if (n < 0 || n >= N || mask[n]) continue;
      var r = d[n * 4] - d[i * 4], g = d[n * 4 + 1] - d[i * 4 + 1], bb = d[n * 4 + 2] - d[i * 4 + 2];
      if (Math.sqrt(r * r + g * g + bb * bb) < tol * 0.6 && bg(n)) { mask[n] = 1; stack.push(n); }
    }
  }
  return mask;
}

function modelAlpha(dataUrl, W, H) {
  if (!root.AuraBG) return Promise.resolve(null);
  var base = location.href.replace(/[^/]*$/, '') + 'bg/';
  return root.AuraBG.remove(dataUrl, base).then(blobToDataURL).then(loadImg).then(function (img) {
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, W, H);
    var d = cx.getImageData(0, 0, W, H).data, a = new Uint8ClampedArray(W * H);
    // model açık renk kumaşta kararsız kalır: alfa değerini güçlendir
    for (var i = 0; i < W * H; i++) a[i] = Math.max(0, Math.min(255, (d[i * 4 + 3] - 18) * 4));
    return a;
  }).catch(function () { return null; });
}

function cut(src) {
  return loadImg(src).then(function (img) {
    var sc = Math.min(1, MAX / Math.max(img.width, img.height));
    var W = Math.max(8, Math.round(img.width * sc)), H = Math.max(8, Math.round(img.height * sc));
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, W, H);
    var im = cx.getImageData(0, 0, W, H), d = im.data, N = W * H;
    var b = border(d, W, H, 26);
    var ff = b.uniform && b.centers.length ? flood(d, W, H, b, b.light ? 16 : 24) : null;
    return modelAlpha(cv.toDataURL('image/jpeg', 0.92), W, H).then(function (ma) {
      var alpha = new Uint8ClampedArray(N), i;
      if (ma && b.light && ff) { for (i = 0; i < N; i++) alpha[i] = ff[i] ? Math.min(ma[i], 60) : 255; }
      else if (ma) { for (i = 0; i < N; i++) alpha[i] = ff && ff[i] ? Math.min(ma[i], 40) : ma[i]; }
      else if (ff) { for (i = 0; i < N; i++) alpha[i] = ff[i] ? 0 : 255; }
      else return { url: src, ok: false };
      var minX = W, minY = H, maxX = 0, maxY = 0, kept = 0;
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
        var s = 0, c = 0;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; s += alpha[Y * W + X]; c++;
        }
        var a = Math.round(s / c), idx = y * W + x; d[idx * 4 + 3] = a;
        if (a > 60) { kept++; if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
      }
      var frac = kept / N;
      if (frac < 0.04 || frac > 0.97 || maxX <= minX) return { url: src, ok: false };
      cx.putImageData(im, 0, 0);
      var pad = 6; minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad); maxX = Math.min(W - 1, maxX + pad); maxY = Math.min(H - 1, maxY + pad);
      var out = document.createElement('canvas'); out.width = maxX - minX + 1; out.height = maxY - minY + 1;
      out.getContext('2d').drawImage(cv, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
      return { url: out.toDataURL('image/png'), ok: true, model: !!ma };
    });
  });
}
root.AuraCut = { cut: cut, loadImg: loadImg };
})(typeof window !== 'undefined' ? window : this);
