(function () {
'use strict';
var L = window.AuraLogic;
var VERSION = '0.2.0';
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
      var r = indexedDB.open('aura-dolap', 1);
      r.onupgradeneeded = function () { var d = r.result; d.createObjectStore('kv'); d.createObjectStore('photos'); d.createObjectStore('thumbs'); };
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

var S = { items: [], logs: [], families: {}, removed: [], dislikes: [], settings: { name: 'Amalia', city: 'Yozgat', lat: 39.82, lon: 34.8, repeatDays: 7, theme: '', lastWeather: null } };
var P = {}; // küçük fotoğraflar
var UI = { tab: 'today', q: '', type: '', form: null, opics: null, weather: null, manualTemp: null, mode: 'gunluk', today: { ranked: [], idx: 0, slots: null, key: '' } };
var saveTimer;
function save() { return DB.set('kv', 'state', S).catch(function () { toast('Kaydedemedim. Depolama dolu olabilir.'); }); }

/* ---------- görseller ---------- */
function readFile(f) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; r.readAsDataURL(f); }); }
function resize(src, max, q) {
  return new Promise(function (res, rej) {
    var img = new Image();
    img.onload = function () {
      var sc = Math.min(1, max / Math.max(img.width, img.height));
      var cv = document.createElement('canvas'); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      res(cv.toDataURL('image/jpeg', q || 0.85));
    };
    img.onerror = function () { rej(new Error('Fotoğraf açılamadı')); };
    img.src = src;
  });
}
function thumbStyle(it) {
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
function curWeather() {
  var w = UI.weather;
  var temp = UI.manualTemp != null ? UI.manualTemp : (w ? w.temp : 14);
  return { temp: temp, rain: w ? w.rain : false, tMorning: w ? w.tMorning : temp, tAfternoon: w ? w.tAfternoon : temp, known: !!w };
}

/* ---------- öneri ---------- */
function ctx() {
  return { items: S.items, logs: S.logs, families: S.families, today: L.dayStr(new Date()), weather: curWeather(), repeatDays: S.settings.repeatDays, seed: L.dayStr(new Date()),
    mode: UI.mode, learned: L.learn(S.logs, S.dislikes, S.removed) };
}
function ensureToday() {
  var w = curWeather();
  var key = [S.items.length, S.items.map(function (i) { return i.id + i.state + (i.boy || '') + (i.spor ? 1 : 0); }).join(','), S.logs.length, w.temp, JSON.stringify(S.families), UI.mode, S.dislikes.length, S.removed.length].join('#');
  if (UI.today.key === key) return;
  UI.today.key = key; UI.today.idx = 0;
  UI.today.ranked = L.missingHint(S.items) ? [] : L.suggest(ctx());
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
  return n;
}

/* ---------- ekranlar ---------- */
function greeting() { var h = new Date().getHours(); return (h < 12 ? 'Günaydın' : h < 18 ? 'Merhaba' : 'İyi akşamlar') + ' ' + S.settings.name; }
function renderHeader() {
  $('#hello').textContent = greeting();
  var w = UI.weather, wl = $('#wline');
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
  var hint = L.missingHint(S.items);
  if (hint) return '<div class="bubble">' + hint + '</div><div class="row"><button class="btn" data-act="goto" data-tab="add">Parça ekle</button></div>';
  var o = curOutfit(), w = curWeather(), h = modeRow();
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
  if (it.season === 'yaz') tags += '<span class="tag">Yazlık</span>'; else if (it.season === 'kis') tags += '<span class="tag">Kışlık</span>';
  return '<button class="tile" data-act="item" data-id="' + it.id + '"><div class="ph" style="' + thumbStyle(it) + '"></div><div class="cap"><b>' + esc(it.name) + '</b><small>' + L.TYPE_SHORT[it.type] + ' · ' + esc(it.color) + '</small><div>' + tags + '</div></div></button>';
}
function viewCloset() {
  if (!S.items.length) return emptyCloset();
  var h = '<h2>Dolabım</h2><p class="sub">' + S.items.length + ' parça. Takımlar birbirine bağlı değil, her parça kendi başına kombine girer.</p>';
  var nK = S.items.filter(function (i) { return i.state === 'kirli'; }).length, nU = S.items.filter(function (i) { return i.state === 'utu'; }).length;
  if (nK || nU) {
    h += '<div class="bubble"><b>' + [nK ? 'Çamaşırda ' + nK + ' parça' : '', nU ? 'Ütü bekleyen ' + nU + ' parça' : ''].filter(Boolean).join(', ') + '</b> var. Bunlar temizlenene kadar önermiyorum.' +
      '<div class="row" style="margin-bottom:0"><button class="btn alt sm" data-act="ftype" data-t="__bakim">Göster</button>' +
      (nK ? '<button class="btn sm" data-act="wash-all">Hepsi yıkandı</button>' : '') + (nU ? '<button class="btn alt sm" data-act="iron-all">Hepsi ütülendi</button>' : '') + '</div></div>';
  }
  h += '<input type="search" id="q" placeholder="Parça ara" value="' + esc(UI.q) + '" aria-label="Parça ara"><div class="chips">';
  h += '<button class="chip" data-act="ftype" data-t="" aria-pressed="' + (UI.type === '') + '">Hepsi</button>';
  Object.keys(L.TYPE_SHORT).forEach(function (t) { if (S.items.some(function (i) { return i.type === t; })) h += '<button class="chip" data-act="ftype" data-t="' + t + '" aria-pressed="' + (UI.type === t) + '">' + L.TYPE_SHORT[t] + '</button>'; });
  h += '</div>';
  var q = UI.q.trim().toLocaleLowerCase('tr'), any = false;
  famNames().forEach(function (f) {
    var list = S.items.filter(function (i) {
      return (i.family || 'Takımsız') === f && (!UI.type || (UI.type === '__bakim' ? i.state !== 'temiz' : i.type === UI.type)) && (!q || (i.name + ' ' + i.color).toLocaleLowerCase('tr').indexOf(q) >= 0);
    });
    if (!list.length) return; any = true;
    h += '<section class="fam"><header><h3>' + esc(f) + ' <span class="sub small">' + list.length + ' parça</span></h3>';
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
  return '<h2>Dolabına ne ekleyelim?</h2><div class="cols">' +
    '<div class="recipe"><h3>Tek parça ekle</h3><p class="sub">' + (aiOn() ? 'Fotoğrafını çek, türünü, rengini, kumaşını ve boyunu ben doldurayım. Sen sadece kontrol et.' : 'Yeni aldığın ya da dolapta duran bir parçanın fotoğrafını çek, bilgilerini yaz.') + '</p><button class="btn" data-act="new-item">Parça ekle</button></div>' +
    '<div class="recipe"><h3>Kombin fotoğrafından ekle</h3><p class="sub">' + (aiOn() ? 'Eski kombin fotoğrafını seç, içindeki parçaları ben bulayım. Sen hangilerini ekleyeceğini seç.' : 'Eski kombin fotoğraflarından parçaları tek tek kırpıp dolabına ekle.') + '</p><button class="btn" data-act="outfit-photo">Fotoğraf seç</button></div></div>' +
    (aiOn() ? '' : '<div class="bubble">Fotoğraftan otomatik tanıma için Ayarlar’a yapay zeka anahtarını yapıştır.</div>');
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
  ['type', 'color', 'season', 'kalinlik', 'boy', 'altTur', 'desen', 'parlak', 'dekolte', 'spor', 'bot', 'topuk'].forEach(function (k) { f[k] = r[k]; });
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
  h += '<div class="chips">' + famNames().map(function (n) { return '<button type="button" class="chip" data-act="fam-pick" data-fam="' + esc(n) + '" aria-pressed="' + (f.family === n) + '">' + esc(n) + '</button>'; }).join('') + '</div>';
  if (['ust', 'katman', 'alt', 'elbise', 'dis'].indexOf(f.type) >= 0) h += chipGroup('Kumaşı', 'kalinlik', [['ince', 'İnce'], ['kalin', 'Kalın'], ['', 'Bilmiyorum']], f.kalinlik);
  if (f.type === 'alt') h += chipGroup('Ne tür alt?', 'altTur', [['etek', 'Etek'], ['pantolon', 'Pantolon'], ['sort', 'Şort']], f.altTur);
  if ((f.type === 'alt' && f.altTur !== 'pantolon') || f.type === 'elbise') h += chipGroup('Boyu', 'boy', [['mini', 'Mini'], ['midi', 'Midi'], ['uzun', 'Uzun']], f.boy);
  if (f.type !== 'canta' && f.type !== 'aksesuar') h += chipGroup('Deseni', 'desen', [['duz', 'Düz'], ['cizgili', 'Çizgili'], ['desenli', 'Desenli']], f.desen || 'duz');
  if (f.type !== 'ayak' && f.type !== 'canta' && f.type !== 'aksesuar') {
    h += '<label class="check"><input type="checkbox" data-f="parlak"' + (f.parlak ? ' checked' : '') + '><span>Parlak kumaş (saten, ipek görünümlü, payet)</span></label>';
    h += '<label class="check"><input type="checkbox" data-f="dekolte"' + (f.dekolte ? ' checked' : '') + '><span>Dekolteli</span></label>';
    h += '<label class="check"><input type="checkbox" data-f="spor"' + (f.spor ? ' checked' : '') + '><span>Spor ya da rahat parça (tayt, eşofman, spor üst)</span></label>';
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
  var h = '<h2>Kombin günlüğü</h2>';
  if (!logs.length) return h + '<div class="empty"><p>Giydiğin kombinleri “Bunu giyiyorum” ya da “Kendi kombinimi giydim” ile kaydedince burada görürsün.</p></div>';
  var ym = L.dayStr(new Date()).slice(0, 7);
  h += '<p class="sub">Bu ay ' + logs.filter(function (l) { return l.date.slice(0, 7) === ym; }).length + ' kombin kaydettin.</p>';
  logs.forEach(function (l) {
    var ps = l.parts.map(getItem).filter(Boolean);
    h += '<div class="log"><div class="row" style="margin:0;justify-content:space-between"><b>' + fmtDate(l.date) + '</b><span><span class="tag">' + (l.kaynak === 'ben' ? 'Kendi kombinim' : 'Önerilen') + '</span><button class="btn alt sm" data-act="log-del" data-id="' + l.id + '">Sil</button></span></div><div class="parts">' +
      ps.map(function (it) { return '<div class="thumb" style="' + thumbStyle(it) + '" title="' + esc(it.name) + '"></div>'; }).join('') + '</div><p class="small sub">' + ps.map(function (i) { return esc(i.name); }).join(', ') + '</p></div>';
  });
  return h;
}

function render() {
  var v = $('#view'), tab = UI.tab;
  var fn = { today: viewToday, closet: viewCloset, add: viewAdd, winter: viewWinter, diary: viewDiary }[tab];
  var scroll = window.scrollY;
  v.innerHTML = fn();
  document.querySelectorAll('nav button').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === tab)); });
  var q = $('#q'); if (q) q.oninput = function () { UI.q = q.value; var pos = q.selectionStart; render(); var q2 = $('#q'); if (q2) { q2.focus(); q2.setSelectionRange(pos, pos); } };
  window.scrollTo(0, scroll);
}
function go(tab, push) {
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
function swapSheet(slot) {
  var s = UI.today.slots, opts = L.swapOptions(s, slot, ctx());
  var h = '<h3>' + L.SLOT_LABEL[slot] + ' için seçenekler</h3><p class="sub small">Yüzdeler rengin bu kombinle uyumunu gösterir.</p>';
  opts.forEach(function (o) { h += '<button class="opt" data-act="pick" data-slot="' + slot + '" data-id="' + o.item.id + '"><span class="thumb" style="width:44px;height:44px;' + thumbStyle(o.item) + '"></span><span>' + esc(o.item.name) + '</span><span class="pct">%' + o.pct + '</span></button>'; });
  if (!opts.length) h += '<p>Bu türde başka uygun parçan yok. Ekle sekmesinden yenisini ekleyebilirsin.</p>';
  if (['katman', 'dis', 'canta'].indexOf(slot) >= 0) h += '<button class="btn alt" data-act="pick-none" data-slot="' + slot + '">Bunu kombinden çıkar</button>';
  openSheet(h);
}
function ownSheet() {
  var h = '<h3>Bugün ne giydin?</h3><p class="sub small">Giydiklerini seç. Bu seçimler önerilerimi senin zevkine göre şekillendirir.</p>';
  ['ust', 'katman', 'alt', 'elbise', 'dis', 'ayak', 'canta'].forEach(function (sl) {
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
    S = Object.assign({ items: [], logs: [], families: {}, removed: [], dislikes: [], settings: S.settings }, j.state);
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
    d(20, 'Beyaz spor ayakkabı', 'ayak', 'Beyaz', { spor: true })
  ];
}

/* ---------- tema ---------- */
function applyTheme() {
  var t = S.settings.theme || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', t);
}

/* ---------- olaylar ---------- */
var fileInput, importInput;
function wearOutfit() {
  var s = UI.today.slots, parts = [], slots = {};
  Object.keys(s).forEach(function (k) { if (s[k]) { parts.push(s[k].id); slots[k] = s[k].id; } });
  addLog(parts, slots, 'oneri');
}
function addLog(parts, slots, kaynak) {
  var d = L.dayStr(new Date());
  S.logs = S.logs.filter(function (l) { return l.date !== d; });
  S.logs.push({ id: uid(), date: d, parts: parts, slots: slots, kaynak: kaynak });
  UI.today.key = ''; save(); render();
  toast(kaynak === 'ben' ? 'Kendi kombinini kaydettim, zevkini öğreniyorum.' : 'Kaydettim. Bu kombin bir süre dinlenecek.');
}
function saveItem() {
  var f = UI.form;
  var name = f.name.trim() || (f.color + ' ' + L.TYPE_SHORT[f.type].toLocaleLowerCase('tr'));
  var fam = f.family.trim() || 'Takımsız';
  var id = f.id || uid();
  var it = { id: id, name: name, type: f.type, color: f.color, season: f.season, family: fam, state: f.state, bot: f.type === 'ayak' ? !!f.bot : false,
    topuk: f.type === 'ayak' ? !!f.topuk : false, kalinlik: f.kalinlik || '', boy: (f.type === 'elbise' || (f.type === 'alt' && f.altTur !== 'pantolon')) ? (f.boy || '') : '',
    altTur: f.type === 'alt' ? (f.altTur || '') : '', desen: f.desen || 'duz', parlak: !!f.parlak, dekolte: !!f.dekolte, spor: !!f.spor,
    dressQ: f.type === 'elbise' ? f.dressQ : undefined, added: f.added || L.dayStr(new Date()) };
  var ops = [];
  if (f.photoFull) { ops.push(DB.set('photos', id, f.photoFull)); ops.push(DB.set('thumbs', id, f.photoThumb)); P[id] = f.photoThumb; }
  var idx = S.items.map(function (i) { return i.id; }).indexOf(id);
  if (idx >= 0) S.items[idx] = it; else S.items.push(it);
  var wasOutfit = !!f.fromOutfit;
  UI.form = null; UI.today.key = '';
  return Promise.all(ops).then(save).then(function () {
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
      kalinlik: x.kalinlik, boy: x.boy, altTur: x.altTur, desen: x.desen, parlak: x.parlak, dekolte: x.dekolte, spor: x.spor,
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
    case 'mode': UI.mode = d.m; S.settings.modeDay = { date: L.dayStr(new Date()), mode: d.m }; save(); UI.today.key = ''; render(); break;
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
    case 'pick': UI.today.slots[d.slot] = getItem(d.id); closeSheet(); render(); toast('Değiştirdim, güzel oldu.'); break;
    case 'pick-none': UI.today.slots[d.slot] = null; closeSheet(); render(); break;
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
      S.settings.name = $('#s-name').value.trim() || 'Amalia'; S.settings.repeatDays = +$('#s-rep').value; S.settings.aiKey = $('#s-key').value.trim();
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
  if (el.dataset && el.dataset.own) {
    var bad = [].slice.call(document.querySelectorAll('[data-own]')).map(function (s) { return getItem(s.value); }).filter(function (i) { return i && i.state !== 'temiz'; });
    var ow = $('#ownWarn');
    if (ow) ow.innerHTML = bad.length ? '<div class="bubble warnbox">' + bad.map(function (i) { return '<b>' + esc(i.name) + '</b> ' + STATE_LABEL[i.state].toLocaleLowerCase('tr') + ' görünüyor.'; }).join(' ') + ' Gerçekten giydiysen kaydedince temiz sayarım.</div>' : '';
  }
});
document.addEventListener('keydown', function (e) {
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
    if (r[0]) { S = r[0]; S.settings = Object.assign({ name: 'Amalia', city: 'Yozgat', lat: 39.82, lon: 34.8, repeatDays: 7, theme: '', lastWeather: null }, S.settings); S.removed = S.removed || []; S.families = S.families || {}; S.dislikes = S.dislikes || []; }
    var md = S.settings.modeDay; if (md && md.date === L.dayStr(new Date())) UI.mode = md.mode;
    P = r[1] || {};
  }).catch(function () { toast('Kayıtlı veriye ulaşamadım, boş başlıyorum.'); }).then(function () {
    applyTheme();
    if (S.settings.lastWeather && S.settings.lastWeather.date === L.dayStr(new Date())) UI.weather = S.settings.lastWeather;
    history.replaceState({ tab: 'today' }, '');
    renderHeader(); render(); loadWeather();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  });
}
boot();
window.__aura = { S: function () { return S; }, UI: UI };
})();
