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
const linkFor = (code) => location.origin + (code === 'main' ? '/' : '/?h=' + code);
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
  const msg = `Hello. Your CarePoint Admin system for ${h.name} is ready.\n\nOpen: ${linkFor(h.code)}\nHospital code: ${h.code}\nUsername: ${username}\nTemporary password: ${password}\n\nYou will be asked to choose your own password when you first sign in. You can install it as an app from the sign-in page.\n\nNexora Digital`;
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
  ['OVERVIEW', [['overview', 'Overview', '◧']]],
  ['HOSPITALS', [['hospitals', 'Hospitals', '✚']]],
  ['PROTECTION', [['backups', 'Backups', '⛁'], ['security', 'Security', '⚿']]],
  ['ACCOUNT', [['settings', 'Settings', '⚙']]],
];
const TITLES = { overview: ['Overview', 'Every hospital on CarePoint at a glance'], hospitals: ['Hospitals', 'Each hospital has its own separate database, users and sign-in link'], backups: ['Backups', 'Automatic copies of every hospital’s records, checked against the live data'], security: ['Security', 'Sign-ins, failed attempts and anything unusual'], settings: ['Settings', 'Your owner password and 2-step login'] };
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
  try { await ({ overview: overviewPage, hospitals: hospitalsPage, backups: backupsPage, security: securityPage, settings: settingsPage })[k]($('#pg')); }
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
  const [h, b, s] = await Promise.all([api('hospitals'), api('backups').catch(() => ({ configured: false })), api('security?days=7').catch(() => null)]);
  HOSP = h.hospitals;
  const act = HOSP.filter((x) => x.active), users = HOSP.reduce((a, x) => a + (x.users || 0), 0), recs = HOSP.reduce((a, x) => a + (x.records || 0), 0);
  const okB = b.configured ? b.hospitals.filter((x) => x.state && x.state.ok).length : 0;
  const lastB = b.configured && b.last ? b.last.at : null, bTone = !b.configured ? 'warn' : !lastB || Date.now() - new Date(lastB) > 3 * 3600e3 ? 'bad' : okB === b.hospitals.length ? 'ok' : 'warn';
  const alerts = s ? s.alerts : [];
  el.innerHTML = `<div class="kpis">${kpi('Hospitals', act.length, `${HOSP.length - act.length} paused`, '', '✚')}${kpi('Active staff logins', users, `${HOSP.reduce((a, x) => a + (x.sessions || 0), 0)} signed in now`, '', '☺')}${kpi('Records stored', recs.toLocaleString(), `${HOSP.reduce((a, x) => a + (x.files || 0), 0)} files`, '', '▤')}${kpi('Last backup', lastB ? ago(lastB) : b.configured ? 'not yet' : 'not set up', b.configured ? `${okB}/${b.hospitals.length} hospitals checked ✓` : '', bTone, '⛁')}</div>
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
    <div class="row mt"><button class="btn ghost sm" data-edit="${esc(h.code)}">Edit name / logo</button><button class="btn ghost sm" data-admin="${esc(h.code)}">Add administrator</button><button class="btn ghost sm" data-copy="${esc(h.code)}">Copy link</button><a class="btn ghost sm" href="${esc(linkFor(h.code))}" target="_blank" rel="noopener">Open</a><button class="btn ghost sm" data-out="${esc(h.code)}">Sign everyone out</button><button class="btn ${h.active ? 'danger' : ''} sm" data-pause="${esc(h.code)}">${h.active ? 'Pause' : 'Resume'}</button></div>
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
    const h = HOSP.find((x) => x.code === (b.dataset.edit || b.dataset.reset || b.dataset.pause || b.dataset.copy || b.dataset.admin || b.dataset.out || b.dataset.rmfa));
    if (!h) return;
    if (b.dataset.edit) return editSheet(h);
    if (b.dataset.admin) return adminSheet(h);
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
      wireCopy(sheet('Hospital created', credsHtml(h, r.username, r.password, true)));
      go();
    } catch (x) { $('.err', f).textContent = x.message; btn.disabled = false; btn.textContent = 'Create hospital'; }
  };
}
function editSheet(h) {
  const d = sheet('Edit ' + h.name, `<form id="ef" class="grid"><div class="full"><label>Hospital name</label><input name="name" value="${esc(h.name)}" required></div>${pickHtml(h.logo || '')}<div class="full"><p class="muted sm">Code <b>${esc(h.code)}</b> stays the same, so the link does not change. Staff see the new name and logo the next time the app opens.</p><p class="err"></p><button class="btn">Save</button></div></form>`);
  const f = $('#ef', d); logoPicker(f, h.logo || '');
  f.onsubmit = async (e) => { e.preventDefault(); try { await api('hospitals', { action: 'edit', code: h.code, name: f.elements.name.value.trim(), logo: f._logo }); closeSheet(); toast('Saved'); go(); } catch (x) { $('.err', f).textContent = x.message; } };
}
function adminSheet(h) {
  const d = sheet('Add administrator · ' + h.name, `<form id="mf" class="grid"><div><label>Full name</label><input name="admin_name" required></div><div><label>Username</label><input name="admin_username" autocapitalize="none" required></div><div class="full"><p class="muted sm">The hospital’s own administrator can add other staff from inside CarePoint.</p><p class="err"></p><button class="btn">Add</button></div></form>`);
  const f = $('#mf', d);
  f.onsubmit = async (e) => { e.preventDefault(); try { const r = await api('hospitals', { action: 'add_admin', code: h.code, admin_name: f.elements.admin_name.value.trim(), admin_username: f.elements.admin_username.value.trim().toLowerCase() }); wireCopy(sheet('Administrator added', credsHtml(h, r.username, r.password, false))); go(); } catch (x) { $('.err', f).textContent = x.message; } };
}
start();
