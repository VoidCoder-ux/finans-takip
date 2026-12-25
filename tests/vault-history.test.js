// Usage: node tests/vault-history.test.js
// Sunucu: kasanın günlük şifreli kopyaları (son 7 gün). Worker'ın kendi kodu Node'da, D1 yerine node:sqlite ile çalıştırılır; ağ ve
// Cloudflare gerekmez. Gün, İstanbul saatine göre ve günün ilk değişikliğinden önceki hâl saklanır.
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');
let pass = 0, fail = 0;
function eq(label, a, e) { const ok = JSON.stringify(a) === JSON.stringify(e); ok ? pass++ : fail++; console.log((ok ? '✓' : '✗') + ' ' + label + ' => ' + JSON.stringify(a) + (ok ? '' : ' (expected ' + JSON.stringify(e) + ')')); }
const W = path.join(__dirname, '..', 'worker');
(async () => {
  const worker = (await import(pathToFileURL(path.join(W, 'src', 'index.js')).href)).default;
  const db = new DatabaseSync(':memory:');
  // Eski kurulum: vault_history tablosu yok (ilk kullanımda kendiliğinden oluşmalı)
  db.exec(fs.readFileSync(path.join(W, 'schema.sql'), 'utf8')); db.exec('DROP TABLE vault_history');
  const st = (sql, a = []) => ({ bind: (...x) => st(sql, x.map(v => v === undefined ? null : v)), first: async () => db.prepare(sql).get(...a) ?? null, all: async () => ({ results: db.prepare(sql).all(...a) }), run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: Number(r.changes) } }; } });
  const env = { DB: { prepare: s => st(s), batch: async l => { const o = []; for (const s of l) o.push(await s.run()); return o; } } };
  const RealNow = Date.now; let now = Date.parse('2027-03-01T08:00:00Z'); Date.now = () => now;
  const id = crypto.randomBytes(16).toString('base64url'), token = crypto.randomBytes(32).toString('base64url'), other = crypto.randomBytes(32).toString('base64url');
  const api = async (m, p, body, t) => { const w = []; const r = await worker.fetch(new Request('http://x/v1/vault/' + id + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (t || token) }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: x => w.push(x) }); await Promise.all(w); return { s: r.status, b: await r.json() }; };
  const put = async (v, data) => (await api('PUT', '', { baseVersion: v, data })).s;
  const days = async () => (await api('GET', '/history')).b.items.map(x => [x.day, x.version]);

  eq('kasa oluşturma: kopya yok', [await put(0, 'QTA='), await days()], [201, []]);
  now += 3600e3; await put(1, 'QTE='); now += 3600e3; await put(2, 'QTI=');
  eq('günün ilk değişikliğinden önceki hâl bir kez saklanır', await days(), [['2027-03-01', 1]]);
  eq('o günün içeriği', (await api('GET', '/history/2027-03-01')).b.data, 'QTA=');
  now = Date.parse('2027-03-01T21:30:00Z');   // İstanbul'da 2 Mart 00:30
  await put(3, 'QTM=');
  eq('gün İstanbul saatine göre değişir', await days(), [['2027-03-02', 3], ['2027-03-01', 1]]);
  eq('çakışan (eski sürümlü) yazma kopya bırakmaz', [await put(1, 'WA=='), (await days()).length], [409, 2]);
  let v = 4; for (let d = 3; d <= 12; d++) { now = Date.parse('2027-03-' + String(d).padStart(2, '0') + 'T09:00:00Z'); await put(v++, Buffer.from('gun' + d).toString('base64')); }
  const l = await days();
  eq('en yeni 7 gün kalır', [l.length, l[0][0], l[6][0]], [7, '2027-03-12', '2027-03-06']);
  eq('gün başındaki hâl, önceki günün sonudur', Buffer.from((await api('GET', '/history/2027-03-10')).b.data, 'base64').toString(), 'gun9');
  eq('yanlış belirteç ve olmayan/bozuk gün reddedilir', [(await api('GET', '/history', null, other)).s, (await api('GET', '/history/2027-01-01')).s, (await api('GET', '/history/dun')).s, (await api('DELETE', '/history')).s], [403, 404, 400, 405]);
  await api('DELETE', '');
  eq('kasa silinince kopyalar da silinir', db.prepare('SELECT COUNT(*) AS n FROM vault_history').get().n, 0);
  Date.now = RealNow;
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
