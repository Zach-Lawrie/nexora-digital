/* CarePoint Admin: operations (phase 5-6) and hospital insights (phase 8).
   Patient register and history, appointments, patient invoices, duty rosters, messages, approvals,
   the notification bell, a daily summary and insights. */
'use strict';
const VISIT_TYPES = ['Consultation', 'Review', 'Antenatal', 'Procedure', 'Scan / X-ray', 'Lab test', 'Dental', 'Physiotherapy', 'Other'];
const APPT_STATUS = ['Requested', 'Booked', 'Confirmed', 'Arrived', 'Done', 'No-show', 'Cancelled'];
const APPT_TONE = { Requested: 'warn', Booked: 'info', Confirmed: 'info', Arrived: 'ok', Done: 'ok', 'No-show': 'bad', Cancelled: '' };
const SHIFTS = ['', 'Day', 'Night', 'Off', 'Leave', 'On call'];
const PAY_METHODS = [...PAY_M, ['Medical aid', 'Medical aid']];
const uid6 = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);
function waLink(phone, text) { let p = String(phone || '').replace(/[^\d+]/g, ''); if (p.startsWith('00')) p = p.slice(2); if (p.startsWith('0')) p = '263' + p.slice(1); p = p.replace(/^\+/, ''); return 'https://wa.me/' + p + '?text=' + encodeURIComponent(text); }
const regByFile = (f) => APP.all('register').find((r) => String(r.file_no || '').trim().toLowerCase() === String(f || '').trim().toLowerCase());
const regOpts = () => APP.all('register').slice().sort((a, b) => String(a.name).localeCompare(String(b.name))).map((r) => [r.file_no, r.file_no + ' · ' + r.name]);
const ageOf = (dob) => { if (!dob) return ''; const d = new Date(dob), n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a >= 0 ? a : ''; };
const payerOpts = () => ['Cash', ...LOOK.aid()];
const hosp = () => APP.settings().hospital;

/* ---------------- patient register and history ---------------- */
const REGISTER = {
  key: 'register', col: 'register', title: 'Patient register', one: 'patient', ph: 'Search name, file number, phone',
  search: ['file_no', 'name', 'phone', 'member_no', 'area'],
  filters: [{ k: 'aid', label: 'All payers', opts: payerOpts }],
  defaults: () => ({ aid: 'Cash', consent_whatsapp: true }),
  fields: () => [
    { k: 'file_no', label: 'File number', req: true, half: true }, { k: 'name', label: 'Full name', req: true, half: true },
    { k: 'sex', label: 'Sex', type: 'select', opts: ['Female', 'Male'], half: true }, { k: 'dob', label: 'Date of birth', type: 'date', half: true },
    { k: 'phone', label: 'Phone (WhatsApp)', half: true }, { k: 'phone2', label: 'Other phone', half: true },
    { k: 'area', label: 'Area / suburb', half: true }, { k: 'address', label: 'Address', half: true },
    { k: 'nok', label: 'Next of kin', half: true }, { k: 'nok_phone', label: 'Next of kin phone', half: true },
    { k: 'aid', label: 'Payer', type: 'select', opts: payerOpts, half: true }, { k: 'member_no', label: 'Medical aid member number', half: true, show: (d) => d.aid && d.aid !== 'Cash' },
    { k: 'allergies', label: 'Allergies / alerts', half: true }, { k: 'blood', label: 'Blood group', type: 'select', opts: ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'], half: true },
    { k: 'consent_whatsapp', label: 'Agrees to reminders on WhatsApp', type: 'check', half: true }, { k: 'consent_share', label: 'Agrees to share records with their medical aid', type: 'check', half: true },
    { k: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
  ],
  check: (d) => { const dup = APP.all('register').find((r) => r.id !== d.id && String(r.file_no).trim().toLowerCase() === String(d.file_no).trim().toLowerCase()); if (dup) throw new Error(`File number ${d.file_no} already belongs to ${dup.name}.`); },
  cols: [{ h: 'File no.', k: 'file_no' }, { h: 'Name', f: (r) => `<b>${esc(r.name)}</b><br><span class="muted sm">${esc([r.sex, ageOf(r.dob) !== '' ? ageOf(r.dob) + ' yrs' : ''].filter(Boolean).join(' · '))}</span>`, x: (r) => r.name }, { h: 'Phone', k: 'phone' }, { h: 'Payer', k: 'aid' }, { h: 'Last visit', f: (r) => { const v = lastVisit(r); return v ? fdate(v) : '<span class="muted">–</span>'; }, x: (r) => lastVisit(r) || '' }, { h: 'Portal', f: (r) => (r.portal ? pill('Has access', 'ok') : '') }],
  open: (r) => patientHistory(r),
  titleOf: (r) => r.file_no + ' · ' + r.name,
};
function lastVisit(r) { const f = String(r.file_no || '').toLowerCase(); return APP.all('patients').filter((p) => String(p.file_no || '').toLowerCase() === f).map((p) => p.date).sort().pop() || ''; }
function patientTimeline(r) {
  const f = String(r.file_no || '').toLowerCase(), m = (x) => String(x.file_no || '').toLowerCase() === f, ev = [];
  if (APP.can('patients')) APP.all('patients').filter(m).forEach((p) => ev.push({ date: p.date, kind: 'Visit', icon: '♥', text: `${p.dept || ''} · ${p.visit || 'Consultation'} · ${p.diagnosis || ''}`, sub: p.outcome, open: () => editDoc(PATIENTS, p) }));
  if (APP.can('appts')) APP.all('appts').filter(m).forEach((a) => ev.push({ date: a.date, kind: 'Appointment', icon: '▦', text: `${a.time || ''} ${a.type || ''} · ${a.dept || ''}`, sub: a.status, tone: APPT_TONE[a.status], open: () => editDoc(APPTS, a) }));
  if (APP.can('invoices')) APP.all('invoices').filter(m).forEach((v) => ev.push({ date: v.date, kind: 'Invoice', icon: '$', text: `${v.no} · ${money(v.total)}`, sub: v.status, tone: v.status === 'Paid' ? 'ok' : 'warn', open: () => invoiceView(v) }));
  if (APP.can('theatres')) APP.all('theatres').filter(m).forEach((t) => ev.push({ date: t.date, kind: 'Theatre', icon: '✂', text: t.procedure || t.operation || 'Theatre case', open: () => editDoc(THEATRE, t) }));
  return ev.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
function patientHistory(r) {
  r = APP.get('register', r.id) || r;
  const ev = patientTimeline(r), canW = APP.can('register', true);
  const owe = APP.can('invoices') ? APP.all('invoices').filter((v) => String(v.file_no).toLowerCase() === String(r.file_no).toLowerCase() && !['Paid', 'Cancelled'].includes(v.status)).reduce((t, v) => t + Math.max(0, num(v.total) - num(v.paid)), 0) : 0;
  const s = sheet(r.name, `<div class="ph-head"><div class="ph-av">${esc((r.name || '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</div><div><b>${esc(r.name)}</b><div class="muted">File ${esc(r.file_no)} · ${esc([r.sex, ageOf(r.dob) !== '' ? ageOf(r.dob) + ' years' : ''].filter(Boolean).join(' · '))}</div><div class="muted sm">${esc([r.phone, r.aid, r.member_no].filter(Boolean).join(' · '))}</div></div></div>
    ${r.allergies ? `<div class="note bad">⚠ ${esc(r.allergies)}</div>` : ''}${owe > 0.009 ? `<div class="note warn">Owes ${money(owe)} on open invoices</div>` : ''}
    <div class="row gap wrap mt">${canW ? '<button class="btn sm ghost" data-a="edit">Edit details</button>' : ''}${APP.can('appts', true) ? '<button class="btn sm" data-a="book">Book appointment</button>' : ''}${APP.can('patients', true) ? '<button class="btn sm ghost" data-a="visit">Record visit</button>' : ''}${APP.can('invoices', true) ? '<button class="btn sm ghost" data-a="inv">New invoice</button>' : ''}${r.phone ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(waLink(r.phone, `Hello ${r.name}, this is ${hosp()}.`))}">WhatsApp</a>` : ''}${['admin', 'nic', 'records', 'reception'].includes(APP.me.role) ? `<button class="btn sm ghost" data-a="portal">${r.portal ? 'New portal PIN' : 'Give portal access'}</button>` : ''}</div>
    <h3 class="mt">History</h3>${ev.length ? `<div class="tl">${ev.map((e, i) => `<div class="tl-i" data-i="${i}"><span class="tl-ic">${e.icon}</span><div><b>${esc(e.kind)}</b> <span class="muted sm">${fdate(e.date)}</span><div>${esc(e.text)}</div>${e.sub ? pill(e.sub, e.tone || '') : ''}</div></div>`).join('')}</div>` : '<div class="empty">No visits, appointments or invoices yet.</div>'}
    <div class="card mt" data-files></div>`, { wide: true });
  const fb = $('[data-files]', s); if (fb) filesBox(fb, 'register', r, canW, { heading: 'Documents (patients see these in their portal)', button: 'Attach document' });
  $$('.tl-i', s).forEach((x) => (x.onclick = () => ev[+x.dataset.i].open()));
  s.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]'); if (!a) return;
    const k = a.dataset.a;
    if (k === 'edit') editDoc(REGISTER, r);
    if (k === 'book') bookAppt({ file_no: r.file_no, name: r.name, phone: r.phone });
    if (k === 'visit') editDoc({ ...PATIENTS, defaults: () => ({ ...(PATIENTS.defaults ? PATIENTS.defaults() : {}), file_no: r.file_no, sex: r.sex, age: ageOf(r.dob), payer: r.aid === 'Cash' ? 'Cash' : r.aid }) }, null);
    if (k === 'inv') editDoc({ ...INVOICES, defaults: () => ({ ...INVOICES.defaults(), file_no: r.file_no, name: r.name, payer: r.aid || 'Cash', member_no: r.member_no }) }, null);
    if (k === 'portal') portalAccess(r);
  });
}
async function portalAccess(r) {
  confirmBox(`${r.portal ? 'Make a new' : 'Create a'} portal PIN for ${esc(r.name)}? ${r.portal ? 'The old PIN stops working.' : 'They can then see their appointments, invoices and documents, and message the hospital.'}`, 'Create PIN', async () => {
    try {
      const x = await api('portal/pin', { file_no: r.file_no });
      APP.save('register', { ...APP.get('register', r.id), portal: true });
      const link = location.origin + '/patient?h=' + encodeURIComponent(HCODE), msg = `Hello ${r.name}, you can now use the ${hosp()} patient portal to see your appointments, invoices and documents, and to message us.\n\nOpen: ${link}\nFile number: ${r.file_no}\nPIN: ${x.pin}\n\nKeep your PIN private.`;
      sheet('Portal access for ' + r.name, `<div class="secret"><div>Link: <b class="mono">${esc(link)}</b></div><div>File number: <b class="mono">${esc(r.file_no)}</b></div><div>PIN: <b class="mono" style="font-size:20px">${esc(x.pin)}</b></div></div><p class="muted sm">The PIN is shown only once.</p><div class="row gap">${r.phone ? `<a class="btn" target="_blank" rel="noopener" href="${esc(waLink(r.phone, msg))}">Send on WhatsApp</a>` : ''}<button class="btn ghost" id="cpP">Copy message</button></div>`);
      $('#cpP').onclick = async () => { try { await navigator.clipboard.writeText(msg); toast('Copied'); } catch (e) { toast('Select and copy the details'); } };
    } catch (e) { toast(e.message, true); }
  });
}

/* ---------------- appointments ---------------- */
const APPTS = {
  key: 'appts', col: 'appts', title: 'Appointments', one: 'appointment', dateKey: 'date',
  defaults: () => ({ date: today(), status: 'Booked', type: 'Consultation', dept: APP.me.dept || LOOK.dept()[0] || '' }),
  fields: () => [
    { k: 'date', label: 'Date', type: 'date', req: true, half: true }, { k: 'time', label: 'Time', type: 'time', half: true },
    { k: 'file_no', label: 'File number', type: 'datalist', opts: regOpts, half: true, help: 'Pick from the register, or type a new one' }, { k: 'name', label: 'Patient name', half: true },
    { k: 'phone', label: 'Phone (WhatsApp)', half: true }, { k: 'type', label: 'Type', type: 'select', opts: VISIT_TYPES, half: true },
    { k: 'dept', label: 'Department', type: 'select', opts: LOOK.dept, half: true }, { k: 'clinician', label: 'Doctor / clinician', type: 'datalist', opts: () => APP.all('employees').map((e) => e.name), half: true },
    { k: 'status', label: 'Status', type: 'select', opts: APPT_STATUS, half: true }, { k: 'reason', label: 'Reason', half: true },
    { k: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
  ],
  check: (d) => { const r = regByFile(d.file_no); if (r) { d.file_no = r.file_no; if (!d.name) d.name = r.name; if (!d.phone) d.phone = r.phone; } if (!d.name) throw new Error('Enter the patient’s name or a file number from the register.'); const clash = APP.all('appts').find((a) => a.id !== d.id && a.date === d.date && a.time && a.time === d.time && a.clinician && a.clinician === d.clinician && !['Cancelled', 'No-show'].includes(a.status)); if (clash) throw new Error(`${d.clinician} already has ${clash.name} at ${d.time}.`); },
  titleOf: (a) => a.name + ' · ' + fdate(a.date),
};
function reminderText(a) { return `Hello ${a.name}, this is a reminder of your ${String(a.type || 'appointment').toLowerCase()} at ${hosp()}${a.dept ? ' (' + a.dept + ')' : ''} on ${fdate(a.date)}${a.time ? ' at ' + a.time : ''}. Reply to confirm or to change it.`; }
function bookAppt(pre) {
  const f = APPTS.fields(), base = { ...APPTS.defaults(), ...(pre || {}) };
  formSheet('Book appointment', f, base, (d) => {
    APPTS.check(d); const a = APP.save('appts', { ...d, source: 'staff' });
    if (a.phone) setTimeout(() => sheet('Appointment booked', `<p><b>${esc(a.name)}</b> · ${fdate(a.date)} ${esc(a.time || '')}</p><p class="muted">Send the confirmation from your phone:</p><a class="btn" target="_blank" rel="noopener" href="${esc(waLink(a.phone, reminderText(a)))}">Send on WhatsApp</a>`), 60);
    else toast('Appointment booked');
  });
}
function setAppt(a, status) {
  APP.save('appts', { ...a, status }); toast(a.name + ': ' + status);
  if (status === 'Done' && APP.can('patients', true)) setTimeout(() => confirmBox(`Record the visit for ${esc(a.name)} in Patients seen now?`, 'Record visit', () => { const r = regByFile(a.file_no) || {}; editDoc({ ...PATIENTS, defaults: () => ({ ...(PATIENTS.defaults ? PATIENTS.defaults() : {}), date: a.date, dept: a.dept, file_no: a.file_no, sex: r.sex, age: ageOf(r.dob), visit: /antenatal/i.test(a.type) ? 'Antenatal revisit' : /review/i.test(a.type) ? 'Review / follow-up' : 'Consultation' }) }, null); }), 80);
}
function apptsPage(el) {
  const st = PS('appts', { date: today(), view: 'day', dept: '' }), w = APP.can('appts', true);
  const all = APP.all('appts').filter((a) => !st.dept || a.dept === st.dept), reqs = all.filter((a) => a.status === 'Requested').sort((a, b) => String(a.date).localeCompare(b.date));
  const wk0 = addDays(st.date, -((new Date(st.date + 'T12:00:00').getDay() + 6) % 7)), wkDays = Array.from({ length: 7 }, (_, i) => addDays(wk0, i));
  const dayList = all.filter((a) => a.date === st.date).sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')));
  const acts = (a) => (w ? `<div class="row gap wrap">${a.status === 'Requested' ? `<button class="btn sm" data-s="Booked" data-id="${a.id}">Accept</button><button class="btn sm ghost" data-s="Cancelled" data-id="${a.id}">Decline</button>` : ['Booked', 'Confirmed'].includes(a.status) ? `<button class="btn sm" data-s="Arrived" data-id="${a.id}">Arrived</button><button class="btn sm ghost" data-s="No-show" data-id="${a.id}">No-show</button>` : a.status === 'Arrived' ? `<button class="btn sm" data-s="Done" data-id="${a.id}">Done</button>` : ''}${a.phone && !['Done', 'Cancelled'].includes(a.status) ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(waLink(a.phone, a.status === 'Requested' ? `Hello ${a.name}, ${hosp()} received your appointment request for ${fdate(a.date)}. We will confirm the time shortly.` : reminderText(a)))}">Remind</a>` : ''}</div>` : '');
  const row = (a) => `<div class="appt" data-open="${a.id}"><div class="appt-t">${esc(a.time || '–')}</div><div class="appt-b"><b>${esc(a.name)}</b> <span class="muted sm">${esc(a.file_no || '')}</span><div class="muted sm">${esc([a.type, a.dept, a.clinician, a.reason].filter(Boolean).join(' · '))}${a.source === 'portal' ? ' · requested online' : ''}</div></div><div>${pill(a.status, APPT_TONE[a.status])}</div>${acts(a)}</div>`;
  const cnt = (s) => dayList.filter((a) => a.status === s).length;
  el.innerHTML = `<div class="bar"><button class="btn ghost sm" id="aPrev">‹</button><input type="date" id="aD" value="${st.date}"><button class="btn ghost sm" id="aNext">›</button><button class="btn ghost sm" id="aT">Today</button><select id="aV">${[['day', 'Day'], ['week', 'Week'], ['requests', `Requests (${reqs.length})`]].map(([v, t]) => `<option value="${v}" ${st.view === v ? 'selected' : ''}>${t}</option>`).join('')}</select><select id="aDp"><option value="">All departments</option>${LOOK.dept().map((d) => `<option ${st.dept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select><span class="sp"></span>${w ? '<button class="btn" id="aAdd">+ Book appointment</button>' : ''}</div>
    ${reqs.length && st.view !== 'requests' ? `<div class="note warn">${reqs.length} appointment request${reqs.length > 1 ? 's' : ''} from the patient portal waiting. <a href="#" id="aReq">See requests</a></div>` : ''}
    ${st.view === 'day' ? `${stats([[dayList.length, 'booked'], [cnt('Arrived') + cnt('Done'), 'seen or here'], [cnt('No-show'), 'no-shows', cnt('No-show') ? 'warn' : ''], [cnt('Cancelled'), 'cancelled']])}<div class="card"><h3>${fdate(st.date)}</h3>${dayList.length ? dayList.map(row).join('') : '<div class="empty">No appointments on this day.</div>'}</div>`
      : st.view === 'week' ? `<div class="wk">${wkDays.map((d) => { const l = all.filter((a) => a.date === d).sort((a, b) => String(a.time || '').localeCompare(String(b.time || ''))); return `<div class="wk-d ${d === today() ? 'on' : ''}" data-day="${d}"><b>${fdate(d)}</b><span class="muted sm">${l.length} booked</span>${l.slice(0, 8).map((a) => `<div class="wk-a">${esc(a.time || '')} ${esc(a.name)}</div>`).join('')}${l.length > 8 ? `<div class="muted sm">+${l.length - 8} more</div>` : ''}</div>`; }).join('')}</div>`
      : `<div class="card"><h3>Requests from the patient portal</h3>${reqs.length ? reqs.map(row).join('') : '<div class="empty">No requests waiting.</div>'}</div>`}`;
  const set = (k, v) => { st[k] = v; rerender(); };
  $('#aD').onchange = (e) => set('date', e.target.value || today()); $('#aPrev').onclick = () => set('date', addDays(st.date, st.view === 'week' ? -7 : -1)); $('#aNext').onclick = () => set('date', addDays(st.date, st.view === 'week' ? 7 : 1)); $('#aT').onclick = () => set('date', today());
  $('#aV').onchange = (e) => set('view', e.target.value); $('#aDp').onchange = (e) => set('dept', e.target.value);
  if ($('#aReq')) $('#aReq').onclick = (e) => { e.preventDefault(); set('view', 'requests'); };
  if ($('#aAdd')) $('#aAdd').onclick = () => bookAppt({ date: st.date, dept: st.dept || undefined });
  el.onclick = (e) => {
    const b = e.target.closest('[data-s]'); if (b) { e.stopPropagation(); return setAppt(APP.get('appts', b.dataset.id), b.dataset.s); }
    if (e.target.closest('a')) return;
    const o = e.target.closest('[data-open]'); if (o) return editDoc(APPTS, APP.get('appts', o.dataset.open));
    const d = e.target.closest('[data-day]'); if (d) { st.date = d.dataset.day; st.view = 'day'; rerender(); }
  };
}

/* ---------------- patient invoices ---------------- */
const invNo = () => 'INV-' + today().slice(2).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 5).toUpperCase();
const invTotals = (d) => { const sub = (d.lines || []).reduce((t, l) => t + num(l.qty || 1) * num(l.price), 0); return { subtotal: Math.round(sub * 100) / 100, total: Math.round(Math.max(0, sub - num(d.discount)) * 100) / 100 }; };
const INVOICES = {
  key: 'invoices', col: 'invoices', title: 'Patient invoices', one: 'invoice', dateKey: 'date', ph: 'Search invoice, patient, file number',
  search: ['no', 'name', 'file_no', 'payer'],
  filters: [{ k: 'status', label: 'All statuses', opts: ['Unpaid', 'Part paid', 'Paid', 'Awaiting approval', 'Cancelled'] }, { k: 'payer', label: 'All payers', opts: payerOpts }],
  defaults: () => ({ date: today(), payer: 'Cash', lines: [{ item: '', qty: 1, price: '' }] }),
  fields: () => [
    { k: 'date', label: 'Date', type: 'date', req: true, half: true }, { k: 'file_no', label: 'File number', type: 'datalist', opts: regOpts, half: true },
    { k: 'name', label: 'Patient name', half: true }, { k: 'payer', label: 'Payer', type: 'select', opts: payerOpts, half: true },
    { k: 'member_no', label: 'Member number', half: true, show: (d) => d.payer && d.payer !== 'Cash' }, { k: 'dept', label: 'Department', type: 'select', opts: LOOK.dept, half: true },
    { k: 'lines', label: 'Items and services', type: 'rows', one: 'item', start: 1, sub: [{ k: 'item', label: 'Item / service' }, { k: 'qty', label: 'Qty', type: 'number', def: 1 }, { k: 'price', label: 'Price', type: 'money' }] },
    { k: 'discount', label: 'Discount', type: 'money', half: true, help: 'Discounts over 10% need the administrator’s approval' }, { k: 'notes', label: 'Notes', half: true },
  ],
  check: (d) => { const r = regByFile(d.file_no); if (r) { d.file_no = r.file_no; if (!d.name) d.name = r.name; } if (!d.name) throw new Error('Enter the patient’s name or a file number.'); d.lines = (d.lines || []).filter((l) => l.item || num(l.price)); if (!d.lines.length) throw new Error('Add at least one item.'); },
  prep: (d) => {
    const t = invTotals(d), old = d.id ? APP.get('invoices', d.id) : null, paid = (d.payments || (old && old.payments) || []).reduce((s, p) => s + num(p.amount), 0);
    const out = { ...d, ...t, no: d.no || (old && old.no) || invNo(), payments: d.payments || (old && old.payments) || [], paid };
    const big = t.subtotal && num(d.discount) > 0.1 * t.subtotal && !(old && old.discount_ok && num(old.discount) >= num(d.discount));
    if (out.status === 'Cancelled') return out;
    if (big && APP.me.role !== 'admin') { out.status = 'Awaiting approval'; out.discount_ok = false; out.id = out.id || 'iv' + uid6(); setTimeout(() => requestApproval({ type: 'Invoice discount', amount: num(d.discount), reason: `${out.no} for ${out.name}: discount ${money(d.discount)} on ${money(t.subtotal)}`, link: { col: 'invoices', id: out.id } }), 50); return out; }
    if (big) out.discount_ok = true;
    out.status = paid >= t.total - 0.009 && t.total > 0 ? 'Paid' : paid > 0 ? 'Part paid' : 'Unpaid'; return out;
  },
  cols: [{ h: 'Invoice', f: (v) => `<b>${esc(v.no)}</b>`, x: (v) => v.no }, { h: 'Date', f: (v) => fdate(v.date), x: (v) => v.date }, { h: 'Patient', f: (v) => esc(v.name) + `<br><span class="muted sm">${esc(v.file_no || '')}</span>`, x: (v) => v.name }, { h: 'Payer', k: 'payer' }, { h: 'Total', num: true, f: (v) => money(v.total), x: (v) => num(v.total) }, { h: 'Paid', num: true, f: (v) => money(v.paid), x: (v) => num(v.paid) }, { h: 'Balance', num: true, f: (v) => { const b = Math.max(0, num(v.total) - num(v.paid)); return v.status === 'Cancelled' ? '' : b > 0.009 ? `<b>${money(b)}</b>` : money(0); }, x: (v) => Math.max(0, num(v.total) - num(v.paid)) }, { h: 'Status', f: (v) => pill(v.status, v.status === 'Paid' ? 'ok' : v.status === 'Cancelled' ? '' : v.status === 'Awaiting approval' ? 'info' : 'warn') }],
  foot: (rows) => ['Total', '', '', '', money(sum(rows, 'total')), money(sum(rows, 'paid')), money(sum(rows.filter((v) => v.status !== 'Cancelled'), (v) => Math.max(0, num(v.total) - num(v.paid)))), ''],
  top: (rows) => { const open = rows.filter((v) => !['Paid', 'Cancelled'].includes(v.status)); return stats([[money(sum(rows.filter((v) => v.status !== 'Cancelled'), 'total')), 'billed'], [money(sum(rows, 'paid')), 'collected'], [money(sum(open, (v) => Math.max(0, num(v.total) - num(v.paid)))), 'still owed', open.length ? 'warn' : ''], [rows.filter((v) => v.status === 'Awaiting approval').length, 'awaiting approval']]); },
  open: (v) => invoiceView(v),
  titleOf: (v) => v.no + ' · ' + v.name,
};
function invoiceHtml(v) {
  return `<div class="inv"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><h2 style="margin:0">${esc(hosp())}</h2><div class="muted">Invoice ${esc(v.no)}</div></div><div style="text-align:right">${fdate(v.date)}<br>${pill(v.status, v.status === 'Paid' ? 'ok' : 'warn')}</div></div>
    <p><b>${esc(v.name)}</b> · File ${esc(v.file_no || '–')}<br><span class="muted">${esc(v.payer)}${v.member_no ? ' · member ' + esc(v.member_no) : ''}</span></p>
    ${table([{ h: 'Item / service', k: 'item' }, { h: 'Qty', num: true, f: (l) => fnum(l.qty || 1) }, { h: 'Price', num: true, f: (l) => money(l.price) }, { h: 'Amount', num: true, f: (l) => money(num(l.qty || 1) * num(l.price)) }], v.lines || [])}
    <table class="tot"><tr><td>Subtotal</td><td class="n">${money(v.subtotal)}</td></tr>${num(v.discount) ? `<tr><td>Discount</td><td class="n">−${money(v.discount)}</td></tr>` : ''}<tr><td><b>Total</b></td><td class="n"><b>${money(v.total)}</b></td></tr>${(v.payments || []).map((p) => `<tr><td class="muted">Paid ${fdate(p.date)} · ${esc(methodLabel(p.method, p))}${p.ref ? ' · ' + esc(p.ref) : ''}</td><td class="n">−${money(p.amount)}</td></tr>`).join('')}<tr><td><b>Balance</b></td><td class="n"><b>${money(Math.max(0, num(v.total) - num(v.paid)))}</b></td></tr></table></div>`;
}
function invoiceView(v) {
  v = APP.get('invoices', v.id) || v; const w = APP.can('invoices', true), bal = Math.max(0, num(v.total) - num(v.paid));
  const s = sheet('Invoice ' + v.no, invoiceHtml(v) + `<div class="row gap wrap mt">${w && bal > 0.009 && !['Cancelled', 'Awaiting approval'].includes(v.status) ? '<button class="btn" data-a="pay">Record payment</button>' : ''}${w && v.status !== 'Paid' ? '<button class="btn ghost" data-a="edit">Edit</button>' : ''}<button class="btn ghost" data-a="print">Print</button>${(regByFile(v.file_no) || {}).phone ? `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(waLink(regByFile(v.file_no).phone, `Hello ${v.name}, your ${hosp()} invoice ${v.no} is ${money(v.total)}${bal > 0.009 ? ', balance ' + money(bal) : ' and fully paid. Thank you'}.`))}">WhatsApp</a>` : ''}${w && !v.paid && v.status !== 'Cancelled' ? '<button class="btn ghost danger" data-a="cancel">Cancel invoice</button>' : ''}</div>`, { wide: true });
  { const sb = $('.sb', s) || s; sb.insertAdjacentHTML('beforeend', '<div class="card mt" data-files></div>'); filesBox($('[data-files]', s), 'invoices', v, w, GEN_ATTACH); }
  s.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]'); if (!a) return; const k = a.dataset.a;
    if (k === 'print') printArea('Invoice ' + v.no, invoiceHtml(v));
    if (k === 'edit') editDoc(INVOICES, v);
    if (k === 'cancel') confirmBox('Cancel this invoice? It stays on record, marked cancelled.', 'Cancel invoice', () => { APP.save('invoices', { ...v, status: 'Cancelled' }); closeSheet(); });
    if (k === 'pay') formSheet('Record payment · ' + v.no, [{ k: 'date', label: 'Date', type: 'date', def: today(), half: true }, { k: 'method', label: 'Paid by', type: 'select', opts: PAY_METHODS, def: 'Cash', half: true }, { k: 'amount', label: 'Amount (US$)', type: 'money', def: bal, req: true, half: true, show: (d) => !isZig(d.method) }, ...zigFields(), { k: 'ref', label: 'Receipt / reference', half: true }], {}, (p) => {
      zigPrep(p);
      if (num(p.amount) <= 0) throw new Error('Enter the amount.');
      const pays = [...(v.payments || []), { ...p, amount: num(p.amount), by: APP.me.name }];
      const nv = APP.save('invoices', INVOICES.prep({ ...v, payments: pays }));
      // automation: money received at the desk goes straight into the cash book as a receipt
      if (p.method !== 'Medical aid' && APP.can('cash', true)) APP.save('cash', { date: p.date, kind: 'Income', category: 'Patient invoice', method: p.method, amount: num(p.amount), ...(isZig(p.method) ? { zig: p.zig, rate: p.rate } : {}), ref: p.ref || v.no, payee: v.name, description: 'Payment on ' + v.no });
      toast(nv.status === 'Paid' ? 'Paid in full' : 'Payment recorded'); closeSheet(); setTimeout(() => invoiceView(nv), 50);
    });
  });
}

/* ---------------- duty rosters ---------------- */
function rosterPage(el) {
  const st = PS('roster', { wk: addDays(today(), -((new Date().getDay() + 6) % 7)), dept: deptBound() ? APP.me.dept : '' }), w = APP.can('rosters', true);
  const days = Array.from({ length: 7 }, (_, i) => addDays(st.wk, i));
  const emps = APP.all('employees').filter((e) => e.active !== false && (!st.dept || e.dept === st.dept)).sort((a, b) => String(a.dept || '').localeCompare(String(b.dept || '')) || String(a.name).localeCompare(String(b.name)));
  const cell = (e, d) => (APP.get('rosters', 'r_' + e.id + '_' + d) || {}).shift || '';
  const tone = { Day: 'info', Night: 'nt', Off: '', Leave: 'warn', 'On call': 'ok' };
  const counts = days.map((d) => ['Day', 'Night'].map((s) => emps.filter((e) => cell(e, d) === s).length));
  el.innerHTML = `<div class="bar"><button class="btn ghost sm" id="rP">‹ Week</button><b>${fdate(st.wk)} – ${fdate(days[6])}</b><button class="btn ghost sm" id="rN">Week ›</button><select id="rD"><option value="">All departments</option>${LOOK.dept().map((d) => `<option ${st.dept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select><span class="sp"></span>${w ? '<button class="btn ghost sm" id="rC">Copy last week</button>' : ''}<button class="btn ghost sm" id="rPr">Print</button></div>
    ${w ? '<p class="muted sm">Tap a box to change the shift: Day → Night → Off → Leave → On call → blank.</p>' : ''}
    <div class="card tw" id="rG"><table class="roster"><thead><tr><th>Staff</th>${days.map((d) => `<th class="${d === today() ? 'today' : ''}">${new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' })}<br><span class="muted sm">${d.slice(8)}/${d.slice(5, 7)}</span></th>`).join('')}</tr></thead><tbody>
    ${emps.map((e) => `<tr><td><b>${esc(e.name)}</b><br><span class="muted sm">${esc([e.position, e.dept].filter(Boolean).join(' · '))}</span></td>${days.map((d) => { const s = cell(e, d); return `<td class="rc ${w ? 'clk' : ''}" data-e="${e.id}" data-d="${d}">${s ? pill(s, tone[s]) : '<span class="muted">·</span>'}</td>`; }).join('')}</tr>`).join('') || `<tr><td colspan="8" class="empty">No employees${st.dept ? ' in ' + esc(st.dept) : ''}. Add them under Employees with their department.</td></tr>`}
    <tr class="tot"><td>On duty (day / night)</td>${counts.map((c) => `<td>${c[0]} / ${c[1]}</td>`).join('')}</tr></tbody></table></div>`;
  const set = (k, v) => { st[k] = v; rerender(); };
  $('#rP').onclick = () => set('wk', addDays(st.wk, -7)); $('#rN').onclick = () => set('wk', addDays(st.wk, 7)); $('#rD').onchange = (e) => set('dept', e.target.value);
  $('#rPr').onclick = () => printArea('Duty roster ' + fdate(st.wk) + (st.dept ? ' · ' + st.dept : ''), $('#rG').innerHTML);
  if ($('#rC')) $('#rC').onclick = () => confirmBox('Copy last week’s shifts into this week? Shifts already set this week are kept.', 'Copy', () => { let n = 0; APP.bulk(() => emps.forEach((e) => days.forEach((d) => { const prev = APP.get('rosters', 'r_' + e.id + '_' + addDays(d, -7)); if (prev && prev.shift && !cell(e, d)) { APP.save('rosters', { id: 'r_' + e.id + '_' + d, emp: e.id, date: d, shift: prev.shift, dept: e.dept }); n++; } }))); toast(n + ' shifts copied'); });
  if (w) el.querySelectorAll('.rc').forEach((c) => (c.onclick = () => { const e = APP.get('employees', c.dataset.e), d = c.dataset.d, cur = cell(e, d), nx = SHIFTS[(SHIFTS.indexOf(cur) + 1) % SHIFTS.length], id = 'r_' + e.id + '_' + d; if (nx) APP.save('rosters', { id, emp: e.id, date: d, shift: nx, dept: e.dept }); else APP.del('rosters', id); }));
}

/* ---------------- messages ---------------- */
const readKey = () => 'cp_read_' + APP.me.id;
const readSet = () => { try { return new Set(JSON.parse(localStorage.getItem(readKey()) || '[]')); } catch (e) { return new Set(); } };
const markRead = (ids) => { const s = readSet(); ids.forEach((i) => s.add(i)); try { localStorage.setItem(readKey(), JSON.stringify([...s].slice(-3000))); } catch (e) {} };
const toLabel = (t) => { t = String(t || ''); if (t === 'all') return 'Everyone'; if (t === 'patients') return 'Patients inbox'; if (t.startsWith('role:')) return APP.roles[t.slice(5)] || t.slice(5); if (t.startsWith('dept:')) return t.slice(5); if (t.startsWith('patient:')) return 'Patient ' + t.slice(8); if (t.startsWith('user:')) return 'You'; return t; };
const inboxFor = () => APP.all('messages').filter((m) => m.by !== APP.me.id);
const unreadCount = () => { if (!APP.can('messages')) return 0; const r = readSet(); return inboxFor().filter((m) => !r.has(m.id)).length; };
function composeMsg(pre) {
  const targets = [['all', 'Everyone'], ...Object.entries(APP.roles).map(([k, v]) => ['role:' + k, 'All ' + v]), ...LOOK.dept().map((d) => ['dept:' + d, 'Department: ' + d]), ...(pre && pre.to && !['all'].includes(pre.to) && !pre.to.startsWith('role:') && !pre.to.startsWith('dept:') ? [[pre.to, pre.toName || toLabel(pre.to)]] : [])];
  formSheet(pre && pre.subject ? 'Reply' : 'New message', [{ k: 'to', label: 'To', type: 'select', opts: targets, req: true }, { k: 'subject', label: 'Subject', req: true }, { k: 'body', label: 'Message', type: 'textarea', rows: 5, req: true }, { k: 'urgent', label: 'Urgent', type: 'check' }], pre || { to: 'all' }, (d) => { APP.save('messages', { ...d, from_name: APP.me.name, thread: (pre && pre.thread) || 'm' + uid6() }); toast('Message sent'); });
}
function messagesPage(el) {
  const st = PS('msgs', { tab: 'Inbox' }), r = readSet(), INB = ['admin', 'nic', 'records', 'reception'].includes(APP.me.role);
  const all = APP.all('messages').sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const isPat = (m) => m.to === 'patients' || String(m.to || '').startsWith('patient:') || String(m.by || '').startsWith('patient:');
  const lists = { Inbox: all.filter((m) => m.by !== APP.me.id && !isPat(m)), Sent: all.filter((m) => m.by === APP.me.id && !isPat(m)), ...(INB ? { Patients: all.filter(isPat) } : {}) };
  const list = lists[st.tab] || lists.Inbox;
  el.innerHTML = `<div class="bar">${Object.keys(lists).map((t) => `<button class="btn sm ${st.tab === t ? '' : 'ghost'}" data-tab="${t}">${t}${t === 'Inbox' ? ` (${lists.Inbox.filter((m) => !r.has(m.id)).length})` : t === 'Patients' ? ` (${lists.Patients.filter((m) => !r.has(m.id) && String(m.by || '').startsWith('patient:')).length})` : ''}</button>`).join('')}<span class="sp"></span>${APP.can('messages', true) ? '<button class="btn" id="mNew">+ New message</button>' : ''}</div>
    <div class="card">${list.length ? list.map((m) => `<div class="msg ${!r.has(m.id) && m.by !== APP.me.id ? 'unread' : ''}" data-id="${m.id}"><div class="msg-h"><b>${esc(String(m.by || '').startsWith('patient:') ? m.from_name + ' (patient ' + String(m.by).slice(8) + ')' : m.from_name || m.by_name || '')}</b> <span class="muted sm">→ ${esc(toLabel(m.to))} · ${fdate(m.at)} ${ftime(m.at)}</span>${m.urgent ? ' ' + pill('Urgent', 'bad') : ''}</div><div class="msg-s">${esc(m.subject || '')}</div><div class="muted sm msg-p">${esc(String(m.body || '').slice(0, 160))}</div></div>`).join('') : '<div class="empty">No messages.</div>'}</div>`;
  el.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { st.tab = b.dataset.tab; rerender(); }));
  if ($('#mNew')) $('#mNew').onclick = () => composeMsg(null);
  el.querySelectorAll('.msg').forEach((x) => (x.onclick = () => {
    const m = APP.get('messages', x.dataset.id); markRead([m.id]); badges();
    const fromPatient = String(m.by || '').startsWith('patient:'), replyTo = fromPatient ? m.by : 'user:' + m.by;
    const s = sheet(m.subject || 'Message', `<p class="muted sm">From <b>${esc(m.from_name || m.by_name || '')}</b> to ${esc(toLabel(m.to))} · ${fdate(m.at)} ${ftime(m.at)}</p><div style="white-space:pre-wrap">${esc(m.body)}</div>${m.by !== APP.me.id && APP.can('messages', true) ? '<div class="row gap mt"><button class="btn" id="mRe">Reply</button></div>' : ''}`);
    if ($('#mRe', s)) $('#mRe', s).onclick = () => { closeSheet(); composeMsg({ to: replyTo, toName: m.from_name, subject: /^re:/i.test(m.subject || '') ? m.subject : 'Re: ' + (m.subject || ''), thread: m.thread }); };
    rerender();
  }));
}

/* ---------------- approvals ---------------- */
function requestApproval(x) { APP.save('approvals', { type: x.type, amount: num(x.amount), reason: x.reason, link: x.link || null, status: 'pending', requested_by: APP.me.name, date: today() }); toast('Sent to the administrator for approval'); }
function decideApproval(a, ok, note) {
  APP.save('approvals', { ...a, status: ok ? 'approved' : 'rejected', decided_by: APP.me.name, decided_at: new Date().toISOString(), decision_note: note || '' });
  const l = a.link; if (!l) return;
  const d = APP.get(l.col, l.id); if (!d) return;
  if (l.col === 'invoices') { const nd = ok ? { ...d, discount_ok: true, status: 'Unpaid' } : { ...d, discount: 0, discount_ok: false, status: 'Unpaid' }; APP.save('invoices', INVOICES.prep(nd)); }
  if (l.col === 'cash') APP.save('cash', { ...d, pending_approval: false, approved_by: ok ? APP.me.name : d.approved_by, approval: ok ? 'approved' : 'rejected' });
}
function approvalsPage(el) {
  const st = PS('appr', { tab: 'pending' }), adm = APP.me.role === 'admin';
  const all = APP.all('approvals').sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))), list = all.filter((a) => (st.tab === 'pending' ? a.status === 'pending' : a.status !== 'pending'));
  el.innerHTML = `<div class="bar"><button class="btn sm ${st.tab === 'pending' ? '' : 'ghost'}" data-tab="pending">Waiting (${all.filter((a) => a.status === 'pending').length})</button><button class="btn sm ${st.tab === 'done' ? '' : 'ghost'}" data-tab="done">Decided</button><span class="sp"></span>${APP.can('approvals', true) ? '<button class="btn" id="apNew">+ Ask for approval</button>' : ''}</div>
    <div class="note">${adm ? 'You approve or reject requests here. Every decision is recorded with your name and the time.' : 'Requests go to the administrator. Large payments and big invoice discounts are sent here automatically.'}</div>
    <div class="card">${table([{ h: 'Date', f: (a) => fdate(a.date || a.at) }, { h: 'Request', f: (a) => `<b>${esc(a.type)}</b><br><span class="sm">${esc(a.reason || '')}</span>` }, { h: 'Amount', num: true, f: (a) => (a.amount ? money(a.amount) : '') }, { h: 'Asked by', f: (a) => esc(a.requested_by || a.by_name || '') }, { h: 'Status', f: (a) => pill(a.status === 'pending' ? 'Waiting' : a.status === 'approved' ? 'Approved' : 'Rejected', a.status === 'pending' ? 'warn' : a.status === 'approved' ? 'ok' : 'bad') + (a.decided_by ? `<br><span class="muted sm">${esc(a.decided_by)} · ${fdate(a.decided_at)}${a.decision_note ? ' · ' + esc(a.decision_note) : ''}</span>` : '') }, { h: '', f: (a) => (adm && a.status === 'pending' ? `<div class="row gap"><button class="btn sm" data-ok="${a.id}">Approve</button><button class="btn sm ghost danger" data-no="${a.id}">Reject</button></div>` : '') }], list, { empty: st.tab === 'pending' ? 'Nothing waiting for approval.' : 'No decisions yet.' })}</div>`;
  el.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { st.tab = b.dataset.tab; rerender(); }));
  if ($('#apNew')) $('#apNew').onclick = () => formSheet('Ask for approval', [{ k: 'type', label: 'What for', type: 'select', opts: ['Payment', 'Purchase', 'Invoice discount', 'Write-off', 'Refund', 'Leave', 'Other'], half: true }, { k: 'amount', label: 'Amount (if any)', type: 'money', half: true }, { k: 'reason', label: 'Details', type: 'textarea', rows: 3, req: true }], {}, (d) => requestApproval(d));
  el.onclick = (e) => { const ok = e.target.closest('[data-ok]'), no = e.target.closest('[data-no]'); if (ok) { decideApproval(APP.get('approvals', ok.dataset.ok), true); toast('Approved'); } if (no) formSheet('Reject request', [{ k: 'note', label: 'Reason (the person sees this)', req: true }], {}, (d) => { decideApproval(APP.get('approvals', no.dataset.no), false, d.note); toast('Rejected'); }); };
}
// cash book: payments at or over the limit by anyone but the administrator wait for approval
const approvalLimit = () => num(APP.settings().approval_limit) || 500;
if (typeof PAYMENT !== 'undefined') {
  const prep0 = PAYMENT.prep;
  PAYMENT.prep = (d) => { const o = prep0 ? prep0(d) : d; if (APP.me.role !== 'admin' && num(o.amount) >= approvalLimit() && !o.approved_by && !(d.id && APP.get('cash', d.id) && APP.get('cash', d.id).approval)) { o.id = o.id || 'c' + uid6(); o.pending_approval = true; setTimeout(() => requestApproval({ type: 'Payment', amount: num(o.amount), reason: `${o.category}: ${o.payee || ''} ${o.ref ? '(' + o.ref + ')' : ''}`, link: { col: 'cash', id: o.id } }), 50); } return o; };
}

/* ---------------- notification bell ---------------- */
function notes() {
  const N = [];
  if (APP.can('messages')) { const u = unreadCount(); if (u) N.push({ tone: 'info', text: `${u} unread message${u > 1 ? 's' : ''}`, k: 'messages' }); }
  if (APP.me.role === 'admin' && APP.can('approvals')) { const p = APP.all('approvals').filter((a) => a.status === 'pending').length; if (p) N.push({ tone: 'warn', text: `${p} request${p > 1 ? 's' : ''} waiting for your approval`, k: 'approvals' }); }
  if (APP.can('approvals')) APP.all('approvals').filter((a) => a.by === APP.me.id && a.status !== 'pending' && a.decided_at > addDays(today(), -3)).forEach((a) => N.push({ tone: a.status === 'approved' ? 'ok' : 'bad', text: `${a.type} ${a.status} by ${a.decided_by}${a.decision_note ? ': ' + a.decision_note : ''}`, k: 'approvals' }));
  if (APP.can('appts')) { const r = APP.all('appts').filter((a) => a.status === 'Requested').length, t = APP.all('appts').filter((a) => a.date === today() && !['Cancelled'].includes(a.status)).length; if (r) N.push({ tone: 'warn', text: `${r} appointment request${r > 1 ? 's' : ''} from patients`, k: 'appts' }); if (t) N.push({ tone: 'info', text: `${t} appointment${t > 1 ? 's' : ''} today`, k: 'appts' }); }
  if (APP.sub && APP.me.role === 'admin' && APP.sub.invoice && APP.sub.invoice.due < today()) N.push({ tone: 'bad', text: `CarePoint subscription invoice ${APP.sub.invoice.no} is overdue`, k: 'dashboard' });
  try { alertsList().forEach((a) => N.push({ tone: a.tone === 'bad' ? 'bad' : 'warn', text: a.text, k: a.k })); } catch (e) {}
  return N;
}
function bellPanel() {
  const N = notes(), s = sheet('Notifications', N.length ? `<div class="notes">${N.slice(0, 40).map((n, i) => `<a href="#/${esc(n.k || 'dashboard')}" class="note-i" data-i="${i}"><span class="dot ${n.tone}"></span><span>${esc(n.text)}</span></a>`).join('')}</div>` : '<div class="empty">You’re all caught up.</div>');
  s.addEventListener('click', (e) => { if (e.target.closest('a.note-i')) closeSheet(); });
}

/* ---------------- daily summary ---------------- */
function dailyPage(el) {
  const st = PS('daily', { date: today() }), d = st.date, on = (c, f) => (APP.can(c) ? APP.all(c).filter((x) => x.date === d && (!f || f(x))) : []);
  const pats = on('patients'), ap = on('appts'), births = on('births'), cash = on('cash'), petty = on('petty'), claims = on('claims'), inv = on('invoices'), reps = APP.can('repairs') ? APP.all('repairs').filter((r) => r.reported === d) : [];
  const cin = sum(cash.filter((c) => c.kind === 'Income'), 'amount'), cout = sum(cash.filter((c) => c.kind === 'Expense' && !/^Bank deposit|Transfer to petty/.test(c.category || '')), 'amount') + sum(petty, 'amount');
  const byDept = Object.entries(groupBy(pats, 'dept')).map(([k, a]) => [k || 'Not set', a.length]).sort((a, b) => b[1] - a[1]);
  const lines = [`${hosp()} · daily summary ${fdate(d)}`, `Patients seen: ${pats.length}${byDept.length ? ' (' + byDept.map(([k, n]) => k + ' ' + n).join(', ') + ')' : ''}`, APP.can('appts') ? `Appointments: ${ap.length} booked, ${ap.filter((a) => a.status === 'Done').length} done, ${ap.filter((a) => a.status === 'No-show').length} no-shows` : '', APP.can('births') ? `Deliveries: ${births.length}` : '', `Admitted: ${pats.filter((p) => p.outcome === 'Admitted').length} · Deaths: ${pats.filter((p) => p.outcome === 'Died').length}`, APP.can('cash') ? `Money in: ${money(cin)} · Money out: ${money(cout)}` : '', APP.can('claims') ? `Claims: ${claims.length} (${money(sum(claims, 'amount'))}), ${claims.filter((c) => c.error).length} with errors` : '', APP.can('invoices') ? `Invoices: ${inv.length} (${money(sum(inv, 'total'))})` : '', APP.can('repairs') ? `Faults reported: ${reps.length}` : ''].filter(Boolean);
  el.innerHTML = `<div class="bar"><input type="date" id="dD" value="${d}"><span class="sp"></span><button class="btn ghost" id="dPr">Print / PDF</button><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}">Share on WhatsApp</a></div>
    <div id="dBody">${stats([[pats.length, 'patients seen'], APP.can('appts') && [ap.filter((a) => a.status === 'Done').length + ' / ' + ap.length, 'appointments done'], APP.can('births') && [births.length, 'deliveries'], [pats.filter((p) => p.outcome === 'Died').length, 'deaths', pats.some((p) => p.outcome === 'Died') ? 'alert' : ''], APP.can('cash') && [money(cin), 'money in'], APP.can('cash') && [money(cout), 'money out']])}
    <div class="grid2"><div class="card"><h3>Patients by department</h3>${barChart(byDept, { title: 'Patients' })}</div><div class="card"><h3>Summary</h3><ul class="list">${lines.slice(1).map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div></div></div>`;
  $('#dD').onchange = (e) => { st.date = e.target.value || today(); rerender(); };
  $('#dPr').onclick = () => printArea('Daily summary ' + fdate(d), $('#dBody').innerHTML);
}

/* ---------------- insights (phase 8): unusual payments and expected patients ---------------- */
function unusualPayments(cash, petty) {
  const out = [], pays = [...cash.filter((c) => c.kind === 'Expense' && !/^Bank deposit|Transfer to petty/.test(c.category || '')).map((c) => ({ ...c, src: 'Cash book' })), ...petty.map((p) => ({ ...p, src: 'Petty cash', payee: p.payee || p.description }))];
  const byCat = groupBy(pays, (p) => p.src + '|' + (p.category || ''));
  Object.values(byCat).forEach((a) => { if (a.length < 5) return; const v = a.map((p) => num(p.amount)), m = v.reduce((s, x) => s + x, 0) / v.length, sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length); a.forEach((p) => { if (sd > 0 && num(p.amount) > m + 3 * sd && num(p.amount) > 2 * m) out.push({ p, why: `Much bigger than usual for ${p.category} (usually about ${money(m)})` }); }); });
  pays.forEach((p, i) => pays.slice(i + 1).forEach((q) => { if (p.payee && q.payee && String(p.payee).toLowerCase() === String(q.payee).toLowerCase() && Math.abs(num(p.amount) - num(q.amount)) < 0.01 && Math.abs(Date.parse(p.date) - Date.parse(q.date)) <= 3 * 864e5 && p.id !== q.id) out.push({ p: q, why: `Same amount to ${q.payee} as on ${fdate(p.date)}: possible double payment` }); }));
  pays.filter((p) => num(p.amount) >= approvalLimit() && !p.approved_by && p.src === 'Cash book').forEach((p) => out.push({ p, why: 'Large payment with no approver' }));
  return out.sort((a, b) => String(b.p.date).localeCompare(String(a.p.date)));
}
function forecastPatients(pats, days) {
  // average of the same weekday over the last 8 weeks, so Mondays are compared with Mondays
  const t = today(), wd = Array.from({ length: 7 }, () => []);
  for (let k = 1; k <= 56; k++) { const d = addDays(t, -k); wd[new Date(d + 'T12:00:00').getDay()].push(pats.filter((p) => p.date === d).length); }
  const avg = wd.map((a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0));
  return Array.from({ length: days }, (_, i) => { const d = addDays(t, i + 1); return [d, Math.round(avg[new Date(d + 'T12:00:00').getDay()] * 10) / 10]; });
}
function insightsPage(el) {
  const since = addDays(today(), -120), cash = APP.can('cash') ? APP.all('cash').filter((c) => c.date >= since) : [], petty = APP.can('petty') ? APP.all('petty').filter((c) => c.date >= since) : [];
  const flags = unusualPayments(cash, petty), fc = APP.can('patients') ? forecastPatients(APP.all('patients'), 14) : [];
  el.innerHTML = `<div class="note">Worked out from your own records. These are pointers to check, not accusations, and nothing is changed automatically.</div>
    ${APP.can('cash') ? `<div class="card"><h3>Payments worth a second look (last 4 months)</h3>${table([{ h: 'Date', f: (x) => fdate(x.p.date) }, { h: 'Where', f: (x) => esc(x.p.src) }, { h: 'Paid to', f: (x) => `<b>${esc(x.p.payee || '')}</b><br><span class="muted sm">${esc(x.p.category || '')}</span>` }, { h: 'Amount', num: true, f: (x) => money(x.p.amount) }, { h: 'Why', f: (x) => esc(x.why) }], flags, { empty: 'Nothing unusual found. ✓' })}</div>` : ''}
    ${fc.length ? `<div class="card"><h3>Expected patients, next 14 days</h3>${barChart(fc.map(([d, n]) => [new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }), n]), { title: 'Expected patients' })}<p class="muted sm">Based on the average for each weekday over the last 8 weeks. Use it to plan staff rosters and stock.</p></div>` : ''}`;
}

/* ---------------- integrations (phase 8): read-only keys for other systems ---------------- */
async function integrationsPage(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  let K; try { K = await api('apikeys'); } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)} Integrations can only be managed while online.</div>`; return; }
  const base = location.origin + '/api/v1/records';
  el.innerHTML = `<div class="note">Connect accounting software, a laboratory system or a data warehouse. Each key can only <b>read</b> the record types you tick, and you can switch it off at any time. CarePoint never accepts changes through a key.</div>
    <div class="bar"><span class="sp"></span><button class="btn" id="kNew">+ New key</button></div>
    <div class="card">${table([{ h: 'Name', f: (k) => `<b>${esc(k.name)}</b><br><span class="muted sm">made by ${esc(k.by)} · ${fdate(k.created)}</span>` }, { h: 'Can read', f: (k) => esc((k.cols || []).map((c) => COLNAMES[c] || c).join(', ')) }, { h: 'Last used', f: (k) => (k.last_used ? fdate(k.last_used) + ' ' + ftime(k.last_used) + ` <span class="muted sm">(${k.uses})</span>` : '<span class="muted">never</span>') }, { h: '', f: (k) => `<button class="btn sm ghost danger" data-rv="${esc(k.id)}">Switch off</button>` }], K.keys, { empty: 'No keys yet.' })}</div>
    <div class="card"><h3>For the developer of the other system</h3><p class="sm">Read records page by page, newest changes last. Keep the <code>next</code> number and send it as <code>since</code> next time to get only what changed.</p><pre class="code">GET ${esc(base)}?type=invoices&since=0
Authorization: Bearer cpk_…
X-CP-H: ${esc(HCODE)}</pre><p class="muted sm">Types: ${esc(K.cols.join(', '))}. Up to 1,000 records per page (<code>limit</code>).</p></div>`;
  $('#kNew').onclick = () => formSheet('New integration key', [{ k: 'name', label: 'What will use it', req: true, ph: 'for example: Accounting software' }, { k: 'cols', label: 'It may read', type: 'multi', opts: K.cols.map((c) => [c, COLNAMES[c] || c]) }], {}, async (d) => {
    const r = await api('apikeys', { name: d.name, cols: d.cols }); usersafe(r.key); integrationsPage(el);
  });
  const usersafe = (key) => { const s = sheet('Copy this key now', `<p>It is shown only once. Give it to the developer through a private channel.</p><div class="secret"><b class="mono" style="word-break:break-all">${esc(key)}</b></div><button class="btn" id="kc">Copy key</button>`); $('#kc', s).onclick = async () => { try { await navigator.clipboard.writeText(key); toast('Copied'); } catch (e) { toast('Select and copy the key'); } }; };
  el.onclick = (e) => { const b = e.target.closest('[data-rv]'); if (b) confirmBox('Switch off this key? The other system stops getting data straight away.', 'Switch off', async () => { try { await api('apikeys', { action: 'revoke', id: b.dataset.rv }); toast('Key switched off'); integrationsPage(el); } catch (x) { toast(x.message, true); } }); };
}
