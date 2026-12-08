(function (root) {
'use strict';
// Google Gemini ile fotoğraftan parça tanıma. Anahtar yalnızca cihazda saklanır.
var MODELS = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];
// Fotoğraf tanıma için hızlı (lite) modeller önce
var FAST = ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash'];
var TIMEOUT = 45000;
var BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

var L = root.AuraLogic;
var TYPE_KEYS = ['ust', 'katman', 'alt', 'elbise', 'dis', 'ayak', 'canta', 'aksesuar'];

function fieldGuide() {
  return [
    'Alanlar (yalnızca bu değerleri kullan):',
    '- name: Türkçe kısa ad, renk + parça, örn. "Bordo midi etek", "Siyah kısa blazer".',
    '- type: ' + TYPE_KEYS.join(' | ') + '. ust=gömlek, body, bluz, kazak, tişört, büstiyer, spor üst; katman=blazer, ceket, hırka, yelek; alt=etek, pantolon, şort, tayt, eşofman altı; elbise; dis=kaban, palto, mont, trençkot; ayak=ayakkabı, çizme, bot; canta; aksesuar.',
    '- color: ' + Object.keys(L.COLORS).join(' | ') + '. Çok renkli ya da desenli ise baskın rengi seç; desen çok baskınsa "Desenli".',
    '- season: hepsi | yaz | kis. İnce askılı, keten, sandalet gibi parçalar yaz; yün kaban, kalın kazak, bot kis; emin değilsen hepsi.',
    '- kalinlik: ince | kalin. ince=bluz, şifon, saten, ince pamuklu, ince elbise; kalin=triko, yün, kaşe, kadife, kalın örgü, kot ceket, kaban.',
    '- boy: mini | midi | uzun | null. Yalnızca etek, şort ve elbise için; diğerlerinde null.',
    '- altTur: etek | pantolon | sort | null. Yalnızca type=alt için.',
    '- desen: duz | cizgili | desenli. İnce çizgi, ekose, küçük sık desen = cizgili ya da desenli.',
    '- parlak: true/false (saten, ipek görünümlü, lame, payet).',
    '- dekolte: true/false (derin yaka, sırt dekolteli, çok açık).',
    '- spor: true/false (tayt, eşofman, spor sütyen, spor üst, spor ayakkabı).',
    '- bot: true/false (yalnızca ayakkabıda: çizme ya da bot ise true).',
    '- topuk: true/false (yalnızca ayakkabıda).',
    '- aksTur: ' + Object.keys(L.AKS_TUR).join(' | ') + ' | null. Yalnızca type=aksesuar için.',
    '- metal: altin | gumus | yok | null. Yalnızca aksesuar için; metal parçası yoksa yok.'
  ].join('\n');
}

function promptSingle() {
  return 'Bu fotoğrafta tek bir giysi ya da aksesuar var. Onu tanımla ve yalnızca JSON döndür: ' +
    '{"name":..,"type":..,"color":..,"season":..,"kalinlik":..,"boy":..,"altTur":..,"desen":..,"parlak":..,"dekolte":..,"spor":..,"bot":..,"topuk":..,"aksTur":..,"metal":..}\n' + fieldGuide();
}
function promptOutfit() {
  return 'Bu bir kombin fotoğrafı. Fotoğrafta görünen her giysi, ayakkabı ve çantayı ayrı ayrı bul. Telefon ve vücut parçalarını alma; belirgin küpe, kolye, saat, kemer ve şalları aksesuar olarak al. ' +
    'Aynı parçayı iki kez yazma. Yalnızca JSON döndür: {"items":[{"name":..,"type":..,"color":..,"season":..,"kalinlik":..,"boy":..,"altTur":..,"desen":..,"parlak":..,"dekolte":..,"spor":..,"bot":..,"topuk":..,"aksTur":..,"metal":..,"box":[ymin,xmin,ymax,xmax]}]}. ' +
    'box, parçanın fotoğraftaki yeridir; 0-1000 arası ölçekte tam sayılar.\n' + fieldGuide();
}

function pick(v, allowed, def) { return allowed.indexOf(v) >= 0 ? v : def; }
function bool(v) { return v === true || v === 'true'; }

function clean(o) {
  o = o || {};
  var type = pick(o.type, TYPE_KEYS, 'ust');
  var color = pick(o.color, Object.keys(L.COLORS), 'Siyah');
  var r = {
    name: String(o.name || '').trim().slice(0, 60) || (color + ' ' + L.TYPE_SHORT[type].toLocaleLowerCase('tr')),
    type: type, color: color,
    season: pick(o.season, ['hepsi', 'yaz', 'kis'], 'hepsi'),
    kalinlik: pick(o.kalinlik, ['ince', 'kalin'], ''),
    boy: (type === 'alt' || type === 'elbise') ? pick(o.boy, ['mini', 'midi', 'uzun'], '') : '',
    altTur: type === 'alt' ? pick(o.altTur, ['etek', 'pantolon', 'sort'], '') : '',
    desen: pick(o.desen, ['duz', 'cizgili', 'desenli'], 'duz'),
    parlak: bool(o.parlak), dekolte: bool(o.dekolte), spor: bool(o.spor),
    bot: type === 'ayak' && bool(o.bot), topuk: type === 'ayak' && bool(o.topuk)
  };
  if (r.altTur === 'pantolon') r.boy = '';
  r.aksTur = type === 'aksesuar' ? pick(o.aksTur, Object.keys(L.AKS_TUR), '') : '';
  r.metal = type === 'aksesuar' ? pick(o.metal, ['altin', 'gumus', 'yok'], 'yok') : '';
  if (Array.isArray(o.box) && o.box.length === 4) r.box = o.box.map(function (n) { return Math.max(0, Math.min(1000, +n || 0)); });
  return r;
}

function parseJSON(text) {
  var t = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  var a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw { code: 'parse' };
  return JSON.parse(t.slice(a, b + 1));
}

function errorFor(status) {
  if (status === 400 || status === 401 || status === 403) return 'key';
  if (status === 429) return 'limit';
  if (status === 404) return 'model';
  return 'net';
}

function call(key, prompt, dataUrl, models) {
  models = models || MODELS;
  var parts = [{ text: prompt }];
  if (dataUrl) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
    if (m) parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
  }
  var body = JSON.stringify({ contents: [{ parts: parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } });
  var i = 0, lastErr = 'net';
  function next() {
    if (i >= models.length) return Promise.reject({ code: lastErr });
    var model = models[i++];
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, TIMEOUT) : null;
    return fetch(BASE + model + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: body, signal: ctl ? ctl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.text().then(function (txt) {
        if (!r.ok) {
          var code = errorFor(r.status);
          // 400 bazen modelin bu isteği desteklememesinden olur; anahtar hatasını mesajdan ayır
          if (r.status === 400 && !/API key|API_KEY/i.test(txt)) code = 'model';
          lastErr = code === 'model' ? lastErr : code;
          if (code === 'key') throw { code: 'key' };
          return next();
        }
        var j = JSON.parse(txt);
        var c = j.candidates && j.candidates[0];
        var out = c && c.content && c.content.parts ? c.content.parts.map(function (p) { return p.text || ''; }).join('') : '';
        if (!out) { lastErr = 'empty'; return next(); }
        return out;
      });
    }, function () { if (timer) clearTimeout(timer); lastErr = 'net'; return next(); });
  }
  return next();
}

function message(code) {
  return {
    key: 'Yapay zeka anahtarı kabul edilmedi. Ayarlar’dan anahtarı kontrol et.',
    limit: 'Yapay zekanın ücretsiz sınırı şimdilik doldu. Biraz sonra tekrar dene.',
    net: 'Yapay zekaya ulaşamadım. İnternet bağlantını kontrol et.',
    parse: 'Yapay zekanın cevabını anlayamadım, bir kez daha dene.',
    empty: 'Yapay zeka bu fotoğrafa cevap vermedi, başka bir fotoğraf dene.',
    model: 'Yapay zeka modeline ulaşamadım, biraz sonra tekrar dene.'
  }[code] || 'Yapay zeka şu an çalışmadı, biraz sonra tekrar dene.';
}

function chatPrompt(c, history, msg) {
  var lines = c.items.map(function (i) {
    return [i.id, i.name, i.type, i.color, i.season, i.kalinlik || '-', i.boy || '-', i.altTur || '-', i.spor ? 'spor' : '-', i.aksTur || '-', i.metal || '-', i.state === 'temiz' ? 'temiz' : (i.state === 'kirli' ? 'çamaşırda' : 'ütü bekliyor')].join(' | ');
  });
  return [
    'Sen Aura Dolap uygulamasının stil asistanısın. ' + c.name + ' ile konuşuyorsun. Türkçe, samimi, neşeli ama kısa yaz (en fazla 5 cümle).',
    'Kombinleri SADECE aşağıdaki dolaptaki parçalardan, id ile öner. Dolapta olmayan bir parçayı önerme; gerekirse "dolabında yok" de.',
    'Çamaşırdaki ya da ütü bekleyen parçaları bugün ve yarın için önerme; daha ileri tarihler için önerirsen yıkamasını hatırlat.',
    'Her kombinde ya bir üst ile bir alt ya da bir elbise olsun; gerekirse katman (blazer, hırka), dış giyim, ayakkabı, çanta ve en fazla 3 aksesuar ekle. Altın ve gümüş aksesuarı karıştırma.',
    'Kullanıcının kuralları: düğünde görevli olarak çalışır, kameranın arkasındadır; düğünde mini etek ve derin dekolte yok, topuklu serbest, beyaz ve krem geri planda. Okulda ceket ve etek sever. Dersten sonra prova varsa mini etek yok. Tam gün provada tayt, eşofman, rahat parçalar. Kamera önü çekimde ince çizgili, sık desenli ve parlak kumaştan kaçın. Takımlarının parçalarını ayrı ayrı karıştırmayı sever.',
    'Bugün: ' + c.today + ' (' + c.weekday + '). Ev şehri: ' + c.city + '.',
    'Hava tahmini (sabah/öğleden sonra): ' + (c.forecast || 'bilinmiyor'),
    'Takvimdeki planlar: ' + (c.plans || 'yok'),
    'Dolap (id | ad | tür | renk | mevsim | kalınlık | boy | alt türü | spor | aksesuar türü | metal | durum):',
    lines.join('\n'),
    'Önceki konuşma:', history.map(function (h) { return (h.role === 'user' ? 'Kullanıcı: ' : 'Asistan: ') + h.text; }).join('\n') || '(yok)',
    'Kullanıcının yeni mesajı: ' + msg,
    'Yalnızca JSON döndür: {"reply":"kısa cevap","outfits":[{"label":"kısa başlık, örn. Yarın okul","date":"YYYY-MM-DD ya da null","ids":["parça id", "..."]}]}. Kombin gerekmiyorsa outfits boş dizi olsun. En fazla 3 kombin.'
  ].join('\n');
}

var api = {
  chat: function (key, c, history, msg) {
    var ids = {}; c.items.forEach(function (i) { ids[i.id] = 1; });
    return call(key, chatPrompt(c, history, msg), null).then(parseJSON).then(function (j) {
      var outs = (Array.isArray(j.outfits) ? j.outfits : []).slice(0, 3).map(function (o) {
        return { label: String(o.label || 'Kombin').slice(0, 60), date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : null,
          ids: (Array.isArray(o.ids) ? o.ids : []).filter(function (id) { return ids[id]; }) };
      }).filter(function (o) { return o.ids.length; });
      return { reply: String(j.reply || '').trim() || 'Şunlara bir bak:', outfits: outs };
    });
  },
  analyzeItem: function (key, dataUrl) { return call(key, promptSingle(), dataUrl, FAST).then(parseJSON).then(clean); },
  analyzeOutfit: function (key, dataUrl) {
    return call(key, promptOutfit(), dataUrl, FAST).then(parseJSON).then(function (j) {
      return (Array.isArray(j.items) ? j.items : []).map(clean).filter(function (x) { return x.box; });
    });
  },
  test: function (key) { return call(key, 'Sadece {"ok":true} döndür.', null).then(parseJSON); },
  message: message, clean: clean, parseJSON: parseJSON, MODELS: MODELS
};
root.AuraAI = api;
})(typeof window !== 'undefined' ? window : this);
