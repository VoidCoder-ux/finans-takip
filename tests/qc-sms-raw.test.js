// Usage: node tests/qc-sms-raw.test.js
// Banka mesajının kayıtla saklanması ve yeniden okunması:
//  1) Bankadan gelen kayıt mesajın metnini (raw), uygulamanın verdiği kategoriyi (cat0) ve hesap tahmini işaretini (accGuess) taşır;
//     bunlar uygulama yeniden açılınca kaybolmaz (accGuess kaybolursa SMS + bildirim ikili kaydı yeniden açılışta tanınmaz).
//  2) Düzenleme penceresinde bankanın mesajı görünür.
//  3) Yeniden okuma: genel notlu ("Kart harcaması") kayıt, saklanan mesajdan işyeri adını alır; kategori yalnız kullanıcı
//     değiştirmediyse güncellenir; elle yazılmış not ve kategoriye dokunulmaz; bir kez çalışır.
//  4) Harcama grubu ("BENZIN ISTASYONU") "Benzin istasyonu" yazılır ("Benzın ıstasyonu" değil); işyeri adı olmayan kayıtta
//     kategori değişince grup için kural önerilir.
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

const NOW = '2027-10-20T15:00:00', RECV = new Date(NOW).getTime();
const ACC = [{ id: 'ac', name: 'Akbank Axess', type: 'card', owner: 'shared', balance: 0, openingBalance: 0, ts: 1, last4: '4821', limit: 30000 },
  { id: 'zb', name: 'Ziraat Vadesiz', type: 'bank', owner: 'shared', balance: 5000, openingBalance: 5000, ts: 1 }];
const S0 = extra => Object.assign({ onboarded: true, users: [{ id: 'u_a', name: 'Deniz', emoji: '🙋', color: '#14b8a6' }], activeUser: 'u_a', lastBackupAt: Date.now() }, extra || {});
const MIG = '4821 ile biten kartinizla 18.10.2027 tarihinde MIGROS TICARET isyerinde 245,90 TL harcama yapilmistir.';
const T = (id, o) => Object.assign({ id, type: 'expense', amount: 245.9, date: '2027-10-18', accountId: 'ac', userId: 'u_a', ts: RECV - 2 * 864e5, balanceApplied: true, src: 'sms' }, o);

srv.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await pw.chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(base);
  const load = async sd => { await page.evaluate(sd => { localStorage.clear(); localStorage.setItem('ft_setup_shown', String(Date.now())); Object.keys(sd).forEach(k => localStorage.setItem(k, JSON.stringify(sd[k]))); }, sd); await page.reload(); await page.waitForTimeout(250); };
  const txn = id => page.evaluate(id => { const t = S.txns().find(x => x.id === id); return t && { note: t.note, cat: t.category, cat0: t.cat0, raw: t.raw, accGuess: t.accGuess }; }, id);

  // 1) raw, cat0, accGuess yeniden açılışta kalır
  {
    await load({ pf_s: S0({ smsDefaults: { u_a: 'zb' } }), pf_a: ACC, pf_t: [], pf_sq: [], pf_ru: [] });
    await page.evaluate(m => App.BankSms.ingest([{ id: 1, text: m, label: 'abcdefgh_u_a', receivedAt: Date.now() }, { id: 2, text: 'BIM BIRLESIK MAGAZALAR isyerinde 99,00 TL harcama yapildi.', label: 'bildirim_u_a', receivedAt: Date.now() }]), MIG);
    const ids = await page.evaluate(() => S.txns().map(t => t.id));
    const before = await Promise.all(ids.map(txn));
    eq('kayıt mesajın metnini ve uygulamanın kategorisini taşır', [before.some(b => b.raw === MIG.replace(/\s+/g, ' ')), before.map(b => b.cat0).sort()], [true, ['Market', 'Market']]);
    eq('bildirimde hesap yoktu: varsayılan hesaba tahmin işareti', before.map(b => b.accGuess || '').sort(), ['', 'zb']);
    await page.reload(); await page.waitForTimeout(250);
    eq('uygulama yeniden açılınca hepsi kalır', await Promise.all(ids.map(txn)), before);
    // 2) Düzenleme penceresinde bankanın mesajı
    const shown = await page.evaluate(id => { App.Transactions.edit(id); const m = [...document.querySelectorAll('.modal-bd.show')].pop(); const s = m.querySelector('.modal-title').nextElementSibling.textContent; m.querySelector('[data-act="cancel"]').click(); return s; }, ids.find((id, i) => before[i].raw === MIG.replace(/\s+/g, ' ')));
    eq('düzenlemede bankanın mesajı görünür', /^Bankanın SMS'i: 4821 ile biten kartinizla .*MIGROS TICARET/.test(shown), true);
    const manual = await page.evaluate(() => { const id = 'mn1'; const tx = S.txns(); tx.push({ id, type: 'expense', amount: 10, category: 'Market', date: '2027-10-19', note: 'Ekmek', accountId: 'zb', userId: 'u_a', ts: 1, balanceApplied: true }); S.saveTxns(tx); App.Transactions.edit(id); const m = [...document.querySelectorAll('.modal-bd.show')].pop(); const first = m.querySelector('.modal-title').nextElementSibling; const r = first.classList.contains('f'); m.querySelector('[data-act="cancel"]').click(); return r; });
    eq('elle girilen kayıtta mesaj kutusu yok', manual, true);
  }

  // 3) Yeniden okuma
  {
    await load({ pf_s: S0(), pf_a: ACC, pf_ru: [], pf_sq: [], pf_t: [
      T('r1', { note: 'Kart harcaması', category: 'Diğer', cat0: 'Diğer', raw: MIG }),
      T('r2', { note: 'Akbank kart harcaması', category: 'Eğlence', cat0: 'Diğer', raw: MIG }),
      T('r3', { note: 'Market alışverişi', category: 'Diğer', cat0: 'Diğer', raw: MIG }),
      T('r4', { note: 'Kart harcaması', category: 'Diğer', cat0: 'Diğer' }),
      T('r5', { note: 'Kart harcaması', category: 'Diğer', cat0: 'Diğer', raw: 'Kartinizla 50,00 TL harcama yapildi.' })] });
    const r = await Promise.all(['r1', 'r2', 'r3', 'r4', 'r5'].map(id => txn(id).then(t => [t.note, t.cat])));
    eq('genel not işyeri adını alır; kategori kullanıcı değiştirmediyse düzelir', r[0], ['Migros', 'Market']);
    eq('kullanıcının seçtiği kategori korunur, not düzelir', r[1], ['Migros', 'Eğlence']);
    eq('elle yazılmış nota dokunulmaz', r[2], ['Market alışverişi', 'Market']);
    eq('mesajı saklanmamış (eski) kayıt aynen kalır', r[3], ['Kart harcaması', 'Diğer']);
    eq('mesajda işyeri yoksa aynen kalır', r[4], ['Kart harcaması', 'Diğer']);
    eq('bir kez çalışır', await page.evaluate(() => { const tx = S.txns(); tx.find(t => t.id === 'r4').raw = '4821 ile biten kartinizla SHELL isyerinde 245,90 TL harcama yapilmistir.'; S.saveTxns(tx); return App.BankSms.reread(); }), 0);
  }

  // 4) Harcama grubu yazımı ve gruptan kural önerisi
  {
    await load({ pf_s: S0(), pf_a: ACC, pf_t: [], pf_sq: [], pf_ru: [] });
    await page.evaluate(() => App.BankSms.ingest([{ id: 7, text: '4821 ile biten Axess kartinizla 967,88 TL tutarinda BENZIN ISTASYONU harcamasi yapilmistir.', label: 'gmailbox_u_a', receivedAt: Date.now() },
      { id: 8, text: '4821 ile biten Axess kartinizla 1.250,00 TL tutarinda ELEKTRONIK ESYA harcamasi yapilmistir.', label: 'gmailbox_u_a', receivedAt: Date.now() }]));
    const tx = await page.evaluate(() => S.txns().map(t => [t.note, t.category]).sort());
    eq('grup Türkçe harf hatası olmadan yazılır', tx, [['Akbank kart harcaması · Benzin istasyonu', 'Ulaşım'], ['Akbank kart harcaması · Elektronik esya', 'Diğer']]);
    const id = await page.evaluate(() => S.txns().find(t => /Elektronik/.test(t.note)).id);
    await page.evaluate(id => { App.Transactions.edit(id); const m = [...document.querySelectorAll('.modal-bd.show')].pop(); m.querySelector('[data-pkey="category"]').value = 'Ev ve Bakım'; m.querySelector('[data-act="ok"]').click(); }, id);
    await page.waitForTimeout(200);
    const q = await page.evaluate(() => { const m = [...document.querySelectorAll('.app-dialog-holder .modal-bd.show')].pop(); return m ? m.querySelector('.modal-title').textContent : null; });
    eq('işyeri adı yok ama grup var: grup için kural önerilir', q, 'Bundan sonra da Ev ve Bakım olsun mu?');
    await page.evaluate(() => [...document.querySelectorAll('.app-dialog-holder .modal-bd.show')].pop().querySelector('[data-act="ok"]').click()); await page.waitForTimeout(150);
    await page.evaluate(() => App.BankSms.ingest([{ id: 9, text: '4821 ile biten Axess kartinizla 300,00 TL tutarinda ELEKTRONIK ESYA harcamasi yapilmistir.', label: 'abcdefgh_u_a', receivedAt: Date.now() }]));
    eq('aynı gruptan sonraki harcama doğrudan Ev ve Bakım', await page.evaluate(() => [S.rules().map(r => r.value), S.txns().find(t => t.amount === 300).category]), [['Elektronik esya'], 'Ev ve Bakım']);
  }

  // 5) Gerçek Akbank e-postası ve Yapı Kredi SMS'i; grup biçimleri; e-postadaki genel kayıt SMS'teki işyeri adıyla zenginleşir
  {
    const ACC5 = [{ id: 'ag', name: 'Akbank Axess Gold', type: 'card', owner: 'shared', balance: 0, openingBalance: 0, ts: 1, last4: '1483', limit: 30000 },
      { id: 'wp', name: 'World Platinum', type: 'card', owner: 'shared', balance: 0, openingBalance: 0, ts: 1, last4: '2947', limit: 30000 }];
    await load({ pf_s: S0(), pf_a: ACC5, pf_t: [], pf_sq: [], pf_ru: [] });
    const MAIL = g => 'AKBANK HABERCİ\nKredi kartı harcamanız\n1483 ile biten Axess Asıl, ' + g + ' olarak yapılmıştır. 5,930.56 TL limitiniz kalmıştır.\nE-posta tarihi: 18.10.2027 16:34';
    const P = t => page.evaluate(t => { const p = App.BankSms.parse(t, Date.now()); return [p.type, p.amount, p.last4, p.merchant, p.group]; }, t);
    eq('Akbank e-postası (gerçek): grup okunur, işyeri yok', await P(MAIL('967.88 TL tutarında BENZIN ISTASYONU harcaması temassız')), ['expense', 967.88, '1483', '', 'BENZIN ISTASYONU']);
    eq('Yapı Kredi SMS (gerçek): işyeri ve kart', await P("2947 ile biten kartinizla BIM BIM-T377-KARACAOGLAN firmasindan 1.228,45 TL islem yapilmistir. Kullanilabilir limit : 2.857,69 TL Tarih:28.11.2026 Saat:17:44 B016"), ['expense', 1228.45, '2947', 'BIM BIM-T377-KARACAOGLAN', '']);
    eq('grup "/" içerir', (await P(MAIL('2,211.08 TL tutarında ELEKTRONIK/BEYAZ ESYA harcaması internet üzerinden')))[4], 'ELEKTRONIK/BEYAZ ESYA');
    eq('grup "&" içerir', (await P(MAIL('600.00 TL tutarında EGLENCE & HOBI harcaması')))[4], 'EGLENCE & HOBI');
    eq('aynı kalıpta işyeri (PLAYSTATION) grup sanılmaz', (await P('Akbank: 1483 ile biten kartinizla 4.999,00 TL tutarinda PLAYSTATION harcamasi yapilmistir.')).slice(3), ['PLAYSTATION', '']);
    // Yapı Kredi e-postası (Gmail betiğinden gelen metin): cümle ve tablo biçimi; tabloda işyeri adı sonraki etikette biter
    eq('Yapı Kredi e-postası (cümle)', await P('Yapı Kredi\nKart Harcama Bilgilendirmesi\n1789 ile biten banka kartınızla 08.11.2026 tarihinde BIM BIRLESIK MAGAZALAR firmasından 409,60 TL tutarında işlem yapılmıştır.'), ['expense', 409.6, '1789', 'BIM BIRLESIK MAGAZALAR', '']);
    eq('Yapı Kredi e-postası (tablo, işyeri tutardan önce)', await P('Yapı Kredi\nKartlı İşlem Bilgilendirme\nKart Numarası: 5400 **** **** 1789\nİşlem Tarihi: 08.11.2026 14:22\nİşyeri: SHELL PETROL ISTANBUL\nİşlem Tutarı: 409,60 TL\nİşlem Tipi: Alışveriş'), ['expense', 409.6, '1789', 'SHELL PETROL ISTANBUL', '']);
    eq('Yapı Kredi e-postası (tablo, işyerinden sonra "Kart:")', (await P('Yapı Kredi\nHarcama Bildirimi\nTutar: 8.370,00 TL\nÜye İşyeri: TURKCELL ODEME\nKart: **** 4359\nTarih: 07.11.2026')).slice(1, 4), [8370, '4359', 'TURKCELL']);
    eq('Gmail betiği Yapı Kredi e-postalarını da arar', await page.evaluate(() => /var ARAMA = '\(from:akbank OR from:yapikredi\) newer_than:2d'/.test(App.BankSms.mailScript('https://x/v1/sms/k'))), true);
    eq('"3 ay vadeli" grup ya da işyeri sanılmaz', (await P(MAIL('1,849.65 TL tutarında 3 ay vadeli INTERNET ALISVERIS harcaması internet üzerinden'))).slice(3), ['', 'INTERNET ALISVERIS']);
    // Önce e-posta (işyeri yok), sonra aynı harcamanın Akbank SMS'i (işyeri var): tek kayıt, not ve kategori SMS'ten
    const r = await page.evaluate(m => {
      App.BankSms.ingest([{ id: 51, text: m, label: 'gmailbox_u_a', receivedAt: Date.now() }]);
      const before = S.txns().map(t => [t.note, t.category]);
      const res = App.BankSms.ingest([{ id: 52, text: "1483 ile biten kartinizla 18.10.2027 tarihinde SHELL PETROL isyerinde 69,90 TL harcama yapilmistir. Akbank", label: 'abcdefgh_u_a', receivedAt: Date.now() }]);
      return { before, after: S.txns().map(t => [t.note, t.category, t.via || 'sms']), enriched: res.enriched || 0 };
    }, MAIL('69.90 TL tutarında harcama'));
    eq('e-posta işyerini yazmaz: genel kayıt', r.before, [['Akbank kart harcaması', 'Diğer']]);
    eq('aynı harcamanın SMS\'i gelince tek kayıt, işyeri ve kategori SMS\'ten', [r.after, r.enriched], [[['Shell', 'Ulaşım', 'email']], 1]);
    // Kullanıcı kategoriyi değiştirdiyse yalnız not değişir
    const r2 = await page.evaluate(m => {
      App.BankSms.ingest([{ id: 53, text: m, label: 'gmailbox_u_a', receivedAt: Date.now() }]);
      const id = S.txns().find(t => t.amount === 290).id; App.Transactions.patch(id, { category: 'Eğlence' });
      App.BankSms.ingest([{ id: 54, text: "1483 ile biten kartinizla 18.10.2027 tarihinde MIGROS isyerinde 290,00 TL harcama yapilmistir. Akbank", label: 'abcdefgh_u_a', receivedAt: Date.now() }]);
      return S.txns().filter(t => t.amount === 290).map(t => [t.note, t.category]);
    }, MAIL('290.00 TL tutarında harcama'));
    eq('kullanıcının seçtiği kategori korunur, not işyeri adını alır', r2, [['Migros', 'Eğlence']]);
  }

  eq('sayfa hatası yok', errors, []);
  await browser.close(); srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
});
