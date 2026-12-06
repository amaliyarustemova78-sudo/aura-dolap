const L = require('../www/logic.js');
const assert = require('assert');
let n = 0;
function t(ad, fn) { fn(); n++; console.log('ok -', ad); }

let id = 0;
function it(type, color, extra) {
  return Object.assign({ id: 'i' + (++id), name: type + ' ' + color, type, color, season: 'hepsi', family: 'Takımsız', state: 'temiz' }, extra || {});
}
const W = (temp, rain) => ({ temp, rain: !!rain });
const today = '2026-11-30';

t('renk uyumu: nötr her şeyle, bordo+pudra yüksek, bordo+kırmızı düşük', () => {
  assert(L.colorScore('Siyah', 'Bordo') >= 85);
  assert(L.colorScore('Bordo', 'Pudra') > 90);
  assert(L.colorScore('Bordo', 'Kırmızı') <= 50);
});

t('takım parçaları farklı ailelerden karışabilir (kilit kapalı)', () => {
  const items = [
    it('katman', 'Siyah', { family: 'Siyah takım' }), it('alt', 'Bordo', { family: 'Bordo takım' }),
    it('ayak', 'Siyah'), it('canta', 'Siyah')
  ];
  const r = L.suggest({ items, logs: [], families: {}, today, weather: W(15), repeatDays: 7, seed: 'a' });
  assert(r.length === 1 && r[0].flags.mixed === true);
});

t('kilit açıkken aileler karışmaz', () => {
  const items = [
    it('katman', 'Siyah', { family: 'Siyah takım' }), it('alt', 'Bordo', { family: 'Bordo takım' }),
    it('alt', 'Siyah', { family: 'Siyah takım' })
  ];
  const r = L.suggest({ items, logs: [], families: { 'Siyah takım': { lock: true } }, today, weather: W(20), seed: 'a' });
  assert(r.length === 1 && r[0].slots.alt.color === 'Siyah');
});

t('kirli parça önerilmez', () => {
  const items = [it('ust', 'Beyaz'), it('alt', 'Siyah', { state: 'kirli' })];
  assert.strictEqual(L.suggest({ items, logs: [], families: {}, today, weather: W(20), seed: 'a' }).length, 0);
});

t('sıcakta kışlık, soğukta ayakkabı yazlık parça elenir', () => {
  const items = [it('ust', 'Beyaz'), it('alt', 'Siyah', { season: 'kis' })];
  assert.strictEqual(L.suggest({ items, logs: [], families: {}, today, weather: W(28), seed: 'a' }).length, 0);
  const items2 = [it('ust', 'Beyaz'), it('alt', 'Siyah'), it('ayak', 'Bej', { season: 'yaz' }), it('ayak', 'Siyah')];
  const r = L.suggest({ items: items2, logs: [], families: {}, today, weather: W(5), seed: 'a' });
  assert(r.every(o => o.slots.ayak.color === 'Siyah'));
});

t('tekrar kısıtı: 7 gün içinde giyilen aynı taban önerilmez, tek seçenek varsa tekrar işaretlenir', () => {
  const u = it('ust', 'Beyaz'), a = it('alt', 'Siyah'), a2 = it('alt', 'Bej');
  const logs = [{ date: '2026-11-28', parts: [u.id, a.id], slots: { ust: u.id, alt: a.id } }];
  const r = L.suggest({ items: [u, a, a2], logs, families: {}, today, weather: W(20), repeatDays: 7, seed: 'x' });
  assert(r.length === 1 && r[0].slots.alt.id === a2.id);
  const r2 = L.suggest({ items: [u, a], logs, families: {}, today, weather: W(20), repeatDays: 7, seed: 'x' });
  assert(r2.length === 1 && r2[0].flags.repeat === true);
});

t('soğukta katman ve kaban eklenir, kaban yoksa uyarı bayrağı', () => {
  const items = [it('ust', 'Beyaz'), it('alt', 'Siyah'), it('katman', 'Siyah'), it('dis', 'Bej')];
  let r = L.suggest({ items, logs: [], families: {}, today, weather: W(4), seed: 'a' });
  assert(r[0].slots.katman && r[0].slots.dis);
  r = L.suggest({ items: items.slice(0, 3), logs: [], families: {}, today, weather: W(4), seed: 'a' });
  assert(r[0].flags.noOuter === true);
});

t('yazlık elbise soğukta yalnızca katmanla önerilir ve çorap uyarısı gelir', () => {
  const d = it('elbise', 'Pudra', { season: 'yaz' });
  const none = L.suggest({ items: [d], logs: [], families: {}, today, weather: W(6), seed: 'a' });
  assert.strictEqual(none.length, 0);
  const k = it('katman', 'Bordo'), bot = it('ayak', 'Siyah', { bot: true }), sandal = it('ayak', 'Bej', { season: 'yaz' });
  const r = L.suggest({ items: [d, k, bot, sandal], logs: [], families: {}, today, weather: W(6), seed: 'a' });
  assert(r.length >= 1 && r[0].slots.katman.id === k.id && r[0].slots.ayak.id === bot.id);
  assert(r[0].flags.adapted && r[0].flags.needTights);
});

t('değiştirme seçenekleri uyum yüzdesiyle sıralı gelir, mevcut ve kullanılan parça gelmez', () => {
  const ust = it('ust', 'Siyah'), alt = it('alt', 'Bordo');
  const c1 = it('canta', 'Siyah'), c2 = it('canta', 'Kırmızı'), c3 = it('canta', 'Bordo');
  const slots = { ust, alt, elbise: null, katman: null, dis: null, ayak: null, canta: c1 };
  const o = L.swapOptions(slots, 'canta', { items: [ust, alt, c1, c2, c3], weather: W(15) });
  assert(o.length === 2 && o[0].pct >= o[1].pct && o.every(x => x.item.id !== c1.id));
});

t('kışa uyarlama: etek gibi tarifi yalnızca kullanıcı onayladıysa gelir', () => {
  const d = it('elbise', 'Pudra', { season: 'yaz', dressQ: { kolsuz: true, ince: true, etekOlur: false } });
  const items = [d, it('katman', 'Bordo'), it('ust', 'Siyah'), it('ayak', 'Siyah', { bot: true }), it('dis', 'Bej')];
  let r = L.winterRecipes(d, { items });
  assert(!r.some(x => x.id === 'etek'));
  d.dressQ.etekOlur = true;
  r = L.winterRecipes(d, { items });
  assert(r.some(x => x.id === 'etek' && x.parcalar.length === 1));
  assert(r.find(x => x.id === 'katman').aciklama.includes('Kolsuz'));
  const ids = r.find(x => x.id === 'corap').parcalar.map(p => p.item.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'aynı çizme iki kez gelmemeli');
  const r2 = L.winterRecipes(d, { items: [d] });
  assert(r2.every(x => x.eksik));
});

t('eksik parça ipucu', () => {
  assert(L.missingHint([]).includes('üst'));
  assert.strictEqual(L.missingHint([it('elbise', 'Siyah')]), null);
  assert(L.missingHint([it('ust', 'Siyah')]).includes('alt'));
});

t('kullanım sayacı', () => {
  const u = L.usage([{ date: '2026-11-01', parts: ['a', 'b'] }, { date: '2026-11-05', parts: ['a'] }]);
  assert(u.a.count === 2 && u.a.last === '2026-11-05' && u.b.count === 1);
});

t('mod: düğünde mini etek ve dekolte yok, topuklu serbest, açık renk geride', () => {
  const ust = it('ust', 'Siyah'), mini = it('alt', 'Siyah', { boy: 'mini', altTur: 'etek' }), midi = it('alt', 'Bordo', { boy: 'midi', altTur: 'etek' });
  const dek = it('ust', 'Bordo', { dekolte: true }), topuk = it('ayak', 'Siyah', { topuk: true });
  const r = L.suggest({ items: [ust, mini, midi, dek, topuk], logs: [], families: {}, today, weather: W(20), mode: 'dugun', seed: 'a' });
  assert(r.length && r.every(o => o.slots.alt.id === midi.id && o.slots.ust.id === ust.id && o.slots.ayak.id === topuk.id));
  assert(L.modeCheck(it('ust', 'Beyaz'), 'dugun', 20).adj < 0);
});

t('mod: tam gün provada spor parçalar öne, dersten sonra provada mini yok', () => {
  const ust = it('ust', 'Gri', { spor: true }), tayt = it('alt', 'Siyah', { spor: true, altTur: 'pantolon' }), etek = it('alt', 'Siyah', { altTur: 'etek', boy: 'midi' });
  const gom = it('ust', 'Beyaz');
  const r = L.suggest({ items: [ust, tayt, etek, gom], logs: [], families: {}, today, weather: W(20), mode: 'tam_prova', seed: 'a' });
  assert(r[0].slots.alt.id === tayt.id && r[0].slots.ust.id === ust.id);
  assert(!L.modeCheck(it('alt', 'Siyah', { boy: 'mini' }), 'ders_prova', 20).ok);
  const r2 = L.suggest({ items: [ust, tayt, etek, gom], logs: [], families: {}, today, weather: W(20), mode: 'okul', seed: 'a' });
  assert(r2[0].slots.alt.id === etek.id);
});

t('mod: kamera önünde desen ve parlaklık uyarısı, düğünde uyarı yok', () => {
  const p = it('ust', 'Beyaz', { desen: 'cizgili', parlak: true }), a = it('alt', 'Siyah');
  const r = L.suggest({ items: [p, a], logs: [], families: {}, today, weather: W(20), mode: 'kamera', seed: 'a' });
  assert(r[0].flags.warns.length === 1 && /dalgalanma/.test(r[0].flags.warns[0].warn) && /parlayabilir/.test(r[0].flags.warns[0].warn));
  const r2 = L.suggest({ items: [p, a], logs: [], families: {}, today, weather: W(20), mode: 'dugun', seed: 'a' });
  assert(r2[0].flags.warns.length === 0);
});

t('öğrenme: kendi kombinim öne çıkar, sevmedim geriye düşer, başka bir şey etkisiz', () => {
  const u1 = it('ust', 'Siyah'), u2 = it('ust', 'Siyah'), a1 = it('alt', 'Siyah'), a2 = it('alt', 'Siyah');
  const items = [u1, u2, a1, a2];
  const logs = [{ date: '2026-10-01', parts: [u2.id, a2.id], slots: { ust: u2.id, alt: a2.id }, kaynak: 'ben' }];
  const learned = L.learn(logs, [], []);
  const r = L.suggest({ items, logs, families: {}, today, weather: W(20), learned, seed: 'q' });
  assert.strictEqual(r[0].key, L.baseKeyIds({ ust: u2.id, alt: a2.id }));
  const learned2 = L.learn(logs, [{ parts: [u2.id, a2.id] }, { parts: [u2.id, a2.id] }], []);
  const r2 = L.suggest({ items, logs, families: {}, today, weather: W(20), learned: learned2, seed: 'q' });
  assert.notStrictEqual(r2[0].key, L.baseKeyIds({ ust: u2.id, alt: a2.id }));
});

t('kumaş: soğukta kalın, sıcakta ince öne çıkar', () => {
  assert(L.modeCheck(it('ust', 'Gri', { kalinlik: 'kalin' }), 'gunluk', 5).adj > 0);
  assert(L.modeCheck(it('ust', 'Gri', { kalinlik: 'kalin' }), 'gunluk', 26).adj < 0);
});

t('çamaşırdaki parça önerilmez', () => {
  const items = [it('ust', 'Beyaz'), it('alt', 'Siyah', { state: 'kirli' }), it('alt', 'Bej')];
  const r = L.suggest({ items, logs: [], families: {}, today, weather: W(20), seed: 'a' });
  assert(r.every(o => o.slots.alt.color === 'Bej'));
});

t('planlama: ileri günde çamaşırdaki parça uyarıyla önerilir, planlanan kombin tekrar edilmez', () => {
  const u = it('ust', 'Beyaz'), a = it('alt', 'Siyah', { state: 'kirli' }), a2 = it('alt', 'Bej');
  const r = L.suggest({ items: [u, a, a2], logs: [], families: {}, today, weather: W(20), allowDirty: true, seed: 'a' });
  const dirty = r.find(o => o.slots.alt.id === a.id);
  assert(dirty && dirty.flags.warns.some(w => /çamaşırda/.test(w.warn)));
  const r2 = L.suggest({ items: [u, a, a2], logs: [], families: {}, today, weather: W(20), allowDirty: true, seed: 'a', extraRecent: [L.baseKeyIds({ ust: u.id, alt: a2.id })] });
  assert(r2.every(o => o.slots.alt.id !== a2.id));
});

t('aksesuar: en fazla üç, türler tekrarlanmaz, altın ve gümüş karışmaz, kemer yalnızca altla', () => {
  const pool = [it('aksesuar', 'Altın', { aksTur: 'kupe', metal: 'altin' }), it('aksesuar', 'Gri', { aksTur: 'kolye', metal: 'gumus' }),
    it('aksesuar', 'Altın', { aksTur: 'kolye', metal: 'altin' }), it('aksesuar', 'Altın', { aksTur: 'kupe', metal: 'altin' }),
    it('aksesuar', 'Siyah', { aksTur: 'saat', metal: 'altin' }), it('aksesuar', 'Siyah', { aksTur: 'kemer' })];
  for (let i = 0; i < 20; i++) {
    const sl = { ust: it('ust', 'Siyah') };
    const ch = L.pickAccessories(sl, pool, 'gunluk', 15, ['Siyah'], 's' + i);
    assert(ch.length <= 3);
    assert.strictEqual(new Set(ch.map(a => a.aksTur)).size, ch.length);
    const metals = new Set(ch.map(a => a.metal).filter(m => m && m !== 'yok'));
    assert(metals.size <= 1);
    assert(!ch.some(a => a.aksTur === 'kemer'));
  }
  const ch2 = L.pickAccessories({ ust: it('ust', 'Siyah') }, pool, 'tam_prova', 15, ['Siyah'], 'x');
  assert(ch2.length === 1 && ch2[0].aksTur === 'saat');
});

t('unutulan parça: seçilen parça kombinde mutlaka yer alır', () => {
  const u = it('ust', 'Siyah'), a = it('alt', 'Siyah'), s1 = it('ayak', 'Siyah'), s2 = it('ayak', 'Kırmızı');
  const r = L.suggest({ items: [u, a, s1, s2], logs: [], families: {}, today, weather: W(15), mustInclude: s2.id, seed: 'a' });
  assert(r.length && r.every(o => o.slots.ayak.id === s2.id));
  const k = it('dis', 'Bej');
  const r2 = L.suggest({ items: [u, a, k], logs: [], families: {}, today, weather: W(20), mustInclude: k.id, seed: 'a' });
  assert(r2.length && r2[0].slots.dis.id === k.id);
});

t('valiz: valize girmiş parçalar tekrar kullanılır', () => {
  const u1 = it('ust', 'Siyah'), u2 = it('ust', 'Siyah'), a1 = it('alt', 'Siyah'), a2 = it('alt', 'Siyah');
  const r = L.suggest({ items: [u1, u2, a1, a2], logs: [], families: {}, today, weather: W(20), preferIds: { [a2.id]: 1 }, seed: 'q' });
  assert.strictEqual(r[0].slots.alt.id, a2.id);
});

t('valiz eşya listesi: kısa ve uzun yolculuk ayrışır, sayılar güne göre', () => {
  const w = { min: 3, max: 12, rain: true };
  const kisa = L.packingList(1, w, 'gunluk', {}), uzun = L.packingList(6, w, 'dugun', { removed: ['parfum'], added: [{ k: 'x', t: 'Takma kirpik' }] });
  const has = (l, k) => l.some(x => x.k === k);
  assert(has(kisa, 'cilt-kisa') && !has(kisa, 'cilt-uzun') && !has(kisa, 'duzlestirici') && !has(kisa, 'camasir-torba'));
  assert(has(uzun, 'cilt-uzun') && !has(uzun, 'cilt-kisa') && has(uzun, 'duzlestirici') && has(uzun, 'camasir-torba') && has(uzun, 'kamera'));
  assert(has(kisa, 'semsiye') && has(kisa, 'bere') && !has(kisa, 'gunes'));
  assert(uzun.find(x => x.k === 'ic').text.includes('7 adet') && !has(uzun, 'parfum') && uzun.some(x => x.own));
});

t('eksik parça: olmayan temel parçayı kombin sayısına göre önerir, olanı önermez', () => {
  const items = [it('ust', 'Bordo'), it('ust', 'Pudra'), it('ust', 'Bej'), it('alt', 'Bordo', { altTur: 'etek' })];
  const g = L.gapAnalysis(items);
  const names = g.map(x => x.item.name);
  assert(names.includes('Siyah pantolon') && g[0].n >= 3);
  assert(!L.gapAnalysis(items.concat([it('alt', 'Siyah', { altTur: 'pantolon' })])).some(x => x.item.name === 'Siyah pantolon'));
});

t('aylık özet: en çok giyilen renk ve geçen ayla fark', () => {
  const b = it('ust', 'Bordo'), s = it('alt', 'Siyah'), bej = it('ust', 'Bej');
  const logs = [
    { date: '2026-11-02', parts: [bej.id, s.id], kaynak: 'oneri' }, { date: '2026-11-03', parts: [bej.id, s.id], kaynak: 'oneri' },
    { date: '2026-12-01', parts: [b.id, s.id], kaynak: 'ben' }, { date: '2026-12-02', parts: [b.id, s.id], kaynak: 'oneri' }, { date: '2026-12-03', parts: [b.id], kaynak: 'ben' }];
  const r = L.monthlySummary(logs, [b, s, bej], '2026-12');
  assert(r.cur.days === 3 && r.cur.own === 2 && r.cur.colors[0].color === 'Bordo');
  assert(r.notes.some(n => /Bordo geçen aya göre arttı/.test(n)) && r.notes.some(n => /Bej geçen aya göre azaldı/.test(n)));
  assert(L.monthlySummary(logs, [b, s, bej], '2026-01').prev.days === 0);
});

console.log('\n' + n + ' test geçti');
