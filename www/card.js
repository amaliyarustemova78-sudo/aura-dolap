(function (root) {
'use strict';
// Kombini Pinterest tarzı bir kart olarak çizer (1080x1350).
var W = 1080, H = 1350, BG = '#f4ece6', INK = '#2a0f19', SOFT = '#7a5560', ACC = '#7a1f3d';

function layout(s) {
  var left = [], right = [];
  var top = s.katman || s.ust;
  if (top) left.push({ it: top, w: 1.05 });
  if (s.elbise) left.push({ it: s.elbise, w: s.alt ? 1.3 : 1.75 });
  if (s.alt) left.push({ it: s.alt, w: 1.35 });
  if (s.ayak) left.push({ it: s.ayak, w: 0.55 });
  if (s.dis) right.push({ it: s.dis, w: 1.5 });
  if (s.katman && s.ust) right.push({ it: s.ust, w: 0.95 });
  if (s.canta) right.push({ it: s.canta, w: 0.75 });
  ['aks1', 'aks2', 'aks3'].forEach(function (k) { if (s[k]) right.push({ it: s[k], w: 0.42 }); });
  if (!right.length && left.length > 2) right.push(left.splice(left.length - 1, 1)[0]);
  return { left: left, right: right };
}

function roundRect(cx, x, y, w, h, r) {
  cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r);
  cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath();
}

function drawCell(cx, cell, x, y, w, h, colors, style) {
  var pad = 14; x += pad; y += pad; w -= pad * 2; h -= pad * 2;
  if (cell.img && style === 'kolaj') {
    // Pinterest kolajı: her parça kendi beyaz, yuvarlak köşeli karesinde
    cx.save(); cx.shadowColor = 'rgba(42,15,25,.12)'; cx.shadowBlur = 18; cx.shadowOffsetY = 4;
    cx.fillStyle = '#fff'; roundRect(cx, x, y, w, h, 26); cx.fill(); cx.restore();
    cx.save(); roundRect(cx, x + 10, y + 10, w - 20, h - 20, 20); cx.clip();
    var iw = cell.img.width, ih = cell.img.height, ip = 10, bw = w - 2 * ip, bh = h - 2 * ip;
    var ra = (iw / ih) / (bw / bh), fit = cell.studio || ra > 1.4 || ra < 1 / 1.4;
    var k = fit ? Math.min(bw / iw, bh / ih) : Math.max(bw / iw, bh / ih);
    var dw = iw * k, dh = ih * k;
    cx.drawImage(cell.img, x + ip + (bw - dw) / 2, y + ip + (bh - dh) / 2, dw, dh);
    cx.restore();
    return;
  }
  if (cell.img) {
    var iw = cell.img.width, ih = cell.img.height, k = Math.min(w / iw, h / ih);
    var dw = iw * k, dh = ih * k, dx = x + (w - dw) / 2, dy = y + (h - dh) / 2;
    cx.save();
    if (!cell.cut) cx.globalCompositeOperation = 'multiply'; // kesilemediyse beyaz zemin kartla kaynaşsın
    if (!cell.cut) { roundRect(cx, dx, dy, dw, dh, 18); cx.clip(); }
    cx.drawImage(cell.img, dx, dy, dw, dh);
    cx.restore();
  } else {
    var sw = Math.min(w, h) * 0.62, sx = x + (w - sw) / 2, sy = y + (h - sw) / 2 - 16;
    cx.fillStyle = colors[cell.it.color] || '#ccc'; roundRect(cx, sx, sy, sw, sw, 28); cx.fill();
    cx.fillStyle = SOFT; cx.font = '600 26px Nunito, sans-serif'; cx.textAlign = 'center';
    cx.fillText(cell.it.name, x + w / 2, sy + sw + 38, w);
  }
}

function column(cx, list, x, y, w, h, colors, style) {
  var tot = list.reduce(function (a, c) { return a + c.w; }, 0) || 1, cy = y;
  list.forEach(function (c) { var ch = h * c.w / tot; drawCell(cx, c, x, cy, w, ch, colors, style); cy += ch; });
}

// slots: {ust, alt, ...}, info: {title, sub}, imgFor(item) -> Promise<{img, cut}|null>
function render(slots, info, imgFor, colors) {
  var L = layout(slots), all = L.left.concat(L.right);
  return Promise.all(all.map(function (c) {
    return imgFor(c.it).then(function (r) { if (r) { c.img = r.img; c.cut = r.cut; c.studio = r.studio; } }, function () {});
  })).then(function () {
    return (document.fonts && document.fonts.load ? Promise.all([document.fonts.load('600 64px "Cormorant Garamond"'), document.fonts.load('600 28px Nunito')]) : Promise.resolve()).catch(function () {});
  }).then(function () {
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var cx = cv.getContext('2d');
    cx.fillStyle = BG; cx.fillRect(0, 0, W, H);
    cx.fillStyle = INK; cx.textAlign = 'left'; cx.font = '600 64px "Cormorant Garamond", Georgia, serif';
    cx.fillText(info.title || 'Kombinim', 64, 112);
    if (info.sub) { cx.fillStyle = SOFT; cx.font = '600 28px Nunito, sans-serif'; cx.fillText(info.sub, 66, 158, W - 130); }
    cx.strokeStyle = 'rgba(122,31,61,.25)'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(64, 190); cx.lineTo(W - 64, 190); cx.stroke();
    var top = 210, bottom = H - 110, gap = 30;
    if (L.right.length) {
      column(cx, L.left, 50, top, 590, bottom - top, colors, info.style);
      column(cx, L.right, 50 + 590 + gap, top, W - 50 - 590 - gap - 50, bottom - top, colors, info.style);
    } else column(cx, L.left, 190, top, 700, bottom - top, colors, info.style);
    // renk paleti
    var seen = {}, cols = [];
    all.forEach(function (c) { if (!seen[c.it.color]) { seen[c.it.color] = 1; cols.push(c.it.color); } });
    cols.slice(0, 6).forEach(function (c, i) {
      var r = 22, x = W - 70 - i * 58, y = H - 60;
      cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.fillStyle = colors[c] || '#ccc'; cx.fill();
      cx.lineWidth = 2; cx.strokeStyle = 'rgba(42,15,25,.15)'; cx.stroke();
    });
    cx.fillStyle = ACC; cx.font = 'italic 600 34px "Cormorant Garamond", Georgia, serif'; cx.textAlign = 'left';
    cx.fillText('Aura Dolap', 64, H - 48);
    return cv.toDataURL('image/jpeg', 0.92);
  });
}
root.AuraCard = { render: render, layout: layout };
})(typeof window !== 'undefined' ? window : this);
