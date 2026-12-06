(function (root) {
'use strict';

var NEUTRALS = ['Siyah', 'Beyaz', 'Krem', 'Bej', 'Gri', 'Lacivert', 'Kahve'];
var COLORS = {
  'Siyah': '#1c1417', 'Beyaz': '#f6f1ec', 'Krem': '#efe3cf', 'Bej': '#d6bf9f', 'Gri': '#9a9498',
  'Lacivert': '#1f2a4d', 'Kahve': '#6b4a3a', 'Bordo': '#6d1a36', 'Kırmızı': '#b3222f',
  'Pembe': '#e58aa5', 'Pudra': '#efc3cd', 'Mor': '#6b3f86', 'Yeşil': '#3f7a58', 'Haki': '#7b7a4a',
  'Mavi': '#4d7bb3', 'Sarı': '#e3b93c', 'Turuncu': '#d9772f', 'Altın': '#c9a66b', 'Desenli': '#b98a9a'
};
var TYPES = {
  ust: 'Üst (gömlek, body, kazak, tişört)',
  katman: 'Katman (blazer, hırka, ceket)',
  alt: 'Alt (etek, pantolon)',
  elbise: 'Elbise',
  dis: 'Dış giyim (kaban, palto, mont)',
  ayak: 'Ayakkabı ve çizme',
  canta: 'Çanta',
  aksesuar: 'Aksesuar'
};
var TYPE_SHORT = { ust: 'Üst', katman: 'Katman', alt: 'Alt', elbise: 'Elbise', dis: 'Dış giyim', ayak: 'Ayakkabı', canta: 'Çanta', aksesuar: 'Aksesuar' };
var SEASONS = { hepsi: 'Her mevsim', yaz: 'Yazlık', kis: 'Kışlık' };
var SLOT_TYPES = { ust: ['ust', 'katman'], katman: ['katman'], alt: ['alt'], elbise: ['elbise'], dis: ['dis'], ayak: ['ayak'], canta: ['canta'], aks1: ['aksesuar'], aks2: ['aksesuar'], aks3: ['aksesuar'] };
var SLOT_LABEL = { ust: 'Üst', katman: 'Katman', alt: 'Alt', elbise: 'Elbise', dis: 'Dış giyim', ayak: 'Ayakkabı', canta: 'Çanta', aks1: 'Aksesuar', aks2: 'Aksesuar', aks3: 'Aksesuar' };
var SLOT_ORDER = ['dis', 'katman', 'ust', 'elbise', 'alt', 'ayak', 'canta', 'aks1', 'aks2', 'aks3'];
var AKS_TUR = { kupe: 'Küpe', kolye: 'Kolye', saat: 'Saat', bileklik: 'Bileklik', yuzuk: 'Yüzük', kemer: 'Kemer', sal: 'Şal ya da atkı', bere: 'Bere ya da şapka', eldiven: 'Eldiven', toka: 'Saç aksesuarı', gozluk: 'Gözlük' };
var METAL = { altin: 'Altın', gumus: 'Gümüş', yok: 'Metal yok' };

// Kombine en fazla üç aksesuar ekler: her türden bir tane, altın ve gümüş karışmaz
function pickAccessories(slots, pool, mode, temp, refs, seed) {
  var max = mode === 'tam_prova' ? 1 : 3, chosen = [], used = {}, metal = null;
  var lower = slots.alt || slots.elbise;
  var cands = pool.filter(function (a) {
    var t = a.aksTur || 'diger';
    if (t === 'kemer' && (!lower || (slots.alt && slots.alt.spor) || (slots.alt && slots.alt.altTur === 'sort'))) return false;
    if ((t === 'sal' || t === 'eldiven' || t === 'bere') && temp >= 10) return false;
    if (mode === 'tam_prova' && t !== 'saat' && t !== 'toka') return false;
    return true;
  }).map(function (a) { return { a: a, s: avgScore(a, refs) + modeCheck(a, mode, temp).adj + (hash(seed + a.id) % 12) + ((a.aksTur === 'sal' || a.aksTur === 'eldiven') && temp < 5 ? 15 : 0) }; })
    .sort(function (x, y) { return y.s - x.s; });
  cands.forEach(function (c) {
    if (chosen.length >= max) return;
    var t = c.a.aksTur || 'diger', m = c.a.metal && c.a.metal !== 'yok' ? c.a.metal : null;
    if (used[t] || (m && metal && m !== metal)) return;
    chosen.push(c.a); used[t] = 1; if (m) metal = metal || m;
  });
  chosen.forEach(function (a, i) { slots['aks' + (i + 1)] = a; });
  return chosen;
}

function pk(a, b) { return a < b ? a + '+' + b : b + '+' + a; }
var GOOD = {};
GOOD[pk('Bordo', 'Pembe')] = 85; GOOD[pk('Bordo', 'Pudra')] = 92; GOOD[pk('Pembe', 'Pudra')] = 80;
GOOD[pk('Altın', 'Bordo')] = 88; GOOD[pk('Altın', 'Pudra')] = 80; GOOD[pk('Mor', 'Pudra')] = 70;
GOOD[pk('Altın', 'Yeşil')] = 70; GOOD[pk('Haki', 'Yeşil')] = 60; GOOD[pk('Mavi', 'Sarı')] = 55;

var MODES = { gunluk: 'Sıradan gün', okul: 'Okul', ders_prova: 'Dersten sonra prova', tam_prova: 'Tam gün prova', dugun: 'Düğün (görevli)', kamera: 'Kamera önü' };
var LIGHT = ['Beyaz', 'Krem'];

// Bir parçanın seçilen moda ve sıcaklığa uygunluğu: ok=false ise hiç önerilmez
function modeCheck(it, mode, temp) {
  var r = { ok: true, adj: 0, warn: null };
  mode = mode || 'gunluk';
  var mini = it.boy === 'mini' && (it.type === 'alt' || it.type === 'elbise');
  if (mini && (mode === 'ders_prova' || mode === 'tam_prova' || mode === 'dugun')) r.ok = false;
  if (it.dekolte && mode === 'dugun') r.ok = false;
  if (it.spor) {
    if (mode === 'dugun') r.ok = false;
    else if (mode === 'tam_prova') r.adj += 30;
    else if (mode === 'okul' || mode === 'kamera' || mode === 'ders_prova') r.adj -= 25;
    else r.adj -= 8;
  }
  if (mode === 'tam_prova' && !it.spor) {
    if (it.type === 'elbise') r.adj -= 20;
    if (it.type === 'alt' && it.altTur === 'etek') r.adj -= 12;
  }
  if (mode === 'okul' || mode === 'ders_prova') {
    if (it.type === 'katman') r.adj += 8;
    if (it.type === 'alt' && it.altTur === 'etek' && mode === 'okul') r.adj += 6;
  }
  if (mode === 'dugun' && LIGHT.indexOf(it.color) >= 0 && ['ust', 'katman', 'alt', 'elbise', 'dis'].indexOf(it.type) >= 0) r.adj -= 20;
  if (mode === 'kamera') {
    if (it.desen === 'cizgili' || it.desen === 'desenli') { r.adj -= 15; r.warn = 'kamerada dalgalanma yapabilir'; }
    if (it.parlak) { r.adj -= 8; r.warn = r.warn ? r.warn + ', ışıkta parlayabilir' : 'ışıkta parlayabilir'; }
  }
  if (it.kalinlik === 'kalin' && ['ust', 'katman', 'elbise', 'alt'].indexOf(it.type) >= 0) {
    if (temp < 12) r.adj += 6; else if (temp >= 22) r.adj -= 15;
  }
  if (it.kalinlik === 'ince' && temp < 8 && (it.type === 'katman' || it.type === 'dis')) r.adj -= 8;
  return r;
}

function pairKeys(ids) {
  var out = [], a = ids.filter(Boolean).slice().sort();
  for (var i = 0; i < a.length; i++) for (var j = i + 1; j < a.length; j++) out.push(a[i] + '+' + a[j]);
  return out;
}

// Kullanıcının kayıtlarından öğrenilenler: sevdiği eşleşmeler, sevmedikleri, tarzından çıkardıkları
function learn(logs, dislikes, removed) {
  var like = {}, dis = {}, off = {};
  (logs || []).forEach(function (l) {
    var w = l.kaynak === 'ben' ? 3 : 1;
    pairKeys(l.parts || []).forEach(function (k) { like[k] = (like[k] || 0) + w; });
  });
  (dislikes || []).forEach(function (d) { pairKeys(d.parts || []).forEach(function (k) { dis[k] = (dis[k] || 0) + 1; }); });
  (removed || []).forEach(function (r) { if (r.reason === 'uymuyor') { var k = r.type + '|' + r.color; off[k] = (off[k] || 0) + 1; } });
  return { like: like, dis: dis, off: off };
}

function learnAdj(ids, items, L) {
  if (!L) return 0;
  var adj = 0;
  pairKeys(ids).forEach(function (k) {
    if (L.like[k]) adj += Math.min(15, L.like[k] * 3);
    if (L.dis[k]) adj -= 25 * L.dis[k];
  });
  items.forEach(function (it) { var c = L.off[it.type + '|' + it.color]; if (c) adj -= Math.min(18, 6 * c); });
  return adj;
}

function isNeutral(c) { return NEUTRALS.indexOf(c) >= 0; }

function colorScore(c1, c2) {
  if (c1 === c2) return 85;
  var n1 = isNeutral(c1), n2 = isNeutral(c2);
  if (c1 === 'Desenli' || c2 === 'Desenli') return (n1 || n2) ? 70 : 35;
  if (n1 && n2) {
    var p = pk(c1, c2);
    if (p === pk('Lacivert', 'Siyah') || p === pk('Kahve', 'Siyah')) return 55;
    return 90;
  }
  if (n1 || n2) return 88;
  return GOOD[pk(c1, c2)] || 50;
}

function pad2(n) { return ('0' + n).slice(-2); }
function dayStr(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function daysBetween(a, b) {
  var pa = a.split('-'), pb = b.split('-');
  return Math.round((Date.UTC(+pb[0], pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], pa[1] - 1, +pa[2])) / 86400000);
}
function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return Math.abs(h); }
function clampPct(x) { return Math.max(40, Math.min(99, Math.round(x))); }

function usage(logs) {
  var u = {};
  logs.forEach(function (l) {
    (l.parts || []).forEach(function (id) {
      var x = u[id] || (u[id] = { count: 0, last: null });
      x.count++;
      if (!x.last || l.date > x.last) x.last = l.date;
    });
  });
  return u;
}

// 'ok' | 'layer' (yazlık parça, üstüne katman ister) | 'no'
function seasonStatus(it, temp) {
  if (it.season === 'kis' && temp >= 21) return 'no';
  if (it.season === 'yaz' && temp < 13) {
    if (it.type === 'ayak') return 'no';
    if (it.type === 'ust' || it.type === 'alt' || it.type === 'elbise') return 'layer';
  }
  return 'ok';
}

function baseKeyIds(s) {
  return [s.ust, s.alt, s.elbise].filter(Boolean).sort().join('|');
}
function baseKey(s) {
  return baseKeyIds({ ust: s.ust && s.ust.id, alt: s.alt && s.alt.id, elbise: s.elbise && s.elbise.id });
}

function avgScore(item, refs) {
  if (!refs.length) return 75;
  var s = 0;
  refs.forEach(function (c) { s += colorScore(item.color, c); });
  return s / refs.length;
}

function pickBest(cands, refs, extra) {
  var best = null, bs = -1;
  cands.forEach(function (c) {
    var s = avgScore(c, refs) + (extra ? extra(c) : 0);
    if (s > bs) { bs = s; best = c; }
  });
  return best ? { item: best, score: bs } : null;
}

function mainColors(s) {
  var cs = [];
  ['ust', 'alt', 'elbise'].forEach(function (k) { if (s[k]) cs.push(s[k].color); });
  return cs;
}

// ctx: { items, logs, families, today:'YYYY-MM-DD', weather:{temp,rain}, repeatDays, seed }
function suggest(ctx, ignoreRepeat) {
  var temp = ctx.weather.temp, rain = !!ctx.weather.rain, today = ctx.today;
  var repeat = ctx.repeatDays || 7;
  var use = usage(ctx.logs);
  var fam = ctx.families || {};
  var mode = ctx.mode || 'gunluk';
  var avail = ctx.items.filter(function (i) { return (i.state === 'temiz' || (ctx.allowDirty && i.state === 'kirli')) && modeCheck(i, mode, temp).ok; });
  function madj(it) { return modeCheck(it, mode, temp).adj; }
  function ofType(ts) { return avail.filter(function (i) { return ts.indexOf(i.type) >= 0; }); }
  var tops = ofType(['ust', 'katman']), alts = ofType(['alt']), dresses = ofType(['elbise']);
  var layers = ofType(['katman']), outers = ofType(['dis']), shoes = ofType(['ayak']), bags = ofType(['canta']), akss = ofType(['aksesuar']);
  var must = ctx.mustInclude ? ctx.items.filter(function (i) { return i.id === ctx.mustInclude; })[0] : null;
  if (must && avail.indexOf(must) < 0) must = null;
  if (must) {
    if (must.type === 'ayak') shoes = [must];
    if (must.type === 'canta') bags = [must];
    if (must.type === 'dis') outers = [must];
    if (must.type === 'aksesuar') akss = [must].concat(akss.filter(function (a) { return a !== must; }));
  }
  var prefer = ctx.preferIds || {};

  var recent = {};
  ctx.logs.forEach(function (l) {
    var d = daysBetween(l.date, today);
    if (d >= 0 && d < repeat && l.slots) recent[baseKeyIds(l.slots)] = 1;
  });
  (ctx.extraRecent || []).forEach(function (k) { recent[k] = 1; });

  function lockFam(it) {
    var f = it.family;
    if (!f || f === 'Takımsız') return null;
    return (fam[f] && fam[f].lock) ? f : null;
  }
  function fresh(it) {
    var u = use[it.id];
    var days = (u && u.last) ? daysBetween(u.last, today) : 99;
    return { f: Math.min(days, 20), recent: days < 3 };
  }

  var bases = [];
  dresses.forEach(function (d) { bases.push({ elbise: d }); });
  tops.forEach(function (t) {
    alts.forEach(function (a) {
      var lt = lockFam(t), la = lockFam(a);
      if (lt && a.family !== t.family) return;
      if (la && t.family !== a.family) return;
      bases.push({ ust: t, alt: a });
    });
  });

  var out = [];
  var skippedRepeat = 0;
  bases.forEach(function (b) {
    var key = baseKey(b);
    if (!ignoreRepeat && recent[key]) { skippedRepeat++; return; }
    var baseItems = ['ust', 'alt', 'elbise'].map(function (k) { return b[k]; }).filter(Boolean);
    var needLayer = false, bad = false;
    baseItems.forEach(function (it) {
      var st = seasonStatus(it, temp);
      if (st === 'no') bad = true;
      if (st === 'layer') needLayer = true;
    });
    if (bad) return;

    var slots = { ust: b.ust || null, alt: b.alt || null, elbise: b.elbise || null, katman: null, dis: null, ayak: null, canta: null };
    var refs = mainColors(slots);
    var baseScore = 0;
    if (b.ust && b.alt) baseScore = colorScore(b.ust.color, b.alt.color);
    else baseScore = 78;

    var flags = { mixed: false, layered: false, adapted: false, needTights: false, noOuter: false, noLayer: false };
    var layerScore = 75;
    var wantLayer = temp < 17 || needLayer || (must && must.type === 'katman');
    var soloLayerTop = b.ust && b.ust.type === 'katman';
    if (wantLayer && !soloLayerTop) {
      var cand = layers.filter(function (l) { return !b.ust || l.id !== b.ust.id; })
        .filter(function (l) { return seasonStatus(l, temp) !== 'no'; });
      if (must && must.type === 'katman' && must !== b.ust) cand = cand.filter(function (l) { return l === must; });
      var bl = pickBest(cand, refs, function (l) { return madj(l) + (prefer[l.id] ? 25 : 0); });
      if (bl) { slots.katman = bl.item; layerScore = bl.score; flags.layered = true; }
    }
    if (temp < 12 || (must && must.type === 'dis')) {
      var bo = pickBest(outers.filter(function (o) { return seasonStatus(o, temp) !== 'no'; }), refs, function (o) { return madj(o) + (prefer[o.id] ? 25 : 0); });
      if (bo) slots.dis = bo.item; else flags.noOuter = true;
    }
    if (needLayer && !slots.katman && !slots.dis) return; // yazlık parça üstüne bir şey almadan çıkmasın
    if (needLayer) {
      flags.adapted = true;
      var lowers = baseItems.filter(function (i) { return i.type === 'alt' || i.type === 'elbise'; });
      if (temp < 10 && lowers.some(function (i) { return i.season === 'yaz'; })) flags.needTights = true;
    }

    var allRefs = refs.concat(slots.katman ? [slots.katman.color] : []);
    var shoe = pickBest(shoes.filter(function (s) { return seasonStatus(s, temp) !== 'no'; }), allRefs,
      function (s) { return ((s.bot && (temp < 10 || rain || flags.needTights)) ? 10 : 0) + madj(s) + (mode === 'tam_prova' && s.spor ? 20 : 0) + (prefer[s.id] ? 25 : 0); });
    if (shoe) slots.ayak = shoe.item;
    var bag = pickBest(bags, allRefs.concat(slots.ayak ? [slots.ayak.color] : []), function (c) { return prefer[c.id] ? 25 : 0; });
    if (bag) slots.canta = bag.item;
    pickAccessories(slots, akss, mode, temp, allRefs, String(ctx.seed || '') + key);
    if (must && !Object.keys(slots).some(function (k) { return slots[k] === must; })) return;

    if (b.ust && b.alt && b.ust.family && b.alt.family && b.ust.family !== b.alt.family &&
        b.ust.family !== 'Takımsız' && b.alt.family !== 'Takımsız') flags.mixed = true;

    var fsum = 0, pen = 0;
    baseItems.forEach(function (it) { var f = fresh(it); fsum += f.f; if (f.recent) pen += 20; });
    var freshAvg = fsum / baseItems.length;
    var jitter = hash(String(ctx.seed || '') + key) % 10;
    var modeAdj = 0, warns = [];
    baseItems.concat(slots.katman ? [slots.katman] : []).forEach(function (it) { modeAdj += madj(it); });
    Object.keys(slots).forEach(function (k) { var it = slots[k]; if (!it) return; var w = modeCheck(it, mode, temp).warn;
      if (it.state === 'kirli') w = (w ? w + ', ' : '') + 'şu an çamaşırda, o güne kadar yıkamayı unutma';
      if (w) warns.push({ name: it.name, warn: w }); });
    flags.warns = warns;
    var lAdj = learnAdj(baseItems.concat(slots.katman ? [slots.katman] : []).map(function (i) { return i.id; }), baseItems, ctx.learned);
    flags.liked = lAdj >= 9;
    var score = baseScore * 0.5 + layerScore * 0.08 + (shoe ? shoe.score * 0.14 : 8) +
      (bag ? bag.score * 0.08 : 4) + freshAvg + jitter - pen + modeAdj + lAdj +
      baseItems.reduce(function (a, it) { return a + (prefer[it.id] ? (it.type === 'ust' ? 8 : 25) : 0); }, 0);
    out.push({ slots: slots, score: score, flags: flags, key: key });
  });

  out.sort(function (a, b) { return b.score - a.score; });
  // arka arkaya aynı üst ya da elbise gelmesin
  var picked = [], rest = [], lastTop = null;
  out.forEach(function (o) {
    var tid = (o.slots.ust && o.slots.ust.id) || (o.slots.elbise && o.slots.elbise.id);
    if (picked.length < 24 && tid !== lastTop) { picked.push(o); lastTop = tid; } else rest.push(o);
  });
  var res = picked.concat(rest).slice(0, 40);
  if (!res.length && !ignoreRepeat && skippedRepeat) {
    var again = suggest(ctx, true);
    again.forEach(function (o) { o.flags.repeat = true; });
    return again;
  }
  return res;
}

function swapOptions(slots, slot, ctx) {
  var temp = ctx.weather.temp, mode = ctx.mode || 'gunluk';
  var types = SLOT_TYPES[slot];
  var curId = slots[slot] && slots[slot].id;
  var others = [];
  Object.keys(slots).forEach(function (k) { if (k !== slot && slots[k]) others.push(slots[k]); });
  var usedIds = others.map(function (i) { return i.id; });
  var refs = others.map(function (i) { return i.color; });
  return ctx.items.filter(function (i) {
    return i.state === 'temiz' && types.indexOf(i.type) >= 0 && i.id !== curId &&
      usedIds.indexOf(i.id) < 0 && seasonStatus(i, temp) !== 'no' && modeCheck(i, mode, temp).ok;
  }).map(function (i) { return { item: i, pct: clampPct(avgScore(i, refs)), adj: modeCheck(i, mode, temp).adj }; })
    .sort(function (a, b) { return (b.pct + b.adj) - (a.pct + a.adj); }).slice(0, 8);
}

function missingHint(items) {
  var has = function (t) { return items.some(function (i) { return i.type === t && i.state === 'temiz'; }); };
  var topOk = has('ust') || has('katman');
  if (has('elbise') || (topOk && has('alt'))) return null;
  if (!topOk && !has('alt')) return 'Bir üst ve bir alt parça ekleyince kombin çıkarabilirim.';
  if (!has('alt')) return 'Kombin için bir alt parça (etek ya da pantolon) daha lazım.';
  return 'Kombin için bir üst ya da blazer daha lazım.';
}

function bestOf(items, filterFn, refs, n) {
  return items.filter(filterFn)
    .map(function (i) { return { item: i, pct: clampPct(avgScore(i, refs)), k: i.kalinlik === 'kalin' ? 1 : 0 }; })
    .sort(function (a, b) { return (b.k - a.k) || (b.pct - a.pct); }).slice(0, n || 3);
}

// Yazlık bir parçayı kışa taşıma tarifleri
function winterRecipes(it, ctx) {
  var pool = ctx.items.filter(function (i) { return i.state === 'temiz' && i.id !== it.id && i.season !== 'yaz'; });
  var refs = [it.color];
  var q = it.dressQ || {};
  var list = [];
  function add(id, baslik, aciklama, parcalar, eksik) {
    list.push({ id: id, baslik: baslik, aciklama: aciklama, parcalar: parcalar, eksik: parcalar.length ? null : eksik });
  }
  var katmanlar = bestOf(pool, function (i) { return i.type === 'katman'; }, refs, 3);
  var disGiyim = bestOf(pool, function (i) { return i.type === 'dis'; }, refs, 3);
  var botlar = bestOf(pool, function (i) { return i.type === 'ayak' && i.bot; }, refs, 3);
  var kazaklar = bestOf(pool, function (i) { return i.type === 'ust'; }, refs, 3);

  if (it.type === 'elbise') {
    add('katman', 'Üstüne bir katman at',
      q.kolsuz ? 'Kolsuz olduğu için üstüne mutlaka bir katman lazım. Blazer, hırka ya da ceket işini görür.'
        : 'Üstüne blazer, hırka ya da ceket atınca elbise kışa çıkar.',
      katmanlar, 'Dolabında kışlık bir blazer, hırka ya da ceket yok.');
    if (q.etekOlur) {
      add('etek', 'Elbiseyi etek gibi giy',
        'Elbiseyi belden aşağıda tutup üstüne bir kazak ya da body giy. Boyun ve kollar kapanınca etek gibi durur.',
        kazaklar, 'Dolabında kışlık bir üst parça yok.');
    }
    add('corap', 'Kalın çorap ve uzun çizme',
      'Altına opak ya da yün külotlu çorap, ayağına uzun çizme giy.' +
        (q.ince ? ' Kumaşı ince olduğu için çorabı kalın seç.' : ''),
      botlar, 'Dolabında çizme ya da bot yok. Ekleyince burada çıkar.');
    add('kaban', 'Üstüne kaban ya da palto',
      'Çok soğuk günlerde elbise, kaban ya da paltonun altında rahat taşınır.',
      disGiyim, 'Dolabında kaban ya da palto yok.');
  } else if (it.type === 'alt') {
    add('corap', 'Kalın çorap ve çizme',
      'Altına kalın külotlu çorap ya da yün tayt giyip üstüne çizme ekle.', botlar, 'Dolabında çizme ya da bot yok.');
    add('ust', 'Üstüne kalın bir parça',
      'Kazak ya da blazerla üst yarıyı kışlık yap, alt yazlık kalsın.', kazaklar.concat(katmanlar).slice(0, 3), 'Dolabında kışlık üst parça yok.');
  } else if (it.type === 'ust') {
    add('katman', 'Üstüne katman at', 'Hırka, blazer ya da ceketle yazlık üst kışa çıkar.', katmanlar, 'Dolabında kışlık bir katman yok.');
    add('kaban', 'Kabanın altına giy', 'Dışarıda kaban, içeride ince üst. Katmanlı giyinmek en rahatı.', disGiyim, 'Dolabında kaban ya da palto yok.');
  }
  return list;
}

// Valiz eşya listesi: gün sayısına, havaya ve amaca göre. Kısa yolculukta uzun yolculuk eşyaları girmez.
var PACK = [
  { k: 'ic', cat: 'Temel', t: 'İç çamaşırı', q: function (d) { return d + 1; } },
  { k: 'corap', cat: 'Temel', t: 'Çorap', q: function (d) { return d + 1; } },
  { k: 'pijama', cat: 'Temel', t: 'Pijama', min: 2 },
  { k: 'sarj', cat: 'Elektronik', t: 'Telefon şarj aleti ve kablosu' },
  { k: 'powerbank', cat: 'Elektronik', t: 'Powerbank' },
  { k: 'kulaklik', cat: 'Elektronik', t: 'Kulaklık' },
  { k: 'duzlestirici', cat: 'Saç', t: 'Düzleştirici', min: 2 },
  { k: 'tarak', cat: 'Saç', t: 'Tarak ya da saç fırçası' },
  { k: 'toka', cat: 'Saç', t: 'Saç tokası ve lastik' },
  { k: 'sampuan', cat: 'Saç', t: 'Şampuan ve saç kremi', min: 3 },
  { k: 'dis', cat: 'Bakım', t: 'Diş fırçası ve macun' },
  { k: 'deo', cat: 'Bakım', t: 'Deodorant' },
  { k: 'parfum', cat: 'Bakım', t: 'Parfüm' },
  { k: 'makyaj', cat: 'Bakım', t: 'Makyaj çantası' },
  { k: 'cilt-kisa', cat: 'Bakım', t: 'Küçük boy cilt bakım ürünleri', max: 2 },
  { k: 'cilt-uzun', cat: 'Bakım', t: 'Cilt bakım rutini (tam set)', min: 3 },
  { k: 'temizleme', cat: 'Bakım', t: 'Makyaj temizleme ürünü' },
  { k: 'ilac', cat: 'Sağlık', t: 'Kişisel ilaçlar' },
  { k: 'agri', cat: 'Sağlık', t: 'Ağrı kesici' },
  { k: 'mendil', cat: 'Sağlık', t: 'Islak mendil ve peçete' },
  { k: 'kimlik', cat: 'Belgeler', t: 'Kimlik, cüzdan ve kartlar' },
  { k: 'camasir-torba', cat: 'Uzun yolculuk', t: 'Kirli çamaşır torbası', min: 4 },
  { k: 'yedek-ayakkabi', cat: 'Uzun yolculuk', t: 'Yedek ayakkabı', min: 4 },
  { k: 'katlanir-canta', cat: 'Uzun yolculuk', t: 'Katlanır küçük çanta', min: 4 },
  { k: 'tirnak', cat: 'Uzun yolculuk', t: 'Tırnak bakım seti', min: 5 },
  { k: 'semsiye', cat: 'Hava', t: 'Şemsiye', when: function (w) { return w.rain; } },
  { k: 'bere', cat: 'Hava', t: 'Bere, atkı ve eldiven', when: function (w) { return w.min < 5; } },
  { k: 'gunes', cat: 'Hava', t: 'Güneş kremi ve gözlük', when: function (w) { return w.max >= 24; } },
  { k: 'kamera', cat: 'İş', t: 'Kamera, yedek batarya ve hafıza kartı', when: function (w, m) { return m === 'dugun'; } },
  { k: 'kablo', cat: 'İş', t: 'Ses kabloları ve adaptörler', when: function (w, m) { return m === 'dugun'; } },
  { k: 'metin', cat: 'Prova', t: 'Oyun metni ve kalem', when: function (w, m) { return m === 'tam_prova' || m === 'ders_prova'; } },
  { k: 'prova-kiyafet', cat: 'Prova', t: 'Prova için rahat kıyafet ve ayakkabı', when: function (w, m) { return m === 'tam_prova' || m === 'ders_prova'; } }
];
function packingList(days, w, mode, custom) {
  custom = custom || {};
  var removed = custom.removed || [], out = [];
  PACK.forEach(function (p) {
    if (removed.indexOf(p.k) >= 0) return;
    if (p.min && days < p.min) return;
    if (p.max && days > p.max) return;
    if (p.when && !p.when(w, mode)) return;
    out.push({ k: p.k, cat: p.cat, text: p.t + (p.q ? ' (' + p.q(days) + ' adet)' : '') });
  });
  (custom.added || []).forEach(function (a) {
    if (a.min && days < a.min) return;
    out.push({ k: a.k, cat: 'Benim eklediklerim', text: a.t, own: true });
  });
  return out;
}

// Eksik parça: dolaba eklense en çok yeni kombin açacak temel parçalar (alışveriş linki yok)
var BASICS = [
  { name: 'Beyaz gömlek', type: 'ust', color: 'Beyaz' }, { name: 'Siyah body', type: 'ust', color: 'Siyah' },
  { name: 'Krem triko kazak', type: 'ust', color: 'Krem', kalinlik: 'kalin' }, { name: 'Gri kazak', type: 'ust', color: 'Gri', kalinlik: 'kalin' },
  { name: 'Pudra bluz', type: 'ust', color: 'Pudra', kalinlik: 'ince' },
  { name: 'Siyah blazer', type: 'katman', color: 'Siyah' }, { name: 'Bej hırka', type: 'katman', color: 'Bej', kalinlik: 'kalin' },
  { name: 'Lacivert blazer', type: 'katman', color: 'Lacivert' },
  { name: 'Siyah pantolon', type: 'alt', color: 'Siyah', altTur: 'pantolon' }, { name: 'Siyah midi etek', type: 'alt', color: 'Siyah', altTur: 'etek', boy: 'midi' },
  { name: 'Krem pantolon', type: 'alt', color: 'Krem', altTur: 'pantolon' }, { name: 'Gri midi etek', type: 'alt', color: 'Gri', altTur: 'etek', boy: 'midi' },
  { name: 'Mavi kot pantolon', type: 'alt', color: 'Mavi', altTur: 'pantolon' }
];
function gapAnalysis(items) {
  var have = items.filter(function (i) { return i.state !== 'yok'; });
  var tops = have.filter(function (i) { return i.type === 'ust' || i.type === 'katman'; }), alts = have.filter(function (i) { return i.type === 'alt'; });
  var out = [];
  BASICS.forEach(function (b) {
    if (have.some(function (i) { return i.type === b.type && i.color === b.color && (b.type !== 'alt' || !b.altTur || i.altTur === b.altTur || !i.altTur); })) return;
    var n = 0;
    if (b.type === 'alt') tops.forEach(function (t) { if (colorScore(t.color, b.color) >= 80) n++; });
    else alts.forEach(function (a) { if (colorScore(b.color, a.color) >= 80) n++; });
    if (b.type === 'katman') n += have.filter(function (i) { return i.type === 'elbise' && colorScore(i.color, b.color) >= 80; }).length;
    if (n >= 2) out.push({ item: b, n: n });
  });
  return out.sort(function (x, y) { return y.n - x.n; }).slice(0, 5);
}

// Aylık özet: renk ve parça kullanımı, geçen ayla karşılaştırma
function monthlySummary(logs, items, ym) {
  var byId = {}; items.forEach(function (i) { byId[i.id] = i; });
  function month(m) {
    var ls = logs.filter(function (l) { return l.date.slice(0, 7) === m; }), colors = {}, wear = {}, total = 0, own = 0, modes = {};
    ls.forEach(function (l) {
      if (l.kaynak === 'ben') own++;
      if (l.mode) modes[l.mode] = (modes[l.mode] || 0) + 1;
      l.parts.forEach(function (id) {
        var it = byId[id]; if (!it) return;
        wear[id] = (wear[id] || 0) + 1;
        if (['ust', 'katman', 'alt', 'elbise', 'dis'].indexOf(it.type) >= 0) { colors[it.color] = (colors[it.color] || 0) + 1; total++; }
      });
    });
    var cl = Object.keys(colors).map(function (c) { return { color: c, n: colors[c], pct: Math.round(100 * colors[c] / total) }; }).sort(function (a, b) { return b.n - a.n; });
    var top = Object.keys(wear).map(function (id) { return { item: byId[id], n: wear[id] }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 5);
    return { days: ls.length, own: own, colors: cl, top: top, modes: modes };
  }
  var p = ym.split('-'), prev = (+p[1] === 1 ? (+p[0] - 1) + '-12' : p[0] + '-' + ('0' + (+p[1] - 1)).slice(-2));
  var cur = month(ym), old = month(prev), notes = [];
  if (cur.colors[0]) notes.push('Bu ay en çok ' + cur.colors[0].color.toLocaleLowerCase('tr') + ' giydin (%' + cur.colors[0].pct + ').');
  if (old.days && cur.days) {
    var oldMap = {}; old.colors.forEach(function (c) { oldMap[c.color] = c.pct; });
    cur.colors.forEach(function (c) { var d = c.pct - (oldMap[c.color] || 0); if (d >= 15) notes.push(c.color + ' geçen aya göre arttı.'); });
    old.colors.forEach(function (c) { var nw = cur.colors.filter(function (x) { return x.color === c.color; })[0]; if (c.pct - (nw ? nw.pct : 0) >= 15) notes.push(c.color + ' geçen aya göre azaldı.'); });
  }
  var unworn = items.filter(function (i) { return ['ust', 'katman', 'alt', 'elbise'].indexOf(i.type) >= 0 && !logs.some(function (l) { return l.date.slice(0, 7) === ym && l.parts.indexOf(i.id) >= 0; }); }).length;
  return { ym: ym, cur: cur, prev: old, notes: notes, unworn: unworn };
}

var api = {
  COLORS: COLORS, TYPES: TYPES, TYPE_SHORT: TYPE_SHORT, SEASONS: SEASONS, SLOT_TYPES: SLOT_TYPES,
  SLOT_LABEL: SLOT_LABEL, SLOT_ORDER: SLOT_ORDER, NEUTRALS: NEUTRALS, MODES: MODES, AKS_TUR: AKS_TUR, METAL: METAL,
  pickAccessories: pickAccessories, packingList: packingList, gapAnalysis: gapAnalysis, monthlySummary: monthlySummary,
  modeCheck: modeCheck, learn: learn, pairKeys: pairKeys,
  colorScore: colorScore, dayStr: dayStr, daysBetween: daysBetween, usage: usage, seasonStatus: seasonStatus,
  suggest: suggest, swapOptions: swapOptions, missingHint: missingHint, winterRecipes: winterRecipes,
  clampPct: clampPct, baseKey: baseKey, baseKeyIds: baseKeyIds
};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AuraLogic = api;
})(typeof window !== 'undefined' ? window : this);
