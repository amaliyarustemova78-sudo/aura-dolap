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
var SLOT_TYPES = { ust: ['ust', 'katman'], katman: ['katman'], alt: ['alt'], elbise: ['elbise'], dis: ['dis'], ayak: ['ayak'], canta: ['canta'] };
var SLOT_LABEL = { ust: 'Üst', katman: 'Katman', alt: 'Alt', elbise: 'Elbise', dis: 'Dış giyim', ayak: 'Ayakkabı', canta: 'Çanta' };
var SLOT_ORDER = ['dis', 'katman', 'ust', 'elbise', 'alt', 'ayak', 'canta'];

function pk(a, b) { return a < b ? a + '+' + b : b + '+' + a; }
var GOOD = {};
GOOD[pk('Bordo', 'Pembe')] = 85; GOOD[pk('Bordo', 'Pudra')] = 92; GOOD[pk('Pembe', 'Pudra')] = 80;
GOOD[pk('Altın', 'Bordo')] = 88; GOOD[pk('Altın', 'Pudra')] = 80; GOOD[pk('Mor', 'Pudra')] = 70;
GOOD[pk('Altın', 'Yeşil')] = 70; GOOD[pk('Haki', 'Yeşil')] = 60; GOOD[pk('Mavi', 'Sarı')] = 55;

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
  var avail = ctx.items.filter(function (i) { return i.state === 'temiz'; });
  function ofType(ts) { return avail.filter(function (i) { return ts.indexOf(i.type) >= 0; }); }
  var tops = ofType(['ust', 'katman']), alts = ofType(['alt']), dresses = ofType(['elbise']);
  var layers = ofType(['katman']), outers = ofType(['dis']), shoes = ofType(['ayak']), bags = ofType(['canta']);

  var recent = {};
  ctx.logs.forEach(function (l) {
    var d = daysBetween(l.date, today);
    if (d >= 0 && d < repeat && l.slots) recent[baseKeyIds(l.slots)] = 1;
  });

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
    var wantLayer = temp < 17 || needLayer;
    var soloLayerTop = b.ust && b.ust.type === 'katman';
    if (wantLayer && !soloLayerTop) {
      var cand = layers.filter(function (l) { return !b.ust || l.id !== b.ust.id; })
        .filter(function (l) { return seasonStatus(l, temp) !== 'no'; });
      var bl = pickBest(cand, refs);
      if (bl) { slots.katman = bl.item; layerScore = bl.score; flags.layered = true; }
    }
    if (temp < 12) {
      var bo = pickBest(outers.filter(function (o) { return seasonStatus(o, temp) !== 'no'; }), refs);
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
      function (s) { return (s.bot && (temp < 10 || rain || flags.needTights)) ? 10 : 0; });
    if (shoe) slots.ayak = shoe.item;
    var bag = pickBest(bags, allRefs.concat(slots.ayak ? [slots.ayak.color] : []));
    if (bag) slots.canta = bag.item;

    if (b.ust && b.alt && b.ust.family && b.alt.family && b.ust.family !== b.alt.family &&
        b.ust.family !== 'Takımsız' && b.alt.family !== 'Takımsız') flags.mixed = true;

    var fsum = 0, pen = 0;
    baseItems.forEach(function (it) { var f = fresh(it); fsum += f.f; if (f.recent) pen += 20; });
    var freshAvg = fsum / baseItems.length;
    var jitter = hash(String(ctx.seed || '') + key) % 10;
    var score = baseScore * 0.5 + layerScore * 0.08 + (shoe ? shoe.score * 0.14 : 8) +
      (bag ? bag.score * 0.08 : 4) + freshAvg + jitter - pen;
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
  var temp = ctx.weather.temp;
  var types = SLOT_TYPES[slot];
  var curId = slots[slot] && slots[slot].id;
  var others = [];
  Object.keys(slots).forEach(function (k) { if (k !== slot && slots[k]) others.push(slots[k]); });
  var usedIds = others.map(function (i) { return i.id; });
  var refs = others.map(function (i) { return i.color; });
  return ctx.items.filter(function (i) {
    return i.state === 'temiz' && types.indexOf(i.type) >= 0 && i.id !== curId &&
      usedIds.indexOf(i.id) < 0 && seasonStatus(i, temp) !== 'no';
  }).map(function (i) { return { item: i, pct: clampPct(avgScore(i, refs)) }; })
    .sort(function (a, b) { return b.pct - a.pct; }).slice(0, 8);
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
    .map(function (i) { return { item: i, pct: clampPct(avgScore(i, refs)) }; })
    .sort(function (a, b) { return b.pct - a.pct; }).slice(0, n || 3);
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

var api = {
  COLORS: COLORS, TYPES: TYPES, TYPE_SHORT: TYPE_SHORT, SEASONS: SEASONS, SLOT_TYPES: SLOT_TYPES,
  SLOT_LABEL: SLOT_LABEL, SLOT_ORDER: SLOT_ORDER, NEUTRALS: NEUTRALS,
  colorScore: colorScore, dayStr: dayStr, daysBetween: daysBetween, usage: usage, seasonStatus: seasonStatus,
  suggest: suggest, swapOptions: swapOptions, missingHint: missingHint, winterRecipes: winterRecipes,
  clampPct: clampPct, baseKey: baseKey, baseKeyIds: baseKeyIds
};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AuraLogic = api;
})(typeof window !== 'undefined' ? window : this);
