// Finans Takip eşitleme ve bildirim sunucusu (Cloudflare Worker + D1)
//
// - Uygulama dosyalarını (index.html, sw.js …) aynı adresten sunar: /v1/* dışındaki istekler statik varlıklara gider.
// - Veri uçtan uca şifrelidir: istemci AES-GCM ile şifreleyip gönderir, anahtar sunucuya hiç gelmez.
// - Kasa (vault) iyimser eşzamanlılıkla güncellenir: yazma, istemcinin bildiği sürüm güncelse kabul edilir, değilse 409.
// - Bildirim: cihaz yalnız "hangi günlerde haber verilsin" listesini gönderir. Cron o gün içeriksiz bir web push atar;
//   bildirim metnini telefondaki service worker yerel veriden oluşturur.
// - Anlık eşitleme: her kasanın bir VaultHub (Durable Object) örneği vardır; açık uygulamalar ona WebSocket ile bağlanır.
//   Bir cihaz yeni sürüm yazınca hub diğerlerine yalnız {version} haberini yollar, onlar da hemen eşitlenir.

import { readMarket, refreshMarket, isStale } from './market.js';
import { readReceipt } from './receipt.js';
import { writeReview } from './review.js';
import { postSms, putSmsKey, deleteSmsKey, listInbox, ackInbox, purgeOldSms, ensureSchema } from './sms.js';

const MAX_BODY = 2_000_000;
const ID_RE = /^[A-Za-z0-9_-]{22,64}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const B64_RE = /^[A-Za-z0-9+/=_-]*$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
// Yalnız tarayıcıların push servislerine istek atılır (sunucu keyfi adreslere istek göndermesin)
const MAX_LIVE = 20;
const PUSH_HOST_RE = /(^|\.)(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;
const MAX_DEVICES = 10;
const HISTORY_DAYS = 7;          // kasa başına saklanan günlük (şifreli) kopya sayısı
const SPEND_GAP_MS = 10 * 60_000;   // harcama bildirimi: aynı cihaza en çok 10 dakikada bir (aynı harcamanın SMS'i, bildirimi ve 5 dakika gecikmeli e-postası tek bildirim)

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/v1/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request, env) });
    try {
      const live = url.pathname.match(/^\/v1\/vault\/([A-Za-z0-9_-]{22,64})\/live$/);
      if (live) return await openLive(request, env, live[1], url);
      const res = await route(request, env, url, ctx);
      const h = new Headers(res.headers);
      for (const [k, v] of Object.entries(cors(request, env))) h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status, cors(request, env));
      console.error('api error', e && e.stack || e);
      return json({ error: 'server_error' }, 500, cors(request, env));
    }
  },

  // "0 6 * * *": günlük bildirim (09:00 İstanbul) + piyasa; diğer cron (saatlik): yalnız piyasa verileri
  async scheduled(event, env, ctx) {
    if (event.cron === '0 6 * * *') { ctx.waitUntil(sendDuePushes(env)); ctx.waitUntil(purgeOldSms(env).catch(() => {})); }
    ctx.waitUntil(refreshMarket(env).catch(e => console.warn('market', e && e.message)));
  }
};

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });
}

function cors(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  // Kimlik doğrulama çerez değil Bearer belirteci olduğundan '*' güvenlidir; yine de istenirse kökenler sınırlanabilir
  const allow = !allowed.length ? '*' : (allowed.includes(origin) ? origin : allowed[0]);
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Register-Key, X-Device',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

async function readJson(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) throw new HttpError(413, 'too_large');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'too_large');
  try { return JSON.parse(text || '{}'); } catch (e) { throw new HttpError(400, 'bad_json'); }
}

async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function bearer(request) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)$/);
  if (!m || !TOKEN_RE.test(m[1])) throw new HttpError(401, 'unauthorized');
  return m[1];
}

// Tarayıcı WebSocket'i başlık gönderemez: belirteç alt protokol olarak gelir ("ft", "<belirteç>"); URL'de/loglarda görünmez
async function openLive(request, env, id, url) {
  if (request.headers.get('Upgrade') !== 'websocket') throw new HttpError(426, 'websocket_required');
  if (!env.HUB) throw new HttpError(501, 'live_disabled');
  const protos = (request.headers.get('Sec-WebSocket-Protocol') || '').split(',').map(s => s.trim());
  const token = protos.find(p => TOKEN_RE.test(p));
  if (protos[0] !== 'ft' || !token) throw new HttpError(401, 'unauthorized');
  const row = await loadVault(env, id, token);
  if (!row) throw new HttpError(404, 'no_vault');
  const device = DEVICE_RE.test(url.searchParams.get('device') || '') ? url.searchParams.get('device') : '';
  return env.HUB.get(env.HUB.idFromName(id)).fetch('https://hub/connect?device=' + device, { headers: { Upgrade: 'websocket' } });
}

function notifyHub(env, ctx, id, version, device, type = 'version') {
  if (!env.HUB || !ctx) return;
  ctx.waitUntil(env.HUB.get(env.HUB.idFromName(id)).fetch('https://hub/notify', { method: 'POST', body: JSON.stringify({ version, device, type }) }).catch(() => {}));
}

// Kasa başına tek örnek; WebSocket Hibernation API ile boştayken ücret/bellek harcamaz
export class VaultHub {
  constructor(ctx) {
    this.ctx = ctx;
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/notify') {
      const { version, device, type } = await request.json();
      const msg = JSON.stringify(type === 'inbox' ? { type: 'inbox' } : { type: 'version', version });
      for (const ws of this.ctx.getWebSockets()) {
        if (device && this.ctx.getTags(ws).includes(device)) continue; // yazan cihaza haber gerekmez
        try { ws.send(msg); } catch (e) {}
      }
      return new Response('ok');
    }
    // Kasa başına canlı bağlantı sınırı: bir aile için fazlasıyla yeterli, kötüye kullanımı sınırlar
    const open = this.ctx.getWebSockets();
    if (open.length >= MAX_LIVE) { try { open[0].close(4000, 'too_many'); } catch (e) {} }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const device = (url.searchParams.get('device') || '').slice(0, 64);
    this.ctx.acceptWebSocket(server, device ? [device] : []);
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'ft' } });
  }
  webSocketMessage() {}
  webSocketClose(ws, code, reason) { try { ws.close(code, reason); } catch (e) {} }
  webSocketError() {}
}

async function loadVault(env, id, token) {
  const row = await env.DB.prepare('SELECT id, token_hash, version, data, updated_at FROM vaults WHERE id = ?').bind(id).first();
  if (!row) return null;
  if (!timingSafeEqualHex(await sha256Hex(token), row.token_hash)) throw new HttpError(403, 'forbidden');
  return row;
}

async function route(request, env, url, ctx) {
  const parts = url.pathname.split('/').filter(Boolean); // ['v1', ...]
  if (parts[1] === 'config' && parts.length === 2 && request.method === 'GET') {
    return json({ api: 1, vapidPublicKey: vapidPublicKey(env), registrationRequired: !!env.REGISTRATION_KEY, live: !!env.HUB, receiptAI: !!env.DEEPSEEK_API_KEY, reviewAI: !!env.DEEPSEEK_API_KEY, smsInbox: true });
  }
  // Herkese açık piyasa verisi (kişisel veri yok). Eskimişse arka planda yenilenir; ?refresh=1 yenilemeyi bekler.
  if (parts[1] === 'market' && parts.length === 2 && request.method === 'GET') {
    let m = await readMarket(env);
    const stale = ['rates', 'funds', 'cpi'].some(k => isStale(m[k], k));
    if (stale && url.searchParams.get('refresh') === '1') { await refreshMarket(env); m = await readMarket(env); }
    else if (stale && ctx) ctx.waitUntil(refreshMarket(env).catch(() => {}));
    const out = { updated: Date.now() };
    for (const k of ['rates', 'funds', 'cpi']) {
      const e = m[k] || {};
      out[k] = e.data ? Object.assign({}, e.data, { updated: e.updated }) : null;
      out[k + 'Status'] = { updated: e.updated || 0, error: e.error || '' };
    }
    return json(out, 200, { 'Cache-Control': 'public, max-age=300' });
  }
  // Banka SMS'i (iPhone Kestirmeler): anahtar adreste; yalnız gelen kutusuna ekleme yapabilir
  if (parts[1] === 'sms' && parts.length === 3) {
    if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
    const r = await postSms(env, parts[2], request);
    if (r.vault) {
      notifyHub(env, ctx, r.vault, 0, '', 'inbox');
      // Harcama bildirimi: içeriksiz push; metni telefon kendi verisinden yazar (bağlantı denemesi, reklam ve hatırlatma mesajı hariç)
      if (!r.test && r.move && ctx) ctx.waitUntil(sendSpendPushes(env, r.vault, Date.now(), r.sum).catch(e => console.warn('spend push', e && e.message)));
    }
    return json(r.body, r.status);
  }
  // Push neden geldi (service worker sorar): yalnız son push türü ve zamanı; kimlik push adresidir (tarayıcıya özel, gizli)
  if (parts[1] === 'push-kind' && parts.length === 2) {
    if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
    const body = await readJson(request), ep = String(body && body.endpoint || '');
    if (!ep || ep.length > 1000) throw new HttpError(400, 'bad_endpoint');
    await ensurePushCols(env);
    const row = await env.DB.prepare('SELECT last_kind, kind_at FROM push_subs WHERE endpoint = ?').bind(ep).first();
    return json({ kind: row && row.last_kind || '', at: row && row.kind_at || 0 });
  }
  if (parts[1] !== 'vault' || !parts[2] || !ID_RE.test(parts[2])) throw new HttpError(404, 'not_found');
  const id = parts[2];
  const token = bearer(request);

  // /v1/vault/:id
  if (parts.length === 3) {
    if (request.method === 'GET') {
      const row = await loadVault(env, id, token);
      if (!row) throw new HttpError(404, 'no_vault');
      const known = Number(url.searchParams.get('known'));
      if (Number.isInteger(known) && known === row.version) return json({ version: row.version, updatedAt: row.updated_at, unchanged: true });
      return json({ version: row.version, updatedAt: row.updated_at, data: row.data });
    }
    if (request.method === 'PUT') {
      const body = await readJson(request);
      const base = Number(body.baseVersion);
      if (!Number.isInteger(base) || base < 0) throw new HttpError(400, 'bad_version');
      if (typeof body.data !== 'string' || !body.data || body.data.length > MAX_BODY - 1000 || !B64_RE.test(body.data)) throw new HttpError(400, 'bad_data');
      const now = Date.now();
      const row = await loadVault(env, id, token);
      if (!row) {
        if (base !== 0) return json({ error: 'conflict', version: 0 }, 409);
        if (env.REGISTRATION_KEY && !timingSafeEqualHex(await sha256Hex(request.headers.get('X-Register-Key') || ''), await sha256Hex(env.REGISTRATION_KEY))) throw new HttpError(403, 'registration_required');
        const ins = await env.DB.prepare('INSERT OR IGNORE INTO vaults (id, token_hash, version, data, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)')
          .bind(id, await sha256Hex(token), body.data, now, now).run();
        if (!ins.meta.changes) return json({ error: 'conflict', version: -1 }, 409);
        notifyHub(env, ctx, id, 1, request.headers.get('X-Device') || '');
        return json({ version: 1, updatedAt: now }, 201);
      }
      const upd = await env.DB.prepare('UPDATE vaults SET data = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?')
        .bind(body.data, now, id, base).run();
      if (!upd.meta.changes) {
        const cur = await env.DB.prepare('SELECT version FROM vaults WHERE id = ?').bind(id).first();
        return json({ error: 'conflict', version: cur ? cur.version : 0 }, 409);
      }
      notifyHub(env, ctx, id, base + 1, request.headers.get('X-Device') || '');
      // Günün ilk değişikliğinden önceki hâl saklanır; hata olursa eşitleme etkilenmez
      if (row.version === base) { const h = keepHistory(env, id, row, now).catch(e => console.warn('history', e && e.message)); if (ctx) ctx.waitUntil(h); else await h; }
      return json({ version: base + 1, updatedAt: now });
    }
    if (request.method === 'DELETE') {
      const row = await loadVault(env, id, token);
      if (!row) return json({ deleted: false });
      await ensureSchema(env); await ensureHistory(env);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM vault_history WHERE vault_id = ?').bind(id),
        env.DB.prepare('DELETE FROM push_subs WHERE vault_id = ?').bind(id),
        env.DB.prepare('DELETE FROM receipt_usage WHERE vault_id = ?').bind(id),
        env.DB.prepare('DELETE FROM sms_keys WHERE vault_id = ?').bind(id),
        env.DB.prepare('DELETE FROM sms_inbox WHERE vault_id = ?').bind(id),
        env.DB.prepare('DELETE FROM sms_seen WHERE vault_id = ?').bind(id),
        env.DB.prepare('DELETE FROM vaults WHERE id = ?').bind(id)
      ]);
      return json({ deleted: true });
    }
    throw new HttpError(405, 'method_not_allowed');
  }

  // /v1/vault/:id/history (GET: günler) ve /history/:gün (GET: o günün şifreli kopyası). Anahtar sunucuda olmadığından içerik okunamaz
  if (parts[3] === 'history' && (parts.length === 4 || parts.length === 5)) {
    if (request.method !== 'GET') throw new HttpError(405, 'method_not_allowed');
    const row = await loadVault(env, id, token);
    if (!row) throw new HttpError(404, 'no_vault');
    await ensureHistory(env);
    if (parts.length === 4) {
      const rs = await env.DB.prepare('SELECT day, version, updated_at, LENGTH(data) AS size FROM vault_history WHERE vault_id = ? ORDER BY day DESC').bind(id).all();
      return json({ items: (rs.results || []).map(r => ({ day: r.day, version: r.version, updatedAt: r.updated_at, size: r.size })) });
    }
    if (!DAY_RE.test(parts[4])) throw new HttpError(400, 'bad_day');
    const h = await env.DB.prepare('SELECT version, data, updated_at FROM vault_history WHERE vault_id = ? AND day = ?').bind(id, parts[4]).first();
    if (!h) throw new HttpError(404, 'no_history');
    return json({ day: parts[4], version: h.version, updatedAt: h.updated_at, data: h.data });
  }

  // /v1/vault/:id/receipt: fişten okunan yazıyı yapay zekâyla çözümle (isteğe bağlı; DEEPSEEK_API_KEY gerekir)
  if (parts.length === 4 && parts[3] === 'receipt') {
    if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
    if (!env.DEEPSEEK_API_KEY) throw new HttpError(501, 'receipt_ai_disabled');
    const row = await loadVault(env, id, token);
    if (!row) throw new HttpError(404, 'no_vault');
    const r = await readReceipt(env, id, await readJson(request), istanbulDay());
    return json(r.body, r.status);
  }

  // /v1/vault/:id/review: ayın değerlendirmesini yapay zekâyla yazdır (isteğe bağlı; fiş okumayla aynı günlük sınır)
  if (parts.length === 4 && parts[3] === 'review') {
    if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
    if (!env.DEEPSEEK_API_KEY) throw new HttpError(501, 'review_ai_disabled');
    const row = await loadVault(env, id, token);
    if (!row) throw new HttpError(404, 'no_vault');
    const r = await writeReview(env, id, await readJson(request), istanbulDay());
    return json(r.body, r.status);
  }

  // /v1/vault/:id/sms-key/:label (PUT {keyHash} / DELETE), /v1/vault/:id/inbox (GET), /v1/vault/:id/inbox/ack (POST {ids})
  if ((parts[3] === 'sms-key' && parts.length === 5) || (parts[3] === 'inbox' && (parts.length === 4 || (parts.length === 5 && parts[4] === 'ack')))) {
    const row = await loadVault(env, id, token);
    if (!row) throw new HttpError(404, 'no_vault');
    let r;
    if (parts[3] === 'sms-key') {
      if (request.method === 'PUT') r = await putSmsKey(env, id, parts[4], await readJson(request));
      else if (request.method === 'DELETE') r = await deleteSmsKey(env, id, parts[4]);
    } else if (parts.length === 4) {
      if (request.method === 'GET') r = await listInbox(env, id);
    } else if (request.method === 'POST') r = await ackInbox(env, id, await readJson(request));
    if (!r) throw new HttpError(405, 'method_not_allowed');
    return json(r.body, r.status);
  }

  // /v1/vault/:id/push/:deviceId
  if (parts.length === 5 && parts[3] === 'push' && DEVICE_RE.test(parts[4])) {
    const device = parts[4];
    const row = await loadVault(env, id, token);
    if (!row) throw new HttpError(404, 'no_vault');
    if (request.method === 'PUT') {
      const body = await readJson(request);
      let ep;
      try { ep = new URL(String(body.endpoint || '')); } catch (e) { throw new HttpError(400, 'bad_endpoint'); }
      const insecureOk = env.ALLOW_INSECURE_PUSH === '1' && (ep.hostname === '127.0.0.1' || ep.hostname === 'localhost');
      if (!insecureOk && (ep.protocol !== 'https:' || !PUSH_HOST_RE.test(ep.hostname) || ep.username || ep.password || ep.port)) throw new HttpError(400, 'bad_endpoint');
      const cnt = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(device_id = ?) AS mine FROM push_subs WHERE vault_id = ?').bind(device, id).first();
      if (cnt && !cnt.mine && cnt.n >= MAX_DEVICES) throw new HttpError(429, 'too_many_devices');
      const days = Array.isArray(body.pingDays) ? body.pingDays.filter(d => typeof d === 'string' && DAY_RE.test(d)).slice(0, 400) : [];
      const now = Date.now();
      await ensurePushCols(env);
      // Aboneliğin şifreleme anahtarları (RFC 8291): bildirim içeriği yalnız bu cihazda çözülür; yoksa içeriksiz push
      const k = body.keys && typeof body.keys === 'object' ? body.keys : {}, okKey = (v, n) => typeof v === 'string' && v.length >= n && v.length <= 200 && /^[A-Za-z0-9_-]+=*$/.test(v);
      const p256 = okKey(k.p256dh, 80) ? k.p256dh : null, auth = okKey(k.auth, 16) ? k.auth : null;
      await env.DB.prepare(`INSERT INTO push_subs (vault_id, device_id, endpoint, ping_days, created_at, updated_at, spend, p256dh, auth) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(vault_id, device_id) DO UPDATE SET endpoint = excluded.endpoint, ping_days = excluded.ping_days, updated_at = excluded.updated_at, spend = excluded.spend, p256dh = excluded.p256dh, auth = excluded.auth`)
        .bind(id, device, ep.toString(), JSON.stringify([...new Set(days)].sort()), now, now, body.spend === true ? 1 : 0, p256, auth).run();
      return json({ ok: true, days: days.length });
    }
    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM push_subs WHERE vault_id = ? AND device_id = ?').bind(id, device).run();
      return json({ ok: true });
    }
    throw new HttpError(405, 'method_not_allowed');
  }
  throw new HttpError(404, 'not_found');
}

// ---- Günlük kopyalar ----
// Tablo ilk kullanımda kendiliğinden oluşur (güncellemeden sonra "db:init" gerekmez)
let _history = null;
function ensureHistory(env) {
  if (!_history) _history = env.DB.prepare('CREATE TABLE IF NOT EXISTS vault_history (vault_id TEXT NOT NULL, day TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (vault_id, day))')
    .run().catch(e => { _history = null; throw e; });
  return _history;
}
// Günde bir kez: o günün ilk yazmasından önceki sürüm. En yeni HISTORY_DAYS gün kalır
async function keepHistory(env, id, row, now) {
  await ensureHistory(env);
  const day = istanbulDay(now);
  if (await env.DB.prepare('SELECT 1 AS x FROM vault_history WHERE vault_id = ? AND day = ?').bind(id, day).first()) return;
  await env.DB.prepare('INSERT OR IGNORE INTO vault_history (vault_id, day, version, data, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, day, row.version, row.data, row.updated_at).run();
  await env.DB.prepare('DELETE FROM vault_history WHERE vault_id = ? AND day NOT IN (SELECT day FROM vault_history WHERE vault_id = ? ORDER BY day DESC LIMIT ?)').bind(id, id, HISTORY_DAYS).run();
}

// ---- Web Push (içeriksiz; RFC 8030 + VAPID RFC 8292) ----

// Türkiye 2016'dan beri kalıcı UTC+3
export function istanbulDay(now = Date.now()) {
  return new Date(now + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function b64url(bytes) {
  let s = ''; const a = new Uint8Array(bytes); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Genel anahtar ayrıca verilmezse gizli anahtarın (JWK) x,y değerlerinden türetilir: 0x04 || x || y
function vapidPublicKey(env) {
  if (env.VAPID_PUBLIC_KEY) return env.VAPID_PUBLIC_KEY;
  try {
    const j = JSON.parse(env.VAPID_PRIVATE_JWK || '');
    const dec = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
    const x = dec(j.x), y = dec(j.y), raw = new Uint8Array(65);
    raw[0] = 4; raw.set(x, 1); raw.set(y, 33);
    return b64url(raw);
  } catch (e) { return ''; }
}

function vapidSubject(env) {
  const s = String(env.VAPID_SUBJECT || '').trim();
  if (!s) return 'mailto:admin@example.com';
  return /^(mailto:|https:)/.test(s) ? s : 'mailto:' + s;
}

let _vapidKey = null;
async function vapidKey(env) {
  if (_vapidKey) return _vapidKey;
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  _vapidKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return _vapidKey;
}

export async function vapidAuthHeader(env, endpoint, now = Date.now()) {
  const enc = s => b64url(new TextEncoder().encode(JSON.stringify(s)));
  const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapidSubject(env) });
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await vapidKey(env), new TextEncoder().encode(unsigned));
  return 'vapid t=' + unsigned + '.' + b64url(sig) + ', k=' + vapidPublicKey(env);
}

// Eski kurulumlarda harcama bildirimi sütunları yoksa ilk kullanımda eklenir (varsa ALTER hata verir, yok sayılır)
let _pushCols = null;
export function ensurePushCols(env) {
  if (!_pushCols) _pushCols = Promise.all(['spend INTEGER NOT NULL DEFAULT 0', 'last_kind TEXT', 'kind_at INTEGER', 'p256dh TEXT', 'auth TEXT', 'last_amt REAL']
    .map(c => env.DB.prepare('ALTER TABLE push_subs ADD COLUMN ' + c).run().catch(() => {})));
  return _pushCols;
}

// ---- Şifreli push içeriği (RFC 8291, aes128gcm) ----
const b64d = s => { const t = String(s).replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(t + '==='.slice((t.length + 3) % 4)), c => c.charCodeAt(0)); };
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
export async function encryptPush(p256dh, auth, plain) {
  const ua = b64d(p256dh), secret = b64d(auth), te = new TextEncoder();
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, kp.privateKey, 256));
  const ikm = await hkdf(secret, shared, cat(te.encode('WebPush: info'), new Uint8Array([0]), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, cat(te.encode('Content-Encoding: aes128gcm'), new Uint8Array([0])), 16);
  const nonce = await hkdf(salt, ikm, cat(te.encode('Content-Encoding: nonce'), new Uint8Array([0])), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(typeof plain === 'string' ? te.encode(plain) : plain, new Uint8Array([2]))));
  const head = new Uint8Array(21); head.set(salt, 0); new DataView(head.buffer).setUint32(16, 4096); head[20] = as.length;
  return cat(head, as, ct);
}

// Banka mesajı gelen kutusuna girince: hareket bildirimini açmış cihazlara push. Cihazın anahtarı ve mesajın özeti (tutar, işyeri) varsa
// içerik şifreli gider (yalnız o cihaz çözer); yoksa içeriksiz. Aynı tutar 10 dakika içinde başka kanaldan (SMS + e-posta + bildirim)
// gelirse aynı harcamadır, yeniden bildirilmez; farklı tutar her zaman bildirilir. Özetsiz (içeriksiz) push en çok 10 dakikada bir
export async function sendSpendPushes(env, vaultId, now = Date.now(), sum = null) {
  if (!env.VAPID_PRIVATE_JWK || !vapidPublicKey(env)) return { sent: 0, removed: 0, failed: 0 };
  await ensurePushCols(env);
  const { results } = await env.DB.prepare('SELECT device_id, endpoint, p256dh, auth, last_kind, kind_at, last_amt FROM push_subs WHERE vault_id = ? AND spend = 1').bind(vaultId).all();
  let sent = 0, removed = 0, failed = 0;
  for (const s of results || []) {
    const recent = s.last_kind === 'spend' && s.kind_at && s.kind_at >= now - SPEND_GAP_MS;
    if (recent && (!sum || s.last_amt == null || Math.abs(s.last_amt - sum.a) < 0.01)) continue;
    try {
      const h = { Authorization: await vapidAuthHeader(env, s.endpoint, now), TTL: '3600', Urgency: 'high' };
      let body = null;
      if (sum && s.p256dh && s.auth) { body = await encryptPush(s.p256dh, s.auth, JSON.stringify({ k: 'mv', a: sum.a, c: sum.c, d: sum.d, s: sum.s, t: now })); h['Content-Encoding'] = 'aes128gcm'; h['Content-Type'] = 'application/octet-stream'; }
      else h['Content-Length'] = '0';
      const res = await fetch(s.endpoint, { method: 'POST', headers: h, body });
      if (res.status === 404 || res.status === 410) { await env.DB.prepare('DELETE FROM push_subs WHERE vault_id = ? AND device_id = ?').bind(vaultId, s.device_id).run(); removed++; }
      else if (res.ok) { await env.DB.prepare('UPDATE push_subs SET last_kind = ?, kind_at = ?, last_amt = ? WHERE vault_id = ? AND device_id = ?').bind('spend', now, sum ? sum.a : null, vaultId, s.device_id).run(); sent++; }
      else { failed++; console.warn('spend push', res.status); }
    } catch (e) { failed++; console.warn('spend push error', e && e.message); }
  }
  return { sent, removed, failed };
}

export async function sendDuePushes(env, now = Date.now()) {
  if (!env.VAPID_PRIVATE_JWK || !vapidPublicKey(env)) { console.warn('VAPID anahtarı yok; push atlanıyor'); return { sent: 0, removed: 0, failed: 0 }; }
  await ensurePushCols(env);
  const today = istanbulDay(now);
  const { results } = await env.DB.prepare(`SELECT vault_id, device_id, endpoint FROM push_subs
    WHERE ping_days LIKE ? AND (last_sent IS NULL OR last_sent <> ?)`).bind('%"' + today + '"%', today).all();
  let sent = 0, removed = 0, failed = 0;
  for (const s of results || []) {
    try {
      const res = await fetch(s.endpoint, { method: 'POST', headers: { Authorization: await vapidAuthHeader(env, s.endpoint, now), TTL: '86400', Urgency: 'normal', 'Content-Length': '0' } });
      if (res.status === 404 || res.status === 410) {
        await env.DB.prepare('DELETE FROM push_subs WHERE vault_id = ? AND device_id = ?').bind(s.vault_id, s.device_id).run(); removed++;
      } else if (res.ok) {
        await env.DB.prepare('UPDATE push_subs SET last_sent = ?, last_kind = ?, kind_at = ? WHERE vault_id = ? AND device_id = ?').bind(today, 'due', now, s.vault_id, s.device_id).run(); sent++;
      } else { failed++; console.warn('push', res.status, await res.text().catch(() => '')); }
    } catch (e) { failed++; console.warn('push error', e && e.message); }
  }
  return { sent, removed, failed };
}
