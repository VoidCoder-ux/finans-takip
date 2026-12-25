// Usage: node tests/qc-guven.test.js
//  1) Güvenle harcanabilir: maaştan hemen sonraki ödemeler (kart ekstresi) maaşı aşıyorsa tutar ona göre azalır
//  2) Onay kutusunun yazısına dokununca kendi kutusu değişir
//  3) Kısa banka bildirimleri ("… firmasından 752,50 TL işlem yapıldı") harcama sayılır
//  4) Bankanın mesajda yazdığı kalan limitle karşılaştırma: eksik harcama uyarısı, ne zaman oluştuğu, farkı kapatma yolları
//  5) Hata kaydı: beklenmeyen hata bu cihazda tutulur, uzun numaralar silinir, kopyalanıp temizlenebilir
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
const ts = d => new Date(d).getTime(), T0 = ts('2027-01-01T10:00:00');
const S0 = o => Object.assign({ onboarded: true, users: [{ id: 'u_a', name: 'Deniz', emoji: '🙋', color: '#14b8a6' }], activeUser: 'u_a', lastBackupAt: ts('2027-10-19T10:00:00') }, o || {});
const rec = (id, type, amount, day, note) => ({ id, type, amount, category: type === 'income' ? 'Maaş' : 'Kira', day, note, accountId: 'v', userId: '', active: true, autoLog: false, autoFrom: '', autoDone: '', ts: 1 });

srv.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await pw.chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); page.on('pageerror', e => { if (!/deneme hatası/.test(e.message)) errors.push(e.message); });
  await page.goto(base);
  const load = async (now, sd) => { await page.clock.setFixedTime(new Date(now)); await page.evaluate(sd => { localStorage.clear(); localStorage.setItem('ft_setup_shown', '1'); Object.keys(sd).forEach(k => localStorage.setItem(k, JSON.stringify(sd[k]))); }, sd); await page.reload(); await page.waitForTimeout(250); };

  // 1) Bugün 30 Kasım: hesapta 13.000; 1'inde 33.000 maaş, 6'sında 17.500 ve 9'unda 36.000 kart ekstresi, 10'unda 59.000 maaş, 15'inde kira 22.000
  const V = b => ({ id: 'v', name: 'Vadesiz', type: 'bank', owner: 'shared', balance: b, openingBalance: b, ts: T0 });
  const K = (id, name, bal, cut, off) => ({ id, name, type: 'card', owner: 'shared', balance: bal, openingBalance: bal, ts: T0, limit: 60000, statementDay: cut, dueOffset: off });
  const REC = [rec('m1', 'income', 33000, 1, 'Maaş 1'), rec('m2', 'income', 59000, 10, 'Maaş 2'), rec('k', 'expense', 22000, 15, 'Kira')];
  const safe = () => page.evaluate(() => { const s = App.Payday.safe(); App.UI.nav('ozet'); return [s.amount, s.until, s.after && s.after.date, s.after && s.after.kept, App.Payday.safeText(s), document.querySelector('.pd-safe small').textContent]; });
  await load('2027-11-30T10:00:00', { pf_s: S0(), pf_a: [V(13000), K('a', 'Kart A', -36000, 28, 11), K('b', 'Kart B', -17500, 26, 10)], pf_t: [], pf_r: REC, pf_sq: [] });
  let s = await safe();
  eq('maaştan sonraki ekstreye yetmiyor: 13.000 değil −7.500', s.slice(0, 5), [-7500, '2027-12-01', '2027-12-09', 20500, 'Güvenle harcanabilir para yok: 09 Aralık 2027 ödemesine ₺7.500,00 eksik']);
  eq('Özet hangi ödemeye yetmediğini yazar', /09 Aralık 2027 tarihindeki ödemeye \(💳 Kart A ekstresi\) maaşla birlikte yetmiyor/.test(s[5]), true);
  await load('2027-11-30T10:00:00', { pf_s: S0(), pf_a: [V(25000), K('a', 'Kart A', -36000, 28, 11), K('b', 'Kart B', -17500, 26, 10)], pf_t: [], pf_r: REC, pf_sq: [] });
  s = await safe();
  eq('kısmen yetiyor: 25.000\'in 20.500\'ü sonraki ödemeye ayrılır', [s[0], s[3], s[4], /09 Aralık 2027 ödemesi \(💳 Kart A ekstresi\) için ₺20\.500,00 ayrıldı/.test(s[5])], [4500, 20500, 'Maaşa kadar güvenle harcanabilir: ₺4.500,00', true]);
  await load('2027-11-30T10:00:00', { pf_s: S0(), pf_a: [V(13000), K('a', 'Kart A', -5000, 28, 11)], pf_t: [], pf_r: REC, pf_sq: [] });
  s = await safe();
  eq('maaş sonraki ödemeleri karşılıyorsa tutar değişmez', s.slice(0, 5), [13000, '2027-12-01', null, null, 'Maaşa kadar güvenle harcanabilir: ₺13.000,00']);

  // 2) Onay kutusunun yazısı
  const tap = async (pg, id) => { await page.evaluate(p => { document.getElementById('toasts').innerHTML = ''; App.UI.nav(p); }, pg); await page.waitForTimeout(120); const l = page.locator('label:has(#' + id + ') span').first(); await l.scrollIntoViewIfNeeded(); await l.tap(); return page.evaluate(i => document.getElementById(i).checked, id); };
  eq('yazıya dokununca kendi kutusu işaretlenir', [await tap('butce', 'bCarry'), await tap('tekrarlayan', 'recIsSub'), await tap('tekrarlayan', 'recAuto'), await tap('aile', 'userKid'), await tap('istatistikler', 'cmpYoY')], [true, true, true, true, true]);
  eq('hiçbir etiket içindeki alandan başkasına bağlı değil', await page.evaluate(() => [...document.querySelectorAll('label')].filter(l => { const o = l.querySelector('input,select,textarea'); return o && l.control !== o; }).length), 0);

  // 3) Kısa bildirimler
  const P = t => page.evaluate(t => { const p = App.BankSms.parse(t, Date.now()); return [p.kind, p.amount, p.merchant]; }, t);
  eq('"… firmasından … TL işlem yapıldı"', await P('BIM BIM-T101-MERKEZ firmasından 752,50 TL işlem yapıldı.'), ['expense', 752.5, 'BIM BIM-T101-MERKEZ']);
  eq('"… işyerinden … TL ödeme alındı"', await P('APPLE.COM/BILL işyerinden 99,99 TL ödeme alındı.'), ['expense', 99.99, 'APPLE.COM/BILL']);
  eq('"… işyerine … TL ödeme yaptınız"', await P('QR ile KOSE BUFE işyerine 85,00 TL ödeme yaptınız.'), ['expense', 85, 'KOSE BUFE']);
  eq('abonelik: ad "için"den önce', await P('SPOTIFY için 59,99 TL tutarında ödemeniz alındı.'), ['expense', 59.99, 'SPOTIFY']);
  eq('iade yine gelir', (await P('APPLE.COM/BILL işyerinden 99,99 TL iade edildi.'))[0], 'income');

  // 4) Kalan limit
  eq('limit okuma: Yapı Kredi, Akbank SMS, Akbank e-posta; para birimsiz sayı ve bakiye alınmaz', await page.evaluate(() => ['Kullanilabilir limit : 2.857,69 TL Tarih:28.11.2026', 'yapilmistir.KalanLimit:3,912.40 TL', '5,930.56 TL limitiniz kalmıştır.', 'Kullanılabilir limitinizi 5 katına çıkarın', 'Kalan bakiye 3.250,10 TL'].map(t => App.BankSms.bankLimit(t))), [2857.69, 3912.4, 5930.56, null, null]);
  const C = o => Object.assign({ id: 'c', name: 'Kart C', type: 'card', owner: 'shared', balance: -20000, openingBalance: -20000, ts: T0, limit: 35000, statementDay: 5, dueOffset: 10, last4: '3141' }, o || {});
  const sms = (shop, amt, lim) => '3141 ile biten kartinizla ' + shop + ' firmasindan ' + amt + ' TL islem yapilmistir.' + (lim ? ' Kullanilabilir limit : ' + lim + ' TL' : '');
  let mid = 0; const ingest = l => page.evaluate(l => { App.BankSms.ingest(l); }, l.map(([at, text, label]) => ({ id: ++mid, text, label: label || 'abcdefgh_u_a', receivedAt: ts(at) })));
  const gap = () => page.evaluate(() => { const g = App.Cards.limitGap('c'), d = x => x ? new Date(x).toLocaleDateString('sv') : 0; return g && [g.bank, g.app, g.gap, g.sure, d(g.from), d(g.to), App.Cards.limitGaps().length]; });
  await load('2027-10-20T18:00:00', { pf_s: S0(), pf_a: [V(9000), C()], pf_t: [], pf_sq: [] });
  await ingest([['2027-10-18T10:00:00', sms('MIGROS', '300,00', '14.700,00')]]);
  eq('ilk mesaj tutuyor: fark 0, uyarı yok', await gap(), [14700, 14700, 0, true, 0, '2027-10-18', 0]);
  await ingest([['2027-10-20T12:00:00', sms('SHELL', '100,00', '14.350,00')]]);
  eq('tek mesajlık yeni fark hemen uyarı olmaz (mesajlar sırasız gelebilir)', await gap(), [14350, 14600, 250, false, '2027-10-18', '2027-10-20', 0]);
  await ingest([['2027-10-20T17:00:00', sms('BIM', '50,00', '14.300,00')]]);
  eq('ikinci mesaj da aynı farkı veriyor: uyarı, oluştuğu aralık', await gap(), [14300, 14550, 250, true, '2027-10-18', '2027-10-20', 1]);
  const oz = await page.evaluate(() => { App.UI.nav('ozet'); return document.getElementById('ozet-cards').textContent; });
  eq('Özet: eksik harcama, tutar ve tarih aralığı', [/Bankayla ₺250,00 fark var/.test(oz), /yaklaşık ₺250,00 harcama eksik görünüyor/.test(oz), /18 Ekim 2027 – 20 Ekim 2027 arasında oluştu/.test(oz)], [true, true, true]);
  await page.reload(); await page.waitForTimeout(250);
  eq('yeniden açılınca bilgi kalır', (await gap()).slice(0, 4), [14300, 14550, 250, true]);
  eq('Hareketlere Bak: hesap ve tarih aralığı süzülür', await page.evaluate(() => { App.Cards.limitTxns('c'); return ['fAcc', 'fFrom', 'fTo'].map(i => document.getElementById(i).value); }), ['c', '2027-10-18', '2027-10-20']);
  // Eksik harcama sonradan elle eklenince fark kapanır
  await page.evaluate(() => { App.Transactions.addExpense({ amount: 250, category: 'Giyim', date: '2027-10-19', note: 'Mont', accountId: 'c' }); });
  eq('eksik harcama bulunup eklenince fark kapanır', (await gap()).slice(2), [0, true, 0, '2027-10-18', 0]);
  await page.evaluate(() => { const t = S.txns().find(x => x.note === 'Mont'); App.Transactions.remove(t.id); const m = [...document.querySelectorAll('.modal-bd.show [data-act="ok"]')].pop(); if (m) m.click(); });
  const fix = how => page.evaluate(how => { App.Cards.limitFix('c'); const m = [...document.querySelectorAll('.modal-bd.show')].pop(); m.querySelector('[data-pkey="how"]').value = how; m.querySelector('[data-act="ok"]').click(); const a = App.Accounts.get('c'), g = App.Cards.limitGap('c'); return [g.gap, a.balance, a.limit, S.txns().filter(t => /Banka farkı/.test(t.note)).map(t => [t.amount, t.date, t.category])]; }, how);
  const snap = await page.evaluate(() => Object.fromEntries(['pf_a', 'pf_t'].map(k => [k, JSON.parse(localStorage.getItem(k))])));
  const again = () => load('2027-10-20T18:00:00', Object.assign({ pf_s: S0(), pf_sq: [] }, snap));
  await again(); eq('farkı kapat: eksik harcama gider yazılır', await fix('exp'), [0, -20700, 35000, [[250, '2027-10-20', 'Diğer']]]);
  await again(); eq('farkı kapat: yalnız borç eşitlenir, gider yazılmaz', await fix('bal'), [0, -20700, 35000, []]);
  await again(); eq('farkı kapat: limit yanlışsa limit düzelir', await fix('lim'), [0, -20450, 34750, []]);
  await again(); await page.evaluate(() => App.Cards.limitHide('c'));
  eq('Gizle: aynı fark yeniden gösterilmez', await page.evaluate(() => App.Cards.limitGaps().length), 0);
  await ingest([['2027-10-20T17:30:00', sms('KAFE', '10,00', '13.990,00')], ['2027-10-20T17:40:00', sms('KAFE', '10,00', '13.980,00')]]);
  eq('fark büyürse yeniden gösterilir', (await gap()).slice(2, 4).concat((await gap())[6]), [550, true, 1]);
  // Sıra ve kanal: bildirim önce, SMS birkaç saniye sonra; limit yazan eski mesaj, sonradan gelen limitsiz mesajla karışmaz
  await load('2027-10-20T18:00:00', { pf_s: S0(), pf_a: [V(9000), C()], pf_t: [], pf_sq: [] });
  await ingest([['2027-10-19T10:00:20', sms('MIGROS', '300,00'), 'bildirim_u_a'], ['2027-10-19T10:00:05', sms('MIGROS', '300,00', '14.700,00')], ['2027-10-19T15:00:00', sms('SHELL', '500,00'), 'bildirim_u_a']]);
  eq('aynı harcamanın iki mesajı ve sonraki harcama yanlış fark üretmez', [(await gap()).slice(0, 3), await page.evaluate(() => S.txns().length)], [[14700, 14700, 0], 2]);
  // Taksitli alışveriş: banka tamamını limitten düşer
  await ingest([['2027-10-19T16:00:00', '3141 ile biten kartinizla TEKNOSA isyerinde 3.000,00 TL tutarinda 3 taksitli alisveris yapilmistir. Kullanilabilir limit : 11.200,00 TL']]);
  eq('taksitli alışverişin tamamı limitten düşer: fark 0', (await gap()).slice(0, 3), [11200, 11200, 0]);
  // Ortak limit: iki kartın mesajı aynı ana kartta toplanır; Akbank e-postası (gönderildiği dakika)
  await load('2027-10-20T18:00:00', { pf_s: S0(), pf_a: [V(9000), C({ name: 'Akbank Axess A', limit: 25000, balance: -10000, openingBalance: -10000 }), C({ id: 'c2', name: 'Akbank Axess B', last4: '5926', limit: 0, limitWith: 'c', balance: -4000, openingBalance: -4000 })], pf_t: [], pf_sq: [] });
  await ingest([['2027-10-18T10:05:00', 'AKBANK HABERCİ\nKredi kartı harcamanız\n5926 ile biten Axess Asıl, 967.88 TL tutarında BENZIN ISTASYONU harcaması temassız olarak yapılmıştır. 4,912.12 TL limitiniz kalmıştır.\nE-posta tarihi: 18.10.2027 10:01', 'gmailbox_u_a']]);
  eq('ortak limit + e-posta: ana kartta tek karşılaştırma, 5.120 TL eksik', [(await gap()).slice(0, 4), await page.evaluate(() => [App.Accounts.get('c').bl.length, !!App.Accounts.get('c2').bl])], [[4912.12, 10032.12, 5120, true], [1, false]]);
  // Reklam ve bilgi mesajındaki limit alınmaz; limiti girilmemiş kartta karşılaştırma yok
  await ingest([['2027-10-20T10:00:00', '3141 ile biten kartinizin limiti artirildi! Kullanilabilir limit: 99.000,00 TL. Kampanya icin tikla']]);
  eq('reklamdaki limit alınmaz', (await gap())[0], 4912.12);
  // Güncellemeden önceki kayıtlar: saklanan mesajlardan en yenisi başlangıç olur
  await load('2027-10-20T18:00:00', { pf_s: S0(), pf_a: [V(9000), C({ balance: -20400, openingBalance: -20000 })], pf_sq: [], pf_t: [['e1', '2027-10-15', 300, '14.000,00', '09:10'], ['e2', '2027-10-16', 100, '13.880,00', '12:30']].map(([id, date, amount, l, h]) => ({ id, type: 'expense', amount, category: 'Market', date, note: 'Migros', accountId: 'c', userId: 'u_a', ts: ts(date + 'T' + h + ':30'), balanceApplied: true, src: 'sms', raw: '3141 ile biten kartinizla MIGROS firmasindan ' + amount + ',00 TL islem yapilmistir. Kullanilabilir limit : ' + l + ' TL Tarih:16.10.2027 Saat:' + h })) });
  eq('eski kayıtların saklanan mesajından ilk karşılaştırma', (await gap()).slice(0, 4), [13880, 14600, 720, true]);

  // 5) Hata kaydı
  // Hata, düğmeye basınca sayfanın kendi betiğinden atılır (iki kez), bir de yakalanmamış söz (promise) hatası
  await page.evaluate(() => { localStorage.removeItem('ft_errlog'); const b = document.createElement('button'); b.setAttribute('onclick', "throw new Error('deneme hatası TR12 3456 7890 1234 5678 9012 34')"); document.body.appendChild(b); b.click(); b.click(); b.remove(); Promise.reject(new Error('deneme hatası söz')); });
  await page.waitForTimeout(150);
  const log = await page.evaluate(() => { App.UI.nav('ayarlar'); App.Settings.render(); return [App.ErrLog.list().map(x => [x.k, x.m.replace('Uncaught Error: ', ''), x.n]).sort(), /2 farklı hata kayıtlı/.test(document.getElementById('setErrCard').textContent), /sürüm: \d/.test(App.ErrLog.text()), /3456/.test(App.ErrLog.text())]; });
  eq('hata bir satır, sayısıyla; uzun numara silinir; Ayarlar\'da görünür', log, [[['hata', 'deneme hatası TR#', 2], ['işlem', 'deneme hatası söz', 1]], true, true, false]);
  await page.evaluate(() => { App.ErrLog.open(); }); eq('Göster penceresi', await page.evaluate(() => document.querySelectorAll('#errLogHolder .sms-q-item').length), 2);
  await page.evaluate(() => { App.UI.closeModal('errLogHolder'); App.ErrLog.clear(); });
  eq('Temizle', await page.evaluate(() => [App.ErrLog.list().length, /Kayıtlı hata yok/.test(document.getElementById('setErrCard').textContent)]), [0, true]);

  eq('sayfa hatası yok', errors, []);
  await browser.close(); srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
});
