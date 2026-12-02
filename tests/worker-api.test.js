// Usage: node tests/worker-api.test.js [http://127.0.0.1:8787]
// Çalışan bir `wrangler dev --test-scheduled` örneğine karşı eşitleme API'sini ve push cron'unu test eder.
// Sunucuya ulaşılamazsa atlanır. .dev.vars içinde ALLOW_INSECURE_PUSH=1 olmalı (yerel sahte push servisi için).
const http = require('http'), crypto = require('crypto');
const BASE = process.argv[2] || process.env.SYNC_BASE || 'http://127.0.0.1:8787';
let pass = 0, fail = 0;
function eq(label, a, e) { const ok = JSON.stringify(a) === JSON.stringify(e); ok ? pass++ : fail++; console.log((ok ? '✓' : '✗') + ' ' + label + ' => ' + JSON.stringify(a) + (ok ? '' : ' (expected ' + JSON.stringify(e) + ')')); }
const b64u = b => Buffer.from(b).toString('base64url');
async function api(method, path, token, body, extra) { // extra: ek başlıklar
  const r = await fetch(BASE + path, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}, extra || {}), body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, body: j };
}
(async () => {
  let cfg;
  try { cfg = await (await fetch(BASE + '/v1/config')).json(); } catch (e) { console.log('Eşitleme sunucusu çalışmıyor (' + BASE + '); test atlandı.'); process.exit(0); }
  eq('config exposes VAPID public key', typeof cfg.vapidPublicKey === 'string' && cfg.vapidPublicKey.length > 80, true);
  const id = b64u(crypto.randomBytes(16)), token = b64u(crypto.randomBytes(32)), other = b64u(crypto.randomBytes(32));
  eq('missing vault → 404', (await api('GET', '/v1/vault/' + id, token)).status, 404);
  eq('no token → 401', (await api('GET', '/v1/vault/' + id)).status, 401);
  eq('create with base 0', await api('PUT', '/v1/vault/' + id, token, { baseVersion: 0, data: 'QUJD' }).then(r => [r.status, r.body.version]), [201, 1]);
  eq('wrong token → 403', (await api('GET', '/v1/vault/' + id, other)).status, 403);
  eq('read back', await api('GET', '/v1/vault/' + id, token).then(r => [r.body.version, r.body.data]), [1, 'QUJD']);
  eq('unchanged shortcut', (await api('GET', '/v1/vault/' + id + '?known=1', token)).body.unchanged, true);
  eq('update with current base', await api('PUT', '/v1/vault/' + id, token, { baseVersion: 1, data: 'REVG' }).then(r => [r.status, r.body.version]), [200, 2]);
  eq('stale base → 409 with current version', await api('PUT', '/v1/vault/' + id, token, { baseVersion: 1, data: 'WFla' }).then(r => [r.status, r.body.version]), [409, 2]);
  eq('stale write did not land', (await api('GET', '/v1/vault/' + id, token)).body.data, 'REVG');
  eq('non-base64 data rejected', (await api('PUT', '/v1/vault/' + id, token, { baseVersion: 2, data: '<script>' })).status, 400);
  eq('oversize body rejected', (await api('PUT', '/v1/vault/' + id, token, { baseVersion: 2, data: 'A'.repeat(2100000) })).status, 413);

  // Sahte push servisi: VAPID imzasını doğrula
  const hits = [];
  const srv = http.createServer((q, s) => { const bufs = []; q.on('data', c => bufs.push(c)); q.on('end', () => { hits.push({ url: q.url, auth: q.headers.authorization, ttl: q.headers.ttl, len: q.headers['content-length'], enc: q.headers['content-encoding'] || '', body: Buffer.concat(bufs) }); s.writeHead(q.url.includes('gone') ? 410 : 201); s.end(); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const ep = 'http://127.0.0.1:' + srv.address().port;
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  eq('register push device', (await api('PUT', '/v1/vault/' + id + '/push/devA0001', token, { endpoint: ep + '/sub/a', pingDays: [today, '2099-01-01', 'bad'] })).body, { ok: true, days: 2 });
  eq('register second device (expired sub)', (await api('PUT', '/v1/vault/' + id + '/push/devB0001', token, { endpoint: ep + '/sub/gone', pingDays: [today] })).status, 200);
  eq('register device not due today', (await api('PUT', '/v1/vault/' + id + '/push/devC0001', token, { endpoint: ep + '/sub/c', pingDays: ['2099-01-01'] })).status, 200);
  eq('javascript: endpoint rejected', (await api('PUT', '/v1/vault/' + id + '/push/devD0001', token, { endpoint: 'javascript:alert(1)', pingDays: [today] })).status, 400);
  eq('non push-service https endpoint rejected', (await api('PUT', '/v1/vault/' + id + '/push/devE0001', token, { endpoint: 'https://example.com/hook', pingDays: [today] })).status, 400);
  eq('FCM endpoint accepted', (await api('PUT', '/v1/vault/' + id + '/push/devF0001', token, { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', pingDays: ['2099-01-02'] })).status, 200);
  for (let i = 0; i < 6; i++) await api('PUT', '/v1/vault/' + id + '/push/devX000' + i, token, { endpoint: 'https://fcm.googleapis.com/fcm/send/x' + i, pingDays: ['2099-01-02'] });
  eq('device limit per vault (10)', (await api('PUT', '/v1/vault/' + id + '/push/devY0001', token, { endpoint: 'https://fcm.googleapis.com/fcm/send/y', pingDays: [] })).status, 429);
  eq('existing device can still update at limit', (await api('PUT', '/v1/vault/' + id + '/push/devA0001', token, { endpoint: ep + '/sub/a', pingDays: [today] })).status, 200);
  await fetch(BASE + '/__scheduled?cron=0+6+*+*+*');
  await new Promise(r => setTimeout(r, 1500));
  eq('cron pinged only devices due today', hits.map(h => h.url).sort(), ['/sub/a', '/sub/gone']);
  const h = hits.find(x => x.url === '/sub/a');
  eq('push has no payload and a TTL', [h.len, h.ttl], ['0', '86400']);
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h.auth || '');
  let sigOk = false, aud = '';
  if (m) {
    const [hd, pl, sg] = m[1].split('.');
    aud = JSON.parse(Buffer.from(pl, 'base64url')).aud;
    const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(Buffer.from(m[2], 'base64url').subarray(1, 33)), y: b64u(Buffer.from(m[2], 'base64url').subarray(33, 65)) }, format: 'jwk' });
    sigOk = crypto.verify('sha256', Buffer.from(hd + '.' + pl), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url'));
  }
  eq('VAPID JWT signature verifies, aud = push origin', [sigOk, aud], [true, ep]);
  hits.length = 0;
  await fetch(BASE + '/__scheduled?cron=0+6+*+*+*');
  await new Promise(r => setTimeout(r, 1000));
  eq('same day not sent twice; expired sub removed', hits.length, 0);
  // Push türü: service worker push adresiyle sorar (kimlik doğrulama yok, içerik yok)
  eq('push-kind after due push', await api('POST', '/v1/push-kind', null, { endpoint: ep + '/sub/a' }).then(r => r.body.kind), 'due');
  eq('push-kind unknown endpoint', (await api('POST', '/v1/push-kind', null, { endpoint: ep + '/sub/none' })).body, { kind: '', at: 0 });
  // Harcama bildirimi: banka mesajı gelen kutusuna girince yalnız spend:true cihaza, dakikada en çok bir kez; bağlantı denemesinde yok
  {
    const id2 = b64u(crypto.randomBytes(16)), t2 = b64u(crypto.randomBytes(32)), key = b64u(crypto.randomBytes(32)).slice(0, 43);
    await api('PUT', '/v1/vault/' + id2, t2, { baseVersion: 0, data: 'QUJD' });
    await api('PUT', '/v1/vault/' + id2 + '/push/devS0001', t2, { endpoint: ep + '/sub/spend', pingDays: [], spend: true });
    await api('PUT', '/v1/vault/' + id2 + '/push/devN0001', t2, { endpoint: ep + '/sub/nospend', pingDays: [] });
    await api('PUT', '/v1/vault/' + id2 + '/sms-key/u_self', t2, { keyHash: crypto.createHash('sha256').update('ft-sms|' + key).digest('hex') });
    hits.length = 0;
    await api('POST', '/v1/sms/' + key, null, { text: 'AILEKASASI-TEST 1,00 TL ' + Date.now() });
    await new Promise(r => setTimeout(r, 800));
    eq('connection test message: no spend push', hits.length, 0);
    // Reklam ve fatura hatırlatması gelen kutusuna girer ama bildirim atılmaz
    await api('POST', '/v1/sms/' + key, null, { text: "Degerli Akbankli, kartiniz ile yapacaginiz 5.000 TL ve uzeri harcamaniza 250 TL chip-para sizi bekliyor. Son gun: 30 Kasim. Ucretsiz SMS almak istemiyorsaniz 'smsistemiyorum' yazip 8885'e gonderebilirsiniz." });
    await api('POST', '/v1/sms/' + key, null, { text: '5550000000 nolu hattiniza ait faturaniz 297 TL olup son odeme tarihi 01.12.2026 dir. B002' });
    await new Promise(r => setTimeout(r, 800));
    eq('campaign / bill reminder: no spend push', hits.length, 0);
    await api('POST', '/v1/sms/' + key, null, { text: '5926 ile biten kartinizla BIM firmasindan 752,50 TL islem yapilmistir.' });
    await new Promise(r => setTimeout(r, 1000));
    eq('bank message: spend push only to opted-in device, no payload, 1h TTL', hits.map(x => [x.url, x.len, x.ttl]), [['/sub/spend', '0', '3600']]);
    eq('push-kind says spend', await api('POST', '/v1/push-kind', null, { endpoint: ep + '/sub/spend' }).then(r => r.body.kind), 'spend');
    hits.length = 0;
    await api('POST', '/v1/sms/' + key, null, { text: 'BIM firmasindan 752,50 TL tutarinda islem yapildi.' });
    await new Promise(r => setTimeout(r, 800));
    eq('same amount from another channel within 10 minutes: no second push', hits.length, 0);
    await api('POST', '/v1/sms/' + key, null, { text: '5926 ile biten kartinizla A101 firmasindan 99,90 TL islem yapilmistir.' });
    await new Promise(r => setTimeout(r, 800));
    eq('different amount within 10 minutes: pushed (every movement)', hits.map(x => x.url), ['/sub/spend']);
    // Cihaz anahtarı varsa içerik şifreli gider (RFC 8291): tutar, yön, işyeri; yalnız bu cihazın özel anahtarıyla çözülür
    const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); const authSecret = crypto.randomBytes(16);
    await api('PUT', '/v1/vault/' + id2 + '/push/devK0001', t2, { endpoint: ep + '/sub/keyed', pingDays: [], spend: true, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(authSecret) } });
    hits.length = 0;
    await api('POST', '/v1/sms/' + key, null, { text: '5926 ile biten kartinizla MIGROS TICARET isyerinde 1.245,90 TL harcama yapilmistir. Kullanilabilir limit: 2.000,00 TL' });
    await new Promise(r => setTimeout(r, 1000));
    const kh = hits.find(x => x.url === '/sub/keyed');
    let dec = null;
    if (kh && kh.body.length) {
      const b = kh.body, salt = b.subarray(0, 16), idl = b[20], as = b.subarray(21, 21 + idl), ct = b.subarray(21 + idl), ua = ecdh.getPublicKey(), sh = ecdh.computeSecret(as);
      const hk = (s, ikm, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, len));
      const ikm = hk(authSecret, sh, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
      const d = crypto.createDecipheriv('aes-128-gcm', hk(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hk(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12));
      d.setAuthTag(ct.subarray(ct.length - 16)); const p = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
      dec = JSON.parse(p.subarray(0, p.lastIndexOf(2)).toString('utf8'));
    }
    eq('keyed device: encrypted payload (aes128gcm) with amount and shop', [kh && kh.enc, dec && [dec.k, dec.a, dec.c, dec.d, dec.s]], ['aes128gcm', ['mv', 1245.9, 'TRY', 'out', 'MIGROS TICARET']]);
    eq('device without keys: still empty push', (hits.find(x => x.url === '/sub/spend') || {}).len, '0');
  }
  // Anlık eşitleme: WebSocket (belirteç alt protokolde); yazan cihaza değil diğerlerine {version} haberi
  if (typeof WebSocket !== 'undefined' && cfg.live) {
    const wsUrl = BASE.replace(/^http/, 'ws') + '/v1/vault/' + id + '/live?device=';
    const bad = await new Promise(res => { const w = new WebSocket(wsUrl + 'devA0001', ['ft', other]); w.onopen = () => { res('open'); w.close(); }; w.onerror = () => res('rejected'); });
    eq('live socket with wrong token rejected', bad, 'rejected');
    const open = (dev) => new Promise((res, rej) => { const w = new WebSocket(wsUrl + dev, ['ft', token]); const msgs = []; w.onmessage = e => msgs.push(JSON.parse(e.data)); w.onopen = () => res({ w, msgs }); w.onerror = rej; });
    const a = await open('devLiveA1'), b = await open('devLiveB1');
    const cur = (await api('GET', '/v1/vault/' + id, token)).body.version;
    await api('PUT', '/v1/vault/' + id, token, { baseVersion: cur, data: 'TElWRQ' }, { 'X-Device': 'devLiveA1' });
    await new Promise(r => setTimeout(r, 800));
    eq('other device notified of new version, writer not', [b.msgs.map(m => m.version), a.msgs.length], [[cur + 1], 0]);
    const pong = await new Promise(res => { b.w.onmessage = e => res(e.data); b.w.send('ping'); setTimeout(() => res('none'), 2000); });
    eq('keep-alive ping answered without waking hub', pong, 'pong');
    a.w.close(); b.w.close();
  }
  eq('delete vault', (await api('DELETE', '/v1/vault/' + id, token)).body, { deleted: true });
  eq('vault gone', (await api('GET', '/v1/vault/' + id, token)).status, 404);
  srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
