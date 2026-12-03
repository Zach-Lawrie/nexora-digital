/* CarePoint Admin: two-sided cash book and petty cash book.
   Money in: day and night shift sales (USD cash, Swipe Nostro, Swipe ZiG, EcoCash USD, EcoCash ZiG), theatre, medical aid payments.
   Money out: big payments to suppliers and theatre staff, banking of day and night sales, transfers to petty cash.
   Cash on hand counts cash-method entries only; swipe, EcoCash and bank transfers go straight through the bank. */
'use strict';
const SALES = { Day: 'Day shift sales', Night: 'Night shift sales' };
const DEPOSIT = { Day: 'Bank deposit – day sales', Night: 'Bank deposit – night sales' };
const PETTY_T = 'Transfer to petty cash';
const PROS = ['Theatre nurse', 'Anaesthetist', 'Surgeon'];
const PAY_TYPES = ['Drugs & sundries order', 'Stationery order', 'Starlink / internet', 'Bulk fuel', "Patients' groceries (bulk)", 'Staff groceries (bulk)', 'Equipment & repairs (e.g. autoclave)', 'Theatre nurse', 'Anaesthetist', 'Surgeon', 'Utilities (ZESA, water)', 'Salaries / wages', 'Rent', 'Bank charges', 'Other payment'];
const REC_TYPES = ['Day shift sales', 'Night shift sales', 'Theatre', 'Medical aid payment', 'Kiosk', 'Other receipt'];
const METHODS = PAY_M;
const BANKS = ['CBZ', 'Stanbic', 'FBC', 'Steward Bank', 'NMB', 'ZB Bank', 'CABS', 'Ecobank', 'First Capital', 'BancABC'];
const PETTY_CATS = ['Transport / kombi fares', 'Refreshments', 'Cleaning materials', 'Small repairs', 'Stationery (small)', 'Airtime / data', 'Postage & courier', 'Staff welfare', 'Other'];
const isCashM = (c) => (c.method || 'Cash') === 'Cash';
const isSales = (c) => c.category === SALES.Day || c.category === SALES.Night;
const isDeposit = (c) => c.category === DEPOSIT.Day || c.category === DEPOSIT.Night;
const shiftOf = (c) => (c.category === SALES.Night || c.category === DEPOSIT.Night ? 'Night' : 'Day');
const payees = () => [...new Set([...APP.all('suppliers').map((s) => s.name), ...APP.all('cash').filter((c) => c.kind === 'Expense' && !isDeposit(c) && c.category !== PETTY_T).map((c) => c.payee)].filter(Boolean))].sort();
const cashOnHand = (upto) => sum(APP.all('cash').filter((c) => isCashM(c) && (!upto || c.date <= upto)), (c) => (c.kind === 'Income' ? 1 : -1) * num(c.amount));
const methodName = (m, d) => methodLabel(m, d);
const attachDocs = { label: 'Attach invoice, receipt or slip (photo or PDF)', heading: 'Invoices, receipts and slips', button: 'Attach a photo or PDF', help: 'Keeps the paper proof with the entry.' };
const filesCard = () => '<div class="card mt" data-files></div>';

/* ---------- banking: were the cash sales of each shift taken to the bank? ---------- */
function cashSales(date, shift) { return sum(APP.all('cash').filter((c) => c.date === date && c.category === SALES[shift] && isCashM(c)), 'amount'); }
function banked(date, shift) { return sum(APP.all('cash').filter((c) => c.category === DEPOSIT[shift] && (c.for_date || c.date) === date), 'amount'); }
function bankingRows(from, to) {
  const dates = [...new Set(APP.all('cash').filter((c) => isSales(c) && isCashM(c) && (!from || c.date >= from) && (!to || c.date <= to)).map((c) => c.date))].sort().reverse();
  return dates.map((d) => { const r = { date: d, dS: cashSales(d, 'Day'), dB: banked(d, 'Day'), nS: cashSales(d, 'Night'), nB: banked(d, 'Night') }; r.left = Math.max(0, r.dS - r.dB) + Math.max(0, r.nS - r.nB); return r; });
}
function unbankedList() {
  const out = []; bankingRows().forEach((r) => ['Day', 'Night'].forEach((s) => { const left = (s === 'Day' ? r.dS - r.dB : r.nS - r.nB); if (left > 0.009) out.push({ date: r.date, shift: s, left }); }));
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.shift === 'Day' ? -1 : 1));
}

/* ---------- forms ---------- */
// the five ways shift sales come in; ZiG ones are entered in ZiG and recorded at their US$ value
const SALE_M = [['Cash', 'cash', 'cash (USD)'], ['Swipe USD', 'swipe_usd', 'Swipe Nostro (USD)'], ['Swipe ZiG', 'swipe_zig', 'Swipe ZiG (ZiG)'], ['EcoCash', 'eco', 'EcoCash USD'], ['EcoCash ZiG', 'eco_zig', 'EcoCash ZiG (ZiG)']];
function salesForm(date) {
  const d0 = date || today();
  const cur = (s, m) => APP.all('cash').find((c) => c.date === d0 && c.category === SALES[s] && (c.method || 'Cash') === m);
  // swipes saved before the currencies were split were in US$, so they count as Swipe Nostro
  const v = (s, m) => { if (isZig(m)) return cur(s, m) ? num(cur(s, m).zig) : ''; const a = cur(s, m), l = m === 'Swipe USD' ? cur(s, 'Swipe') : null; return a || l ? num((a || {}).amount) + num((l || {}).amount) : ''; };
  const any = ['Cash', 'Swipe USD', 'Swipe ZiG', 'Swipe', 'EcoCash', 'EcoCash ZiG'].map((m) => cur('Day', m) || cur('Night', m)).find(Boolean);
  const rate0 = num(['Swipe ZiG', 'EcoCash ZiG'].map((m) => (cur('Day', m) || cur('Night', m) || {}).rate).find((r) => num(r) > 0)) || lastZigRate();
  const shift = (S, s) => [...SALE_M.map(([M, k, t]) => ({ k: s + '_' + k, label: `${S} shift: ${t}`, type: 'money', def: v(S, M), half: true })), { k: s + '_by', label: S + ' shift cashier', half: true, def: (cur(S, 'Cash') || {}).payee_name || '' }];
  formSheet('Day and night shift sales', [
    { k: 'date', label: 'Date of the sales', type: 'date', def: d0, req: true, half: true }, { k: 'ref', label: 'Receipt numbers (from – to)', half: true, def: any ? any.ref || '' : '', help: 'For example 5401 – 5488' },
    ...shift('Day', 'day'), ...shift('Night', 'night'),
    { k: 'zig_rate', label: 'ZiG rate (ZiG per US$1)', type: 'number', def: rate0, half: true, help: 'Used to work out the US$ value of ZiG swipes and ZiG EcoCash.' },
    { k: 'note', label: 'Note', type: 'textarea', rows: 2 },
  ], {}, (x) => {
    const rate = num(x.zig_rate), zigIn = ['day', 'night'].reduce((a, s) => a + num(x[s + '_swipe_zig']) + num(x[s + '_eco_zig']), 0);
    if (zigIn > 0 && !(rate > 0)) throw new Error('Enter the ZiG rate so the ZiG payments can be recorded in US$.');
    const amtOf = (s, M, k) => (isZig(M) ? (num(x[s + '_' + k]) > 0 ? r2(num(x[s + '_' + k]) / rate) : 0) : num(x[s + '_' + k]));
    const total = ['day', 'night'].reduce((a, s) => a + SALE_M.reduce((t, [M, k]) => t + amtOf(s, M, k), 0), 0);
    if (!total && !APP.all('cash').some((c) => c.date === x.date && isSales(c))) throw new Error('Enter at least one amount.');
    [['Day', 'day'], ['Night', 'night']].forEach(([S, s]) => {
      const legacy = APP.all('cash').find((c) => c.date === x.date && c.category === SALES[S] && c.method === 'Swipe');
      SALE_M.forEach(([M, k]) => {
        const amt = amtOf(s, M, k), old = APP.all('cash').find((c) => c.date === x.date && c.category === SALES[S] && (c.method || 'Cash') === M) || (M === 'Swipe USD' ? legacy : null);
        if (amt > 0) { const d = { ...(old || {}), date: x.date, kind: 'Income', category: SALES[S], method: M, amount: amt, ref: x.ref, payee: S + ' shift', payee_name: x[s + '_by'], description: x.note }; if (isZig(M)) { d.zig = r2(x[s + '_' + k]); d.rate = rate; } else { delete d.zig; delete d.rate; } APP.save('cash', d); }
        else if (old) APP.del('cash', old.id);
      });
      if (legacy && APP.all('cash').some((c) => c.id === legacy.id && c.method === 'Swipe')) APP.del('cash', legacy.id);
    });
    toast(`Sales saved for ${fdate(x.date)}: ${money(total)}`);
  }, { extra: '<p class="muted sm full">If sales for this date were already entered, these amounts replace them. Swipes and EcoCash go straight to the bank, so only USD cash needs banking. ZiG payments are entered in ZiG and recorded in the book at their US$ value.</p>' });
}
const PAYMENT = {
  key: 'cash', col: 'cash', title: 'Cash book', one: 'payment', dateKey: 'date',
  defaults: () => ({ date: today(), kind: 'Expense', method: 'Cash', approved_by: '' }),
  fields: () => [
    { k: 'date', label: 'Date paid', type: 'date', req: true, half: true }, { k: 'category', label: 'What was it for', type: 'select', opts: PAY_TYPES, req: true, half: true },
    { k: 'payee', label: 'Paid to (company or person)', type: 'datalist', opts: payees, req: true, half: true, help: 'For example the pharmaceutical company, Starlink, the surgeon’s name' }, { k: 'method', label: 'Paid by', type: 'select', opts: METHODS, half: true },
    { k: 'amount', label: 'Amount (US$)', type: 'money', req: true, half: true, show: (d) => !isZig(d.method) }, ...zigFields(), { k: 'ref', label: 'Invoice / voucher no.', half: true },
    { k: 'case', label: 'Theatre case / patient', half: true, show: (d) => PROS.includes(d.category) }, { k: 'approved_by', label: 'Approved by', half: true },
    { k: 'description', label: 'Details', type: 'textarea', rows: 2 },
  ],
  prep: (d) => zigPrep({ ...d, kind: 'Expense' }),
  titleOf: (c) => c.payee + ' · ' + c.category,
  attach: attachDocs, extra: filesCard,
};
const DEPOSITF = {
  key: 'cash', col: 'cash', title: 'Cash book', one: 'bank deposit', dateKey: 'date',
  defaults: () => { const u = unbankedList()[0]; return { date: today(), kind: 'Expense', method: 'Cash', shift: u ? u.shift : 'Day', for_date: u ? u.date : today(), amount: u ? Math.round(u.left * 100) / 100 : '' }; },
  fields: () => { const u = unbankedList(); return [
    { k: 'date', label: 'Date deposited', type: 'date', req: true, half: true }, { k: 'shift', label: 'Which sales', type: 'select', opts: [['Day', 'Day shift sales'], ['Night', 'Night shift sales']], blank: false, req: true, half: true },
    { k: 'for_date', label: 'Sales of (date)', type: 'date', req: true, half: true }, { k: 'amount', label: 'Amount deposited', type: 'money', req: true, half: true, help: u.length ? 'Not yet banked: ' + u.slice(0, 4).map((x) => `${fdate(x.date)} ${x.shift.toLowerCase()} ${money(x.left)}`).join(', ') : 'All cash sales are banked.' },
    { k: 'payee', label: 'Bank', type: 'datalist', opts: BANKS, half: true }, { k: 'ref', label: 'Deposit slip no.', half: true },
    { k: 'description', label: 'Note', type: 'textarea', rows: 2 },
  ]; },
  prep: (d) => ({ ...d, kind: 'Expense', method: 'Cash', category: DEPOSIT[d.shift || 'Day'] }),
  check: (d) => { if (!d.payee) d.payee = 'Bank'; },
  titleOf: (c) => c.category + ' · ' + fdate(c.for_date),
  attach: { ...attachDocs, label: 'Attach the deposit slip (photo or PDF)' }, extra: filesCard,
};
const TRANSFER = {
  key: 'cash', col: 'cash', title: 'Cash book', one: 'transfer to petty cash', dateKey: 'date',
  defaults: () => ({ date: today(), kind: 'Expense', method: 'Cash', approved_by: '' }),
  fields: [
    { k: 'date', label: 'Date', type: 'date', req: true, half: true }, { k: 'amount', label: 'Amount moved to petty cash', type: 'money', req: true, half: true },
    { k: 'ref', label: 'Voucher no.', half: true }, { k: 'approved_by', label: 'Approved by', half: true },
    { k: 'description', label: 'Note', type: 'textarea', rows: 2 },
  ],
  prep: (d) => ({ ...d, kind: 'Expense', method: 'Cash', category: PETTY_T, payee: 'Petty cash' }),
  titleOf: (c) => 'Transfer to petty cash · ' + fdate(c.date),
};
const RECEIPT = {
  key: 'cash', col: 'cash', title: 'Cash book', one: 'receipt', dateKey: 'date',
  defaults: () => ({ date: today(), kind: 'Income', method: 'Cash' }),
  fields: [
    { k: 'date', label: 'Date', type: 'date', req: true, half: true }, { k: 'category', label: 'Money in from', type: 'select', opts: REC_TYPES.filter((x) => !x.includes('shift')), req: true, half: true },
    { k: 'payee', label: 'Received from', half: true }, { k: 'method', label: 'Received as', type: 'select', opts: METHODS, half: true },
    { k: 'amount', label: 'Amount (US$)', type: 'money', req: true, half: true, show: (d) => !isZig(d.method) }, ...zigFields(), { k: 'ref', label: 'Receipt no.', half: true },
    { k: 'description', label: 'Details', type: 'textarea', rows: 2 },
  ],
  prep: (d) => zigPrep({ ...d, kind: 'Income' }),
  titleOf: (c) => c.category + ' · ' + (c.payee || ''),
  attach: attachDocs, extra: filesCard,
};
// cashiers record money in and bank deposits only; other entries open read-only for them
const cashierOnly = () => APP.me && APP.me.role === 'cashier';
const cashierOK = (c) => !c || c.kind === 'Income' || isDeposit(c);
function openEntry(c) {
  if (cashierOnly() && !cashierOK(c)) return viewDoc(c.category === PETTY_T ? TRANSFER : PAYMENT, c);
  if (isSales(c)) return salesForm(c.date);
  if (isDeposit(c)) return editDoc(DEPOSITF, { ...c, shift: shiftOf(c), for_date: c.for_date || c.date });
  if (c.category === PETTY_T) return editDoc(TRANSFER, c);
  return editDoc(c.kind === 'Income' ? RECEIPT : PAYMENT, c);
}

/* ---------- the cash book page ---------- */
function cashBookPage(el) {
  const st = PS('cash', { rg: 'month', q: '' });
  const all = APP.all('cash'), rows = all.filter((c) => inRange(st, c.date)).filter((c) => !st.q || [c.category, c.payee, c.ref, c.description, c.case].join(' ').toLowerCase().includes(st.q.toLowerCase()));
  const ins = rows.filter((c) => c.kind === 'Income').sort((a, b) => b.date.localeCompare(a.date)), outs = rows.filter((c) => c.kind === 'Expense').sort((a, b) => b.date.localeCompare(a.date));
  const first = rows.reduce((m, c) => (!m || c.date < m ? c.date : m), ''), opening = first ? cashOnHand(addDays(first, -1)) : cashOnHand();
  const salesCash = sum(rows.filter((c) => isSales(c) && isCashM(c)), 'amount'), salesOther = sum(rows.filter((c) => isSales(c) && !isCashM(c)), 'amount');
  const sw = (m) => rows.filter((c) => c.kind === 'Income' && (m === 'Swipe USD' ? ['Swipe USD', 'Swipe'].includes(c.method) : c.method === m));
  const swUsd = sum(sw('Swipe USD'), 'amount'), swZig = sum(sw('Swipe ZiG'), 'amount'), swZigZ = sum(sw('Swipe ZiG'), 'zig'), ecoIn = sum(sw('EcoCash'), 'amount'), ecoZig = sum(sw('EcoCash ZiG'), 'amount'), ecoZigZ = sum(sw('EcoCash ZiG'), 'zig');
  const paid = sum(outs.filter((c) => !isDeposit(c) && c.category !== PETTY_T), 'amount'), bankedP = sum(outs.filter(isDeposit), 'amount'), toPetty = sum(outs.filter((c) => c.category === PETTY_T), 'amount');
  const cashIn = sum(ins.filter(isCashM), 'amount'), cashOut = sum(outs.filter(isCashM), 'amount');
  const unb = unbankedList(), unbT = sum(unb, 'left'), chk = cashChecks(rows), w = APP.can('cash', true);
  const pro = Object.entries(groupBy(outs.filter((c) => PROS.includes(c.category)), (c) => c.payee || c.category)).map(([k, a]) => ({ who: k, role: a[0].category, n: a.length, amt: sum(a, 'amount') })).sort((a, b) => b.amt - a.amt);
  const byType = Object.entries(groupBy(outs, 'category')).map(([k, a]) => [k, sum(a, 'amount')]).sort((a, b) => b[1] - a[1]);
  const detIn = (c) => `<b>${esc(c.category)}</b>${c.payee && !isSales(c) ? ' · ' + esc(c.payee) : ''}${c.payee_name ? ` <span class="muted sm">(${esc(c.payee_name)})</span>` : ''}<br><span class="muted sm">${esc([methodName(c.method, c), c.ref].filter(Boolean).join(' · '))}</span>${c.files_n ? ' 📎' : ''}`;
  const detOut = (c) => `<b>${esc(isDeposit(c) ? `Banked ${shiftOf(c).toLowerCase()} sales of ${fdate(c.for_date || c.date)}` : c.category === PETTY_T ? 'To petty cash' : c.payee || c.category)}</b><br><span class="muted sm">${esc([isDeposit(c) ? c.payee : c.category === PETTY_T ? '' : c.category, c.case, methodName(c.method, c), c.ref].filter(Boolean).join(' · '))}</span>${c.files_n ? ' 📎' : ''}`;
  el.innerHTML = `<div class="bar"><input type="search" placeholder="Search payee, invoice, details" value="${esc(st.q)}" data-q>${rangeBar(st)}<span class="sp"></span>
      ${w ? '<button class="btn" id="cS">+ Day &amp; night sales</button>' + (cashierOnly() ? '' : '<button class="btn" id="cP">+ Payment</button>') + '<button class="btn ghost" id="cD">+ Bank deposit</button>' + (cashierOnly() ? '' : '<button class="btn ghost" id="cT">+ To petty cash</button>') + '<button class="btn ghost" id="cR">+ Other money in</button><button class="btn ghost" id="cC">Count cash</button>' : ''}
      <button class="btn ghost" id="cPr">Print / PDF</button><button class="btn ghost" id="cX">Excel</button></div>
    <div id="cbBody">
    ${stats([[money(salesCash), 'USD cash sales'], [money(swUsd), 'Swipe Nostro (USD)'], [money(swZig), `Swipe ZiG (${fzig(swZigZ)})`], [money(ecoIn), 'EcoCash USD'], [money(ecoZig), `EcoCash ZiG (${fzig(ecoZigZ)})`], [money(paid), 'payments'], [money(bankedP), 'banked'], [money(toPetty), 'to petty cash'], [money(cashOnHand()), 'cash on hand now (book)'], [money(unbT), 'sales not yet banked', unb.some((u) => u.date < addDays(today(), -1)) ? 'alert' : unbT ? 'warn' : ''], [chk.length, 'things to check', chk.length ? 'alert' : '']])}
    ${chk.length ? `<div class="card bad"><h3>Things to check</h3>${table([{ h: 'Date', f: (x) => fdate(x.c.date) }, { h: 'Problem', f: (x) => `<b>${esc(x.why)}</b>` }, { h: 'Entry', f: (x) => esc([x.c.category, x.c.payee, x.c.ref, x.c.description].filter(Boolean).join(' · ')) }, { h: 'Amount', num: true, f: (x) => money(x.c.amount) }], chk, { click: (x) => x.c.id && openEntry(x.c) })}</div>` : ''}
    <div class="grid2 book">
      <div class="card"><h3>Money in <span class="muted sm">(receipts)</span></h3>${table([{ h: 'Date', f: (c) => fdate(c.date), x: (c) => c.date }, { h: 'Details', f: detIn }, { h: 'Amount', num: true, f: (c) => money(c.amount), x: (c) => num(c.amount) }], ins, { empty: 'No money in for this period.', click: openEntry, foot: ['Total in', '', money(sum(ins, 'amount'))] })}</div>
      <div class="card"><h3>Money out <span class="muted sm">(payments, banking, petty cash)</span></h3>${table([{ h: 'Date', f: (c) => fdate(c.date), x: (c) => c.date }, { h: 'Paid to / details', f: detOut }, { h: 'Amount', num: true, f: (c) => money(c.amount), x: (c) => num(c.amount) }], outs, { empty: 'No money out for this period.', click: openEntry, foot: ['Total out', '', money(sum(outs, 'amount'))] })}</div>
    </div>
    <div class="card"><h3>Cash balance</h3>${table([{ h: '', f: (r) => r[0] }, { h: 'Amount', num: true, f: (r) => r[1] }], [['Cash on hand at the start', money(opening)], ['+ Cash received', money(cashIn)], ['− Cash paid out, banked or moved to petty cash', money(cashOut)], ['<b>= Cash on hand at the end</b>', `<b>${money(opening + cashIn - cashOut)}</b>`]])}<p class="muted sm">Swipe, EcoCash and bank-transfer entries show in the book but do not change the cash on hand, because that money goes through the bank.</p></div>
    <div class="card"><h3>Banking of sales</h3>${table([{ h: 'Sales of', f: (r) => fdate(r.date), x: (r) => r.date }, { h: 'Day cash sales', num: true, f: (r) => money(r.dS) }, { h: 'Day banked', num: true, f: (r) => money(r.dB) }, { h: 'Night cash sales', num: true, f: (r) => money(r.nS) }, { h: 'Night banked', num: true, f: (r) => money(r.nB) }, { h: 'Not yet banked', num: true, f: (r) => (r.left > 0.009 ? `<b class="bad">${money(r.left)}</b>` : '') }, { h: '', f: (r) => (r.left > 0.009 ? pill(r.dB + r.nB > 0 ? 'Part banked' : 'Not banked', r.date < addDays(today(), -1) ? 'bad' : 'warn') : pill('Banked', 'ok')) }], bankingRows(...(st.rg === 'all' ? [] : [first || today(), today()])), { empty: 'No cash sales in this period.', click: (r) => w && r.left > 0.009 && editDoc(DEPOSITF, null) })}</div>
    <div class="grid2">
      <div class="card"><h3>Money out by type</h3>${barChart(byType, { tone: 'r' })}</div>
      <div class="card"><h3>Theatre staff paid</h3>${table([{ h: 'Paid to', f: (r) => `<b>${esc(r.who)}</b>` }, { h: 'Role', k: 'role' }, { h: 'Payments', num: true, k: 'n' }, { h: 'Total', num: true, f: (r) => money(r.amt) }], pro, { empty: 'No theatre nurse, anaesthetist or surgeon payments in this period.' })}</div>
    </div>
    ${CASH.bottom ? CASH.bottom(rows) : ''}</div>`;
  const q = $('[data-q]', el); q.oninput = () => { st.q = q.value; clearTimeout(q.t); q.t = setTimeout(() => { rerender(); const n = $('[data-q]'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 300); };
  $('[data-rg]', el).onchange = (e) => { st.rg = e.target.value; rerender(); };
  const on = (id, fn) => { const b = $('#' + id, el); if (b) b.onclick = fn; };
  on('cS', () => salesForm()); on('cP', () => editDoc(PAYMENT, null)); on('cD', () => editDoc(DEPOSITF, null)); on('cT', () => editDoc(TRANSFER, null)); on('cR', () => editDoc(RECEIPT, null)); on('cC', () => closeDayForm());
  on('cPr', () => printArea('Cash book', $('#cbBody').innerHTML));
  on('cX', () => downloadXlsx('Cash book ' + today(), [
    ['Money in', [['Date', 'Type', 'From', 'Method', 'Receipt no.', 'ZiG amount', 'ZiG rate', 'Amount (US$)'], ...ins.map((c) => [c.date, c.category, c.payee_name || c.payee || '', methodName(c.method), c.ref || '', isZig(c.method) ? num(c.zig) : '', isZig(c.method) ? num(c.rate) : '', num(c.amount)]), ['Total', '', '', '', '', sum(ins.filter((c) => isZig(c.method)), 'zig') || '', '', sum(ins, 'amount')]]],
    ['Money out', [['Date', 'Type', 'Paid to', 'Method', 'Invoice / slip no.', 'Theatre case', 'Approved by', 'Amount'], ...outs.map((c) => [c.date, isDeposit(c) ? c.category + ' (' + (c.for_date || c.date) + ')' : c.category, c.payee || '', methodName(c.method, c), c.ref || '', c.case || '', c.approved_by || '', num(c.amount)]), ['Total', '', '', '', '', '', '', sum(outs, 'amount')]]],
    ['Banking', [['Sales of', 'Day cash sales', 'Day banked', 'Night cash sales', 'Night banked', 'Not yet banked'], ...bankingRows().map((r) => [r.date, r.dS, r.dB, r.nS, r.nB, r.left])]],
    ['Summary', [['Cash on hand at the start', opening], ['Cash received', cashIn], ['Cash out', cashOut], ['Cash on hand at the end', opening + cashIn - cashOut], ['Cash sales', salesCash], ['Swipe Nostro (USD), all money in', swUsd], ['Swipe ZiG, US$ value', swZig], ['Swipe ZiG, in ZiG', swZigZ], ['EcoCash USD, all money in', ecoIn], ['EcoCash ZiG, US$ value', ecoZig], ['EcoCash ZiG, in ZiG', ecoZigZ], ['Payments', paid], ['Banked', bankedP], ['To petty cash', toPetty]]],
  ]));
}

/* ---------- petty cash book ---------- */
const PETTY = {
  key: 'petty', col: 'petty', title: 'Petty cash', one: 'petty cash expense', dateKey: 'date',
  defaults: () => ({ date: today(), approved_by: '' }),
  fields: [
    { k: 'date', label: 'Date', type: 'date', req: true, half: true }, { k: 'ref', label: 'Petty cash voucher no.', half: true },
    { k: 'category', label: 'Type', type: 'select', opts: PETTY_CATS, req: true, half: true }, { k: 'amount', label: 'Amount', type: 'money', req: true, half: true },
    { k: 'description', label: 'What was bought / paid for', req: true }, { k: 'payee', label: 'Paid to', half: true }, { k: 'approved_by', label: 'Approved by', half: true },
  ],
  check: (d) => { const bal = pettyBalance() + (d.id ? num((APP.get('petty', d.id) || {}).amount) : 0); if (num(d.amount) > bal + 0.009 && !confirm(`Petty cash only has ${money(bal)}. Save anyway?`)) throw new Error('Not saved. Top up petty cash first.'); },
  titleOf: (c) => c.description,
  attach: { ...attachDocs, label: 'Attach the till slip (photo or PDF)' }, extra: filesCard,
};
const pettyIn = () => APP.all('cash').filter((c) => c.category === PETTY_T);
function pettyBalance(upto) { const f = (x) => !upto || x.date <= upto; return sum(pettyIn().filter(f), 'amount') - sum(APP.all('petty').filter(f), 'amount'); }
const pettyMin = () => num(APP.settings().petty_min) || 50;
function pettyPage(el) {
  const st = PS('petty', { rg: 'month', q: '' }), w = APP.can('petty', true);
  const ins = pettyIn().filter((c) => inRange(st, c.date)).map((c) => ({ ...c, _in: true })), outs = APP.all('petty').filter((c) => inRange(st, c.date));
  const list = [...ins, ...outs].filter((c) => !st.q || [c.description, c.payee, c.ref, c.category].join(' ').toLowerCase().includes(st.q.toLowerCase())).sort((a, b) => a.date.localeCompare(b.date) || (a._in ? -1 : 1) || (a.created_at || '').localeCompare(b.created_at || ''));
  const first = list.length ? list[0].date : today(), opening = pettyBalance(addDays(first, -1));
  let run = opening; list.forEach((c) => { run += (c._in ? 1 : -1) * num(c.amount); c._bal = run; });
  const bal = pettyBalance(), low = bal < pettyMin();
  el.innerHTML = `<div class="bar"><input type="search" placeholder="Search" value="${esc(st.q)}" data-q>${rangeBar(st)}<span class="sp"></span>${w ? '<button class="btn" id="pA">+ Petty cash expense</button>' : ''}${APP.can('cash', true) ? '<button class="btn ghost" id="pT">+ Top up from cash book</button>' : ''}<button class="btn ghost" id="pPr">Print / PDF</button><button class="btn ghost" id="pX">Excel</button></div>
    <div id="pcBody">${stats([[money(opening), 'at the start'], [money(sum(ins, 'amount')), 'topped up'], [money(sum(outs, 'amount')), 'spent'], [money(bal), 'in petty cash now', low ? 'alert' : '']])}
    ${low ? `<div class="card bad"><b>Petty cash is low (${money(bal)}).</b> Top it up from the cash book with “Top up from cash book”.</div>` : ''}
    <div class="card"><h3>Petty cash book</h3>${table([{ h: 'Date', f: (c) => fdate(c.date), x: (c) => c.date }, { h: 'Voucher', k: 'ref' }, { h: 'Details', f: (c) => (c._in ? '<b>Received from cash book</b>' : `<b>${esc(c.description)}</b><br><span class="muted sm">${esc([c.category, c.payee, c.approved_by && 'approved by ' + c.approved_by].filter(Boolean).join(' · '))}</span>${c.files_n ? ' 📎' : ''}`), x: (c) => (c._in ? 'Received from cash book' : c.description) }, { h: 'In', num: true, f: (c) => (c._in ? money(c.amount) : ''), x: (c) => (c._in ? num(c.amount) : '') }, { h: 'Out', num: true, f: (c) => (c._in ? '' : money(c.amount)), x: (c) => (c._in ? '' : num(c.amount)) }, { h: 'Balance', num: true, f: (c) => money(c._bal), x: (c) => c._bal }], list.slice().reverse(), { empty: 'Nothing in petty cash for this period. Top it up from the cash book, then record each small expense here.', click: (c) => (c._in ? APP.can('cash', true) && editDoc(TRANSFER, APP.get('cash', c.id)) : editDoc(PETTY, c)), foot: ['Total', '', '', money(sum(ins, 'amount')), money(sum(outs, 'amount')), money(run)] })}</div>
    <div class="card"><h3>Spent by type</h3>${barChart(Object.entries(groupBy(outs, 'category')).map(([k, a]) => [k, sum(a, 'amount')]).sort((a, b) => b[1] - a[1]), { tone: 'alt' })}</div></div>`;
  const q = $('[data-q]', el); q.oninput = () => { st.q = q.value; clearTimeout(q.t); q.t = setTimeout(() => { rerender(); const n = $('[data-q]'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 300); };
  $('[data-rg]', el).onchange = (e) => { st.rg = e.target.value; rerender(); };
  if ($('#pA')) $('#pA').onclick = () => editDoc(PETTY, null);
  if ($('#pT')) $('#pT').onclick = () => editDoc(TRANSFER, null);
  $('#pPr').onclick = () => printArea('Petty cash book', $('#pcBody').innerHTML);
  $('#pX').onclick = () => downloadXlsx('Petty cash ' + today(), [['Petty cash', [['Date', 'Voucher', 'Details', 'Type', 'Paid to', 'Approved by', 'In', 'Out', 'Balance'], ['', '', 'Balance at the start', '', '', '', '', '', opening], ...list.map((c) => [c.date, c.ref || '', c._in ? 'Received from cash book' : c.description, c._in ? '' : c.category, c._in ? '' : c.payee || '', c.approved_by || '', c._in ? num(c.amount) : '', c._in ? '' : num(c.amount), c._bal])]]]);
}
