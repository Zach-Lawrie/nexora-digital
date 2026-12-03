/* CarePoint backup worker.
   Every 30 minutes it copies what changed in the live database (DB) into a separate backup database (BK):
   - every version of every record (docs), so any hospital can be rebuilt as it was at any time
   - the audit trail, users (daily snapshot when changed), hospital list, and uploaded files (once; files never change)
   It only ever READS the live database. It never deletes from the backup, except file data older than the retention window
   for files that were deleted in the live system (kept 180 days).
   Each run checks the copy: for every hospital the latest backed-up version of each record must match the live record's version. */

import { EmailMessage } from 'cloudflare:email';

const NOW = () => new Date().toISOString();
/* email notifications to the owner (errors, approval requests, failed backups), sent from carepointzw.app */
const MAIL_FROM = 'notifications@carepointzw.app', MAIL_TO = 'lorensomumba@gmail.com';
const b64 = (t) => btoa(String.fromCharCode(...new TextEncoder().encode(t)));
async function sendMail(env, subject, text) {
  if (!env.EMAIL) return false;
  const lines = String(text).replace(/\r?\n/g, '\r\n'), id = crypto.randomUUID();
  const raw = [`From: CarePoint <${MAIL_FROM}>`, `To: ${MAIL_TO}`, `Subject: =?UTF-8?B?${b64(String(subject).slice(0, 180))}?=`, `Date: ${new Date().toUTCString()}`, `Message-ID: <${id}@carepointzw.app>`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(lines).replace(/.{76}/g, '$&\r\n')].join('\r\n');
  await env.EMAIL.send(new EmailMessage(MAIL_FROM, MAIL_TO, raw));
  return true;
}
// a failed backup emails once, when it starts failing (not every 30 minutes)
async function mailIfNewFailure(env, detail) {
  try { const prev = await env.BK.prepare('SELECT ok FROM bk_runs ORDER BY id DESC LIMIT 1 OFFSET 1').first(); if (prev && !prev.ok) return; await sendMail(env, 'CarePoint: a backup run failed', `The CarePoint backup at ${NOW()} did not complete.\n\n${String(detail).slice(0, 1500)}\n\nOpen the owner app, System health, to see more: https://carepointzw.app/owner`); } catch (e) {}
}
const TBL = /\b(users|sessions|docs|audit|meta|files|file_chunks|docs_seq|audit_at|files_doc)\b/g;
const P = (prefix, sql) => (prefix ? sql.replace(TBL, prefix + '$1') : sql);
const BUDGET = 40; // D1 calls per run, under the free-plan limit of 50

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS bk_docs (tenant TEXT NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, deleted INTEGER NOT NULL, updated_at TEXT, updated_by TEXT, saved_at TEXT NOT NULL, PRIMARY KEY (tenant, col, id, seq))',
  'CREATE INDEX IF NOT EXISTS bk_docs_t ON bk_docs(tenant, updated_at)',
  'CREATE TABLE IF NOT EXISTS bk_audit (tenant TEXT NOT NULL, id INTEGER NOT NULL, row TEXT NOT NULL, PRIMARY KEY (tenant, id))',
  'CREATE TABLE IF NOT EXISTS bk_snap (tenant TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, hash TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (tenant, kind, at))',
  'CREATE TABLE IF NOT EXISTS bk_files (tenant TEXT NOT NULL, id TEXT NOT NULL, row TEXT NOT NULL, chunks INTEGER NOT NULL, copied INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant, id))',
  'CREATE TABLE IF NOT EXISTS bk_chunks (tenant TEXT NOT NULL, file_id TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (tenant, file_id, n))',
  'CREATE TABLE IF NOT EXISTS bk_state (tenant TEXT PRIMARY KEY, last_seq INTEGER NOT NULL DEFAULT 0, last_audit INTEGER NOT NULL DEFAULT 0, at TEXT, verified_at TEXT, ok INTEGER, detail TEXT)',
  "CREATE TABLE IF NOT EXISTS bk_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT, ok INTEGER, ms INTEGER, detail TEXT)",
];

async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }

async function run(env, kind) {
  const t0 = Date.now(); let calls = 0; const log = [];
  const DB = env.DB, BK = env.BK;
  await BK.batch(SCHEMA.map((s) => BK.prepare(s))); calls++;
  // hospital list (global tables), snapshot when it changes
  const tenants = (await DB.prepare('SELECT code, name, prefix, active, created_at, logo FROM cp_tenants ORDER BY code').all()).results; calls++;
  {
    const owner = await DB.prepare('SELECT json_group_array(json_object(\'id\',id,\'pass\',pass,\'salt\',salt)) j FROM cp_owner').first().catch(() => ({ j: '[]' })); calls++;
    const data = JSON.stringify({ tenants, owner: JSON.parse(owner.j || '[]') }), h = await sha(data);
    const last = await BK.prepare("SELECT hash FROM bk_snap WHERE tenant='*' AND kind='tenants' ORDER BY at DESC LIMIT 1").first(); calls++;
    if (!last || last.hash !== h) { await BK.prepare("INSERT INTO bk_snap(tenant,kind,at,hash,data) VALUES('*','tenants',?,?,?)").bind(NOW(), h, data).run(); calls++; }
  }
  const states = Object.fromEntries((await BK.prepare('SELECT * FROM bk_state').all()).results.map((s) => [s.tenant, s])); calls++;
  // hospitals that waited longest go first, so every hospital gets its turn even with many hospitals
  const order = tenants.slice().sort((a, b) => String((states[a.code] || {}).at || '').localeCompare(String((states[b.code] || {}).at || '')));
  for (const t of order) {
    if (calls > BUDGET - 12) { log.push(`${t.code}: next run`); continue; }
    const st = states[t.code] || { last_seq: 0, last_audit: 0 };
    let seq = st.last_seq, aud = st.last_audit, nDocs = 0, nAud = 0, nChunks = 0;
    // 1. record versions changed since the last run (data stays as text, no parsing)
    for (let k = 0; k < 4 && calls < BUDGET - 10; k++) {
      const rows = (await DB.prepare(P(t.prefix, 'SELECT col,id,seq,data,deleted,updated_at,updated_by FROM docs WHERE seq > ? ORDER BY seq LIMIT 250')).bind(seq).all()).results; calls++;
      if (!rows.length) break;
      const at = NOW();
      await BK.batch(rows.map((r) => BK.prepare('INSERT OR IGNORE INTO bk_docs(tenant,col,id,seq,data,deleted,updated_at,updated_by,saved_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(t.code, r.col, r.id, r.seq, r.data, r.deleted, r.updated_at, r.updated_by, at))); calls++;
      seq = rows[rows.length - 1].seq; nDocs += rows.length;
      if (rows.length < 250) break;
    }
    // 2. audit trail
    {
      const rows = (await DB.prepare(P(t.prefix, "SELECT id, json_object('id',id,'at',at,'user_id',user_id,'user_name',user_name,'action',action,'col',col,'doc_id',doc_id,'detail',detail) j FROM audit WHERE id > ? ORDER BY id LIMIT 400")).bind(aud).all()).results; calls++;
      if (rows.length) { await BK.batch(rows.map((r) => BK.prepare('INSERT OR IGNORE INTO bk_audit(tenant,id,row) VALUES(?,?,?)').bind(t.code, r.id, r.j))); calls++; aud = rows[rows.length - 1].id; nAud = rows.length; }
    }
    // 3. users (with password hashes, so logins survive a restore), snapshot when changed
    {
      const u = await DB.prepare(P(t.prefix, "SELECT json_group_array(json_object('id',id,'name',name,'username',username,'pass',pass,'salt',salt,'role',role,'dept',dept,'emp',emp,'active',active,'must_change',must_change,'created_at',created_at)) j FROM (SELECT * FROM users ORDER BY id)")).first(); calls++;
      const h = await sha(u.j || '[]');
      const last = await BK.prepare("SELECT hash FROM bk_snap WHERE tenant=? AND kind='users' ORDER BY at DESC LIMIT 1").bind(t.code).first(); calls++;
      if (!last || last.hash !== h) { await BK.prepare("INSERT INTO bk_snap(tenant,kind,at,hash,data) VALUES(?,'users',?,?,?)").bind(t.code, NOW(), h, u.j || '[]').run(); calls++; }
    }
    // 4. uploaded files: copy each file once (files never change after upload)
    {
      const live = (await DB.prepare(P(t.prefix, "SELECT id, chunks, json_object('id',id,'col',col,'doc_id',doc_id,'name',name,'mime',mime,'size',size,'chunks',chunks,'by_name',by_name,'at',at) j FROM files WHERE complete=1")).all()).results; calls++;
      const have = new Map((await BK.prepare('SELECT id, copied, chunks FROM bk_files WHERE tenant=?').bind(t.code).all()).results.map((r) => [r.id, r])); calls++;
      const newOnes = live.filter((f) => !have.has(f.id));
      if (newOnes.length) { await BK.batch(newOnes.map((f) => BK.prepare('INSERT OR IGNORE INTO bk_files(tenant,id,row,chunks,copied) VALUES(?,?,?,?,0)').bind(t.code, f.id, f.j, f.chunks))); calls++; newOnes.forEach((f) => have.set(f.id, { id: f.id, copied: 0, chunks: f.chunks })); }
      for (const f of [...have.values()].filter((f) => f.copied < f.chunks && live.some((l) => l.id === f.id))) {
        while (f.copied < f.chunks && calls < BUDGET - 4) {
          const c = await DB.prepare(P(t.prefix, 'SELECT hex(data) h FROM file_chunks WHERE file_id=? AND n=?')).bind(f.id, f.copied).first(); calls++;
          if (!c) break;
          await BK.batch([BK.prepare('INSERT OR REPLACE INTO bk_chunks(tenant,file_id,n,data) VALUES(?,?,?,unhex(?))').bind(t.code, f.id, f.copied, c.h), BK.prepare('UPDATE bk_files SET copied=? WHERE tenant=? AND id=?').bind(f.copied + 1, t.code, f.id)]); calls++;
          f.copied++; nChunks++;
        }
      }
    }
    // 5. check: every live record's current version must be in the backup
    const L = await DB.prepare(P(t.prefix, 'SELECT COUNT(*) n, COALESCE(SUM(seq),0) s, COALESCE(MAX(seq),0) m FROM docs')).first(); calls++;
    const Bv = await BK.prepare('SELECT COUNT(*) n, COALESCE(SUM(ms),0) s FROM (SELECT MAX(seq) ms FROM bk_docs WHERE tenant=? GROUP BY col, id)').bind(t.code).first(); calls++;
    const fl = await BK.prepare('SELECT COUNT(*) n, SUM(copied >= chunks) done FROM bk_files WHERE tenant=?').bind(t.code).first(); calls++;
    const caughtUp = seq >= L.m;
    const ok = caughtUp && L.n === Bv.n && L.s === Bv.s ? 1 : 0;
    const detail = `${L.n} records live, ${Bv.n} in backup${ok ? ' (match)' : caughtUp ? ' (MISMATCH)' : ' (still copying)'}; files ${fl.done || 0}/${fl.n || 0} copied`;
    await BK.prepare('INSERT INTO bk_state(tenant,last_seq,last_audit,at,verified_at,ok,detail) VALUES(?,?,?,?,?,?,?) ON CONFLICT(tenant) DO UPDATE SET last_seq=excluded.last_seq,last_audit=excluded.last_audit,at=excluded.at,verified_at=CASE WHEN excluded.ok=1 THEN excluded.verified_at ELSE bk_state.verified_at END,ok=excluded.ok,detail=excluded.detail')
      .bind(t.code, seq, aud, NOW(), ok ? NOW() : null, ok, detail).run(); calls++;
    log.push(`${t.code}: +${nDocs} versions, +${nAud} audit, +${nChunks} file parts; ${detail}`);
  }
  const allOk = !log.some((l) => /MISMATCH/.test(l));
  await BK.prepare('INSERT INTO bk_runs(at,kind,ok,ms,detail) VALUES(?,?,?,?,?)').bind(NOW(), kind, allOk ? 1 : 0, Date.now() - t0, log.join('\n')).run();
  await BK.prepare("DELETE FROM bk_runs WHERE at < ?").bind(new Date(Date.now() - 60 * 864e5).toISOString()).run();
  return { ok: allOk, ms: Date.now() - t0, calls, log };
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(run(env, 'scheduled').then((r) => (r && !r.ok ? mailIfNewFailure(env, (r.log || []).join('\n')) : null)).catch(async (e) => { try { await env.BK.prepare('INSERT INTO bk_runs(at,kind,ok,ms,detail) VALUES(?,?,0,0,?)').bind(NOW(), 'scheduled', 'Error: ' + e.message).run(); } catch (x) {} await mailIfNewFailure(env, 'Error: ' + e.message); })); },
  // only reachable through the service binding from the CarePoint app (no public route)
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/notify' && req.method === 'POST') { try { const b = await req.json(); return Response.json({ ok: await sendMail(env, b.subject || 'CarePoint notification', b.text || '') }); } catch (e) { return Response.json({ ok: false, error: e.message }, { status: 500 }); } }
    if (url.pathname === '/run' && req.method === 'POST') { try { return Response.json(await run(env, 'manual')); } catch (e) { return Response.json({ ok: false, error: e.message }, { status: 500 }); } }
    return new Response('Not found', { status: 404 });
  },
};
