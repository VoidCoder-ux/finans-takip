// Usage: node tests/qc-kural-ogren.test.js
// Kategori öğrenme: bankadan gelen (SMS/e-posta/bildirim) harcamanın kategorisi elle değiştirilince
// "bu işyeri bundan sonra hep X olsun mu?" diye sorulur. Evet: kural kaydedilir, aynı işyerinin eski kayıtları düzelir,
// sonraki mesaj doğrudan o kategoriye yazılır. Kural, Türkçe harf ve büyük/küçük harf farkını gözetmez.
// Genel ifadeli kayıtta (işyeri adı yok), elle girilen kayıtta ve Vazgeç'te kural oluşmaz. Kurmaca veri; sunucu gerekmez.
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
const ACC = [{ id: 'ac', name: 'Akbank Axess', type: 'card', owner: 'shared', balance: 0, openingBalance: 0, ts: 1, last4: '4821', limit: 30000 }];
const OLD = { id: 'old1', type: 'expense', amount: 75, category: 'Diğer', date: '2027-09-12', note: 'Yildiz Hirdavat', accountId: 'ac', userId: 'u_a', ts: 1, balanceApplied: true, src: 'sms' };
const MANUAL_OLD = { id: 'man1', type: 'expense', amount: 40, category: 'Diğer', date: '2027-09-13', note: 'Yildiz Hirdavat', accountId: 'ac', userId: 'u_a', ts: 1, balanceApplied: true };
const seed = tx => ({ pf_s: { onboarded: true, users: [{ id: 'u_a', name: 'Deniz', emoji: '🙋', color: '#14b8a6' }], activeUser: 'u_a', lastBackupAt: Date.now() }, pf_a: ACC, pf_t: tx || [], pf_sq: [], pf_ru: [] });
const CARD = (shop, amt) => '4821 ile biten Axess kartinizla 20.10.2027 tarihinde ' + shop + ' isyerinde ' + amt + ' TL harcama yapilmistir. Akbank';
let n = 0;
const SMS = text => ({ id: 'm' + (++n), text, label: 'abcdefgh_u_a', receivedAt: RECV });

srv.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await pw.chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(base);
  const load = async sd => { await page.evaluate(sd => { localStorage.clear(); localStorage.setItem('ft_setup_shown', String(Date.now())); Object.keys(sd).forEach(k => localStorage.setItem(k, JSON.stringify(sd[k]))); }, sd); await page.reload(); await page.waitForTimeout(250); };
  const ingest = text => page.evaluate(it => { App.BankSms.ingest([it]); const t = S.txns().find(x => x.src === 'sms' && x.id.indexOf(it.id) >= 0) || S.txns()[0]; return { id: t.id, cat: t.category, note: t.note }; }, SMS(text));
  // Kaydı düzenle penceresinden kategoriyi değiştir; ardından açılan soruyu döndür (yoksa null)
  const recat = async (id, cat) => {
    await page.evaluate(([id, cat]) => { App.Transactions.edit(id); const m = [...document.querySelectorAll('.modal-bd.show')].pop(); m.querySelector('[data-pkey="category"]').value = cat; m.querySelector('[data-act="ok"]').click(); }, [id, cat]);
    await page.waitForTimeout(200);
    return page.evaluate(() => { const m = [...document.querySelectorAll('.app-dialog-holder .modal-bd.show')].pop(); return m ? { title: m.querySelector('.modal-title').textContent, text: m.querySelector('.modal-title').nextElementSibling.textContent } : null; });
  };
  const answer = act => page.evaluate(act => { [...document.querySelectorAll('.app-dialog-holder .modal-bd.show')].pop().querySelector('[data-act="' + act + '"]').click(); }, act).then(() => page.waitForTimeout(150));

  // 1) Tanınmayan işyeri "Diğer" gelir; Ev ve Bakım yapılınca sorulur, Evet → kural + eski kayıt düzelir; elle girilen eski kayda dokunulmaz
  {
    await load(seed([OLD, MANUAL_OLD]));
    const a = await ingest(CARD('YILDIZ HIRDAVAT', '120,00'));
    eq('tanınmayan işyeri: Diğer', [a.cat, a.note], ['Diğer', 'Yildiz Hirdavat']);
    const q = await recat(a.id, 'Ev ve Bakım');
    eq('kategori değişince sorulur; eski bankadan gelen kayıt sayısı söylenir', [q && q.title, q && /"Yildiz Hirdavat"/.test(q.text), q && /1 kayıt da Ev ve Bakım/.test(q.text)], ['Bundan sonra da Ev ve Bakım olsun mu?', true, true]);
    await answer('ok');
    eq('Evet: kural en başta kaydedilir', await page.evaluate(() => S.rules().map(r => [r.field, r.value, r.category, r.active])), [['note', 'Yildiz Hirdavat', 'Ev ve Bakım', true]]);
    eq('eski bankadan gelen kayıt düzelir, elle girilene dokunulmaz', await page.evaluate(() => ['old1', 'man1'].map(id => S.txns().find(t => t.id === id).category)), ['Ev ve Bakım', 'Diğer']);
    const b = await ingest(CARD('YILDIZ HIRDAVAT LTD', '60,00'));
    eq('sonraki mesaj doğrudan Ev ve Bakım', b.cat, 'Ev ve Bakım');
    eq('aynı kategoriye tekrar çevirmek yeniden sormaz', await recat(b.id, 'Ev ve Bakım'), null);
    // Kural değiştirilirse (Ev ve Bakım → Eğitim) yenisi eklenmez, eskisi güncellenir
    const q2 = await recat(b.id, 'Eğitim'); await answer('ok');
    eq('aynı işyeri başka kategoriye: soru gelir, tek kural güncellenir', [!!q2, await page.evaluate(() => S.rules().map(r => [r.value, r.category]))], [true, [['Yildiz Hirdavat', 'Eğitim']]]);
  }
  // 2) Türkçe harfler: "ÇİÇEKÇİ AYŞE" için kurulan kural, harfleri ASCII yazan bankanın mesajını da tutar
  {
    await load(seed());
    const a = await ingest(CARD('ÇİÇEKÇİ AYŞE', '300,00'));
    await recat(a.id, 'Eğlence'); await answer('ok');
    const b = await ingest(CARD('CICEKCI AYSE', '150,00'));
    eq('Türkçe harf farkı gözetilmez', [a.cat, b.cat], ['Diğer', 'Eğlence']);
    eq('eski kısa kural ("bim") büyük İ ile yazılmış notu da tutar', await page.evaluate(() => { S.saveRules([{ id: 'r1', field: 'note', value: 'bim', category: 'Market', active: true, ts: 1 }]); const t = { type: 'expense', amount: 10, category: 'Diğer', note: 'BİM alışverişi' }; App.Rules.apply(t); return t.category; }), 'Market');
  }
  // 3) Vazgeç → kural yok; işyeri adı olmayan kayıt, elle girilen kayıt ve Diğer'e çevirme sorulmaz
  {
    await load(seed([MANUAL_OLD]));
    const a = await ingest(CARD('KUZEY KIRTASIYE', '90,00'));
    const q = await recat(a.id, 'Çocuk'); await answer('cancel');
    eq('Vazgeç: kural kaydedilmez', [!!q, await page.evaluate(() => S.rules().length)], [true, 0]);
    eq('Diğer\'e çevirmek sorulmaz', await recat(a.id, 'Diğer'), null);
    const g = await page.evaluate(() => { App.BankSms.ingest([{ id: 'g1', text: 'Akbank: Kartinizla 150,00 TL harcama yapildi.', label: 'bildirim_u_a', receivedAt: Date.now() }]); const t = S.txns().find(x => x.via === 'push'); return t ? { id: t.id, note: t.note } : null; });
    eq('bildirimde işyeri yok: genel not', g && /kart harcaması/i.test(g.note), true);
    eq('işyeri adı olmayan kayıtta sorulmaz', g ? await recat(g.id, 'Market') : 'kayıt yok', null);
    eq('elle girilen kayıtta sorulmaz', await recat('man1', 'Market'), null);
  }

  eq('sayfa hatası yok', errors, []);
  await browser.close(); srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
});
