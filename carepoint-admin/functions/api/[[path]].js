// CarePoint Admin API: sign-in, role permissions, offline sync, users, backup.
// Data lives in one D1 table of documents. Each write bumps a sequence number so devices can pull only what changed.

const enc = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const rid = (n = 16) => hex(crypto.getRandomValues(new Uint8Array(n)));
async function hashPw(pw, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, k, 256));
}
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
const E = (msg, s = 400) => J({ error: msg }, s);
const now = () => new Date().toISOString();

/* ---------------- roles and permissions ---------------- */
const ROLES = {
  admin: 'Administrator', nic: 'Nurse in charge', doctor: 'Doctor', reception: 'Receptionist', records: 'Records clerk',
  pharmacist: 'Pharmacist', lab: 'Lab technician', dept: 'Department staff', cashier: 'Cashier', accounts: 'Accounts & claims',
  store: 'Storekeeper', kiosk: 'Kiosk attendant', transport: 'Transport officer',
};
// roles tied to one department (set on their login): they only see that department's patients and stock use
const DEPT_ROLES = ['dept', 'lab'];
const deptScope = (f) => Object.fromEntries(DEPT_ROLES.map((r) => [r, f]));
const ALL = Object.keys(ROLES);
const MONEY = ['admin', 'accounts'];
const STOCKCOST = ['admin', 'store', 'accounts', 'kiosk', 'pharmacist'];
// cashiers record money coming in and bank deposits; they can read the cash book but not record payments out
const cashierEntry = (d) => d && (d.kind === 'Income' || /^Bank deposit/.test(d.category || ''));
const isKiosk = (d) => d && (d.cat === 'kiosk');
const ownDept = (d, u) => d && u.dept && d.dept === u.dept;
const ownEmp = (d, u) => d && u.emp && d.emp === u.emp;
const INBOX = ['admin', 'nic', 'records', 'reception'];
// a message is visible to its sender and to whoever it is addressed to (a person, a role, a department, everyone, or the patients inbox)
const msgFor = (d, u) => d && (d.by === u.id || d.to === 'all' || d.to === 'user:' + u.id || d.to === 'role:' + u.role || (u.dept && d.to === 'dept:' + u.dept) || ((d.to === 'patients' || String(d.to || '').startsWith('patient:')) && INBOX.includes(u.role)));
const ownApproval = (d, u) => d && d.by === u.id;
// r/w: roles allowed. scope: per-role rule a document must pass. strip: field -> roles allowed to see it.
const COLS = {
  settings: { r: ALL, w: ['admin'] },
  items: { r: ALL, w: ['admin', 'store', 'kiosk', 'pharmacist'], wscope: { kiosk: isKiosk }, strip: { price: STOCKCOST, cost: STOCKCOST } },
  moves: { r: ['admin', 'store', 'nic', 'accounts', 'kiosk', 'dept', 'lab', 'pharmacist'], w: ['admin', 'store', 'kiosk', 'nic', 'pharmacist'], scope: { kiosk: isKiosk }, wscope: { kiosk: isKiosk, nic: (d) => d.type === 'out' }, strip: { unit_price: STOCKCOST, total: STOCKCOST, amount: STOCKCOST, patient: ['admin', 'store', 'nic', 'accounts', 'kiosk'], taken_by: ['admin', 'store', 'nic', 'accounts', 'kiosk'], received_by: ['admin', 'store', 'nic', 'accounts', 'kiosk'], note: ['admin', 'store', 'nic', 'accounts', 'kiosk'], invoice: ['admin', 'store', 'nic', 'accounts', 'kiosk'], batch: ['admin', 'store', 'nic', 'accounts', 'kiosk'] } },
  counts: { r: ['admin', 'store', 'nic', 'accounts', 'kiosk', 'pharmacist'], w: ['admin', 'store', 'nic', 'kiosk', 'pharmacist'], scope: { kiosk: isKiosk }, wscope: { kiosk: isKiosk } },
  suppliers: { r: ['admin', 'store', 'accounts', 'kiosk', 'pharmacist'], w: ['admin', 'store'] },
  orders: { r: ['admin', 'store', 'accounts', 'pharmacist'], w: ['admin', 'store'] },
  requests: { r: ['admin', 'store', 'nic', 'dept', 'lab', 'pharmacist', 'doctor'], w: ['admin', 'store', 'nic', 'dept', 'lab', 'pharmacist', 'doctor'], scope: deptScope(ownDept), wscope: { ...deptScope((d, u) => ownDept(d, u) && ['pending', 'cancelled'].includes(d.status)), doctor: (d) => d && ['pending', 'cancelled'].includes(d.status) } },
  deptuse: { r: ['admin', 'store', 'nic', 'dept', 'lab', 'pharmacist', 'doctor'], w: ['admin', 'nic', 'dept', 'lab'], scope: deptScope(ownDept), wscope: deptScope(ownDept) },
  theatres: { r: ['admin', 'accounts', 'nic', 'records', 'doctor'], w: ['admin', 'accounts', 'nic', 'records', 'doctor'], strip: { paid: MONEY, claimed: MONEY, aid_paid: MONEY, admit_amount: MONEY, payments: MONEY } },
  claims: { r: MONEY, w: MONEY },
  cash: { r: [...MONEY, 'cashier'], w: [...MONEY, 'cashier'], wscope: { cashier: cashierEntry } },
  cashclose: { r: [...MONEY, 'cashier'], w: [...MONEY, 'cashier'] },
  petty: { r: MONEY, w: MONEY },
  assets: { r: ['admin', 'store', 'nic', 'accounts', 'transport'], w: ['admin', 'store'], strip: { cost: MONEY } },
  repairs: { r: ALL, w: ALL },
  vehicles: { r: ['admin', 'transport', 'accounts'], w: ['admin', 'transport'] },
  fuel: { r: ['admin', 'transport', 'accounts'], w: ['admin', 'transport'] },
  trips: { r: ['admin', 'transport', 'accounts'], w: ['admin', 'transport'] },
  employees: { r: ['admin', 'nic'], w: ['admin'], strip: { id_number: ['admin'], nok_phone: ['admin', 'nic'], salary: ['admin'] } },
  leave: { r: ['admin', 'nic'], w: ['admin', 'nic'] },
  attendance: { r: ALL, w: ALL, scope: Object.fromEntries(ALL.filter((r) => !['admin', 'nic'].includes(r)).map((r) => [r, ownEmp])), wscope: Object.fromEntries(ALL.filter((r) => !['admin', 'nic'].includes(r)).map((r) => [r, ownEmp])) },
  meetings: { r: ['admin', 'nic', 'accounts', 'store'], w: ['admin', 'nic'] },
  goals: { r: ['admin', 'nic'], w: ['admin'] },
  patients: { r: ['admin', 'nic', 'records', 'accounts', 'dept', 'lab', 'doctor', 'reception', 'pharmacist'], w: ['admin', 'nic', 'records', 'dept', 'lab', 'doctor', 'reception'], scope: deptScope(ownDept), wscope: deptScope(ownDept) },
  births: { r: ['admin', 'nic', 'records', 'dept', 'doctor', 'reception'], w: ['admin', 'nic', 'records', 'dept', 'doctor'] },
  licences: { r: ['admin', 'nic', 'store', 'accounts'], w: ['admin'], strip: { cost: MONEY } },
  register: { r: ['admin', 'nic', 'records', 'accounts', 'dept', 'lab', 'doctor', 'reception', 'pharmacist', 'cashier'], w: ['admin', 'nic', 'records', 'reception', 'doctor'] },
  appts: { r: ['admin', 'nic', 'records', 'accounts', 'dept', 'lab', 'doctor', 'reception'], w: ['admin', 'nic', 'records', 'dept', 'lab', 'doctor', 'reception'], scope: deptScope(ownDept), wscope: deptScope(ownDept) },
  invoices: { r: ['admin', 'accounts', 'records', 'reception', 'cashier'], w: ['admin', 'accounts', 'records', 'reception', 'cashier'] },
  rosters: { r: ALL, w: ['admin', 'nic'] },
  messages: { r: ALL, w: ALL, scope: Object.fromEntries(ALL.map((r) => [r, msgFor])), wscope: Object.fromEntries(ALL.map((r) => [r, (d, u) => d && d.by === u.id])) },
  approvals: { r: ['admin', 'accounts', 'nic', 'store', 'records', 'reception', 'cashier', 'pharmacist', 'doctor'], w: ['admin', 'accounts', 'nic', 'store', 'records', 'reception', 'cashier', 'pharmacist', 'doctor'], scope: { accounts: (d, u) => true, nic: ownApproval, store: ownApproval, records: ownApproval, reception: ownApproval, cashier: ownApproval, pharmacist: ownApproval, doctor: ownApproval }, wscope: { accounts: (d, u) => ownApproval(d, u) && d.status === 'pending', nic: (d, u) => ownApproval(d, u) && d.status === 'pending', store: (d, u) => ownApproval(d, u) && d.status === 'pending', records: (d, u) => ownApproval(d, u) && d.status === 'pending', ...Object.fromEntries(['reception', 'cashier', 'pharmacist', 'doctor'].map((r) => [r, (d, u) => ownApproval(d, u) && d.status === 'pending'])) } },
};
const canR = (col, u, d) => { const c = COLS[col]; if (!c || !c.r.includes(u.role)) return false; const f = c.scope && c.scope[u.role]; return !f || !d || f(d, u); };
const canW = (col, u, d) => { const c = COLS[col]; if (!c || !c.w.includes(u.role)) return false; const f = (c.wscope && c.wscope[u.role]) || (c.scope && c.scope[u.role]); return !f || f(d, u); };
function strip(col, u, d) {
  const s = COLS[col].strip; if (!s || !d) return d;
  const o = { ...d }; for (const [k, roles] of Object.entries(s)) if (!roles.includes(u.role)) delete o[k];
  return o;
}
// keep hidden fields when a role that cannot see them saves the document
function keepHidden(col, u, oldD, newD) {
  const s = COLS[col].strip; if (!s || !oldD) return newD;
  for (const [k, roles] of Object.entries(s)) if (!roles.includes(u.role) && k in oldD) newD[k] = oldD[k];
  return newD;
}
const PERMS = Object.fromEntries(Object.entries(COLS).map(([k, c]) => [k, { r: c.r, w: c.w }]));

/* ---------------- helpers ---------------- */
async function nextSeq(env) {
  const r = await env.DB.prepare("INSERT INTO meta(k,v) VALUES('seq','1') ON CONFLICT(k) DO UPDATE SET v=CAST(v AS INTEGER)+1 RETURNING v").first();
  return Number(r.v);
}
async function audit(env, u, action, col, id, detail) {
  await env.DB.prepare('INSERT INTO audit(user_id,user_name,action,col,doc_id,detail) VALUES(?,?,?,?,?,?)').bind(u ? u.id : null, u ? u.name : null, action, col || null, id || null, detail ? String(detail).slice(0, 500) : null).run();
}
function cookie(token, maxAge) { return `cp_s=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`; }
const pubUser = (u) => ({ id: u.id, name: u.name, username: u.username, role: u.role, dept: u.dept || '', emp: u.emp || '', active: !!u.active, must_change: !!u.must_change, last_login: u.last_login, created_at: u.created_at });
async function currentUser(env, req) {
  const m = /(?:^|;\s*)cp_s=([a-f0-9]{64})/.exec(req.headers.get('cookie') || ''); if (!m) return null;
  const s = await env.DB.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1').bind(m[1], Date.now()).first();
  return s ? { ...s, token: m[1] } : null;
}

/* ---------- small key-value store in each hospital's meta table ---------- */
const getMeta = async (env, k) => { const r = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind(k).first(); if (!r) return null; try { return JSON.parse(r.v); } catch (e) { return r.v; } };
const setMeta = (env, k, v) => env.DB.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, JSON.stringify(v)).run();
const delMeta = (env, k) => env.DB.prepare('DELETE FROM meta WHERE k=?').bind(k).run();

/* ---------- 2-step login: authenticator app codes (TOTP, RFC 6238) and one-time backup codes ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32enc(bytes) { let bits = 0, val = 0, out = ''; for (const b of bytes) { val = ((val << 8) | b) & 0xffff; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) out += B32[(val << (5 - bits)) & 31]; return out; }
function b32dec(s) { let bits = 0, val = 0; const out = []; for (const c of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) { val = ((val << 5) | B32.indexOf(c)) & 0xffff; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(out); }
async function totpAt(secret, step) {
  const key = await crypto.subtle.importKey('raw', b32dec(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new ArrayBuffer(8), dv = new DataView(msg); dv.setUint32(0, Math.floor(step / 4294967296)); dv.setUint32(4, step >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg)), o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
async function totpOk(secret, code) { code = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(code)) return false; const st = Math.floor(Date.now() / 30000); for (const d of [-1, 0, 1]) if ((await totpAt(secret, st + d)) === code) return true; return false; }
const sha256 = async (s) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
const newBackupCodes = () => Array.from({ length: 8 }, () => rid(2) + '-' + rid(2));
// checks an authenticator code or a backup code; a used backup code is removed. store: { get(), set(v) }
async function mfaCheck(store, code) {
  const m = await store.get(); if (!m || !m.on) return false;
  if (await totpOk(m.secret, code)) return true;
  const c = String(code || '').trim().toLowerCase(), h = await sha256(c), i = (m.codes || []).indexOf(h);
  if (i >= 0) { m.codes.splice(i, 1); await store.set(m); return 'backup'; }
  return false;
}
const otpUri = (label, account, secret) => `otpauth://totp/${encodeURIComponent(label)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(label)}&digits=6&period=30`;
async function startSession(env, u) {
  const token = rid(32), days = 30;
  await env.DB.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').bind(token, u.id, Date.now() + days * 864e5).run();
  await env.DB.prepare('UPDATE users SET last_login=? WHERE id=?').bind(now(), u.id).run();
  await env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(Date.now()).run();
  await audit(env, u, 'login');
  return J({ user: pubUser(u) }, 200, { 'set-cookie': cookie(token, days * 86400) });
}
const mfaStore = (env, uid) => ({ get: () => getMeta(env, 'mfa:' + uid), set: (v) => setMeta(env, 'mfa:' + uid, v) });
const mfaRequired = async (env, u) => u.role === 'admin' && (await getMeta(env, 'cfg:mfa_admin')) === 1;


/* ---------- patient portal helpers ---------- */
const fkey = (f) => String(f || '').trim().toLowerCase().slice(0, 40);
async function regByFileNo(env, file) {
  return env.DB.prepare("SELECT id, data FROM docs WHERE col='register' AND deleted=0 AND lower(trim(json_extract(data,'$.file_no')))=? LIMIT 1").bind(fkey(file)).first();
}
async function putDoc(env, col, id, data, byName) {
  const seq = await nextSeq(env), t = now();
  await env.DB.prepare('INSERT INTO docs(col,id,data,seq,deleted,updated_at,updated_by) VALUES(?,?,?,?,0,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, seq=excluded.seq, deleted=0, updated_at=excluded.updated_at, updated_by=excluded.updated_by')
    .bind(col, id, JSON.stringify(data), seq, t, byName).run();
}
const pcookie = (t, age) => `cp_p=${t}; Path=/api/p; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
async function patientOf(env, req) {
  const m = /(?:^|;\s*)cp_p=([a-f0-9]{48})/.exec(req.headers.get('cookie') || ''); if (!m) return null;
  const s = await getMeta(env, 'ps:' + m[1]); if (!s || s.exp < Date.now()) return null;
  const pp = await getMeta(env, 'pp:' + s.file); if (!pp || pp.v !== s.v) return null;
  const r = await regByFileNo(env, s.file); if (!r) return null;
  return { token: m[1], file: s.file, reg: { id: r.id, ...JSON.parse(r.data) } };
}
const PUBLIC_REG = ['file_no', 'name', 'sex', 'dob', 'phone', 'phone2', 'email', 'area', 'address', 'nok', 'nok_phone', 'aid', 'member_no', 'allergies', 'blood', 'consent_whatsapp', 'consent_share'];

async function body(req) { try { const t = await req.text(); if (t.length > 4e6) throw 0; return t ? JSON.parse(t) : {}; } catch (e) { return null; } }
const clean = (s, n = 120) => String(s ?? '').trim().slice(0, n);
async function makeUser(env, b, by) {
  const username = clean(b.username, 40).toLowerCase(), name = clean(b.name, 80), role = b.role;
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error('Username: 3 to 40 letters, numbers, dot or dash.');
  if (!name) throw new Error('Enter the person’s name.');
  if (!ROLES[role]) throw new Error('Choose a role.');
  if (DEPT_ROLES.includes(role) && !clean(b.dept)) throw new Error(ROLES[role] + 's need a department.');
  const pw = b.password || rid(4);
  if (pw.length < 8) throw new Error('Password must be at least 8 characters.');
  const salt = rid(8), id = 'u' + rid(6);
  await env.DB.prepare('INSERT INTO users(id,name,username,pass,salt,role,dept,emp,must_change) VALUES(?,?,?,?,?,?,?,?,1)')
    .bind(id, name, username, await hashPw(pw, salt), salt, role, clean(b.dept) || null, clean(b.emp, 40) || null).run();
  await audit(env, by, 'user.create', 'users', id, `${username} (${role})`);
  return { id, password: pw };
}

/* ---------------- owner approval of logins (access keys) ----------------
   A login made by a hospital administrator can sign in but cannot use the system until the owner
   issues an access key and the person enters it. Logins with no row here (made before this, or by the
   owner) count as approved. The owner can pause anyone; keys can run for a set number of days. */
async function accessOf(DB, code, uid) {
  const r = await DB.prepare('SELECT * FROM cp_access WHERE code=? AND uid=?').bind(code, uid).first();
  if (!r) return { status: 'active', expires: null };
  const st = r.status === 'active' && r.expires && r.expires < now() ? 'expired' : r.status;
  return { status: st, expires: r.expires || null, days: r.days, issued: !!r.akey };
}
// logins per hospital: billable = active logins with approved, unexpired access
async function userCounts(DB, h) {
  const ac = Object.fromEntries((await DB.prepare('SELECT uid, status, expires FROM cp_access WHERE code=?').bind(h.code).all()).results.map((r) => [r.uid, r]));
  const c = { total: 0, billable: 0, waiting: 0, paused: 0, disabled: 0 };
  for (const x of (await scoped(DB, h.prefix).prepare('SELECT id, active FROM users').all()).results) {
    const a = ac[x.id], st = !a ? 'active' : a.status === 'active' && a.expires && a.expires < now() ? 'expired' : a.status; c.total++;
    if (!x.active) c.disabled++; else if (st === 'active') c.billable++; else if (st === 'paused') c.paused++; else c.waiting++;
  }
  return c;
}
/* email notifications to the owner (sent through the backup worker, which can send from carepointzw.app) */
const OWNER_URL = 'https://carepointzw.app/owner';
function notify(env, subject, text) {
  if (!env.BACKUP) return;
  const p = env.BACKUP.fetch('https://backup/notify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subject, text }) }).catch(() => {});
  if (env.WAIT) env.WAIT(p);
}
const KEYCH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newKey = () => { const b = crypto.getRandomValues(new Uint8Array(8)); const c = [...b].map((x) => KEYCH[x % KEYCH.length]).join(''); return 'CP-' + c.slice(0, 4) + '-' + c.slice(4); };
const normKey = (k) => String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const ACCESS_MSG = { pending: 'Your login is waiting for an access key.', issued: 'Enter your access key to start using CarePoint.', expired: 'Your access key has run out. Ask for a new one.', paused: 'Your access is paused. Please contact your administrator or support@carepointzw.app.' };

/* ---------------- routes ---------------- */
async function handle(req, env, H) {
  const url = new URL(req.url), p = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, ''), m = req.method;
  if (m !== 'GET' && m !== 'HEAD') {
    const o = req.headers.get('origin'); if (o && new URL(o).host !== url.host) return E('Cross-site request blocked.', 403);
    if (!/application\/json/.test(req.headers.get('content-type') || '')) return E('Send JSON.', 415);
  }

  if (p === 'setup' && m === 'GET') { const n = await env.DB.prepare('SELECT COUNT(*) n FROM users').first(); return J({ needed: !n.n }); }
  if (p === 'setup' && m === 'POST') {
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM users').first(); if (n.n) return E('Already set up.', 409);
    const b = await body(req); if (!b) return E('Bad request.');
    if (!env.SETUP_CODE || b.code !== env.SETUP_CODE) return E('Wrong setup code.', 403);
    try { await makeUser(env, { ...b, role: 'admin' }, null); } catch (e) { return E(e.message); }
    await env.DB.prepare("UPDATE users SET must_change=0 WHERE role='admin'").run();
    return J({ ok: true });
  }
  if (p === 'login' && m === 'POST') {
    const b = await body(req); if (!b) return E('Bad request.');
    const username = clean(b.username, 40).toLowerCase(), fk = 'fail:' + username;
    if (env.LOG) env.LOG.username = username;
    const f = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind(fk).first();
    const fails = f ? JSON.parse(f.v) : { n: 0, t: 0 };
    if (fails.n >= 8 && Date.now() - fails.t < 15 * 60e3) return E('Too many wrong passwords. Wait 15 minutes, or ask the administrator to reset it.', 429);
    const u = await env.DB.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
    if (!u || !u.active || (await hashPw(String(b.password || ''), u.salt)) !== u.pass) {
      await env.DB.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(fk, JSON.stringify({ n: (Date.now() - fails.t < 15 * 60e3 ? fails.n : 0) + 1, t: Date.now() })).run();
      return E('Wrong username or password.', 401);
    }
    await env.DB.prepare('DELETE FROM meta WHERE k=?').bind(fk).run();
    if (env.LOG) env.LOG.username = username;
    const mf = await getMeta(env, 'mfa:' + u.id);
    if (mf && mf.on) {
      const ticket = rid(16); await setMeta(env, 'mfat:' + ticket, { uid: u.id, exp: Date.now() + 5 * 60e3, tries: 0 });
      if (env.LOG) env.LOG.stage = 'password ok, code needed';
      return J({ mfa: true, ticket });
    }
    return startSession(env, u);
  }
  if (p === 'login/mfa' && m === 'POST') {
    const b = await body(req); if (!b || !/^[a-f0-9]{32}$/.test(String(b.ticket || ''))) return E('Bad request.');
    const tk = 'mfat:' + b.ticket, t = await getMeta(env, tk);
    if (!t || t.exp < Date.now()) { if (t) await delMeta(env, tk); return E('Sign-in timed out. Enter your password again.', 401); }
    const u = await env.DB.prepare('SELECT * FROM users WHERE id=? AND active=1').bind(t.uid).first(); if (!u) return E('Sign-in timed out. Enter your password again.', 401);
    if (env.LOG) env.LOG.username = u.username;
    const ok = await mfaCheck(mfaStore(env, u.id), b.code);
    if (!ok) { t.tries++; if (t.tries >= 5) { await delMeta(env, tk); return E('Too many wrong codes. Enter your password again.', 429); } await setMeta(env, tk, t); return E('That code is not right. Check the time on your phone and try the newest code.', 401); }
    await delMeta(env, tk);
    if (ok === 'backup') await audit(env, u, 'mfa.backup_code_used');
    return startSession(env, u);
  }


  /* ---- patient portal (patients sign in with file number + PIN given by the hospital) ---- */
  if (p.startsWith('p/')) {
    if (p === 'p/login' && m === 'POST') {
      const b = await body(req); if (!b) return E('Bad request.');
      const file = fkey(b.file_no), pp = await getMeta(env, 'pp:' + file);
      if (env.LOG) env.LOG.username = 'patient:' + file;
      if (pp && pp.fails >= 6 && Date.now() - pp.fail_t < 30 * 60e3) return E('Too many wrong PINs. Wait 30 minutes or ask the hospital for a new PIN.', 429);
      if (!pp || !pp.on || (await hashPw(String(b.pin || '').trim(), pp.salt)) !== pp.hash) { if (pp) { pp.fails = (Date.now() - (pp.fail_t || 0) < 30 * 60e3 ? pp.fails || 0 : 0) + 1; pp.fail_t = Date.now(); await setMeta(env, 'pp:' + file, pp); } return E('File number or PIN is not right.', 401); }
      pp.fails = 0; pp.last = now(); await setMeta(env, 'pp:' + file, pp);
      await env.DB.prepare("DELETE FROM meta WHERE k LIKE 'ps:%' AND json_extract(v,'$.exp') < ?").bind(Date.now()).run();
      const token = rid(24); await setMeta(env, 'ps:' + token, { file, v: pp.v, exp: Date.now() + 12 * 3600e3 });
      return J({ ok: true }, 200, { 'set-cookie': pcookie(token, 12 * 3600) });
    }
    const P = await patientOf(env, req);
    if (p === 'p/logout' && m === 'POST') { if (P) await delMeta(env, 'ps:' + P.token); return J({ ok: true }, 200, { 'set-cookie': pcookie('', 0) }); }
    if (!P) return E('Please sign in.', 401);
    const who = P.reg.name + ' (patient)', fileQ = (col) => env.DB.prepare(`SELECT id, data FROM docs WHERE col='${col}' AND deleted=0 AND lower(trim(json_extract(data,'$.file_no')))=?`).bind(P.file).all();
    if (p === 'p/me' && m === 'GET') {
      const appts = (await fileQ('appts')).results.map((r) => { const d = JSON.parse(r.data); return { id: r.id, date: d.date, time: d.time, type: d.type, dept: d.dept, clinician: d.clinician, status: d.status, reason: d.reason }; });
      const invoices = (await fileQ('invoices')).results.map((r) => { const d = JSON.parse(r.data); return { id: r.id, no: d.no, date: d.date, total: d.total, paid: d.paid, status: d.status, payer: d.payer, lines: (d.lines || []).map((l) => ({ item: l.item, qty: l.qty, price: l.price })), discount: d.discount, payments: (d.payments || []).map((x) => ({ date: x.date, amount: x.amount, method: x.method })) }; }).filter((v) => v.status !== 'Cancelled');
      const files = (await env.DB.prepare("SELECT id, name, mime, size, at, by_name FROM files WHERE col='register' AND doc_id=? AND complete=1 ORDER BY at DESC").bind(P.reg.id).all()).results;
      const thread = 'patient:' + P.file, msgs = (await env.DB.prepare("SELECT data FROM docs WHERE col='messages' AND deleted=0 AND (json_extract(data,'$.to')=? OR json_extract(data,'$.by')=?)").bind(thread, thread).all()).results.map((r) => { const d = JSON.parse(r.data); return { at: d.at, subject: d.subject, body: d.body, mine: d.by === thread, from: d.by === thread ? 'You' : d.from_name || d.by_name || H.name }; });
      const profile = Object.fromEntries(PUBLIC_REG.map((k) => [k, P.reg[k] ?? '']));
      return J({ hospital: H, profile, appts, invoices, files, messages: msgs.sort((a, b) => String(a.at).localeCompare(String(b.at))), depts: ((await env.DB.prepare("SELECT data FROM docs WHERE col='settings' AND id='main'").first()) ? JSON.parse((await env.DB.prepare("SELECT data FROM docs WHERE col='settings' AND id='main'").first()).data).departments : null) || [] });
    }
    if (p === 'p/appt' && m === 'POST') {
      const b = await body(req); if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ''))) return E('Choose a date.');
      if (b.date < now().slice(0, 10)) return E('Choose a date from today onwards.');
      const pending = (await fileQ('appts')).results.filter((r) => JSON.parse(r.data).status === 'Requested').length; if (pending >= 3) return E('You already have 3 requests waiting. The hospital will contact you.');
      const id = 'ap' + rid(6);
      await putDoc(env, 'appts', id, { id, date: b.date, time: clean(b.time, 5), type: clean(b.type, 40) || 'Consultation', dept: clean(b.dept, 60), reason: clean(b.reason, 300), status: 'Requested', source: 'portal', file_no: P.reg.file_no, name: P.reg.name, phone: P.reg.phone || '', by: 'patient:' + P.file, by_name: who, at: now() }, who);
      return J({ ok: true });
    }
    if (p === 'p/appt/cancel' && m === 'POST') {
      const b = await body(req), r = await env.DB.prepare("SELECT data FROM docs WHERE col='appts' AND id=? AND deleted=0").bind(clean(b && b.id, 30)).first(); if (!r) return E('Not found.', 404);
      const d = JSON.parse(r.data); if (fkey(d.file_no) !== P.file || !['Requested', 'Booked', 'Confirmed'].includes(d.status)) return E('This appointment can’t be cancelled online. Please call the hospital.');
      await putDoc(env, 'appts', d.id, { ...d, status: 'Cancelled', notes: [d.notes, 'Cancelled by the patient online'].filter(Boolean).join('. ') }, who); return J({ ok: true });
    }
    if (p === 'p/message' && m === 'POST') {
      const b = await body(req); const text = clean(b && b.body, 2000); if (!text) return E('Write your message.');
      const id = 'pm' + rid(6); await putDoc(env, 'messages', id, { id, to: 'patients', subject: clean(b.subject, 120) || 'Message from a patient', body: text, by: 'patient:' + P.file, by_name: who, from_name: P.reg.name, thread: 'patient:' + P.file, at: now() }, who);
      return J({ ok: true });
    }
    if (p === 'p/profile' && m === 'POST') {
      const b = await body(req); if (!b) return E('Bad request.');
      const upd = {}; ['phone', 'phone2', 'email', 'area', 'address', 'nok', 'nok_phone'].forEach((k) => { if (k in b) upd[k] = clean(b[k], 120); }); ['consent_whatsapp', 'consent_share'].forEach((k) => { if (k in b) upd[k] = !!b[k]; });
      const r = await env.DB.prepare("SELECT data FROM docs WHERE col='register' AND id=?").bind(P.reg.id).first(); const d = JSON.parse(r.data);
      await putDoc(env, 'register', P.reg.id, { ...d, ...upd, edited_by: who, edited_at: now() }, who);
      await audit(env, null, 'patient.profile', 'register', P.reg.id, P.reg.file_no + ' updated their details');
      return J({ ok: true });
    }
    if (p === 'p/upload' && m === 'POST') {
      const b = await body(req); if (!b || !b.data) return E('Choose a file.');
      const mime = String(b.mime || ''); if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(mime)) return E('Send a PDF or a photo (JPG or PNG).');
      let bin; try { bin = Uint8Array.from(atob(String(b.data)), (c) => c.charCodeAt(0)); } catch (e) { return E('That file could not be read.'); }
      if (bin.length > 3 * 1024 * 1024) return E('The file is too big. Up to 3 MB.');
      const id = 'f' + rid(8), CH = 700 * 1024, n = Math.ceil(bin.length / CH);
      for (let i = 0; i < n; i++) await env.DB.prepare('INSERT INTO file_chunks(file_id,n,data) VALUES(?,?,?)').bind(id, i, bin.slice(i * CH, (i + 1) * CH)).run();
      await env.DB.prepare('INSERT INTO files(id,col,doc_id,name,mime,size,chunks,complete,by_name) VALUES(?,?,?,?,?,?,?,1,?)').bind(id, 'register', P.reg.id, clean(b.name, 120) || 'document', mime, bin.length, n, who).run();
      await audit(env, null, 'patient.upload', 'register', P.reg.id, P.reg.file_no + ': ' + clean(b.name, 120));
      return J({ ok: true });
    }
    let pf;
    if ((pf = /^p\/file\/(f[a-f0-9]{16})$/.exec(p)) && m === 'GET') {
      const fr = await env.DB.prepare("SELECT * FROM files WHERE id=? AND complete=1 AND col='register' AND doc_id=?").bind(pf[1], P.reg.id).first(); if (!fr) return E('File not found.', 404);
      const rows = (await env.DB.prepare('SELECT data FROM file_chunks WHERE file_id=? ORDER BY n').bind(fr.id).all()).results;
      const parts = rows.map((r) => new Uint8Array(r.data)); const out = new Uint8Array(parts.reduce((t, x) => t + x.length, 0)); let o = 0; parts.forEach((x) => { out.set(x, o); o += x.length; });
      const safe = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(fr.mime);
      return new Response(out, { headers: { 'content-type': safe ? fr.mime : 'application/octet-stream', 'content-disposition': `${safe ? 'inline' : 'attachment'}; filename="${fr.name.replace(/[^\w. ()-]/g, '_')}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" } });
    }
    return E('Not found.', 404);
  }

  if (p.startsWith('v1/')) {
    const key = (/^Bearer\s+(cpk_[a-f0-9]{8}_[a-f0-9]{40})$/.exec(req.headers.get('authorization') || '') || [])[1];
    if (!key) return E('Send your key as: Authorization: Bearer cpk_…', 401);
    const k = await getMeta(env, 'apikey:' + key.slice(4, 12)); if (!k || k.hash !== (await sha256(key))) return E('That key is not valid.', 401);
    k.last_used = now(); k.uses = (k.uses || 0) + 1; await setMeta(env, 'apikey:' + key.slice(4, 12), k);
    if (p === 'v1/records' && m === 'GET') {
      const col = clean(url.searchParams.get('type'), 30); if (!k.cols.includes(col)) return E('This key may read: ' + k.cols.join(', '), 403);
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0), lim = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit')) || 500));
      const rows = (await env.DB.prepare('SELECT id, data, seq, deleted, updated_at FROM docs WHERE col=? AND seq>? ORDER BY seq LIMIT ?').bind(col, since, lim).all()).results;
      return J({ type: col, records: rows.map((r) => ({ id: r.id, deleted: !!r.deleted, updated_at: r.updated_at, seq: r.seq, data: r.deleted ? null : JSON.parse(r.data) })), next: rows.length ? rows[rows.length - 1].seq : since, more: rows.length === lim });
    }
    if (p === 'v1/types' && m === 'GET') return J({ types: k.cols, hospital: H });
    return E('Not found.', 404);
  }
  const u = await currentUser(env, req);
  if (p === 'logout' && m === 'POST') { if (u) await env.DB.prepare('DELETE FROM sessions WHERE token=?').bind(u.token).run(); return J({ ok: true }, 200, { 'set-cookie': cookie('', 0) }); }
  if (!u) return E('Please sign in.', 401);
  const ACC = await accessOf(env.DB, H.code, u.id);
  if (ACC.status !== 'active' && !['me', 'password', 'access/redeem'].includes(p) && !p.startsWith('mfa/')) return J({ error: ACCESS_MSG[ACC.status] || 'No access yet.', access: ACC.status }, 403);
  if (p === 'access/redeem' && m === 'POST') {
    const b = await body(req); const r = await env.DB.prepare('SELECT * FROM cp_access WHERE code=? AND uid=?').bind(H.code, u.id).first();
    if (!r || ACC.status === 'active') return J({ ok: true, access: ACC });
    if (r.status === 'paused') return E(ACCESS_MSG.paused, 403);
    if (r.fails >= 10) return E('Too many wrong keys. Ask for a new access key.', 429);
    if (!r.akey || normKey(b && b.key) !== normKey(r.akey)) { await env.DB.prepare('UPDATE cp_access SET fails=fails+1 WHERE code=? AND uid=?').bind(H.code, u.id).run(); return E(r.akey ? 'That key is not right. Check it and try again.' : 'No access key has been made for you yet. Ask for one.', 400); }
    const exp = r.days > 0 ? new Date(Date.now() + r.days * 864e5).toISOString() : null;
    await env.DB.prepare("UPDATE cp_access SET status='active', akey=NULL, fails=0, expires=?, redeemed_at=? WHERE code=? AND uid=?").bind(exp, now(), H.code, u.id).run();
    await audit(env, u, 'access.redeem', 'users', u.id, exp ? 'until ' + exp.slice(0, 10) : 'no end date');
    return J({ ok: true, access: await accessOf(env.DB, H.code, u.id) });
  }

  if (p === 'me' && m === 'GET') { const mf = await getMeta(env, 'mfa:' + u.id); return J({ access: ACC, hospital: H, sub: u.role === 'admin' ? env.SUB || null : null, mfa_on: !!(mf && mf.on), must_mfa: !(mf && mf.on) && (await mfaRequired(env, u)), user: pubUser(u), roles: ROLES, perms: PERMS, money: MONEY.includes(u.role), stockcost: STOCKCOST.includes(u.role), now: now() }); }
  if (p === 'password' && m === 'POST') {
    const b = await body(req); if (!b) return E('Bad request.');
    if ((await hashPw(String(b.old || ''), u.salt)) !== u.pass) return E('Your current password is wrong.', 403);
    if (String(b.password || '').length < 8) return E('New password must be at least 8 characters.');
    const salt = rid(8);
    await env.DB.prepare('UPDATE users SET pass=?, salt=?, must_change=0 WHERE id=?').bind(await hashPw(b.password, salt), salt, u.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').bind(u.id, u.token).run();
    await audit(env, u, 'password.change'); return J({ ok: true });
  }


  /* ---- give a patient portal access (a new PIN replaces the old one and signs them out) ---- */
  if (p === 'portal/pin' && m === 'POST') {
    if (!['admin', 'nic', 'records', 'reception'].includes(u.role)) return E('Only administrators, nursing, records and reception staff can do this.', 403);
    const b = await body(req); const r = await regByFileNo(env, b && b.file_no); if (!r) return E('Save the patient in the register first.', 404);
    const pin = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000)), salt = rid(8);
    await setMeta(env, 'pp:' + fkey(b.file_no), { on: true, hash: await hashPw(pin, salt), salt, v: rid(4), at: now(), by: u.name, fails: 0 });
    await audit(env, u, 'portal.pin', 'register', r.id, fkey(b.file_no)); return J({ ok: true, pin });
  }
  if (p === 'portal/off' && m === 'POST') {
    if (!['admin', 'nic', 'records', 'reception'].includes(u.role)) return E('Not allowed.', 403);
    const b = await body(req); await delMeta(env, 'pp:' + fkey(b && b.file_no)); await audit(env, u, 'portal.off', 'register', null, fkey(b && b.file_no)); return J({ ok: true });
  }
  /* ---- integration keys: read-only access for accounting software, labs and other systems ---- */
  if (p === 'apikeys' && m === 'GET') {
    if (u.role !== 'admin') return E('Administrator only.', 403);
    const rows = (await env.DB.prepare("SELECT k, v FROM meta WHERE k LIKE 'apikey:%'").all()).results.map((r) => { const v = JSON.parse(r.v); return { id: r.k.slice(7), name: v.name, cols: v.cols, created: v.created, by: v.by, last_used: v.last_used || null, uses: v.uses || 0 }; });
    return J({ keys: rows, cols: Object.keys(COLS).filter((c) => c !== 'settings') });
  }
  if (p === 'apikeys' && m === 'POST') {
    if (u.role !== 'admin') return E('Administrator only.', 403);
    const b = await body(req); if (!b) return E('Bad request.');
    if (b.action === 'revoke') { await delMeta(env, 'apikey:' + clean(b.id, 20)); await audit(env, u, 'apikey.revoke', null, null, clean(b.id, 20)); return J({ ok: true }); }
    const name = clean(b.name, 60); if (!name) return E('Name the key (for example: Accounting software).');
    const cols = (Array.isArray(b.cols) ? b.cols : []).filter((c) => COLS[c] && c !== 'settings'); if (!cols.length) return E('Choose what this key may read.');
    const id = rid(4), key = 'cpk_' + id + '_' + rid(20);
    await setMeta(env, 'apikey:' + id, { name, cols, hash: await sha256(key), created: now(), by: u.name, uses: 0 });
    await audit(env, u, 'apikey.create', null, null, name + ': ' + cols.join(', ')); return J({ ok: true, key });
  }
  /* ---- 2-step login for this user ---- */
  if (p === 'mfa/start' && m === 'POST') {
    const cur = await getMeta(env, 'mfa:' + u.id); if (cur && cur.on) return E('2-step login is already on.');
    const secret = b32enc(crypto.getRandomValues(new Uint8Array(20)));
    await setMeta(env, 'mfa:' + u.id, { secret, on: false });
    return J({ secret, uri: otpUri('CarePoint ' + (H ? H.name : ''), u.username, secret) });
  }
  if (p === 'mfa/confirm' && m === 'POST') {
    const b = await body(req); const cur = await getMeta(env, 'mfa:' + u.id); if (!cur || !cur.secret) return E('Start again: tap “Turn on 2-step login”.');
    if (!(await totpOk(cur.secret, b && b.code))) return E('That code is not right. Type the 6-digit code your app shows now.');
    const codes = newBackupCodes(); await setMeta(env, 'mfa:' + u.id, { secret: cur.secret, on: true, codes: await Promise.all(codes.map(sha256)), at: now() });
    await env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').bind(u.id, u.token).run();
    await audit(env, u, 'mfa.on'); return J({ ok: true, codes });
  }
  if (p === 'mfa/off' && m === 'POST') {
    const b = await body(req); if (!b || (await hashPw(String(b.password || ''), u.salt)) !== u.pass) return E('Your password is not right.', 403);
    if (await mfaRequired(env, u)) return E('2-step login is required for administrators at this hospital.');
    await delMeta(env, 'mfa:' + u.id); await audit(env, u, 'mfa.off'); return J({ ok: true });
  }
  if (p === 'mfa/codes' && m === 'POST') {
    const b = await body(req); const cur = await getMeta(env, 'mfa:' + u.id); if (!cur || !cur.on) return E('2-step login is off.');
    if (!(await totpOk(cur.secret, b && b.code))) return E('That code is not right.');
    const codes = newBackupCodes(); cur.codes = await Promise.all(codes.map(sha256)); await setMeta(env, 'mfa:' + u.id, cur);
    await audit(env, u, 'mfa.new_codes'); return J({ ok: true, codes });
  }
  if (u.must_change) return E('Change your password first.', 403);
  if (!(await getMeta(env, 'mfa:' + u.id) || {}).on && (await mfaRequired(env, u))) return E('Set up 2-step login first.', 403);

  /* ---- sync: pull ---- */
  if (p === 'sync' && m === 'GET') {
    const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
    const rows = (await env.DB.prepare('SELECT col,id,data,seq,deleted,updated_at,updated_by FROM docs WHERE seq>? ORDER BY seq LIMIT 3000').bind(since).all()).results;
    const out = []; let last = since;
    for (const r of rows) {
      last = r.seq; if (!COLS[r.col]) continue;
      const d = JSON.parse(r.data);
      if (!canR(r.col, u, d)) { if (COLS[r.col].r.includes(u.role)) out.push({ col: r.col, id: r.id, deleted: 1, seq: r.seq }); continue; }
      out.push({ col: r.col, id: r.id, data: r.deleted ? null : strip(r.col, u, d), deleted: r.deleted, at: r.updated_at, by: r.updated_by, seq: r.seq });
    }
    return J({ docs: out, last, more: rows.length === 3000, now: now() });
  }
  /* ---- sync: push ---- */
  if (p === 'sync' && m === 'POST') {
    const b = await body(req); if (!b || !Array.isArray(b.ops)) return E('Bad request.');
    const results = [];
    for (const op of b.ops.slice(0, 500)) {
      const col = String(op.col || ''), id = String(op.id || '');
      if (!COLS[col] || !/^[A-Za-z0-9_.:-]{1,64}$/.test(id)) { results.push({ id, ok: false, error: 'Unknown record type.' }); continue; }
      const old = await env.DB.prepare('SELECT data,deleted FROM docs WHERE col=? AND id=?').bind(col, id).first();
      const oldD = old ? JSON.parse(old.data) : null;
      if (oldD && !canW(col, u, oldD)) { results.push({ id, col, ok: false, error: 'You are not allowed to change this.' }); continue; }
      let data;
      if (op.deleted) {
        if (!old) { results.push({ id, col, ok: true }); continue; }
        if (!['admin'].includes(u.role) && !(oldD && oldD.by === u.id && Date.now() - new Date(oldD.at || 0) < 864e5)) { results.push({ id, col, ok: false, error: 'Only the administrator can delete records older than a day.' }); continue; }
        data = oldD;
      } else {
        data = op.data && typeof op.data === 'object' ? { ...op.data } : null;
        if (!data) { results.push({ id, col, ok: false, error: 'Empty record.' }); continue; }
        data = keepHidden(col, u, oldD, data);
        if (!oldD) { data.by = u.id; data.by_name = u.name; data.at = data.at || now(); }
        else { data.by = oldD.by; data.by_name = oldD.by_name; data.at = oldD.at; }
        data.edited_by = u.name; data.edited_at = now();
        if (!canW(col, u, data)) { results.push({ id, col, ok: false, error: 'You are not allowed to save this.' }); continue; }
        if (col === 'approvals' && !oldD && data.status === 'pending') notify(env, `CarePoint: approval requested at ${H.name}`, `${data.requested_by || u.name} asked for approval at ${H.name}.\n\nWhat: ${clean(data.type, 80) || 'approval'}${data.amount ? '\nAmount: $' + Number(data.amount).toFixed(2) : ''}${data.reason ? '\nReason: ' + clean(data.reason, 300) : ''}\n\nThe hospital administrator approves this in CarePoint, under Approvals.`);
        if (JSON.stringify(data).length > 200000) { results.push({ id, col, ok: false, error: 'Record too large.' }); continue; }
      }
      const seq = await nextSeq(env);
      await env.DB.prepare('INSERT INTO docs(col,id,data,seq,deleted,updated_at,updated_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, seq=excluded.seq, deleted=excluded.deleted, updated_at=excluded.updated_at, updated_by=excluded.updated_by')
        .bind(col, id, JSON.stringify(data), seq, op.deleted ? 1 : 0, now(), u.name).run();
      await audit(env, u, op.deleted ? 'delete' : old ? 'edit' : 'create', col, id, op.note || data.name || data.title || data.item_name || '');
      results.push({ id, col, ok: true, seq, data: op.deleted ? null : strip(col, u, data) });
    }
    return J({ results });
  }


  /* ---- file attachments (scans and photos of licences), stored in D1 in pieces ---- */
  let fm;
  if (p === 'files/start' && m === 'POST') {
    const b = await body(req); if (!b) return E('Bad request.');
    const col = String(b.col || ''), docId = String(b.doc_id || '');
    if (!COLS[col]) return E('Unknown record type.');
    const d = await env.DB.prepare('SELECT data FROM docs WHERE col=? AND id=? AND deleted=0').bind(col, docId).first();
    if (!d) return E('Save the record first (it must reach the server before you attach files).', 409);
    if (!canW(col, u, JSON.parse(d.data))) return E('You are not allowed to attach files here.', 403);
    const size = Number(b.size) || 0; if (size <= 0 || size > 15 * 1048576) return E('Files must be smaller than 15 MB.');
    const id = 'f' + rid(8);
    await env.DB.prepare('INSERT INTO files(id,col,doc_id,name,mime,size,chunks,complete,by_name) VALUES(?,?,?,?,?,?,0,0,?)').bind(id, col, docId, clean(b.name, 140) || 'file', clean(b.mime, 80) || 'application/octet-stream', size, u.name).run();
    return J({ id });
  }
  if ((fm = /^files\/(f[a-f0-9]{16})\/(chunk|finish|delete)$/.exec(p)) && m === 'POST') {
    const fr = await env.DB.prepare('SELECT * FROM files WHERE id=?').bind(fm[1]).first(); if (!fr) return E('File not found.', 404);
    const d = await env.DB.prepare('SELECT data FROM docs WHERE col=? AND id=?').bind(fr.col, fr.doc_id).first();
    if (!d || !canW(fr.col, u, JSON.parse(d.data))) return E('Not allowed.', 403);
    if (fm[2] === 'chunk') {
      const b = await body(req); if (!b || typeof b.b64 !== 'string') return E('Bad request.');
      const n = Number(b.n); if (!(n >= 0 && n < 40)) return E('Bad piece number.');
      const bin = Uint8Array.from(atob(b.b64), (c) => c.charCodeAt(0)); if (bin.length > 800000) return E('Piece too large.');
      await env.DB.prepare('INSERT OR REPLACE INTO file_chunks(file_id,n,data) VALUES(?,?,?)').bind(fr.id, n, bin).run();
      return J({ ok: true });
    }
    if (fm[2] === 'finish') {
      const c = await env.DB.prepare('SELECT COUNT(*) n, COALESCE(SUM(LENGTH(data)),0) s FROM file_chunks WHERE file_id=?').bind(fr.id).first();
      if (c.s !== fr.size) return E('Upload incomplete. Try again.');
      await env.DB.prepare('UPDATE files SET chunks=?, complete=1 WHERE id=?').bind(c.n, fr.id).run();
      await audit(env, u, 'file.upload', fr.col, fr.doc_id, fr.name);
      return J({ ok: true, file: { id: fr.id, name: fr.name, mime: fr.mime, size: fr.size, at: fr.at, by: fr.by_name } });
    }
    await env.DB.prepare('DELETE FROM file_chunks WHERE file_id=?').bind(fr.id).run();
    await env.DB.prepare('DELETE FROM files WHERE id=?').bind(fr.id).run();
    await audit(env, u, 'file.delete', fr.col, fr.doc_id, fr.name); return J({ ok: true });
  }
  if ((fm = /^files\/(f[a-f0-9]{16})$/.exec(p)) && m === 'GET') {
    const fr = await env.DB.prepare('SELECT * FROM files WHERE id=? AND complete=1').bind(fm[1]).first(); if (!fr) return E('File not found.', 404);
    const d = await env.DB.prepare('SELECT data FROM docs WHERE col=? AND id=?').bind(fr.col, fr.doc_id).first();
    if (!d || !canR(fr.col, u, JSON.parse(d.data))) return E('File not found.', 404);
    const rows = (await env.DB.prepare('SELECT data FROM file_chunks WHERE file_id=? ORDER BY n').bind(fr.id).all()).results;
    const parts = rows.map((r) => new Uint8Array(r.data)); const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0)); let o = 0; parts.forEach((x) => { out.set(x, o); o += x.length; });
    const safe = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(fr.mime);
    return new Response(out, { headers: { 'content-type': safe ? fr.mime : 'application/octet-stream', 'content-disposition': `${safe ? 'inline' : 'attachment'}; filename="${fr.name.replace(/[^\w. ()-]/g, '_')}"`, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" } });
  }
  if (p === 'files' && m === 'GET') {
    const col = String(url.searchParams.get('col') || ''), docId = String(url.searchParams.get('doc') || '');
    if (!COLS[col] || !canR(col, u, null)) return E('Not allowed.', 403);
    const rows = (await env.DB.prepare('SELECT id,name,mime,size,at,by_name FROM files WHERE col=? AND doc_id=? AND complete=1 ORDER BY at').bind(col, docId).all()).results;
    return J({ files: rows });
  }

  /* ---- users (admin) ---- */
  if (p === 'users' && m === 'GET') {
    if (u.role !== 'admin') return E('Administrator only.', 403);
    const rows = (await env.DB.prepare('SELECT * FROM users ORDER BY name').all()).results;
    const on = new Set((await env.DB.prepare("SELECT k, v FROM meta WHERE k LIKE 'mfa:%'").all()).results.filter((r) => { try { return JSON.parse(r.v).on; } catch (e) { return false; } }).map((r) => r.k.slice(4)));
    const acc = {}; for (const r of rows) acc[r.id] = await accessOf(env.DB, H.code, r.id);
    return J({ users: rows.map((r) => ({ ...pubUser(r), mfa: on.has(r.id), access: acc[r.id] })), mfa_admin_required: (await getMeta(env, 'cfg:mfa_admin')) === 1 });
  }
  if (p === 'users' && m === 'POST') {
    if (u.role !== 'admin') return E('Administrator only.', 403);
    const b = await body(req); if (!b) return E('Bad request.');
    try {
      if (!b.id) { const r = await makeUser(env, b, u); await env.DB.prepare("INSERT OR REPLACE INTO cp_access(code,uid,status,requested_at) VALUES(?,?,'pending',?)").bind(H.code, r.id, now()).run();
        notify(env, `CarePoint: new login waiting for an access key (${H.name})`, `${clean(b.name, 80)} (${ROLES[b.role] || b.role}${b.dept ? ', ' + clean(b.dept) : ''}) was added at ${H.name} by ${u.name}.\nUsername: ${clean(b.username, 40).toLowerCase()}\n\nThey can sign in but cannot use CarePoint until you give them an access key.\nApprove in the owner app, Staff and access: ${OWNER_URL}#/staff`); return J({ ok: true, id: r.id, password: r.password, access: 'pending' }); }
      const t = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(b.id).first(); if (!t) return E('No such user.', 404);
      if (b.reset_mfa) {
        await delMeta(env, 'mfa:' + t.id); await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(t.id).run();
        await audit(env, u, 'mfa.reset', 'users', t.id, t.username); return J({ ok: true });
      }
      if (b.reset) {
        const pw = rid(4), salt = rid(8);
        await env.DB.prepare('UPDATE users SET pass=?, salt=?, must_change=1 WHERE id=?').bind(await hashPw(pw, salt), salt, t.id).run();
        await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(t.id).run();
        await audit(env, u, 'user.reset', 'users', t.id, t.username); return J({ ok: true, password: pw });
      }
      if (t.id === u.id && (b.active === false || (b.role && b.role !== 'admin'))) return E('You cannot remove your own administrator access.');
      const role = ROLES[b.role] ? b.role : t.role;
      await env.DB.prepare('UPDATE users SET name=?, role=?, dept=?, emp=?, active=? WHERE id=?')
        .bind(clean(b.name, 80) || t.name, role, clean(b.dept) || null, clean(b.emp, 40) || null, b.active === false ? 0 : 1, t.id).run();
      if (b.active === false) await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(t.id).run();
      await audit(env, u, 'user.edit', 'users', t.id, t.username); return J({ ok: true });
    } catch (e) { return E(/UNIQUE/.test(e.message) ? 'That username is taken.' : e.message); }
  }
  if (p === 'audit' && m === 'GET') {
    if (u.role !== 'admin') return E('Administrator only.', 403);
    const q = clean(url.searchParams.get('q'), 60);
    const rows = (await env.DB.prepare(`SELECT * FROM audit ${q ? "WHERE user_name LIKE ?1 OR col LIKE ?1 OR detail LIKE ?1 OR action LIKE ?1" : ''} ORDER BY id DESC LIMIT 400`).bind(...(q ? ['%' + q + '%'] : [])).all()).results;
    return J({ audit: rows });
  }
  /* ---- backup and restore (admin) ---- */
  if (p === 'backup' && m === 'GET') {
    if (u.role !== 'admin') return E('Administrator only.', 403);
    const docs = (await env.DB.prepare('SELECT col,id,data,deleted,updated_at,updated_by FROM docs WHERE deleted=0').all()).results.map((r) => ({ ...r, data: JSON.parse(r.data) }));
    const users = (await env.DB.prepare('SELECT * FROM users').all()).results.map(pubUser);
    await audit(env, u, 'backup.download', null, null, docs.length + ' records');
    return J({ app: 'CarePoint Admin', version: 1, at: now(), docs, users });
  }
  if (p === 'restore' && m === 'POST') {
    if (u.role !== 'admin') return E('Administrator only.', 403);
    const b = await body(req); if (!b || !Array.isArray(b.docs)) return E('That file is not a CarePoint backup.');
    let n = 0;
    for (const d of b.docs) {
      if (!COLS[d.col] || !/^[A-Za-z0-9_.:-]{1,64}$/.test(d.id || '') || !d.data) continue;
      const seq = await nextSeq(env);
      await env.DB.prepare('INSERT INTO docs(col,id,data,seq,deleted,updated_at,updated_by) VALUES(?,?,?,?,0,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, seq=excluded.seq, deleted=0, updated_at=excluded.updated_at, updated_by=excluded.updated_by')
        .bind(d.col, d.id, JSON.stringify(d.data), seq, now(), u.name + ' (restore)').run(); n++;
    }
    await audit(env, u, 'backup.restore', null, null, n + ' records'); return J({ ok: true, restored: n });
  }
  return E('Not found.', 404);
}

/* ================= many hospitals =================
   Each hospital has its own set of tables (h_<code>_users, h_<code>_docs, ...), so records never mix.
   The first hospital (code "main") keeps the original tables. The owner (Nexora Digital) manages hospitals. */
const TBL = /\b(users|sessions|docs|audit|meta|files|file_chunks|docs_seq|audit_at|files_doc)\b/g;
const scoped = (DB, prefix) => (prefix ? { prepare: (sql) => DB.prepare(sql.replace(TBL, prefix + '$1')) } : DB);
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL, dept TEXT, emp TEXT, active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), last_login TEXT)",
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, seq INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, updated_by TEXT, PRIMARY KEY (col, id))',
  'CREATE INDEX IF NOT EXISTS docs_seq ON docs(seq)',
  "CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), user_id TEXT, user_name TEXT, action TEXT NOT NULL, col TEXT, doc_id TEXT, detail TEXT)",
  'CREATE INDEX IF NOT EXISTS audit_at ON audit(at)',
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)',
  "CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, col TEXT NOT NULL, doc_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, chunks INTEGER NOT NULL DEFAULT 0, complete INTEGER NOT NULL DEFAULT 0, by_name TEXT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')))",
  'CREATE INDEX IF NOT EXISTS files_doc ON files(col, doc_id)',
  'CREATE TABLE IF NOT EXISTS file_chunks (file_id TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (file_id, n))',
];
let READY = false;
async function ensureGlobal(DB) {
  if (READY) return;
  await DB.prepare("CREATE TABLE IF NOT EXISTS cp_tenants (code TEXT PRIMARY KEY, name TEXT NOT NULL, logo TEXT, prefix TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')))").run();
  await DB.prepare('CREATE TABLE IF NOT EXISTS cp_owner (id INTEGER PRIMARY KEY, pass TEXT NOT NULL, salt TEXT NOT NULL, fails INTEGER NOT NULL DEFAULT 0, fail_t INTEGER NOT NULL DEFAULT 0)').run();
  await DB.prepare('CREATE TABLE IF NOT EXISTS cp_osess (token TEXT PRIMARY KEY, expires INTEGER NOT NULL)').run();
  await DB.prepare("INSERT OR IGNORE INTO cp_tenants(code,name,prefix) VALUES('main','Main hospital','')").run();
  await DB.prepare('CREATE TABLE IF NOT EXISTS cp_kv (k TEXT PRIMARY KEY, v TEXT)').run();
  await DB.prepare("CREATE TABLE IF NOT EXISTS cp_signins (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), tenant TEXT, username TEXT, ok INTEGER, stage TEXT, reason TEXT, ip TEXT, country TEXT, ua TEXT)").run();
  await DB.prepare('CREATE INDEX IF NOT EXISTS cp_signins_at ON cp_signins(at)').run();
  await DB.prepare('CREATE TABLE IF NOT EXISTS cp_plans (id TEXT PRIMARY KEY, name TEXT NOT NULL, price REAL NOT NULL, cycle TEXT NOT NULL, features TEXT, active INTEGER NOT NULL DEFAULT 1)').run();
  await DB.prepare("INSERT OR IGNORE INTO cp_plans(id,name,price,cycle,features) VALUES('standard','Standard',0,'month','Edit this plan: set your price and what it includes')").run();
  await DB.prepare('CREATE TABLE IF NOT EXISTS cp_subs (code TEXT PRIMARY KEY, plan_id TEXT, price REAL, cycle TEXT, start TEXT, renews_on TEXT, status TEXT, note TEXT)').run();
  await DB.prepare('CREATE TABLE IF NOT EXISTS cp_invoices (id TEXT PRIMARY KEY, no TEXT, code TEXT, period_from TEXT, period_to TEXT, amount REAL, due TEXT, status TEXT, paid_at TEXT, method TEXT, ref TEXT, created_at TEXT)').run();
  await DB.prepare('CREATE TABLE IF NOT EXISTS cp_metrics (hour TEXT NOT NULL, grp TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, ms INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0, slow INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (hour, grp))').run();
  await DB.prepare("CREATE TABLE IF NOT EXISTS cp_errors (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), path TEXT, status INTEGER, ms INTEGER, detail TEXT)").run();
  // owner approval of each login: access keys with a duration, and pausing
  await DB.prepare('CREATE TABLE IF NOT EXISTS cp_access (code TEXT NOT NULL, uid TEXT NOT NULL, status TEXT NOT NULL, akey TEXT, days INTEGER, expires TEXT, requested_at TEXT, issued_at TEXT, redeemed_at TEXT, fails INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code, uid))').run();
  const pc = (await DB.prepare('PRAGMA table_info(cp_plans)').all()).results.map((c) => c.name);
  if (pc.length && !pc.includes('per_user')) await DB.prepare('ALTER TABLE cp_plans ADD COLUMN per_user REAL NOT NULL DEFAULT 0').run();
  // each hospital's phone-app icon (square PNG made from its logo in the owner app)
  const tc = (await DB.prepare('PRAGMA table_info(cp_tenants)').all()).results.map((c) => c.name);
  if (!tc.includes('icon')) await DB.prepare('ALTER TABLE cp_tenants ADD COLUMN icon TEXT').run();
  READY = true;
}
const kvGet = async (DB, k) => { const r = await DB.prepare('SELECT v FROM cp_kv WHERE k=?').bind(k).first(); try { return r ? JSON.parse(r.v) : null; } catch (e) { return null; } };
const kvSet = (DB, k, v) => DB.prepare('INSERT INTO cp_kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, JSON.stringify(v)).run();
const kvDel = (DB, k) => DB.prepare('DELETE FROM cp_kv WHERE k=?').bind(k).run();
const brandOf = (t) => ({ code: t.code, name: t.name, logo: t.logo || '', active: !!t.active });
const getCookie = (req, k) => { const m = new RegExp('(?:^|;\\s*)' + k + '=([^;]+)').exec(req.headers.get('cookie') || ''); return m ? decodeURIComponent(m[1]) : ''; };
const validLogo = (l) => !l || (typeof l === 'string' && l.length < 400000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(l));

async function ownerHandle(req, env, p, m, url) {
  const DB = env.DB;
  const own = await DB.prepare('SELECT * FROM cp_owner WHERE id=1').first();
  const tok = getCookie(req, 'cp_o');
  const signed = !!(own && /^[a-f0-9]{64}$/.test(tok) && (await DB.prepare('SELECT 1 FROM cp_osess WHERE token=? AND expires>?').bind(tok, Date.now()).first()));
  const ocookie = (t, age) => `cp_o=${t}; Path=/api/owner; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
  const ownerSession = async () => { const t = rid(32); await DB.prepare('INSERT INTO cp_osess(token,expires) VALUES(?,?)').bind(t, Date.now() + 12 * 3600e3).run(); await DB.prepare('DELETE FROM cp_osess WHERE expires<?').bind(Date.now()).run(); return J({ ok: true }, 200, { 'set-cookie': ocookie(t, 12 * 3600) }); };
  if (p === 'owner/state') return J({ setup: !own, signed, mfa_on: signed ? !!((await kvGet(DB, 'owner_mfa')) || {}).on : undefined, staging: !!env.STAGING });
  if (p === 'owner/setup' && m === 'POST') {
    if (own) return E('Already set up.', 409);
    const b = await body(req); if (!b) return E('Bad request.');
    if (!env.SETUP_CODE || b.code !== env.SETUP_CODE) return E('Wrong setup code.', 403);
    if (String(b.password || '').length < 10) return E('Owner password must be at least 10 characters.');
    const salt = rid(8); await DB.prepare('INSERT INTO cp_owner(id,pass,salt) VALUES(1,?,?)').bind(await hashPw(b.password, salt), salt).run();
    return J({ ok: true });
  }
  if (p === 'owner/login' && m === 'POST') {
    if (!own) return E('Set up the owner password first.', 409);
    if (own.fails >= 6 && Date.now() - own.fail_t < 30 * 60e3) return E('Too many wrong passwords. Wait 30 minutes.', 429);
    const b = await body(req); if (!b) return E('Bad request.');
    if ((await hashPw(String(b.password || ''), own.salt)) !== own.pass) {
      await DB.prepare('UPDATE cp_owner SET fails=?, fail_t=? WHERE id=1').bind((Date.now() - own.fail_t < 30 * 60e3 ? own.fails : 0) + 1, Date.now()).run();
      return E('Wrong password.', 401);
    }
    await DB.prepare('UPDATE cp_owner SET fails=0 WHERE id=1').run();
    const om = await kvGet(DB, 'owner_mfa');
    if (om && om.on) { const ticket = rid(16); await kvSet(DB, 'omfat:' + ticket, { exp: Date.now() + 5 * 60e3, tries: 0 }); return J({ mfa: true, ticket }); }
    return ownerSession();
  }
  if (p === 'owner/login/mfa' && m === 'POST') {
    const b = await body(req); if (!b || !/^[a-f0-9]{32}$/.test(String(b.ticket || ''))) return E('Bad request.');
    const tk = 'omfat:' + b.ticket, t = await kvGet(DB, tk);
    if (!t || t.exp < Date.now()) { await kvDel(DB, tk); return E('Sign-in timed out. Enter your password again.', 401); }
    const ok = await mfaCheck({ get: () => kvGet(DB, 'owner_mfa'), set: (v) => kvSet(DB, 'owner_mfa', v) }, b.code);
    if (!ok) { t.tries++; if (t.tries >= 5) { await kvDel(DB, tk); return E('Too many wrong codes. Enter your password again.', 429); } await kvSet(DB, tk, t); return E('That code is not right.', 401); }
    await kvDel(DB, tk); return ownerSession();
  }
  if (p === 'owner/logout' && m === 'POST') { if (tok) await DB.prepare('DELETE FROM cp_osess WHERE token=?').bind(tok).run(); return J({ ok: true }, 200, { 'set-cookie': ocookie('', 0) }); }
  if (!signed) return E('Please sign in as the owner.', 401);



  /* ---- analytics across hospitals (computed in the database, no record leaves it) ---- */
  if (p === 'owner/analytics' && m === 'GET') {
    const from = clean(url.searchParams.get('from'), 10) || new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10), to = clean(url.searchParams.get('to'), 10) || now().slice(0, 10);
    const ts = (await DB.prepare('SELECT code, name, prefix, active FROM cp_tenants ORDER BY created_at').all()).results, out = [];
    const D = "json_extract(data,'$.date')";
    for (const t of ts) {
      const d = scoped(DB, t.prefix), bind = (sql) => d.prepare(sql).bind(from, to);
      const cash = (await bind(`SELECT ${D} day, json_extract(data,'$.kind') kind, json_extract(data,'$.category') cat, COALESCE(json_extract(data,'$.method'),'Cash') method, SUM(json_extract(data,'$.amount')) amt FROM docs WHERE col='cash' AND deleted=0 AND ${D} BETWEEN ?1 AND ?2 GROUP BY day, kind, cat, method`).all()).results;
      const petty = (await bind(`SELECT ${D} day, SUM(json_extract(data,'$.amount')) amt FROM docs WHERE col='petty' AND deleted=0 AND ${D} BETWEEN ?1 AND ?2 GROUP BY day`).all()).results;
      const pats = (await bind(`SELECT ${D} day, json_extract(data,'$.dept') dept, COUNT(*) n, SUM(json_extract(data,'$.case')='New') fresh, SUM(json_extract(data,'$.outcome')='Admitted') adm, SUM(json_extract(data,'$.outcome')='Died') died FROM docs WHERE col='patients' AND deleted=0 AND ${D} BETWEEN ?1 AND ?2 GROUP BY day, dept`).all()).results;
      const births = await bind(`SELECT COUNT(*) n FROM docs WHERE col='births' AND deleted=0 AND ${D} BETWEEN ?1 AND ?2`).first();
      const theatre = await bind(`SELECT COUNT(*) n FROM docs WHERE col='theatres' AND deleted=0 AND ${D} BETWEEN ?1 AND ?2`).first();
      const claims = await bind(`SELECT COUNT(*) n, COALESCE(SUM(json_extract(data,'$.amount')),0) amt, COALESCE(SUM(json_extract(data,'$.paid_amount')),0) paid, SUM(json_extract(data,'$.error')=1 OR json_extract(data,'$.error')='true') errs FROM docs WHERE col='claims' AND deleted=0 AND ${D} BETWEEN ?1 AND ?2`).first();
      const owing = await d.prepare(`SELECT COUNT(*) n, COALESCE(SUM(json_extract(data,'$.amount') - COALESCE(json_extract(data,'$.paid_amount'),0)),0) amt FROM docs WHERE col='claims' AND deleted=0 AND json_extract(data,'$.status') IN ('Submitted','Query','Part paid')`).first();
      const inv = await d.prepare(`SELECT COUNT(*) n, COALESCE(SUM(json_extract(data,'$.total') - COALESCE(json_extract(data,'$.paid'),0)),0) amt FROM docs WHERE col='invoices' AND deleted=0 AND json_extract(data,'$.status') IN ('Unpaid','Part paid')`).first();
      const appts = await bind(`SELECT COUNT(*) n, SUM(json_extract(data,'$.status')='Done') done, SUM(json_extract(data,'$.status')='No-show') noshow, SUM(json_extract(data,'$.status')='Cancelled') cancelled FROM docs WHERE col='appts' AND deleted=0 AND ${D} BETWEEN ?1 AND ?2`).first();
      const staff = await d.prepare('SELECT COUNT(*) n FROM users WHERE active=1').first();
      out.push({ code: t.code, name: t.name, active: !!t.active, cash, petty, pats, births: births.n, theatre: theatre.n, claims, owing, invoices: inv, appts, staff: staff.n });
    }
    return J({ from, to, hospitals: out });
  }
  if (p === 'owner/activity' && m === 'GET') {
    const ts = (await DB.prepare('SELECT code, name, prefix FROM cp_tenants').all()).results; let all = [];
    for (const t of ts) { const rows = (await scoped(DB, t.prefix).prepare('SELECT at, user_name, action, col, detail FROM audit ORDER BY id DESC LIMIT 40').all()).results; all = all.concat(rows.map((r) => ({ ...r, code: t.code, hospital: t.name }))); }
    return J({ activity: all.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 120) });
  }
  if (p === 'owner/staff' && m === 'GET') {
    const ts = (await DB.prepare('SELECT code, name, prefix FROM cp_tenants').all()).results, out = [];
    for (const t of ts) {
      const d = scoped(DB, t.prefix);
      const mf = new Set((await d.prepare("SELECT k, v FROM meta WHERE k LIKE 'mfa:%'").all()).results.filter((r) => { try { return JSON.parse(r.v).on; } catch (e) { return false; } }).map((r) => r.k.slice(4)));
      const ac = Object.fromEntries((await DB.prepare('SELECT * FROM cp_access WHERE code=?').bind(t.code).all()).results.map((r) => [r.uid, r]));
      (await d.prepare('SELECT id, name, username, role, dept, active, last_login, created_at FROM users ORDER BY name').all()).results.forEach((u) => {
        const a = ac[u.id], st = !a ? 'active' : a.status === 'active' && a.expires && a.expires < now() ? 'expired' : a.status;
        out.push({ ...u, mfa: mf.has(u.id), code: t.code, hospital: t.name, access: st, expires: a ? a.expires : null, akey: a ? a.akey : null, days: a ? a.days : null, requested_at: a ? a.requested_at : null });
      });
    }
    return J({ staff: out });
  }
  if (p === 'owner/notify-test' && m === 'POST') {
    if (!env.BACKUP) return J({ ok: false, error: 'Email is only available on the live system.' });
    try { const r = await env.BACKUP.fetch('https://backup/notify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subject: 'CarePoint: test notification', text: `This is a test email from CarePoint, sent ${new Date().toISOString()}.\n\nNotifications for new logins, approval requests, server errors and failed backups will arrive like this.\n\nOwner app: ${OWNER_URL}` }) }); return J(await r.json()); }
    catch (e) { return J({ ok: false, error: e.message }); }
  }
  if (p === 'owner/access' && m === 'POST') {
    const b = await body(req); if (!b) return E('Bad request.');
    const t = await DB.prepare('SELECT code, prefix FROM cp_tenants WHERE code=?').bind(clean(b.code, 24)).first(); if (!t) return E('No such hospital.', 404);
    const d = scoped(DB, t.prefix), usr = await d.prepare('SELECT id, name, username FROM users WHERE id=?').bind(clean(b.uid, 20)).first(); if (!usr) return E('No such login.', 404);
    const cur = await DB.prepare('SELECT * FROM cp_access WHERE code=? AND uid=?').bind(t.code, usr.id).first();
    const kill = () => d.prepare('DELETE FROM sessions WHERE user_id=?').bind(usr.id).run();
    if (b.action === 'issue') {
      const days = Math.max(0, Math.min(3660, Math.round(Number(b.days) || 0))), key = newKey();
      await DB.prepare("INSERT INTO cp_access(code,uid,status,akey,days,requested_at,issued_at,fails) VALUES(?,?,'issued',?,?,?,?,0) ON CONFLICT(code,uid) DO UPDATE SET status='issued', akey=excluded.akey, days=excluded.days, issued_at=excluded.issued_at, fails=0")
        .bind(t.code, usr.id, key, days, now(), now()).run();
      return J({ ok: true, key, days, name: usr.name, username: usr.username });
    }
    if (b.action === 'pause') {
      await DB.prepare("INSERT INTO cp_access(code,uid,status,redeemed_at) VALUES(?,?,'paused',?) ON CONFLICT(code,uid) DO UPDATE SET status='paused'").bind(t.code, usr.id, now()).run();
      await kill(); return J({ ok: true });
    }
    if (b.action === 'resume') {
      if (!cur) return J({ ok: true });
      const st = cur.redeemed_at ? 'active' : cur.akey ? 'issued' : 'pending';
      await DB.prepare('UPDATE cp_access SET status=? WHERE code=? AND uid=?').bind(st, t.code, usr.id).run(); return J({ ok: true, status: st });
    }
    if (b.action === 'approve_no_key') {
      const days = Math.max(0, Math.min(3660, Math.round(Number(b.days) || 0))), exp = days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null;
      await DB.prepare("INSERT INTO cp_access(code,uid,status,days,expires,redeemed_at) VALUES(?,?,'active',?,?,?) ON CONFLICT(code,uid) DO UPDATE SET status='active', akey=NULL, days=excluded.days, expires=excluded.expires, redeemed_at=excluded.redeemed_at, fails=0").bind(t.code, usr.id, days, exp, now()).run();
      return J({ ok: true });
    }
    return E('Unknown action.');
  }
  if (p === 'owner/health' && m === 'GET') {
    const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 13);
    const metrics = (await DB.prepare('SELECT hour, grp, n, ms, errors, slow FROM cp_metrics WHERE hour >= ? ORDER BY hour').bind(since).all()).results;
    const errs = (await DB.prepare('SELECT at, path, status, ms, detail FROM cp_errors ORDER BY id DESC LIMIT 50').all()).results;
    let bk = null; if (env.BK) { try { bk = (await env.BK.prepare('SELECT at, ok, detail FROM bk_runs ORDER BY id DESC LIMIT 1').first()); } catch (e) {} }
    return J({ metrics, errors: errs, backup: bk });
  }


  if (p === 'owner/insights' && m === 'GET') {
    const ts = (await DB.prepare('SELECT code, name, prefix FROM cp_tenants WHERE active=1 ORDER BY created_at').all()).results, out = [], t = now().slice(0, 10), back = (k) => new Date(Date.now() - k * 864e5).toISOString().slice(0, 10);
    for (const tn of ts) {
      const d = scoped(DB, tn.prefix);
      const pays = (await d.prepare("SELECT id, json_extract(data,'$.date') date, json_extract(data,'$.category') category, json_extract(data,'$.payee') payee, json_extract(data,'$.amount') amount, json_extract(data,'$.approved_by') approved_by, 'Cash book' src FROM docs WHERE col='cash' AND deleted=0 AND json_extract(data,'$.kind')='Expense' AND json_extract(data,'$.date') >= ? UNION ALL SELECT id, json_extract(data,'$.date'), json_extract(data,'$.category'), COALESCE(json_extract(data,'$.payee'), json_extract(data,'$.description')), json_extract(data,'$.amount'), json_extract(data,'$.approved_by'), 'Petty cash' FROM docs WHERE col='petty' AND deleted=0 AND json_extract(data,'$.date') >= ?").bind(back(120), back(120)).all()).results.filter((x) => !/^Bank deposit|Transfer to petty/.test(x.category || ''));
      const flags = [], byCat = {};
      pays.forEach((x) => (byCat[x.src + '|' + x.category] = byCat[x.src + '|' + x.category] || []).push(x));
      Object.values(byCat).forEach((a) => { if (a.length < 5) return; const v = a.map((x) => +x.amount || 0), mu = v.reduce((q, y) => q + y, 0) / v.length, sd = Math.sqrt(v.reduce((q, y) => q + (y - mu) ** 2, 0) / v.length); a.forEach((x) => { if (sd > 0 && x.amount > mu + 3 * sd && x.amount > 2 * mu) flags.push({ ...x, why: `Much bigger than usual for ${x.category} (usually about $${mu.toFixed(2)})` }); }); });
      pays.forEach((x, i) => pays.slice(i + 1).forEach((y) => { if (x.payee && y.payee && String(x.payee).toLowerCase() === String(y.payee).toLowerCase() && Math.abs((+x.amount || 0) - (+y.amount || 0)) < 0.01 && Math.abs(Date.parse(x.date) - Date.parse(y.date)) <= 3 * 864e5) flags.push({ ...y, why: `Same amount to ${y.payee} as on ${x.date}: possible double payment` }); }));
      const daily = (await d.prepare("SELECT json_extract(data,'$.date') day, COUNT(*) n FROM docs WHERE col='patients' AND deleted=0 AND json_extract(data,'$.date') >= ? AND json_extract(data,'$.date') < ? GROUP BY day").bind(back(56), t).all()).results;
      const wd = Array.from({ length: 7 }, () => 0); for (let k = 1; k <= 56; k++) { const dd = back(k), r = daily.find((x) => x.day === dd); wd[new Date(dd + 'T12:00:00Z').getUTCDay()] += r ? r.n : 0; }
      const forecast = Array.from({ length: 14 }, (_, i) => { const dd = new Date(Date.now() + (i + 1) * 864e5).toISOString().slice(0, 10); return [dd, Math.round((wd[new Date(dd + 'T12:00:00Z').getUTCDay()] / 8) * 10) / 10]; });
      out.push({ code: tn.code, name: tn.name, flags: flags.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 30), forecast });
    }
    return J({ hospitals: out });
  }
  /* ---- subscriptions and invoices to hospitals ---- */
  if (p === 'owner/billing' && m === 'GET') {
    const plans = (await DB.prepare('SELECT * FROM cp_plans ORDER BY price').all()).results, subs = (await DB.prepare('SELECT * FROM cp_subs').all()).results;
    const invoices = (await DB.prepare('SELECT * FROM cp_invoices ORDER BY created_at DESC LIMIT 500').all()).results, ts = (await DB.prepare('SELECT code, name, active FROM cp_tenants ORDER BY created_at').all()).results;
    const users = {}; for (const h of (await DB.prepare('SELECT code, prefix FROM cp_tenants').all()).results) users[h.code] = await userCounts(DB, h);
    return J({ plans, subs, invoices, users, hospitals: ts, today: now().slice(0, 10), profile: (await kvGet(DB, 'billing_profile')) || { from: 'Nexora Digital', details: '' } });
  }
  if (p === 'owner/billing' && m === 'POST') {
    const b = await body(req); if (!b) return E('Bad request.');
    const money = (v) => Math.round(Number(v) * 100) / 100, date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? v : null);
    const addCycle = (d, cyc) => { const x = new Date(d + 'T00:00:00Z'); if (cyc === 'year') x.setUTCFullYear(x.getUTCFullYear() + 1); else x.setUTCMonth(x.getUTCMonth() + 1); return x.toISOString().slice(0, 10); };
    if (b.action === 'plan_save') {
      const name = clean(b.name, 60); if (!name) return E('Enter the plan name.'); const price = money(b.price); if (!(price >= 0)) return E('Enter the price.'); const perUser = money(b.per_user || 0); if (!(perUser >= 0)) return E('Enter the price per user.');
      const id = clean(b.id, 30) || 'pl' + rid(4), cyc = b.cycle === 'year' ? 'year' : 'month';
      await DB.prepare('INSERT INTO cp_plans(id,name,price,cycle,features,active,per_user) VALUES(?,?,?,?,?,1,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, price=excluded.price, per_user=excluded.per_user, cycle=excluded.cycle, features=excluded.features, active=1').bind(id, name, price, cyc, clean(b.features, 400), perUser).run();
      return J({ ok: true, id });
    }
    if (b.action === 'profile_save') { await kvSet(DB, 'billing_profile', { from: clean(b.from, 120) || 'Nexora Digital', details: clean(b.details, 800) }); return J({ ok: true }); }
    if (b.action === 'plan_off') { await DB.prepare('UPDATE cp_plans SET active=0 WHERE id=?').bind(clean(b.id, 30)).run(); return J({ ok: true }); }
    if (b.action === 'sub_save') {
      const t = await DB.prepare('SELECT code FROM cp_tenants WHERE code=?').bind(clean(b.code, 24)).first(); if (!t) return E('No such hospital.', 404);
      const pl = await DB.prepare('SELECT * FROM cp_plans WHERE id=?').bind(clean(b.plan_id, 30)).first(); if (!pl) return E('Choose a plan.');
      const start = date(b.start) || now().slice(0, 10), price = b.price === '' || b.price == null ? pl.price : money(b.price);
      const status = ['trial', 'active', 'cancelled'].includes(b.status) ? b.status : 'active', renews = date(b.renews_on) || addCycle(start, pl.cycle);
      await DB.prepare('INSERT INTO cp_subs(code,plan_id,price,cycle,start,renews_on,status,note) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET plan_id=excluded.plan_id, price=excluded.price, cycle=excluded.cycle, start=excluded.start, renews_on=excluded.renews_on, status=excluded.status, note=excluded.note')
        .bind(t.code, pl.id, price, pl.cycle, start, renews, status, clean(b.note, 200)).run();
      return J({ ok: true });
    }
    if (b.action === 'invoice_new') {
      const sub = await DB.prepare('SELECT * FROM cp_subs WHERE code=?').bind(clean(b.code, 24)).first(); if (!sub) return E('Set up this hospital’s subscription first.');
      const from = date(b.from) || sub.renews_on, to2 = addCycle(from, sub.cycle);
      if (await DB.prepare("SELECT 1 FROM cp_invoices WHERE code=? AND period_from=? AND status<>'void'").bind(sub.code, from).first()) return E('There is already an invoice for that period.');
      const yr = now().slice(0, 4), n = ((await DB.prepare('SELECT COUNT(*) n FROM cp_invoices WHERE no LIKE ?').bind('INV-' + yr + '-%').first()).n || 0) + 1, no = `INV-${yr}-${String(n).padStart(4, '0')}`;
      const due = date(b.due) || from;
      const pl = await DB.prepare('SELECT per_user FROM cp_plans WHERE id=?').bind(sub.plan_id).first(), th = await DB.prepare('SELECT code, prefix FROM cp_tenants WHERE code=?').bind(sub.code).first();
      const auto = money(sub.price + (pl && pl.per_user ? pl.per_user * (await userCounts(DB, th)).billable : 0));
      await DB.prepare("INSERT INTO cp_invoices(id,no,code,period_from,period_to,amount,due,status,created_at) VALUES(?,?,?,?,?,?,?,'unpaid',?)").bind('iv' + rid(5), no, sub.code, from, to2, b.amount != null && b.amount !== '' ? money(b.amount) : auto, due, now()).run();
      return J({ ok: true, no });
    }
    if (b.action === 'invoice_paid' || b.action === 'invoice_void') {
      const iv = await DB.prepare('SELECT * FROM cp_invoices WHERE id=?').bind(clean(b.id, 30)).first(); if (!iv) return E('No such invoice.', 404);
      if (b.action === 'invoice_void') { await DB.prepare("UPDATE cp_invoices SET status='void' WHERE id=?").bind(iv.id).run(); return J({ ok: true }); }
      await DB.prepare("UPDATE cp_invoices SET status='paid', paid_at=?, method=?, ref=? WHERE id=?").bind(date(b.paid_at) || now().slice(0, 10), clean(b.method, 30), clean(b.ref, 60), iv.id).run();
      await DB.prepare("UPDATE cp_subs SET renews_on=CASE WHEN renews_on < ? THEN ? ELSE renews_on END, status=CASE WHEN status='trial' THEN 'active' ELSE status END WHERE code=?").bind(iv.period_to, iv.period_to, iv.code).run();
      return J({ ok: true });
    }
    return E('Unknown action.');
  }
  /* ---- owner 2-step login ---- */
  if (p === 'owner/mfa/start' && m === 'POST') {
    const cur = await kvGet(DB, 'owner_mfa'); if (cur && cur.on) return E('2-step login is already on.');
    const secret = b32enc(crypto.getRandomValues(new Uint8Array(20))); await kvSet(DB, 'owner_mfa', { secret, on: false });
    return J({ secret, uri: otpUri('CarePoint Owner', 'Nexora Digital', secret) });
  }
  if (p === 'owner/mfa/confirm' && m === 'POST') {
    const b = await body(req); const cur = await kvGet(DB, 'owner_mfa'); if (!cur || !cur.secret) return E('Start again.');
    if (!(await totpOk(cur.secret, b && b.code))) return E('That code is not right. Type the 6-digit code your app shows now.');
    const codes = newBackupCodes(); await kvSet(DB, 'owner_mfa', { secret: cur.secret, on: true, codes: await Promise.all(codes.map(sha256)), at: now() });
    await DB.prepare('DELETE FROM cp_osess WHERE token<>?').bind(tok).run(); return J({ ok: true, codes });
  }
  if (p === 'owner/mfa/off' && m === 'POST') {
    const b = await body(req); if (!b || (await hashPw(String(b.password || ''), own.salt)) !== own.pass) return E('Your password is not right.', 403);
    await kvDel(DB, 'owner_mfa'); return J({ ok: true });
  }

  /* ---- security: sign-in log and alerts ---- */
  if (p === 'owner/security' && m === 'GET') {
    const days = Math.min(90, Math.max(1, +url.searchParams.get('days') || 7)), since = new Date(Date.now() - days * 864e5).toISOString();
    await DB.prepare('DELETE FROM cp_signins WHERE at < ?').bind(new Date(Date.now() - 180 * 864e5).toISOString()).run();
    const rows = (await DB.prepare('SELECT * FROM cp_signins WHERE at >= ? ORDER BY id DESC LIMIT 2000').bind(since).all()).results;
    const month = (await DB.prepare("SELECT tenant, username, country FROM cp_signins WHERE ok=1 AND at >= ? AND at < ? GROUP BY tenant, username, country").bind(new Date(Date.now() - 60 * 864e5).toISOString(), since).all()).results;
    const seen = new Set(month.map((r) => r.tenant + '|' + r.username + '|' + r.country));
    const alerts = [], hour = (a) => a.slice(0, 13);
    const fb = {}; rows.filter((r) => !r.ok && r.stage !== 'password ok, code needed').forEach((r) => { const k = r.tenant + '|' + r.username + '|' + hour(r.at); fb[k] = (fb[k] || 0) + 1; });
    Object.entries(fb).filter(([, n]) => n >= 5).forEach(([k, n]) => { const [tn, un, h] = k.split('|'); alerts.push({ level: 'bad', at: h + ':00', text: `${n} failed sign-ins for “${un}” at ${tn} within an hour` }); });
    const ipU = {}; rows.filter((r) => !r.ok && r.ip).forEach((r) => { (ipU[r.ip] = ipU[r.ip] || new Set()).add(r.tenant + '|' + r.username); });
    Object.entries(ipU).filter(([, set]) => set.size >= 4).forEach(([ip, set]) => alerts.push({ level: 'bad', text: `One device (${ip}) tried ${set.size} different usernames` }));
    rows.filter((r) => r.ok && r.country && month.some((x) => x.tenant === r.tenant && x.username === r.username) && !seen.has(r.tenant + '|' + r.username + '|' + r.country)).forEach((r) => alerts.push({ level: 'warn', at: r.at, text: `“${r.username}” at ${r.tenant} signed in from a new country (${r.country})` }));
    rows.filter((r) => r.tenant === '*owner*' && !r.ok && r.stage !== 'password ok, code needed').slice(0, 1).forEach((r) => alerts.push({ level: 'bad', at: r.at, text: 'Failed owner console sign-in' }));
    const ts = (await DB.prepare('SELECT code, name, prefix FROM cp_tenants').all()).results, sessions = [];
    for (const t of ts) { const d = scoped(DB, t.prefix); const c = await d.prepare('SELECT COUNT(*) n FROM sessions WHERE expires > ?').bind(Date.now()).first(); sessions.push({ code: t.code, name: t.name, active: c.n }); }
    return J({ days, signins: rows.slice(0, 500), total: rows.length, ok: rows.filter((r) => r.ok).length, failed: rows.filter((r) => !r.ok && r.stage !== 'password ok, code needed').length, locked: rows.filter((r) => /Too many/.test(r.reason || '')).length, alerts, sessions, owner_mfa: !!((await kvGet(DB, 'owner_mfa')) || {}).on });
  }

  /* ---- backups ---- */
  if (p === 'owner/backups' && m === 'GET') {
    if (!env.BK) return J({ configured: false });
    const q = async (sql, ...a) => { try { return (await env.BK.prepare(sql).bind(...a).all()).results; } catch (e) { return []; } };
    const state = await q('SELECT * FROM bk_state'), runs = await q('SELECT at, kind, ok, ms, detail FROM bk_runs ORDER BY id DESC LIMIT 30');
    const sizes = await q('SELECT tenant, COUNT(*) versions, MIN(updated_at) first FROM bk_docs GROUP BY tenant'), files = await q('SELECT tenant, COUNT(*) n, SUM(copied >= chunks) done FROM bk_files GROUP BY tenant');
    const ts = (await DB.prepare('SELECT code, name FROM cp_tenants ORDER BY created_at').all()).results;
    return J({ configured: true, hospitals: ts.map((t) => ({ ...t, state: state.find((x) => x.tenant === t.code) || null, versions: (sizes.find((x) => x.tenant === t.code) || {}).versions || 0, since: (sizes.find((x) => x.tenant === t.code) || {}).first || null, files: files.find((x) => x.tenant === t.code) || { n: 0, done: 0 } })), runs, last: runs[0] || null });
  }
  if (p === 'owner/backups' && m === 'POST') {
    if (!env.BACKUP) return E('The backup service is not connected here.', 503);
    const r = await env.BACKUP.fetch('https://carepoint-backup/run', { method: 'POST' }); const j = await r.json().catch(() => ({ ok: false, error: 'No answer from the backup service.' }));
    return J(j, r.ok ? 200 : 500);
  }
  if (p === 'owner/backup/download' && m === 'GET') {
    if (!env.BK) return E('Backups are not set up here.', 503);
    const code = clean(url.searchParams.get('code'), 24).toLowerCase(), at = clean(url.searchParams.get('at'), 30) || now();
    const t = await DB.prepare('SELECT code, name, logo, prefix, active, created_at, (icon IS NOT NULL) has_icon FROM cp_tenants WHERE code=?').bind(code).first(); if (!t) return E('No such hospital.', 404);
    // the state of every record as it was at that moment: its newest version saved on or before the time
    const rows = (await env.BK.prepare('SELECT b.col, b.id, b.data, b.deleted, b.updated_at, b.updated_by FROM bk_docs b JOIN (SELECT col, id, MAX(seq) ms FROM bk_docs WHERE tenant=?1 AND updated_at <= ?2 GROUP BY col, id) x ON x.col=b.col AND x.id=b.id AND x.ms=b.seq WHERE b.tenant=?1').bind(code, at).all()).results.filter((r) => !r.deleted);
    const us = await env.BK.prepare("SELECT data FROM bk_snap WHERE tenant=? AND kind='users' AND at <= ? ORDER BY at DESC LIMIT 1").bind(code, at).first();
    const users = us ? JSON.parse(us.data).map(({ pass, salt, ...rest }) => rest) : [];
    const body = '{"app":"CarePoint Admin","version":1,"hospital":' + JSON.stringify(t.name) + ',"as_at":' + JSON.stringify(at) + ',"at":' + JSON.stringify(now()) + ',"users":' + JSON.stringify(users) + ',"docs":[' + rows.map((r) => '{"col":' + JSON.stringify(r.col) + ',"id":' + JSON.stringify(r.id) + ',"updated_at":' + JSON.stringify(r.updated_at) + ',"updated_by":' + JSON.stringify(r.updated_by) + ',"data":' + r.data + '}').join(',') + ']}';
    return new Response(body, { headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="carepoint-${code}-as-at-${at.slice(0, 16).replace(/[:T]/g, '-')}.json"`, 'cache-control': 'no-store' } });
  }
  if (p === 'owner/password' && m === 'POST') {
    const b = await body(req); if (!b) return E('Bad request.');
    if ((await hashPw(String(b.old || ''), own.salt)) !== own.pass) return E('Current password is wrong.', 403);
    if (String(b.password || '').length < 10) return E('New password must be at least 10 characters.');
    const salt = rid(8); await DB.prepare('UPDATE cp_owner SET pass=?, salt=? WHERE id=1').bind(await hashPw(b.password, salt), salt).run();
    await DB.prepare('DELETE FROM cp_osess WHERE token<>?').bind(tok).run(); return J({ ok: true });
  }
  if (p === 'owner/hospitals' && m === 'GET') {
    const ts = (await DB.prepare('SELECT code, name, logo, prefix, active, created_at, (icon IS NOT NULL) has_icon FROM cp_tenants ORDER BY created_at').all()).results, out = [];
    for (const t of ts) {
      const d = scoped(DB, t.prefix);
      const c = await d.prepare('SELECT (SELECT COUNT(*) FROM users WHERE active=1) users, (SELECT COUNT(*) FROM docs WHERE deleted=0) records, (SELECT MAX(updated_at) FROM docs) last, (SELECT COUNT(*) FROM files) files').first();
      const admins = (await d.prepare("SELECT id,name,username,last_login FROM users WHERE role='admin' ORDER BY created_at").all()).results;
      const mf = new Set((await d.prepare("SELECT k, v FROM meta WHERE k LIKE 'mfa:%'").all()).results.filter((r) => { try { return JSON.parse(r.v).on; } catch (e) { return false; } }).map((r) => r.k.slice(4)));
      const req2 = (await d.prepare("SELECT v FROM meta WHERE k='cfg:mfa_admin'").first());
      const ses = await d.prepare('SELECT COUNT(*) n FROM sessions WHERE expires > ?').bind(Date.now()).first();
      out.push({ ...brandOf(t), has_icon: !!t.has_icon, created_at: t.created_at, ...c, admins: admins.map((a) => ({ ...a, mfa: mf.has(a.id) })), mfa_admin: !!(req2 && req2.v === '1'), sessions: ses.n });
    }
    return J({ hospitals: out });
  }
  if (p === 'owner/hospitals' && m === 'POST') {
    const b = await body(req); if (!b) return E('Bad request.');
    const code = clean(b.code, 24).toLowerCase();
    if (b.action === 'create') {
      if (!/^[a-z][a-z0-9]{1,19}$/.test(code)) return E('Hospital code: 2 to 20 letters and numbers, starting with a letter (for example "parirenyatwa").');
      if (await DB.prepare('SELECT 1 FROM cp_tenants WHERE code=?').bind(code).first()) return E('That hospital code is already used.');
      const name = clean(b.name, 90); if (!name) return E('Enter the hospital name.');
      if (!validLogo(b.logo)) return E('Logo must be a PNG, JPG or WebP picture.');
      const prefix = 'h_' + code + '_', d = scoped(DB, prefix);
      for (const q of SCHEMA) await d.prepare(q).run();
      let r; try { r = await makeUser({ DB: d }, { name: b.admin_name, username: b.admin_username, role: 'admin' }, null); }
      catch (e) { return E(/UNIQUE/.test(e.message) ? 'That username is taken.' : e.message); }
      await DB.prepare('INSERT INTO cp_tenants(code,name,logo,prefix) VALUES(?,?,?,?)').bind(code, name, b.logo || null, prefix).run();
      await audit({ DB: d }, null, 'hospital.create', null, null, `Created by Nexora Digital: ${name}`);
      return J({ ok: true, code, username: clean(b.admin_username, 40).toLowerCase(), password: r.password });
    }
    const t = await DB.prepare('SELECT code, name, logo, prefix, active, created_at, (icon IS NOT NULL) has_icon FROM cp_tenants WHERE code=?').bind(code).first(); if (!t) return E('No such hospital.', 404);
    const d = scoped(DB, t.prefix);
    if (b.action === 'edit') {
      const name = clean(b.name, 90) || t.name; if (!validLogo(b.logo)) return E('Logo must be a PNG, JPG or WebP picture.');
      await DB.prepare('UPDATE cp_tenants SET name=?, logo=? WHERE code=?').bind(name, b.logo === undefined ? t.logo : b.logo || null, code).run();
      return J({ ok: true });
    }
    if (b.action === 'icon') {
      if (typeof b.icon !== 'string' || b.icon.length > 600000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.icon)) return E('Icon must be a PNG picture.');
      await DB.prepare('UPDATE cp_tenants SET icon=? WHERE code=?').bind(b.icon, code).run();
      return J({ ok: true });
    }
    if (b.action === 'pause' || b.action === 'resume') {
      await DB.prepare('UPDATE cp_tenants SET active=? WHERE code=?').bind(b.action === 'resume' ? 1 : 0, code).run();
      if (b.action === 'pause') await d.prepare('DELETE FROM sessions').run();
      return J({ ok: true });
    }
    if (b.action === 'reset') {
      const a = await d.prepare("SELECT * FROM users WHERE id=? AND role='admin'").bind(String(b.user || '')).first(); if (!a) return E('No such administrator.', 404);
      const pw = rid(4), salt = rid(8);
      await d.prepare('UPDATE users SET pass=?, salt=?, must_change=1, active=1 WHERE id=?').bind(await hashPw(pw, salt), salt, a.id).run();
      await d.prepare('DELETE FROM sessions WHERE user_id=?').bind(a.id).run();
      await d.prepare("DELETE FROM meta WHERE k=?").bind('fail:' + a.username).run();
      await audit({ DB: d }, null, 'user.reset', 'users', a.id, 'by Nexora Digital: ' + a.username);
      return J({ ok: true, username: a.username, password: pw });
    }
    if (b.action === 'signout_all') { await d.prepare('DELETE FROM sessions').run(); await audit({ DB: d }, null, 'security.signout_all', null, null, 'by Nexora Digital'); return J({ ok: true }); }
    if (b.action === 'mfa_admin') { if (b.on) await d.prepare("INSERT INTO meta(k,v) VALUES('cfg:mfa_admin','1') ON CONFLICT(k) DO UPDATE SET v='1'").run(); else await d.prepare("DELETE FROM meta WHERE k='cfg:mfa_admin'").run(); await audit({ DB: d }, null, 'security.mfa_admin', null, null, (b.on ? 'required' : 'optional') + ' by Nexora Digital'); return J({ ok: true }); }
    if (b.action === 'reset_mfa') {
      const a = await d.prepare('SELECT * FROM users WHERE id=?').bind(String(b.user || '')).first(); if (!a) return E('No such user.', 404);
      await d.prepare('DELETE FROM meta WHERE k=?').bind('mfa:' + a.id).run(); await d.prepare('DELETE FROM sessions WHERE user_id=?').bind(a.id).run();
      await audit({ DB: d }, null, 'mfa.reset', 'users', a.id, 'by Nexora Digital: ' + a.username); return J({ ok: true });
    }
    if (b.action === 'add_admin') {
      try { const r = await makeUser({ DB: d }, { name: b.admin_name, username: b.admin_username, role: 'admin' }, null); return J({ ok: true, username: clean(b.admin_username, 40).toLowerCase(), password: r.password }); }
      catch (e) { return E(/UNIQUE/.test(e.message) ? 'That username is taken.' : e.message); }
    }
    return E('Unknown action.');
  }
  return E('Not found.', 404);
}

async function logSignin(DB, req, tenant, LOG, r, p) {
  try {
    let j = {}; try { j = await r.clone().json(); } catch (e) {}
    const ok = r.ok && !j.mfa ? 1 : 0;
    await DB.prepare('INSERT INTO cp_signins(tenant,username,ok,stage,reason,ip,country,ua) VALUES(?,?,?,?,?,?,?,?)')
      .bind(tenant, String(LOG.username || (j.user && j.user.username) || '').slice(0, 40), ok, j.mfa ? 'password ok, code needed' : LOG.stage || (p.endsWith('mfa') ? '2-step code' : 'password'), ok || j.mfa ? '' : String(j.error || r.status).slice(0, 120),
        req.headers.get('cf-connecting-ip') || '', (req.cf && req.cf.country) || '', String(req.headers.get('user-agent') || '').slice(0, 160)).run();
  } catch (e) {}
}
async function route(req, env) {
  const url = new URL(req.url), p = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, ''), m = req.method;
  if (m !== 'GET' && m !== 'HEAD') {
    const o = req.headers.get('origin'); if (o && new URL(o).host !== url.host) return E('Cross-site request blocked.', 403);
    if (!/application\/json/.test(req.headers.get('content-type') || '')) return E('Send JSON.', 415);
  }
  await ensureGlobal(env.DB);
  if (p.startsWith('owner/')) {
    const r = await ownerHandle(req, env, p, m, url);
    if ((p === 'owner/login' || p === 'owner/login/mfa') && m === 'POST') await logSignin(env.DB, req, '*owner*', { username: 'owner' }, r, p.replace('owner/', ''));
    return r;
  }
  const code = (req.headers.get('x-cp-h') || url.searchParams.get('h') || getCookie(req, 'cp_h') || 'main').toLowerCase().slice(0, 24);
  const t = await env.DB.prepare('SELECT code, name, logo, prefix, active, created_at, (icon IS NOT NULL) has_icon FROM cp_tenants WHERE code=?').bind(code).first();
  if (p === 'brand') return t ? J(brandOf(t)) : E('No hospital with that code.', 404);
  // installed phone app: each hospital gets its own name, icon and start page
  if (p === 'manifest' && m === 'GET') {
    const c = t ? t.code : 'main', nm = t ? t.name : 'CarePoint', ic = t && t.has_icon ? '/api/icon?h=' + c : '/icon-512.png';
    const short = nm.length <= 14 ? nm : nm.replace(/\b(hospital|clinic|medical|centre|center|mission|private|general)\b/gi, '').replace(/\s+/g, ' ').trim().slice(0, 14) || nm.slice(0, 14);
    return new Response(JSON.stringify({ id: '/h/' + c, name: nm + ' · CarePoint', short_name: short, description: 'CarePoint for ' + nm, start_url: '/h/' + c, scope: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#0f5c5c',
      icons: [{ src: ic, sizes: '512x512', type: 'image/png' }, { src: ic, sizes: '192x192', type: 'image/png' }, { src: ic, sizes: '512x512', type: 'image/png', purpose: 'maskable' }] }), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=300' } });
  }
  if (p === 'icon' && m === 'GET') {
    const r = t && t.has_icon ? await env.DB.prepare('SELECT icon FROM cp_tenants WHERE code=?').bind(t.code).first() : null;
    const mt = r && /^data:image\/png;base64,(.+)$/.exec(r.icon || '');
    if (!mt) return Response.redirect(new URL('/icon-512.png', url).href, 302);
    const bin = atob(mt[1]), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Response(u8, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=300' } });
  }
  if (!t) return E('No hospital with that code. Check the link you were given.', 404);
  if (!t.active) return E('This hospital’s CarePoint account is paused. Please contact support@carepointzw.app.', 423);
  const LOG = {};
  let SUB = null;
  if (p === 'me') { try { const sb = await env.DB.prepare('SELECT s.status, s.renews_on, p.name plan FROM cp_subs s LEFT JOIN cp_plans p ON p.id=s.plan_id WHERE s.code=?').bind(t.code).first(); const iv = await env.DB.prepare("SELECT no, amount, due FROM cp_invoices WHERE code=? AND status='unpaid' ORDER BY due LIMIT 1").bind(t.code).first(); if (sb) SUB = { ...sb, invoice: iv || null }; } catch (e) {} }
  const r = await handle(req, { ...env, DB: scoped(env.DB, t.prefix), SETUP_CODE: t.prefix ? '' : env.SETUP_CODE, LOG, SUB }, brandOf(t));
  if ((p === 'login' || p === 'login/mfa' || p === 'p/login') && m === 'POST') await logSignin(env.DB, req, t.code, LOG, r, p === 'p/login' ? 'patient portal' : p);
  if (p === 'login' && r.ok) { const r2 = new Response(r.body, r); r2.headers.append('set-cookie', `cp_h=${t.code}; Path=/; Secure; SameSite=Lax; Max-Age=${30 * 86400}`); return r2; }
  return r;
}

export async function onRequest(ctx) {
  const { request, env } = ctx, t0 = Date.now(); let res, err = '';
  try { res = await route(request, { ...env, WAIT: (p) => (ctx.waitUntil ? ctx.waitUntil(p) : p) }); }
  catch (e) { console.error(e); err = String(e && e.message || e).slice(0, 300); res = E('Something went wrong on the server. Try again.', 500); }
  try {
    const ms = Date.now() - t0, path = new URL(request.url).pathname.replace(/^\/api\/?/, ''), grp = path.startsWith('owner/') ? 'owner' : path.split('/')[0] || 'root';
    const hour = new Date().toISOString().slice(0, 13), bad = res.status >= 500 ? 1 : 0, slow = ms > 1500 ? 1 : 0;
    const w = env.DB.prepare('INSERT INTO cp_metrics(hour,grp,n,ms,errors,slow) VALUES(?,?,1,?,?,?) ON CONFLICT(hour,grp) DO UPDATE SET n=n+1, ms=ms+excluded.ms, errors=errors+excluded.errors, slow=slow+excluded.slow').bind(hour, grp, ms, bad, slow).run()
      .then(() => (bad || slow ? env.DB.prepare('INSERT INTO cp_errors(path,status,ms,detail) VALUES(?,?,?,?)').bind(path.slice(0, 80), res.status, ms, err || (slow ? 'slow' : '')).run() : null)).catch(() => {});
    if (ctx.waitUntil) ctx.waitUntil(w);
    if (bad && env.BACKUP) {
      const m = env.DB.prepare("SELECT v FROM cp_kv WHERE k='mail:error'").first().then(async (r) => {
        if (r && Date.now() - Number(r.v) < 30 * 60e3) return;
        await env.DB.prepare("INSERT INTO cp_kv(k,v) VALUES('mail:error',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(Date.now())).run();
        await env.BACKUP.fetch('https://backup/notify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subject: 'CarePoint: a server error happened', text: `Time: ${new Date().toISOString()}\nWhere: ${path}\nStatus: ${res.status}\nDetail: ${err || 'none'}\n\nMore in the owner app, System health: ${OWNER_URL}#/health\n(You get at most one error email every 30 minutes.)` }) });
      }).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(m);
    }
  } catch (e) {}
  return res;
}
