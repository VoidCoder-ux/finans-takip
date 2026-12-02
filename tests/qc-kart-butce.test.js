// Usage: node tests/qc-kart-butce.test.js
// Beş özellik:
//  1) Kart borcu gidişi: her ay karta harcanan − ödenen; art arda büyüyorsa Özet'te uyarı ve "kalan limit ne zaman dolar"
//  2) Bugün hangi kartla: kalan limiti yeten kartlardan bugünkü harcamanın en geç ödeneceği kart
//  3) Harcama anında: bankadan gelen harcama, kategorisinin bütçesi ve güvenle harcanabilir tutar; bildirim için cihazdaki özet
//  4) Tek seferlik harcama: toplamlarda kalır, ortalamaya / tempoya / kategori artışına girmez; işaret yeniden açılışta kalır
//  5) Bir kalemin yıllık maliyeti: son 3 ayın ortalaması (tek seferlikler hariç), yıllık, son 12 ay, yarıya inerse
// Kurmaca veri; sunucu gerekmez.
const http = require('http'), fs = require('fs'), path = require('path');
function loadPlaywright() { try { return require('playwright'); } catch (e) {} try { return require(path.join(require('child_process').execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch (e) { return null; } }
const pw = loadPlaywright();
if (!pw) { console.log('Playwright bulunamadı; test atlandı.'); process.exit(0); }
const R = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((q, s) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = path.join(R, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
let pass = 0, fail = 0;
function eq(label, a, e) { const ok = JSON.stringify(a) === JSON.stringify(e); ok ? pass++ : fail++; console.log((ok ? '✓' : '✗') + ' ' + label + ' => ' + JSON.stringify(a) + (ok ? '' : ' (expected ' + JSON.stringify(e) + ')')); }

const NOW = '2027-10-20T15:00:00', ts = d => new Date(d + 'T10:00:00').getTime();
// A: kesim 5'i (son ödeme 15 Kasım), B: kesim 18'i, yeni kesildi (bugünkü harcama 28 Kasım'da ödenir)
const ACC = [
  { id: 'A', name: 'Kart A', type: 'card', owner: 'shared', balance: -20000, openingBalance: -8000, ts: ts('2027-06-01'), limit: 30000, statementDay: 5, dueOffset: 10, last4: '1111' },
  { id: 'B', name: 'Kart B', type: 'card', owner: 'shared', balance: -5000, openingBalance: -5000, ts: ts('2027-06-01'), limit: 30000, statementDay: 18, dueOffset: 10, last4: '4821' },
  { id: 'zb', name: 'Vadesiz', type: 'bank', owner: 'shared', balance: 50000, openingBalance: 50000, ts: ts('2027-06-01') }];
let n = 0;
const T = (date, amount, category, o) => Object.assign({ id: 't' + (++n), type: 'expense', amount, category, date, note: category, accountId: 'A', userId: 'u_a', ts: 1, balanceApplied: true }, o || {});
const TX = [];
// Temmuz–Eylül: her ay karta 10.000 harcama (3.000 Market + 7.000 Diğer), 6.000 ödeme → borç ayda +4.000
for (const m of ['07', '08', '09']) {
  TX.push(T('2027-' + m + '-10', 3000, 'Market'), T('2027-' + m + '-12', 7000, 'Diğer'), T('2027-' + m + '-20', 6000, 'Transfer', { type: 'income', note: 'Kart ödemesi' }));
}
TX.push(T('2027-09-15', 6000, 'Market', { oneoff: true, note: 'Beyaz eşya' }));          // Eylül'de tek seferlik
TX.push(T('2027-10-05', 1500, 'Market'), T('2027-10-08', 9000, 'Market', { note: 'Buzdolabı' }));   // Ekim: 9.000 sonra tek seferlik işaretlenecek
const S0 = { onboarded: true, users: [{ id: 'u_a', name: 'Deniz', emoji: '🙋', color: '#14b8a6' }], activeUser: 'u_a', lastBackupAt: Date.now() };

srv.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await pw.chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(base);
  await page.evaluate(sd => { localStorage.clear(); localStorage.setItem('ft_setup_shown', String(Date.now())); Object.keys(sd).forEach(k => localStorage.setItem(k, JSON.stringify(sd[k]))); },
    { pf_s: S0, pf_a: ACC, pf_t: TX, pf_sq: [], pf_ru: [], pf_b: { Market: 5000 } });
  await page.reload(); await page.waitForTimeout(300);

  // 1) Kart borcu gidişi
  const tr = await page.evaluate(() => { const t = App.Cards.trend(); return [t.points.map(p => [p.m, p.net]), t.avg, t.growing, t.avail, Math.round(t.monthsToFull * 100) / 100]; });
  eq('ay ay net değişim (harcanan − ödenen), ortalama, büyüyor, kalan limit, kaç ayda dolar', tr, [[['2027-07', 4000], ['2027-08', 4000], ['2027-09', 10000]], 6000, true, 25000, 4.17]);
  await page.evaluate(() => App.UI.nav('ozet')); await page.waitForTimeout(200);
  const oz = await page.evaluate(() => [document.getElementById('ozet-cards').textContent, document.getElementById('ozet-cardbars').textContent]);
  eq('Özet uyarısı: kart borcu büyüyor, kalan limit ne zaman dolar', [/Kart borcunuz büyüyor/.test(oz[0]), /ayda ortalama ₺6\.000,00/.test(oz[0]), /yaklaşık 4 ay içinde dolar/.test(oz[0])], [true, true, true]);
  eq('Kartlarım: gidiş satırı', /Kart borcu ayda ortalama ₺6\.000,00 büyüyor \(Tem \+₺4\.000,00 · Ağu \+₺4\.000,00 · Eyl \+₺10\.000,00\)/.test(oz[1]), true);

  // 2) Bugün hangi kartla
  const ch = await page.evaluate(() => [0, 15000, 26000].map(a => { const c = App.Cards.choose(a); return [c.best ? c.best.id : null, c.map(o => [o.id, o.due, o.days, o.fits])]; }));
  eq('tutarsız: kesimi yeni geçen kart (B) önerilir, ödemesi 28 Kasım (39 gün); A limiti aşmış', ch[0], ['B', [['B', '2027-11-28', 39, true], ['A', '2027-11-15', 26, false]]]);
  eq('15.000: yalnız B\'nin limiti yeter', ch[1][0], 'B');
  eq('26.000: hiçbirinin limiti yetmez, öneri yok', ch[2][0], null);
  eq('Kartlarım: bugün için en uygun kart satırı', /Bugün için en uygun kart: Kart B …4821 · ödemesi 28 Kas/.test(oz[1]), true);
  const modal = await page.evaluate(() => { App.Cards.chooseOpen(); const el = document.getElementById('ccChAmt'); el.value = '15.000'; App.Cards.chooseRun(); const t = document.getElementById('ccChList').textContent; App.UI.closeModal('ccChHolder'); return t; });
  eq('Hangi kart penceresi: öneri, son ödeme, limit yetmez', [/👉 Kart B/.test(modal), /son ödeme 28 Kas/.test(modal), /Kart A.*kalan limit yetmez/.test(modal)], [true, true, true]);

  // 4) Tek seferlik: işaretlenmeden önce Market artışı uyarısı var, işaretlenince yok
  const warnTitles = () => page.evaluate(() => App.Insights.compute('2027-10').warnings.map(w => w.title));
  const before = await warnTitles();
  const id9 = TX.find(t => t.note === 'Buzdolabı').id;
  await page.evaluate(id => { App.Transactions.edit(id); const m = [...document.querySelectorAll('.modal-bd.show')].pop(); m.querySelector('[data-pkey="oneoff"]').value = '1'; m.querySelector('[data-act="ok"]').click(); }, id9);
  await page.waitForTimeout(150);
  const after = await warnTitles();
  eq('işaretsiz: "Market harcaması arttı" uyarısı', before.includes('Market harcaması arttı'), true);
  eq('tek seferlik işaretlenince artış uyarısı yok, bilgi satırı var', [after.includes('Market harcaması arttı'), after.includes('Tek seferlik harcamalar ortalamaya katılmadı')], [false, true]);
  const an = await page.evaluate(() => { const a = App.Insights.compute('2027-10'); return [a.expense, a.avgCategories.Market, a.oneoffTotal]; });
  eq('toplam giderde kalır; Market ortalaması Eylül\'ün tek seferliği olmadan 3.000', an, [10500, 3000, 9000]);
  await page.reload(); await page.waitForTimeout(250);
  eq('işaret yeniden açılışta kalır', await page.evaluate(id => S.txns().find(t => t.id === id).oneoff, id9), true);
  await page.evaluate(() => App.UI.nav('islemler')); await page.waitForTimeout(150);
  eq('işlem listesinde "Tek seferlik" etiketi', await page.evaluate(() => document.querySelectorAll('.tag-chip').length > 0 && [...document.querySelectorAll('.tag-chip')].some(e => /Tek seferlik/.test(e.textContent))), true);

  // 5) Yıllık maliyet
  const yc = await page.evaluate(() => { const r = App.YearCost.compute('Market'); return [r.n, r.avg, r.year, r.last12, r.half, r.halfYear, r.debt, r.debtMonths]; });
  eq('Market: ortalama 3.000 (tek seferlik hariç), yıllık 36.000, son 12 ay 25.500, yarısı 1.500, kart borcu 41.500 → 28 ay', yc, [3, 3000, 36000, 25500, 1500, 18000, 41500, 28]);
  const ycHtml = await page.evaluate(() => { App.YearCost.open('Market'); const t = document.getElementById('ycOut').textContent; App.UI.closeModal('ycHolder'); return t; });
  eq('yıllık maliyet penceresi', [/Yılda ₺36\.000,00/.test(ycHtml), /Yarıya inerse ayda ₺1\.500,00, yılda ₺18\.000,00/.test(ycHtml), /yaklaşık 28 ayda/.test(ycHtml)], [true, true, true]);

  // 3) Harcama anında: bankadan gelen harcama + bütçe + güvenle harcanabilir
  const sn = await page.evaluate(() => {
    const res = App.BankSms.ingest([{ id: 77, text: '4821 ile biten kartinizla 20.10.2027 tarihinde MIGROS isyerinde 245,90 TL harcama yapilmistir.', label: 'abcdefgh_u_a', receivedAt: Date.now() }]);
    return App.BankSms.spendNote(res);
  });
  eq('harcama notu: işyeri, tutar, kategori, bütçe durumu, güvenle harcanabilir', [/^Migros ₺245,90 → Market \(bütçe ₺5\.745,90 aşıldı\)/.test(sn), /güvenle harcanabilir: /.test(sn)], [true, true]);
  const snap = await page.evaluate(() => App.Push.spendSnap());
  eq('bildirim özeti (cihazda): güvenle harcanabilir ve bütçe satırı', [/güvenle harcanabilir: /.test(snap.safe), snap.lines], [true, ['Market: ₺5.745,90 aşıldı']]);
  eq('hareket bildirimi için cihazdaki özet: işyeri → [kategori, uygulamadaki adı], aylık bütçe kalanı', await page.evaluate(() => { const s = App.Push.spendSnap(); return [s.shops.migros, s.shops.buzdolabi, s.left]; }), [['Market', 'Migros'], ['Market', 'Buzdolabı'], { Market: -5745.9 }]);
  eq('gelir ya da aktarım için harcama notu yok', await page.evaluate(() => App.BankSms.spendNote(App.BankSms.ingest([{ id: 78, text: 'Hesabiniza 20.10.2027 tarihinde 45.000,00 TL MAAS ODEMESI yatirilmistir. Ziraat', label: 'abcdefgh_u_a', receivedAt: Date.now() }]))), '');

  // 6) Gerçek verideki durum: kartlar ayın 13'ünde eklendi, eklenmeden önceki ekstre satırları içeri aktarıldı (preOpen; önceki aylar yalnız
  //    bunlardan oluşuyor). İlk ay eksik, ilk tam ay (Ekim) borç azaldı → "büyüyor" alarmı yok; eksik aylar ortalamaya katılmaz
  {
    const c13 = new Date('2027-08-13T10:00:00').getTime();
    const ACC6 = [{ id: 'K', name: 'Kart K', type: 'card', owner: 'shared', balance: -30000, openingBalance: -30000, ts: c13, limit: 40000, statementDay: 5, dueOffset: 10, last4: '2222' },
      { id: 'zb', name: 'Vadesiz', type: 'bank', owner: 'shared', balance: 20000, openingBalance: 20000, ts: c13 }];
    let k = 0; const P = (date, amount, category, o) => Object.assign({ id: 'p' + (++k), type: 'expense', amount, category, date, note: category, accountId: 'K', userId: 'u_a', ts: 1, balanceApplied: true }, o || {});
    const TX6 = [P('2027-07-10', 4000, 'Market', { preOpen: true, src: 'import' }), P('2027-07-20', 9000, 'Ulaşım', { preOpen: true, src: 'import' }),   // Temmuz: yalnız ekstre satırı
      P('2027-08-03', 20000, 'Ulaşım', { preOpen: true, src: 'import' }), P('2027-08-20', 3000, 'Market'), P('2027-08-25', 22000, 'Kira', { accountId: 'zb' }),
      P('2027-09-10', 3000, 'Market'), P('2027-09-15', 22000, 'Kira', { accountId: 'zb' }), P('2027-09-20', 9000, 'Transfer', { type: 'income', note: 'Kart ödemesi' }),
      P('2027-10-05', 2000, 'Market'), P('2027-10-15', 22000, 'Kira', { accountId: 'zb' })];
    await page.evaluate(sd => { localStorage.clear(); localStorage.setItem('ft_setup_shown', String(Date.now())); Object.keys(sd).forEach(k => localStorage.setItem(k, JSON.stringify(sd[k]))); },
      { pf_s: S0, pf_a: ACC6, pf_t: TX6, pf_sq: [], pf_ru: [], pf_b: {} });
    await page.reload(); await page.waitForTimeout(300);
    const t6 = await page.evaluate(() => { const t = App.Cards.trend(); return [t.points.map(p => [p.m, p.net]), t.growing, t.shrinking, t.current.net]; });
    eq('eklendiği ay (Ağustos, eksik) ve eklenmeden önceki satırlar sayılmaz; tek tam ay (Eylül −6.000) alarm vermez', t6, [[['2027-09', -6000]], false, false, 2000]);
    const tl = await page.evaluate(() => { App.UI.nav('ozet'); return [document.getElementById('ozet-cards').textContent, document.getElementById('ozet-cardbars').textContent]; });
    eq('Özet: büyüyor uyarısı yok; gidiş satırı "bu ay ₺2.000,00 arttı"', [/Kart borcunuz büyüyor/.test(tl[0]), /Kart borcu bu ay ₺2\.000,00 arttı/.test(tl[1])], [false, true]);
    eq('yalnız ekstre satırından oluşan ay takip edilmemiş sayılır', await page.evaluate(() => ['2027-07', '2027-08', '2027-09'].map(m => App.Transactions.tracked(m))), [false, true, true]);
    const a6 = await page.evaluate(() => { const a = App.Insights.compute('2027-10'); return [a.histMonths, a.avgCategories.Kira, a.warnings.some(w => w.title === 'Kira harcaması arttı')]; });
    eq('Temmuz ortalamaya girmez: Kira ortalaması 22.000, "Kira arttı" uyarısı yok', a6, [2, 22000, false]);
    eq('yıllık maliyet: Kira yılda 264.000 (eksik ay katılmaz)', await page.evaluate(() => { const r = App.YearCost.compute('Kira'); return [r.n, r.year]; }), [2, 264000]);
  }
  // 7) Ay Kontrolü "kendi adınıza giden para": bankanın yazdığı karşı tarafta üyenin adı; kullanıcının nota yazdığı "Ece gözlük" sayılmaz
  {
    const U7 = [{ id: 'u_a', name: 'Deniz', emoji: '🙋', color: '#14b8a6' }, { id: 'u_c', name: 'Ece Yılmaz', emoji: '🧒', color: '#f59e0b' }];
    const X = (id, note, src, amount) => ({ id, type: 'expense', amount: amount || 12500, category: 'Sağlık', date: '2027-09-' + (10 + id.length), note, accountId: 'zb', userId: 'u_a', ts: 1, balanceApplied: true, src });
    await page.evaluate(sd => { localStorage.clear(); localStorage.setItem('ft_setup_shown', String(Date.now())); Object.keys(sd).forEach(k => localStorage.setItem(k, JSON.stringify(sd[k]))); },
      { pf_s: Object.assign({}, S0, { users: U7 }), pf_a: [{ id: 'zb', name: 'Vadesiz', type: 'bank', owner: 'shared', balance: 9000, openingBalance: 9000, ts: 1 }], pf_sq: [], pf_ru: [], pf_b: {},
        pf_t: [X('o1', 'Giden havale/EFT Ece gözlük', 'sms'), X('o22', 'Giden para: Ece Yılmaz', 'sms', 5000), X('o333', 'PARA GÖNDER GİDEN FAST - ECE YILMAZ', 'import', 3000)] });
    await page.reload(); await page.waitForTimeout(250);
    eq('Ay Kontrolü: yalnız bankanın yazdığı karşı taraf sayılır', await page.evaluate(() => App.MonthCheck.issues('2027-09').filter(i => /^own:/.test(i.id)).map(i => i.id).sort()), ['own:o22', 'own:o333']);
  }

  eq('sayfa hatası yok', errors, []);
  await browser.close(); srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
});
