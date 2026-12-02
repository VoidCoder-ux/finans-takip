// Banka SMS gelen kutusu: iPhone Kestirmeler otomasyonu, bankadan gelen SMS'in metnini buraya POST eder; uygulama açılınca
// kutuyu çeker, metni telefonda çözümleyip işlem olarak ekler ve kutudan siler.
//
// - Kestirme yalnız "ekleme" yapabilen ayrı bir anahtar kullanır (adresin içinde). Bu anahtar kasa verisini okuyamaz/yazamaz.
// - Kestirmeler şifreleme yapamadığı için metin sunucuda kısa süre açık durur: uygulama alınca siler, alınmayanlar 14 günde silinir.
// - Tek kullanımlık şifre/doğrulama kodu SMS'leri ve tutar içermeyen mesajlar hiç saklanmaz.
// - Banka e-postaları da aynı yoldan gelebilir (Gmail betiği, source:'email'): gövdeden yalnız işlem satırları ayıklanıp saklanır;
//   imza, yasal metin, kampanya ve reklam kısımları hiç kaydedilmez. Aynı e-posta (kimliğiyle) ikinci kez eklenmez.

export const SMS_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const LABEL_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_TEXT = 1000;
const MAX_PENDING = 300;          // kasa başına bekleyen SMS sınırı (kötüye kullanım)
const MAX_KEYS = 10;              // kasa başına SMS anahtarı (cihaz/kişi)
const KEEP_MS = 14 * 86400_000;
const DUP_MS = 10 * 60_000;       // otomasyon aynı SMS'i iki kez gönderirse tek kayıt
const MAX_RAW = 120_000;          // e-posta gövdesi (Gmail betiği en çok 30.000 karakter gönderir)

const fold = s => String(s || '').toLocaleLowerCase('tr').replace(/[ıİ]/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a');
// Şifre/kod mesajı: "şifre/kod" sözcüğünün hemen yanında 4-8 haneli bir sayı (kart son 4 hanesi değil) ya da açık OTP ifadesi.
// "Bankamız şifre sormaz" gibi uyarı satırları tek başına mesajı elemez.
const SECRET_RE = /(tek kullanimlik|dogrulama kod|onay kod|guvenlik kod|3d secure|3d ?sifre|\botp\b|passcode|verification code)|(sifre|parola|kod|code)\D{0,15}\b\d{4,8}\b(?!\s*(ile biten|ile sonlanan|nolu|no'lu|numarali))|\b\d{4,8}\b\D{0,12}(sifre|parola|kodu|code)/;
const BANK_RE = /(kart|hesab|harcama|alisveris|odeme|\beft\b|\bfast\b|havale|virman|maas|isyeri|bakiye|tutar|banka|akbank|yapi ?kredi|world|axess|bonus|iade|cekil|cekim|yatir|tahsil|borc|provizyon|islem)/;
const AMOUNT_RE = /\d[\d.,]*\s*(tl|try|₺|usd|eur|gbp)\b|(tl|try|₺)\s*\d/;

// ---- E-posta → işlem metni ----
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ccedil: 'ç', Ccedil: 'Ç', ouml: 'ö', Ouml: 'Ö', uuml: 'ü', Uuml: 'Ü', euro: '€', middot: '·', bull: '•', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘' };
export function emailToText(raw) {
  let s = String(raw || '');
  if (/<(html|body|div|table|td|p|br|span)\b/i.test(s)) {
    s = s.replace(/<(script|style|head|title)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(td|th)>\s*<(td|th)\b[^>]*>/gi, ': ')                 // tablo hücresi → "Etiket: değer"
      .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d|\/table|\/tbody)\b[^>]*>/gi, '\n')
      .replace(/<\/?(a|b|strong|em|i|u)\b[^>]*>/gi, '')                      // satır içi: kelimeyi bölmesin ("Mobil</a>'e")
      .replace(/<[^>]+>/g, ' ');
  }
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m));
}
// Alt bilgi / yasal metin / reklam: bu satırdan sonrası alınmaz, pencerede de atlanır
const FOOTER_RE = /(bu (e-?posta|ileti|mesaj|bildirim)[^.]{0,40}(otomatik|bilgilendirme|gonderil|yanit)|yanitlamayiniz|saygilarimizla|spam|isaretlemeyiniz|gizlilik|kvkk|kisisel veri|abonelik|aboneliginizi|listeden cik|unsubscribe|tum haklari|copyright|©|mersis|ticaret sicil|sicil no|bankamiz sizden|sifrenizi kimseyle|dolandiric|musteri iletisim merkezi|444 ?25 ?25)/;
const PROMO_RE = /(varan|kadar|firsat|kampanya|hediye|indirim|kazan|teklif|basvur|cekilis|ayricalik|size ozel|kredi faiz|faiz orani|%\s?\d)/;
const SALUTE_RE = /^(sayin|degerli|merhaba|iyi gunler)\b/;
// Şablon satırları ("görüntüleyemiyorsanız tıklayınız", "Akbank Mobil'e giriş yapabilirsiniz"): tutar yoksa alınmaz
const BOILER_RE = /(goruntuleyemiyor|goruntulenemiyor|goruntulemek icin|tiklayiniz|tiklayin\b|giris yapabilirsiniz|bize ulasin|iyi gunler dileriz|bilgilerinize sunar)/;
// Kart sahibinin adı saklanmaz: "7777 ile biten AYŞE YILMAZ adına ait Axess kartınızla" → "7777 ile biten Axess kartınızla".
// Yalnız "adına ait" (kart sahibi); havaledeki alıcı ("MEHMET KAYA adına … gönderilmiştir") kalır, not ve aile içi aktarım için gerekir
const OWNER_RE = /(?:[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ.'-]*\s+){1,4}ad[ıi]na ait\s+/g;
const OWNER2_RE = /((?:ile biten|ile sonlanan|nolu|no'lu|numaralı)\s+)(?:[^\s,.;:]+\s+){1,4}?ad[ıi]na ait\s+/gi;
// E-postanın Gmail'e geldiği an (Türkiye saati); işlem tarihi yazmayan e-postalar (ör. Akbank) için
export function trDate(ms) { const d = new Date(ms + 3 * 3600_000), p = n => String(n).padStart(2, '0'); return p(d.getUTCDate()) + '.' + p(d.getUTCMonth() + 1) + '.' + d.getUTCFullYear() + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()); }
// Banka işlem cümlesiyle kampanya cümlesini aynı paragrafa yazabilir ("… harcama yapılmıştır. Bu harcamanızdan 2,46 TL chip-para kazandınız."):
// satır cümlelere bölünür, yalnız kampanya cümlesi atılır. Bölme büyük harf / rakamla başlayan cümlede ya da ";" sonrasında yapılır
// ("A.Ş. isyerinde" bölünmez); atılmayan parçalar sırasıyla yeniden birleşir
const SENT_RE = /(?<=[.!?])\s+(?=[A-ZÇĞİÖŞÜ0-9%])|(?<=;)\s+/;
function stripPromo(l) {
  if (!PROMO_RE.test(fold(l))) return l;
  return l.split(SENT_RE).filter(p => !PROMO_RE.test(fold(p))).join(' ').trim();
}
const TXN_RE = /(harcama|alisveris|islem|tutar|odeme|yatir|gonderil|gelmis|gelen|cekil|cekim|iade|maas|\beft\b|\bfast\b|havale|tahsil|borclandir|provizyon|hesabiniza|hesabinizdan|kartinizla|kartinizdan|kartiniz ile)/;
export function extractEmail(raw, dateMs) {
  const all = emailToText(raw).split(/\r?\n/).map(l => l.replace(/[ \t\u00a0\u200b]+/g, ' ').replace(OWNER_RE, '').replace(OWNER2_RE, '$1').trim()).filter(Boolean);
  // G\u00f6nderen ve konu sat\u0131r\u0131 oldu\u011fu gibi kal\u0131r; g\u00f6vdede kampanya c\u00fcmleleri i\u015flem c\u00fcmlesinden ayr\u0131l\u0131r
  const lines = all.slice(0, 2).concat(all.slice(2).map(stripPromo).filter(Boolean));
  const head = lines.slice(0, 2).filter(l => !FOOTER_RE.test(fold(l))).map(l => l.replace(/<[^<>\s@]+@[^<>\s]+>/g, '').trim()).filter(Boolean);   // gönderen + konu (banka adı, işlem türü)
  const body = lines.slice(2);
  let end = body.findIndex(l => FOOTER_RE.test(fold(l)));if (end < 0) end = body.length;
  const usable = body.slice(0, end);
  // İşlem satırı: tutar + işlem sözcüğü (aynı satırda ya da bir önceki satırda, "Tutar" başlıklı tablolar için), kampanya değil
  const i0 = usable.findIndex((l, i) => { const f = fold(l); return AMOUNT_RE.test(f) && !PROMO_RE.test(f) && (TXN_RE.test(f) || (i > 0 && TXN_RE.test(fold(usable[i - 1])))); });
  if (i0 < 0) return '';
  // Pencere: işlem satırının çevresi. Kampanya, selamlama ("Sayın …") ve tutarsız kod satırları ("Onay Kodu: 123456") alınmaz
  const win = usable.slice(Math.max(0, i0 - 6), i0 + 7).filter(l => { const f = fold(l); return l.length <= 400 && !PROMO_RE.test(f) && (AMOUNT_RE.test(f) || !(SALUTE_RE.test(f) || SECRET_RE.test(f) || BOILER_RE.test(f))); });
  const tail = dateMs ? 'E-posta tarihi: ' + trDate(dateMs) : '';
  const out = [];let n = tail ? tail.length + 1 : 0;
  for (const l of head.concat(win)) { if (n + l.length + 1 > MAX_TEXT) break; out.push(l); n += l.length + 1; }
  if (tail) out.push(tail);
  return out.join('\n');
}

// Harcama bildirimi yalnız gerçekleşmiş bir hareket için: tamamlanmış işlem fiili olmalı ("yapılmıştır", "gönderildi", "yatırıldı"…).
// Reklam ("chip-para kazanın", "indirim"), fatura/ekstre hatırlatması ("son ödeme tarihi", "kesilecektir") ve ret satırlı ticari SMS'e
// bildirim gitmez; bunlar gelen kutusuna yine girer, uygulama ayrıca ayıklar
const DONE_RE = /(yapil(di|mistir)|gerceklest(i|irildi|irilmistir)|gerceklesmistir|gonderil(di|mistir)|yatiril(di|mistir)|gel(di|mistir)|cekil(di|mistir)|tahsil edil(di|mistir)|borclandiril(di|mistir)|aktaril(di|mistir)|oden(di|mistir)|iade edil(di|mistir))/;
const AD_RE = /(kampanya|cekilis|smsistemiyorum|sms (almak|iptal)|\bret\b.{0,25}(yaz|gonder)|ret icin|katil(im|mak) icin|son gun)/;
export function isMovement(text) { const f = fold(text); return DONE_RE.test(f) && !AD_RE.test(f); }

// Hareket bildirimi için kısa özet: tutar, para birimi, yön (out: harcama/giden, in: gelen) ve işyeri. Yalnız cihaza şifreli giden push'un
// içine yazılır, sunucuda saklanmaz. Asıl çözümleme ve kayıt uygulamada yapılır; burası yalnız bildirimin metni içindir
const CUR = { tl: 'TRY', try: 'TRY', '₺': 'TRY', usd: 'USD', eur: 'EUR', gbp: 'GBP' };
const NOT_PAID = /(limit|bakiye|kullanilabilir|puan|chip|kalan|asgari|borc|son odeme|faiz|kazandin)/;
const SHOP_NOISE = /^(\d[\d.:/,*x-]*|[*x.]+\d*|kartiniz(la|dan)?|karti|ile|biten|sonlanan|nolu|tarihinde|tarih|saat|tutarinda|isyeri|uye|banka|kredi|axess|wings|bonus|world|worldcard|asil|ek|temassiz)$/;
function num(raw) {
  let s = String(raw).replace(/\s/g, ''); const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c >= 0 && d >= 0) { const dec = c > d ? ',' : '.'; s = s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.'); }
  else if (c >= 0) s = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (d >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s); return isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}
export function pushSummary(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim(), f = fold(t), same = f.length === t.length;
  const re = /(?:(tl|try|₺|usd|eur|gbp)\s*)?(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*(tl|try|₺|usd|eur|gbp)\b)?/g;
  let m, amt = null;
  while ((m = re.exec(f))) {
    const cur = m[1] || m[3]; if (!cur) continue; const v = num(m[2]); if (!(v > 0)) continue;
    if (NOT_PAID.test(f.slice(Math.max(0, m.index - 32), m.index).split(/[.;!]\s/).pop())) continue;
    amt = { a: v, c: CUR[cur] || 'TRY' }; break;
  }
  if (!amt) return null;
  const dir = /(hesabiniza|yatiril|gelmistir|geldi|gelen (eft|fast|havale)|iade)/.test(f) && !/(harcama|alisveris|hesabinizdan|kartinizla|kartinizdan)/.test(f) ? 'in' : 'out';
  let shop = '';
  const pats = [/isyeri\s*(?:adi)?\s*[:-]\s*([^,;\n]{2,40}?)(?=\s+(?:kart|islem|tarih|tutar|kalan|limit|saat|referans)\w*(?:\s+\w+)?\s*:|[,;]|$)/,
    /([a-z0-9][a-z0-9 .&*\/-]{1,48}?)\s+(?:uye\s+)?(?:firmasindan|isyerinde|isyerinden|isyerine|magazasindan)/,
    /tutarinda\s+(?:\d{1,2}\s+ay\s+vadeli\s+)?([a-z][a-z0-9 &\/.,+-]{1,48}?)\s+harcamasi/,
    /([a-z0-9][a-z0-9 .&*\/-]{1,40}?)'(?:dan|den|tan|ten)\b/];
  for (const p of pats) {
    const x = p.exec(f); if (!x) continue;
    const at = x.index + x[0].indexOf(x[1]), raw = (same ? t : f).substr(at, x[1].length).trim().split(/\s+/), fw = f.substr(at, x[1].length).trim().split(/\s+/);
    let k = fw.length; while (k > 0 && !SHOP_NOISE.test(fw[k - 1])) k--;
    const w = raw.slice(k).slice(0, 4).join(' ').replace(/[\s.*\/-]+$/, '');
    if (w.replace(/[^A-Za-z0-9ÇĞİÖŞÜçğıöşü]/g, '').length >= 2) { shop = w.slice(0, 40); break; }
  }
  return { a: amt.a, c: amt.c, d: dir, s: shop };
}

export function screenSms(text) {
  const t = String(text || '').replace(/\u0000/g, '').trim();
  if (!t) return { ok: false, reason: 'empty' };
  if (t.length > MAX_TEXT) return { ok: false, reason: 'too_long' };
  const f = fold(t);
  if (SECRET_RE.test(f)) return { ok: false, reason: 'secret' };
  if (!AMOUNT_RE.test(f)) return { ok: false, reason: 'no_amount' };
  // Otomasyon "TL" geçen her SMS'te çalışabilir: banka hareketine benzemeyen kişisel mesajlar saklanmaz
  if (!BANK_RE.test(f) && !f.includes('ailekasasi-test')) return { ok: false, reason: 'not_bank' };
  return { ok: true, text: t };
}

// Tablolar ilk kullanımda kendiliğinden oluşur (güncellemeden sonra ayrıca "db:init" çalıştırmak gerekmez)
let _schema = null;
export function ensureSchema(env) {
  if (!_schema) _schema = env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS sms_keys (key_hash TEXT PRIMARY KEY, vault_id TEXT NOT NULL, label TEXT NOT NULL, created_at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS sms_keys_vault ON sms_keys(vault_id)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS sms_inbox (id INTEGER PRIMARY KEY AUTOINCREMENT, vault_id TEXT NOT NULL, label TEXT NOT NULL, text TEXT NOT NULL, text_hash TEXT NOT NULL, received_at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS sms_inbox_vault ON sms_inbox(vault_id, received_at)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS sms_seen (hash TEXT PRIMARY KEY, vault_id TEXT NOT NULL, at INTEGER NOT NULL)')
  ]).then(() => Promise.all(['last_at INTEGER', 'last_reason TEXT'].map(c => env.DB.prepare('ALTER TABLE sms_keys ADD COLUMN ' + c).run().catch(() => {}))))
    .catch(e => { _schema = null; throw e; });
  return _schema;
}

async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Kestirmeler gövdeyi JSON, form ya da düz metin olarak gönderebilir; Gmail betiği JSON {text, source:'email', id}
async function readBody(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_RAW) return null;
  const raw = await request.text();
  if (raw.length > MAX_RAW) return null;
  const type = (request.headers.get('Content-Type') || '').toLowerCase();
  if (type.includes('json') || /^\s*\{/.test(raw)) {
    try {
      const j = JSON.parse(raw), v = j && (j.text ?? j.mesaj ?? j.message ?? j.body ?? j.content);
      return { text: typeof v === 'string' ? v : v != null ? String(v) : '', source: j && j.source === 'email' ? 'email' : 'sms', id: j && typeof j.id === 'string' ? j.id.slice(0, 200) : '', date: j && Number.isFinite(+j.date) ? +j.date : 0 };
    } catch (e) { return { text: raw, source: 'sms', id: '' }; }
  }
  if (type.includes('x-www-form-urlencoded')) { const p = new URLSearchParams(raw); return { text: p.get('text') ?? p.get('mesaj') ?? raw, source: 'sms', id: '' }; }
  if (type.includes('multipart/form-data')) {
    try { const fd = await new Response(raw, { headers: { 'Content-Type': request.headers.get('Content-Type') } }).formData(); const v = fd.get('text') ?? fd.get('mesaj'); return { text: typeof v === 'string' ? v : '', source: 'sms', id: '' }; } catch (e) { return { text: '', source: 'sms', id: '' }; }
  }
  return { text: raw, source: 'sms', id: '' };
}

// POST /v1/sms/:key  (herkese açık uç; anahtar = yetki)
export async function postSms(env, key, request, now = Date.now()) {
  await ensureSchema(env);
  if (!SMS_KEY_RE.test(key)) return { status: 404, body: { error: 'not_found' } };
  const row = await env.DB.prepare('SELECT key_hash, vault_id, label FROM sms_keys WHERE key_hash = ?').bind(await sha256Hex('ft-sms|' + key)).first();
  if (!row) return { status: 404, body: { error: 'not_found' } };
  const body = await readBody(request);
  // Kurulum tanısı: son gelen isteğin zamanı ve sonucu (metin değil) uygulamada gösterilir
  const mark = reason => env.DB.prepare('UPDATE sms_keys SET last_at = ?, last_reason = ? WHERE key_hash = ?').bind(now, reason, row.key_hash).run().catch(() => {});
  if (body === null) { await mark('too_large'); return { status: 413, body: { error: 'too_large' } }; }
  // E-posta (ya da SMS sınırını aşan uzun metin): yalnız işlem satırları
  let text = body.text;
  const isEmail = body.source === 'email' || String(text).length > MAX_TEXT;
  // E-postanın geliş anı yalnız makul aralıktaysa (son 40 gün) kullanılır
  const dateMs = isEmail && body.date > now - 40 * 86400_000 && body.date < now + 86400_000 ? body.date : 0;
  if (isEmail && String(text).trim()) { text = extractEmail(text, dateMs); if (!text) { await mark('no_amount'); return { status: 200, body: { stored: false, reason: 'no_amount' } }; } }
  // Aynı e-posta (Gmail kimliği) daha önce alındıysa: betik yeniden denese de ikinci kez eklenmez
  const seenHash = body.id ? await sha256Hex('mail|' + row.vault_id + '|' + body.id) : '';
  if (seenHash && await env.DB.prepare('SELECT 1 AS x FROM sms_seen WHERE hash = ?').bind(seenHash).first()) { await mark('duplicate'); return { status: 200, body: { stored: false, reason: 'duplicate' } }; }
  const s = screenSms(text);
  // Saklanmayan mesajlar için de 200: Kestirme hata vermesin, kullanıcıyı rahatsız etmesin
  if (!s.ok) { await mark(s.reason); return { status: 200, body: { stored: false, reason: s.reason } }; }
  const hash = await sha256Hex(s.text);
  const dup = !seenHash && await env.DB.prepare('SELECT id FROM sms_inbox WHERE vault_id = ? AND text_hash = ? AND received_at > ?').bind(row.vault_id, hash, now - DUP_MS).first();
  if (dup) { await mark('duplicate'); return { status: 200, body: { stored: false, reason: 'duplicate' } }; }
  const cnt = await env.DB.prepare('SELECT COUNT(*) AS n FROM sms_inbox WHERE vault_id = ?').bind(row.vault_id).first();
  if (cnt && cnt.n >= MAX_PENDING) { await mark('inbox_full'); return { status: 429, body: { error: 'inbox_full' } }; }
  await mark('stored');
  await env.DB.prepare('INSERT INTO sms_inbox (vault_id, label, text, text_hash, received_at) VALUES (?, ?, ?, ?, ?)').bind(row.vault_id, row.label, s.text, hash, now).run();
  if (seenHash) await env.DB.prepare('INSERT OR IGNORE INTO sms_seen (hash, vault_id, at) VALUES (?, ?, ?)').bind(seenHash, row.vault_id, now).run();
  return { status: 200, body: { stored: true }, vault: row.vault_id, test: s.text.toLowerCase().includes('ailekasasi-test'), move: isMovement(s.text), sum: pushSummary(s.text) };
}

// Kasa sahibi (Bearer kasa belirteci) uçları: /v1/vault/:id/sms-key/:label (PUT/DELETE), /v1/vault/:id/inbox (GET), /inbox/ack (POST)
export async function putSmsKey(env, vaultId, label, body, now = Date.now()) {
  await ensureSchema(env);
  if (!LABEL_RE.test(label)) return { status: 400, body: { error: 'bad_label' } };
  const hash = String(body && body.keyHash || '');
  if (!/^[0-9a-f]{64}$/.test(hash)) return { status: 400, body: { error: 'bad_key' } };
  const cnt = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(label = ?) AS mine FROM sms_keys WHERE vault_id = ?').bind(label, vaultId).first();
  if (cnt && !cnt.mine && cnt.n >= MAX_KEYS) return { status: 429, body: { error: 'too_many_keys' } };
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sms_keys WHERE vault_id = ? AND label = ?').bind(vaultId, label),
    env.DB.prepare('INSERT OR REPLACE INTO sms_keys (key_hash, vault_id, label, created_at) VALUES (?, ?, ?, ?)').bind(hash, vaultId, label, now)
  ]);
  return { status: 200, body: { ok: true } };
}

export async function deleteSmsKey(env, vaultId, label) {
  await ensureSchema(env);
  if (!LABEL_RE.test(label)) return { status: 400, body: { error: 'bad_label' } };
  await env.DB.prepare('DELETE FROM sms_keys WHERE vault_id = ? AND label = ?').bind(vaultId, label).run();
  return { status: 200, body: { ok: true } };
}

export async function listInbox(env, vaultId) {
  await ensureSchema(env);
  const rs = await env.DB.prepare('SELECT id, label, text, received_at FROM sms_inbox WHERE vault_id = ? ORDER BY id LIMIT 200').bind(vaultId).all();
  const keys = await env.DB.prepare('SELECT key_hash, label, last_at, last_reason FROM sms_keys WHERE vault_id = ?').bind(vaultId).all();
  const kr = keys.results || [];
  return { status: 200, body: { items: (rs.results || []).map(r => ({ id: r.id, label: r.label, text: r.text, receivedAt: r.received_at })), labels: kr.map(k => k.label), keys: kr.map(k => ({ label: k.label, lastAt: k.last_at || 0, lastReason: k.last_reason || '', h: String(k.key_hash).slice(0, 8) })) } };
}

export async function ackInbox(env, vaultId, body) {
  await ensureSchema(env);
  const ids = (Array.isArray(body && body.ids) ? body.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 200);
  if (!ids.length) return { status: 200, body: { deleted: 0 } };
  const r = await env.DB.prepare('DELETE FROM sms_inbox WHERE vault_id = ? AND id IN (' + ids.map(() => '?').join(',') + ')').bind(vaultId, ...ids).run();
  return { status: 200, body: { deleted: r.meta.changes || 0 } };
}

export async function purgeOldSms(env, now = Date.now()) {
  await ensureSchema(env);
  await env.DB.prepare('DELETE FROM sms_inbox WHERE received_at < ?').bind(now - KEEP_MS).run();
  await env.DB.prepare('DELETE FROM sms_seen WHERE at < ?').bind(now - 2 * KEEP_MS).run();
}
