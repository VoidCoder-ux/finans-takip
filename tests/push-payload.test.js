// Usage: node tests/push-payload.test.js
// Hareket bildirimi (sunucu, ağ gerekmez):
//  1) Mesajın kısa özeti (pushSummary): tutar, para birimi, yön, işyeri. Limit/bakiye tutarı harcama sanılmaz
//  2) Şifreli push içeriği (RFC 8291 aes128gcm): sunucunun şifrelediği içerik yalnız aboneliğin özel anahtarıyla çözülür
// Kurmaca veri.
const path = require('path'), crypto = require('crypto'), { pathToFileURL } = require('url');
let pass = 0, fail = 0;
function eq(label, a, e) { const ok = JSON.stringify(a) === JSON.stringify(e); ok ? pass++ : fail++; console.log((ok ? '✓' : '✗') + ' ' + label + ' => ' + JSON.stringify(a) + (ok ? '' : ' (expected ' + JSON.stringify(e) + ')')); }
const W = p => pathToFileURL(path.join(__dirname, '..', 'worker', 'src', p)).href;

// RFC 8291 çözme (tarayıcının yaptığı): kayıt başlığı salt(16) | rs(4) | idlen(1) | keyid(as_public) | şifreli metin
function decrypt(body, ecdh, authSecret) {
  const salt = body.subarray(0, 16), idlen = body[20], as = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const ua = ecdh.getPublicKey(), shared = ecdh.computeSecret(as);
  const hk = (s, ikm, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, len));
  const ikm = hk(authSecret, shared, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const cek = hk(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hk(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const p = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return { text: p.subarray(0, p.lastIndexOf(2)).toString('utf8'), pad: p[p.length - 1], rs: body.readUInt32BE(16), idlen };
}

(async () => {
  const { pushSummary } = await import(W('sms.js'));
  const { encryptPush } = await import(W('index.js'));
  // 1) Özet
  eq('Yapı Kredi SMS: işyeri, limit tutarı alınmaz', pushSummary('3141 ile biten kartinizla BIM BIM-T101-MERKEZ firmasindan 1.228,45 TL islem yapilmistir. Kullanilabilir limit : 2.857,69 TL Tarih:28.11.2026 Saat:17:44 B016'), { a: 1228.45, c: 'TRY', d: 'out', s: 'BIM BIM-T101-MERKEZ' });
  eq('Akbank e-postası: harcama grubu, kalan limit alınmaz', pushSummary('AKBANK HABERCİ\nKredi kartı harcamanız\n5358 ile biten Axess Asıl, 967.88 TL tutarında BENZIN ISTASYONU harcaması temassız olarak yapılmıştır. 5,930.56 TL limitiniz kalmıştır.'), { a: 967.88, c: 'TRY', d: 'out', s: 'BENZIN ISTASYONU' });
  eq('işyerinde kalıbı', pushSummary('4821 ile biten kartinizla 20.10.2027 tarihinde MIGROS TICARET isyerinde 245,90 TL harcama yapilmistir.'), { a: 245.9, c: 'TRY', d: 'out', s: 'MIGROS TICARET' });
  eq("'dan kalıbı", pushSummary("Paraf kartinizla 18.11.2026 tarihinde BIM BIRLESIK MAGAZALAR'dan 156,75 TL alisveris yaptiniz."), { a: 156.75, c: 'TRY', d: 'out', s: 'BIM BIRLESIK MAGAZALAR' });
  eq('tablo e-postası: İşyeri satırı', pushSummary('Yapı Kredi\nKartlı İşlem Bilgilendirme\nKart Numarası: 5400 **** **** 2384\nİşlem Tarihi: 08.11.2026 14:22\nİşyeri: SHELL PETROL ISTANBUL\nİşlem Tutarı: 409,60 TL'), { a: 409.6, c: 'TRY', d: 'out', s: 'SHELL PETROL ISTANBUL' });
  eq('maaş: gelen', pushSummary('Hesabiniza 18.11.2026 tarihinde 45.000,00 TL MAAS ODEMESI yatirilmistir. Bakiye: 46.200,00 TL'), { a: 45000, c: 'TRY', d: 'in', s: '' });
  eq('yabancı para', pushSummary("Kartinizla NETFLIX.COM'dan 15,99 USD harcama yapilmistir."), { a: 15.99, c: 'USD', d: 'out', s: 'NETFLIX.COM' });
  eq('tutar yoksa özet yok', pushSummary('Kartiniz yeniden basilmistir.'), null);

  // 2) Şifreleme: tarayıcının anahtar çifti ve rastgele auth
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const authSecret = crypto.randomBytes(16), b64u = b => Buffer.from(b).toString('base64url');
  const msg = JSON.stringify({ k: 'mv', a: 752.5, c: 'TRY', d: 'out', s: 'BİM', t: 1 });
  const body = Buffer.from(await encryptPush(b64u(ecdh.getPublicKey()), b64u(authSecret), msg));
  const dec = decrypt(body, ecdh, authSecret);
  eq('aboneliğin anahtarıyla çözülür, içerik aynen gelir', [dec.text, dec.pad, dec.rs, dec.idlen], [msg, 2, 4096, 65]);
  const other = crypto.createECDH('prime256v1'); other.generateKeys();
  let wrong = 'çözüldü'; try { decrypt(body, other, authSecret); } catch (e) { wrong = 'çözülemedi'; }
  eq('başka anahtarla çözülemez', wrong, 'çözülemedi');
  const body2 = Buffer.from(await encryptPush(b64u(ecdh.getPublicKey()), b64u(authSecret), msg));
  eq('her gönderimde farklı şifreli metin (rastgele salt ve anahtar)', body.equals(body2), false);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
