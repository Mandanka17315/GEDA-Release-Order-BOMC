/* =========================================================================
   Screens
   ========================================================================= */
function setStatus(msg, cls = 'ok') {
  $('#fileDot').className = 'dot ' + cls;
  $('#fileName').textContent = msg;
}
function statusLine() {
  if (S.mode === 'admin') setStatus(`Admin · ${S.email} · ${S.mRows.length} records`);
  else setStatus(`Field office · ${S.mRows.length} pending (LT + HT)`);
}
function refreshAll() {
  if (S.mode === 'admin') { buildDatalists(); renderDash(); }
  renderInc();
  buildPendFilters(); renderPend(); updateBadge(); statusLine();
}
function isAdmin() { return S.mode === 'admin'; }

/* ---------- start-up / login ---------- */
async function boot() {
  let ok = false;
  try {
    if (typeof supabase === 'undefined') throw new Error('lib/supabase.js did not load. Check that the lib folder (with supabase.js) is uploaded next to index.html.');
    if (!window.GEDA_CONFIG) throw new Error('config.js did not load or has a typing mistake. Check that config.js is next to index.html.');
    ok = DB.init();
  } catch (e) {
    console.error(e); setStatus('Not connected', 'bad'); $('#tabs').style.display = 'none'; $('#btnLogin').style.display = 'none'; $('#btnRefresh').style.display = 'none';
    $('#setupCard').style.display = ''; $('#setupCard').insertAdjacentHTML('afterbegin', `<div class="note bad"><b>Problem:</b> ${esc(e.message)}</div>`); return;
  }
  if (!ok) { $('#setupCard').style.display = ''; setStatus('Not connected – check config.js', 'bad'); $('#tabs').style.display = 'none'; $('#btnLogin').style.display = 'none'; $('#btnRefresh').style.display = 'none'; return; }
  busy(true, 'Loading…');
  try {
    const s = await DB.session();
    if (s.admin) { S.mode = 'admin'; S.email = s.email; } else S.mode = 'field';
    await loadData();
    if (!s.admin && s.email) toast(`${esc(s.email)} is not in the admins list – working in field mode.`, 'bad', 8000);
  } catch (e) { console.error(e); setStatus('Server error', 'bad'); toast('Could not reach the server: ' + esc(e.message), 'bad', 10000); }
  finally { busy(false); }
  applyMode();
  if (location.hash === '#admin' && !isAdmin()) openLogin();
}
async function loadData() {
  await Promise.all([DB.loadSdn(), DB.loadSettings()]);
  if (isAdmin()) await Promise.all([DB.loadMaster(), DB.loadGedaLight(), DB.loadActivity()]);
  else await DB.loadPending();
  S.loaded = true;
}
function applyMode() {
  document.body.classList.toggle('field', !isAdmin());
  $('#btnLogin').textContent = isAdmin() ? 'Log out' : 'Admin login';
  $('#byWrap').style.display = isAdmin() ? 'none' : '';
  $('#cFillWrap').style.display = isAdmin() ? '' : 'none';
  $('#pBy').value = localStorage.getItem('geda.by') || '';
  renderSettings(); refreshAll();
  showPage(isAdmin() ? 'dash' : 'pend');
}
function openLogin() {
  if (!S.sb) { toast('Not connected to Supabase: <b>config.js</b> still has the placeholder URL/key. Put your Project URL and anon key in config.js.', 'bad', 10000); return; } $('#loginBox').style.display = ''; $('#lgMsg').innerHTML = ''; setTimeout(() => $('#lgEmail').focus(), 50); }
async function doLogin() {
  const email = $('#lgEmail').value.trim(), pass = $('#lgPass').value;
  if (!email || !pass) return;
  $('#lgGo').disabled = true;
  try {
    const s = await DB.login(email, pass);
    if (!s.admin) { $('#lgMsg').innerHTML = `<div class="note bad">Logged in, but ${esc(email)} is not in the admins table. Ask the administrator to add it.</div>`; await DB.logout(); return; }
    S.mode = 'admin'; S.email = s.email; $('#loginBox').style.display = 'none'; $('#lgPass').value = '';
    busy(true, 'Loading all records…'); await loadData(); busy(false); applyMode(); history.replaceState(null, '', location.pathname);
  } catch (e) { $('#lgMsg').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; }
  finally { $('#lgGo').disabled = false; busy(false); }
}
async function doLogout() { await DB.logout(); S.mode = 'field'; S.email = ''; CUR = null; $('#roForm').style.display = 'none'; busy(true, 'Loading…'); try { await loadData(); } finally { busy(false); } applyMode(); }
async function reload() {
  if (!S.sb) return; busy(true, 'Refreshing…');
  try { await loadData(); refreshAll(); toast('Data refreshed from server.', 'ok', 2500); }
  catch (e) { toast('Refresh failed: ' + esc(e.message), 'bad'); } finally { busy(false); }
}

/* ---------- tabs ---------- */
const PAGE_SEC = { ht: 'ro', inc: 'ro', htp: 'pend' };   // HT Connection and Incomplete Files reuse the RO form; HT Solar Pendency reuses the pending list
function showPage(p) {
  if (!isAdmin() && !['pend', 'htp', 'chg'].includes(p)) p = 'pend';
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.p === p));
  const sec = PAGE_SEC[p] || p;
  $$('section.page').forEach(s => s.classList.toggle('on', s.id === 'p-' + sec));
  if (p === 'chg') renderChargesPage();
  if (sec === 'ro') setRoMode(p === 'ht' ? 'ht' : 'lt', p === 'inc');
  if (sec === 'pend') setPendKind(p === 'htp' ? 'ht' : 'lt');
  window.scrollTo(0, 0);
}
function markTab(p) { $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.p === p)); }

/* ---------- status helpers ---------- */
function bidirState(v) {
  const b = v.bidir;
  if (isD(b)) return 'released';
  const s = String(b ?? '').trim().toLowerCase();
  if (s === 'pending') return 'pending';
  if (s.includes('cancel') || s.includes('delet')) return 'cancelled';
  if (!s) return 'blank';
  if (parseDateLoose(s)) return 'released';
  return 'other';
}
const roSerial = v => parseDateLoose(v.roDate);
/** HT consumer no.: fewer than 10 digits (LT consumer nos. have 10–11 digits) */
const htCons = c => { const s = String(showVal(c) ?? '').replace(/\.0+$/, '').replace(/\D/g, ''); return s.length > 0 && s.length < 10; };
/** chosen as LT by the admin, although the consumer no. is short */
const isLTset = v => /^lt$/i.test(clean(v && v.connType));
/** HT connection = entered as HT, or consumer no. has fewer than 10 digits (unless the admin set it to LT) */
const isHT = v => !!v && !isLTset(v) && (/^ht$/i.test(clean(v.connType)) || htCons(v.cons));
function sdnName(v) { const c = String(v.cons ?? '').replace(/\D/g, ''); if (!c) return clean(v.sdn); const code = String(+(c.length === 10 ? c.slice(0, 2) : c.slice(0, 3))); return S.sdn.get(code) || clean(v.sdn); }
function portalMeter(rec) {
  if (rec.portal) return rec.portal;
  const g = S.geda.get(rec.key); if (!g) return null;
  return { d: parseDateLoose(gv(g, 'Date of Installation of Solar Meter')), status: clean(gv(g, 'Application Status')) };
}
/** RO entry time-stamp, e.g. 24.12.2026 06:55 */
const enteredTxt = t => { const d = new Date(t); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const whenTxt = t => t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

/* ---------- dashboard ---------- */
function renderDash() {
  const today = todaySerial(), [ty, tm] = ymdOf(today);
  let ro = 0, rel = 0, pend = 0, p30 = 0, canc = 0, roM = 0, relM = 0, dsum = 0, dn = 0;
  const div = new Map();
  let ht = 0, htRel = 0, htPend = 0;
  for (const r of S.mRows) {
    const v = r.v, st = bidirState(v), rs = roSerial(v), dv = clean(v.div) || '(blank)';
    if (!div.has(dv)) div.set(dv, { ro: 0, rel: 0, pend: 0, p30: 0, ds: 0, dn: 0, hp: 0, h30: 0 });
    const D = div.get(dv);
    if (isHT(v)) { ht++; if (st === 'released') htRel++; if (st === 'pending') { htPend++; D.hp++; if (rs && today - rs > 30) D.h30++; } continue; }
    if (rs) { ro++; D.ro++; const [y, m] = ymdOf(rs); if (y === ty && m === tm) roM++; }
    if (st === 'released') {
      rel++; D.rel++; const bs = parseDateLoose(v.bidir);
      if (bs) { const [y, m] = ymdOf(bs); if (y === ty && m === tm) relM++; if (rs && bs >= rs && bs - rs < 400) { dsum += bs - rs; dn++; D.ds += bs - rs; D.dn++; } }
    }
    if (st === 'pending') { pend++; D.pend++; if (rs && today - rs > 30) { p30++; D.p30++; } }
    if (st === 'cancelled') canc++;
  }
  const tile = (k, v, cls = '', click = '') => `<div class="tile ${cls}" ${click ? `style="cursor:pointer" onclick="${click}"` : ''}><div class="k">${k}</div><div class="v">${v}</div></div>`;
  $('#tiles').innerHTML = [
    tile('RO issued', ro.toLocaleString('en-IN')), tile('Meter released', rel.toLocaleString('en-IN'), 'ok'),
    tile('Pending release', pend, 'warn', "App.go('pend')"), tile('Pending > 30 days', p30, p30 ? 'bad' : '', "App.go('pend',30)"),
    tile('ROs this month', roM), tile('Releases this month', relM), tile('Avg. days RO → meter', dn ? (dsum / dn).toFixed(1) : '–'),
    tile('Cancelled', canc),
    tile('HT connections', ht), tile('HT released', htRel, 'ok'), tile('HT pending release', htPend, htPend ? 'warn' : '', "App.go('htp')")
  ].join('');
  const rows = [...div.entries()].filter(([k, d]) => k !== '(blank)' || d.pend || d.hp).sort((a, b) => a[0].localeCompare(b[0]));
  const lnk = (k, n, ht) => k === '(blank)' || !n ? n : `<a href="#" data-div="${esc(k)}"${ht ? ' data-ht' : ''}>${n}</a>`;
  const old = n => n ? `<span class="pill bad">${n}</span>` : 0;
  const cells = (d, k) => [d.ro.toLocaleString('en-IN'), d.rel.toLocaleString('en-IN'), k ? lnk(k, d.pend) : d.pend, old(d.p30), d.dn ? (d.ds / d.dn).toFixed(1) : '–', k ? lnk(k, d.hp, true) : d.hp, old(d.h30)]
    .map((x, n) => `<td class="num${n === 5 ? ' ht0' : ''}">${x}</td>`).join('');
  const T = { ro: 0, rel: 0, pend: 0, p30: 0, ds: 0, dn: 0, hp: 0, h30: 0 };
  for (const [, d] of rows) for (const f in T) T[f] += d[f];
  $('#divTable').innerHTML = `<colgroup><col class="c-div"><col span="7"></colgroup><thead><tr><th>Division</th><th class="num">RO issued</th><th class="num">Released</th><th class="num">Pending</th><th class="num">&gt;30 days</th><th class="num">Avg days</th><th class="num ht0">HT pending</th><th class="num">HT &gt;30 days</th></tr></thead><tbody>` +
    rows.map(([k, d]) => `<tr><td>${esc(k === '(blank)' ? 'Division not filled' : k)}</td>${cells(d, k)}</tr>`).join('') + `<tr class="tot"><td>Total</td>${cells(T, '')}</tr></tbody>`;
  const act = S.activity || [];
  $('#actTable').innerHTML = `<thead><tr><th>When</th><th>Application</th><th>What</th><th>By</th></tr></thead><tbody>` +
    (act.length ? act.map(a => {
      const d = a.detail || {};
      const what = INC_ACT[a.action] ? INC_ACT[a.action] + (d.reason ? `: ${esc(d.reason)}` : '') : a.action === 'ht_created' ? 'HT connection added' : a.action === 'released' ? `Released / meter installed ${d.meter_date ? fmtD(parseDateLoose(d.meter_date)) : ''}` : a.action === 'reason' ? `Reason: ${esc(d.reason || '')}` : esc(a.action || '');
      return `<tr><td class="small">${whenTxt(a.at)}</td><td><a href="#" data-open="${esc(appKey(a.app_no))}">${esc(a.app_no)}</a></td><td>${what}</td><td>${esc(a.by_name)}</td></tr>`;
    }).join('') : '<tr><td colspan="4" class="muted">No updates yet.</td></tr>') + '</tbody>';
}
function updateBadge() {
  const p = S.mRows.filter(r => bidirState(r.v) === 'pending');
  $('#incBadge').textContent = S.incRows.length;
  $('#pendBadge').textContent = p.filter(r => !isHT(r.v)).length;
  $('#htBadge').textContent = p.filter(r => isHT(r.v)).length;
}

/* ---------- lookup ---------- */
function findApp(q) {
  q = clean(q); if (!q) return null;
  const k = appKey(q);
  if (S.mByKey.has(k) || S.incByKey.has(k) || S.geda.has(k)) return k;
  if (/^\d{3,}$/.test(q)) {
    const hits = new Set();
    for (const r of [...S.mRows, ...S.incRows]) if (r.key.endsWith(q)) hits.add(r.key);
    for (const [kk] of S.geda) if (kk.endsWith(q)) hits.add(kk);
    if (hits.size === 1) return [...hits][0];
    const exact = [...hits].filter(h => (h.match(/(\d+)$/) || [])[1] === q);
    if (exact.length === 1) return exact[0];
  }
  return null;
}
function searchApps(q, lim = 12) {
  q = clean(q).toUpperCase(); if (q.length < 3) return [];
  const out = [], seen = new Set();
  const push = (key, label) => { if (seen.has(key) || out.length >= lim) return; seen.add(key); out.push({ key, label }); };
  for (const r of S.incRows) { const s = (r.key + ' ' + r.v.cons + ' ' + r.v.name).toUpperCase(); if (s.includes(q)) push(r.key, `${esc(r.key)} · ${esc(clean(r.v.name))} · ${esc(r.v.cons)} <span class="pill bad">Incomplete file</span>`); }
  for (const r of S.mRows) { const s = (r.key + ' ' + r.v.cons + ' ' + r.v.name).toUpperCase(); if (s.includes(q)) push(r.key, `${esc(r.key)} · ${esc(clean(r.v.name))} · ${esc(r.v.cons)} ${isHT(r.v) ? '<span class="pill warn">HT entered</span>' : '<span class="pill info">RO entered</span>'}`); }
  for (const g of S.gList) { const k = appKey(g.__app); const s = (k + ' ' + gv(g, 'Consumer No.') + ' ' + gName(g)).toUpperCase(); if (s.includes(q)) push(k, `${esc(k)} · ${esc(gName(g))} · ${esc(gv(g, 'Consumer No.'))} <span class="pill">${esc(gv(g, 'Application Status'))}</span>`); }
  return out;
}

/* ---------- Release Order form ---------- */
const F = {
  reg: 'f_reg', cons: 'f_cons', name: 'f_name', cat: 'f_cat', tariff: 'f_tariff', cl: 'f_cl', msme: 'f_msme', pv: 'f_pv', ex: 'f_ex', div: 'f_div', sdn: 'f_sdn',
  addr: 'f_addr', taluka: 'f_taluka', village: 'f_village', installer: 'f_installer', cei: 'f_cei', roNo: 'f_roNo', eurja: 'f_eurja', policy: 'f_policy', general: 'f_general',
  pmake: 'f_pmake', pwatt: 'f_pwatt', pnos: 'f_pnos', imake: 'f_imake', icap: 'f_icap', volt: 'f_volt', isr: 'f_isr', remark: 'f_remark'
};
const DATEF = { agr: 'f_agr', roDate: 'f_roDate' };
const NUMK = new Set(['cl', 'pv', 'ex', 'pwatt', 'pnos', 'icap', 'volt']);
const HT_CHG = new Set(['conn', 'ss']);   // HT connections pay only connectivity and system strengthening
const chgOn = k => RO_MODE !== 'ht' || HT_CHG.has(k);
const CHG = [
  { k: 'meter', r: 'meterR', label: 'Bi-directional meter + SMC box', calc: c => c.meterSmc, fx: c => `Meter ${inr(c.meter)} + SMC ${inr(c.smc)}${c.gen ? ' + Gen. meter ' + inr(c.gen) : ''}` },
  { k: 'test', r: 'testR', label: 'Meter testing charges', calc: c => c.test, fx: c => `GST/liability on meter, SMC, testing: Rs. ${inr(c.liability)}` },
  { k: 'conn', r: 'connR', label: 'Connectivity charges', calc: c => c.conn, fx: () => '' },
  { k: 'ss', r: 'ssR', label: 'System strengthening charges', calc: c => c.ss,
    fx: c => RATES.ssPct !== 100 && c.ssGross ? `${RATES.ssPct}% of Fix charge slab Rs. ${inr(c.ssGross)}` : '' }
];
// INC = the form is open for an incomplete file (Incomplete Files tab): partial entries can be saved, no RO is made
let CUR = null, RO_MODE = 'lt', INC = false;
function setRoMode(m, inc = false) {
  if (inc && INC && CUR) return;   // already on an open incomplete file
  if ((m !== RO_MODE || inc !== INC) && CUR) { CUR = null; $('#roForm').style.display = 'none'; $('#roSearch').value = ''; $('#roMsg').innerHTML = ''; }
  RO_MODE = m; INC = inc; applyRoMode();
}
/** admin corrects the connection type of the open entry (LT <-> HT); it takes effect when the entry is saved */
function switchConnType(m) {
  if (!CUR || m === RO_MODE) return;
  const inv = invRowsNow();
  CUR.ctype = m.toUpperCase(); RO_MODE = m;
  if (m === 'lt') for (const c of CHG) if (!HT_CHG.has(c.k)) delete CUR.over[c.k];   // HT kept these at 0; LT uses the formula
  renderInv(inv); applyRoMode(); if (!INC) markTab(m === 'ht' ? 'ht' : 'ro');
  $$('#roForm .miss').forEach(el => el.classList.remove('miss'));
  $('#roMsg').innerHTML = `<div class="note info">Changed to <b>${m === 'ht' ? 'HT connection' : 'LT connection (Release Order)'}</b>. ${m === 'lt' ? 'Fill in the meter and testing receipts and the inverter Sr. No., then click' : 'Click'} <b>Save</b> to keep the change.</div>`;
  $('#roSaveInfo').textContent = saveInfo(!!CUR.rec);
}
function applyRoMode() {
  const ht = RO_MODE === 'ht';
  $('#htModeNote').style.display = ht && !INC ? '' : 'none';
  $('#f_ctype').value = RO_MODE;
  $('#incModeNote').style.display = INC ? '' : 'none';
  $('#incReasonCard').style.display = INC ? '' : 'none';
  $('#btnTransfer').style.display = INC ? '' : 'none';
  $('#relCard').style.display = INC ? 'none' : '';
  $('#roDateWrap').style.display = INC ? 'none' : '';
  $('#fmtWrap').style.display = $('#rofmtHint').style.display = INC ? 'none' : '';
  $('#btnSaveOnly').textContent = INC ? 'Save (partial entry allowed)' : 'Save';
  $('#roNoWrap').style.display = ht || INC ? 'none' : '';
  $('#roDateLbl').textContent = ht ? 'Entry date (pendency days count from this)' : 'Release Order date';
  $('#hAgr').textContent = ht || INC ? 'Agreement & CEI' : 'Agreement, CEI & RO';
  $('#hRel').textContent = ht ? 'Connection release' : 'Meter release';
  $('#bidirLbl').textContent = ht ? 'Release status' : 'Bi-directional meter';
  $('#btnWordOnly').style.display = ht || INC ? 'none' : '';
  $('#btnSaveWord').style.display = ht || INC ? 'none' : '';
  $('#btnSaveOnly').classList.toggle('ok', ht || INC); $('#btnSaveOnly').classList.toggle('sec', !ht && !INC);
  $('#invTbl').classList.toggle('ht', ht);
  showIncList();
  if (CUR && $('#c_meter')) updateCalc();   // charge rows exist only after the first entry is opened
}
/* ---------- inverters: one or more per application ----------
   Stored in the same Master columns: make "A, B", capacity "50 + 30", Sr. No. "S1, S2". */
// HT entries may also carry a number of identical inverters: "50 x 2 + 30" = two 50 kW + one 30 kW
const HT_ISR = 'As per CEI Approval';
// parts may be separated by + or , ; each part is "capacity", "capacity x nos" or "nos x capacity"
const capParts = s => String(s ?? '').split(/[+,]/).map(x => x.trim()).filter(x => x !== '');
const capOne = p => {
  const m = String(p).match(/^([\d.]+)\s*[x×*]\s*([\d.]+)$/i);
  if (!m) return { c: String(p).trim(), n: 1 };
  const a = +m[1], b = +m[2];
  if (Number.isInteger(b) && b <= 12) return { c: m[1], n: b };          // 100 X 3
  if (Number.isInteger(a) && a <= 12 && b > 12) return { c: m[2], n: a }; // 3 X 100
  return { c: m[1], n: Number.isInteger(b) ? b : 1 };
};
const sumCap = s => +capParts(s).reduce((a, x) => { const o = capOne(x); return a + numOr(o.c) * o.n; }, 0).toFixed(3);
const invCount = s => capParts(s).reduce((a, x) => a + capOne(x).n, 0);
function invSplit(make, cap, sr) {
  make = clean(showVal(make)); sr = clean(showVal(sr)); const caps = capParts(showVal(cap)).map(capOne);
  const n = Math.max(caps.length, 1);
  if (n === 1) return [{ m: make, c: caps[0] ? caps[0].c : '', n: caps[0] ? caps[0].n : 1, s: sr }];
  const ms = make.split(',').map(clean), ss = sr.split(',').map(clean);
  return caps.map((o, i) => ({ m: ms.length === n ? ms[i] : (i === 0 || ms.length === 1 ? make : ''), c: o.c, n: o.n, s: ss.length === n ? ss[i] : (i === 0 ? sr : '') }));
}
function renderInv(rows) {
  if (!rows.length) rows = [{ m: '', c: '', n: 1, s: '' }];
  $('#invTbl').classList.toggle('ht', RO_MODE === 'ht');
  $('#invRows').innerHTML = rows.map((r, i) => `<tr><td class="num muted c-n">${i + 1}</td>
    <td class="c-m"><input data-i="m" list="dlInv" placeholder="Make" value="${esc(r.m)}"></td>
    <td><input data-i="c" type="number" step="any" placeholder="kW" value="${esc(r.c)}"></td>
    <td class="c-nos"><input data-i="n" type="number" min="1" step="1" placeholder="Nos." value="${esc(r.n || 1)}"></td>
    <td class="c-s"><input data-i="s" placeholder="Sr. No." value="${esc(r.s === HT_ISR ? '' : r.s)}"></td>
    <td>${rows.length > 1 ? '<button type="button" class="x" title="Remove this inverter" data-invdel>×</button>' : ''}</td></tr>`).join('');
  syncInv();
}
function invRowsNow() {
  const ht = RO_MODE === 'ht';
  return $$('#invRows tr').map(tr => ({ m: clean(tr.querySelector('[data-i=m]').value), c: clean(tr.querySelector('[data-i=c]').value),
    n: ht ? Math.max(1, Math.round(numOr(tr.querySelector('[data-i=n]').value, 1))) : 1, s: ht ? '' : clean(tr.querySelector('[data-i=s]').value) }));
}
function syncInv() {
  const ht = RO_MODE === 'ht';
  const rows = invRowsNow().filter((r, i, a) => a.length === 1 || r.m || r.c || r.s);
  $('#f_imake').value = rows.map(r => r.m).join(', ');
  $('#f_icap').value = rows.map(r => (r.c || '0') + (r.n > 1 ? ' x ' + r.n : '')).join(' + ').replace(/^0$/, '');
  $('#f_isr').value = ht ? HT_ISR : rows.map(r => r.s).join(', ');
  const t = sumCap($('#f_icap').value), n = invCount($('#f_icap').value);
  $('#invTot').innerHTML = n > 1 ? `<b>${n} inverters</b> · total capacity <b>${t} kW</b>` + (ht ? ` · Sr. No.: <i>${HT_ISR}</i>` : '') : (ht ? `Sr. No.: <i>${HT_ISR}</i>` : '');
}
/* ---------- solar panels: one or more makes / module sizes per application ----------
   Stored in the same Master columns: make "A, B", capacity (Wp) "540, 600", nos. "5, 3"; Total Watt = Σ Wp × nos. */
const listParts = s => String(showVal(s) ?? '').split(/[+,]/).map(clean).filter(x => x !== '');
function panelSplit(make, watt, nos) {
  const ms = String(clean(showVal(make))).split(',').map(clean), ws = listParts(watt), ns = listParts(nos);
  const n = Math.max(ws.length, ns.length, 1);
  if (n === 1) return [{ m: clean(showVal(make)), w: ws[0] || '', q: ns[0] || '' }];
  return Array.from({ length: n }, (_, i) => ({ m: ms.length === n ? ms[i] : (i === 0 || ms.length === 1 ? clean(showVal(make)) : ''), w: ws[i] || '', q: ns[i] || '' }));
}
function renderPanel(rows) {
  if (!rows.length) rows = [{ m: '', w: '', q: '' }];
  $('#panRows').innerHTML = rows.map((r, i) => `<tr><td class="num muted c-n">${i + 1}</td>
    <td class="c-m"><input data-p="m" list="dlPanel" placeholder="Make" value="${esc(r.m)}"></td>
    <td><input data-p="w" type="number" step="any" placeholder="Wp" value="${esc(r.w)}"></td>
    <td><input data-p="q" type="number" min="1" step="1" placeholder="Nos." value="${esc(r.q)}"></td>
    <td class="num muted c-w">${numOr(r.w) && numOr(r.q) ? inr(numOr(r.w) * numOr(r.q)) : ''}</td>
    <td>${rows.length > 1 ? '<button type="button" class="x" title="Remove this panel" data-pandel>×</button>' : ''}</td></tr>`).join('');
  syncPanel();
}
function panelRowsNow() {
  return $$('#panRows tr').map(tr => ({ m: clean(tr.querySelector('[data-p=m]').value), w: clean(tr.querySelector('[data-p=w]').value), q: clean(tr.querySelector('[data-p=q]').value) }));
}
function syncPanel() {
  const rows = panelRowsNow().filter((r, i, a) => a.length === 1 || r.m || r.w || r.q);
  const one = rows.length <= 1;
  $('#f_pmake').value = rows.map(r => r.m).join(', ');
  $('#f_pwatt').value = one ? (rows[0] ? rows[0].w : '') : rows.map(r => r.w || '0').join(', ');
  $('#f_pnos').value = one ? (rows[0] ? rows[0].q : '') : rows.map(r => r.q || '0').join(', ');
  const tot = rows.reduce((a, r) => a + numOr(r.w) * numOr(r.q), 0), nos = rows.reduce((a, r) => a + numOr(r.q), 0);
  $('#f_ptot').value = tot || '';
  $$('#panRows tr').forEach(tr => { const w = numOr(tr.querySelector('[data-p=w]').value), q = numOr(tr.querySelector('[data-p=q]').value); tr.querySelector('.c-w').textContent = w && q ? inr(w * q) : ''; });
  $('#panTot').innerHTML = rows.length > 1 ? `<b>${rows.length} panel types</b> · ${nos} modules · total <b>${inr(tot)} Watt</b>` : '';
}
const entered = () => INC ? 'Incomplete file' : RO_MODE === 'ht' ? 'HT entered' : 'RO entered';

function splitReceipt(s) {
  s = clean(showVal(s)); if (!s || s === '0' || /^-+$/.test(s)) return ['', ''];
  const m = s.match(/^(.*?)[\s,]*(?:\/|dt\.?|dtd\.?|date[d:]?)\s*[:.]?\s*(\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4})\s*$/i);
  if (m) return [m[1].trim(), isoD(parseDateLoose(m[2]))];
  return [s, ''];
}
function joinReceipt(no, iso) { no = clean(no); if (!no) return ''; if (!iso) return no; const [y, m, d] = iso.split('-'); return `${no} Dt. ${d}.${m}.${y}`; }

function openRO(key) { const r = S.mByKey.get(key); showPage(S.incByKey.has(key) ? 'inc' : r && isHT(r.v) ? 'ht' : 'ro'); $('#roSearch').value = key; fetchApp(); }
async function fetchApp(opt) {   // opt.xfer = the final transfer of an incomplete file to Release Order / HT Connection
  const xfer = !!(opt && opt.xfer === true);
  $('#roSugg').style.display = 'none';
  const q = $('#roSearch').value, key = findApp(q);
  if (!key) {
    const s = searchApps(q);
    $('#roMsg').innerHTML = s.length ? `<div class="note info">Several matches – pick one from the list.</div>` : `<div class="note bad">No application found for “${esc(q)}”. Check the number, or update portal data in Settings.</div>`;
    if (s.length) showSugg(s); return;
  }
  let g = S.geda.get(key) || null;
  if (g && !g.__full) { busy(true, 'Loading portal details…'); try { g = await DB.getGeda(key); } catch (e) { toast('Portal details not loaded: ' + esc(e.message), 'bad'); } finally { busy(false); } }
  try { await DB.freshRow(key); updateBadge(); } catch (e) { toast('Could not check the server for this application: ' + esc(e.message), 'bad'); }   // may have been saved from another tab or computer
  CUR = { key, rec: S.mByKey.get(key) || null, inc: S.incByKey.get(key) || null, g, over: {} };
  if (CUR.rec) CUR.inc = null;
  $('#roMsg').innerHTML = '';
  const wasInc = INC;
  if (CUR.rec) INC = false;                 // RO already issued: never opens as an incomplete file
  else if (CUR.inc) INC = !xfer;            // saved incomplete file: opens in Incomplete Files unless it is being transferred
  if ((INC || xfer) && !CUR.rec) {
    RO_MODE = (CUR.inc ? isHT(CUR.inc.v) : g && htCons(gedaVal(g, 'cons'))) ? 'ht' : 'lt'; applyRoMode();
    markTab(INC ? 'inc' : RO_MODE === 'ht' ? 'ht' : 'ro');
    if (xfer) $('#roMsg').innerHTML = `<div class="note info"><b>Final check before issue.</b> The ${RO_MODE === 'ht' ? 'entry' : 'RO'} date is set to today. Click <b>Save</b>${RO_MODE === 'ht' ? '' : ' or <b>Save &amp; download RO</b>'} to issue it and move it to pendency. Until then it stays in Incomplete Files.</div>`;
    else if (CUR.inc && !wasInc) $('#roMsg').innerHTML = `<div class="note info">This application is in <b>Incomplete Files</b>, so it opened here. To issue it, click <b>Transfer to Release Order</b>.</div>`;
  } else if (CUR.rec) {   // an existing entry opens in its own mode (LT RO or HT connection)
    const want = isHT(CUR.rec.v) ? 'ht' : 'lt';
    if (want !== RO_MODE || wasInc) { RO_MODE = want; applyRoMode(); markTab(want === 'ht' ? 'ht' : 'ro');
      $('#roMsg').innerHTML = `<div class="note info">This application is saved as ${want === 'ht' ? 'an <b>HT connection</b>' : 'an <b>LT Release Order</b>'}, so it opened here.</div>`; }
  } else if (g && htCons(gedaVal(g, 'cons')) && RO_MODE !== 'ht') {   // new application with an HT consumer no.
    RO_MODE = 'ht'; applyRoMode(); markTab('ht');
    $('#roMsg').innerHTML = `<div class="note info">Consumer no. <b>${esc(clean(gedaVal(g, 'cons')))}</b> has fewer than 10 digits, so this is an <b>HT connection</b> and opened here.</div>`;
  } else if (g && RO_MODE === 'ht' && !/\/HT/i.test(key) && clean(gedaVal(g, 'cons')) && !htCons(gedaVal(g, 'cons'))) {   // LT application fetched in HT Connection
    RO_MODE = 'lt'; applyRoMode(); markTab('ro');
    $('#roMsg').innerHTML = `<div class="note info">Consumer no. <b>${esc(clean(gedaVal(g, 'cons')))}</b> is an LT consumer no., so this opened in <b>Release Order</b>. If it is an HT connection, change <b>Connection</b> to HT below.</div>`;
  }
  fillForm();
  $('#roForm').style.display = '';
}
function gedaVal(g, k) {
  if (!g) return '';
  if (k === 'name') return gName(g);
  const h = GEDA_SRC[k]; if (!h) return '';
  return gv(g, h);
}
function fillForm() {
  const { g, key } = CUR, rec = CUR.rec || CUR.inc; const v = rec ? rec.v : {};   // CUR.inc = saved incomplete file
  const pick = k => { const sv = v[k]; if (rec && sv !== '' && sv != null) return sv; const gvv = gedaVal(g, k); return gvv !== '' ? gvv : (sv ?? ''); };
  const app = rec ? clean(v.app) : (g ? g.__app : key);
  $('#roTitle').textContent = app;
  $('#roState').innerHTML = rec ? `<span class="pill ${INC ? 'bad' : 'info'}">${CUR.inc && !INC ? 'From Incomplete Files' : entered()}</span> ` + (CUR.inc ? '' : statePill(rec.v)) + (rec.updatedBy ? ` <span class="who">Last updated by ${esc(rec.updatedBy)} · ${whenTxt(rec.updatedAt)}</span>` : '') : `<span class="pill warn">${INC ? 'New incomplete file' : RO_MODE === 'ht' ? 'New HT connection' : 'New – no RO yet'}</span>`;
  for (const [k, id] of Object.entries(F)) $('#' + id).value = showVal(pick(k));
  if (!rec) {
    $('#f_msme').value = 'Yes';
    $('#f_policy').value = SET.policy; $('#f_general').value = SET.settlement;
    const ph = clean(gv(g, 'Phase of proposed Solar Inverter')).toLowerCase();
    $('#f_volt').value = ph.startsWith('3') ? '415' : '230';
    const ceiId = clean(gv(g, 'CEI Inspection Application ID')), ceiD = parseDateLoose(gv(g, 'CEI Inspection Approval Date'));
    if (ceiId) $('#f_cei').value = ceiD ? `${ceiId} Dt. ${fmtD(ceiD)}` : ceiId;
  } else {
    const mv = clean(v.msme); $('#f_msme').value = /^y/i.test(mv) ? 'Yes' : /^n/i.test(mv) ? 'NO' : '-';
  }
  if (CUR.inc) {   // portal may have the CEI approval / agreement by now
    const ceiId = clean(gv(g, 'CEI Inspection Application ID')), ceiD = parseDateLoose(gv(g, 'CEI Inspection Approval Date'));
    if (!$('#f_cei').value && ceiId && ceiD) $('#f_cei').value = `${ceiId} Dt. ${fmtD(ceiD)}`;
  }
  $('#f_incReason').value = INC ? clean(v.remark) : '';
  if (CUR.inc && !INC) $('#f_remark').value = '';   // the reason for holding the file is not a pendency reason
  const nz = x => String(x) === '0' ? '' : x;       // a blank in a multi-row entry is stored as 0
  renderInv(invSplit(pick('imake'), pick('icap'), pick('isr')).map(r => CUR.inc ? { ...r, c: nz(r.c) } : r));
  renderPanel(panelSplit(pick('pmake'), pick('pwatt'), pick('pnos')).map(r => CUR.inc ? { ...r, w: nz(r.w), q: nz(r.q) } : r));
  if (!['230', '415', '400'].includes(String($('#f_volt').value))) { const o = document.createElement('option'); o.textContent = showVal(v.volt) || '230'; $('#f_volt').appendChild(o); $('#f_volt').value = o.textContent; }
  const agr = rec && (CUR.rec || v.agr) ? parseDateLoose(v.agr) : parseDateLoose(gv(g, 'Agreement Signing Date'));
  $('#f_agr').value = agr ? isoD(agr) : '';
  const rd = INC ? null : CUR.rec ? parseDateLoose(v.roDate) : todaySerial();
  $('#f_roDate').value = rd ? isoD(rd) : '';
  $('#f_rotype').value = rec && v.roType ? v.roType : (numOr($('#f_ex').value) > 0 ? 'add' : 'new');
  $('#f_rofmt').value = 'auto'; fmtHint();
  $('#f_gen').checked = rec ? numOr(v.genMeter) > 0 : false;
  const st = CUR.rec ? bidirState(v) : 'pending';
  if (st === 'released') { $('#f_bidirSel').value = 'date'; $('#f_bidirDate').value = isoD(parseDateLoose(v.bidir)); }
  else if (st === 'pending' || st === 'blank') { $('#f_bidirSel').value = 'Pending'; $('#f_bidirDate').value = ''; }
  else { $('#f_bidirSel').value = 'other'; $('#f_bidirText').value = clean(v.bidir); }
  bidirUI();
  $('#chgRows').innerHTML = CHG.map(c => `<tr data-k="${c.k}"><td>${c.label}</td><td><input type="number" step="any" id="c_${c.k}"></td><td><span class="fx" id="fx_${c.k}"></span></td><td><input id="r_${c.k}" placeholder="M.R. No."></td><td><input type="date" id="d_${c.k}"></td></tr>`).join('') +
    `<tr class="total"><td>Total (excluding GST/liability)</td><td class="num" id="c_total"></td><td colspan="3" class="small muted" id="c_grand"></td></tr>`;
  CUR.over = {};
  for (const c of CHG) {
    if (rec && v[c.k] !== '' && v[c.k] != null && isNum(v[c.k])) { $('#c_' + c.k).value = +v[c.k]; CUR.over[c.k] = 'saved'; }
    const [no, d] = splitReceipt(rec ? v[c.r] : ''); $('#r_' + c.k).value = no; $('#d_' + c.k).value = d;
  }
  const kv = [];
  const add = (k, val) => { if (val !== '' && val != null) kv.push(`<div><b>${k}</b>${esc(showVal(val))}</div>`); };
  if (g) {
    add('GEDA registration date (TimeStamp)', fmtD(parseDateLoose(gv(g, 'TimeStamp'))));
    add('Portal status', gv(g, 'Application Status')); add('Installer', gv(g, 'Installer Name')); add('Phase', gv(g, 'Phase of proposed Solar Inverter'));
    add('DisCom estimate (portal)', isNum(gv(g, 'DisCom Estimate Amount')) ? 'Rs. ' + inr(gv(g, 'DisCom Estimate Amount')) : ''); add('Payment made on', gv(g, 'Payment Made on'));
    add('CEI inspection ID / date', [gv(g, 'CEI Inspection Application ID'), showVal(gv(g, 'CEI Inspection Approval Date'))].filter(Boolean).join(' · '));
    add('Agreement signed (portal)', gv(g, 'Agreement Signing Date')); add('Consumer mobile', gv(g, 'Consumer Mobile'));
    add('Meter installed (portal)', gv(g, 'Date of Installation of Solar Meter'));
  } else kv.push('<div class="muted">Not found in portal data – fill the consumer details by hand, or update portal data in Settings.</div>');
  $('#portalKv').innerHTML = kv.join('');
  updateCalc(); panelCheck();
  $('#roSaveInfo').textContent = saveInfo(!!CUR.rec);
  $$('#roForm .miss').forEach(el => el.classList.remove('miss'));
  if (CUR.inc) markMiss();   // show at once what is still pending
  showIncList();
}
const saveInfo = has => INC ? 'Saved only in Incomplete Files – not in pendency.' : RO_MODE === 'ht' ? (has ? 'Saving updates this HT connection on the server.' : 'Saving adds this HT connection to HT Solar Pendency.') : (has ? 'Saving updates this RO on the server.' : 'Saving adds this RO to the server.');
function statePill(v) { const st = bidirState(v); return st === 'released' ? `<span class="pill ok">${isHT(v) ? 'Released' : 'Meter released'} ${esc(fmtD(parseDateLoose(v.bidir)))}</span>` : st === 'pending' ? '<span class="pill warn">Release pending</span>' : st === 'cancelled' ? `<span class="pill bad">${esc(clean(v.bidir))}</span>` : ''; }
function bidirUI() { const s = $('#f_bidirSel').value; $('#bidirDateWrap').style.display = s === 'date' ? '' : 'none'; $('#bidirTextWrap').style.display = s === 'other' ? '' : 'none'; }
function curCalc() { return calcCharges({ type: $('#f_rotype').value, cl: $('#f_cl').value, pv: $('#f_pv').value, ex: $('#f_ex').value, gen: $('#f_gen').checked }); }
function updateCalc() {
  if (!CUR) return;
  const c = curCalc(); let tot = 0; const htm = RO_MODE === 'ht';
  $('#genWrap').style.display = $('#f_rotype').value === 'add' && !htm ? '' : 'none';
  for (const ch of CHG) {
    const el = $('#c_' + ch.k), fv = ch.calc(c), on = chgOn(ch.k);
    el.closest('tr').style.display = on ? '' : 'none';
    if (!on) { el.value = 0; el.classList.remove('override'); $('#r_' + ch.k).value = ''; $('#d_' + ch.k).value = ''; continue; }
    if (!CUR.over[ch.k]) el.value = fv;
    const differs = numOr(el.value) !== fv;
    el.classList.toggle('override', differs);
    $('#fx_' + ch.k).innerHTML = (differs ? `Formula: Rs. ${inr(fv)} <button class="link" data-use="${ch.k}">use formula</button>` : `= formula`) + (ch.fx(c) ? `<div>${esc(ch.fx(c))}</div>` : '');
    tot += numOr(el.value);
  }
  $('#c_total').textContent = inr(tot);
  $('#c_total').previousElementSibling.textContent = htm ? 'Total' : 'Total (excluding GST/liability)';
  $('#c_grand').textContent = htm ? '' : `With GST/liability Rs. ${inr(c.liability)} → Rs. ${inr(tot + c.liability)}`;
  const ht = /^HT/i.test(clean($('#f_cat').value)) || /^HT/i.test(clean($('#f_tariff').value));
  $('#chgNote').innerHTML = htm ? '<div class="note info">HT connection: only <b>Connectivity charges</b> and <b>System strengthening charges</b> are payable. Check the amounts against the HT estimate.</div>'
    : (ht ? '<div class="note warn">HT consumer: the formula follows the LT estimate sheet. Enter the amounts as per the HT estimate.</div>' : '') + esc(c.notes.join(' '));
}
function panelCheck() {
  const msgs = [], pv = numOr($('#f_pv').value), ic = sumCap($('#f_icap').value), tot = numOr($('#f_ptot').value) / 1000;
  if (ic && pv && ic > pv) msgs.push(`${capParts($('#f_icap').value).length > 1 ? 'Total inverter' : 'Inverter'} capacity ${ic} kW is more than the applied PV capacity ${pv} kW.`);
  if (tot && pv && tot < pv) msgs.push(`Total module capacity ${tot.toFixed(2)} kWp is less than the PV capacity ${pv} kW.`);
  $('#panelWarn').innerHTML = msgs.map(m => `<div class="note warn">${esc(m)}</div>`).join('');
}
function readForm() {
  const v = { __key: CUR.key };
  for (const [k, id] of Object.entries(F)) { const s = $('#' + id).value.trim(); v[k] = NUMK.has(k) && isNum(s) ? +s : s; }
  for (const [k, id] of Object.entries(DATEF)) { const s = $('#' + id).value; v[k] = s ? { d: parseDateLoose(s) } : ''; }
  v.app = CUR.rec || CUR.inc ? clean((CUR.rec || CUR.inc).v.app) : (CUR.g ? CUR.g.__app : clean($('#roSearch').value).toUpperCase());
  v.ptot = numOr($('#f_ptot').value) || '';
  v.icheck = capParts(v.icap).length && isNum(v.pv) ? (sumCap(v.icap) <= v.pv ? 'Yes' : 'NO') : '';
  const c = curCalc();
  for (const ch of CHG) {
    const a = $('#c_' + ch.k).value; v[ch.k] = chgOn(ch.k) ? (isNum(a) ? +a : 0) : (CUR.rec && isNum(showVal(CUR.rec.v[ch.k])) ? +showVal(CUR.rec.v[ch.k]) : 0);   // HT form: keep charges already saved on older ROs
    const r = joinReceipt($('#r_' + ch.k).value, $('#d_' + ch.k).value);
    v[ch.r] = !chgOn(ch.k) && CUR.rec && clean(showVal(CUR.rec.v[ch.r])) ? CUR.rec.v[ch.r] : (r || (v[ch.k] ? '' : '0'));
  }
  v.roType = $('#f_rotype').value; v.genMeter = RO_MODE === 'ht' ? (CUR.rec ? CUR.rec.v.genMeter ?? '' : '') : (v.roType === 'add' && $('#f_gen').checked ? c.gen : '');
  v.agrYes = 'YES';
  v.connType = RO_MODE === 'ht' ? 'HT' : !htCons(v.cons) ? '' : CUR.ctype === 'LT' || isLTset((CUR.rec || CUR.inc || {}).v) ? 'LT' : 'HT';
  const bs = $('#f_bidirSel').value;
  v.bidir = bs === 'date' ? ($('#f_bidirDate').value ? { d: parseDateLoose($('#f_bidirDate').value) } : 'Pending') : bs === 'other' ? $('#f_bidirText').value.trim() : 'Pending';
  if (INC) {
    v.bidir = INC_MARK; v.roDate = ''; v.roNo = ''; v.remark = clean($('#f_incReason').value);
    for (const ch of CHG) {
      if (!chgOn(ch.k)) continue;
      const no = clean($('#r_' + ch.k).value), d = $('#d_' + ch.k).value;
      // an unpaid amount that follows the formula is not stored, so it is worked out again when load / PV is filled in later
      if (!no && numOr($('#c_' + ch.k).value) === ch.calc(c)) v[ch.k] = '';
      v[ch.r] = no ? joinReceipt(no, d) : d ? 'Dt. ' + fmtD(parseDateLoose(d)) : '';
    }
  }
  return v;
}
/** every visible field of the RO / HT entry is mandatory; returns the names still empty (validate.ids = their input ids) */
function validate(v) {
  const miss = [], ids = [], lt = RO_MODE !== 'ht';
  const need = (ok, name, id) => { if (!ok) { miss.push(name); if (id) ids.push(id); } };
  const txt = id => clean($('#' + id).value) !== '';
  need(v.reg, 'GEDA Registration No.', 'f_reg'); need(v.cons, 'Consumer No.', 'f_cons'); need(v.name, 'Name of consumer', 'f_name');
  need(v.cat, 'Category', 'f_cat'); need(v.tariff, 'Tariff', 'f_tariff'); need(isNum(v.cl), 'Contract load', 'f_cl'); need(v.msme && (v.msme !== '-' || !lt), 'Applied under MSME', 'f_msme');
  need(isNum(v.pv) && +v.pv > 0, 'PV capacity', 'f_pv');
  if ($('#f_rotype').value === 'add') need(isNum(v.ex) && +v.ex > 0, 'Existing PV (additional load)', 'f_ex');
  need(v.div, 'Division', 'f_div'); need(v.sdn, 'Sub-division', 'f_sdn'); need(v.addr, 'Address', 'f_addr'); need(v.taluka, 'Taluka', 'f_taluka');
  need(v.village, 'City/Village', 'f_village'); need(v.installer, 'Installer name', 'f_installer');
  need(v.cei, 'CEI approval', 'f_cei'); need(v.agr, 'Agreement date', 'f_agr');
  // Release Order No. is optional – the RO is saved and downloaded without it
  if (!INC) need(v.roDate, lt ? 'RO date' : 'Entry date', 'f_roDate');
  if (lt) { need(v.eurja, 'EURJA SR No.', 'f_eurja'); need(v.policy, 'Solar policy', 'f_policy'); need(v.general, 'Settlement (General)', 'f_general'); }
  need(txt('f_volt'), 'Voltage', 'f_volt');
  const pan = panelRowsNow();
  pan.forEach((r, i) => { const t = pan.length > 1 ? ` (panel ${i + 1})` : '', tr = $$('#panRows tr')[i];
    if (!r.m) { miss.push('Panel make' + t); tr && tr.querySelector('[data-p=m]').classList.add('miss'); }
    if (!(isNum(r.w) && +r.w > 0)) { miss.push('Module capacity' + t); tr && tr.querySelector('[data-p=w]').classList.add('miss'); }
    if (!(isNum(r.q) && +r.q > 0)) { miss.push('No. of modules' + t); tr && tr.querySelector('[data-p=q]').classList.add('miss'); } });
  const inv = invRowsNow(), invTr = $$('#invRows tr');
  inv.forEach((r, i) => { const t = inv.length > 1 ? ` (inverter ${i + 1})` : '', tr = invTr[i], mark = k => { const el = tr && tr.querySelector(`[data-i=${k}]`); if (el) el.classList.add('miss'); };
    if (!r.m) { miss.push('Inverter make' + t); mark('m'); }
    if (!(isNum(r.c) && +r.c > 0)) { miss.push('Inverter capacity' + t); mark('c'); }
    if (lt && !r.s) { miss.push('Inverter Sr. No.' + t); mark('s'); } });
  for (const c of CHG) {
    if (!chgOn(c.k)) continue;
    if (!isNum($('#c_' + c.k).value)) { need(false, c.label + ' amount', 'c_' + c.k); continue; }
    if ((INC ? numOr($('#c_' + c.k).value) : v[c.k]) > 0) { need(txt('r_' + c.k), c.label + ' receipt no.', 'r_' + c.k); need(txt('d_' + c.k), c.label + ' receipt date', 'd_' + c.k); }
  }
  validate.ids = ids;
  return miss;
}
validate.ids = [];
function sameVal(a, b) { const x = showVal(a), y = showVal(b); if (isNum(x) && isNum(y)) return +x === +y; return clean(x) === clean(y); }
const SAVE_KEYS = ['reg', 'cons', 'name', 'pv', 'ex', 'cl', 'cat', 'div', 'sdn', 'addr', 'taluka', 'village', 'cei', 'agr', 'pmake', 'pwatt', 'pnos', 'ptot', 'imake', 'icap', 'icheck', 'volt', 'isr',
  'meter', 'meterR', 'test', 'testR', 'conn', 'connR', 'ss', 'ssR', 'agrYes', 'roNo', 'roDate', 'bidir', 'eurja', 'general', 'tariff', 'msme', 'policy', 'remark', 'installer', 'roType', 'genMeter'];
async function saveRO(withWord) {
  if (!CUR) return;
  if (INC) return saveInc();
  $$('#roForm .miss').forEach(el => el.classList.remove('miss'));
  const v = readForm(), miss = validate(v);
  if (miss.length && CUR.rec && confirm(`This RO is already saved, but these fields are empty:\n• ${miss.join('\n• ')}\n\nNew entries cannot be saved like this. Save the changes to this existing RO anyway?`)) { /* older record: allowed */ }
  else if (miss.length) {   // every field is mandatory for a new entry – nothing is saved until all are filled
    for (const id of validate.ids) { const el = $('#' + id); if (el) el.classList.add('miss'); }
    const first = $('#roForm .miss'); if (first) { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); first.focus({ preventScroll: true }); }
    $('#roMsg').innerHTML = `<div class="note bad"><b>Fill all fields before saving.</b> Still empty: ${miss.map(esc).join(', ')}.</div>`;
    toast(`${miss.length} field${miss.length === 1 ? ' is' : 's are'} still empty – nothing saved.`, 'bad', 7000);
    return;
  }
  busy(true, 'Saving to server…');
  try {
    let rec, changed = 0;
    if (CUR.rec) {
      const vals = {};
      for (const k of SAVE_KEYS) if (!sameVal(v[k], CUR.rec.v[k])) vals[k] = v[k];
      if (!sameVal(v.connType, CUR.rec.v.connType)) vals.connType = v.connType;
      changed = Object.keys(vals).length;
      if (changed) {
        rec = await DB.updateMaster(CUR.rec.v.app, vals);
        const what = isD(vals.bidir) ? 'released' : 'ro_updated';
        await DB.log(rec.v.app, what, what === 'released' ? { meter_date: isoD(vals.bidir.d) } : { fields: Object.keys(vals) });
      } else rec = CUR.rec;
    } else {
      const maxSr = S.mRows.reduce((m, r) => Math.max(m, numOr(r.v.sr)), 0);
      const nv = { sr: maxSr + 1, app: v.app, status: gedaVal(CUR.g, 'status') };
      for (const k of SAVE_KEYS) nv[k] = v[k];
      if (v.connType) nv.connType = v.connType;
      rec = CUR.inc ? await DB.updateIncomplete(CUR.inc.v.app, { ...nv, connType: v.connType }, true) : await insertOrRecover(nv); changed = 1;
      if (!rec) return;
      if (CUR.inc) setIncRows(S.incRows.filter(r => r.key !== rec.key));
      await DB.log(rec.v.app, isHT(v) ? 'ht_created' : 'ro_created', { ro_date: toCell('roDate', v.roDate), ...(CUR.inc ? { from: 'incomplete' } : {}) });
    }
    const i = S.mRows.findIndex(r => r.key === rec.key);
    if (i >= 0) S.mRows[i] = rec; else S.mRows.push(rec);
    S.mByKey.set(rec.key, rec); CUR.rec = rec; CUR.inc = null;
    busy(false);
    toast(changed ? `Saved ${esc(rec.v.app)}.` : 'No changes to save.', 'ok');
    if (withWord && RO_MODE !== 'ht') await makeRO(Object.assign({}, rec.v, v, { __key: CUR.key }), $('#f_rotype').value, $('#f_rofmt').value);
    closeRO(`<div class="note ok"><b>${esc(rec.v.app)}</b> ${changed ? 'saved' : 'has no changes'}${withWord && RO_MODE !== 'ht' ? ' and Word RO downloaded' : ''} – entry closed.</div>`);
    DB.loadActivity().then(() => isAdmin() && renderDash()).catch(() => { });
    refreshAll();
  } catch (e) { console.error(e); toast('Save failed: ' + esc(e.message), 'bad', 9000); }
  finally { busy(false); }
}
/** new RO / HT entry. If the application is already on the server (an earlier save whose reply was lost, or saved from another
    tab / computer), nothing is overwritten silently: same details = already saved; different = the user decides. */
async function insertOrRecover(nv) {
  try { return await DB.insertMaster(nv); }
  catch (e) {
    if (!/duplicate key/i.test(e.message)) throw e;
    const old = await DB.freshRow(CUR.key);
    if (!old) throw new Error('This application no. is already on the server in another form. Click Refresh and search it by consumer no.');
    if (isIncRow(old)) throw new Error('This application is now in Incomplete Files. Click Fetch to open it there.');
    const KEEP = new Set(['bidir', 'remark']);     // release status and pending reason may have been entered by the field office
    const diff = [...SAVE_KEYS, 'connType'].filter(k => !KEEP.has(k) && toCell(k, nv[k]) !== toCell(k, old.v[k]) && !sameVal(nv[k], old.v[k]));
    if (!diff.length) return old;
    const by = `${old.updatedBy || 'someone'}${old.updatedAt ? ' on ' + whenTxt(old.updatedAt) : ''}`;
    busy(false);
    if (confirm(`${old.v.app} is already saved on the server (by ${by}).\n\nDifferent from your screen: ${diff.map(k => MCOL[k] || EXTRA_COL[k]).join(', ')}\n\nOK = replace these with what is on your screen (release status is kept)\nCancel = change nothing`)) {
      busy(true, 'Saving to server…');
      return DB.updateMaster(old.v.app, Object.fromEntries(diff.map(k => [k, nv[k]])));
    }
    $('#roMsg').innerHTML = `<div class="note warn"><b>${esc(old.v.app)}</b> is already saved on the server (by ${esc(by)}). Nothing was changed. Click <b>Fetch</b> to open the saved entry.</div>`;
    window.scrollTo(0, 0); refreshAll(); return null;
  }
}
/** closes the open entry and goes back to the search box (msg = note shown above the search box) */
function closeRO(msg = '') {
  CUR = null; $('#roForm').style.display = 'none'; $('#roSearch').value = ''; $('#roMsg').innerHTML = msg; showIncList();
  window.scrollTo({ top: 0, behavior: 'smooth' }); $('#roSearch').focus();
}
async function wordOnly() {
  if (!CUR || RO_MODE === 'ht') return;
  try {
    const app = CUR.key, saved = !!CUR.rec;
    await makeRO(readForm(), $('#f_rotype').value, $('#f_rofmt').value);
    closeRO(`<div class="note ok">Word RO of <b>${esc(app)}</b> downloaded${saved ? '' : ' (not saved)'} – entry closed.</div>`);
  } catch (e) { console.error(e); toast('Could not make the Word file: ' + esc(e.message), 'bad'); }
}
function showSugg(list) {
  const el = $('#roSugg');
  if (!list.length) { el.style.display = 'none'; return; }
  el.innerHTML = list.map(s => `<div data-k="${esc(s.key)}">${s.label}</div>`).join(''); el.style.display = '';
}
function buildDatalists() {
  const cnt = k => { const m = new Map(); for (const r of S.mRows.slice(-800)) { const x = clean(r.v[k]).toUpperCase(); if (x) m.set(x, (m.get(x) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(e => e[0]); };
  const cntL = k => { const m = new Map(); for (const r of S.mRows.slice(-800)) for (const x0 of String(clean(r.v[k])).split(',')) { const x = clean(x0).toUpperCase(); if (x) m.set(x, (m.get(x) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(e => e[0]); };
  $('#dlPanel').innerHTML = cntL('pmake').map(x => `<option value="${esc(x)}">`).join('');
  $('#dlInv').innerHTML = cnt('imake').map(x => `<option value="${esc(x)}">`).join('');
}

/* ---------- Incomplete files: RO cannot be issued yet ---------- */
const INC_ACT = { inc_created: 'Added to Incomplete Files', inc_updated: 'Incomplete file updated', inc_removed: 'Removed from Incomplete Files' };
/** highlights every pending entry of the open form; returns their names */
function markMiss() {
  $$('#roForm .miss').forEach(el => el.classList.remove('miss'));
  const miss = validate(readForm());
  for (const id of validate.ids) { const el = $('#' + id); if (el) el.classList.add('miss'); }
  return miss;
}
/** the same check as validate(), made on a saved record (for the list and the Excel) */
function incMissing(v) {
  const miss = [], lt = !isHT(v), need = (ok, name) => { if (!ok) miss.push(name); }, has = k => clean(showVal(v[k])) !== '';
  const type = /^add$/.test(clean(v.roType)) ? 'add' : 'new';
  need(has('reg'), 'GEDA Registration No.'); need(has('cons'), 'Consumer No.'); need(has('name'), 'Name of consumer');
  need(has('cat'), 'Category'); need(has('tariff'), 'Tariff'); need(isNum(v.cl), 'Contract load'); need(has('msme') && (clean(v.msme) !== '-' || !lt), 'Applied under MSME');
  need(isNum(v.pv) && +v.pv > 0, 'PV capacity');
  if (type === 'add') need(isNum(v.ex) && +v.ex > 0, 'Existing PV (additional load)');
  for (const [k, n] of [['div', 'Division'], ['sdn', 'Sub-division'], ['addr', 'Address'], ['taluka', 'Taluka'], ['village', 'City/Village'], ['installer', 'Installer name'], ['cei', 'CEI approval'], ['agr', 'Agreement date']]) need(has(k), n);
  if (lt) for (const [k, n] of [['eurja', 'EURJA SR No.'], ['policy', 'Solar policy'], ['general', 'Settlement (General)']]) need(has(k), n);
  need(has('volt'), 'Voltage');
  const pan = panelSplit(v.pmake, v.pwatt, v.pnos), pos = x => isNum(x) && +x > 0;
  pan.forEach((r, i) => { const t = pan.length > 1 ? ` (panel ${i + 1})` : ''; need(r.m, 'Panel make' + t); need(pos(r.w), 'Module capacity' + t); need(pos(r.q), 'No. of modules' + t); });
  const inv = invSplit(v.imake, v.icap, v.isr);
  inv.forEach((r, i) => { const t = inv.length > 1 ? ` (inverter ${i + 1})` : ''; need(r.m, 'Inverter make' + t); need(pos(r.c), 'Inverter capacity' + t); if (lt) need(r.s, 'Inverter Sr. No.' + t); });
  const c = calcCharges({ type, cl: v.cl, pv: v.pv, ex: v.ex, gen: lt && numOr(v.genMeter) > 0 });
  for (const ch of CHG) {
    if (!lt && !HT_CHG.has(ch.k)) continue;
    if ((isNum(v[ch.k]) ? +v[ch.k] : ch.calc(c)) > 0) { const [no, d] = splitReceipt(v[ch.r]); need(no, ch.label + ' receipt no.'); need(d, ch.label + ' receipt date'); }
  }
  return miss;
}
const incDays = r => { const d = new Date(r.createdAt); return isNaN(d) ? '' : Math.max(0, todaySerial() - serialOf(d.getFullYear(), d.getMonth() + 1, d.getDate())); };
function showIncList() { $('#incList').style.display = INC && !CUR ? '' : 'none'; }
function renderInc() {
  const rows = [...S.incRows].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  $('#incCount').textContent = `${rows.length} incomplete file${rows.length === 1 ? '' : 's'} – not counted in pendency`;
  $('#incTable').innerHTML = `<thead><tr><th class="num" style="width:44px">#</th><th style="min-width:210px">Consumer</th><th>Sub-division</th><th class="num">PV kW</th><th>Added on</th><th class="num">Days</th><th style="min-width:260px">Pending entries</th><th style="min-width:180px">Reason RO not issued</th><th style="width:150px"></th></tr></thead><tbody>` +
    (rows.length ? rows.map((r, i) => {
      const v = r.v, m = incMissing(v), k = esc(r.key);
      return `<tr><td class="num muted">${i + 1}</td>
        <td><a href="#" data-open="${k}" class="cname">${esc(clean(v.name) || '(name not filled)')}</a><div class="small muted">${esc(clean(v.app))}${isHT(v) ? ' <span class="pill warn">HT</span>' : ''}</div><div class="small muted">Cons. No. ${esc(showVal(v.cons)) || '–'} · ${esc(clean(v.village))}</div></td>
        <td>${esc(sdnName(v))}<div class="small muted">${esc(clean(v.div))}</div></td><td class="num">${esc(showVal(v.pv))}</td>
        <td class="small">${esc(enteredTxt(r.createdAt))}</td><td class="num">${incDays(r)}</td>
        <td>${m.length ? `<b class="inc-n">${m.length} pending</b><div class="inc-miss">${m.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : '<span class="pill ok">All entries filled</span>'}</td>
        <td>${esc(clean(v.remark)) || '<span class="muted">–</span>'}</td>
        <td><div class="inc-act"><button type="button" class="btn sec sm" data-open="${k}">Open</button><button type="button" class="btn ok sm" data-incxfer="${k}">Transfer</button><button type="button" class="link" data-incdel="${k}">Remove</button></div></td></tr>`;
    }).join('') : '<tr><td colspan="9" class="empty">No incomplete files. Search an application above to add one.</td></tr>') + '</tbody>';
}
const incMissNote = m => m.length ? `<div class="note warn"><b>Saved in Incomplete Files. ${m.length} entr${m.length === 1 ? 'y is' : 'ies are'} still pending</b> (marked in red below): ${m.map(esc).join(', ')}</div>`
  : '<div class="note ok"><b>Saved in Incomplete Files. All entries are filled.</b> When every issue is cleared, click <b>Transfer to Release Order</b>.</div>';
/** saves the open incomplete file, complete or not; the form stays open with the pending entries highlighted */
async function saveInc() {
  if (!CUR || !INC) return false;
  renderPanel(panelRowsNow().filter(r => r.m || r.w || r.q)); renderInv(invRowsNow().filter(r => r.m || r.c || r.s));   // blank extra rows are not saved
  const v = readForm(), miss = markMiss();
  busy(true, 'Saving to server…');
  try {
    const nv = {}; for (const k of SAVE_KEYS) nv[k] = v[k];
    nv.connType = v.connType;
    const old = CUR.inc;
    let rec;
    if (old) rec = await DB.updateIncomplete(old.v.app, nv);
    else {
      try { rec = await DB.insertMaster({ ...nv, app: v.app, status: gedaVal(CUR.g, 'status') }); }
      catch (e) { throw /duplicate/i.test(e.message) ? new Error('This application is already on the server. Click Refresh and open it again.') : e; }
    }
    CUR.inc = rec; setIncRows([...S.incRows.filter(r => r.key !== rec.key), rec]);
    $('#roMsg').innerHTML = incMissNote(miss);
    $('#roState').innerHTML = '<span class="pill bad">Incomplete file</span>';
    $('#roSaveInfo').textContent = miss.length ? `Saved. ${miss.length} pending.` : 'Saved. All entries filled.';
    toast(miss.length ? `Saved. ${miss.length} entr${miss.length === 1 ? 'y' : 'ies'} still pending.` : 'Saved. All entries filled.', miss.length ? '' : 'ok');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    renderInc(); updateBadge();
    DB.log(rec.v.app, old ? 'inc_updated' : 'inc_created', { reason: v.remark, pending: miss.length }).then(() => DB.loadActivity()).then(() => isAdmin() && renderDash()).catch(() => { });
    return true;
  } catch (e) { console.error(e); toast('Save failed: ' + esc(e.message), 'bad', 9000); return false; }
  finally { busy(false); }
}
/** final decision: opens the file in Release Order / HT Connection. It is issued only when saved there. */
async function transferInc(key) {
  const rec = S.incByKey.get(key); if (!rec) return;
  const m = incMissing(rec.v), why = clean(rec.v.remark), to = isHT(rec.v) ? 'HT Connection' : 'Release Order';
  if (m.length) {
    if (!(INC && CUR && CUR.key === key)) { showPage('inc'); CUR = null; $('#roSearch').value = key; await fetchApp(); }
    markMiss();
    $('#roMsg').innerHTML = `<div class="note bad"><b>Cannot transfer yet.</b> Still pending: ${m.map(esc).join(', ')}.</div>`;
    toast(`${m.length} entr${m.length === 1 ? 'y' : 'ies'} still pending – not transferred.`, 'bad', 7000); window.scrollTo(0, 0); return;
  }
  if (!confirm(`Transfer ${rec.v.app} to ${to}?\n${why ? `\nReason noted: ${why}\nHas this been cleared?\n` : ''}\nIt opens in ${to} for a final check and is issued when you save it there.`)) return;
  CUR = null; showPage(isHT(rec.v) ? 'ht' : 'ro'); $('#roSearch').value = key; await fetchApp({ xfer: true });
}
async function removeInc(key) {
  const rec = S.incByKey.get(key); if (!rec) return;
  if (!confirm(`Remove ${rec.v.app} (${clean(rec.v.name)}) from Incomplete Files?\n\nThe entries made for it are deleted and cannot be brought back.`)) return;
  busy(true, 'Removing…');
  try {
    await DB.deleteIncomplete(rec.v.app); setIncRows(S.incRows.filter(r => r.key !== key)); renderInc(); updateBadge();
    toast(`${esc(rec.v.app)} removed from Incomplete Files.`, 'ok');
    DB.log(rec.v.app, 'inc_removed', { reason: clean(rec.v.remark) }).then(() => DB.loadActivity()).then(() => isAdmin() && renderDash()).catch(() => { });
  } catch (e) { toast('Not removed: ' + esc(e.message), 'bad', 9000); }
  finally { busy(false); }
}
function incExcel() {
  if (!S.incRows.length) return toast('No incomplete files.', 'bad');
  const H = ['Sr. No.', 'GEDA APPLICATION NO', 'Name of Division', 'Name of Sub Division', 'Consumer No.', 'Name of Consumer', 'PV Capacity', 'Existing PV Capacity (kW)', 'Sanctioned / Contract Load', 'City/Village', 'Installer Name', 'Added On', 'Days', 'No. of Pending Entries', 'Pending Entries', 'Reason RO Not Issued'];
  const rows = [...S.incRows].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const ws = XLSX.utils.aoa_to_sheet([H, ...rows.map((r, i) => { const v = r.v, m = incMissing(v); return [i + 1, clean(v.app), clean(v.div), sdnName(v), xnum(v.cons), clean(v.name), xnum(v.pv), xnum(v.ex), xnum(v.cl), clean(v.village), clean(v.installer), enteredTxt(r.createdAt), incDays(r), m.length, m.join(', '), clean(v.remark)]; })]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, styleSheet(ws, 'lt', { freezeX: 2, wrapCols: [5, 14, 15] }), 'Incomplete Files');
  saveXlsx(wb, `Solar Incomplete Files ${fmtD(todaySerial())}.xlsx`);
}

/* ---------- Pending release ---------- */
const PEND = { edits: new Map(), kind: 'lt' };   // key -> {date:'yyyy-mm-dd', reason}; kind 'lt' = Pending Release, 'ht' = HT Solar Pendency
const inKind = v => PEND.kind === 'ht' ? isHT(v) : !isHT(v);
function setPendKind(k) {
  if (k === PEND.kind) return;
  PEND.kind = k; buildPendFilters(); renderPend();
}
function pendLabels() {
  const ht = PEND.kind === 'ht';
  $('#pendHead').textContent = ht ? 'HT Solar Pendency' : 'Pending Release';
  $('#btnPendXls').textContent = ht ? 'Download HT Pendency Excel' : 'Download Pendency Excel';
}
function buildPendFilters() {
  const pend = S.mRows.filter(r => bidirState(r.v) === 'pending' && inKind(r.v));
  const divs = [...new Set(pend.map(r => clean(r.v.div)).filter(Boolean))].sort();
  const keep = $('#pDiv').value || localStorage.getItem('geda.pDiv') || '';
  $('#pDiv').innerHTML = '<option value="">All divisions</option>' + divs.map(d => `<option>${esc(d)}</option>`).join('');
  if (divs.includes(keep)) $('#pDiv').value = keep;
  buildSdnFilter();
}
function buildSdnFilter() {
  const dv = $('#pDiv').value, keep = $('#pSdn').value || localStorage.getItem('geda.pSdn') || '';
  const sd = [...new Set(S.mRows.filter(r => bidirState(r.v) === 'pending' && inKind(r.v) && (!dv || clean(r.v.div) === dv)).map(r => sdnName(r.v)).filter(Boolean))].sort();
  $('#pSdn').innerHTML = '<option value="">All sub-divisions</option>' + sd.map(d => `<option>${esc(d)}</option>`).join('');
  if (sd.includes(keep)) $('#pSdn').value = keep;
}
function pendRows() {
  const dv = $('#pDiv').value, sd = $('#pSdn').value, q = clean($('#pQ').value).toUpperCase(), age = $('#pAge').value, today = todaySerial();
  return S.mRows.filter(r => {
    if (bidirState(r.v) !== 'pending' || !inKind(r.v)) return false;
    if (dv && clean(r.v.div) !== dv) return false;
    if (sd && sdnName(r.v) !== sd) return false;
    if (age === '30') { const rs = roSerial(r.v); if (!rs || today - rs <= 30) return false; }
    if (q && !(r.key + ' ' + r.v.cons + ' ' + r.v.name + ' ' + r.v.village).toUpperCase().includes(q)) return false;
    return true;
  }).sort((a, b) => (roSerial(a.v) || 0) - (roSerial(b.v) || 0));
}
function renderPend() {
  const rows = pendRows(), today = todaySerial(), ht = PEND.kind === 'ht';
  const dLbl = ht ? 'Entry date' : 'RO date', mLbl = ht ? 'Released on' : 'Meter installed on';
  pendLabels();
  $('#pCount').textContent = `${rows.length} pending ${ht ? 'HT ' : ''}connection${rows.length === 1 ? '' : 's'}`;
  const eLbl = ht ? 'Entered on' : 'RO entered on', adm = isAdmin() && !ht;
  $('#pendTable').innerHTML = `<thead><tr><th style="width:44px" class="num">#</th><th>Consumer</th><th>Sub-division</th><th class="num">Contract load kW</th><th class="num">Existing PV kW</th><th class="num">${ht ? 'PV kW' : 'New / additional PV kW'}</th><th>${dLbl}</th><th>${eLbl}</th><th class="num">Days</th><th style="width:150px">${mLbl}</th><th style="min-width:240px">Reason for pending</th></tr></thead><tbody>` +
    (rows.length ? rows.map((r, i) => {
      const v = r.v, rs = roSerial(v), days = rs ? today - rs : '', e = PEND.edits.get(r.key) || {};
      const nm = esc(clean(v.name));
      const nameCell = isAdmin() ? `<a href="#" data-open="${esc(r.key)}" class="cname">${nm}</a>` : `<div class="cname">${nm}</div>`;
      const dayTxt = days !== '' ? (days > 30 ? `<span class="pill bad">${days}</span>` : days > 7 ? `<span class="pill warn">${days}</span>` : days) : '';
      return `<tr data-k="${esc(r.key)}" class="${PEND.edits.has(r.key) ? 'dirty' : ''}"><td class="num muted c-no">${i + 1}</td>
        <td class="c-cons">${nameCell}<div class="small muted">Cons. No. ${esc(v.cons)} · ${esc(clean(v.village))}</div>${adm ? `<button type="button" class="btn sec sm" style="margin-top:6px" data-roword="${esc(r.key)}">Download RO</button>` : ''}</td>
        <td data-l="Sub-division">${esc(sdnName(v))}<div class="small muted">${esc(clean(v.div))}</div></td>
        <td class="num" data-l="Contract load kW">${esc(showVal(v.cl))}</td>
        <td class="num" data-l="Existing PV kW">${numOr(v.ex) ? esc(showVal(v.ex)) : '<span class="muted">–</span>'}</td>
        <td class="num" data-l="${ht ? 'PV kW' : 'New / additional PV kW'}">${esc(showVal(v.pv))}</td>
        <td data-l="${dLbl}">${rs ? fmtD(rs) : ''}</td>
        <td data-l="${eLbl}" class="small">${r.enteredAt ? esc(enteredTxt(r.enteredAt)) : '<span class="muted">–</span>'}</td><td class="num" data-l="Days">${dayTxt}</td>
        <td data-l="${mLbl}" class="c-in"><input type="date" data-f="date" max="${isoD(today)}" value="${esc(e.date ?? '')}"></td>
        <td data-l="Reason for pending" class="c-in"><input data-f="reason" value="${esc(e.reason ?? clean(v.remark))}" placeholder="Reason if not released">${r.updatedBy && clean(v.remark) ? `<div class="who">${esc(r.updatedBy)} · ${whenTxt(r.updatedAt)}</div>` : ''}</td></tr>`;
    }).join('') : `<tr><td colspan="11" class="empty">No pending ${ht ? 'HT ' : ''}connections for this filter.</td></tr>`) + '</tbody>';
  updatePendBar();
}
/** admin: download the Word RO of a pending LT connection straight from the list */
async function pendWord(key, btn) {
  const rec = S.mByKey.get(key); if (!rec || isHT(rec.v)) return;
  const type = /^(add|new)$/.test(clean(rec.v.roType)) ? clean(rec.v.roType) : (numOr(rec.v.ex) > 0 ? 'add' : 'new');
  btn.disabled = true;
  try { await makeRO(Object.assign({}, rec.v, { __key: key }), type, 'auto'); }
  catch (e) { console.error(e); toast('Could not make the Word file: ' + esc(e.message), 'bad'); }
  finally { btn.disabled = false; }
}
function pendEdit(key, f, val) {
  const rec = S.mByKey.get(key); const e = PEND.edits.get(key) || {};
  e[f] = val;
  const changed = (e.date && e.date !== '') || (e.reason !== undefined && clean(e.reason) !== clean(rec.v.remark));
  if (changed) PEND.edits.set(key, e); else PEND.edits.delete(key);
  const tr = $(`#pendTable tr[data-k="${CSS.escape(key)}"]`); if (tr) tr.classList.toggle('dirty', PEND.edits.has(key));
  updatePendBar();
}
function updatePendBar() {
  const n = PEND.edits.size, rel = [...PEND.edits.values()].filter(e => e.date).length;
  $('#pendBar').classList.toggle('on', n > 0);
  $('#pendDirtyN').textContent = `${n} change${n === 1 ? '' : 's'}${rel ? ` · ${rel} to release` : ''}`;
}
async function savePend() {
  if (!PEND.edits.size) return;
  const name = clean($('#pBy').value), by = isAdmin() ? 'Admin – ' + S.email : 'Field – ' + name;
  if (!isAdmin() && name.length < 2) { toast('Enter your name & designation first.', 'bad'); $('#pBy').focus(); return; }
  if (!isAdmin()) localStorage.setItem('geda.by', name);
  const todo = [];
  for (const [key, e] of PEND.edits) {
    const rec = S.mByKey.get(key); if (!rec) continue;
    const s = e.date ? parseDateLoose(e.date) : null, rs = roSerial(rec.v);
    const dw = isHT(rec.v) ? 'release date' : 'meter date', rw = isHT(rec.v) ? 'entry date' : 'RO date';
    if (s && s > todaySerial()) { toast(`${esc(rec.v.app)}: ${dw} is in the future.`, 'bad'); return; }
    if (s && rs && s < rs && !confirm(`${rec.v.app}: ${dw} ${fmtD(s)} is before the ${rw} ${fmtD(rs)}. Save anyway?`)) continue;
    const reason = e.reason !== undefined && clean(e.reason) !== clean(rec.v.remark) ? clean(e.reason) : null;
    todo.push({ rec, iso: s ? isoD(s) : null, reason });
  }
  let ok = 0, fail = [];
  for (const [i, t] of todo.entries()) {
    busy(true, `Saving ${i + 1} / ${todo.length}…`);
    try { await DB.fieldUpdate(t.rec.v.app, t.iso, t.reason, by); ok++; PEND.edits.delete(t.rec.key); }
    catch (e) { fail.push(`${t.rec.v.app}: ${e.message}`); }
  }
  busy(false);
  if (ok) toast(`Saved ${ok} entr${ok === 1 ? 'y' : 'ies'}.`, 'ok');
  if (fail.length) toast('Not saved:<br>' + fail.map(esc).join('<br>'), 'bad', 12000);
  await reload();
}
function usePortalDates() {
  let n = 0;
  for (const r of pendRows()) { const pm = portalMeter(r); if (pm && pm.d) { const e = PEND.edits.get(r.key) || {}; if (!e.date) { e.date = isoD(pm.d); PEND.edits.set(r.key, e); n++; } } }
  renderPend(); toast(n ? `Filled ${n} meter date${n === 1 ? '' : 's'} from the portal. Check them, then click Save.` : 'No pending rows in this filter have a meter date on the portal.', n ? 'ok' : '');
}
function pendencySheet(rows, kind) {
  const today = todaySerial(), ht = kind === 'ht';
  const H = ['Name of Division', 'GEDA APPLICATION NO', 'Name of Sub Division', 'Consumer No.', 'Name of Consumer', 'PV Capacity', 'Existing PV Capacity (kW)', 'Sanctioned / Contract Load', 'City/Village', ht ? 'Entry Date' : 'Release Order Date', ht ? 'Entered On' : 'RO Entered On', ht ? 'Connection Released' : 'Bi-Directional meter installed', 'EURJA SR NO.', 'TARIFF', 'Reason for Pending', ht ? 'Days Pending' : 'Days since RO'];
  const n = x => xnum(x);
  const aoa = [H, ...rows.map(r => { const v = r.v, rs = roSerial(v); return [clean(v.div), clean(v.app), sdnName(v), n(v.cons), clean(v.name), n(v.pv), n(v.ex), n(v.cl), clean(v.village), rs ? fmtD(rs) : '', r.enteredAt ? enteredTxt(r.enteredAt) : '', 'Pending', showVal(v.eurja), clean(v.tariff), clean(v.remark), rs ? today - rs : '']; })];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [24, 24, 16, 14, 34, 9, 10, 10, 18, 12, 16, 12, 12, 9, 36, 8].map(w => ({ wch: w }));
  return styleSheet(ws, ht ? 'htpend' : 'pend', { freezeX: 0, wrapCols: [4, 14] });
}
function pendencyExcel() {
  const ht = PEND.kind === 'ht';
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, pendencySheet(pendRows(), PEND.kind), ht ? 'HT Pendency' : 'Pendency');
  const tag = $('#pSdn').value || $('#pDiv').value || 'All';
  saveXlsx(wb, safeName(`${ht ? 'HT Solar Pendency' : 'Solar Pendency'} ${tag} ${fmtD(todaySerial())}.xlsx`));
}

/* ---------- GEDA Charges page ---------- */
function renderChargesPage() {
  const type = $('input[name=cType]:checked').value;
  $('#cEXwrap').style.display = type === 'add' ? '' : 'none'; $('#cGenWrap').style.display = type === 'add' ? '' : 'none';
  $('#cPVlbl').firstChild.textContent = type === 'add' ? 'Additional PV capacity (kW)' : 'PV capacity applied (kW)';
  const cl = $('#cCL').value, pv = $('#cPV').value;
  if (!isNum(cl) || !isNum(pv)) { $('#chgOut').innerHTML = '<div class="muted">Enter contract load and PV capacity.</div>'; return; }
  const c = calcCharges({ type, cl, pv, ex: $('#cEX').value, gen: $('#cGen').checked });
  const line = (a, b, cls = '', code = '') => `<tr class="${cls}"><td>${a}</td><td>${code}</td><td class="num">${inr(b)}</td></tr>`;
  const sub1 = c.meter + c.smc + c.test + c.liability + c.gen;
  $('#chgOut').innerHTML = `<div class="row" style="margin-bottom:8px"><h2>Solar rooftop charges – ${type === 'add' ? 'Additional load' : 'New installation'}</h2><span class="spacer"></span><span class="muted small">${fmtD(todaySerial())}</span></div>
    <div class="small muted" style="margin-bottom:10px">Contract load ${c.cl} kW · ${type === 'add' ? `Existing PV ${c.ex} kW + Additional ${c.pv} kW = ${+c.total.toFixed(3)} kW` : `PV capacity ${c.pv} kW`}${$('#cApp').value ? ' · Application ' + esc($('#cApp').value) : ''}</div>
    <table class="t charges" style="max-width:720px"><thead><tr><th>Item</th><th>Group code</th><th class="num">Amount (Rs.)</th></tr></thead><tbody>
    ${line('Bi-directional meter', c.meter, '', codeOf('meter', c.meter))}${line(`GST / liability on meter @ ${RATES.gst}%`, c.meterGst, '', codeOf('meter', c.meter, true))}
    ${line('SMC box', c.smc, '', codeOf('smc', c.smc))}${line(`GST / liability on SMC @ ${RATES.gst}%`, c.smcGst, '', codeOf('smc', c.smc, true))}
    ${line('Meter testing', c.test, '', codeOf('test', c.test))}${line(`GST / liability on testing @ ${RATES.gst}%`, c.testGst, '', codeOf('test', c.test, true))}
    ${type === 'add' && c.gen ? line('Generation meter', c.gen) : ''}
    ${line('Sub-total: meter, SMC, testing', sub1, 'sub')}
    ${line('Connectivity charges', c.conn, 'sub', codeOf('conn', c.conn))}
    ${RATES.ssPct !== 100 && c.ssGross ? line(`System strengthening – Fix charge slab`, c.ssGross) : ''}
    ${line(RATES.ssPct !== 100 && c.ssGross ? `System strengthening charges @ ${RATES.ssPct}% of slab` : 'System strengthening charges', c.ss, 'sub')}
    ${line('Total to be recovered', c.grand, 'total')}
    </tbody></table>
    <div class="small muted" style="margin-top:8px">${c.notes.map(esc).join('<br>')}</div>`;
}
async function chargesFill() {
  const key = findApp($('#cApp').value); if (!key) return toast('Application not found.', 'bad');
  const rec = S.mByKey.get(key) || S.incByKey.get(key), g = S.geda.get(key);
  const val = k => { const x = rec ? rec.v[k] : ''; return x !== '' && x != null ? x : gedaVal(g, k); };
  $('#cApp').value = rec ? rec.v.app : g.__app;
  $('#cCL').value = numOr(val('cl')); $('#cPV').value = numOr(val('pv')); $('#cEX').value = numOr(val('ex'));
  $$('input[name=cType]').forEach(r => r.checked = r.value === (numOr(val('ex')) > 0 ? 'add' : 'new'));
  renderChargesPage();
}
function printCharges() { $$('section.page').forEach(s => s.classList.remove('printme')); $('#p-chg').classList.add('printme'); window.print(); }

/* ---------- settings & imports ---------- */
const SETF = ['seName', 'seDesig', 'circle', 'roPrefix', 'policy', 'settlement', 'fontSize', 'font', 'dresFrom'];
/** shows which letter format the RO will use (by RO date, unless chosen by hand) */
function fmtHint() {
  const el = $('#rofmtHint'); if (!el) return;
  const f = roFormat({ roDate: $('#f_roDate').value }, $('#f_rofmt').value);
  el.innerHTML = f === 'dres' ? '<span class="pill info">DRES Regulation 2026 letter</span>' : '<span class="pill">Old letter (RE Policy 2025)</span>';
}
function renderSettings() {
  SETF.forEach(k => $('#s_' + k).value = SET[k] ?? '');
  $('#rateEdit').innerHTML = Object.keys(DEFAULT_RATES).map(k => `<label class="f">${esc(RATE_LABELS[k] || k)}<input type="number" step="any" data-rate="${k}" value="${RATES[k]}"></label>`).join('');
  $('#phList').innerHTML = PH_KEYS.map(k => `<code>{${k}}</code>`).join(' ');
  for (const t of ['new', 'add']) KV.get('tpl_' + t).then(x => { $('#tpl' + (t === 'new' ? 'New' : 'Add')).textContent = x ? `${x.name} (uploaded ${x.when})` : 'Built-in format'; });
  for (const t of ['new', 'add']) KV.get('tpl_' + t + '_dres').then(x => { $('#tpl' + (t === 'new' ? 'New' : 'Add') + 'Dres').textContent = x ? `${x.name} (uploaded ${x.when})` : `Standard DRES 2026 template (${DRES_TPL[t].split('/').pop()})`; });
  if (isAdmin()) $('#srvInfo').textContent = `${S.mRows.length} ROs and ${S.gList.length} portal applications on the server.`;
}
async function readWorkbook(file) { return XLSX.read(await file.arrayBuffer(), { type: 'array', cellNF: true, cellText: false }); }
async function importPortal(file) {
  busy(true, 'Reading portal file…'); await tick();
  try {
    const wb = await readWorkbook(file);
    const { headers, rows, ts } = gedaRowsFromAoa(sheetRows(wb.Sheets[wb.SheetNames[0]]));
    busy(false);
    if (!confirm(`Replace portal data on the server with ${rows.length} applications from "${file.name}"?`)) return;
    await DB.upsertChunks('geda', rows, 'app_key', 'Uploading portal data');
    busy(true, 'Removing old portal rows…');
    await DB.check(await S.sb.from('geda').delete().lt('imported_at', ts));
    await DB.saveSetting('geda_headers', headers);
    await DB.log('', 'portal_import', { file: file.name, rows: rows.length });
    $('#portalInfo').textContent = `${rows.length} applications imported ${new Date().toLocaleString('en-IN')}`;
    await reload(); toast('Portal data updated.', 'ok');
  } catch (e) { console.error(e); toast('Import failed: ' + esc(e.message), 'bad', 9000); }
  finally { busy(false); }
}
async function importMasterFile(file) {
  busy(true, 'Reading Master file…'); await tick();
  try {
    const wb = await readWorkbook(file);
    const msh = wb.Sheets['Master'] ? ['Master'] : ['LT Connections', 'HT Connections'].filter(n => wb.Sheets[n]);
    if (!msh.length) throw new Error('No sheet named "Master" (or "LT Connections" / "HT Connections") in this file.');
    const master = msh.flatMap(n => masterRowsFromAoa(sheetRows(wb.Sheets[n])));
    const gd = wb.Sheets['GEDA FORMAT'] ? gedaRowsFromAoa(sheetRows(wb.Sheets['GEDA FORMAT'])) : null;
    const sdn = wb.Sheets['SDN Code'] ? sheetRows(wb.Sheets['SDN Code']).slice(1).filter(r => r[0] !== '' && r[1] !== '').map(r => ({ code: String(r[0]).trim(), name: clean(r[1]) })) : [];
    busy(false);
    if (!confirm(`Upload to server:\n• Master: ${master.length} ROs\n• GEDA FORMAT: ${gd ? gd.rows.length : 0} applications\n• SDN Code: ${sdn.length} sub-divisions\n\nROs already on the server with the same Application No. will be overwritten. Continue?`)) return;
    await DB.upsertChunks('master', master, 'app_no', 'Uploading Master');
    if (gd) { await DB.upsertChunks('geda', gd.rows, 'app_key', 'Uploading GEDA FORMAT'); await DB.saveSetting('geda_headers', gd.headers); }
    if (sdn.length) await DB.upsertChunks('sdn_code', sdn, 'code', 'Uploading SDN Code');
    await DB.log('', 'master_import', { file: file.name, master: master.length, geda: gd ? gd.rows.length : 0 });
    $('#masterInfo').textContent = `Imported ${master.length} ROs on ${new Date().toLocaleString('en-IN')}`;
    await reload(); toast('Master file imported.', 'ok', 6000);
  } catch (e) { console.error(e); toast('Import failed: ' + esc(e.message), 'bad', 10000); }
  finally { busy(false); }
}

/* ---------- wiring ---------- */
function init() {
  $('#btnLogin').onclick = () => isAdmin() ? doLogout() : openLogin();
  $('#btnRefresh').onclick = reload;
  $('#lgGo').onclick = doLogin; $('#lgCancel').onclick = () => $('#loginBox').style.display = 'none';
  $('#lgPass').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#btnCfgSave').onclick = () => { const url = $('#cfgUrl').value.trim(), key = $('#cfgKey').value.trim(); if (!url || !key) return; localStorage.setItem('geda.server', JSON.stringify({ url, key })); location.reload(); };
  $('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) showPage(b.dataset.p); };
  document.addEventListener('click', e => {
    const x = e.target.closest('[data-incxfer]'); if (x && isAdmin()) { transferInc(x.dataset.incxfer); return; }
    const rm = e.target.closest('[data-incdel]'); if (rm && isAdmin()) { removeInc(rm.dataset.incdel); return; }
    const o = e.target.closest('[data-open]'); if (o && isAdmin()) { e.preventDefault(); openRO(o.dataset.open); return; }
    const w = e.target.closest('[data-roword]'); if (w && isAdmin()) { e.preventDefault(); pendWord(w.dataset.roword, w); return; }
    const d = e.target.closest('[data-div]'); if (d) { e.preventDefault(); App.go('ht' in d.dataset ? 'htp' : 'pend', 0, d.dataset.div); return; }
    if (!e.target.closest('#roSugg') && e.target.id !== 'roSearch') $('#roSugg').style.display = 'none';
  });
  // RO
  $('#btnFetch').onclick = fetchApp;
  $('#roSearch').addEventListener('keydown', e => { if (e.key === 'Enter') fetchApp(); if (e.key === 'Escape') $('#roSugg').style.display = 'none'; });
  $('#roSearch').addEventListener('input', () => showSugg(searchApps($('#roSearch').value)));
  $('#roSugg').onclick = e => { const d = e.target.closest('[data-k]'); if (d) { $('#roSearch').value = d.dataset.k; fetchApp(); } };
  $('#btnClear').onclick = () => closeRO();
  $('#roForm').addEventListener('input', e => {
    const id = e.target.id;
    if (id.startsWith('c_')) { CUR.over[id.slice(2)] = 'user'; updateCalc(); }
    if (['f_cl', 'f_pv', 'f_ex', 'f_cat', 'f_tariff'].includes(id)) { updateCalc(); panelCheck(); }
    if (e.target.dataset.i) { syncInv(); panelCheck(); }
    if (e.target.dataset.p) { syncPanel(); panelCheck(); }
  });
  $('#roForm').addEventListener('input', e => e.target.classList && e.target.classList.remove('miss'));
  $('#roForm').addEventListener('change', e => e.target.classList && e.target.classList.remove('miss'));
  $('#btnPanAdd').onclick = () => { const r = panelRowsNow(); r.push({ m: '', w: '', q: '' }); renderPanel(r); const ins = $$('#panRows [data-p=m]'); ins[ins.length - 1].focus(); };
  $('#panRows').addEventListener('click', e => { if (!e.target.closest('[data-pandel]')) return; const i = $$('#panRows tr').indexOf(e.target.closest('tr')); const r = panelRowsNow(); r.splice(i, 1); renderPanel(r); panelCheck(); });
  $('#btnInvAdd').onclick = () => { const r = invRowsNow(); const last = r[r.length - 1] || {}; r.push({ m: last.m || '', c: '', n: 1, s: '' }); renderInv(r); const ins = $$('#invRows [data-i=c]'); ins[ins.length - 1].focus(); };
  $('#invRows').addEventListener('click', e => { if (!e.target.closest('[data-invdel]')) return; const tr = e.target.closest('tr'), i = $$('#invRows tr').indexOf(tr); const r = invRowsNow(); r.splice(i, 1); renderInv(r); panelCheck(); });
  $('#roForm').addEventListener('change', e => {
    const id = e.target.id;
    if (id === 'f_rotype' || id === 'f_gen') updateCalc();
    if (id === 'f_ctype') switchConnType(e.target.value);
    if (id === 'f_bidirSel') bidirUI();
    if (id === 'f_rcptAll') { for (const c of CHG) if (numOr($('#c_' + c.k).value) > 0) $('#d_' + c.k).value = e.target.value; }
    if (id.startsWith('d_') && e.target.value) for (const c of CHG) if (!$('#d_' + c.k).value && numOr($('#c_' + c.k).value) > 0) $('#d_' + c.k).value = e.target.value;
  });
  $('#chgRows').addEventListener('click', e => { const k = e.target.dataset.use; if (k) { delete CUR.over[k]; updateCalc(); } });
  $('#f_rofmt').onchange = fmtHint; $('#f_roDate').addEventListener('change', fmtHint);
  $('#btnSaveOnly').onclick = () => saveRO(false); $('#btnSaveWord').onclick = () => saveRO(true); $('#btnWordOnly').onclick = wordOnly;
  $('#btnTransfer').onclick = async () => { if (CUR && await saveInc()) transferInc(CUR.key); };
  $('#btnIncXls').onclick = incExcel;
  // pending
  $('#pDiv').onchange = () => { localStorage.setItem('geda.pDiv', $('#pDiv').value); buildSdnFilter(); renderPend(); };
  $('#pSdn').onchange = () => { localStorage.setItem('geda.pSdn', $('#pSdn').value); renderPend(); };
  $('#pAge').onchange = renderPend; $('#pQ').oninput = renderPend;
  $('#pendTable').addEventListener('change', e => { const tr = e.target.closest('tr[data-k]'); if (tr && e.target.dataset.f) pendEdit(tr.dataset.k, e.target.dataset.f, e.target.value); });
  $('#pendTable').addEventListener('input', e => { const tr = e.target.closest('tr[data-k]'); if (tr && e.target.dataset.f === 'reason') pendEdit(tr.dataset.k, 'reason', e.target.value); });
  $('#btnPendSave').onclick = savePend; $('#btnPendUndo').onclick = () => { PEND.edits.clear(); renderPend(); };
  $('#btnPendXls').onclick = pendencyExcel;
  // charges
  $('#p-chg').addEventListener('input', renderChargesPage); $('#p-chg').addEventListener('change', renderChargesPage);
  $('#btnCFill').onclick = chargesFill; $('#cApp').addEventListener('keydown', e => { if (e.key === 'Enter') chargesFill(); });
  // settings
  $('#btnSetSave').onclick = async () => { SETF.forEach(k => SET[k] = $('#s_' + k).value); try { await DB.saveSetting('letter', SET); toast('Settings saved.', 'ok'); } catch (e) { toast('Not saved: ' + esc(e.message), 'bad'); } };
  $('#btnRateSave').onclick = async () => { $$('[data-rate]').forEach(i => RATES[i.dataset.rate] = numOr(i.value)); try { await DB.saveSetting('rates', RATES); toast('Rates saved.', 'ok'); if (CUR) updateCalc(); } catch (e) { toast('Not saved: ' + esc(e.message), 'bad'); } };
  $('#btnRateReset').onclick = () => { RATES = { ...DEFAULT_RATES }; renderSettings(); toast('Default rates shown – click Save rates to keep them.'); };
  $$('input[data-tpl]').forEach(inp => inp.onchange = async e => { const f = e.target.files[0]; if (!f) return; await KV.set('tpl_' + inp.dataset.tpl, { name: f.name, when: new Date().toLocaleDateString('en-IN'), buf: await f.arrayBuffer() }); renderSettings(); toast('Template saved in this browser.', 'ok'); e.target.value = ''; });
  $$('[data-tplclear]').forEach(b => b.onclick = async () => { await KV.del('tpl_' + b.dataset.tplclear); renderSettings(); });
  $('#portalFile').onchange = e => { if (e.target.files[0]) importPortal(e.target.files[0]); e.target.value = ''; };
  $('#masterFile').onchange = e => { if (e.target.files[0]) importMasterFile(e.target.files[0]); e.target.value = ''; };
  $('#btnFullMaster').onclick = downloadFullMaster;
  $('#btnHTMaster').onclick = downloadHTMaster;
  window.addEventListener('beforeunload', e => { if (PEND.edits.size) { e.preventDefault(); e.returnValue = ''; } });
  boot();
}
window.App = {
  printCharges, S, DB, calcCharges, openRO,
  go(p, age, div) { showPage(p); if (p === 'pend' || p === 'htp') { if (div !== undefined) { $('#pDiv').value = div; buildSdnFilter(); } $('#pAge').value = age === 30 ? '30' : '0'; renderPend(); } }
};
document.addEventListener('DOMContentLoaded', init);
