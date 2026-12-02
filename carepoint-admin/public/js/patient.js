/* CarePoint patient portal: appointments, invoices, documents, messages, profile and consent.
   Patients sign in with their file number and the PIN the hospital gave them. */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HC = (() => { const q = (new URLSearchParams(location.search).get('h') || '').toLowerCase().replace(/[^a-z0-9]/g, ''); try { if (q) localStorage.setItem('cp_ph', q); return q || localStorage.getItem('cp_ph') || 'main'; } catch (e) { return q || 'main'; } })();
async function api(path, data) {
  const r = await fetch('/api/' + path, { method: data ? 'POST' : 'GET', credentials: 'same-origin', headers: data ? { 'content-type': 'application/json', 'x-cp-h': HC } : { 'x-cp-h': HC }, body: data ? JSON.stringify(data) : undefined });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) { const e = new Error(j.error || 'No connection. Try again.'); e.status = r.status; throw e; }
  return j;
}
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); };
const money = (n) => '$' + (+n || 0).toFixed(2);
const fdate = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const dShort = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const tone = { Requested: 'warn', Booked: '', Confirmed: '', Arrived: 'ok', Done: 'ok', 'No-show': 'bad', Cancelled: 'bad' };
let D = null;

function sheet(html) { const s = document.createElement('div'); s.className = 'sheet'; s.innerHTML = `<div><button class="x" aria-label="Close">×</button>${html}</div>`; s.onclick = (e) => { if (e.target === s || e.target.closest('.x')) s.remove(); }; document.body.appendChild(s); return s; }
async function start() {
  try { D = await api('p/me'); } catch (e) { if (e.status === 401 || e.status === 404) return login(e.status === 404 ? 'We could not find that hospital. Check the link the hospital sent you.' : ''); $('#app').innerHTML = `<div class="card"><p>${esc(e.message)}</p><button class="pillbtn" onclick="location.reload()">Try again <i>↻</i></button></div>`; return; }
  $('#nav').hidden = false; window.onhashchange = route; route();
}
function login(msg) {
  $('#nav').hidden = true;
  api('brand').then((b) => { const n = $('#hn'); if (n) n.textContent = b.name; }).catch(() => {});
  $('#app').innerHTML = `<div class="hero"><h1>Smart healthcare at your fingertips</h1><p>See your appointments, invoices and documents from <b id="hn">your hospital</b>, and message the team, anytime.</p></div>
    <div class="card"><form id="lf"><label>File number</label><input name="file_no" autocomplete="username" autocapitalize="none" required><label>PIN</label><input name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" required><p class="err">${esc(msg || '')}</p><button class="pillbtn">Get started <i>→</i></button></form>
    <p class="muted sm">No PIN yet? Ask the hospital reception. They will send it to you on WhatsApp.</p></div>`;
  $('#lf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('p/login', { file_no: f.elements.file_no.value.trim(), pin: f.elements.pin.value.trim() }); start(); } catch (x) { $('.err', f).textContent = x.message; } };
}
function route() {
  const k = (location.hash.replace('#/', '') || 'home').split('?')[0];
  document.querySelectorAll('#nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.k === k ? 'page' : 'false'));
  ({ home, appts, msgs, me }[k] || home)();
  scrollTo(0, 0);
}
const header = () => `<div class="top"><div class="av">${esc((D.profile.name || '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</div><div><b>${esc(D.profile.name)}</b><span>${esc(D.hospital.name)} · file ${esc(D.profile.file_no)}</span></div><span class="sp"></span><button class="ic" id="out" aria-label="Sign out" title="Sign out">⎋</button></div>`;
const wire = () => { const o = $('#out'); if (o) o.onclick = async () => { try { await api('p/logout', {}); } catch (e) {} location.hash = ''; login(); }; };
const upcoming = () => D.appts.filter((a) => a.date >= today() && !['Cancelled', 'No-show', 'Done'].includes(a.status)).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
const owed = () => D.invoices.reduce((t, v) => t + Math.max(0, (+v.total || 0) - (+v.paid || 0)), 0);

function home() {
  const up = upcoming(), next = up[0], ow = owed(), unread = D.messages.filter((m) => !m.mine).length;
  $('#app').innerHTML = header() + `<h1>Health overview</h1>
    ${next ? `<h2>Upcoming <span class="badge">${up.length}</span></h2><div class="card"><div class="appt-top"><span>${dShort(next.date)}</span><span>${esc(next.time || 'Time to be set')}</span></div><div class="who"><div><b>${esc(next.type || 'Appointment')}</b><span>${esc([next.dept, next.clinician].filter(Boolean).join(' · '))}</span></div><div style="text-align:right">${esc(D.hospital.name)}<span>${esc(next.status === 'Requested' ? 'Waiting for the hospital to confirm' : next.status)}</span></div></div><a class="pillbtn" href="#/appts">See all appointments <i>→</i></a></div>` : `<div class="card"><b>No upcoming appointments</b><p class="muted sm">Ask for one and the hospital will confirm the time.</p><button class="pillbtn" id="bk">Request an appointment <i>→</i></button></div>`}
    <div class="tiles"><button class="tile" onclick="location.hash='#/appts'"><span class="ti" style="background:#4f46e5">▦</span><b>${D.appts.length}</b><span>appointments</span></button><button class="tile" id="tInv"><span class="ti" style="background:${ow > 0.009 ? '#e11d48' : '#16a34a'}">$</span><b>${money(ow)}</b><span>${ow > 0.009 ? 'to pay' : 'nothing owed'}</span></button><button class="tile" id="tDocs"><span class="ti" style="background:#0ea5e9">▤</span><b>${D.files.length}</b><span>documents</span></button><button class="tile" onclick="location.hash='#/msgs'"><span class="ti" style="background:#26346b">✉</span><b>${unread}</b><span>messages</span></button></div>
    <h2>History <a href="#" id="allInv">View all</a></h2>${D.invoices.length ? D.invoices.slice().sort((a, b) => String(b.date).localeCompare(a.date)).slice(0, 4).map(invRow).join('') : '<div class="empty">No invoices yet.</div>'}`;
  wire(); if ($('#bk')) $('#bk').onclick = bookForm; $('#tInv').onclick = invoicesSheet; $('#allInv').onclick = (e) => { e.preventDefault(); invoicesSheet(); }; $('#tDocs').onclick = docsSheet;
  document.querySelectorAll('[data-inv]').forEach((r) => (r.onclick = () => invSheet(D.invoices.find((v) => v.id === r.dataset.inv))));
}
const invRow = (v) => { const bal = Math.max(0, (+v.total || 0) - (+v.paid || 0)); return `<div class="row" data-inv="${esc(v.id)}" style="cursor:pointer"><span class="rav">$</span><span class="t"><b>${esc(v.no)}</b><span>${fdate(v.date)} · ${esc(v.payer || '')}</span></span><span class="amt ${bal > 0.009 ? '' : 'ok'}">${bal > 0.009 ? money(bal) + ' due' : 'Paid'}</span></div>`; };
function invoicesSheet() { const s = sheet(`<h2 style="margin-top:0">Invoices</h2>${D.invoices.length ? D.invoices.slice().sort((a, b) => String(b.date).localeCompare(a.date)).map(invRow).join('') : '<div class="empty">No invoices.</div>'}`); s.querySelectorAll('[data-inv]').forEach((r) => (r.onclick = () => { s.remove(); invSheet(D.invoices.find((v) => v.id === r.dataset.inv)); })); }
function invSheet(v) {
  const bal = Math.max(0, (+v.total || 0) - (+v.paid || 0));
  sheet(`<h2 style="margin-top:0">Invoice ${esc(v.no)}</h2><p class="muted">${fdate(v.date)} · ${esc(v.payer || '')}</p><table>${(v.lines || []).map((l) => `<tr><td>${esc(l.item)}${(+l.qty || 1) !== 1 ? ' × ' + esc(l.qty) : ''}</td><td class="n">${money((+l.qty || 1) * (+l.price || 0))}</td></tr>`).join('')}${+v.discount ? `<tr><td>Discount</td><td class="n">−${money(v.discount)}</td></tr>` : ''}<tr><td><b>Total</b></td><td class="n"><b>${money(v.total)}</b></td></tr>${(v.payments || []).map((p) => `<tr><td class="muted">Paid ${fdate(p.date)} · ${esc({ Cash: 'Cash (USD)', 'Swipe USD': 'Swipe Nostro (USD)', 'Swipe ZiG': 'Swipe (ZiG)', EcoCash: 'EcoCash (USD)', 'EcoCash ZiG': 'EcoCash (ZiG)', Bank: 'Bank transfer' }[p.method] || p.method)}</td><td class="n">−${money(p.amount)}</td></tr>`).join('')}<tr><td><b>Balance</b></td><td class="n"><b>${money(bal)}</b></td></tr></table><p class="muted sm">Pay at the hospital’s reception${bal > 0.009 ? ', or ask them about other ways to pay' : ''}.</p>`);
}
function docsSheet() {
  const s = sheet(`<h2 style="margin-top:0">Documents</h2>${D.files.length ? D.files.map((f) => `<a class="row" href="/api/p/file/${esc(f.id)}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><span class="rav">${/pdf/.test(f.mime) ? '▤' : '▣'}</span><span class="t"><b>${esc(f.name)}</b><span>${fdate(f.at)} · ${esc(String(f.by_name || '').replace(' (patient)', ' (you)'))}</span></span><span class="amt soft">Open</span></a>`).join('') : '<div class="empty">No documents yet.</div>'}
    <label>Send a document (referral letter, results, ID)</label><input type="file" id="up" accept="application/pdf,image/*"><p class="err" id="upE"></p>`);
  $('#up', s).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; $('#upE', s).textContent = '';
    try { const data = await shrink(f); await api('p/upload', { name: f.name, mime: data.mime, data: data.b64 }); toast('Sent to the hospital'); s.remove(); D = await api('p/me'); docsSheet(); } catch (x) { $('#upE', s).textContent = x.message; }
  };
}
function shrink(f) {
  return new Promise((res, rej) => {
    const toB64 = (blob) => { const r = new FileReader(); r.onload = () => res({ mime: blob.type || f.type, b64: String(r.result).split(',')[1] }); r.onerror = () => rej(new Error('That file could not be read.')); r.readAsDataURL(blob); };
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { if (f.size > 3 * 1024 * 1024) return rej(new Error('The file is too big. Up to 3 MB.')); return toB64(f); }
    const img = new Image(), u = URL.createObjectURL(f);
    img.onload = () => { const k = Math.min(1, 1800 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob((b) => toB64(b), 'image/jpeg', 0.82); };
    img.onerror = () => rej(new Error('That picture could not be opened.')); img.src = u;
  });
}
function appts() {
  const up = upcoming(), past = D.appts.filter((a) => !up.includes(a)).sort((a, b) => String(b.date).localeCompare(a.date));
  const card = (a, canCancel) => `<div class="card"><div class="appt-top"><span>${dShort(a.date)}</span><span>${esc(a.time || '–')}</span></div><div class="who"><div><b>${esc(a.type || 'Appointment')}</b><span>${esc([a.dept, a.clinician].filter(Boolean).join(' · '))}</span></div><div><span class="pill ${tone[a.status] || ''}">${esc(a.status === 'Requested' ? 'Waiting to confirm' : a.status)}</span></div></div>${canCancel ? `<button class="pillbtn light" data-cancel="${esc(a.id)}">Cancel <i>×</i></button>` : ''}</div>`;
  $('#app').innerHTML = header() + `<h1>Appointments</h1><button class="pillbtn" id="bk">Request an appointment <i>+</i></button>
    <h2>Upcoming <span class="badge">${up.length}</span></h2>${up.length ? up.map((a) => card(a, true)).join('') : '<div class="empty">Nothing booked.</div>'}
    <h2>History</h2>${past.length ? past.map((a) => `<div class="row"><span class="rav">▦</span><span class="t"><b>${esc(a.type || 'Appointment')}</b><span>${esc([a.dept, fdate(a.date)].filter(Boolean).join(' · '))}</span></span><span class="pill ${tone[a.status] || ''}">${esc(a.status)}</span></div>`).join('') : '<div class="empty">No past appointments.</div>'}`;
  wire(); $('#bk').onclick = bookForm;
  document.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = async () => { if (!confirm('Cancel this appointment?')) return; try { await api('p/appt/cancel', { id: b.dataset.cancel }); D = await api('p/me'); toast('Cancelled'); appts(); } catch (e) { toast(e.message); } }));
}
function bookForm() {
  const s = sheet(`<h2 style="margin-top:0">Request an appointment</h2><form id="bf"><label>Preferred date</label><input type="date" name="date" min="${today()}" value="${today()}" required><label>Preferred time</label><select name="time"><option value="">Any time</option>${['08:00', '09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00'].map((t) => `<option>${t}</option>`).join('')}</select>
    ${D.depts.length ? `<label>Department</label><select name="dept"><option value="">Not sure</option>${D.depts.map((d) => `<option>${esc(d)}</option>`).join('')}</select>` : ''}<label>Type</label><select name="type">${['Consultation', 'Review', 'Antenatal', 'Dental', 'Physiotherapy', 'Lab test', 'Scan / X-ray', 'Other'].map((t) => `<option>${t}</option>`).join('')}</select><label>Reason (optional)</label><textarea name="reason" rows="3"></textarea><p class="err"></p><button class="pillbtn">Send request <i>→</i></button></form><p class="muted sm">The hospital will confirm the time with you. For an emergency, go straight to Casualty.</p>`);
  $('#bf', s).onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('p/appt', Object.fromEntries(new FormData(f))); s.remove(); D = await api('p/me'); toast('Request sent'); location.hash = '#/appts'; route(); } catch (x) { $('.err', f).textContent = x.message; } };
}
function msgs() {
  $('#app').innerHTML = header() + `<h1>Messages</h1><div class="card" id="th">${D.messages.length ? D.messages.map((m) => `<div class="msg ${m.mine ? 'me' : ''}">${m.subject && !/^Re:|Message from a patient/.test(m.subject) ? `<b>${esc(m.subject)}</b><br>` : ''}${esc(m.body).replace(/\n/g, '<br>')}<small>${esc(m.from)} · ${fdate(m.at)}</small></div>`).join('') : '<div class="empty">No messages yet. Write to the hospital below.</div>'}</div>
    <div class="card"><form id="mf"><label>Message the hospital</label><textarea name="body" rows="3" required placeholder="For example: I need a copy of my results"></textarea><p class="err"></p><button class="pillbtn">Send <i>→</i></button></form><p class="muted sm">Messages are read during working hours. For anything urgent, call or go to Casualty.</p></div>`;
  wire();
  $('#mf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('p/message', { body: f.elements.body.value }); D = await api('p/me'); toast('Sent'); msgs(); } catch (x) { $('.err', f).textContent = x.message; } };
}
function me() {
  const p = D.profile;
  $('#app').innerHTML = header() + `<h1>My details</h1><div class="card"><form id="pf"><label>Phone (WhatsApp)</label><input name="phone" value="${esc(p.phone)}"><label>Other phone</label><input name="phone2" value="${esc(p.phone2)}"><label>Email</label><input name="email" type="email" value="${esc(p.email)}"><label>Area / suburb</label><input name="area" value="${esc(p.area)}"><label>Address</label><input name="address" value="${esc(p.address)}"><label>Next of kin</label><input name="nok" value="${esc(p.nok)}"><label>Next of kin phone</label><input name="nok_phone" value="${esc(p.nok_phone)}">
    <h2>Consent</h2><label class="check"><input type="checkbox" name="consent_whatsapp" ${p.consent_whatsapp ? 'checked' : ''}><span>Send me appointment reminders on WhatsApp</span></label><label class="check"><input type="checkbox" name="consent_share" ${p.consent_share ? 'checked' : ''}><span>Share my records with my medical aid for claims</span></label>
    <p class="err"></p><button class="pillbtn">Save <i>✓</i></button></form></div>
    <div class="card"><b>On record</b><p class="muted sm">${esc([p.sex, p.dob && 'born ' + fdate(p.dob), p.blood && 'blood group ' + p.blood, p.aid, p.member_no && 'member ' + p.member_no].filter(Boolean).join(' · ') || '–')}</p>${p.allergies ? `<p><span class="pill bad">Allergies: ${esc(p.allergies)}</span></p>` : ''}<p class="muted sm">To change your name, date of birth, medical aid or allergies, speak to reception.</p></div>`;
  wire();
  $('#pf').onsubmit = async (e) => { e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f)); d.consent_whatsapp = f.elements.consent_whatsapp.checked; d.consent_share = f.elements.consent_share.checked; try { await api('p/profile', d); D = await api('p/me'); toast('Saved'); } catch (x) { $('.err', f).textContent = x.message; } };
}
start();
