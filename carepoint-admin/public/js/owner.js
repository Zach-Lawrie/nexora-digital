/* CarePoint owner console: Nexora Digital adds and manages hospitals. Each hospital has its own database tables. */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function api(path, data) {
  const r = await fetch('/api/owner/' + path, { method: data ? 'POST' : 'GET', credentials: 'same-origin', headers: data ? { 'content-type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) { const e = new Error(j.error || 'Could not reach the server.'); e.status = r.status; throw e; }
  return j;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); }
const linkFor = (code) => location.origin + '/h/' + code;
// the hospital's phone-app icon: its logo centred on white, square, safe for round icons
function makeIcon(logo, name) {
  return new Promise((res) => {
    const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
    const plain = () => { x.fillStyle = '#0f5c5c'; x.fillRect(0, 0, 512, 512); x.fillStyle = '#fff'; x.font = '700 190px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(name || 'CP').replace(/\b(the|hospital|clinic)\b/gi, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'CP', 256, 268); res(c.toDataURL('image/png')); };
    if (!logo) return plain();
    const img = new Image();
    img.onload = () => { x.fillStyle = '#fff'; x.fillRect(0, 0, 512, 512); const box = 340, k = Math.min(box / img.width, box / img.height), w = img.width * k, h = img.height * k; x.imageSmoothingQuality = 'high'; x.drawImage(img, (512 - w) / 2, (512 - h) / 2, w, h); res(c.toDataURL('image/png')); };
    img.onerror = plain; img.src = logo;
  });
}
async function saveIcon(code, logo, name) { try { await api('hospitals', { action: 'icon', code, icon: await makeIcon(logo, name) }); } catch (e) {} }
function installSheet(h) {
  const link = linkFor(h.code); let qr = ''; try { const q = qrcode(0, 'M'); q.addData(link); q.make(); qr = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); } catch (e) {}
  const msg = `Hello, here is the CarePoint app for ${h.name}. Open this link on your phone and add it to your home screen: ${link}`;
  const d = sheet('Install link · ' + h.name, `<div class="row gap" style="align-items:center;margin-bottom:12px"><img src="/api/icon?h=${encodeURIComponent(h.code)}&v=${Date.now()}" alt="" style="width:64px;height:64px;border-radius:16px;border:1px solid var(--line)"><div><b>${esc(h.name)}</b><div class="muted sm">This is how the app shows on their phone.</div></div></div>
    <div class="link" style="word-break:break-all"><b>${esc(link)}</b></div>
    <div class="row gap mt"><button class="btn" id="iCopy">Copy link</button><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Send on WhatsApp</a><a class="btn ghost" href="${esc(link)}" target="_blank" rel="noopener">Open</a></div>
    ${qr ? `<div class="qrbox mt" style="max-width:200px">${qr}</div><p class="muted sm">Staff can scan this with their phone camera.</p>` : ''}
    <p class="sm mt"><b>Android:</b> open the link in Chrome, then tap “Install app” (or ⋮ → “Add to Home screen”).<br><b>iPhone:</b> open the link in Safari, tap Share, then “Add to Home Screen”.</p>`);
  $('#iCopy', d).onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch (x) { toast(link); } };
}
const when = (s) => (s ? new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'never');
const CROSS = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="11" fill="#0f5c5c"/><path d="M17 9h6v8h8v6h-8v8h-6v-8H9v-6h8z" fill="#fff"/></svg>');
const slug = (s) => String(s || '').toLowerCase().replace(/hospital|clinic|medical|centre|center|the\b/g, '').replace(/[^a-z0-9]/g, '').slice(0, 20) || '';

function sheet(title, html) {
  closeSheet();
  const d = document.createElement('div'); d.className = 'drop'; d.id = 'drop';
  d.innerHTML = `<div class="sheet" role="dialog" aria-label="${esc(title)}"><button class="x" aria-label="Close" data-close>×</button><h2>${esc(title)}</h2>${html}</div>`;
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) closeSheet(); });
  document.body.appendChild(d); return d;
}
function closeSheet() { const d = $('#drop'); if (d) d.remove(); }

// shrink a picked logo to at most 256 px so it loads fast on phones
function readLogo(file) {
  return new Promise((res, rej) => {
    if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type)) return rej(new Error('Pick a picture (PNG or JPG).'));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 256 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      let out = c.toDataURL('image/png'); if (out.length > 300000) out = c.toDataURL('image/jpeg', 0.85);
      res(out);
    };
    img.onerror = () => rej(new Error('That picture could not be opened.'));
    img.src = url;
  });
}
function logoPicker(form, current) {
  const box = $('.pick', form), img = $('img', box), inp = $('input[type=file]', box);
  form._logo = current === undefined ? undefined : current;
  inp.onchange = async () => { const f = inp.files[0]; if (!f) return; try { form._logo = await readLogo(f); img.src = form._logo; } catch (e) { $('.err', form).textContent = e.message; } };
  const rm = $('[data-rmlogo]', box); if (rm) rm.onclick = () => { form._logo = ''; img.src = CROSS; };
}
const pickHtml = (logo) => `<div class="full"><label>Logo</label><div class="pick"><img src="${esc(logo || CROSS)}" alt=""><div class="row"><label class="btn ghost sm" style="margin:0">Choose picture<input type="file" accept="image/*" hidden></label>${logo !== undefined ? '<button type="button" class="btn ghost sm" data-rmlogo>Remove</button>' : ''}</div></div><p class="muted sm">PNG or JPG. Square logos look best.</p></div>`;

function credsHtml(h, username, password, isNew) {
  const msg = `Hello. Your CarePoint Admin system for ${h.name} is ready.\n\nOpen: ${linkFor(h.code)}\nHospital code: ${h.code}\nUsername: ${username}\nTemporary password: ${password}\n\nYou will be asked to choose your own password when you first sign in. You can install it as an app from the sign-in page.\n\nNeed help? Email support@carepointzw.app\n\nNexora Digital`;
  return `<p>${isNew ? 'The hospital is set up with its own separate database.' : 'New temporary password made.'} Send these details to the administrator. The password is shown only once.</p>
    <div class="secret"><div>Link: <span class="link">${esc(linkFor(h.code))}</span></div><div class="mt">Hospital code: <b>${esc(h.code)}</b></div><div>Username: <b>${esc(username)}</b></div><div>Temporary password: <b>${esc(password)}</b></div></div>
    <div class="row"><button class="btn" id="cpM">Copy message</button><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Send on WhatsApp</a></div>
    <textarea id="msgT" hidden>${esc(msg)}</textarea>`;
}
function wireCopy(d) { const b = $('#cpM', d); if (b) b.onclick = async () => { try { await navigator.clipboard.writeText($('#msgT', d).value); toast('Message copied'); } catch (e) { toast('Copy did not work. Select the details and copy them.'); } }; }

/* ---------------- screens ---------------- */
const LOGO = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#fff"/><path d="M17 9h6v8h8v6h-8v8h-6v-8H9v-6h8z" fill="#1d6b5c"/></svg>';
const pill = (t, c) => `<span class="pill ${c || ''}">${esc(t)}</span>`;
const kpi = (label, value, sub, tone, icon) => `<div class="kpi ${tone || ''}"><div class="l"><i>${icon || ''}</i>${esc(label)}</div><div class="v">${value}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
const table = (cols, rows, empty) => (rows.length ? `<div class="tw"><table><thead><tr>${cols.map((c) => `<th class="${c.n ? 'n' : ''}">${esc(c.h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.n ? 'n' : ''}">${c.f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<div class="empty">${esc(empty || 'Nothing yet.')}</div>`);
const ago = (s) => { if (!s) return 'never'; const m = Math.round((Date.now() - new Date(s)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
let ST = {}, HOSP = [];
const PAGES = [
  ['OVERVIEW', [['overview', 'Overview', '◧'], ['executive', 'Executive dashboard', '▦'], ['insights', 'Insights', '✦']]],
  ['HOSPITALS', [['hospitals', 'Hospitals', '✚'], ['staff', 'Staff and access', '☺'], ['activity', 'Activity', '≡']]],
  ['BILLING', [['billing', 'Subscriptions', '$']]],
  ['PROTECTION', [['backups', 'Backups', '⛁'], ['security', 'Security', '⚿'], ['health', 'System health', '♥']]],
  ['ACCOUNT', [['settings', 'Settings', '⚙']]],
];
const TITLES = { executive: ['Executive dashboard', 'Performance across every hospital'], insights: ['Insights', 'Unusual payments and expected patient numbers, worked out from each hospital’s records'], staff: ['Staff and access', 'Every login at every hospital'], activity: ['Activity', 'The latest changes across all hospitals'], billing: ['Subscriptions', 'Plans, renewals and invoices to hospitals'], health: ['System health', 'Speed, errors and backups'], overview: ['Overview', 'Every hospital on CarePoint at a glance'], hospitals: ['Hospitals', 'Each hospital has its own separate database, users and sign-in link'], backups: ['Backups', 'Automatic copies of every hospital’s records, checked against the live data'], security: ['Security', 'Sign-ins, failed attempts and anything unusual'], settings: ['Settings', 'Your owner password and 2-step login'] };
const page = () => (location.hash.replace('#/', '') || 'overview').split('?')[0];

async function start() {
  const app = $('#app');
  try { ST = await api('state'); } catch (e) { app.innerHTML = `<div class="card auth"><h1>No connection</h1><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`; return; }
  if (ST.setup) return setupView(app);
  if (!ST.signed) return loginView(app);
  app.innerHTML = `<div class="shell"><aside class="side"><div class="logo">${LOGO}<div><b>CarePoint</b><span>Owner console</span></div></div>
    <nav id="nav">${PAGES.map(([g, items]) => `<div class="grp">${g}</div>${items.map(([k, t, ic]) => `<a href="#/${k}" data-k="${k}"><i>${ic}</i>${t}<em data-b="${k}" hidden></em></a>`).join('')}`).join('')}</nav>
    <div class="me"><div class="av">ND</div><div><b>Nexora Digital</b><span>Owner</span></div><button id="outB" title="Sign out" aria-label="Sign out">⎋</button></div></aside>
    <div><div class="top"><button class="menu" id="mB" aria-label="Menu">☰</button><span class="crumb" id="crumb"></span><span class="sp"></span>${ST.staging ? '<span class="stg">STAGING · test copy</span>' : ''}${ST.mfa_on ? '' : '<a class="btn sm ghost" href="#/settings">Turn on 2-step login</a>'}</div><main id="main"></main></div></div>`;
  $('#outB').onclick = async () => { await api('logout', {}); location.hash = ''; start(); };
  $('#mB').onclick = () => document.body.classList.toggle('navopen');
  window.onhashchange = go; go();
}
async function go() {
  const k = TITLES[page()] ? page() : 'overview', main = $('#main'); if (!main) return;
  document.body.classList.remove('navopen');
  document.querySelectorAll('#nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.k === k ? 'page' : 'false'));
  $('#crumb').textContent = TITLES[k][0];
  main.innerHTML = `<h1>${esc(TITLES[k][0])}</h1><p class="sub">${esc(TITLES[k][1])}</p><div id="pg"><p class="empty">Loading…</p></div>`;
  try { await ({ overview: overviewPage, executive: executivePage, insights: (el) => (typeof insightsPage === 'function' ? insightsPage(el) : (el.innerHTML = '<div class="empty">Coming soon</div>')), hospitals: hospitalsPage, staff: staffPage, activity: activityPage, billing: billingPage, backups: backupsPage, security: securityPage, health: healthPage, settings: settingsPage })[k]($('#pg')); }
  catch (e) { if (e.status === 401) return start(); $('#pg').innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
}
function setupView(app) {
  app.innerHTML = `<div class="card auth"><h1>Set up the owner console</h1><p class="muted">This is where Nexora Digital adds hospitals. Enter the setup code and choose a strong owner password.</p>
  <form id="sf"><label>Setup code</label><input name="code" required><label class="mt">Owner password (10+ characters)</label><input type="password" name="password" minlength="10" autocomplete="new-password" required><p class="err"></p><button class="btn" style="width:100%">Create owner password</button></form></div>`;
  $('#sf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('setup', { code: f.elements.code.value.trim(), password: f.elements.password.value }); await api('login', { password: f.elements.password.value }); start(); } catch (x) { $('.err', f).textContent = x.message; } };
}
function loginView(app) {
  app.innerHTML = `<div class="card auth"><div class="row" style="gap:10px;margin-bottom:10px"><span style="width:40px;height:40px;display:inline-block">${LOGO.replace('fill="#fff"', 'fill="#1d6b5c"').replace('fill="#1d6b5c"/></svg>', 'fill="#fff"/></svg>')}</span><div><b>CarePoint</b><div class="muted sm">Owner console · Nexora Digital</div></div></div>
  <h1>Owner sign in</h1><p class="muted">Hospital staff sign in on their hospital’s link, not here.</p>
  <form id="lf"><label>Owner password</label><input type="password" name="password" autocomplete="current-password" required><p class="err"></p><button class="btn" style="width:100%;justify-content:center">Sign in</button></form></div>`;
  $('#lf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { const r = await api('login', { password: f.elements.password.value }); if (r.mfa) return codeView(app, r.ticket); start(); } catch (x) { $('.err', f).textContent = x.message; } };
}
function codeView(app, ticket) {
  app.innerHTML = `<div class="card auth"><h1>Enter your code</h1><p class="muted">Type the 6-digit code from your authenticator app, or one of your backup codes.</p>
  <form id="cf"><label>Code</label><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required autofocus style="font-size:22px;letter-spacing:4px;text-align:center"><p class="err"></p><button class="btn" style="width:100%;justify-content:center">Continue</button></form><p class="muted sm"><a href="#" id="bk">Back</a></p></div>`;
  $('#bk').onclick = (e) => { e.preventDefault(); loginView(app); };
  $('#cf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('login/mfa', { ticket, code: f.elements.code.value.trim() }); start(); } catch (x) { $('.err', f).textContent = x.message; if (/password again/.test(x.message)) setTimeout(() => loginView(app), 1800); } };
}
function passwordSheet() {
  const d = sheet('Change owner password', `<form id="pf"><label>Current password</label><input type="password" name="old" required><label class="mt">New password (10+)</label><input type="password" name="password" minlength="10" required><p class="err"></p><button class="btn">Save</button></form>`);
  $('#pf', d).onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('password', { old: f.elements.old.value, password: f.elements.password.value }); closeSheet(); toast('Password changed. Other devices are signed out.'); } catch (x) { $('.err', f).textContent = x.message; } };
}

/* ---------------- overview ---------------- */
async function overviewPage(el) {
  const [h, b, s, st] = await Promise.all([api('hospitals'), api('backups').catch(() => ({ configured: false })), api('security?days=7').catch(() => null), api('staff').catch(() => ({ staff: [] }))]);
  const waitN = st.staff.filter((u) => u.active && ['pending', 'expired'].includes(u.access)).length;
  HOSP = h.hospitals;
  const act = HOSP.filter((x) => x.active), users = HOSP.reduce((a, x) => a + (x.users || 0), 0), recs = HOSP.reduce((a, x) => a + (x.records || 0), 0);
  const okB = b.configured ? b.hospitals.filter((x) => x.state && x.state.ok).length : 0;
  const lastB = b.configured && b.last ? b.last.at : null, bTone = !b.configured ? 'warn' : !lastB || Date.now() - new Date(lastB) > 3 * 3600e3 ? 'bad' : okB === b.hospitals.length ? 'ok' : 'warn';
  const alerts = s ? s.alerts : [];
  el.innerHTML = `${waitN ? `<div class="alert warn" style="margin-bottom:14px">⚿ <b>${waitN} new login${waitN === 1 ? '' : 's'}</b> waiting for an access key. <a href="#/staff">Approve in Staff and access</a></div>` : ''}<div class="kpis">${kpi('Hospitals', act.length, `${HOSP.length - act.length} paused`, '', '✚')}${kpi('Active staff logins', users, `${HOSP.reduce((a, x) => a + (x.sessions || 0), 0)} signed in now`, '', '☺')}${kpi('Records stored', recs.toLocaleString(), `${HOSP.reduce((a, x) => a + (x.files || 0), 0)} files`, '', '▤')}${kpi('Last backup', lastB ? ago(lastB) : b.configured ? 'not yet' : 'not set up', b.configured ? `${okB}/${b.hospitals.length} hospitals checked ✓` : '', bTone, '⛁')}</div>
    <div class="kpis">${kpi('Sign-ins (7 days)', s ? s.ok : '–', s ? `${s.failed} failed` : '', '', '→')}${kpi('Security alerts', alerts.length, alerts.length ? 'see Security' : 'nothing unusual', alerts.some((a) => a.level === 'bad') ? 'bad' : alerts.length ? 'warn' : 'ok', '⚿')}${kpi('2-step login (owner)', ST.mfa_on ? 'On' : 'Off', ST.mfa_on ? 'protected' : 'turn on in Settings', ST.mfa_on ? 'ok' : 'warn', '⚿')}${kpi('Admins with 2-step login', HOSP.reduce((a, x) => a + x.admins.filter((d) => d.mfa).length, 0) + ' / ' + HOSP.reduce((a, x) => a + x.admins.length, 0), '', '', '☺')}</div>
    <div class="grid2"><div class="card"><h3>Hospitals</h3>${table([{ h: 'Hospital', f: (x) => `<b>${esc(x.name)}</b><div class="muted sm">${esc(x.code)}</div>` }, { h: 'Status', f: (x) => pill(x.active ? 'Active' : 'Paused', x.active ? 'ok' : 'bad') }, { h: 'Users', n: 1, f: (x) => x.users }, { h: 'Records', n: 1, f: (x) => (x.records || 0).toLocaleString() }, { h: 'Last change', f: (x) => esc(ago(x.last)) }], HOSP)}</div>
    <div class="card"><h3>Needs attention</h3>${[...(!ST.mfa_on ? [{ level: 'warn', text: 'Turn on 2-step login for the owner console (Settings).' }] : []), ...(!b.configured ? [{ level: 'warn', text: 'Backups are not connected on this site.' }] : bTone === 'bad' ? [{ level: 'bad', text: 'No backup in the last 3 hours. Open Backups.' }] : []), ...alerts.slice(0, 6)].map((a) => `<div class="alert ${a.level}">${a.level === 'bad' ? '⚠' : '•'} <span>${esc(a.text)}${a.at ? ` <span class="muted sm">· ${esc(when(a.at))}</span>` : ''}</span></div>`).join('') || '<div class="alert ok">✓ Nothing needs attention.</div>'}</div></div>`;
}

/* ---------------- hospitals ---------------- */
async function hospitalsPage(el) {
  HOSP = (await api('hospitals')).hospitals;
  el.innerHTML = `<div class="bar"><span class="muted">${HOSP.length} hospital${HOSP.length === 1 ? '' : 's'}</span><span class="sp"></span><button class="btn" id="addB">+ Add hospital</button></div>
  ${HOSP.map((h) => `<div class="card hosp"><img class="logo" src="${esc(h.logo || CROSS)}" alt=""><div class="body">
    <h3>${esc(h.name)} ${pill(h.active ? 'Active' : 'Paused', h.active ? 'ok' : 'bad')}</h3>
    <div class="stats"><span>Code: <b>${esc(h.code)}</b></span><span>${h.users} active user${h.users === 1 ? '' : 's'}</span><span>${h.sessions || 0} signed in now</span><span>${(h.records || 0).toLocaleString()} records</span><span>${h.files} files</span><span>Last change: ${esc(when(h.last))}</span></div>
    <div class="link">${esc(linkFor(h.code))}</div>
    <ul class="admins">${h.admins.map((a) => `<li>Admin: <b>${esc(a.name)}</b> (${esc(a.username)}) ${a.mfa ? pill('2-step on', 'ok') : pill('2-step off', h.mfa_admin ? 'bad' : '')} · last sign-in ${esc(when(a.last_login))} <button class="btn ghost sm" data-reset="${esc(h.code)}" data-user="${esc(a.id)}">Reset password</button>${a.mfa ? `<button class="btn ghost sm" data-rmfa="${esc(h.code)}" data-user="${esc(a.id)}">Reset 2-step</button>` : ''}</li>`).join('') || '<li class="muted">No administrator yet</li>'}</ul>
    <p class="mt"><label class="toggle"><input type="checkbox" data-mfareq="${esc(h.code)}" ${h.mfa_admin ? 'checked' : ''}> Require 2-step login for administrators</label></p>
    <div class="row mt"><button class="btn ghost sm" data-edit="${esc(h.code)}">Edit name / logo</button><button class="btn ghost sm" data-admin="${esc(h.code)}">Add administrator</button><button class="btn sm" data-install="${esc(h.code)}">Install link</button><button class="btn ghost sm" data-copy="${esc(h.code)}">Copy link</button><a class="btn ghost sm" href="${esc(linkFor(h.code))}" target="_blank" rel="noopener">Open</a><button class="btn ghost sm" data-out="${esc(h.code)}">Sign everyone out</button><button class="btn ${h.active ? 'danger' : ''} sm" data-pause="${esc(h.code)}">${h.active ? 'Pause' : 'Resume'}</button></div>
  </div></div>`).join('')}`;
  $('#addB').onclick = addSheet;
  el.onchange = async (e) => {
    const c = e.target.closest('[data-mfareq]'); if (!c) return;
    const h = HOSP.find((x) => x.code === c.dataset.mfareq);
    if (c.checked && !confirm(`Require 2-step login for administrators at ${h.name}? Each administrator will be asked to set it up (about a minute, with a phone app) the next time they open CarePoint.`)) { c.checked = false; return; }
    try { await api('hospitals', { action: 'mfa_admin', code: h.code, on: c.checked }); toast(c.checked ? '2-step login is now required for administrators' : '2-step login is now optional'); go(); } catch (x) { toast(x.message); c.checked = !c.checked; }
  };
  el.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const h = HOSP.find((x) => x.code === (b.dataset.edit || b.dataset.reset || b.dataset.pause || b.dataset.copy || b.dataset.install || b.dataset.admin || b.dataset.out || b.dataset.rmfa));
    if (!h) return;
    if (b.dataset.edit) return editSheet(h);
    if (b.dataset.admin) return adminSheet(h);
    if (b.dataset.install) { if (!h.has_icon) { b.disabled = true; b.textContent = 'Preparing…'; await saveIcon(h.code, h.logo, h.name); h.has_icon = 1; b.disabled = false; b.textContent = 'Install link'; } return installSheet(h); }
    if (b.dataset.copy) { try { await navigator.clipboard.writeText(linkFor(h.code)); toast('Link copied'); } catch (x) { toast(linkFor(h.code)); } return; }
    if (b.dataset.reset) {
      if (!confirm('Make a new temporary password for this administrator? Their old password stops working.')) return;
      try { const r = await api('hospitals', { action: 'reset', code: h.code, user: b.dataset.user }); wireCopy(sheet('New password', credsHtml(h, r.username, r.password))); } catch (x) { toast(x.message); }
      return;
    }
    if (b.dataset.rmfa) { if (!confirm('Reset 2-step login for this administrator (lost phone)? They sign in with just their password and set it up again.')) return; try { await api('hospitals', { action: 'reset_mfa', code: h.code, user: b.dataset.user }); toast('2-step login reset'); go(); } catch (x) { toast(x.message); } return; }
    if (b.dataset.out) { if (!confirm(`Sign everyone at ${h.name} out on all devices? They can sign straight back in. Use this if a phone or laptop was lost or stolen.`)) return; try { await api('hospitals', { action: 'signout_all', code: h.code }); toast('Everyone is signed out'); go(); } catch (x) { toast(x.message); } return; }
    if (b.dataset.pause) {
      const pause = h.active; if (pause && !confirm(`Pause ${h.name}? Everyone there is signed out and cannot sign in until you resume it. No data is deleted.`)) return;
      try { await api('hospitals', { action: pause ? 'pause' : 'resume', code: h.code }); toast(pause ? 'Paused' : 'Resumed'); go(); } catch (x) { toast(x.message); }
    }
  };
}

/* ---------------- backups ---------------- */
async function backupsPage(el) {
  const b = await api('backups');
  if (!b.configured) { el.innerHTML = `<div class="card"><h3>Backups are not connected on this site</h3><p class="muted">${ST.staging ? 'This is the staging (test) copy. Automatic backups run on the live system only.' : 'The backup service is not linked. Contact Nexora Digital.'}</p></div>`; return; }
  const ok = b.hospitals.filter((x) => x.state && x.state.ok).length, last = b.last;
  const fresh = last && Date.now() - new Date(last.at) < 3 * 3600e3;
  const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  el.innerHTML = `<div class="bar"><span class="sp"></span><button class="btn" id="runB">Back up now</button></div>
    <div class="kpis">${kpi('Last backup', last ? ago(last.at) : 'not yet', last ? when(last.at) : 'the first run starts within minutes', fresh ? 'ok' : 'bad', '⛁')}${kpi('Checked against live data', `${ok} / ${b.hospitals.length}`, 'hospitals match exactly', ok === b.hospitals.length ? 'ok' : 'warn', '✓')}${kpi('Record versions kept', b.hospitals.reduce((a, x) => a + x.versions, 0).toLocaleString(), 'every change is kept, not just the latest', '', '▤')}${kpi('Files copied', `${b.hospitals.reduce((a, x) => a + (x.files.done || 0), 0)} / ${b.hospitals.reduce((a, x) => a + (x.files.n || 0), 0)}`, 'scans, claims, invoices, slips', '', '📎')}</div>
    <div class="card"><h3>By hospital</h3>${table([{ h: 'Hospital', f: (x) => `<b>${esc(x.name)}</b>` }, { h: 'Check', f: (x) => (x.state ? (x.state.ok ? pill('Matches live', 'ok') : /still copying/.test(x.state.detail) ? pill('Copying…', 'warn') : pill('Check failed', 'bad')) : pill('Waiting', 'warn')) }, { h: 'Details', f: (x) => `<span class="sm">${esc(x.state ? x.state.detail : 'First copy not made yet')}</span>` }, { h: 'Last checked', f: (x) => esc(x.state && x.state.verified_at ? ago(x.state.verified_at) : '–') }, { h: 'Kept since', f: (x) => esc(x.since ? when(x.since) : '–') }, { h: 'Download', f: (x) => `<div class="row"><button class="btn ghost sm" data-dl="${esc(x.code)}">As it is now</button><button class="btn ghost sm" data-dlat="${esc(x.code)}">At a date…</button></div>` }], b.hospitals)}</div>
    <div class="grid2"><div class="card"><h3>How CarePoint is protected</h3><ol style="margin:0;padding-left:18px;line-height:1.7"><li><b>Every 30 minutes</b> any change is copied to a separate backup database, and every version is kept, so a hospital can be rebuilt as it was at any moment.</li><li>After each copy, the backup is <b>checked</b> record by record against the live data.</li><li>Cloudflare also keeps a <b>point-in-time restore</b> of the whole live database for the last 7 days.</li><li>Each hospital’s administrator can download a full backup from <b>Backup & restore</b>. Downloads here open in that same <b>Restore</b> page.</li></ol></div>
    <div class="card"><h3>Recent backup runs</h3>${table([{ h: 'When', f: (r) => esc(when(r.at)) }, { h: 'Result', f: (r) => (r.ok ? pill('OK', 'ok') : pill('Problem', 'bad')) }, { h: 'Took', n: 1, f: (r) => (r.ms / 1000).toFixed(1) + ' s' }, { h: 'Details', f: (r) => `<span class="sm">${esc((r.detail || '').split('\n').join(' · '))}</span>` }], b.runs.slice(0, 12), 'No runs yet.')}</div></div>`;
  $('#runB').onclick = async (e) => { const btn = e.target; btn.disabled = true; btn.textContent = 'Backing up…'; try { const r = await api('backups', { action: 'run' }); toast(r.ok ? 'Backup done and checked' : 'Backup ran with a problem: see the runs list'); } catch (x) { toast(x.message); } go(); };
  el.onclick = (e) => {
    const b1 = e.target.closest('[data-dl]'), b2 = e.target.closest('[data-dlat]');
    if (b1) location.href = '/api/owner/backup/download?code=' + encodeURIComponent(b1.dataset.dl);
    if (b2) { const d = sheet('Download as it was at…', `<form id="af"><label>Date and time</label><input type="datetime-local" name="at" value="${nowLocal}" max="${nowLocal}" required><p class="muted sm">You get every record exactly as it stood at that moment. A hospital administrator can load it under Backup & restore → Restore.</p><button class="btn">Download</button></form>`); $('#af', d).onsubmit = (ev) => { ev.preventDefault(); const at = new Date(ev.target.elements.at.value).toISOString(); closeSheet(); location.href = '/api/owner/backup/download?code=' + encodeURIComponent(b2.dataset.dlat) + '&at=' + encodeURIComponent(at); }; }
  };
}

/* ---------------- security ---------------- */
async function securityPage(el) {
  const days = +(sessionStorage.getItem('secDays') || 7), s = await api('security?days=' + days);
  const dev = (ua) => (/iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows PC' : /Macintosh/.test(ua) ? 'Mac' : ua ? 'Other' : '');
  const hn = (c) => (c === '*owner*' ? 'Owner console' : (HOSP.find((x) => x.code === c) || {}).name || c);
  if (!HOSP.length) HOSP = (await api('hospitals')).hospitals;
  el.innerHTML = `<div class="bar"><select id="dS">${[1, 7, 30, 90].map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>${d === 1 ? 'Last 24 hours' : 'Last ' + d + ' days'}</option>`).join('')}</select></div>
    <div class="kpis">${kpi('Successful sign-ins', s.ok, '', '', '→')}${kpi('Failed sign-ins', s.failed, 'wrong password or code', s.failed > 20 ? 'warn' : '', '✕')}${kpi('Accounts locked', s.locked, 'after too many wrong tries', s.locked ? 'warn' : '', '⚿')}${kpi('Alerts', s.alerts.length, s.alerts.length ? 'see below' : 'nothing unusual', s.alerts.some((a) => a.level === 'bad') ? 'bad' : s.alerts.length ? 'warn' : 'ok', '⚠')}</div>
    <div class="grid2"><div class="card"><h3>Alerts</h3>${s.alerts.map((a) => `<div class="alert ${a.level}">${a.level === 'bad' ? '⚠' : '•'} <span>${esc(a.text)}${a.at ? ` <span class="sm">· ${esc(when(a.at))}</span>` : ''}</span></div>`).join('') || '<div class="alert ok">✓ No unusual activity.</div>'}<p class="muted sm">CarePoint flags 5+ failed sign-ins for one person within an hour, one device trying many usernames, sign-ins from a new country, and failed owner sign-ins.</p></div>
    <div class="card"><h3>Signed in now</h3>${table([{ h: 'Hospital', f: (x) => `<b>${esc(x.name)}</b>` }, { h: 'Devices', n: 1, f: (x) => x.active }, { h: '', f: (x) => (x.active ? `<button class="btn ghost sm" data-out="${esc(x.code)}">Sign everyone out</button>` : '') }], s.sessions)}</div></div>
    <div class="card"><h3>Sign-in log</h3>${table([{ h: 'When', f: (r) => esc(when(r.at)) }, { h: 'Where', f: (r) => esc(hn(r.tenant)) }, { h: 'Username', f: (r) => `<b>${esc(r.username || '–')}</b>` }, { h: 'Result', f: (r) => (r.ok ? pill('Signed in', 'ok') : r.stage === 'password ok, code needed' ? pill('Code asked', '') : pill('Failed', 'bad')) }, { h: 'Step', f: (r) => esc(r.stage || '') }, { h: 'Reason', f: (r) => `<span class="sm">${esc(r.reason || '')}</span>` }, { h: 'Country', f: (r) => esc(r.country || '') }, { h: 'Device', f: (r) => esc(dev(r.ua)) }], s.signins.slice(0, 200), 'No sign-ins in this period.')}</div>`;
  $('#dS').onchange = (e) => { sessionStorage.setItem('secDays', e.target.value); go(); };
  el.onclick = async (e) => { const b = e.target.closest('[data-out]'); if (!b) return; const h = s.sessions.find((x) => x.code === b.dataset.out); if (!confirm(`Sign everyone at ${h.name} out on all devices?`)) return; try { await api('hospitals', { action: 'signout_all', code: h.code }); toast('Everyone is signed out'); go(); } catch (x) { toast(x.message); } };
}

/* ---------------- settings ---------------- */
async function settingsPage(el) {
  el.innerHTML = `<div class="grid2"><div class="card"><h3>Owner password</h3><p class="muted">Use a long password that you don’t use anywhere else.</p><button class="btn ghost" id="pwB">Change password</button></div>
    <div class="card" id="mfc"><h3>2-step login ${ST.mfa_on ? pill('On', 'ok') : pill('Off', 'warn')}</h3><p class="muted">${ST.mfa_on ? 'Signing in needs your password and a code from your phone.' : 'The owner console controls every hospital. Turn this on so a stolen password alone cannot get in.'}</p><div class="row">${ST.mfa_on ? '<button class="btn ghost danger" id="mOff">Turn off</button>' : '<button class="btn" id="mOn">Turn on 2-step login</button>'}</div><div id="mBox" class="mt"></div></div></div>`;
  $('#pwB').onclick = passwordSheet;
  el.insertAdjacentHTML('beforeend', `<div class="card mt"><h3>Email notifications</h3><p class="muted">CarePoint emails <b>lorensomumba@gmail.com</b> from notifications@carepointzw.app when a new login is waiting for an access key, when someone asks for an approval, when a server error happens (at most one every 30 minutes) and when a backup fails.</p><button class="btn ghost" id="ntB">Send a test email</button> <span class="muted sm" id="ntR"></span></div>`);
  $('#ntB').onclick = async () => { $('#ntR').textContent = 'Sending…'; try { const r = await api('notify-test', {}); $('#ntR').textContent = r.ok ? 'Sent. Check your inbox (and spam) in a minute.' : 'Could not send: ' + (r.error || 'unknown'); } catch (x) { $('#ntR').textContent = x.message; } };
  if ($('#mOn')) $('#mOn').onclick = async () => {
    const box = $('#mBox'); box.innerHTML = '<p class="muted">Preparing…</p>';
    try {
      const r = await api('mfa/start', {}); let qr = ''; try { const q = qrcode(0, 'M'); q.addData(r.uri); q.make(); qr = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); } catch (e) {}
      box.innerHTML = `<ol style="padding-left:18px"><li>Install <b>Google Authenticator</b> or <b>Microsoft Authenticator</b> on your phone.</li><li>Tap <b>+</b> and scan:</li></ol><div class="qrbox">${qr}</div><p class="muted sm">Or enter this setup key: <b class="mono">${esc(r.secret.replace(/(.{4})/g, '$1 ').trim())}</b></p><form id="mc"><label>3. Type the 6-digit code from the app</label><input name="code" inputmode="numeric" maxlength="6" required><p class="err"></p><button class="btn">Turn on</button></form>`;
      $('#mc').onsubmit = async (e) => { e.preventDefault(); try { const x = await api('mfa/confirm', { code: e.target.elements.code.value.trim() }); ST.mfa_on = true; box.innerHTML = `<div class="alert ok">✓ 2-step login is on.</div><p><b>Save these backup codes</b> somewhere safe. Each works once if you lose your phone.</p><div class="codes">${x.codes.map((c) => `<b class="mono">${esc(c)}</b>`).join('')}</div><button class="btn" id="cDone">I have saved them</button>`; $('#cDone').onclick = () => start(); } catch (er) { $('.err', e.target).textContent = er.message; } };
    } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
  if ($('#mOff')) $('#mOff').onclick = () => { const d = sheet('Turn off 2-step login', '<form id="of"><label>Owner password</label><input type="password" name="password" required><p class="err"></p><button class="btn danger">Turn off</button></form>'); $('#of', d).onsubmit = async (e) => { e.preventDefault(); try { await api('mfa/off', { password: e.target.elements.password.value }); closeSheet(); ST.mfa_on = false; toast('2-step login is off'); start(); } catch (x) { $('.err', e.target).textContent = x.message; } }; };
}
function addSheet() {
  const d = sheet('Add a hospital', `<form id="af" class="grid">
    <div class="full"><label>Hospital name</label><input name="name" placeholder="for example: Avenues Clinic" required></div>
    <div class="full"><label>Hospital code (used in the sign-in link)</label><input name="code" placeholder="avenues" pattern="[a-z][a-z0-9]{1,19}" required><p class="muted sm" id="cH">Small letters and numbers only. It cannot be changed later.</p></div>
    ${pickHtml()}
    <div class="full"><h3 style="margin:6px 0 0;font-size:15px">First administrator</h3></div>
    <div><label>Full name</label><input name="admin_name" required></div>
    <div><label>Username</label><input name="admin_username" autocapitalize="none" pattern="[a-z0-9._-]{3,40}" required></div>
    <div class="full"><p class="err"></p><button class="btn">Create hospital</button></div></form>`);
  const f = $('#af', d); let codeTouched = false;
  logoPicker(f);
  f.elements.name.oninput = () => { if (!codeTouched) f.elements.code.value = slug(f.elements.name.value); upd(); };
  f.elements.code.oninput = () => { codeTouched = true; f.elements.code.value = f.elements.code.value.toLowerCase().replace(/[^a-z0-9]/g, ''); upd(); };
  const upd = () => { $('#cH', d).textContent = f.elements.code.value ? 'Link: ' + linkFor(f.elements.code.value) : 'Small letters and numbers only. It cannot be changed later.'; };
  f.elements.admin_username.oninput = () => { f.elements.admin_username.value = f.elements.admin_username.value.toLowerCase().replace(/\s/g, ''); };
  f.onsubmit = async (e) => {
    e.preventDefault(); const btn = $('button.btn:not(.ghost)', f); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      const r = await api('hospitals', { action: 'create', name: f.elements.name.value.trim(), code: f.elements.code.value, logo: f._logo || '', admin_name: f.elements.admin_name.value.trim(), admin_username: f.elements.admin_username.value.trim() });
      const h = { code: r.code, name: f.elements.name.value.trim() };
      await saveIcon(r.code, f._logo || '', h.name);
      wireCopy(sheet('Hospital created', credsHtml(h, r.username, r.password, true)));
      go();
    } catch (x) { $('.err', f).textContent = x.message; btn.disabled = false; btn.textContent = 'Create hospital'; }
  };
}
function editSheet(h) {
  const d = sheet('Edit ' + h.name, `<form id="ef" class="grid"><div class="full"><label>Hospital name</label><input name="name" value="${esc(h.name)}" required></div>${pickHtml(h.logo || '')}<div class="full"><p class="muted sm">Code <b>${esc(h.code)}</b> stays the same, so the link does not change. Staff see the new name and logo the next time the app opens.</p><p class="err"></p><button class="btn">Save</button></div></form>`);
  const f = $('#ef', d); logoPicker(f, h.logo || '');
  f.onsubmit = async (e) => { e.preventDefault(); try { await api('hospitals', { action: 'edit', code: h.code, name: f.elements.name.value.trim(), logo: f._logo }); await saveIcon(h.code, f._logo === undefined ? h.logo : f._logo, f.elements.name.value.trim() || h.name); closeSheet(); toast('Saved'); go(); } catch (x) { $('.err', f).textContent = x.message; } };
}
function adminSheet(h) {
  const d = sheet('Add administrator · ' + h.name, `<form id="mf" class="grid"><div><label>Full name</label><input name="admin_name" required></div><div><label>Username</label><input name="admin_username" autocapitalize="none" required></div><div class="full"><p class="muted sm">The hospital’s own administrator can add other staff from inside CarePoint.</p><p class="err"></p><button class="btn">Add</button></div></form>`);
  const f = $('#mf', d);
  f.onsubmit = async (e) => { e.preventDefault(); try { const r = await api('hospitals', { action: 'add_admin', code: h.code, admin_name: f.elements.admin_name.value.trim(), admin_username: f.elements.admin_username.value.trim().toLowerCase() }); wireCopy(sheet('Administrator added', credsHtml(h, r.username, r.password, false))); go(); } catch (x) { $('.err', f).textContent = x.message; } };
}
start();


/* ================= Phase 2: executive analytics, subscriptions, staff, activity, health ================= */
const num = (v) => Number(v) || 0;
const money = (n) => '$' + (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num0 = (n) => (+n || 0).toLocaleString('en-US');
const dayAdd = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const todayS = () => new Date().toISOString().slice(0, 10);
const MOVES = ['Bank deposit – day sales', 'Bank deposit – night sales', 'Transfer to petty cash'];
const csv = (name, rows) => { const t = rows.map((r) => r.map((c) => { const v = c == null ? '' : String(c); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv' })); a.download = name + '.csv'; a.click(); };
const printHtml = (title, html) => { const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print'); w.document.write(`<!doctype html><title>${esc(title)}</title><style>body{font:14px system-ui,sans-serif;margin:32px;color:#111}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}td.n,th.n{text-align:right}h1{font-size:20px}.muted{color:#666}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.kpi{border:1px solid #ddd;border-radius:10px;padding:10px}.kpi .v{font-size:20px;font-weight:700}.l i{display:none}</style>${html}<script>setTimeout(()=>print(),300)<\/script>`); w.document.close(); };
// one hospital's figures for a period, worked out from the analytics rows
function figures(h) {
  const inc = h.cash.filter((c) => c.kind === 'Income'), out = h.cash.filter((c) => c.kind === 'Expense');
  const sum = (a) => a.reduce((t, c) => t + (+c.amt || 0), 0);
  const revenue = sum(inc), petty = sum(h.petty), expenses = sum(out.filter((c) => !MOVES.includes(c.cat))) + petty;
  const banked = sum(out.filter((c) => /^Bank deposit/.test(c.cat || ''))), salesCash = sum(inc.filter((c) => /shift sales/.test(c.cat || '') && c.method === 'Cash')), salesOther = sum(inc.filter((c) => /shift sales/.test(c.cat || '') && c.method !== 'Cash'));
  const salesSwUsd = sum(inc.filter((c) => /shift sales/.test(c.cat || '') && ['Swipe USD', 'Swipe'].includes(c.method))), salesSwZig = sum(inc.filter((c) => /shift sales/.test(c.cat || '') && c.method === 'Swipe ZiG')), salesEco = sum(inc.filter((c) => /shift sales/.test(c.cat || '') && c.method === 'EcoCash')), salesEcoZig = sum(inc.filter((c) => /shift sales/.test(c.cat || '') && c.method === 'EcoCash ZiG'));
  const patients = h.pats.reduce((t, p) => t + p.n, 0), fresh = h.pats.reduce((t, p) => t + (p.fresh || 0), 0), adm = h.pats.reduce((t, p) => t + (p.adm || 0), 0), died = h.pats.reduce((t, p) => t + (p.died || 0), 0);
  const ap = h.appts || {}, apN = ap.n || 0;
  return { revenue, expenses, net: revenue - expenses, banked, salesCash, salesOther, salesSwUsd, salesSwZig, salesEco, salesEcoZig, patients, fresh, adm, died, births: h.births, theatre: h.theatre, claimsN: h.claims.n || 0, claimsAmt: h.claims.amt || 0, claimErr: h.claims.errs || 0, owing: h.owing.amt || 0, owingN: h.owing.n || 0, invOwing: h.invoices.amt || 0, invN: h.invoices.n || 0, appts: apN, apDone: ap.done || 0, noShow: ap.noshow || 0, cancelled: ap.cancelled || 0, staff: h.staff };
}
function series(hs, from, to, pick) {
  const days = []; for (let d = from; d <= to; d = dayAdd(d, 1)) days.push(d);
  const weekly = days.length > 62, keyOf = (d) => (weekly ? dayAdd(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7)) : d);
  const keys = [...new Set(days.map(keyOf))], m = Object.fromEntries(keys.map((k) => [k, 0]));
  hs.forEach((h) => pick(h).forEach(([d, v]) => { if (d && d >= from && d <= to) m[keyOf(d)] += +v || 0; }));
  return { keys, vals: keys.map((k) => m[k]), weekly };
}
// small SVG charts, no library
function lineChart(sets, keys, opt) {
  opt = opt || {}; const W = 640, H = 210, L = 46, B = 26, T = 12, R = 10, max = Math.max(1, ...sets.flatMap((s) => s.vals));
  const x = (i) => L + (keys.length < 2 ? 0 : (i * (W - L - R)) / (keys.length - 1)), y = (v) => T + (H - T - B) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f), lab = (v) => (opt.money ? '$' : '') + (v >= 1000 ? Math.round(v / 100) / 10 + 'k' : Math.round(v));
  const step = Math.max(1, Math.ceil(keys.length / 6));
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="${esc(opt.label || 'chart')}">${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#e8edeb"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#7a8783">${lab(v)}</text>`).join('')}
    ${keys.map((k, i) => (i % step === 0 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="#7a8783">${k.slice(8)}/${k.slice(5, 7)}</text>` : '')).join('')}
    ${sets.map((s) => `<path d="${s.vals.map((v, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(v)).join('')} L${x(s.vals.length - 1)} ${y(0)} L${x(0)} ${y(0)}Z" fill="${s.color}" fill-opacity="${s.fill || 0}"/><path d="${s.vals.map((v, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(v)).join('')}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? 'stroke-dasharray="5 4"' : ''}/>`).join('')}</svg>
    <div class="row sm" style="gap:14px;justify-content:center">${sets.map((s) => `<span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${s.color};margin-right:5px"></span>${esc(s.name)}</span>`).join('')}</div>`;
}
function barList(items, opt) {
  opt = opt || {}; const max = Math.max(1, ...items.map((i) => i[1]));
  return items.length ? items.map(([k, v]) => `<div style="display:grid;grid-template-columns:150px 1fr 90px;gap:10px;align-items:center;margin:6px 0;font-size:13px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(k)}">${esc(k)}</span><span style="background:#eef3f1;border-radius:6px;height:14px"><span style="display:block;height:14px;border-radius:6px;background:${opt.color || '#1d6b5c'};width:${(100 * v) / max}%"></span></span><b style="text-align:right">${opt.money ? money(v) : num0(v)}</b></div>`).join('') : '<div class="empty">Nothing in this period.</div>';
}
const trendArrow = (a, b) => { if (!a && !b) return ''; if (!a) return '<span class="pill ok">new</span>'; const p = Math.round(((b - a) / a) * 100); return p <= -20 ? `<span class="pill bad">▼ ${-p}%</span>` : p >= 20 ? `<span class="pill ok">▲ ${p}%</span>` : `<span class="pill">${p >= 0 ? '+' : ''}${p}%</span>`; };

async function executivePage(el) {
  const st = JSON.parse(sessionStorage.getItem('exec') || '{"days":30,"code":"all","tab":"Executive"}');
  const to = st.to || todayS(), from = st.days === 'custom' ? st.from || dayAdd(to, -29) : dayAdd(to, -(st.days - 1));
  const A = await api(`analytics?from=${from}&to=${to}`), all = A.hospitals, hs = st.code === 'all' ? all : all.filter((h) => h.code === st.code);
  // the same length of time just before, to show what is rising or falling
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1, P = await api(`analytics?from=${dayAdd(from, -span)}&to=${dayAdd(from, -1)}`).catch(() => ({ hospitals: [] }));
  const F = hs.map(figures), S = (k) => F.reduce((t, f) => t + f[k], 0), Fp = P.hospitals.filter((h) => st.code === 'all' || h.code === st.code).map(figures), Sp = (k) => Fp.reduce((t, f) => t + f[k], 0);
  const save = () => { sessionStorage.setItem('exec', JSON.stringify(st)); go(); };
  const tabs = ['Executive', 'Finance', 'Patients', 'Appointments', 'Compare'];
  const rev = series(hs, from, to, (h) => h.cash.filter((c) => c.kind === 'Income').map((c) => [c.day, c.amt]));
  const exp = series(hs, from, to, (h) => [...h.cash.filter((c) => c.kind === 'Expense' && !MOVES.includes(c.cat)).map((c) => [c.day, c.amt]), ...h.petty.map((c) => [c.day, c.amt])]);
  const pat = series(hs, from, to, (h) => h.pats.map((p) => [p.day, p.n]));
  const delta = (k) => `<span class="sm">${trendArrow(Sp(k), S(k))} vs previous ${span} days</span>`;
  let body = '';
  if (st.tab === 'Executive') body = `<div class="kpis">${kpi('Revenue', money(S('revenue')), delta('revenue'), '', '$')}${kpi('Money out', money(S('expenses')), 'payments + petty cash', '', '↘')}${kpi('Net', money(S('net')), '', S('net') < 0 ? 'bad' : 'ok', '=')}${kpi('Owed by medical aids', money(S('owing')), num0(S('owingN')) + ' claims open', S('owing') ? 'warn' : '', '⧉')}</div>
    <div class="kpis">${kpi('Patients served', num0(S('patients')), delta('patients'), '', '☺')}${kpi('Deliveries', num0(S('births')), '', '', '✿')}${kpi('Theatre cases', num0(S('theatre')), '', '', '✂')}${kpi('Unpaid patient invoices', money(S('invOwing')), num0(S('invN')) + ' invoices', S('invOwing') ? 'warn' : '', '▤')}</div>
    <div class="grid2"><div class="card"><h3>Revenue trend ${rev.weekly ? '(by week)' : ''}</h3>${lineChart([{ name: 'Revenue', vals: rev.vals, color: '#1d6b5c', fill: 0.1 }, { name: 'Money out', vals: exp.vals, color: '#c2410c', dash: 1 }], rev.keys, { money: 1, label: 'Revenue trend' })}</div><div class="card"><h3>Patients served ${pat.weekly ? '(by week)' : ''}</h3>${lineChart([{ name: 'Patients', vals: pat.vals, color: '#6d4fc2', fill: 0.08 }], pat.keys, { label: 'Patients served' })}</div></div>
    <div class="card"><h3>Revenue by hospital</h3>${barList(hs.map((h, i) => [h.name, F[i].revenue]).sort((a, b) => b[1] - a[1]), { money: 1 })}</div>`;
  if (st.tab === 'Finance') {
    const cats = {}; hs.forEach((h) => { h.cash.filter((c) => c.kind === 'Expense' && !MOVES.includes(c.cat)).forEach((c) => (cats[c.cat || 'Other'] = (cats[c.cat || 'Other'] || 0) + (+c.amt || 0))); const pt = h.petty.reduce((t, c) => t + (+c.amt || 0), 0); if (pt) cats['Petty cash spending'] = (cats['Petty cash spending'] || 0) + pt; });
    body = `<div class="kpis">${kpi('USD cash sales', money(S('salesCash')), '', '', '$')}${kpi('Swipe & EcoCash sales', money(S('salesOther')), `Swipe Nostro ${money(S('salesSwUsd'))} · Swipe ZiG ${money(S('salesSwZig'))} · EcoCash USD ${money(S('salesEco'))} · EcoCash ZiG ${money(S('salesEcoZig'))}`, '', '▭')}${kpi('Banked', money(S('banked')), S('salesCash') ? Math.round((100 * S('banked')) / S('salesCash')) + '% of cash sales' : '', '', '⛁')}${kpi('Claims submitted', money(S('claimsAmt')), num0(S('claimsN')) + ' claims · ' + num0(S('claimErr')) + ' with errors', S('claimErr') ? 'warn' : '', '⧉')}</div>
      <div class="grid2"><div class="card"><h3>Money out by type</h3>${barList(Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 10), { money: 1, color: '#c2410c' })}</div>
      <div class="card"><h3>By hospital</h3>${table([{ h: 'Hospital', f: (x) => `<b>${esc(x.h.name)}</b>` }, { h: 'Revenue', n: 1, f: (x) => money(x.f.revenue) }, { h: 'Money out', n: 1, f: (x) => money(x.f.expenses) }, { h: 'Net', n: 1, f: (x) => `<b class="${x.f.net < 0 ? 'bad' : ''}">${money(x.f.net)}</b>` }, { h: 'Owed by aids', n: 1, f: (x) => money(x.f.owing) }], hs.map((h, i) => ({ h, f: F[i] })))}</div></div>`;
  }
  if (st.tab === 'Patients') {
    const dep = {}; hs.forEach((h) => h.pats.forEach((p) => (dep[p.dept || 'Not set'] = (dep[p.dept || 'Not set'] || 0) + p.n)));
    body = `<div class="kpis">${kpi('Patients served', num0(S('patients')), delta('patients'), '', '☺')}${kpi('New patients', num0(S('fresh')), S('patients') ? Math.round((100 * S('fresh')) / S('patients')) + '% of visits' : '', '', '+')}${kpi('Admitted', num0(S('adm')), '', '', '▭')}${kpi('Deaths', num0(S('died')), '', S('died') ? 'bad' : '', '✕')}</div>
      <div class="grid2"><div class="card"><h3>Patients by department</h3>${barList(Object.entries(dep).sort((a, b) => b[1] - a[1]).slice(0, 12), { color: '#6d4fc2' })}</div><div class="card"><h3>Trend</h3>${lineChart([{ name: 'Patients', vals: pat.vals, color: '#6d4fc2', fill: 0.08 }], pat.keys, { label: 'Patients' })}</div></div>`;
  }
  if (st.tab === 'Appointments') body = `<div class="kpis">${kpi('Appointments', num0(S('appts')), delta('appts'), '', '▦')}${kpi('Completed', num0(S('apDone')), '', 'ok', '✓')}${kpi('No-show rate', S('appts') ? Math.round((1000 * S('noShow')) / S('appts')) / 10 + '%' : '–', num0(S('noShow')) + ' no-shows', S('noShow') ? 'warn' : '', '✕')}${kpi('Cancelled', num0(S('cancelled')), '', '', '↺')}</div>
      <div class="card"><h3>By hospital</h3>${table([{ h: 'Hospital', f: (x) => `<b>${esc(x.h.name)}</b>` }, { h: 'Booked', n: 1, f: (x) => num0(x.f.appts) }, { h: 'Completed', n: 1, f: (x) => num0(x.f.apDone) }, { h: 'No-show', n: 1, f: (x) => num0(x.f.noShow) }, { h: 'Cancelled', n: 1, f: (x) => num0(x.f.cancelled) }], hs.map((h, i) => ({ h, f: F[i] })), 'No appointments yet.')}</div>`;
  if (st.tab === 'Compare') {
    const rows = all.map((h) => { const f = figures(h), ph = P.hospitals.find((x) => x.code === h.code), pf = ph ? figures(ph) : null; return { h, f, pf }; });
    body = `<div class="card"><h3>Hospitals side by side</h3>${table([{ h: 'Hospital', f: (x) => `<b>${esc(x.h.name)}</b>${x.h.active ? '' : ' ' + pill('Paused', 'bad')}` }, { h: 'Revenue', n: 1, f: (x) => money(x.f.revenue) + '<br>' + (x.pf ? trendArrow(x.pf.revenue, x.f.revenue) : '') }, { h: 'Patients', n: 1, f: (x) => num0(x.f.patients) + '<br>' + (x.pf ? trendArrow(x.pf.patients, x.f.patients) : '') }, { h: 'Net', n: 1, f: (x) => money(x.f.net) }, { h: 'Owed by aids', n: 1, f: (x) => money(x.f.owing) }, { h: 'Claim errors', n: 1, f: (x) => num0(x.f.claimErr) }, { h: 'No-shows', n: 1, f: (x) => num0(x.f.noShow) }, { h: 'Staff', n: 1, f: (x) => num0(x.f.staff) }], rows)}<p class="muted sm">▼ marks a fall of 20% or more against the previous ${span} days; these hospitals may need attention.</p></div>`;
  }
  el.innerHTML = `<div class="bar"><select id="eP">${[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months'], ['custom', 'Pick dates']].map(([v, t]) => `<option value="${v}" ${String(st.days) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>${st.days === 'custom' ? `<input type="date" id="eF" value="${from}"><input type="date" id="eT" value="${to}">` : ''}<select id="eH"><option value="all">All hospitals</option>${all.map((h) => `<option value="${esc(h.code)}" ${st.code === h.code ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select><span class="sp"></span><button class="btn ghost sm" id="eX">Export CSV</button><button class="btn ghost sm" id="ePr">Print / PDF</button></div>
    <div class="row" style="gap:6px;margin-bottom:14px;border-bottom:1px solid var(--line);padding-bottom:8px">${tabs.map((t) => `<button class="btn sm ${st.tab === t ? '' : 'ghost'}" data-tab="${t}" style="${st.tab === t ? '' : 'border-color:transparent'}">${t}</button>`).join('')}</div><div id="eBody">${body}</div><p class="muted sm">${esc(from)} to ${esc(to)}. Revenue = all money in from the cash books; money out excludes banking and transfers to petty cash.</p>`;
  $('#eP').onchange = (e) => { st.days = e.target.value === 'custom' ? 'custom' : +e.target.value; save(); };
  $('#eH').onchange = (e) => { st.code = e.target.value; save(); };
  if ($('#eF')) { $('#eF').onchange = (e) => { st.from = e.target.value; save(); }; $('#eT').onchange = (e) => { st.to = e.target.value; save(); }; }
  el.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { st.tab = b.dataset.tab; save(); }));
  $('#eX').onclick = () => csv(`carepoint-${from}-to-${to}`, [['Hospital', 'Revenue', 'Money out', 'Net', 'USD cash sales', 'Swipe Nostro (USD)', 'Swipe ZiG (US$ value)', 'EcoCash USD', 'EcoCash ZiG (US$ value)', 'Banked', 'Claims submitted', 'Claim errors', 'Owed by medical aids', 'Unpaid patient invoices', 'Patients', 'New patients', 'Admitted', 'Deaths', 'Deliveries', 'Theatre cases', 'Appointments', 'No-shows', 'Staff'], ...all.map((h) => { const f = figures(h); return [h.name, f.revenue, f.expenses, f.net, f.salesCash, f.salesSwUsd, f.salesSwZig, f.salesEco, f.salesEcoZig, f.banked, f.claimsAmt, f.claimErr, f.owing, f.invOwing, f.patients, f.fresh, f.adm, f.died, f.births, f.theatre, f.appts, f.noShow, f.staff]; })]);
  $('#ePr').onclick = () => printHtml('CarePoint report', `<h1>CarePoint · ${esc(st.tab)} · ${esc(st.code === 'all' ? 'All hospitals' : hs[0].name)}</h1><p class="muted">${esc(from)} to ${esc(to)}</p>` + $('#eBody').innerHTML);
}

async function billingPage(el) {
  const B = await api('billing'), today = B.today, H = (c) => (B.hospitals.find((h) => h.code === c) || { name: c }).name;
  const ivState = (iv) => (iv.status === 'paid' ? ['Paid', 'ok'] : iv.status === 'void' ? ['Void', ''] : iv.due < today ? ['Overdue', 'bad'] : ['Unpaid', 'warn']);
  const subs = B.hospitals.map((h) => ({ h, s: B.subs.find((x) => x.code === h.code) || null }));
  const U = (c) => (B.users && B.users[c]) || { billable: 0, total: 0, waiting: 0, paused: 0 }, PU = (s) => num((B.plans.find((p) => p.id === s.plan_id) || {}).per_user);
  const charge = (s) => s.price + PU(s) * U(s.code).billable;
  const mrr = B.subs.filter((s) => s.status !== 'cancelled').reduce((t, s) => t + (s.cycle === 'year' ? charge(s) / 12 : charge(s)), 0);
  const overdue = B.invoices.filter((i) => i.status === 'unpaid' && i.due < today), soon = B.subs.filter((s) => s.status !== 'cancelled' && s.renews_on && s.renews_on <= dayAdd(today, 14));
  const paidYr = B.invoices.filter((i) => i.status === 'paid' && String(i.paid_at).slice(0, 4) === today.slice(0, 4)).reduce((t, i) => t + i.amount, 0);
  el.innerHTML = `<div class="kpis">${kpi('Monthly income', money(mrr), 'from active subscriptions', '', '$')}${kpi('Renewing in 14 days', soon.length, soon.map((s) => esc(H(s.code))).join(', '), soon.length ? 'warn' : '', '↻')}${kpi('Overdue invoices', overdue.length, money(overdue.reduce((t, i) => t + i.amount, 0)), overdue.length ? 'bad' : 'ok', '!')}${kpi('Paid this year', money(paidYr), '', '', '✓')}</div>
    <div class="card"><div class="bar" style="margin:0 0 8px"><h3 style="margin:0">Hospitals</h3></div>${table([{ h: 'Hospital', f: (x) => `<b>${esc(x.h.name)}</b>` }, { h: 'Plan', f: (x) => (x.s ? esc((B.plans.find((p) => p.id === x.s.plan_id) || { name: '?' }).name) : '<span class="muted">No plan</span>') }, { h: 'Logins in use', n: 1, f: (x) => `<b>${U(x.h.code).billable}</b>` + (U(x.h.code).waiting ? `<div class="muted sm">${U(x.h.code).waiting} waiting</div>` : '') }, { h: 'Charge', n: 1, f: (x) => (x.s ? `<b>${money(charge(x.s))}</b> / ${x.s.cycle === 'year' ? 'year' : 'month'}` + (PU(x.s) ? `<div class="muted sm">${money(x.s.price)} + ${U(x.h.code).billable} × ${money(PU(x.s))}</div>` : '') : '') }, { h: 'Status', f: (x) => (x.s ? pill(x.s.status === 'trial' ? 'Trial' : x.s.status === 'cancelled' ? 'Cancelled' : 'Active', x.s.status === 'cancelled' ? 'bad' : x.s.status === 'trial' ? 'warn' : 'ok') : '') }, { h: 'Renews', f: (x) => (x.s ? esc(x.s.renews_on) + (x.s.renews_on < today ? ' ' + pill('due', 'bad') : '') : '') }, { h: '', f: (x) => `<div class="row"><button class="btn ghost sm" data-sub="${esc(x.h.code)}">${x.s ? 'Change plan' : 'Set plan'}</button>${x.s ? `<button class="btn ghost sm" data-inv="${esc(x.h.code)}">New invoice</button>` : ''}</div>` }], subs)}</div>
    <div class="grid2"><div class="card"><h3>Plans</h3>${table([{ h: 'Plan', f: (p) => `<b>${esc(p.name)}</b><div class="muted sm">${esc(p.features || '')}</div>` }, { h: 'Price', n: 1, f: (p) => money(p.price) + ' / ' + (p.cycle === 'year' ? 'year' : 'month') + (num(p.per_user) ? `<div class="muted sm">+ ${money(p.per_user)} per login in use</div>` : '') }, { h: '', f: (p) => `<button class="btn ghost sm" data-plan="${esc(p.id)}">Edit</button>` }], B.plans.filter((p) => p.active))}<button class="btn sm mt" id="pAdd">+ Add plan</button></div>
    <div class="card"><h3>Invoice details</h3><p class="muted sm">Printed on every invoice you send to hospitals.</p><p><b>${esc(B.profile.from)}</b></p><p class="sm" style="white-space:pre-wrap">${esc(B.profile.details || 'No payment details yet (bank account, EcoCash number, contact).')}</p><button class="btn ghost sm" id="prof">Edit invoice details</button></div></div>
    <div class="card"><h3>Invoices</h3>${table([{ h: 'Invoice', f: (i) => `<b>${esc(i.no)}</b>` }, { h: 'Hospital', f: (i) => esc(H(i.code)) }, { h: 'Period', f: (i) => esc(i.period_from + ' → ' + i.period_to) }, { h: 'Amount', n: 1, f: (i) => money(i.amount) }, { h: 'Due', f: (i) => esc(i.due) }, { h: 'Status', f: (i) => { const [t, c] = ivState(i); return pill(t, c) + (i.status === 'paid' ? `<div class="muted sm">${esc(i.paid_at)} ${esc(i.method || '')} ${esc(i.ref || '')}</div>` : ''); } }, { h: '', f: (i) => `<div class="row"><button class="btn ghost sm" data-print="${esc(i.id)}">Print</button>${i.status === 'unpaid' ? `<button class="btn sm" data-paid="${esc(i.id)}">Mark paid</button><button class="btn ghost sm" data-void="${esc(i.id)}">Void</button>` : ''}</div>` }], B.invoices, 'No invoices yet. Set a hospital’s plan, then use New invoice.')}</div>`;
  const form = (title, html, onsave) => { const d = sheet(title, `<form id="bf" class="grid">${html}<div class="full"><p class="err"></p><button class="btn">Save</button></div></form>`); $('#bf', d).onsubmit = async (e) => { e.preventDefault(); try { await onsave(Object.fromEntries(new FormData(e.target))); closeSheet(); toast('Saved'); go(); } catch (x) { $('.err', e.target).textContent = x.message; } }; };
  const planForm = (p) => form(p ? 'Edit plan' : 'New plan', `<div class="full"><label>Plan name</label><input name="name" value="${esc(p ? p.name : '')}" required></div><div><label>Price (USD)</label><input name="price" type="number" step="0.01" min="0" value="${p ? p.price : ''}" required></div><div><label>Price per user (USD)</label><input name="per_user" type="number" step="0.01" min="0" value="${p ? num(p.per_user) || '' : ''}" placeholder="0"><small class="muted">Added for each approved login in use.</small></div><div><label>Billed</label><select name="cycle"><option value="month" ${p && p.cycle === 'year' ? '' : 'selected'}>Monthly</option><option value="year" ${p && p.cycle === 'year' ? 'selected' : ''}>Yearly</option></select></div><div class="full"><label>What it includes</label><input name="features" value="${esc(p ? p.features || '' : '')}" placeholder="for example: up to 30 staff logins, all modules, backups"></div>`, (d) => api('billing', { action: 'plan_save', id: p && p.id, ...d }));
  $('#pAdd').onclick = () => planForm(null);
  $('#prof').onclick = () => form('Invoice details', `<div class="full"><label>From (your business name)</label><input name="from" value="${esc(B.profile.from)}"></div><div class="full"><label>Payment details and contact</label><textarea name="details" rows="5" style="width:100%;font:inherit;padding:9px 11px;border:1px solid var(--line);border-radius:10px">${esc(B.profile.details || '')}</textarea></div>`, (d) => api('billing', { action: 'profile_save', ...d }));
  el.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return; const ds = b.dataset;
    if (ds.plan) return planForm(B.plans.find((p) => p.id === ds.plan));
    if (ds.sub) { const s = B.subs.find((x) => x.code === ds.sub) || {}; return form('Plan for ' + H(ds.sub), `<div class="full"><label>Plan</label><select name="plan_id">${B.plans.filter((p) => p.active).map((p) => `<option value="${esc(p.id)}" ${s.plan_id === p.id ? 'selected' : ''}>${esc(p.name)} · ${money(p.price)} / ${p.cycle === 'year' ? 'year' : 'month'}</option>`).join('')}</select></div><div><label>Price for this hospital (blank = plan price)</label><input name="price" type="number" step="0.01" min="0" value="${s.price ?? ''}"></div><div><label>Status</label><select name="status">${[['active', 'Active'], ['trial', 'Trial'], ['cancelled', 'Cancelled']].map(([v, t]) => `<option value="${v}" ${s.status === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div><div><label>Started</label><input type="date" name="start" value="${esc(s.start || today)}"></div><div><label>Next renewal</label><input type="date" name="renews_on" value="${esc(s.renews_on || '')}"></div><div class="full"><label>Note</label><input name="note" value="${esc(s.note || '')}"></div>`, (d) => api('billing', { action: 'sub_save', code: ds.sub, ...d })); }
    if (ds.inv) { const s = B.subs.find((x) => x.code === ds.inv); return form('New invoice · ' + H(ds.inv), `<div><label>Period starts</label><input type="date" name="from" value="${esc(s.renews_on)}" required></div><div><label>Due date</label><input type="date" name="due" value="${esc(s.renews_on)}" required></div><div class="full"><label>Amount (blank = ${money(charge(s))}${PU(s) ? `: ${money(s.price)} + ${U(s.code).billable} logins × ${money(PU(s))}` : ''})</label><input name="amount" type="number" step="0.01" min="0"></div>`, (d) => api('billing', { action: 'invoice_new', code: ds.inv, ...d })); }
    if (ds.paid) return form('Mark invoice paid', `<div><label>Date paid</label><input type="date" name="paid_at" value="${today}"></div><div><label>How</label><select name="method"><option>Bank transfer</option><option>EcoCash</option><option>Cash</option><option>Other</option></select></div><div class="full"><label>Reference</label><input name="ref"></div>`, (d) => api('billing', { action: 'invoice_paid', id: ds.paid, ...d }));
    if (ds.void) { if (confirm('Void this invoice? It stays in the list, marked void.')) api('billing', { action: 'invoice_void', id: ds.void }).then(go).catch((x) => toast(x.message)); return; }
    if (ds.print) { const i = B.invoices.find((x) => x.id === ds.print), s = B.subs.find((x) => x.code === i.code) || {}, pl = B.plans.find((p) => p.id === s.plan_id) || { name: 'CarePoint subscription' }; return printHtml(i.no, `<div style="display:flex;justify-content:space-between"><div><h1>Invoice ${esc(i.no)}</h1><p><b>${esc(B.profile.from)}</b></p></div><div style="text-align:right"><p>Date: ${esc(String(i.created_at).slice(0, 10))}<br>Due: <b>${esc(i.due)}</b></p></div></div><p>To: <b>${esc(H(i.code))}</b></p><table><tr><th>Description</th><th>Period</th><th class="n">Amount</th></tr><tr><td>CarePoint · ${esc(pl.name)} plan</td><td>${esc(i.period_from)} to ${esc(i.period_to)}</td><td class="n">${money(i.amount)}</td></tr><tr><td colspan="2"><b>Total due</b></td><td class="n"><b>${money(i.amount)}</b></td></tr></table><p class="muted">Status: ${esc(ivState(i)[0])}</p><h3>Payment</h3><p style="white-space:pre-wrap">${esc(B.profile.details || '')}</p>`); }
  };
}

const ROLE_N = { admin: 'Administrator', nic: 'Nurse in charge', doctor: 'Doctor', reception: 'Receptionist', records: 'Records clerk', pharmacist: 'Pharmacist', lab: 'Lab technician', dept: 'Department staff', cashier: 'Cashier', accounts: 'Accounts & claims', store: 'Storekeeper', kiosk: 'Kiosk attendant', transport: 'Transport officer' };
const DURATIONS = [[30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '12 months'], [0, 'No end date']];
const accState = (u) => (!u.active ? ['Login disabled', ''] : { active: ['Approved', 'ok'], pending: ['Waiting for key', 'warn'], issued: ['Key made, not entered', 'info'], expired: ['Key ran out', 'bad'], paused: ['Paused', 'bad'] }[u.access] || [u.access, '']);
// make (or renew) an access key: choose how long it lasts, then send it
function keySheet(u, after) {
  const d = sheet('Access key · ' + u.name, `<p>${esc(u.name)} (${esc(u.username)}) · ${esc(ROLE_N[u.role] || u.role)} at <b>${esc(u.hospital)}</b></p>
    <form id="kf" class="grid"><div class="full"><label>How long should access last?</label><select name="days">${DURATIONS.map(([v, t]) => `<option value="${v}" ${v === 30 ? 'selected' : ''}>${t}</option>`).join('')}</select><small class="muted">The time starts when they enter the key.</small></div>
    <div class="full"><p class="err"></p><button class="btn">Make access key</button></div></form><div id="kOut"></div>`);
  $('#kf', d).onsubmit = async (e) => {
    e.preventDefault(); const days = +e.target.elements.days.value;
    try {
      const r = await api('access', { action: 'issue', code: u.code, uid: u.id, days });
      const len = (DURATIONS.find((x) => x[0] === days) || [0, days + ' days'])[1];
      const msg = `Hello ${u.name}, here is your CarePoint access key for ${u.hospital}: ${r.key}\nSign in, then enter the key. Access lasts ${len.toLowerCase()} from when you enter it.`;
      $('#kf', d).remove();
      $('#kOut', d).innerHTML = `<div class="secret" style="font-size:26px;letter-spacing:.12em;text-align:center;padding:18px;font-weight:700">${esc(r.key)}</div><p class="muted sm">Access: ${esc(len)} from when it is entered.</p>
        <div class="row gap"><button class="btn" id="kCopy">Copy message</button><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Send on WhatsApp</a><button class="btn ghost" id="kKey">Copy key only</button></div>`;
      $('#kCopy', d).onclick = () => navigator.clipboard.writeText(msg).then(() => toast('Message copied'), () => toast(msg));
      $('#kKey', d).onclick = () => navigator.clipboard.writeText(r.key).then(() => toast('Key copied'), () => toast(r.key));
      if (after) after();
    } catch (x) { $('.err', d).textContent = x.message; }
  };
}
async function staffPage(el) {
  const S = (await api('staff')).staff, f = JSON.parse(sessionStorage.getItem('stf') || '{"code":"","role":"","acc":""}'), now = Date.now();
  const rows = S.filter((u) => (!f.code || u.code === f.code) && (!f.role || u.role === f.role) && (!f.acc || u.access === f.acc));
  const idle = (u) => !u.last_login || now - Date.parse(u.last_login) > 30 * 864e5;
  const roles = [...new Set(S.map((u) => u.role))], hosp = [...new Map(S.map((u) => [u.code, u.hospital])).entries()];
  const waiting = S.filter((u) => u.active && ['pending', 'issued', 'expired'].includes(u.access)), approved = S.filter((u) => u.active && u.access === 'active');
  const byH = hosp.map(([c, n]) => { const x = S.filter((u) => u.code === c); return { c, n, total: x.length, ok: x.filter((u) => u.active && u.access === 'active').length, wait: x.filter((u) => u.active && ['pending', 'issued', 'expired'].includes(u.access)).length, paused: x.filter((u) => u.access === 'paused').length, off: x.filter((u) => !u.active).length }; });
  const actions = (u) => `<div class="row gap">${u.access === 'paused' ? `<button class="btn ghost sm" data-resume="${esc(u.code + '|' + u.id)}">Resume</button>` : `<button class="btn ${['pending', 'expired'].includes(u.access) ? '' : 'ghost'} sm" data-key="${esc(u.code + '|' + u.id)}">${u.access === 'active' ? 'Renew key' : u.access === 'issued' ? 'New key' : 'Make key'}</button><button class="btn ghost sm" data-pause="${esc(u.code + '|' + u.id)}">Pause</button>`}${u.akey ? `<button class="btn ghost sm" data-show="${esc(u.code + '|' + u.id)}">Show key</button>` : ''}</div>`;
  el.innerHTML = `<div class="kpis">${kpi('Logins in use', approved.length, 'approved and active: what you charge for', 'ok', '☺')}${kpi('Waiting for a key', waiting.length, waiting.length ? 'new logins to approve' : 'none', waiting.length ? 'warn' : 'ok', '⚿')}${kpi('Paused', S.filter((u) => u.access === 'paused').length, '', '', '⏸')}${kpi('All logins', S.length, S.filter((u) => !u.active).length + ' disabled by hospital admins', '', '∑')}</div>
    ${waiting.length ? `<div class="card"><h3>Logins waiting for your approval</h3><p class="muted sm">These people can sign in but cannot use CarePoint until they enter an access key from you.</p>${table([{ h: 'Name', f: (u) => `<b>${esc(u.name)}</b><div class="muted sm">${esc(u.username)}</div>` }, { h: 'Hospital', f: (u) => esc(u.hospital) }, { h: 'Role', f: (u) => esc(ROLE_N[u.role] || u.role) + (u.dept ? `<div class="muted sm">${esc(u.dept)}</div>` : '') }, { h: 'Status', f: (u) => { const [t, c] = accState(u); return pill(t, c) + (u.requested_at ? `<div class="muted sm">asked ${esc(ago(u.requested_at))}</div>` : ''); } }, { h: '', f: actions }], waiting)}</div>` : ''}
    <div class="card"><h3>Logins per hospital</h3>${table([{ h: 'Hospital', f: (h) => `<b>${esc(h.n)}</b>` }, { h: 'In use (billable)', n: 1, f: (h) => `<b>${h.ok}</b>` }, { h: 'Waiting', n: 1, f: (h) => (h.wait ? pill(h.wait, 'warn') : '0') }, { h: 'Paused', n: 1, f: (h) => h.paused }, { h: 'Disabled', n: 1, f: (h) => h.off }, { h: 'All', n: 1, f: (h) => h.total }], byH)}<p class="muted sm">Set a price per user on your plans under Subscriptions; invoices then add it for each login in use.</p></div>
    <div class="bar"><select id="sH"><option value="">All hospitals</option>${hosp.map(([c, n]) => `<option value="${esc(c)}" ${f.code === c ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><select id="sR"><option value="">All roles</option>${roles.map((r) => `<option value="${esc(r)}" ${f.role === r ? 'selected' : ''}>${esc(ROLE_N[r] || r)}</option>`).join('')}</select><select id="sA"><option value="">Any access</option>${[['active', 'Approved'], ['pending', 'Waiting for key'], ['issued', 'Key made, not entered'], ['expired', 'Key ran out'], ['paused', 'Paused']].map(([k, t]) => `<option value="${k}" ${f.acc === k ? 'selected' : ''}>${t}</option>`).join('')}</select><span class="sp"></span><button class="btn ghost sm" id="sX">Download CSV</button></div>
    <div class="card">${table([{ h: 'Name', f: (u) => `<b>${esc(u.name)}</b><div class="muted sm">${esc(u.username)}</div>` }, { h: 'Hospital', f: (u) => esc(u.hospital) }, { h: 'Role', f: (u) => esc(ROLE_N[u.role] || u.role) + (u.dept ? `<div class="muted sm">${esc(u.dept)}</div>` : '') }, { h: 'Access', f: (u) => { const [t, c] = accState(u); return pill(t, c) + (u.access === 'active' && u.expires ? `<div class="muted sm">until ${esc(u.expires.slice(0, 10))}</div>` : u.access === 'active' ? '<div class="muted sm">no end date</div>' : ''); } }, { h: '2-step', f: (u) => (u.mfa ? pill('On', 'ok') : u.role === 'admin' ? pill('Off', 'warn') : '<span class="muted">Off</span>') }, { h: 'Last sign-in', f: (u) => esc(ago(u.last_login)) + (u.active && idle(u) && u.last_login ? ' ' + pill('idle', 'warn') : '') }, { h: '', f: actions }], rows, 'No logins match.')}</div>`;
  const save = () => { sessionStorage.setItem('stf', JSON.stringify(f)); go(); };
  $('#sH').onchange = (e) => { f.code = e.target.value; save(); };
  $('#sR').onchange = (e) => { f.role = e.target.value; save(); };
  $('#sA').onchange = (e) => { f.acc = e.target.value; save(); };
  $('#sX').onclick = () => csv('carepoint-logins', [['Name', 'Username', 'Hospital', 'Role', 'Department', 'Login active', 'Access', 'Access until', '2-step login', 'Last sign-in'], ...rows.map((u) => [u.name, u.username, u.hospital, ROLE_N[u.role] || u.role, u.dept || '', u.active ? 'yes' : 'no', accState(u)[0], u.expires ? u.expires.slice(0, 10) : '', u.mfa ? 'on' : 'off', u.last_login || 'never'])]);
  el.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return; const ds = b.dataset, ref = ds.key || ds.pause || ds.resume || ds.show; if (!ref) return;
    const [code, id] = ref.split('|'), u = S.find((x) => x.code === code && x.id === id); if (!u) return;
    if (ds.key) return keySheet(u, () => staffPage(el)); // refresh the list behind the open key panel
    if (ds.show) return sheet('Access key · ' + u.name, `<div class="secret" style="font-size:26px;letter-spacing:.12em;text-align:center;padding:18px;font-weight:700">${esc(u.akey)}</div><p class="muted sm">Not entered yet. Access: ${esc((DURATIONS.find((x) => x[0] === u.days) || [0, u.days + ' days'])[1])} from when it is entered.</p>`);
    if (ds.pause) { if (!confirm(`Pause ${u.name}'s access to ${u.hospital}? They are signed out and see "Access paused" until you resume.`)) return; try { await api('access', { action: 'pause', code, uid: id }); toast('Access paused'); go(); } catch (x) { toast(x.message); } return; }
    if (ds.resume) { try { await api('access', { action: 'resume', code, uid: id }); toast('Access resumed'); go(); } catch (x) { toast(x.message); } }
  };
}

async function activityPage(el) {
  const A = (await api('activity')).activity;
  const word = (a) => ({ login: 'signed in', create: 'added', edit: 'changed', delete: 'deleted', 'user.create': 'added a login', 'user.reset': 'reset a password', 'user.edit': 'changed a login', 'mfa.on': 'turned on 2-step login', 'mfa.off': 'turned off 2-step login', 'mfa.reset': 'reset 2-step login', 'backup.download': 'downloaded a backup', restore: 'restored a backup' }[a.action] || a.action.replace(/[._]/g, ' '));
  el.innerHTML = `<div class="card">${A.length ? A.map((a) => `<div style="display:flex;gap:12px;padding:9px 0;border-bottom:1px solid #eef1f0"><div style="width:34px;height:34px;border-radius:50%;background:var(--brand-s);color:var(--brand);display:grid;place-items:center;font-weight:700;flex:none">${esc((a.user_name || '?').slice(0, 1).toUpperCase())}</div><div style="flex:1"><b>${esc(a.user_name || 'System')}</b> ${esc(word(a))}${a.col ? ' <span class="muted">· ' + esc(a.col) + '</span>' : ''}${a.detail ? `<div class="muted sm">${esc(String(a.detail).slice(0, 140))}</div>` : ''}</div><div class="muted sm" style="text-align:right;white-space:nowrap">${esc(a.hospital)}<br>${esc(ago(a.at))}</div></div>`).join('') : '<div class="empty">No activity yet.</div>'}</div>`;
}

async function healthPage(el) {
  const Hh = await api('health'), dayAgo = new Date(Date.now() - 864e5).toISOString().slice(0, 13), last = Hh.metrics.filter((m) => m.hour >= dayAgo);
  const n = last.reduce((t, m) => t + m.n, 0), ms = last.reduce((t, m) => t + m.ms, 0), errs = last.reduce((t, m) => t + m.errors, 0), slow = last.reduce((t, m) => t + m.slow, 0);
  const hours = [...new Set(Hh.metrics.map((m) => m.hour))].sort(), per = hours.map((h) => Hh.metrics.filter((m) => m.hour === h).reduce((t, m) => t + m.n, 0)), avg = hours.map((h) => { const x = Hh.metrics.filter((m) => m.hour === h); const c = x.reduce((t, m) => t + m.n, 0); return c ? Math.round(x.reduce((t, m) => t + m.ms, 0) / c) : 0; });
  const grp = {}; last.forEach((m) => { grp[m.grp] = grp[m.grp] || { n: 0, ms: 0 }; grp[m.grp].n += m.n; grp[m.grp].ms += m.ms; });
  el.innerHTML = `<div class="kpis">${kpi('Requests (24 h)', num0(n), '', '', '→')}${kpi('Average response', n ? Math.round(ms / n) + ' ms' : '–', 'server time per request', n && ms / n > 800 ? 'warn' : 'ok', '◷')}${kpi('Errors (24 h)', errs, '', errs ? 'bad' : 'ok', '!')}${kpi('Slow requests (24 h)', slow, 'over 1.5 seconds', slow ? 'warn' : 'ok', '◔')}</div>
    <div class="grid2"><div class="card"><h3>Requests per hour (7 days)</h3>${hours.length ? lineChart([{ name: 'Requests', vals: per, color: '#1d6b5c', fill: 0.1 }], hours.map((h) => h.slice(0, 10)), { label: 'Requests per hour' }) : '<div class="empty">Collecting data…</div>'}</div><div class="card"><h3>Average response time (ms)</h3>${hours.length ? lineChart([{ name: 'Average ms', vals: avg, color: '#6d4fc2' }], hours.map((h) => h.slice(0, 10)), { label: 'Response time' }) : '<div class="empty">Collecting data…</div>'}</div></div>
    <div class="grid2"><div class="card"><h3>By part of the system (24 h)</h3>${table([{ h: 'Part', f: (r) => esc(r[0]) }, { h: 'Requests', n: 1, f: (r) => num0(r[1].n) }, { h: 'Average', n: 1, f: (r) => Math.round(r[1].ms / r[1].n) + ' ms' }], Object.entries(grp).sort((a, b) => b[1].n - a[1].n))}</div>
    <div class="card"><h3>Backups</h3>${Hh.backup ? `<div class="alert ${Hh.backup.ok ? 'ok' : 'bad'}">${Hh.backup.ok ? '✓' : '⚠'} Last run ${esc(ago(Hh.backup.at))}: ${esc(Hh.backup.detail.split('\n')[0])}</div>` : '<div class="empty">Backups run on the live system only.</div>'}<h3 class="mt">Recent errors and slow requests</h3>${table([{ h: 'When', f: (r) => esc(when(r.at)) }, { h: 'Where', f: (r) => esc(r.path) }, { h: 'Status', f: (r) => pill(r.status, r.status >= 500 ? 'bad' : 'warn') }, { h: 'Time', n: 1, f: (r) => r.ms + ' ms' }], Hh.errors.slice(0, 15), 'None. ✓')}</div></div>`;
}

/* ---------------- insights (phase 8) ---------------- */
async function insightsPage(el) {
  const I = (await api('insights')).hospitals;
  const all = I.flatMap((h) => h.flags.map((f) => ({ ...f, hospital: h.name })));
  el.innerHTML = `<div class="kpis">${kpi('Payments to check', all.length, 'last 4 months, all hospitals', all.length ? 'warn' : 'ok', '⚑')}${kpi('Possible double payments', all.filter((f) => /double/.test(f.why)).length, '', all.some((f) => /double/.test(f.why)) ? 'bad' : 'ok', '⇉')}${kpi('Expected patients (next 7 days)', num0(I.reduce((t, h) => t + h.forecast.slice(0, 7).reduce((q, x) => q + x[1], 0), 0)), 'all hospitals', '', '☺')}${kpi('Hospitals analysed', I.length, '', '', '✚')}</div>
    <div class="card"><h3>Payments worth a second look</h3>${table([{ h: 'Date', f: (x) => esc(x.date) }, { h: 'Hospital', f: (x) => esc(x.hospital) }, { h: 'Where', f: (x) => esc(x.src) }, { h: 'Paid to', f: (x) => `<b>${esc(x.payee || '')}</b><div class="muted sm">${esc(x.category || '')}</div>` }, { h: 'Amount', n: 1, f: (x) => money(x.amount) }, { h: 'Why', f: (x) => `<span class="sm">${esc(x.why)}</span>` }], all, 'Nothing unusual. ✓')}<p class="muted sm">Pointers to check with the hospital, not accusations. Flagged: amounts far above the usual for their type, and the same amount paid to the same payee within 3 days.</p></div>
    <div class="grid2">${I.map((h) => `<div class="card"><h3>${esc(h.name)}: expected patients, next 14 days</h3>${barList(h.forecast.map(([d, n]) => [new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }), n]), { color: '#6d4fc2' })}</div>`).join('')}</div><p class="muted sm">Forecast = the average for the same weekday over the last 8 weeks. AI and these insights never diagnose patients or change records.</p>`;
}

// installable owner phone app
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
