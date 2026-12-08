(function () {
'use strict';
var L = window.AuraLogic;
var VERSION = '0.8.0';
var AI = window.AuraAI;
var STATE_LABEL = { temiz: 'Temiz', kirli: 'Çamaşırda', utu: 'Ütü bekliyor' };

/* ---------- küçük yardımcılar ---------- */
function $(s, r) { return (r || document).querySelector(s); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
var toastTimer;
function toast(m) { var t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, 2400); }
var AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
var GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
function fmtDate(s) { var p = s.split('-'); var d = new Date(+p[0], p[1] - 1, +p[2]); return d.getDate() + ' ' + AYLAR[d.getMonth()] + ' ' + GUNLER[d.getDay()]; }

/* ---------- depolama (IndexedDB) ---------- */
var DB = {
  db: null,
  open: function () {
    return new Promise(function (res, rej) {
      var r = indexedDB.open('aura-dolap', 2);
      r.onupgradeneeded = function () { var d = r.result; ['kv', 'photos', 'thumbs', 'cutouts'].forEach(function (n) { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); }); };
      r.onsuccess = function () { DB.db = r.result; res(); };
      r.onerror = function () { rej(r.error); };
    });
  },
  run: function (store, mode, fn) {
    return new Promise(function (res, rej) {
      var t = DB.db.transaction(store, mode), req = fn(t.objectStore(store));
      t.oncomplete = function () { res(req && req.result); };
      t.onerror = t.onabort = function () { rej(t.error); };
    });
  },
  get: function (s, k) { return DB.run(s, 'readonly', function (o) { return o.get(k); }); },
  set: function (s, k, v) { return DB.run(s, 'readwrite', function (o) { return o.put(v, k); }); },
  del: function (s, k) { return DB.run(s, 'readwrite', function (o) { return o.delete(k); }); },
  clear: function (s) { return DB.run(s, 'readwrite', function (o) { return o.clear(); }); },
  all: function (s) {
    return new Promise(function (res, rej) {
      var out = {}, t = DB.db.transaction(s, 'readonly'), c = t.objectStore(s).openCursor();
      c.onsuccess = function () { var cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } };
      t.oncomplete = function () { res(out); };
      t.onerror = function () { rej(t.error); };
    });
  }
};

var S = { items: [], logs: [], families: {}, removed: [], dislikes: [], plans: {}, trips: [], packCustom: { added: [], removed: [] }, settings: { name: 'Amalia', city: 'Yozgat', lat: 39.82, lon: 34.8, repeatDays: 7, theme: '', lastWeather: null } };
var P = {}; // küçük fotoğraflar
var UI = { tab: 'today', q: '', type: '', form: null, opics: null, weather: null, manualTemp: null, mode: 'gunluk', must: null, chat: [], chatBusy: false, sumYm: null, calView: null, fc: {}, fcBusy: {}, calDay: null, plan: null, today: { ranked: [], idx: 0, slots: null, key: '' } };
var saveTimer;
function save() { return DB.set('kv', 'state', S).catch(function () { toast('Kaydedemedim. Depolama dolu olabilir.'); }); }

/* ---------- görseller ---------- */
function readFile(f) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; r.readAsDataURL(f); }); }
function resize(src, max, q, png) {
  return new Promise(function (res, rej) {
    var img = new Image();
    img.onload = function () {
      var sc = Math.min(1, max / Math.max(img.width, img.height));
      var cv = document.createElement('canvas'); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      res(png ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', q || 0.85));
    };
    img.onerror = function () { rej(new Error('Fotoğraf açılamadı')); };
    img.src = src;
  });
}
function thumbStyle(it) {
  var c = S.settings.showCut && !it.noCut && it.cut && P[it.id + '#cut'];
  if (c) return 'background-image:url(' + c + ');background-size:contain;background-repeat:no-repeat;background-position:center;background-color:transparent';
  if (P[it.id]) return 'background-image:url(' + P[it.id] + ')';
  return 'background:' + (L.COLORS[it.color] || '#ccc');
}
function getItem(id) { for (var i = 0; i < S.items.length; i++) if (S.items[i].id === id) return S.items[i]; return null; }

/* ---------- hava durumu ---------- */
function loadWeather() {
  var s = S.settings;
  var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + s.lat + '&longitude=' + s.lon +
    '&hourly=temperature_2m,precipitation_probability&timezone=auto&forecast_days=1';
  return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
    var t = j.hourly.temperature_2m, p = j.hourly.precipitation_probability;
    var w = { temp: Math.round((t[8] + t[13] + t[18]) / 3), tMorning: Math.round(t[8]), tAfternoon: Math.round(t[13]),
      rain: Math.max.apply(null, p.slice(7, 20)) >= 50, date: L.dayStr(new Date()), city: s.city };
    UI.weather = w; s.lastWeather = w; save(); afterWeather();
  }).catch(function () {
    if (s.lastWeather && s.lastWeather.date === L.dayStr(new Date())) UI.weather = s.lastWeather;
    afterWeather();
  });
}
function afterWeather() { UI.today.key = ''; renderHeader(); if (UI.tab === 'today') render(); }
function todayStr() { return L.dayStr(new Date()); }
function placeOf(plan) {
  var s = S.settings;
  return plan && plan.lat != null ? { key: plan.lat.toFixed(2) + ',' + plan.lon.toFixed(2), lat: plan.lat, lon: plan.lon, city: plan.city }
    : { key: (+s.lat).toFixed(2) + ',' + (+s.lon).toFixed(2), lat: s.lat, lon: s.lon, city: s.city, home: true };
}
// 16 günlük tahmin: her gün için sabah (08), öğle (13), akşam (18) ortalaması
function ensureForecast(pl) {
  var c = UI.fc[pl.key];
  if (c && c._day === todayStr()) return Promise.resolve();
  if (UI.fcBusy[pl.key]) return UI.fcBusy[pl.key];
  return UI.fcBusy[pl.key] = fetch('https://api.open-meteo.com/v1/forecast?latitude=' + pl.lat + '&longitude=' + pl.lon + '&hourly=temperature_2m,precipitation_probability&timezone=auto&forecast_days=16')
    .then(function (r) { return r.json(); }).then(function (j) {
      var out = { _day: todayStr() }, H = j.hourly, by = {};
      H.time.forEach(function (t, i) { var d = t.slice(0, 10), h = +t.slice(11, 13); (by[d] = by[d] || {})[h] = { t: H.temperature_2m[i], p: H.precipitation_probability[i] }; });
      Object.keys(by).forEach(function (d) {
        var x = by[d]; if (!x[8] || !x[13] || !x[18]) return;
        var ps = []; for (var h = 7; h <= 20; h++) if (x[h] && x[h].p != null) ps.push(x[h].p);
        out[d] = { temp: Math.round((x[8].t + x[13].t + x[18].t) / 3), tMorning: Math.round(x[8].t), tAfternoon: Math.round(x[13].t), rain: Math.max.apply(null, ps.concat([0])) >= 50, known: true };
      });
      UI.fc[pl.key] = out;
    }).catch(function () {}).then(function () { UI.fcBusy[pl.key] = false; UI.today.key = ''; if (UI.plan) UI.plan.key = ''; renderHeader(); if (UI.tab === 'today' || UI.tab === 'cal') render(); });
}
function weatherFor(date, plan) {
  var pl = placeOf(plan);
  if (date === todayStr() && pl.home) return curWeather(true);
  var c = UI.fc[pl.key]; ensureForecast(pl);
  var w = c && c[date];
  if (date === todayStr() && UI.manualTemp != null) return Object.assign({ rain: false }, w || {}, { temp: UI.manualTemp, known: true });
  return w ? Object.assign({}, w) : { temp: 14, tMorning: 14, tAfternoon: 14, rain: false, known: false };
}
function curWeather(home) {
  if (!home) { var tp = S.plans[todayStr()]; if (tp && tp.lat != null) return weatherFor(todayStr(), tp); }
  var w = UI.weather;
  var temp = UI.manualTemp != null ? UI.manualTemp : (w ? w.temp : 14);
  return { temp: temp, rain: w ? w.rain : false, tMorning: w ? w.tMorning : temp, tAfternoon: w ? w.tAfternoon : temp, known: !!w };
}

/* ---------- öneri ---------- */
function planRecent(date) {
  var out = [];
  Object.keys(S.plans).forEach(function (k) {
    var p = S.plans[k];
    if (k !== date && p.slots && Math.abs(L.daysBetween(k, date)) < S.settings.repeatDays) out.push(L.baseKeyIds(p.slots));
  });
  return out;
}
function readyItems() { return S.items.filter(function (i) { return !i.pending; }); }
function ctx() {
  return { items: readyItems(), logs: S.logs, families: S.families, today: L.dayStr(new Date()), weather: curWeather(), repeatDays: S.settings.repeatDays, seed: L.dayStr(new Date()),
    mode: UI.mode, learned: L.learn(S.logs, S.dislikes, S.removed), extraRecent: planRecent(todayStr()), mustInclude: UI.must };
}
function ctxFor(date) {
  if (date === todayStr()) return ctx();
  var p = S.plans[date] || {};
  return { items: readyItems(), logs: S.logs, families: S.families, today: date, weather: weatherFor(date, p), repeatDays: S.settings.repeatDays, seed: date,
    mode: p.mode || 'gunluk', learned: L.learn(S.logs, S.dislikes, S.removed), extraRecent: planRecent(date), allowDirty: L.daysBetween(todayStr(), date) >= 2 };
}
function resolveSlots(ids) {
  var o = { ust: null, alt: null, elbise: null, katman: null, dis: null, ayak: null, canta: null }, any = false;
  Object.keys(ids || {}).forEach(function (k) { var it = getItem(ids[k]); if (it) { o[k] = it; any = true; } });
  return any ? o : null;
}
function slotIds(sl) { var o = {}; Object.keys(sl).forEach(function (k) { if (sl[k]) o[k] = sl[k].id; }); return o; }
function ensureToday() {
  var w = curWeather();
  var key = [UI.must, JSON.stringify(S.plans[todayStr()] || null), S.items.length, S.items.map(function (i) { return i.id + i.state + i.type + i.color + (i.boy || '') + (i.spor ? 1 : 0) + (i.pending ? 'p' : ''); }).join(','), S.logs.length, w.temp, JSON.stringify(S.families), UI.mode, S.dislikes.length, S.removed.length].join('#');
  if (UI.today.key === key) return;
  UI.today.key = key; UI.today.idx = 0;
  UI.today.ranked = L.missingHint(readyItems()) ? [] : L.suggest(ctx());
  var tp = S.plans[todayStr()], ps = tp && resolveSlots(tp.slots);
  if (ps && !UI.must) UI.today.ranked.unshift({ slots: ps, flags: { planned: true, warns: [] }, key: L.baseKeyIds(tp.slots) });
  resetSlots();
}
function resetSlots() {
  var o = UI.today.ranked[UI.today.idx % Math.max(1, UI.today.ranked.length)];
  UI.today.slots = o ? Object.assign({}, o.slots) : null;
}
function curOutfit() { return UI.today.ranked.length ? UI.today.ranked[UI.today.idx % UI.today.ranked.length] : null; }

function noteFor(o, w) {
  var f = o.flags, s = o.slots, n = [];
  if (f.mixed) n.push('Takımı bozdum: <b>' + esc(s.ust.name) + '</b> ile <b>' + esc(s.alt.name) + '</b> farklı takımlardan, ama birbirlerine çok yakışıyor.');
  if (f.adapted) {
    var y = [s.elbise, s.alt, s.ust].filter(function (i) { return i && i.season === 'yaz'; })[0];
    n.push('Yazlık <b>' + esc(y ? y.name : 'parçan') + '</b> bugün kışa uyarlandı' + (s.katman ? ': üstüne <b>' + esc(s.katman.name) + '</b> atıyoruz' : '') + '.' + (f.needTights ? ' Altına kalın çorap giymeyi unutma.' : ''));
  }
  if (w.tMorning - w.tAfternoon <= -6 && (s.katman || s.dis)) {
    var kat = s.dis || s.katman;
    n.push('Sabah ' + w.tMorning + '°, öğleden sonra ' + w.tAfternoon + '°. <b>' + esc(kat.name) + '</b> sabah üstünde olsun, öğleden sonra çıkarırsın.');
  }
  if (f.noOuter) n.push('Hava soğuk ama dolabında kaban ya da palto yok. Sıkı giyinmeni öneririm.');
  if (f.repeat) n.push('Son günlerdeki kombinlerin dışında seçenek kalmadı, bu sefer biraz tekrar var.');
  if (w.rain) n.push('Yağmur ihtimali var, şemsiyeni al.');
  (f.warns || []).forEach(function (x) { n.push('Dikkat: <b>' + esc(x.name) + '</b> ' + esc(x.warn) + '.'); });
  if (f.liked) n.push('Bu eşleşmeyi daha önce sevdiğini biliyorum.');
  if (f.planned) n.unshift('Bu kombini takvimde önceden planlamıştın.');
  var mi = UI.must && getItem(UI.must);
  if (mi) n.unshift('Uzun süredir giymediğin <b>' + esc(mi.name) + '</b> ile kurdum.');
  return n;
}

/* ---------- ekranlar ---------- */
function greeting() { var h = new Date().getHours(); return (h < 12 ? 'Günaydın' : h < 18 ? 'Merhaba' : 'İyi akşamlar') + ' ' + S.settings.name; }
function renderHeader() {
  $('#hello').textContent = greeting();
  var w = UI.weather, wl = $('#wline');
  var tp = S.plans[todayStr()];
  if (tp && tp.lat != null) { var tw = weatherFor(todayStr(), tp); wl.textContent = tp.city + ', bugün ' + (tw.known ? tw.temp + '°' : 'hava bilgisi bekleniyor'); return; }
  wl.textContent = w ? (S.settings.city + ', bugün ' + (UI.manualTemp != null ? UI.manualTemp : w.temp) + '°') : S.settings.city + ' için hava bilgisi alınamadı';
}
function emptyCloset() {
  return '<div class="empty"><h2>Dolabın seni bekliyor</h2><p>İlk parçanı eklediğinde kombin önermeye başlarım. Beyaz duvar önünde düz bir fotoğraf en iyisi.</p>' +
    '<div class="row" style="justify-content:center"><button class="btn" data-act="goto" data-tab="add">İlk parçayı ekle</button><button class="btn alt" data-act="demo-load">Önce örnek dolapla dene</button></div></div>';
}
function slotRow(slot, it) {
  return '<div class="slot"><div class="thumb" style="' + thumbStyle(it) + '"></div><div class="t"><b>' + esc(it.name) + '</b><small>' + L.SLOT_LABEL[slot] + ' · ' + esc(it.color) +
    (it.family && it.family !== 'Takımsız' ? ' · ' + esc(it.family) : '') + '</small></div><button class="btn alt sm" data-act="swap" data-slot="' + slot + '">Değiştir</button></div>';
}
function viewToday() {
  if (!S.items.length) return emptyCloset();
  ensureToday();
  var hint = L.missingHint(readyItems()), nPend = S.items.filter(function (i) { return i.pending || i.review; }).length;
  if (hint) return '<div class="bubble">' + hint + (nPend ? ' Dolabında ' + nPend + ' parça henüz kontrol edilmedi; türlerini seçersen hemen kombin çıkarırım.' : '') + '</div><div class="row">' +
    (nPend ? '<button class="btn" data-act="goto" data-tab="tag">Hızlı kontrol et (' + nPend + ')</button>' : '') + '<button class="btn' + (nPend ? ' alt' : '') + '" data-act="goto" data-tab="add">Parça ekle</button></div>';
  var o = curOutfit(), w = curWeather(), h = '<button class="btn alt" style="width:100%;margin-top:8px" data-act="goto" data-tab="chat">Bana sor: “Yarın ne giyeyim?”</button>' + modeRow();
  if (UI.must) h += '<div class="row"><button class="btn alt sm" data-act="must-off">Normal önerilere dön</button></div>';
  var todayLog = S.logs.filter(function (l) { return l.date === L.dayStr(new Date()); })[0];
  if (todayLog) {
    h += '<div class="bubble">Bugün için kaydettin: ' + todayLog.parts.map(function (id) { var it = getItem(id); return it ? '<b>' + esc(it.name) + '</b>' : ''; }).filter(Boolean).join(', ') + '.</div>';
  }
  if (!o) {
    h += '<div class="bubble warnbox">Bu hava, bu mod ve dolabınla kombin çıkaramadım. Parçaların çamaşırda olmadığından ve bu mevsime uyduğundan emin ol' + (UI.mode !== 'gunluk' ? ', ya da başka bir mod seç' : '') + '.</div>' + tempRow(w);
    return h;
  }
  var notes = noteFor(o, w);
  h += '<div class="cols"><div>';
  L.SLOT_ORDER.forEach(function (sl) { var it = UI.today.slots && UI.today.slots[sl]; if (it) h += slotRow(sl, it); });
  h += '</div><div>';
  h += '<div class="bubble">' + (notes.length ? notes.join('<br><br>') : 'Bugün hava ' + w.temp + '°. Bence tam sana göre bir kombin.') + '</div>';
  h += '<div class="row"><button class="btn" data-act="wear">Bunu giyiyorum</button><button class="btn alt" data-act="next">Başka bir şey</button><button class="btn alt sm" data-act="dislike">Bunu sevmedim</button></div>';
  h += '<button class="btn alt" style="width:100%" data-act="own">Kendi kombinimi giydim</button>';
  h += '<button class="btn alt" style="width:100%;margin-top:10px" data-act="card-today">Kombin kartını göster</button>';
  h += tempRow(w) + '</div></div>';
  return h;
}
function modeRow() {
  return '<p class="sub small" style="margin:4px 0 0">Bugün ne var?</p><div class="chips">' + Object.keys(L.MODES).map(function (m) {
    return '<button class="chip" data-act="mode" data-m="' + m + '" aria-pressed="' + (UI.mode === m) + '">' + L.MODES[m] + '</button>'; }).join('') + '</div>';
}
function tempRow(w) {
  return '<div class="row small sub"><span>' + (w.known || UI.manualTemp != null ? 'Sıcaklık' : 'Hava bilgisi alınamadı, sıcaklığı sen ayarla') + ':</span>' +
    '<button class="iconbtn" data-act="temp" data-d="-1" aria-label="Sıcaklığı azalt">−</button><b>' + w.temp + '°C</b><button class="iconbtn" data-act="temp" data-d="1" aria-label="Sıcaklığı artır">+</button></div>';
}

function famNames() {
  var m = {}; S.items.forEach(function (i) { m[i.family || 'Takımsız'] = 1; });
  return Object.keys(m).sort(function (a, b) { if (a === 'Takımsız') return 1; if (b === 'Takımsız') return -1; return a.localeCompare(b, 'tr'); });
}
function tile(it) {
  var tags = '';
  if (it.state !== 'temiz') tags += '<span class="tag bad">' + STATE_LABEL[it.state] + '</span>';
  if (it.pending) tags += '<span class="tag">İnceleniyor</span>'; else if (it.review) tags += '<span class="tag">Kontrol et</span>';
  if (it.season === 'yaz') tags += '<span class="tag">Yazlık</span>'; else if (it.season === 'kis') tags += '<span class="tag">Kışlık</span>';
  var selOn = UI.sel && UI.sel.indexOf(it.id) >= 0;
  return '<button class="tile' + (selOn ? ' hl' : '') + '" data-act="' + (UI.sel ? 'sel-toggle' : 'item') + '" data-id="' + it.id + '"' + (selOn ? ' style="outline:4px solid var(--accent);outline-offset:2px"' : '') + '><div class="ph" style="' + thumbStyle(it) + '"></div><div class="cap"><b>' + esc(it.name) + '</b><small>' + L.TYPE_SHORT[it.type] + ' · ' + esc(it.color) + '</small><div>' + tags + '</div></div></button>';
}
function forgotten() {
  var u = L.usage(S.logs), t = todayStr();
  return S.items.filter(function (it) {
    if (it.state !== 'temiz' || it.type === 'aksesuar') return false;
    var x = u[it.id];
    if (x) return L.daysBetween(x.last, t) >= 45;
    return it.added ? L.daysBetween(it.added, t) >= 21 : S.logs.length >= 5;
  }).sort(function (a, b) { var ua = u[a.id], ub = u[b.id]; return (ua ? ua.last : '0') < (ub ? ub.last : '0') ? -1 : 1; });
}
function viewCloset() {
  if (!S.items.length) return emptyCloset();
  var h = '<h2>Dolabım</h2><p class="sub">' + S.items.length + ' parça. Takımlar birbirine bağlı değil, her parça kendi başına kombine girer.</p>';
  if (S.items.some(function (i) { return i.demo; })) h += '<div class="bubble warnbox">Siyah takım, Bordo takım gibi parçalar <b>örnek</b>; senin dolabın değil. Kendi parçalarını ekledikçe bunları sil.<div class="row" style="margin-bottom:0"><button class="btn sm" data-act="demo-del">Örnek parçaları sil</button></div></div>';
  h += '<div class="row" style="margin-top:0">' + (UI.sel ? '<span class="small">' + UI.sel.length + ' parça seçildi</span><button class="btn sm" data-act="sel-team"' + (UI.sel.length ? '' : ' disabled') + '>Takım yap</button><button class="btn alt sm" data-act="sel-free"' + (UI.sel.length ? '' : ' disabled') + '>Takımdan çıkar</button><button class="btn alt sm" data-act="sel-off">Bitti</button>'
    : '<button class="btn alt sm" data-act="sel-on">Parça seç: takım yap</button>') + '</div>';
  var nK = S.items.filter(function (i) { return i.state === 'kirli'; }).length, nU = S.items.filter(function (i) { return i.state === 'utu'; }).length;
  if (nK || nU) {
    h += '<div class="bubble"><b>' + [nK ? 'Çamaşırda ' + nK + ' parça' : '', nU ? 'Ütü bekleyen ' + nU + ' parça' : ''].filter(Boolean).join(', ') + '</b> var. Bunlar temizlenene kadar önermiyorum.' +
      '<div class="row" style="margin-bottom:0"><button class="btn alt sm" data-act="ftype" data-t="__bakim">Göster</button>' +
      (nK ? '<button class="btn sm" data-act="wash-all">Hepsi yıkandı</button>' : '') + (nU ? '<button class="btn alt sm" data-act="iron-all">Hepsi ütülendi</button>' : '') + '</div></div>';
  }
  var fg = forgotten();
  if (fg.length) {
    h += '<div class="recipe"><h3>Uzun süredir giymediklerin</h3><p class="sub small">Bunlardan biriyle kombin kurmamı ister misin?</p><div class="mini">' +
      fg.slice(0, 8).map(function (it) { return '<button class="m" style="background:none;border:0;cursor:pointer;color:inherit" data-act="must" data-id="' + it.id + '"><div class="thumb" style="' + thumbStyle(it) + '"></div>' + esc(it.name) + '</button>'; }).join('') + '</div></div>';
  }
  h += '<input type="search" id="q" placeholder="Parça ara" value="' + esc(UI.q) + '" aria-label="Parça ara"><div class="chips">';
  h += '<button class="chip" data-act="ftype" data-t="" aria-pressed="' + (UI.type === '') + '">Hepsi</button>';
  var nRev = S.items.filter(function (i) { return i.review; }).length;
  if (nRev) h += '<button class="chip" data-act="ftype" data-t="__review" aria-pressed="' + (UI.type === '__review') + '">Kontrol et (' + nRev + ')</button>';
  Object.keys(L.TYPE_SHORT).forEach(function (t) { if (S.items.some(function (i) { return i.type === t; })) h += '<button class="chip" data-act="ftype" data-t="' + t + '" aria-pressed="' + (UI.type === t) + '">' + L.TYPE_SHORT[t] + '</button>'; });
  h += '</div>';
  var q = UI.q.trim().toLocaleLowerCase('tr'), any = false;
  famNames().forEach(function (f) {
    var list = S.items.filter(function (i) {
      return (i.family || 'Takımsız') === f && (!UI.type || (UI.type === '__bakim' ? i.state !== 'temiz' : UI.type === '__review' ? i.review : i.type === UI.type)) && (!q || (i.name + ' ' + i.color).toLocaleLowerCase('tr').indexOf(q) >= 0);
    });
    if (!list.length) return; any = true;
    h += '<section class="fam"><header><h3>' + esc(f) + ' <span class="sub small">' + list.length + ' parça</span>' + (f !== 'Takımsız' ? ' <button class="btn alt sm" data-act="fam-rename" data-fam="' + esc(f) + '">Adını değiştir</button>' : '') + '</h3>';
    if (f !== 'Takımsız') {
      var lk = !!(S.families[f] && S.families[f].lock);
      h += '<div class="switch"><button type="button" data-act="lock" data-fam="' + esc(f) + '" aria-pressed="' + lk + '" aria-label="Birlikte öner"></button><span>' + (lk ? 'Bu takımı hep birlikte öner' : 'Parçaları ayrı ayrı kullan') + '</span></div>';
    }
    h += '</header><div class="grid">' + list.map(tile).join('') + '</div></section>';
  });
  if (!any) h += '<div class="empty">Aramana uyan parça bulamadım.</div>';
  return h;
}

function viewAdd() {
  if (UI.form) return viewForm();
  if (UI.opics) return viewOutfitPhoto();
  var qt = queueText(), rv = S.items.filter(function (i) { return i.review; }).length;
  return '<h2>Dolabına ne ekleyelim?</h2>' + (qt ? '<div class="bubble">' + qt + '</div>' : '') +
    '<div class="cols"><div class="recipe"><h3>Hızlı ekle</h3><p class="sub">Fotoğrafı çek ya da galeriden istediğin kadar seç. Hepsi hemen dolaba girer. ' + (aiOn() ? 'Türünü, rengini, kumaşını ve arka planını' : 'Arka planını') + ' ben arka planda hallederim, beklemene gerek yok.</p>' +
    '<div class="row"><button class="btn" data-act="quick-cam">Fotoğraf çek</button><button class="btn alt" data-act="quick-gallery">Galeriden seç (çoklu)</button></div></div>' +
    '<div class="recipe"><h3>Kombin fotoğraflarından</h3><p class="sub">' + (aiOn() ? 'Eski kombin fotoğraflarını toplu seç. İçlerindeki parçaları arka planda bulup dolabına eklerim.' : 'Bunun için Ayarlar’a yapay zeka anahtarını eklemen gerekiyor.') + '</p><div class="row"><button class="btn alt" data-act="quick-outfits"' + (aiOn() ? '' : ' disabled') + '>Kombin fotoğrafları seç</button><button class="btn alt sm" data-act="outfit-photo">Tek fotoğrafı elle kırp</button></div></div></div>' +
    (rv ? '<div class="bubble"><b>' + rv + ' parça</b> kontrolünü bekliyor. Dolabım’da “Kontrol et” filtresinden bakıp yanlışları düzeltebilirsin.<div class="row" style="margin-bottom:0"><button class="btn alt sm" data-act="goto-review">Kontrol et</button></div></div>' : '') +
    '<p class="small sub">Tek tek, bilgilerini kendin yazarak eklemek istersen: <button class="btn alt sm" data-act="new-item">Elle ekle</button></p>';
}
function blankForm() { return { id: null, name: '', type: 'ust', color: 'Siyah', season: 'hepsi', family: 'Takımsız', state: 'temiz', bot: false, topuk: false,
  kalinlik: '', boy: '', altTur: '', desen: 'duz', parlak: false, dekolte: false, spor: false,
  dressQ: { kolsuz: false, ince: false, etekOlur: false }, photoFull: null, photoThumb: null }; }
function aiOn() { return !!(S.settings.aiKey && AI); }
function chipGroup(label, key, opts, cur) {
  return '<label class="l">' + label + '</label><div class="chips">' + opts.map(function (o) {
    return '<button type="button" class="chip" data-act="fset" data-k="' + key + '" data-v="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>';
}
function applyAI(f, r) {
  ['type', 'color', 'season', 'kalinlik', 'boy', 'altTur', 'desen', 'parlak', 'dekolte', 'spor', 'bot', 'topuk', 'aksTur', 'metal'].forEach(function (k) { f[k] = r[k]; });
  if (!f.nameTouched) f.name = r.name;
  if (r.type === 'elbise' && r.kalinlik === 'ince') f.dressQ.ince = true;
}
function runFormAI() {
  var f = UI.form; if (!aiOn() || !f || !f.photoFull) return;
  f.aiBusy = true; f.aiDone = false; render();
  AI.analyzeItem(S.settings.aiKey, f.photoFull).then(function (r) {
    if (UI.form !== f) return;
    applyAI(f, r); f.aiBusy = false; f.aiDone = true; render();
  }).catch(function (err) { if (UI.form !== f) return; f.aiBusy = false; render(); toast(AI.message(err && err.code)); });
}
function viewForm() {
  var f = UI.form, h = '<h2>' + (f.id ? 'Parçayı düzenle' : 'Yeni parça') + '</h2>';
  var has = !!(f.photoFull || (f.id && P[f.id]));
  var bg = f.photoFull || (f.id && P[f.id]) || '';
  h += '<div class="photo' + (has ? ' has' : '') + '" role="button" tabindex="0" data-act="pick-photo"' + (has ? ' style="background-image:url(' + bg + ')"' : '') + '><span>' + (has ? 'Değiştirmek için dokun' : 'Fotoğraf çek ya da galeriden seç') + '</span></div>';
  if (f.photoFull) h += '<div class="row"><button class="btn alt sm" data-act="crop-photo">Kırp</button><button class="btn alt sm" data-act="drop-photo">Fotoğrafı kaldır</button></div>';
  if (f.aiBusy) h += '<div class="bubble">Fotoğrafa bakıyorum, birkaç saniye…</div>';
  else if (f.aiDone) h += '<div class="bubble">Bilgileri ben doldurdum. Yanlış olan varsa düzelt.</div>';
  else if (f.photoFull && aiOn()) h += '<div class="row"><button class="btn alt sm" data-act="ai-form">Yapay zekayla doldur</button></div>';
  h += '<label class="l" for="f-name">Adı ne olsun?</label><input type="text" id="f-name" data-f="name" value="' + esc(f.name) + '" placeholder="Örn. Bordo midi etek">';
  h += '<label class="l" for="f-type">Ne tür?</label><select id="f-type" data-f="type">' + Object.keys(L.TYPES).map(function (t) { return '<option value="' + t + '"' + (f.type === t ? ' selected' : '') + '>' + L.TYPES[t] + '</option>'; }).join('') + '</select>';
  h += '<label class="l">Rengi</label><div class="swatches">' + Object.keys(L.COLORS).map(function (c) {
    return '<button type="button" class="sw" data-act="color" data-c="' + c + '" aria-label="' + c + '" aria-pressed="' + (f.color === c) + '" style="background:' + L.COLORS[c] + '"></button>'; }).join('') + '</div><p class="sub small">Seçilen renk: ' + esc(f.color) + '</p>';
  h += '<label class="l" for="f-season">Hangi mevsim?</label><select id="f-season" data-f="season">' + Object.keys(L.SEASONS).map(function (s) { return '<option value="' + s + '"' + (f.season === s ? ' selected' : '') + '>' + L.SEASONS[s] + '</option>'; }).join('') + '</select>';
  h += '<label class="l" for="f-family">Hangi takımdan?</label><input type="text" id="f-family" data-f="family" value="' + esc(f.family) + '" placeholder="Örn. Siyah takım">';
  var fams = famNames().filter(function (n) { return n !== 'Takımsız'; });
  h += '<p class="small sub" style="margin:4px 0">İstediğin adı yazabilirsin (örn. Spor takım, Kot takım). Takım parçaları yine ayrı ayrı kombinlenir.</p><div class="chips"><button type="button" class="chip" data-act="fam-pick" data-fam="Takımsız" aria-pressed="' + (f.family === 'Takımsız') + '">Takımı yok</button>' +
    fams.map(function (n) { return '<button type="button" class="chip" data-act="fam-pick" data-fam="' + esc(n) + '" aria-pressed="' + (f.family === n) + '">' + esc(n) + '</button>'; }).join('') + '</div>';
  if (['ust', 'katman', 'alt', 'elbise', 'dis'].indexOf(f.type) >= 0) h += chipGroup('Kumaşı', 'kalinlik', [['ince', 'İnce'], ['kalin', 'Kalın'], ['', 'Bilmiyorum']], f.kalinlik);
  if (f.type === 'alt') h += chipGroup('Ne tür alt?', 'altTur', [['etek', 'Etek'], ['pantolon', 'Pantolon'], ['sort', 'Şort']], f.altTur);
  if ((f.type === 'alt' && f.altTur !== 'pantolon') || f.type === 'elbise') h += chipGroup('Boyu', 'boy', [['mini', 'Mini'], ['midi', 'Midi'], ['uzun', 'Uzun']], f.boy);
  if (f.type !== 'canta' && f.type !== 'aksesuar') h += chipGroup('Deseni', 'desen', [['duz', 'Düz'], ['cizgili', 'Çizgili'], ['desenli', 'Desenli']], f.desen || 'duz');
  if (f.type !== 'ayak' && f.type !== 'canta' && f.type !== 'aksesuar') {
    h += '<label class="check"><input type="checkbox" data-f="parlak"' + (f.parlak ? ' checked' : '') + '><span>Parlak kumaş (saten, ipek görünümlü, payet)</span></label>';
    h += '<label class="check"><input type="checkbox" data-f="dekolte"' + (f.dekolte ? ' checked' : '') + '><span>Dekolteli</span></label>';
    h += '<label class="check"><input type="checkbox" data-f="spor"' + (f.spor ? ' checked' : '') + '><span>Spor ya da rahat parça (tayt, eşofman, spor üst)</span></label>';
  }
  if (f.type === 'aksesuar') {
    h += chipGroup('Ne tür aksesuar?', 'aksTur', Object.keys(L.AKS_TUR).map(function (k) { return [k, L.AKS_TUR[k]]; }), f.aksTur);
    h += chipGroup('Metal tonu', 'metal', Object.keys(L.METAL).map(function (k) { return [k, L.METAL[k]]; }), f.metal || 'yok');
  }
  if (f.type === 'ayak') {
    h += '<label class="check"><input type="checkbox" data-f="bot"' + (f.bot ? ' checked' : '') + '><span>Çizme ya da bot (soğuk ve yağmurlu günlerde öne çıkar)</span></label>';
    h += '<label class="check"><input type="checkbox" data-f="topuk"' + (f.topuk ? ' checked' : '') + '><span>Topuklu</span></label>';
    h += '<label class="check"><input type="checkbox" data-f="spor"' + (f.spor ? ' checked' : '') + '><span>Spor ayakkabı</span></label>';
  }
  if (f.type === 'elbise') {
    h += '<p class="sub small">Elbiseyi kışa uyarlayabilmem için üç kısa soru:</p>' +
      '<label class="check"><input type="checkbox" data-q="kolsuz"' + (f.dressQ.kolsuz ? ' checked' : '') + '><span>Kolsuz ya da askılı</span></label>' +
      '<label class="check"><input type="checkbox" data-q="ince"' + (f.dressQ.ince ? ' checked' : '') + '><span>Kumaşı ince</span></label>' +
      '<label class="check"><input type="checkbox" data-q="etekOlur"' + (f.dressQ.etekOlur ? ' checked' : '') + '><span>Belden aşağıda tutup etek gibi giyilebilir</span></label>';
  }
  if (f.id) h += '<label class="l" for="f-state">Durumu</label><select id="f-state" data-f="state"><option value="temiz"' + (f.state === 'temiz' ? ' selected' : '') + '>Temiz</option><option value="kirli"' + (f.state === 'kirli' ? ' selected' : '') + '>Çamaşırda</option><option value="utu"' + (f.state === 'utu' ? ' selected' : '') + '>Ütü bekliyor</option></select>';
  h += '<div class="row"><button class="btn" data-act="save-item">' + (f.id ? 'Değişiklikleri kaydet' : 'Dolabıma ekle') + '</button><button class="btn alt" data-act="cancel-form">Vazgeç</button></div>';
  return h;
}
function viewOutfitPhoto() {
  var o = UI.opics;
  if (o.busy) return '<h2>Kombin fotoğrafı</h2><div class="photo has" style="background-image:url(' + o.src + ');min-height:300px"></div><div class="bubble">Fotoğraftaki parçaları arıyorum, birkaç saniye…</div>';
  if (o.found && o.found.length) {
    var h = '<h2>Bunları buldum</h2><p class="sub">Eklemek istemediklerinin işaretini kaldır, yanlış olanları düzelt.</p>';
    o.found.forEach(function (x, i) {
      h += '<div class="slot" style="align-items:flex-start"><label class="check" style="margin:0"><input type="checkbox" data-found="' + i + '" data-k="on"' + (x.on ? ' checked' : '') + ' aria-label="Ekle"></label>' +
        '<div class="thumb" style="width:84px;height:84px;background-image:url(' + x.thumb + ')"></div><div class="t">' +
        '<input type="text" data-found="' + i + '" data-k="name" value="' + esc(x.name) + '" aria-label="Adı">' +
        '<div class="row" style="margin:6px 0 0"><select data-found="' + i + '" data-k="type" aria-label="Türü" style="flex:1">' + Object.keys(L.TYPE_SHORT).map(function (t) { return '<option value="' + t + '"' + (x.type === t ? ' selected' : '') + '>' + L.TYPE_SHORT[t] + '</option>'; }).join('') + '</select>' +
        '<select data-found="' + i + '" data-k="color" aria-label="Rengi" style="flex:1">' + Object.keys(L.COLORS).map(function (c) { return '<option' + (x.color === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
        '<small>' + [x.kalinlik === 'kalin' ? 'Kalın' : x.kalinlik === 'ince' ? 'İnce' : '', x.boy ? x.boy[0].toLocaleUpperCase('tr') + x.boy.slice(1) : '', x.spor ? 'Spor' : '', L.SEASONS[x.season]].filter(Boolean).join(' · ') + '</small></div></div>';
    });
    var n = o.found.filter(function (x) { return x.on; }).length;
    h += '<div class="row"><button class="btn" data-act="found-save"' + (n ? '' : ' disabled') + '>' + n + ' parçayı dolaba ekle</button><button class="btn alt" data-act="op-crop">Bir parçayı elle kırp</button><button class="btn alt" data-act="op-done">Vazgeç</button></div>';
    return h;
  }
  return '<h2>Kombin fotoğrafı</h2><p class="sub">' + (o.added ? o.added + ' parça ekledin. ' : '') + 'Eklemek istediğin parçanın etrafına parmağınla bir kutu çiz. Her parça için tekrarlayabilirsin.</p>' +
    '<div class="photo has" style="background-image:url(' + o.src + ');min-height:360px"></div>' +
    '<div class="row">' + (aiOn() ? '<button class="btn" data-act="op-ai">Parçaları bul</button>' : '') + '<button class="btn' + (aiOn() ? ' alt' : '') + '" data-act="op-crop">Bir parça seç</button><button class="btn alt" data-act="op-other">Başka fotoğraf</button><button class="btn alt" data-act="op-done">Bitti</button></div>';
}

function viewWinter() {
  var list = S.items.filter(function (i) { return i.season === 'yaz' && (i.type === 'elbise' || i.type === 'alt' || i.type === 'ust'); });
  var h = '<h2>Yazlık parçaları kışa taşı</h2>';
  if (!list.length) return h + '<div class="empty"><p>Henüz yazlık parçan yok. Parçayı eklerken mevsimini “Yazlık” seç, kışa taşıma önerilerini burada göstereyim.</p><button class="btn" data-act="goto" data-tab="add">Parça ekle</button></div>';
  h += '<p class="sub">Katman, kalın çorap, çizme ya da elbiseyi etek gibi giymek: dolabındaki gerçek parçalarla tarifler.</p>';
  list.forEach(function (it) {
    h += '<section class="fam"><div class="slot"><div class="thumb" style="' + thumbStyle(it) + '"></div><div class="t"><b>' + esc(it.name) + '</b><small>' + L.TYPE_SHORT[it.type] + ' · ' + esc(it.color) + '</small></div></div>';
    if (it.type === 'elbise') {
      var q = it.dressQ || {};
      h += '<div class="row small">' + [['kolsuz', 'Kolsuz'], ['ince', 'Kumaşı ince'], ['etekOlur', 'Etek gibi giyilir']].map(function (p) {
        return '<button class="chip" data-act="dq" data-id="' + it.id + '" data-k="' + p[0] + '" aria-pressed="' + !!q[p[0]] + '">' + p[1] + '</button>'; }).join('') + '</div>';
    }
    L.winterRecipes(it, { items: S.items }).forEach(function (r) {
      h += '<div class="recipe"><h3>' + esc(r.baslik) + '</h3><p>' + esc(r.aciklama) + '</p>';
      if (r.eksik) h += '<p class="sub small">' + esc(r.eksik) + '</p>';
      else h += '<div class="mini">' + r.parcalar.map(function (p) { return '<div class="m"><div class="thumb" style="' + thumbStyle(p.item) + '"></div>' + esc(p.item.name) + '<br><b>%' + p.pct + '</b></div>'; }).join('') + '</div>';
      h += '</div>';
    });
    h += '</section>';
  });
  return h;
}

function viewDiary() {
  var logs = S.logs.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  var h = '<h2>Kombin günlüğü</h2>' + (S.items.length ? viewSummary() : '');
  if (!logs.length) return h + '<div class="empty"><p>Giydiğin kombinleri “Bunu giyiyorum” ya da “Kendi kombinimi giydim” ile kaydedince burada görürsün.</p></div>';
  var ym = L.dayStr(new Date()).slice(0, 7);
  h += '<p class="sub">Bu ay ' + logs.filter(function (l) { return l.date.slice(0, 7) === ym; }).length + ' kombin kaydettin.</p>';
  logs.forEach(function (l) {
    var ps = l.parts.map(getItem).filter(Boolean);
    h += '<div class="log"><div class="row" style="margin:0;justify-content:space-between"><b>' + fmtDate(l.date) + '</b><span><span class="tag">' + (l.kaynak === 'ben' ? 'Kendi kombinim' : 'Önerilen') + '</span><button class="btn alt sm" data-act="card-log" data-id="' + l.id + '">Kart</button> <button class="btn alt sm" data-act="log-del" data-id="' + l.id + '">Sil</button></span></div><div class="parts">' +
      ps.map(function (it) { return '<div class="thumb" style="' + thumbStyle(it) + '" title="' + esc(it.name) + '"></div>'; }).join('') + '</div><p class="small sub">' + ps.map(function (i) { return esc(i.name); }).join(', ') + '</p></div>';
  });
  return h;
}

/* ---------- takvim ---------- */
var MODE_SHORT = { gunluk: '', okul: 'Okul', ders_prova: 'Ders + prova', tam_prova: 'Tam gün prova', dugun: 'Düğün', kamera: 'Kamera önü' };
function addDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return L.dayStr(d); }
function setPlan(date, patch) {
  var p = S.plans[date] = Object.assign(S.plans[date] || {}, patch);
  if (patch.mode === 'gunluk') delete p.mode;
  cleanPlan(date); UI.today.key = ''; save(); renderHeader();
}
function cleanPlan(date) { var p = S.plans[date]; if (p && !p.mode && p.lat == null && !p.slots) delete S.plans[date]; }
function planChanged() { if (UI.plan) UI.plan.edited = true; }
function wText(w) { return w.known ? (w.tMorning != null && w.tAfternoon != null ? w.tMorning + '° / ' + w.tAfternoon + '°' : w.temp + '°') + (w.rain ? ', yağmur ihtimali' : '') : 'hava tahmini yok'; }
function dirtyIn(slots) { return Object.keys(slots || {}).map(function (k) { return getItem(slots[k]); }).filter(function (i) { return i && i.state !== 'temiz'; }); }
function viewCal() {
  if (UI.calView === 'trip') return viewTrip();
  if (UI.calView === 'trips') return viewTrips();
  if (UI.calDay) return viewCalDay();
  var h = '<div class="row" style="justify-content:space-between;margin-top:0"><h2 style="margin:0">Takvim</h2><button class="btn sm" data-act="trips">Valiz hazırla</button></div><p class="sub">Önümüzdeki 14 gün. Bir güne dokun, o günün modunu, gideceğin yeri ve kombinini ayarla.</p>';
  for (var i = 0; i < 14; i++) {
    var date = addDays(i), p = S.plans[date] || {}, w = weatherFor(date, p), sl = resolveSlots(p.slots);
    var tags = [i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : '', MODE_SHORT[p.mode || 'gunluk'], p.city || ''].filter(Boolean);
    h += '<button class="log" style="width:100%;text-align:left;cursor:pointer;display:block" data-act="cal-day" data-date="' + date + '">' +
      '<div class="row" style="margin:0;justify-content:space-between"><b>' + fmtDate(date) + '</b><span class="small sub">' + esc(wText(w)) + '</span></div>' +
      (tags.length ? '<div>' + tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' : '');
    if (sl) {
      h += '<div class="parts">' + L.SLOT_ORDER.map(function (k) { return sl[k] ? '<div class="thumb" style="' + thumbStyle(sl[k]) + '"></div>' : ''; }).join('') + '</div>';
      var dz = dirtyIn(p.slots);
      if (dz.length) h += '<p class="small" style="color:var(--warn)">' + dz.map(function (x) { return esc(x.name); }).join(', ') + ' şu an ' + (dz.length > 1 ? 'çamaşırda ya da ütü bekliyor' : (dz[0].state === 'kirli' ? 'çamaşırda' : 'ütü bekliyor')) + '.</p>';
    } else h += '<p class="small sub" style="margin:4px 0 0">Kombin planlanmadı</p>';
    h += '</button>';
  }
  return h;
}
function ensurePlan() {
  var date = UI.calDay, p = S.plans[date] || {}, c = ctxFor(date);
  var key = [date, JSON.stringify(p), c.weather.temp, S.items.length, S.items.map(function (i) { return i.state; }).join('')].join('#');
  if (!UI.plan || UI.plan.key !== key) UI.plan = { key: key, idx: 0, ranked: L.missingHint(readyItems()) ? [] : L.suggest(c), slots: null };
  if (!UI.plan.slots) {
    var ps = resolveSlots(p.slots);
    if (ps && UI.plan.idx === 0) { UI.plan.slots = ps; UI.plan.saved = true; UI.plan.flags = { warns: [] }; }
    else {
      var r = UI.plan.ranked, o = r.length ? r[UI.plan.idx % r.length] : null;
      UI.plan.slots = o ? Object.assign({}, o.slots) : null; UI.plan.flags = o ? o.flags : null; UI.plan.saved = false;
    }
  }
}
function viewCalDay() {
  var date = UI.calDay, p = S.plans[date] || {}, w = weatherFor(date, p), pl = placeOf(p);
  ensurePlan();
  var h = '<div class="row" style="margin-top:0"><button class="btn alt sm" data-act="cal-back">Takvime dön</button></div><h2>' + fmtDate(date) + '</h2>';
  h += '<p class="sub">' + esc(pl.city) + ': ' + esc(wText(w)) + '</p>';
  h += '<p class="sub small" style="margin:10px 0 0">O gün ne var?</p><div class="chips">' + Object.keys(L.MODES).map(function (m) {
    return '<button class="chip" data-act="cal-mode" data-m="' + m + '" aria-pressed="' + ((p.mode || 'gunluk') === m) + '">' + L.MODES[m] + '</button>'; }).join('') + '</div>';
  h += '<label class="l" for="c-city">Nerede olacaksın?</label><div class="row" style="margin:0"><input type="text" id="c-city" placeholder="Şehir yaz, örn. Ankara" value="' + esc(p.city || '') + '" style="flex:1"><button class="btn alt sm" data-act="cal-city-find">Ara</button>' +
    (p.lat != null ? '<button class="btn alt sm" data-act="cal-home">' + esc(S.settings.city) + '’a dön</button>' : '') + '</div>';
  (UI.calCity || []).forEach(function (c, i) { h += '<button class="opt" data-act="cal-city-pick" data-i="' + i + '">' + esc(c.name) + (c.sub ? ' · ' + esc(c.sub) : '') + '</button>'; });
  if (!w.known) h += '<p class="small sub">Bu tarih için hava tahmini henüz yok ya da internet bağlantısı yok. Tahmin en fazla 16 gün ilerisi için gelir.</p>';
  var s = UI.plan.slots;
  h += '<h3 style="margin-top:20px">' + (UI.plan.saved ? 'Planladığın kombin' : 'Önerim') + '</h3>';
  if (!s) {
    h += '<div class="bubble warnbox">' + (L.missingHint(readyItems()) || 'Bu gün için uygun kombin çıkaramadım. Başka bir mod seç ya da dolabına parça ekle.') + '</div>';
  } else {
    L.SLOT_ORDER.forEach(function (sl) { var it = s[sl]; if (it) h += slotRow(sl, it).replace('data-act="swap"', 'data-act="swap-plan"'); });
    var notes = [];
    var dz = dirtyIn(slotIds(s));
    dz.forEach(function (x) { notes.push('<b>' + esc(x.name) + '</b> şu an ' + (x.state === 'kirli' ? 'çamaşırda' : 'ütü bekliyor') + '. O güne kadar hazır olmasını unutma.'); });
    ((UI.plan.flags && UI.plan.flags.warns) || []).forEach(function (x) { if (!/çamaşırda/.test(x.warn)) notes.push('Dikkat: <b>' + esc(x.name) + '</b> ' + esc(x.warn) + '.'); });
    if (w.known && w.tMorning - w.tAfternoon <= -6 && (s.katman || s.dis)) notes.push('Sabah ' + w.tMorning + '°, öğleden sonra ' + w.tAfternoon + '°. Katmanlı giyin.');
    if (w.rain) notes.push('O gün yağmur ihtimali var.');
    if (notes.length) h += '<div class="bubble">' + notes.join('<br><br>') + '</div>';
    h += '<div class="row">' + (UI.plan.saved && !UI.plan.edited ? '' : '<button class="btn" data-act="plan-save">' + (UI.plan.saved ? 'Değişikliği kaydet' : 'Bu kombini planla') + '</button>') +
      '<button class="btn alt" data-act="plan-next">' + (UI.plan.saved ? 'Başka öneri göster' : 'Başka bir şey') + '</button>' +
      '<button class="btn alt sm" data-act="card-plan">Kart</button>' +
      (UI.plan.saved ? '<button class="btn danger sm" data-act="plan-clear">Planı sil</button>' : '') + '</div>';
  }
  if (S.plans[date]) h += '<button class="btn alt sm" data-act="plan-clear-all">Bu günü tamamen temizle</button>';
  return h;
}

/* ---------- hızlı kontrol ---------- */
UI.tagItem = function () { var skip = UI.tagSkip || []; return S.items.filter(function (i) { return (i.review || i.pending) && skip.indexOf(i.id) < 0; })[0] || null; };
function viewTag() {
  var it = UI.tagItem(), left = S.items.filter(function (i) { return i.review || i.pending; }).length;
  var h = '<div class="row" style="margin-top:0"><button class="btn alt sm" data-act="goto" data-tab="closet">Dolabım’a dön</button></div><h2>Hızlı kontrol</h2>';
  if (!it) { UI.tagSkip = []; return h + '<div class="bubble">Kontrol edilecek parça kalmadı. Bugün sekmesinde kombinlerin hazır.</div><button class="btn" data-act="goto" data-tab="today">Bugün’e git</button>'; }
  h += '<p class="sub">' + left + ' parça kaldı. Doğru olanlara dokun, “Doğru, sıradaki” de.</p>';
  h += '<div class="photo has" style="min-height:300px;background-image:url(' + (P[it.id] || '') + ');background-size:contain"></div>';
  h += '<p><b>' + esc(it.name) + '</b>' + (it.pending ? ' <span class="tag">yapay zeka henüz bakmadı</span>' : '') + '</p>';
  h += '<div class="chips">' + Object.keys(L.TYPE_SHORT).map(function (t) { return '<button class="chip" data-act="tag-type" data-v="' + t + '" aria-pressed="' + (it.type === t) + '">' + L.TYPE_SHORT[t] + '</button>'; }).join('') + '</div>';
  h += '<div class="swatches" style="margin:8px 0">' + Object.keys(L.COLORS).map(function (c) { return '<button type="button" class="sw" data-act="tag-color" data-v="' + c + '" aria-label="' + c + '" aria-pressed="' + (it.color === c) + '" style="background:' + L.COLORS[c] + '"></button>'; }).join('') + '</div><p class="small sub">Renk: ' + esc(it.color) + '</p>';
  if (it.type === 'alt') h += '<div class="chips">' + [['etek', 'Etek'], ['pantolon', 'Pantolon'], ['sort', 'Şort']].map(function (o) { return '<button class="chip" data-act="tag-set" data-k="altTur" data-v="' + o[0] + '" aria-pressed="' + (it.altTur === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>';
  if ((it.type === 'alt' && it.altTur !== 'pantolon') || it.type === 'elbise') h += '<div class="chips">' + [['mini', 'Mini'], ['midi', 'Midi'], ['uzun', 'Uzun']].map(function (o) { return '<button class="chip" data-act="tag-set" data-k="boy" data-v="' + o[0] + '" aria-pressed="' + (it.boy === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>';
  if (['ust', 'katman', 'alt', 'elbise', 'dis'].indexOf(it.type) >= 0) h += '<div class="chips">' + [['ince', 'İnce kumaş'], ['kalin', 'Kalın kumaş']].map(function (o) { return '<button class="chip" data-act="tag-set" data-k="kalinlik" data-v="' + o[0] + '" aria-pressed="' + (it.kalinlik === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>';
  h += '<div class="row"><button class="btn" data-act="tag-ok">Doğru, sıradaki</button><button class="btn alt" data-act="tag-skip">Sonra</button><button class="btn danger sm" data-act="tag-del">Bu parçayı sil</button></div>';
  return h;
}

/* ---------- temiz ürün fotoğrafı (ücretli) ---------- */
function makeStudio(id) {
  var it = getItem(id); if (!it) return;
  toast('Temiz fotoğrafı hazırlıyorum, bir dakika sürebilir.');
  DB.get('photos', id).then(function (full) {
    var src = full || P[id];
    return DB.get('photos', id + '#orig').then(function (orig) {
      var base = orig || src;
      return (orig ? Promise.resolve() : DB.set('photos', id + '#orig', src)).then(function () { return resize(base, 1000, 0.9); });
    });
  }).then(function (small) { return AI.productPhoto(S.settings.aiKey, small, it.name); })
    .then(function (url) { return resize(url, 1000, 0.92).then(function (full) { return resize(full, 360, 0.85).then(function (th) {
      it.studio = true; it.cut = false; P[id] = th; delete P[id + '#cut']; delete CUT[id];
      return Promise.all([DB.set('photos', id, full), DB.set('thumbs', id, th), DB.del('cutouts', id)]);
    }); }); })
    .then(function () { save(); render(); toast('Temiz ürün fotoğrafı hazır.'); })
    .catch(function (err) { toast(AI.message(err && err.code)); });
}
function undoStudio(id) {
  var it = getItem(id);
  DB.get('photos', id + '#orig').then(function (orig) {
    if (!orig) return;
    return resize(orig, 360, 0.8).then(function (th) { it.studio = false; P[id] = th; delete CUT[id]; return Promise.all([DB.set('photos', id, orig), DB.set('thumbs', id, th), DB.del('cutouts', id)]); });
  }).then(function () { save(); closeSheet(); render(); toast('Eski fotoğrafa döndüm.'); });
}

/* ---------- sohbet ---------- */
function idsToSlots(ids) {
  var o = { ust: null, alt: null, elbise: null, katman: null, dis: null, ayak: null, canta: null }, aks = 0;
  ids.map(getItem).filter(Boolean).forEach(function (it) {
    var t = it.type;
    if (t === 'aksesuar') { if (aks < 3) o['aks' + (++aks)] = it; return; }
    if (t === 'katman') { if (!o.katman) o.katman = it; else if (!o.ust) o.ust = it; return; }
    if (!o[t]) o[t] = it;
  });
  if (!o.ust && !o.elbise && o.katman) { o.ust = o.katman; o.katman = null; }
  return o;
}
function chatContext() {
  var pl = placeOf(null), fc = UI.fc[pl.key] || {}, f = [], p = [];
  for (var i = 0; i < 7; i++) {
    var d = addDays(i), w = fc[d];
    if (w) f.push(d + ': ' + w.tMorning + '°/' + w.tAfternoon + '°' + (w.rain ? ' yağmur' : ''));
    var pp = S.plans[d];
    if (pp) p.push(d + ': ' + [pp.mode ? L.MODES[pp.mode] : '', pp.city || '', pp.slots ? 'kombin planlı' : ''].filter(Boolean).join(', '));
  }
  return { name: S.settings.name, today: todayStr(), weekday: GUNLER[new Date().getDay()], city: S.settings.city, forecast: f.join('; '), plans: p.join('; '), items: S.items };
}
function viewChat() {
  ensureForecast(placeOf(null));
  var h = '<div class="row" style="margin-top:0"><button class="btn alt sm" data-act="goto" data-tab="today">Bugün’e dön</button></div><h2>Bana sor</h2>';
  if (!aiOn()) return h + '<div class="bubble">Yazışarak öneri için Ayarlar’a yapay zeka anahtarını yapıştır.</div>';
  if (!UI.chat.length) h += '<div class="bubble">Ne giyeceğini sor, dolabındaki parçalarla cevap vereyim. Örneğin “Yarın sabah dersim, akşam provam var” ya da “Cumartesi düğünde görevliyim, şık ama rahat bir şey”.</div>' +
    '<div class="chips">' + ['Yarın ne giyeyim?', 'Bu hafta okul için 3 kombin', 'Pudra elbisemi kışın nasıl giyerim?'].map(function (q) { return '<button class="chip" data-act="chat-quick" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>';
  UI.chat.forEach(function (m, mi) {
    if (m.role === 'user') { h += '<div class="bubble" style="margin-left:15%;border-radius:22px 22px 6px 22px;background:var(--accent);color:var(--accent-ink);border-color:var(--accent)">' + esc(m.text) + '</div>'; return; }
    h += '<div class="bubble" style="margin-right:10%">' + esc(m.text).replace(/\n/g, '<br>') + '</div>';
    (m.outfits || []).forEach(function (o, oi) {
      var sl = idsToSlots(o.ids);
      h += '<div class="log"><b>' + esc(o.label) + '</b>' + (o.date ? ' <span class="tag">' + fmtDate(o.date) + '</span>' : '') +
        '<div class="parts">' + L.SLOT_ORDER.map(function (k) { return sl[k] ? '<div class="thumb" style="' + thumbStyle(sl[k]) + '" title="' + esc(sl[k].name) + '"></div>' : ''; }).join('') + '</div>' +
        '<p class="small sub">' + L.SLOT_ORDER.map(function (k) { return sl[k] ? esc(sl[k].name) : ''; }).filter(Boolean).join(', ') + '</p><div class="row" style="margin-bottom:0">' +
        (!o.date || o.date === todayStr() ? '<button class="btn sm" data-act="chat-today" data-m="' + mi + '" data-o="' + oi + '">Bugüne uygula</button>' : '') +
        (o.date && o.date > todayStr() && L.daysBetween(todayStr(), o.date) < 14 ? '<button class="btn sm" data-act="chat-plan" data-m="' + mi + '" data-o="' + oi + '">' + fmtDate(o.date) + ' için planla</button>' : '') +
        '<button class="btn alt sm" data-act="chat-card" data-m="' + mi + '" data-o="' + oi + '">Kart</button></div></div>';
    });
  });
  if (UI.chatBusy) h += '<div class="bubble" style="margin-right:10%">Dolabına bakıyorum…</div>';
  h += '<div class="row"><input type="text" id="chat-in" placeholder="Yaz…" style="flex:1"' + (UI.chatBusy ? ' disabled' : '') + '><button class="btn" data-act="chat-send"' + (UI.chatBusy ? ' disabled' : '') + '>Gönder</button></div>';
  if (UI.chat.length) h += '<button class="btn alt sm" data-act="chat-clear">Sohbeti temizle</button>';
  return h;
}
function sendChat(msg) {
  msg = (msg || '').trim(); if (!msg || UI.chatBusy) return;
  var hist = UI.chat.slice(-8);
  UI.chat.push({ role: 'user', text: msg }); UI.chatBusy = true; render(); window.scrollTo(0, document.body.scrollHeight);
  AI.chat(S.settings.aiKey, chatContext(), hist, msg).then(function (r) {
    UI.chat.push({ role: 'ai', text: r.reply, outfits: r.outfits });
  }).catch(function (err) { UI.chat.push({ role: 'ai', text: AI.message(err && err.code) }); })
    .then(function () { UI.chatBusy = false; if (UI.tab === 'chat') { render(); window.scrollTo(0, document.body.scrollHeight); var ci = $('#chat-in'); if (ci) ci.focus(); } });
}

/* ---------- özet ---------- */
function viewSummary() {
  var ym = UI.sumYm || todayStr().slice(0, 7), r = L.monthlySummary(S.logs, S.items, ym), p = ym.split('-');
  var h = '<div class="recipe"><div class="row" style="margin:0;justify-content:space-between"><h3>' + AYLAR[+p[1] - 1] + ' ' + p[0] + ' özeti</h3><span><button class="iconbtn" data-act="sum-prev" aria-label="Önceki ay">‹</button> <button class="iconbtn" data-act="sum-next" aria-label="Sonraki ay">›</button></span></div>';
  if (!r.cur.days) return h + '<p class="sub small">Bu ay henüz kombin kaydetmedin.</p></div>';
  h += '<p>' + r.cur.days + ' gün kombin kaydettin' + (r.cur.own ? ', ' + r.cur.own + ' tanesini kendin kurdun' : '') + '. ' + r.notes.map(esc).join(' ') + '</p>';
  r.cur.colors.slice(0, 6).forEach(function (c) {
    h += '<div class="row" style="margin:6px 0;flex-wrap:nowrap"><span style="width:84px" class="small">' + esc(c.color) + '</span><div style="flex:1;height:14px;border-radius:8px;background:var(--line)"><div style="height:14px;border-radius:8px;width:' + c.pct + '%;background:' + (L.COLORS[c.color] || '#999') + ';border:1px solid var(--line)"></div></div><span class="small" style="width:44px;text-align:right">%' + c.pct + '</span></div>';
  });
  if (r.cur.top.length) h += '<p class="small sub" style="margin-top:10px">En çok giydiklerin: ' + r.cur.top.map(function (x) { return esc(x.item.name) + ' (' + x.n + ')'; }).join(', ') + '</p>';
  if (r.unworn) h += '<p class="small sub">Bu ay hiç giymediğin ' + r.unworn + ' kıyafet var. Dolabım’daki “Uzun süredir giymediklerin” bölümüne bakabilirsin.</p>';
  h += '</div>';
  var g = L.gapAnalysis(S.items);
  if (g.length) {
    h += '<div class="recipe"><h3>Dolabında eksik olanlar</h3><p class="sub small">Alışveriş önerisi değil, sadece fikir: bu temel parçalardan biri olsa, dolabındaki parçalarla şu kadar yeni kombin çıkar.</p>';
    g.forEach(function (x) { h += '<div class="slot"><div class="thumb" style="width:44px;height:44px;background:' + (L.COLORS[x.item.color] || '#ccc') + '"></div><div class="t"><b>' + esc(x.item.name) + '</b><small>' + x.n + ' yeni kombin</small></div></div>'; });
    h += '</div>';
  }
  return h;
}

function render() {
  var v = $('#view'), tab = UI.tab;
  var fn = { tag: viewTag, chat: viewChat, today: viewToday, cal: viewCal, closet: viewCloset, add: viewAdd, winter: viewWinter, diary: viewDiary }[tab];
  var scroll = window.scrollY;
  v.innerHTML = fn();
  document.querySelectorAll('nav button').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === tab)); });
  var q = $('#q'); if (q) q.oninput = function () { UI.q = q.value; var pos = q.selectionStart; render(); var q2 = $('#q'); if (q2) { q2.focus(); q2.setSelectionRange(pos, pos); } };
  window.scrollTo(0, scroll);
}
function go(tab, push) {
  if (tab !== 'cal') { UI.calView = null; }
  UI.tab = tab; if (tab !== 'add') { UI.form = null; }
  if (push !== false) history.pushState({ tab: tab }, '');
  render(); window.scrollTo(0, 0);
}

/* ---------- sheet ---------- */
function openSheet(html) { $('#sheetIn').innerHTML = html; $('#sheet').classList.add('on'); $('#sheetIn').scrollTop = 0; }
function closeSheet() { $('#sheet').classList.remove('on'); }
function confirmSheet(msg, label, fn) {
  UI.confirmFn = fn;
  openSheet('<h3>' + esc(msg) + '</h3><div class="row"><button class="btn danger" data-act="confirm-yes">' + esc(label) + '</button><button class="btn alt" data-act="sheet-close">Vazgeç</button></div>');
}
function swapSheet(slot, tg) {
  var s = tg === 'plan' ? UI.plan.slots : UI.today.slots, opts = L.swapOptions(s, slot, tg === 'plan' ? ctxFor(UI.calDay) : ctx());
  var h = '<h3>' + L.SLOT_LABEL[slot] + ' için seçenekler</h3><p class="sub small">Yüzdeler rengin bu kombinle uyumunu gösterir.</p>';
  opts.forEach(function (o) { h += '<button class="opt" data-act="pick" data-tg="' + (tg || '') + '" data-slot="' + slot + '" data-id="' + o.item.id + '"><span class="thumb" style="width:44px;height:44px;' + thumbStyle(o.item) + '"></span><span>' + esc(o.item.name) + '</span><span class="pct">%' + o.pct + '</span></button>'; });
  if (!opts.length) h += '<p>Bu türde başka uygun parçan yok. Ekle sekmesinden yenisini ekleyebilirsin.</p>';
  if (['katman', 'dis', 'canta'].indexOf(slot) >= 0) h += '<button class="btn alt" data-act="pick-none" data-tg="' + (tg || '') + '" data-slot="' + slot + '">Bunu kombinden çıkar</button>';
  openSheet(h);
}
function ownSheet() {
  var h = '<h3>Bugün ne giydin?</h3><p class="sub small">Giydiklerini seç. Bu seçimler önerilerimi senin zevkine göre şekillendirir.</p>';
  ['ust', 'katman', 'alt', 'elbise', 'dis', 'ayak', 'canta', 'aks1', 'aks2'].forEach(function (sl) {
    var list = S.items.filter(function (i) { return L.SLOT_TYPES[sl].indexOf(i.type) >= 0; });
    if (!list.length) return;
    h += '<label class="l" for="o-' + sl + '">' + L.SLOT_LABEL[sl] + '</label><select id="o-' + sl + '" data-own="' + sl + '"><option value="">Yok</option>' + list.map(function (i) { return '<option value="' + i.id + '">' + esc(i.name) + (i.state !== 'temiz' ? ' (' + STATE_LABEL[i.state].toLocaleLowerCase('tr') + ')' : '') + '</option>'; }).join('') + '</select>';
  });
  h += '<div id="ownWarn"></div><div class="row"><button class="btn" data-act="own-save">Kaydet</button><button class="btn alt" data-act="sheet-close">Vazgeç</button></div>';
  openSheet(h);
}
function itemSheet(id) {
  var it = getItem(id); if (!it) return;
  var u = L.usage(S.logs)[id];
  var h = '<h3>' + esc(it.name) + '</h3><div class="photo has" id="sheetPhoto" style="min-height:260px;' + (P[id] ? 'background-image:url(' + P[id] + ')' : 'background:' + (L.COLORS[it.color] || '#ccc')) + '"></div>';
  h += '<p>' + L.TYPE_SHORT[it.type] + ' · ' + esc(it.color) + ' · ' + L.SEASONS[it.season] + (it.family && it.family !== 'Takımsız' ? ' · ' + esc(it.family) : '') + '</p>';
  h += '<p class="sub small">' + (u ? u.count + ' kez giydin, son giyiş: ' + fmtDate(u.last) : 'Henüz giyildi olarak kaydedilmedi.') + '</p>';
  h += '<div class="chips">' + [['temiz', 'Temiz'], ['kirli', 'Çamaşıra attım'], ['utu', 'Ütü bekliyor']].map(function (p) { return '<button class="chip" data-act="state" data-id="' + id + '" data-s="' + p[0] + '" aria-pressed="' + (it.state === p[0]) + '">' + p[1] + '</button>'; }).join('') + '</div>';
  if (P[id]) h += '<div class="switch" style="margin:8px 0"><button type="button" data-act="nocut" data-id="' + id + '" aria-pressed="' + !it.noCut + '" aria-label="Kombin kartında arka planı sil"></button><span>' + (it.noCut ? 'Kombin kartında arka planı silme' : 'Kombin kartında arka planı sil') + '</span></div>';
  if (P[id] && aiOn()) h += '<div class="row"><button class="btn alt sm" data-act="studio" data-id="' + id + '">' + (it.studio ? 'Temiz fotoğrafı yeniden yap' : 'Temiz ürün fotoğrafı yap (ücretli)') + '</button>' + (it.studio ? '<button class="btn alt sm" data-act="studio-undo" data-id="' + id + '">Eski fotoğrafa dön</button>' : '') + '</div>';
  if (it.pending) h += '<p class="small sub">Bu parçayı henüz tanıyorum. Bitince bilgileri kendiliğinden dolacak.</p>';
  else if (it.review) h += '<div class="bubble">Bilgileri doğru mu? <div class="row" style="margin-bottom:0"><button class="btn sm" data-act="review-ok" data-id="' + id + '">Doğru</button><button class="btn alt sm" data-act="edit" data-id="' + id + '">Düzelt</button></div></div>';
  h += '<div class="row"><button class="btn" data-act="edit" data-id="' + id + '">Düzenle</button><button class="btn danger" data-act="remove" data-id="' + id + '">Dolaptan çıkar</button></div>';
  openSheet(h);
  DB.get('photos', id).then(function (full) { var el = $('#sheetPhoto'); if (full && el) { el.style.backgroundImage = 'url(' + full + ')'; el.style.backgroundSize = 'contain'; } });
}
function removedSheet() {
  var rem = S.removed.filter(function (r) { return r.item; }).slice().reverse();
  var why = { yirtildi: 'Yırtıldı', uymuyor: 'Tarzıma uymuyor', verdim: 'Verdim' };
  var h = '<h3>Çıkardığım parçalar</h3><p class="sub small">Yanlışlıkla çıkardığını geri alabilirsin.</p>';
  rem.forEach(function (r) { h += '<div class="slot"><div class="thumb" style="' + thumbStyle(r.item) + '"></div><div class="t"><b>' + esc(r.item.name) + '</b><small>' + (why[r.reason] || '') + ' · ' + fmtDate(r.date) + '</small></div><button class="btn alt sm" data-act="unremove" data-id="' + r.item.id + '">Geri al</button></div>'; });
  h += '<button class="btn alt" data-act="sheet-close">Kapat</button>';
  openSheet(h);
}
function removeSheet(id) {
  openSheet('<h3>Neden çıkarıyorsun?</h3><p class="sub small">Bu bilgiyle ileride benzer parçaları önermemeyi öğrenirim.</p>' +
    [['yirtildi', 'Yırtıldı ya da bozuldu'], ['uymuyor', 'Tarzıma artık uymuyor'], ['verdim', 'Sattım ya da verdim']].map(function (r) { return '<button class="opt" data-act="remove-do" data-id="' + id + '" data-r="' + r[0] + '">' + r[1] + '</button>'; }).join('') +
    '<button class="btn alt" data-act="sheet-close">Vazgeç</button>');
}
function settingsSheet() {
  var s = S.settings, h = '<h3>Ayarlar</h3>';
  h += '<label class="l" for="s-name">Adın</label><input type="text" id="s-name" value="' + esc(s.name) + '">';
  h += '<label class="l" for="s-city">Şehir (hava durumu için)</label><div class="row" style="margin:0"><input type="text" id="s-city" value="' + esc(s.city) + '" style="flex:1"><button class="btn alt sm" data-act="city-find">Ara</button></div><div id="cityRes"></div>';
  h += '<label class="l" for="s-rep">Aynı kombini kaç gün tekrar önermeyeyim?</label><select id="s-rep">' + [3, 5, 7, 10, 14].map(function (n) { return '<option value="' + n + '"' + (s.repeatDays === n ? ' selected' : '') + '>' + n + ' gün</option>'; }).join('') + '</select>';
  h += '<label class="l">Tema</label><div class="chips">' + [['', 'Cihaza göre'], ['light', 'Açık'], ['dark', 'Koyu']].map(function (t) { return '<button class="chip" data-act="theme" data-t="' + t[0] + '" aria-pressed="' + (s.theme === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>';
  h += '<label class="l" for="s-key">Yapay zeka anahtarı (Google AI Studio)</label><p class="sub small">Fotoğraftan parça tanımak için. Anahtar yalnızca bu tablette saklanır.</p>' +
    '<div class="row" style="margin:0"><input type="password" id="s-key" value="' + esc(s.aiKey || '') + '" placeholder="AIza… ya da AQ.…" style="flex:1" autocomplete="off"><button class="btn alt sm" data-act="ai-test">Dene</button></div><div id="aiRes"></div>';
  h += '<label class="l">Arka plan silme (deneysel)</label><p class="sub small">Tabletin kendi modeli açık renk kıyafetlerde başarısız olabiliyor. En temiz sonuç için parçaya dokunup “Temiz ürün fotoğrafı yap” seçeneğini kullan.</p>' +
    '<label class="check"><input type="checkbox" id="s-autocut"' + (s.autoCut ? ' checked' : '') + '><span>Yeni parçaların arka planını otomatik silmeyi dene</span></label>' +
    '<label class="check"><input type="checkbox" id="s-showcut"' + (s.showCut ? ' checked' : '') + '><span>Dolabım’da arka plansız halini göster</span></label>' +
    '<div class="row" style="margin-top:0"><button class="btn alt sm" data-act="cut-all">Tüm parçalarda dene</button></div>';
  var st = AI && AI.status && AI.status();
  if (st && st.code && st.code !== 'ok') h += '<p class="small sub">Yapay zekanın son hatası: ' + esc(AI.message(st.code)) + '</p>';
  h += '<label class="l">Yedek</label><p class="sub small">Uygulamayı silersen dolabın da silinir. Düzenli yedek al.</p><div class="row" style="margin-top:0"><button class="btn alt sm" data-act="backup">Yedek al</button><button class="btn alt sm" data-act="restore">Yedekten yükle</button></div>';
  var rem = S.removed.filter(function (r) { return r.item; });
  if (rem.length) h += '<div class="row"><button class="btn alt sm" data-act="removed-list">Çıkardığım parçalar (' + rem.length + ')</button></div>';
  if (S.items.some(function (i) { return i.demo; })) h += '<button class="btn danger sm" data-act="demo-del">Örnek parçaları sil</button>';
  h += '<div class="row"><button class="btn" data-act="settings-save">Kaydet</button><button class="btn alt" data-act="sheet-close">Kapat</button></div><p class="sub small">Aura Dolap ' + VERSION + '</p>';
  openSheet(h);
}

/* ---------- kırpma ---------- */
var CR = { cb: null, rect: null, sc: 1, img: null };
function cropImage(src, msg) {
  return new Promise(function (resolve) {
    var img = new Image();
    img.onload = function () {
      var cv = $('#cropCv'), maxW = Math.min(window.innerWidth - 24, 900), maxH = window.innerHeight * 0.66;
      CR.sc = Math.min(maxW / img.width, maxH / img.height, 1);
      cv.width = Math.round(img.width * CR.sc); cv.height = Math.round(img.height * CR.sc);
      CR.img = img; CR.rect = null; CR.cb = resolve;
      $('#cropMsg').textContent = msg || 'Parçanın etrafına parmağınla bir kutu çiz.';
      drawCrop(); $('#crop').classList.add('on');
    };
    img.src = src;
  });
}
function drawCrop() {
  var cv = $('#cropCv'), c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height); c.drawImage(CR.img, 0, 0, cv.width, cv.height);
  if (CR.rect) {
    var r = CR.rect;
    c.fillStyle = 'rgba(20,8,12,.55)'; c.fillRect(0, 0, cv.width, cv.height);
    c.drawImage(CR.img, r.x / CR.sc, r.y / CR.sc, r.w / CR.sc, r.h / CR.sc, r.x, r.y, r.w, r.h);
    c.strokeStyle = '#e9a6b8'; c.lineWidth = 3; c.strokeRect(r.x, r.y, r.w, r.h);
  }
}
function cropEnd(result) { $('#crop').classList.remove('on'); var cb = CR.cb; CR.cb = null; if (cb) cb(result); }
function initCrop() {
  var cv = $('#cropCv'), start = null;
  function pos(e) { var b = cv.getBoundingClientRect(); return { x: Math.max(0, Math.min(cv.width, (e.clientX - b.left) * cv.width / b.width)), y: Math.max(0, Math.min(cv.height, (e.clientY - b.top) * cv.height / b.height)) }; }
  cv.addEventListener('pointerdown', function (e) { cv.setPointerCapture(e.pointerId); start = pos(e); CR.rect = { x: start.x, y: start.y, w: 0, h: 0 }; drawCrop(); });
  cv.addEventListener('pointermove', function (e) { if (!start) return; var p = pos(e); CR.rect = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; drawCrop(); });
  cv.addEventListener('pointerup', function () { start = null; });
}
function cropResult() {
  var r = CR.rect;
  if (!r || r.w < 24 || r.h < 24) { toast('Önce parçanın etrafına bir kutu çiz.'); return null; }
  var out = document.createElement('canvas'), sx = r.x / CR.sc, sy = r.y / CR.sc, sw = r.w / CR.sc, sh = r.h / CR.sc;
  var k = Math.min(1, 1000 / Math.max(sw, sh));
  out.width = Math.round(sw * k); out.height = Math.round(sh * k);
  out.getContext('2d').drawImage(CR.img, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.9);
}

/* ---------- valiz ---------- */
function addDaysTo(date, n) { var p = date.split('-'); var d = new Date(+p[0], p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return L.dayStr(d); }
function viewTrips() {
  var h = '<div class="row" style="margin-top:0"><button class="btn alt sm" data-act="trip-back">Takvime dön</button></div><h2>Valiz</h2>';
  h += '<p class="sub">Gideceğin yeri, tarihi ve kaç gün kalacağını yaz. Kombinleri ve eşya listesini ben hazırlayayım.</p>';
  var f = UI.tripForm || (UI.tripForm = { start: addDays(1), days: 3, mode: 'gunluk', city: null });
  h += '<div class="recipe"><h3>Yeni valiz</h3>';
  h += '<label class="l" for="t-city">Nereye?</label><div class="row" style="margin:0"><input type="text" id="t-city" placeholder="Şehir yaz" value="' + esc(f.city ? f.city.name : (f.q || '')) + '" style="flex:1"><button class="btn alt sm" data-act="trip-city-find">Ara</button></div>';
  (UI.tripCities || []).forEach(function (c, i) { h += '<button class="opt" data-act="trip-city-pick" data-i="' + i + '">' + esc(c.name) + (c.sub ? ' · ' + esc(c.sub) : '') + '</button>'; });
  if (f.city) h += '<p class="small sub">' + esc(f.city.name) + ' seçildi.</p>';
  h += '<label class="l" for="t-start">Ne zaman gidiyorsun?</label><input type="date" id="t-start" value="' + f.start + '" min="' + todayStr() + '">';
  h += '<label class="l" for="t-days">Kaç gün kalacaksın?</label><select id="t-days">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14].map(function (n) { return '<option value="' + n + '"' + (f.days === n ? ' selected' : '') + '>' + n + ' gün</option>'; }).join('') + '</select>';
  h += '<label class="l" for="t-mode">Ne için gidiyorsun?</label><select id="t-mode">' + Object.keys(L.MODES).map(function (m) { return '<option value="' + m + '"' + (f.mode === m ? ' selected' : '') + '>' + (m === 'gunluk' ? 'Gezmek ya da ziyaret' : L.MODES[m]) + '</option>'; }).join('') + '</select>';
  h += '<div class="row"><button class="btn" data-act="trip-make"' + (UI.tripBusy ? ' disabled' : '') + '>' + (UI.tripBusy ? 'Hazırlıyorum…' : 'Valizi hazırla') + '</button></div></div>';
  var list = (S.trips || []).slice().sort(function (a, b) { return a.start < b.start ? -1 : 1; });
  if (list.length) {
    h += '<h3 style="margin-top:20px">Valizlerin</h3>';
    list.forEach(function (t) {
      var all = t.items.length + t.clothes.length, done = t.items.filter(function (x) { return x.done; }).length + t.clothes.filter(function (x) { return x.done; }).length;
      h += '<button class="log" style="width:100%;text-align:left;cursor:pointer;display:block" data-act="trip-open" data-id="' + t.id + '"><b>' + esc(t.city) + '</b><p class="small sub" style="margin:2px 0 0">' + fmtDate(t.start) + ', ' + t.days + ' gün · ' + done + '/' + all + ' hazır</p></button>';
    });
  }
  return h;
}
function tripById(id) { return (S.trips || []).filter(function (t) { return t.id === id; })[0]; }
function viewTrip() {
  var t = tripById(UI.tripId); if (!t) { UI.calView = 'trips'; return viewTrips(); }
  var all = t.items.length + t.clothes.length, done = t.items.filter(function (x) { return x.done; }).length + t.clothes.filter(function (x) { return x.done; }).length;
  var h = '<div class="row" style="margin-top:0"><button class="btn alt sm" data-act="trip-list">Valizlere dön</button></div>';
  h += '<h2>' + esc(t.city) + '</h2><p class="sub">' + fmtDate(t.start) + ' ile ' + fmtDate(addDaysTo(t.start, t.days - 1)) + ' arası, ' + t.days + ' gün' + (t.wtext ? ' · ' + esc(t.wtext) : '') + '</p>';
  h += '<div class="bubble"><b>' + done + ' / ' + all + '</b> hazır.' + (done === all && all ? ' Valizin tamam, iyi yolculuklar!' : '') + '</div>';
  h += '<h3>Kıyafetler</h3><p class="sub small">' + t.clothes.length + ' parçayla ' + t.days + ' günlük kombin çıkıyor.</p>';
  t.clothes.forEach(function (c, i) {
    var it = getItem(c.id); if (!it) return;
    h += '<label class="slot" style="cursor:pointer"><input type="checkbox" data-trip-c="' + i + '"' + (c.done ? ' checked' : '') + ' style="width:24px;height:24px;accent-color:var(--accent)"><div class="thumb" style="width:52px;height:52px;' + thumbStyle(it) + '"></div><div class="t"><b>' + esc(it.name) + '</b><small>' + c.n + ' günde giyeceksin' + (it.state !== 'temiz' ? ' · şu an ' + STATE_LABEL[it.state].toLocaleLowerCase('tr') : '') + '</small></div></label>';
  });
  var cats = [];
  t.items.forEach(function (x) { if (cats.indexOf(x.cat) < 0) cats.push(x.cat); });
  cats.forEach(function (cat) {
    h += '<h3 style="margin-top:18px">' + esc(cat) + '</h3>';
    t.items.forEach(function (x, i) {
      if (x.cat !== cat) return;
      h += '<div class="check" style="justify-content:space-between;align-items:center"><label style="display:flex;gap:10px;align-items:center;flex:1;cursor:pointer"><input type="checkbox" data-trip-i="' + i + '"' + (x.done ? ' checked' : '') + '><span' + (x.done ? ' style="text-decoration:line-through;opacity:.6"' : '') + '>' + esc(x.text) + '</span></label><button class="iconbtn" data-act="trip-del" data-i="' + i + '" aria-label="Listeden çıkar">×</button></div>';
    });
  });
  h += '<label class="l" for="t-add">Listeye ekle</label><div class="row" style="margin:0"><input type="text" id="t-add" placeholder="Örn. takma kirpik" style="flex:1"><button class="btn alt sm" data-act="trip-add">Ekle</button></div>';
  h += '<label class="check"><input type="checkbox" id="t-add-all"><span>Bundan sonraki valizlere de ekle</span></label>';
  h += '<h3 style="margin-top:18px">Gün gün kombinler</h3>';
  t.plan.forEach(function (d, i) {
    var sl = resolveSlots(d.slots);
    h += '<div class="log"><div class="row" style="margin:0;justify-content:space-between"><b>' + (i + 1) + '. gün · ' + fmtDate(d.date) + '</b>' + (sl ? '<button class="btn alt sm" data-act="trip-card" data-i="' + i + '">Kart</button>' : '') + '</div>' +
      (sl ? '<div class="parts">' + L.SLOT_ORDER.map(function (k) { return sl[k] ? '<div class="thumb" style="' + thumbStyle(sl[k]) + '" title="' + esc(sl[k].name) + '"></div>' : ''; }).join('') + '</div>' : '<p class="small sub">Bu gün için kombin çıkaramadım.</p>') + '</div>';
  });
  h += '<p class="small sub">Bu kombinler takvimine de işlendi; günü gelince Takvim’den değiştirebilirsin.</p>';
  h += '<button class="btn danger sm" data-act="trip-remove">Bu valizi sil</button>';
  return h;
}
function makeTrip() {
  var f = UI.tripForm;
  f.start = $('#t-start').value || f.start; f.days = +$('#t-days').value; f.mode = $('#t-mode').value;
  if (!f.city) { toast('Önce gideceğin şehri ara ve seç.'); return; }
  if (f.start < todayStr()) { toast('Başlangıç tarihi geçmişte olamaz.'); return; }
  var pl = { key: f.city.lat.toFixed(2) + ',' + f.city.lon.toFixed(2), lat: f.city.lat, lon: f.city.lon, city: f.city.name };
  UI.tripBusy = true; render();
  Promise.resolve(ensureForecast(pl)).then(function () {
    var fc = UI.fc[pl.key] || {}, prefer = {}, recent = [], plan = [], count = {}, temps = [], rain = false, known = 0;
    for (var d = 0; d < f.days; d++) {
      var date = addDaysTo(f.start, d), w = fc[date] ? Object.assign({}, fc[date]) : { temp: 14, tMorning: 14, tAfternoon: 14, rain: false, known: false };
      if (w.known) { known++; temps.push(w.tMorning, w.tAfternoon); if (w.rain) rain = true; }
      var c = { items: S.items, logs: S.logs, families: S.families, today: date, weather: w, repeatDays: S.settings.repeatDays, seed: date + f.city.name,
        mode: f.mode, learned: L.learn(S.logs, S.dislikes, S.removed), extraRecent: recent.concat(planRecent(date)), allowDirty: L.daysBetween(todayStr(), date) >= 2, preferIds: prefer };
      var r = L.missingHint(readyItems()) ? [] : L.suggest(c), o = r[0];
      var ids = o ? slotIds(o.slots) : null;
      plan.push({ date: date, slots: ids });
      if (ids) {
        recent.push(L.baseKeyIds(ids));
        Object.keys(ids).forEach(function (k) { prefer[ids[k]] = 1; count[ids[k]] = (count[ids[k]] || 0) + 1; });
        if (!S.plans[date] || !S.plans[date].slots) S.plans[date] = Object.assign(S.plans[date] || {}, { slots: ids, city: f.city.name, lat: f.city.lat, lon: f.city.lon, mode: f.mode === 'gunluk' ? undefined : f.mode });
      }
    }
    var wsum = { min: temps.length ? Math.min.apply(null, temps) : 10, max: temps.length ? Math.max.apply(null, temps) : 15, rain: rain };
    var t = { id: uid(), city: f.city.name, lat: f.city.lat, lon: f.city.lon, start: f.start, days: f.days, mode: f.mode, plan: plan,
      clothes: Object.keys(count).map(function (id) { return { id: id, n: count[id], done: false }; }).sort(function (a, b) { return b.n - a.n; }),
      items: L.packingList(f.days, wsum, f.mode, S.packCustom).map(function (x) { return Object.assign(x, { done: false }); }),
      wtext: known ? wsum.min + '° ile ' + wsum.max + '° arası' + (rain ? ', yağmur ihtimali var' : '') : 'hava tahmini henüz yok' };
    S.trips = (S.trips || []).concat([t]);
    UI.tripBusy = false; UI.tripForm = null; UI.tripCities = null; UI.tripId = t.id; UI.calView = 'trip'; UI.today.key = '';
    save(); render(); window.scrollTo(0, 0);
    toast('Valizin hazır.');
  }).catch(function () { UI.tripBusy = false; render(); toast('Valizi hazırlayamadım, bir daha dene.'); });
}

/* ---------- arka plan kuyruğu: yapay zeka tanıma ve arka plan silme ---------- */
// Fotoğraflar hemen dolaba eklenir; tanıma ve arka plan silme sırayla arka planda yapılır.
var Q = { busy: false, lastAI: 0, wait: null };
function enqueue(task) {
  S.queue = S.queue || [];
  if (S.queue.some(function (t) { return t.t === task.t && t.id === task.id; })) return;
  S.queue.push(task);
}
function queueCount() {
  var q = S.queue || [];
  return { tag: q.filter(function (t) { return t.t === 'tag' || t.t === 'outfit'; }).length, cut: q.filter(function (t) { return t.t === 'cut'; }).length };
}
// Tanıma sırası kalmamış ama hâlâ "inceleniyor" görünen parçaları kullanılabilir yap
function fixStuck() {
  var tagIds = {}; (S.queue || []).forEach(function (t) { if (t.t === 'tag') tagIds[t.id] = 1; });
  S.items.forEach(function (i) { if (i.pending && !tagIds[i.id]) { i.pending = false; i.review = true; if (i.name === 'İnceleniyor…') i.name = 'Yeni parça'; } });
  UI.today.key = '';
}
function queueText() {
  var c = queueCount();
  if (!c.tag && !c.cut) return UI.aiErr ? UI.aiErr + ' Parçaları “Hızlı kontrol” ile kendin seçebilirsin.' : '';
  var bits = [];
  if (c.tag) bits.push(c.tag + ' fotoğrafı tanıyorum');
  if (c.cut) bits.push(c.cut + ' parçanın arka planını siliyorum');
  return 'Arka planda: ' + bits.join(', ') + '. Sen eklemeye devam edebilirsin.';
}
function refreshQueueUI() {
  var el = $('#qbar'), txt = queueText();
  if (!el) { el = document.createElement('div'); el.id = 'qbar'; el.className = 'qbar'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = txt; el.style.display = txt ? 'block' : 'none';
}
function softRender() {
  // kullanıcı yazarken ekranı yenileme
  var a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;
  if ($('#sheet').classList.contains('on') || $('#crop').classList.contains('on') || UI.form) return;
  if (UI.tab === 'closet' || UI.tab === 'add' || UI.tab === 'today') render();
}
function nextTask() {
  var q = S.queue || [], now = Date.now();
  // önce tanıma (hızlı), sonra arka plan silme (yavaş)
  var tag = q.filter(function (t) { return (t.t === 'tag' || t.t === 'outfit') && (!t.after || t.after <= now); })[0];
  if (tag && aiOn()) return tag;
  if (tag && !aiOn()) { S.queue = q.filter(function (t) { return t.t !== 'tag' && t.t !== 'outfit'; }); fixStuck(); return nextTask(); }
  return q.filter(function (t) { return t.t === 'cut' && (!t.after || t.after <= now); })[0] || null;
}
function doneTask(t) { S.queue = (S.queue || []).filter(function (x) { return x !== t; }); }
function pump() {
  refreshQueueUI();
  if (Q.busy) return;
  var t = nextTask();
  if (!t) {
    var later = (S.queue || []).map(function (x) { return x.after || 0; }).filter(Boolean);
    if (later.length && !Q.wait) Q.wait = setTimeout(function () { Q.wait = null; pump(); }, Math.max(1000, Math.min.apply(null, later) - Date.now()));
    return;
  }
  Q.busy = true;
  var gap = (t.t === 'tag' || t.t === 'outfit') ? Math.max(0, 4500 - (Date.now() - Q.lastAI)) : 0;
  setTimeout(function () {
    var run = t.t === 'tag' ? runTag(t) : t.t === 'outfit' ? runOutfitTask(t) : runCut(t);
    run.then(function () { doneTask(t); }, function (err) {
      var code = err && err.code;
      var isAI = t.t === 'tag' || t.t === 'outfit';
      t.tries = (t.tries || 0) + 1;
      if (isAI && (code === 'limit' && t.tries <= 20 || (code === 'net' || code === 'model') && t.tries <= 2)) { t.after = Date.now() + (code === 'limit' ? 65000 : 20000); }
      else if (code === 'key' || code === 'paid') { S.queue = (S.queue || []).filter(function (x) { return x.t !== 'tag' && x.t !== 'outfit'; }); UI.aiErr = AI.message(code); }
      else { doneTask(t); if (isAI) UI.aiErr = AI.message(code); }
      fixStuck();
    }).then(function () { Q.busy = false; save(); softRender(); pump(); });
  }, gap);
}
function runTag(t) {
  var it = getItem(t.id); if (!it || !it.pending) return Promise.resolve();
  return DB.get('photos', it.id).then(function (full) {
    if (!full) { it.pending = false; return; }
    return resize(full, 640, 0.85).then(function (small) {
      Q.lastAI = Date.now();
      return AI.analyzeItem(S.settings.aiKey, small).then(function (r) {
        var cur = getItem(t.id); if (!cur) return;
        ['type', 'color', 'season', 'kalinlik', 'boy', 'altTur', 'desen', 'parlak', 'dekolte', 'spor', 'bot', 'topuk', 'aksTur', 'metal'].forEach(function (k) { if (r[k] !== undefined) cur[k] = r[k]; });
        if (cur.type === 'elbise') cur.dressQ = { kolsuz: false, ince: r.kalinlik === 'ince', etekOlur: false };
        cur.name = r.name; cur.pending = false; cur.review = true; UI.today.key = ''; UI.aiErr = null;
      });
    });
  });
}
function runOutfitTask(t) {
  var key = 'outfit-' + t.id;
  return DB.get('photos', key).then(function (src) {
    if (!src) return;
    return resize(src, 1000, 0.85).then(function (s1) {
      Q.lastAI = Date.now();
      return AI.analyzeOutfit(S.settings.aiKey, s1).then(function (list) {
        return Promise.all(list.map(function (x) {
          return cropBox(s1, x.box).then(function (full) {
            return resize(full, 360, 0.8).then(function (th) {
              var id = uid();
              S.items.push({ id: id, name: x.name, type: x.type, color: x.color, season: x.season, family: 'Takımsız', state: 'temiz', bot: !!x.bot, topuk: !!x.topuk,
                kalinlik: x.kalinlik, boy: x.boy, altTur: x.altTur, aksTur: x.aksTur || '', metal: x.metal || '', desen: x.desen, parlak: x.parlak, dekolte: x.dekolte, spor: x.spor,
                dressQ: x.type === 'elbise' ? { kolsuz: false, ince: x.kalinlik === 'ince', etekOlur: false } : undefined, added: L.dayStr(new Date()), review: true, fromOutfit: true });
              P[id] = th; if (S.settings.autoCut) enqueue({ t: 'cut', id: id });
              return Promise.all([DB.set('photos', id, full), DB.set('thumbs', id, th)]);
            });
          });
        })).then(function () { UI.today.key = ''; return DB.del('photos', key); });
      });
    });
  });
}
function runCut(t) {
  var it = getItem(t.id); if (!it || it.noCut) return Promise.resolve();
  return DB.get('photos', it.id).then(function (full) {
    var src = full || P[it.id]; if (!src) return;
    return window.AuraCut.cut(src).then(function (r) {
      it.cutTried = true;
      return DB.set('cutouts', it.id, { src: src.length, ok: r.ok, url: r.ok ? r.url : null }).then(function () {
        delete CUT[it.id];
        if (!r.ok) return;
        return resize(r.url, 360, 0.85, true).then(function (th) { P[it.id + '#cut'] = th; it.cut = true; return DB.set('thumbs', it.id + '#cut', th); });
      });
    });
  });
}
// Hızlı ekleme: fotoğrafı hemen kaydet, gerisini kuyruğa bırak
function quickAdd(files) {
  var list = [].slice.call(files || []), n = 0;
  if (!list.length) return;
  var seq = Promise.resolve();
  list.forEach(function (f) {
    seq = seq.then(function () {
      return readFile(f).then(function (u) { return resize(u, 1000, 0.85); }).then(function (full) {
        return resize(full, 360, 0.8).then(function (th) {
          var id = uid(), count = S.items.filter(function (i) { return i.pending; }).length + 1;
          S.items.push({ id: id, name: aiOn() ? 'İnceleniyor…' : 'Yeni parça ' + count, type: 'ust', color: 'Siyah', season: 'hepsi', family: 'Takımsız', state: 'temiz',
            desen: 'duz', added: L.dayStr(new Date()), pending: aiOn(), review: true });
          P[id] = th;
          if (aiOn()) enqueue({ t: 'tag', id: id });
          if (S.settings.autoCut) enqueue({ t: 'cut', id: id });
          n++;
          return Promise.all([DB.set('photos', id, full), DB.set('thumbs', id, th)]);
        });
      }).catch(function () {});
    });
  });
  return seq.then(save).then(function () {
    UI.today.key = ''; render(); pump();
    toast(n + ' parça eklendi. ' + (aiOn() ? 'Arka planda tanıyorum, sen devam et.' : 'Türlerini “Hızlı kontrol”den seçebilirsin.'));
  });
}
function quickOutfits(files) {
  var list = [].slice.call(files || []), n = 0;
  if (!list.length) return;
  if (!aiOn()) { toast('Kombin fotoğrafından otomatik bulma için Ayarlar’a yapay zeka anahtarını ekle.'); return; }
  var seq = Promise.resolve();
  list.forEach(function (f) {
    seq = seq.then(function () {
      return readFile(f).then(function (u) { return resize(u, 1200, 0.85); }).then(function (full) {
        var id = uid(); n++; enqueue({ t: 'outfit', id: id }); return DB.set('photos', 'outfit-' + id, full);
      }).catch(function () {});
    });
  });
  return seq.then(save).then(function () { render(); pump(); toast(n + ' kombin fotoğrafı sıraya alındı. Bulduğum parçalar Dolabım’a “Kontrol et” etiketiyle eklenecek.'); });
}

/* ---------- kombin kartı ---------- */
var CUT = {};
function dropCut(id) { delete CUT[id]; return DB.del('cutouts', id).catch(function () {}); }
function imgPlain(it) {
  return DB.get('photos', it.id).then(function (full) { var src = full || P[it.id]; return src ? window.AuraCut.loadImg(src).then(function (img) { return { img: img, cut: false, studio: !!it.studio }; }) : null; });
}
function imgFor(it) {
  if (CUT[it.id] && CUT[it.id].noCut === !!it.noCut) return Promise.resolve(CUT[it.id]);
  function done(src, cut) { return window.AuraCut.loadImg(src).then(function (img) { CUT[it.id] = { img: img, cut: cut, noCut: !!it.noCut }; return CUT[it.id]; }); }
  return DB.get('photos', it.id).then(function (full) {
    var src = full || P[it.id];
    if (!src) return null;
    if (it.noCut) return done(src, false);
    return DB.get('cutouts', it.id).then(function (c) {
      if (c && c.src === src.length) return done(c.ok ? c.url : src, !!c.ok);
      return window.AuraCut.cut(src).then(function (r) {
        DB.set('cutouts', it.id, { src: src.length, ok: r.ok, url: r.ok ? r.url : null }).catch(function () {});
        return done(r.url, r.ok);
      });
    });
  });
}
function logSlots(lg) {
  if (lg.slots) return resolveSlots(lg.slots);
  var o = { ust: null, alt: null, elbise: null, katman: null, dis: null, ayak: null, canta: null };
  lg.parts.map(getItem).filter(Boolean).forEach(function (it) {
    var k = it.type === 'aksesuar' ? null : it.type;
    if (k === 'katman' && !o.katman) o.katman = it; else if (k && !o[k]) o[k] = it;
  });
  return o;
}
function cardSheet(slots, info) {
  UI.cardSlots = slots; UI.cardInfo = info; info = Object.assign({}, info, { style: UI.cardStyle || 'kolaj' });
  if (!slots || !Object.keys(slots).some(function (k) { return slots[k]; })) { toast('Önce bir kombin olsun.'); return; }
  openSheet('<h3>Kombin kartı</h3><div class="bubble">Kartı hazırlıyorum, parçaların arka planını siliyorum…</div>');
  window.AuraCard.render(slots, info, info.style === 'kolaj' ? imgPlain : imgFor, L.COLORS).then(function (url) {
    UI.cardUrl = url; UI.cardName = 'aura-kombin-' + (info.date || todayStr()) + '.jpg';
    if (!$('#sheet').classList.contains('on')) return;
    $('#sheetIn').innerHTML = '<h3>Kombin kartı</h3><img src="' + url + '" alt="Kombin kartı" style="width:100%;border-radius:18px;border:1px solid var(--line)">' +
      '<div class="chips"><button class="chip" data-act="card-style" data-s="kolaj" aria-pressed="' + (info.style === 'kolaj') + '">Kolaj</button><button class="chip" data-act="card-style" data-s="kesik" aria-pressed="' + (info.style !== 'kolaj') + '">Arka plansız (deneysel)</button></div>' +
      '<div class="row"><button class="btn" data-act="card-share">Paylaş ya da kaydet</button><button class="btn alt" data-act="sheet-close">Kapat</button></div>';
  }).catch(function () { $('#sheetIn').innerHTML = '<h3>Kombin kartı</h3><p>Kartı hazırlayamadım, bir daha dene.</p><button class="btn alt" data-act="sheet-close">Kapat</button>'; });
}
function cardInfo(date, mode, w, city) {
  var bits = [fmtDate(date), mode && mode !== 'gunluk' ? L.MODES[mode] : '', city || '', w && w.known ? (w.tMorning != null ? w.tMorning + '° / ' + w.tAfternoon + '°' : w.temp + '°') : ''].filter(Boolean);
  return { title: date === todayStr() ? 'Bugünün kombini' : 'Kombinim', sub: bits.join('  ·  '), date: date };
}
function shareCard() {
  var url = UI.cardUrl, name = UI.cardName; if (!url) return;
  if (isNative()) {
    return capCall('Filesystem', 'writeFile', { path: name, data: url.split(',')[1], directory: 'CACHE' })
      .then(function () { return capCall('Filesystem', 'getUri', { path: name, directory: 'CACHE' }); })
      .then(function (u) { return capCall('Share', 'share', { title: 'Kombinim', url: u.uri, dialogTitle: 'Kartı paylaş ya da kaydet' }); })
      .catch(function (err) { if (!/cancel/i.test(String(err && (err.message || err)))) toast('Paylaşılamadı, bir daha dene.'); });
  }
  var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

/* ---------- yedek ---------- */
function isNative() { var C = window.Capacitor; return !!(C && (C.isNativePlatform ? C.isNativePlatform() : (C.getPlatform && C.getPlatform() !== 'web'))); }
function capCall(plugin, method, opts) {
  var C = window.Capacitor;
  if (C && C.Plugins && C.Plugins[plugin] && C.Plugins[plugin][method]) return C.Plugins[plugin][method](opts);
  if (C && C.nativePromise) return C.nativePromise(plugin, method, opts);
  return Promise.reject(new Error(plugin + ' kullanılamıyor'));
}
function exportBackup() {
  return Promise.all([DB.all('photos'), DB.all('thumbs')]).then(function (r) {
    var data = JSON.stringify({ app: 'aura-dolap', v: 1, date: L.dayStr(new Date()), state: S, photos: r[0], thumbs: r[1] });
    var name = 'aura-dolap-yedek-' + L.dayStr(new Date()) + '.json';
    if (isNative()) {
      var CH = 1500000, p = capCall('Filesystem', 'writeFile', { path: name, data: data.slice(0, CH), directory: 'CACHE', encoding: 'utf8' });
      for (var i = CH; i < data.length; i += CH) (function (part) { p = p.then(function () { return capCall('Filesystem', 'appendFile', { path: name, data: part, directory: 'CACHE', encoding: 'utf8' }); }); })(data.slice(i, i + CH));
      return p.then(function () { return capCall('Filesystem', 'getUri', { path: name, directory: 'CACHE' }); })
        .then(function (u) { return capCall('Share', 'share', { title: 'Aura Dolap yedeği', url: u.uri, dialogTitle: 'Yedeği kaydet' }); });
    }
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  });
}
function importBackup(text) {
  var j; try { j = JSON.parse(text); } catch (e) { toast('Bu dosya yedek gibi görünmüyor.'); return Promise.resolve(); }
  if (!j || j.app !== 'aura-dolap' || !j.state || !Array.isArray(j.state.items)) { toast('Bu bir Aura Dolap yedeği değil.'); return Promise.resolve(); }
  return Promise.all([DB.clear('photos'), DB.clear('thumbs')]).then(function () {
    var ops = [];
    Object.keys(j.photos || {}).forEach(function (k) { ops.push(DB.set('photos', k, j.photos[k])); });
    Object.keys(j.thumbs || {}).forEach(function (k) { ops.push(DB.set('thumbs', k, j.thumbs[k])); });
    return Promise.all(ops);
  }).then(function () {
    S = Object.assign({ items: [], logs: [], families: {}, removed: [], dislikes: [], plans: {}, trips: [], packCustom: { added: [], removed: [] }, settings: S.settings }, j.state);
    S.settings = Object.assign({ name: 'Amalia', city: 'Yozgat', lat: 39.82, lon: 34.8, repeatDays: 7, theme: '', lastWeather: null }, S.settings);
    P = j.thumbs || {}; UI.today.key = ''; applyTheme(); return save();
  }).then(function () { closeSheet(); render(); renderHeader(); toast('Yedek yüklendi, dolabın geri geldi.'); });
}

/* ---------- örnek dolap ---------- */
function demoItems() {
  function d(id, name, type, color, extra) { return Object.assign({ id: 'demo-' + id, name: name, type: type, color: color, season: 'hepsi', family: 'Takımsız', state: 'temiz', demo: true }, extra || {}); }
  return [
    d(1, 'Siyah blazer', 'katman', 'Siyah', { family: 'Siyah takım', kalinlik: 'kalin' }), d(2, 'Siyah kısa etek', 'alt', 'Siyah', { family: 'Siyah takım', altTur: 'etek', boy: 'mini' }),
    d(3, 'Siyah midi etek', 'alt', 'Siyah', { family: 'Siyah takım', altTur: 'etek', boy: 'midi' }), d(4, 'Siyah pantolon', 'alt', 'Siyah', { family: 'Siyah takım', altTur: 'pantolon' }),
    d(5, 'Bordo blazer', 'katman', 'Bordo', { family: 'Bordo takım', kalinlik: 'kalin' }), d(6, 'Bordo midi etek', 'alt', 'Bordo', { family: 'Bordo takım', altTur: 'etek', boy: 'midi' }),
    d(7, 'Bej blazer', 'katman', 'Bej', { family: 'Bej takım' }), d(8, 'Bej pantolon', 'alt', 'Bej', { family: 'Bej takım', altTur: 'pantolon' }),
    d(9, 'Beyaz saten gömlek', 'ust', 'Beyaz', { kalinlik: 'ince', parlak: true }), d(10, 'Pudra pembe kazak', 'ust', 'Pudra', { season: 'kis', kalinlik: 'kalin' }),
    d(11, 'Pudra çiçekli yazlık elbise', 'elbise', 'Pudra', { season: 'yaz', kalinlik: 'ince', boy: 'midi', desen: 'desenli', dressQ: { kolsuz: true, ince: true, etekOlur: false } }),
    d(12, 'Siyah uzun çizme', 'ayak', 'Siyah', { bot: true, topuk: true }), d(13, 'Bej sandalet', 'ayak', 'Bej', { season: 'yaz' }),
    d(14, 'Siyah deri çanta', 'canta', 'Siyah'), d(15, 'Bordo çanta', 'canta', 'Bordo'),
    d(16, 'Bej kaban', 'dis', 'Bej', { season: 'kis', kalinlik: 'kalin' }), d(17, 'Gri hırka', 'katman', 'Gri', { season: 'kis', kalinlik: 'kalin' }),
    d(18, 'Siyah tayt', 'alt', 'Siyah', { spor: true, altTur: 'pantolon' }), d(19, 'Gri spor üst', 'ust', 'Gri', { spor: true }),
    d(20, 'Beyaz spor ayakkabı', 'ayak', 'Beyaz', { spor: true }),
    d(21, 'Altın halka küpe', 'aksesuar', 'Altın', { aksTur: 'kupe', metal: 'altin' }), d(22, 'İnce altın kolye', 'aksesuar', 'Altın', { aksTur: 'kolye', metal: 'altin' }),
    d(23, 'Gümüş saat', 'aksesuar', 'Gri', { aksTur: 'saat', metal: 'gumus' }), d(24, 'Siyah deri kemer', 'aksesuar', 'Siyah', { aksTur: 'kemer', metal: 'altin' }),
    d(25, 'Bordo atkı', 'aksesuar', 'Bordo', { aksTur: 'sal' })
  ];
}

/* ---------- tema ---------- */
function applyTheme() {
  var t = S.settings.theme || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', t);
}

/* ---------- olaylar ---------- */
var fileInput, importInput, camInput, multiInput, outfitInput;
function wearOutfit() {
  var s = UI.today.slots, parts = [], slots = {};
  Object.keys(s).forEach(function (k) { if (s[k]) { parts.push(s[k].id); slots[k] = s[k].id; } });
  addLog(parts, slots, 'oneri');
}
function addLog(parts, slots, kaynak) {
  var d = L.dayStr(new Date());
  S.logs = S.logs.filter(function (l) { return l.date !== d; });
  S.logs.push({ id: uid(), date: d, parts: parts, slots: slots, kaynak: kaynak, mode: UI.mode });
  UI.today.key = ''; save(); render();
  toast(kaynak === 'ben' ? 'Kendi kombinini kaydettim, zevkini öğreniyorum.' : 'Kaydettim. Bu kombin bir süre dinlenecek.');
}
function saveItem() {
  var f = UI.form;
  var name = f.name.trim() || (f.color + ' ' + L.TYPE_SHORT[f.type].toLocaleLowerCase('tr'));
  var fam = f.family.trim() || 'Takımsız';
  var id = f.id || uid();
  var it = { id: id, name: name, type: f.type, color: f.color, season: f.season, family: fam, state: f.state, bot: f.type === 'ayak' ? !!f.bot : false,
    topuk: f.type === 'ayak' ? !!f.topuk : false, aksTur: f.type === 'aksesuar' ? (f.aksTur || '') : '', metal: f.type === 'aksesuar' ? (f.metal || 'yok') : '', kalinlik: f.kalinlik || '', boy: (f.type === 'elbise' || (f.type === 'alt' && f.altTur !== 'pantolon')) ? (f.boy || '') : '',
    altTur: f.type === 'alt' ? (f.altTur || '') : '', desen: f.desen || 'duz', parlak: !!f.parlak, dekolte: !!f.dekolte, spor: !!f.spor,
    dressQ: f.type === 'elbise' ? f.dressQ : undefined, added: f.added || L.dayStr(new Date()), cut: f.id ? !!getItem(f.id).cut : false };
  var ops = [];
  if (f.photoFull) { ops.push(DB.set('photos', id, f.photoFull)); ops.push(DB.set('thumbs', id, f.photoThumb)); P[id] = f.photoThumb; ops.push(dropCut(id)); it.cut = false; delete P[id + '#cut']; if (S.settings.autoCut) enqueue({ t: 'cut', id: id }); }
  if (f.id) it.noCut = !!getItem(f.id).noCut;
  it.review = false; it.pending = false;
  var idx = S.items.map(function (i) { return i.id; }).indexOf(id);
  if (idx >= 0) S.items[idx] = it; else S.items.push(it);
  var wasOutfit = !!f.fromOutfit;
  UI.form = null; UI.today.key = '';
  return Promise.all(ops).then(save).then(function () {
    pump();
    toast(idx >= 0 ? 'Kaydettim.' : 'Eklendi, dolabın büyüdü.');
    if (wasOutfit && UI.opics) { UI.opics.added++; UI.tab = 'add'; render(); } else if (idx >= 0) { go('closet'); } else { UI.tab = 'add'; render(); }
  });
}
function cropBox(src, box) {
  return new Promise(function (res) {
    var img = new Image();
    img.onload = function () {
      var W = img.width, H = img.height, pad = 0.03;
      var y0 = Math.max(0, box[0] / 1000 - pad) * H, x0 = Math.max(0, box[1] / 1000 - pad) * W;
      var y1 = Math.min(1, box[2] / 1000 + pad) * H, x1 = Math.min(1, box[3] / 1000 + pad) * W;
      var w = Math.max(10, x1 - x0), h = Math.max(10, y1 - y0);
      var cv = document.createElement('canvas'); cv.width = Math.round(w); cv.height = Math.round(h);
      cv.getContext('2d').drawImage(img, x0, y0, w, h, 0, 0, cv.width, cv.height);
      res(cv.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = function () { res(src); };
    img.src = src;
  });
}
function runOutfitAI() {
  var o = UI.opics; if (!o || !aiOn()) return;
  o.busy = true; o.found = null; render();
  AI.analyzeOutfit(S.settings.aiKey, o.src).then(function (list) {
    if (UI.opics !== o) return;
    return Promise.all(list.map(function (x) {
      return cropBox(o.src, x.box).then(function (full) { return resize(full, 360, 0.8).then(function (th) { x.full = full; x.thumb = th; x.on = true; return x; }); });
    })).then(function (found) {
      o.busy = false; o.found = found; render();
      if (!found.length) toast('Bu fotoğrafta parça bulamadım. Elle kırpabilirsin.');
    });
  }).catch(function (err) { if (UI.opics !== o) return; o.busy = false; render(); toast(AI.message(err && err.code)); });
}
function saveFound() {
  var o = UI.opics, sel = o.found.filter(function (x) { return x.on; }), ops = [];
  sel.forEach(function (x) {
    var id = uid();
    S.items.push({ id: id, name: x.name, type: x.type, color: x.color, season: x.season, family: 'Takımsız', state: 'temiz', bot: !!x.bot, topuk: !!x.topuk,
      kalinlik: x.kalinlik, boy: x.boy, altTur: x.altTur, aksTur: x.aksTur || '', metal: x.metal || '', desen: x.desen, parlak: x.parlak, dekolte: x.dekolte, spor: x.spor,
      dressQ: x.type === 'elbise' ? { kolsuz: false, ince: x.kalinlik === 'ince', etekOlur: false } : undefined, added: L.dayStr(new Date()) });
    P[id] = x.thumb; ops.push(DB.set('photos', id, x.full)); ops.push(DB.set('thumbs', id, x.thumb));
  });
  o.added = (o.added || 0) + sel.length; o.found = null; UI.today.key = '';
  return Promise.all(ops).then(save).then(function () { render(); toast(sel.length + ' parça dolabına eklendi. Takımını Dolabım’dan düzenleyebilirsin.'); });
}
function removeItem(id, reason) {
  var it = getItem(id); if (!it) return;
  S.removed.push({ id: id, name: it.name, type: it.type, color: it.color, family: it.family, reason: reason, date: L.dayStr(new Date()), item: it });
  S.items = S.items.filter(function (i) { return i.id !== id; });
  UI.today.key = '';
  return save();
}

document.addEventListener('click', function (e) {
  var t = e.target.closest('[data-act],[data-tab]');
  if (e.target.id === 'sheet') { closeSheet(); return; }
  if (!t) return;
  if (t.dataset.tab && !t.dataset.act) { go(t.dataset.tab); return; }
  var a = t.dataset.act, d = t.dataset;
  switch (a) {
    case 'goto': go(d.tab); break;
    case 'settings': settingsSheet(); break;
    case 'sheet-close': closeSheet(); break;
    case 'confirm-yes': var fn = UI.confirmFn; UI.confirmFn = null; closeSheet(); if (fn) fn(); break;
    case 'temp': UI.manualTemp = curWeather().temp + (+d.d); UI.today.key = ''; renderHeader(); render(); break;
    case 'next': UI.today.idx++; resetSlots(); render(); break;
    case 'dislike':
      var ds = UI.today.slots, dp = ['ust', 'alt', 'elbise', 'katman'].map(function (k) { return ds[k] && ds[k].id; }).filter(Boolean);
      S.dislikes.push({ parts: dp, date: L.dayStr(new Date()) }); save(); UI.today.key = ''; render(); toast('Tamam, bu eşleşmeyi daha az önereceğim.'); break;
    case 'mode': UI.mode = d.m; S.settings.modeDay = { date: L.dayStr(new Date()), mode: d.m }; if (S.plans[todayStr()]) { S.plans[todayStr()].mode = d.m === 'gunluk' ? undefined : d.m; } save(); UI.today.key = ''; render(); break;
    case 'wash-all': S.items.forEach(function (i) { if (i.state === 'kirli') i.state = 'temiz'; }); UI.today.key = ''; save(); render(); toast('Hepsi temiz, tekrar önerebilirim.'); break;
    case 'iron-all': S.items.forEach(function (i) { if (i.state === 'utu') i.state = 'temiz'; }); UI.today.key = ''; save(); render(); toast('Ütülendi olarak işaretledim.'); break;
    case 'fset': UI.form[d.k] = d.v; if (d.k === 'altTur' && d.v === 'pantolon') UI.form.boy = ''; render(); break;
    case 'ai-form': runFormAI(); break;
    case 'op-ai': runOutfitAI(); break;
    case 'found-save': saveFound(); break;
    case 'removed-list': removedSheet(); break;
    case 'unremove':
      var ri = S.removed.map(function (r) { return r.item && r.item.id; }).lastIndexOf(d.id);
      if (ri >= 0) { var back = S.removed[ri].item; S.removed.splice(ri, 1); S.items.push(back); UI.today.key = ''; save(); closeSheet(); render(); toast(back.name + ' dolabına geri döndü.'); }
      break;
    case 'ai-test':
      var kv = $('#s-key').value.trim(), box = $('#aiRes');
      if (!kv) { box.innerHTML = '<p class="sub small">Önce anahtarı yapıştır.</p>'; break; }
      box.innerHTML = '<p class="sub small">Deniyorum…</p>';
      AI.test(kv).then(function () { box.innerHTML = '<p class="small"><b>Çalışıyor.</b> Kaydet’e basmayı unutma.</p>'; })
        .catch(function (err) { box.innerHTML = '<p class="small sub">' + esc(AI.message(err && err.code)) + '</p>'; });
      break;
    case 'wear': wearOutfit(); break;
    case 'own': ownSheet(); break;
    case 'own-save':
      var parts = [], slots = {};
      document.querySelectorAll('[data-own]').forEach(function (s) { if (s.value) { parts.push(s.value); slots[s.dataset.own] = s.value; } });
      if (!parts.length) { toast('En az bir parça seç.'); break; }
      parts.forEach(function (pid) { var pi = getItem(pid); if (pi && pi.state === 'kirli') pi.state = 'temiz'; });
      closeSheet(); addLog(parts, slots, 'ben'); break;
    case 'swap': swapSheet(d.slot); break;
    case 'pick': var tgS = d.tg === 'plan' ? UI.plan.slots : UI.today.slots; tgS[d.slot] = getItem(d.id); if (d.tg === 'plan') planChanged(); closeSheet(); render(); toast('Değiştirdim, güzel oldu.'); break;
    case 'pick-none': (d.tg === 'plan' ? UI.plan.slots : UI.today.slots)[d.slot] = null; if (d.tg === 'plan') planChanged(); closeSheet(); render(); break;
    case 'swap-plan': swapSheet(d.slot, 'plan'); break;
    case 'cal-day': UI.calDay = d.date; UI.plan = null; UI.calCity = null; render(); window.scrollTo(0, 0); break;
    case 'cal-back': UI.calDay = null; UI.plan = null; render(); break;
    case 'cal-mode': setPlan(UI.calDay, { mode: d.m }); UI.plan = null; render(); break;
    case 'cal-home': setPlan(UI.calDay, { city: null, lat: null, lon: null }); UI.plan = null; UI.calCity = null; render(); break;
    case 'cal-city-find':
      var cn = $('#c-city').value.trim(); if (!cn) break;
      fetch('https://geocoding-api.open-meteo.com/v1/search?count=5&language=tr&name=' + encodeURIComponent(cn)).then(function (r) { return r.json(); }).then(function (j) {
        UI.calCity = (j.results || []).map(function (c) { return { name: c.name, lat: c.latitude, lon: c.longitude, sub: [c.admin1, c.country].filter(Boolean).join(', ') }; });
        if (!UI.calCity.length) toast('Bulamadım, yazımı kontrol et.'); render();
      }).catch(function () { toast('İnternet yok gibi, sonra tekrar dene.'); }); break;
    case 'cal-city-pick': var cc = UI.calCity[+d.i]; setPlan(UI.calDay, { city: cc.name, lat: cc.lat, lon: cc.lon }); UI.calCity = null; UI.plan = null; render(); break;
    case 'plan-next': UI.plan.idx++; UI.plan.slots = null; render(); break;
    case 'plan-save': setPlan(UI.calDay, { slots: slotIds(UI.plan.slots) }); UI.plan = null; UI.today.key = ''; render(); toast(fmtDate(UI.calDay) + ' için kombin planlandı.'); break;
    case 'plan-clear': var pc = S.plans[UI.calDay]; if (pc) { delete pc.slots; cleanPlan(UI.calDay); save(); } UI.plan = null; UI.today.key = ''; render(); toast('Plan silindi.'); break;
    case 'plan-clear-all': delete S.plans[UI.calDay]; save(); UI.plan = null; UI.today.key = ''; render(); toast('Bu günün planını temizledim.'); break;
    case 'lock': S.families[d.fam] = { lock: !(S.families[d.fam] && S.families[d.fam].lock) }; UI.today.key = ''; save(); render(); break;
    case 'ftype': UI.type = d.t; render(); break;
    case 'item': itemSheet(d.id); break;
    case 'state': var it = getItem(d.id); it.state = d.s; UI.today.key = ''; save(); closeSheet(); render(); toast('Güncelledim.'); break;
    case 'edit':
      var e1 = getItem(d.id); closeSheet();
      UI.form = Object.assign(blankForm(), e1, { dressQ: Object.assign({ kolsuz: false, ince: false, etekOlur: false }, e1.dressQ || {}) }); UI.opics = null; go('add', true); break;
    case 'remove': removeSheet(d.id); break;
    case 'remove-do': var id0 = d.id, r0 = d.r; closeSheet(); removeItem(id0, r0).then(function () { render(); toast('Dolaptan çıkardım.'); }); break;
    case 'new-item': UI.form = blankForm(); UI.pickFor = 'form'; render(); fileInput.value = ''; fileInput.click(); break;
    case 'cancel-form': UI.form = null; render(); break;
    case 'pick-photo': UI.pickFor = 'form'; fileInput.value = ''; fileInput.click(); break;
    case 'outfit-photo': case 'op-other': UI.pickFor = 'outfit'; fileInput.value = ''; fileInput.click(); break;
    case 'op-done': UI.opics = null; go('closet'); break;
    case 'op-crop':
      cropImage(UI.opics.src).then(function (url) {
        if (!url) return;
        resize(url, 360, 0.8).then(function (th) { UI.form = Object.assign(blankForm(), { photoFull: url, photoThumb: th, fromOutfit: true }); render(); window.scrollTo(0, 0); runFormAI(); });
      }); break;
    case 'crop-photo':
      cropImage(UI.form.photoFull, 'Parçanın etrafına bir kutu çiz.').then(function (url) { if (!url) return; resize(url, 360, 0.8).then(function (th) { UI.form.photoFull = url; UI.form.photoThumb = th; render(); }); }); break;
    case 'drop-photo': UI.form.photoFull = null; UI.form.photoThumb = null; render(); break;
    case 'crop-ok': var res = cropResult(); if (res) cropEnd(res); break;
    case 'crop-all': cropEnd(CR.img.src.indexOf('data:') === 0 ? CR.img.src : null); break;
    case 'crop-cancel': cropEnd(null); break;
    case 'color': UI.form.color = d.c; render(); break;
    case 'fam-pick': UI.form.family = d.fam; render(); break;
    case 'save-item': saveItem(); break;
    case 'dq': var dr = getItem(d.id); dr.dressQ = Object.assign({ kolsuz: false, ince: false, etekOlur: false }, dr.dressQ || {}); dr.dressQ[d.k] = !dr.dressQ[d.k]; save(); render(); break;
    case 'card-today': var tpc = S.plans[todayStr()] || {}; cardSheet(UI.today.slots, cardInfo(todayStr(), UI.mode, curWeather(), tpc.city || S.settings.city)); break;
    case 'card-plan': var pp = S.plans[UI.calDay] || {}; cardSheet(UI.plan.slots, cardInfo(UI.calDay, pp.mode, weatherFor(UI.calDay, pp), placeOf(pp).city)); break;
    case 'card-log': var lg = S.logs.filter(function (l) { return l.id === d.id; })[0]; if (lg) cardSheet(logSlots(lg), cardInfo(lg.date, null, null, '')); break;
    case 'card-share': shareCard(); break;
    case 'card-style': UI.cardStyle = d.s; cardSheet(UI.cardSlots, UI.cardInfo); break;
    case 'sel-on': UI.sel = []; render(); break;
    case 'sel-off': UI.sel = null; render(); break;
    case 'sel-toggle': var si = UI.sel.indexOf(d.id); if (si >= 0) UI.sel.splice(si, 1); else UI.sel.push(d.id); render(); break;
    case 'sel-free': UI.sel.forEach(function (id) { var x = getItem(id); if (x) x.family = 'Takımsız'; }); UI.sel = null; UI.today.key = ''; save(); render(); toast('Takımdan çıkardım.'); break;
    case 'sel-team':
      openSheet('<h3>Takımın adı ne olsun?</h3><input type="text" id="team-name" placeholder="Örn. Spor takım, Kot takım"><div class="chips">' + famNames().filter(function (n) { return n !== 'Takımsız'; }).map(function (n) { return '<button class="chip" data-act="team-pick" data-fam="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') + '</div><div class="row"><button class="btn" data-act="team-save">Kaydet</button><button class="btn alt" data-act="sheet-close">Vazgeç</button></div>'); break;
    case 'team-pick': $('#team-name').value = d.fam; break;
    case 'team-save':
      var tn = $('#team-name').value.trim(); if (!tn) { toast('Takıma bir ad ver.'); break; }
      UI.sel.forEach(function (id) { var x = getItem(id); if (x) x.family = tn; }); var cnt = UI.sel.length; UI.sel = null; UI.today.key = ''; save(); closeSheet(); render(); toast(cnt + ' parça “' + tn + '” oldu. Yine ayrı ayrı kombinlenirler.'); break;
    case 'fam-rename':
      UI.renFam = d.fam; openSheet('<h3>Takımın yeni adı</h3><input type="text" id="fam-new" value="' + esc(d.fam) + '"><div class="row"><button class="btn" data-act="fam-rename-save">Kaydet</button><button class="btn alt" data-act="sheet-close">Vazgeç</button></div>'); break;
    case 'fam-rename-save':
      var fn2 = $('#fam-new').value.trim() || 'Takımsız'; S.items.forEach(function (x) { if (x.family === UI.renFam) x.family = fn2; });
      if (S.families[UI.renFam]) { S.families[fn2] = S.families[UI.renFam]; delete S.families[UI.renFam]; } save(); closeSheet(); render(); break;
    case 'studio':
      var sid = d.id;
      confirmSheet('Bu parçanın temiz, beyaz zeminli ürün fotoğrafını Google’ın görsel modeli çizecek. Google bunun için görsel başına yaklaşık 0,04 dolar (1,5–2 TL) alıyor ve AI Studio’da faturalandırma açık olmalı. Devam edelim mi?', 'Evet, yap', function () { makeStudio(sid); }); break;
    case 'studio-undo': undoStudio(d.id); break;
    case 'tag-type': UI.tagItem().type = d.v; if (d.v !== 'alt') UI.tagItem().altTur = ''; render(); break;
    case 'tag-color': UI.tagItem().color = d.v; render(); break;
    case 'tag-set': UI.tagItem()[d.k] = d.v; render(); break;
    case 'tag-ok': var ti = UI.tagItem(); ti.review = false; ti.pending = false; if (/^(Yeni parça|İnceleniyor)/.test(ti.name)) ti.name = ti.color + ' ' + L.TYPE_SHORT[ti.type].toLocaleLowerCase('tr'); UI.today.key = ''; save(); render(); break;
    case 'tag-skip': UI.tagSkip = (UI.tagSkip || []).concat([UI.tagItem().id]); render(); break;
    case 'tag-del': var td = UI.tagItem(); S.items = S.items.filter(function (x) { return x.id !== td.id; }); delete P[td.id]; DB.del('photos', td.id); DB.del('thumbs', td.id); save(); render(); break;
    case 'quick-cam': camInput.value = ''; camInput.click(); break;
    case 'quick-gallery': multiInput.value = ''; multiInput.click(); break;
    case 'quick-outfits': outfitInput.value = ''; outfitInput.click(); break;
    case 'goto-review': UI.type = '__review'; go('closet'); break;
    case 'review-ok': var ro = getItem(d.id); ro.review = false; save(); closeSheet(); render(); toast('Tamam, onaylandı.'); break;
    case 'cut-all': var nca = 0; S.items.forEach(function (i) { if (!i.cut && !i.noCut && P[i.id]) { i.cutTried = false; enqueue({ t: 'cut', id: i.id }); nca++; } }); save(); closeSheet(); pump(); toast(nca ? nca + ' parçanın arka planını sırayla siliyorum.' : 'Silinecek arka plan kalmadı.'); break;
    case 'chat-send': sendChat($('#chat-in').value); break;
    case 'chat-quick': sendChat(d.q); break;
    case 'chat-clear': UI.chat = []; render(); break;
    case 'chat-today': var co = UI.chat[+d.m].outfits[+d.o]; ensureToday(); UI.today.slots = idsToSlots(co.ids); go('today'); toast('Bugünün kombini bu oldu.'); break;
    case 'chat-plan': var cp = UI.chat[+d.m].outfits[+d.o]; setPlan(cp.date, { slots: slotIds(idsToSlots(cp.ids)) }); toast(fmtDate(cp.date) + ' için planladım.'); break;
    case 'chat-card': var cc2 = UI.chat[+d.m].outfits[+d.o]; cardSheet(idsToSlots(cc2.ids), Object.assign(cardInfo(cc2.date || todayStr(), null, null, ''), { title: cc2.label })); break;
    case 'sum-prev': case 'sum-next':
      var sp = (UI.sumYm || todayStr().slice(0, 7)).split('-'), sy = +sp[0], sm = +sp[1] + (a === 'sum-next' ? 1 : -1);
      if (sm < 1) { sm = 12; sy--; } if (sm > 12) { sm = 1; sy++; }
      UI.sumYm = sy + '-' + ('0' + sm).slice(-2); render(); break;
    case 'must': UI.must = d.id; UI.today.key = ''; go('today'); break;
    case 'must-off': UI.must = null; UI.today.key = ''; render(); break;
    case 'trips': UI.calView = 'trips'; render(); window.scrollTo(0, 0); break;
    case 'trip-back': UI.calView = null; render(); break;
    case 'trip-list': UI.calView = 'trips'; render(); break;
    case 'trip-open': UI.tripId = d.id; UI.calView = 'trip'; render(); window.scrollTo(0, 0); break;
    case 'trip-city-find':
      var tq = $('#t-city').value.trim(); if (!tq) break;
      UI.tripForm.q = tq; UI.tripForm.start = $('#t-start').value || UI.tripForm.start; UI.tripForm.days = +$('#t-days').value; UI.tripForm.mode = $('#t-mode').value;
      fetch('https://geocoding-api.open-meteo.com/v1/search?count=5&language=tr&name=' + encodeURIComponent(tq)).then(function (r) { return r.json(); }).then(function (j) {
        UI.tripCities = (j.results || []).map(function (c) { return { name: c.name, lat: c.latitude, lon: c.longitude, sub: [c.admin1, c.country].filter(Boolean).join(', ') }; });
        if (!UI.tripCities.length) toast('Bulamadım, yazımı kontrol et.'); render();
      }).catch(function () { toast('İnternet yok gibi, sonra tekrar dene.'); }); break;
    case 'trip-city-pick': UI.tripForm.city = UI.tripCities[+d.i]; UI.tripForm.start = $('#t-start').value || UI.tripForm.start; UI.tripForm.days = +$('#t-days').value; UI.tripForm.mode = $('#t-mode').value; UI.tripCities = null; render(); break;
    case 'trip-make': makeTrip(); break;
    case 'trip-del':
      var tt = tripById(UI.tripId), ti = tt.items[+d.i];
      openSheet('<h3>' + esc(ti.text) + '</h3><button class="opt" data-act="trip-del-once" data-i="' + d.i + '">Sadece bu valizden çıkar</button>' +
        '<button class="opt" data-act="trip-del-always" data-i="' + d.i + '">Bir daha listeye koyma</button><button class="btn alt" data-act="sheet-close">Vazgeç</button>'); break;
    case 'trip-del-once': case 'trip-del-always':
      var tr = tripById(UI.tripId), rm = tr.items.splice(+d.i, 1)[0];
      if (a === 'trip-del-always') { if (rm.own) S.packCustom.added = S.packCustom.added.filter(function (x) { return x.k !== rm.k; }); else if (S.packCustom.removed.indexOf(rm.k) < 0) S.packCustom.removed.push(rm.k); }
      save(); closeSheet(); render(); break;
    case 'trip-add':
      var txt = $('#t-add').value.trim(); if (!txt) break;
      var trA = tripById(UI.tripId), kk = 'u' + uid();
      trA.items.push({ k: kk, cat: 'Benim eklediklerim', text: txt, own: true, done: false });
      if ($('#t-add-all').checked) S.packCustom.added.push({ k: kk, t: txt });
      save(); render(); break;
    case 'trip-card': var tc = tripById(UI.tripId), tday = tc.plan[+d.i]; cardSheet(resolveSlots(tday.slots), Object.assign(cardInfo(tday.date, tc.mode, null, tc.city), { title: tc.city + ', ' + (+d.i + 1) + '. gün' })); break;
    case 'trip-remove': confirmSheet('Bu valizi silmek istiyor musun? Takvime işlenen kombinler kalır.', 'Evet, sil', function () { S.trips = S.trips.filter(function (t) { return t.id !== UI.tripId; }); UI.calView = 'trips'; save(); render(); }); break;
    case 'nocut': var nc = getItem(d.id); nc.noCut = !nc.noCut; if (!nc.noCut && !nc.cut) enqueue({ t: 'cut', id: nc.id }); save(); pump(); itemSheet(d.id); toast(nc.noCut ? 'Bu parçanın arka planını silmeyeceğim.' : 'Arka planı silmeyi tekrar deneyeceğim.'); break;
    case 'log-del': S.logs = S.logs.filter(function (l) { return l.id !== d.id; }); UI.today.key = ''; save(); render(); break;
    case 'demo-load': S.items = S.items.concat(demoItems()); UI.today.key = ''; save(); render(); toast('Örnek dolap yüklendi. Dilediğin zaman silebilirsin.'); break;
    case 'demo-del': S.items = S.items.filter(function (i) { return !i.demo; }); UI.today.key = ''; save(); closeSheet(); render(); toast('Örnek parçaları sildim.'); break;
    case 'theme': S.settings.theme = d.t; applyTheme(); save(); settingsSheet(); break;
    case 'city-find':
      var nm = $('#s-city').value.trim(); if (!nm) break;
      fetch('https://geocoding-api.open-meteo.com/v1/search?count=5&language=tr&name=' + encodeURIComponent(nm)).then(function (r) { return r.json(); }).then(function (j) {
        var box = $('#cityRes'); if (!box) return;
        var rs = j.results || [];
        box.innerHTML = rs.length ? rs.map(function (c) { return '<button class="opt" data-act="city-pick" data-n="' + esc(c.name) + '" data-lat="' + c.latitude + '" data-lon="' + c.longitude + '">' + esc(c.name) + (c.admin1 ? ', ' + esc(c.admin1) : '') + (c.country ? ' · ' + esc(c.country) : '') + '</button>'; }).join('') : '<p class="sub small">Bulamadım, yazımı kontrol et.</p>';
      }).catch(function () { var box = $('#cityRes'); if (box) box.innerHTML = '<p class="sub small">İnternet yok gibi, sonra tekrar dene.</p>'; }); break;
    case 'city-pick': S.settings.city = d.n; S.settings.lat = +d.lat; S.settings.lon = +d.lon; $('#s-city').value = d.n; $('#cityRes').innerHTML = '<p class="sub small">' + esc(d.n) + ' seçildi. Kaydet’e basınca uygulanır.</p>'; break;
    case 'settings-save':
      S.settings.name = $('#s-name').value.trim() || 'Amalia'; S.settings.repeatDays = +$('#s-rep').value; S.settings.aiKey = $('#s-key').value.trim(); S.settings.autoCut = $('#s-autocut').checked; S.settings.showCut = $('#s-showcut').checked; UI.aiErr = null;
      UI.manualTemp = null; UI.weather = null; UI.today.key = ''; save(); closeSheet(); renderHeader(); render(); loadWeather(); toast('Kaydettim.'); break;
    case 'backup': exportBackup().then(function () { toast('Yedek hazır.'); }).catch(function (err) { if (err && /cancel|abort/i.test(String(err.message || err))) return; toast('Yedek alınamadı: ' + (err && err.message ? err.message : 'bilinmeyen hata')); }); break;
    case 'restore': importInput.value = ''; importInput.click(); break;
  }
});
document.addEventListener('input', function (e) {
  var f = e.target.dataset && e.target.dataset.f;
  if (f && UI.form && e.target.type !== 'checkbox' && e.target.tagName !== 'SELECT') { UI.form[f] = e.target.value; if (f === 'name') UI.form.nameTouched = true; }
  var fi = e.target.dataset && e.target.dataset.found;
  if (fi != null && UI.opics && UI.opics.found && e.target.dataset.k === 'name') UI.opics.found[+fi].name = e.target.value;
});
document.addEventListener('change', function (e) {
  var el = e.target, f = el.dataset && el.dataset.f;
  if (f && UI.form) {
    if (el.type === 'checkbox') UI.form[f] = el.checked; else UI.form[f] = el.value;
    if (f === 'type') render();
  }
  if (el.dataset && el.dataset.q && UI.form) UI.form.dressQ[el.dataset.q] = el.checked;
  if (el.dataset && el.dataset.found != null && UI.opics && UI.opics.found) {
    var x = UI.opics.found[+el.dataset.found], k = el.dataset.k;
    if (k === 'on') { x.on = el.checked; render(); } else if (k === 'type' || k === 'color') x[k] = el.value;
  }
  if (el.dataset && (el.dataset.tripI != null || el.dataset.tripC != null)) {
    var trp = tripById(UI.tripId);
    if (trp) { if (el.dataset.tripI != null) trp.items[+el.dataset.tripI].done = el.checked; else trp.clothes[+el.dataset.tripC].done = el.checked; save(); render(); }
  }
  if (el.dataset && el.dataset.own) {
    var bad = [].slice.call(document.querySelectorAll('[data-own]')).map(function (s) { return getItem(s.value); }).filter(function (i) { return i && i.state !== 'temiz'; });
    var ow = $('#ownWarn');
    if (ow) ow.innerHTML = bad.length ? '<div class="bubble warnbox">' + bad.map(function (i) { return '<b>' + esc(i.name) + '</b> ' + STATE_LABEL[i.state].toLocaleLowerCase('tr') + ' görünüyor.'; }).join(' ') + ' Gerçekten giydiysen kaydedince temiz sayarım.</div>' : '';
  }
});
document.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && e.target.id === 'chat-in') { e.preventDefault(); sendChat(e.target.value); return; }
  if (e.key === 'Escape') { if ($('#sheet').classList.contains('on')) closeSheet(); else if ($('#crop').classList.contains('on')) cropEnd(null); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.act === 'pick-photo') { e.preventDefault(); e.target.click(); }
});
window.addEventListener('popstate', function (e) {
  // Geri tuşu: açık pencere varsa yalnızca onu kapat, sekmeyi değiştirme
  if ($('#crop').classList.contains('on') || $('#sheet').classList.contains('on')) {
    if ($('#crop').classList.contains('on')) cropEnd(null); else closeSheet();
    history.pushState({ tab: UI.tab }, ''); return;
  }
  var tab = (e.state && e.state.tab) || 'today';
  UI.tab = tab; if (tab !== 'add') UI.form = null; render();
});

function boot() {
  fileInput = document.createElement('input'); fileInput.type = 'file'; fileInput.accept = 'image/*'; fileInput.hidden = true; document.body.appendChild(fileInput);
  camInput = document.createElement('input'); camInput.type = 'file'; camInput.accept = 'image/*'; camInput.setAttribute('capture', 'environment'); camInput.hidden = true; document.body.appendChild(camInput);
  multiInput = document.createElement('input'); multiInput.type = 'file'; multiInput.accept = 'image/*'; multiInput.multiple = true; multiInput.hidden = true; document.body.appendChild(multiInput);
  outfitInput = document.createElement('input'); outfitInput.type = 'file'; outfitInput.accept = 'image/*'; outfitInput.multiple = true; outfitInput.hidden = true; document.body.appendChild(outfitInput);
  camInput.onchange = function () { quickAdd(camInput.files).then(function () { if (UI.tab === 'add') setTimeout(function () { camInput.value = ''; }, 0); }); };
  multiInput.onchange = function () { quickAdd(multiInput.files); };
  outfitInput.onchange = function () { quickOutfits(outfitInput.files); };
  importInput = document.createElement('input'); importInput.type = 'file'; importInput.hidden = true; document.body.appendChild(importInput);
  fileInput.onchange = function () {
    var f = fileInput.files[0]; if (!f) return;
    readFile(f).then(function (u) { return resize(u, 1000, 0.85); }).then(function (full) {
      if (UI.pickFor === 'outfit') { UI.opics = { src: full, added: UI.opics ? UI.opics.added : 0 }; UI.form = null; UI.tab = 'add'; render(); runOutfitAI(); return; }
      if (!UI.form) return;
      return resize(full, 360, 0.8).then(function (th) { UI.form.photoFull = full; UI.form.photoThumb = th; render(); if (!UI.form.id) runFormAI(); });
    }).catch(function () { toast('Bu fotoğrafı açamadım, başka bir tane dene.'); });
  };
  importInput.onchange = function () {
    var f = importInput.files[0]; if (!f) return;
    f.text().then(function (txt) { confirmSheet('Yedeği yüklersem şimdiki dolabın silinir. Devam edelim mi?', 'Evet, yükle', function () { importBackup(txt); }); });
  };
  initCrop();
  var allBtn = document.createElement('button'); allBtn.className = 'btn alt'; allBtn.dataset.act = 'crop-all'; allBtn.textContent = 'Tamamını al';
  $('#crop .row').insertBefore(allBtn, $('#crop .row').lastElementChild);
  DB.open().then(function () { return Promise.all([DB.get('kv', 'state'), DB.all('thumbs')]); }).then(function (r) {
    if (r[0]) { S = r[0]; S.settings = Object.assign({ name: 'Amalia', city: 'Yozgat', lat: 39.82, lon: 34.8, repeatDays: 7, theme: '', lastWeather: null }, S.settings); S.removed = S.removed || []; S.families = S.families || {}; S.dislikes = S.dislikes || []; S.plans = S.plans || {}; S.trips = S.trips || []; S.packCustom = S.packCustom || { added: [], removed: [] }; }
    Object.keys(S.plans).forEach(function (k) { if (k < L.dayStr(new Date())) delete S.plans[k]; });
    var tpl = S.plans[L.dayStr(new Date())]; if (tpl && tpl.mode) UI.mode = tpl.mode;
    var md = S.settings.modeDay; if (md && md.date === L.dayStr(new Date())) UI.mode = md.mode;
    P = r[1] || {};
  }).catch(function () { toast('Kayıtlı veriye ulaşamadım, boş başlıyorum.'); }).then(function () {
    applyTheme();
    if (S.settings.lastWeather && S.settings.lastWeather.date === L.dayStr(new Date())) UI.weather = S.settings.lastWeather;
    history.replaceState({ tab: 'today' }, '');
    S.queue = S.queue || [];
    if (!S.settings.autoCut) S.queue = S.queue.filter(function (t) { return t.t !== 'cut'; });
    fixStuck();
    renderHeader(); render(); loadWeather(); pump();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  });
}
boot();
window.__aura = { S: function () { return S; }, UI: UI };
})();
