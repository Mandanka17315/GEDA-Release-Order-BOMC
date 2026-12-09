'use strict';
/* =========================================================================
   GEDA RO Tool – single-file offline app
   Reads/writes "Master File for GEDA Applications.xlsx" directly (Chrome/Edge)
   ========================================================================= */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const xesc = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// reverse of xesc: turns &amp; &lt; &gt; &quot; &apos; and &#NN; / &#xNN; back into characters (used when reading MERGEFIELD instructions)
const decodeXml = s => String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); try { return String.fromCodePoint(n); } catch (_) { return m; } }
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[k];
});
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const appKey = s => String(s ?? '').toUpperCase().replace(/\s+/g, '');
const numOr = (v, d = 0) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : d; };
const isNum = v => v !== '' && v !== null && v !== undefined && isFinite(Number(String(v).replace(/,/g, '')));
const fix2 = v => isNum(v) ? Number(v).toFixed(2) : String(v ?? '');
const inr = v => isNum(v) ? Number(v).toLocaleString('en-IN') : String(v ?? '');
const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();

/* ---------------- dates: Excel serial helpers ---------------- */
const EPOCH = Date.UTC(1899, 11, 30);
const isD = v => v && typeof v === 'object' && 'd' in v;
const serialOf = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 864e5);
const ymdOf = s => { const t = new Date(EPOCH + Math.round(s) * 864e5); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; };
const p2 = n => String(n).padStart(2, '0');
const fmtD = s => { if (s === '' || s == null) return ''; const [y, m, d] = ymdOf(s); return `${p2(d)}.${p2(m)}.${y}`; };
const isoD = s => { if (s === '' || s == null) return ''; const [y, m, d] = ymdOf(s); return `${y}-${p2(m)}-${p2(d)}`; };
const todaySerial = () => { const t = new Date(); return serialOf(t.getFullYear(), t.getMonth() + 1, t.getDate()); };
function parseDateLoose(v) { // returns serial or null
  if (v == null || v === '') return null;
  if (isD(v)) return v.d;
  if (typeof v === 'number') return v > 20000 && v < 80000 ? Math.floor(v) : null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return serialOf(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})/); if (m) { let y = +m[3]; if (y < 100) y += 2000; return serialOf(y, +m[2], +m[1]); }
  return null;
}
const showVal = v => isD(v) ? fmtD(v.d) : (v ?? '');

/* ---------------- small IndexedDB key-value store ---------------- */
const KV = {
  db: null,
  open() { return this.db || (this.db = new Promise((res, rej) => { const r = indexedDB.open('geda-ro-tool', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); },
  async get(k) { try { const db = await this.open(); return await new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); } catch (e) { return undefined; } },
  async set(k, v) { try { const db = await this.open(); await new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (e) { console.warn(e); } },
  async del(k) { try { const db = await this.open(); await new Promise(res => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = res; }); } catch (e) { } }
};

/* ---------------- settings & rates ---------------- */
const DEFAULT_RATES = {
  meter1: 1045, meter2: 1931, meter3: 2340,        // bi-directional meter  (≤6 / ≤40 / >40 kW, on max of CL & PV)
  smc1: 282, smc2: 698, smc3: 1121,                // SMC box
  test1: 1500, test2: 2000, test3: 3000,           // meter testing
  conn1: 1500, conn2: 10000, conn3: 50000,         // connectivity (≤6 / ≤100 / >100 kW of PV)
  ssNew12: 12000, ssNew20: 21000,                  // strengthening, new: 0 up to 6, ≤12, >12
  ssAdd2: 3500, ssAdd6: 6500, ssAdd12: 12000, ssAdd20: 21000, // full slab table used for additions
  ssPerKw: 1100,                                   // per kW above 20 kW
  ssPct: 25,                                       // strengthening (Fix charge slab) is charged at this % of the slab
  gen1: 1285, gen2: 3498, gen3: 4521,              // generation meter (≤6 / ≤40 / >40 kW total)
  gst: 18,
  /* group (item) codes – Rooftop Charges.xlsx › Sheet3. Slab 1 = single phase, 2 = three phase, 3 = CT operated; 0 = no code */
  c_meter1: 9602000259, c_meter2: 9602000260, c_meter3: 9602000261,
  c_meterGst1: 9602000274, c_meterGst2: 9602000277, c_meterGst3: 9602000280,
  c_smc1: 9602000262, c_smc2: 9602000263, c_smc3: 9602000264,
  c_smcGst1: 9602000275, c_smcGst2: 9602000278, c_smcGst3: 9602000281,
  c_test1: 9602000265, c_test2: 9602000266, c_test3: 9602000267,
  c_testGst1: 9602000276, c_testGst2: 9602000279, c_testGst3: 9602000282,
  c_conn1: 9602000257, c_conn2: 9602000258, c_conn3: 0
};
const RATE_LABELS = {
  meter1: 'Bi-dir meter ≤6 kW', meter2: 'Bi-dir meter 6–40 kW', meter3: 'Bi-dir meter >40 kW',
  smc1: 'SMC ≤6 kW', smc2: 'SMC 6–40 kW', smc3: 'SMC >40 kW',
  test1: 'Testing ≤6 kW', test2: 'Testing 6–40 kW', test3: 'Testing >40 kW',
  conn1: 'Connectivity ≤6 kW', conn2: 'Connectivity 6–100 kW', conn3: 'Connectivity >100 kW',
  ssNew12: 'Strengthening new 6–12 kW', ssNew20: 'Strengthening new >12 kW',
  ssAdd2: 'Strengthening slab ≤2 kW', ssAdd6: 'Strengthening slab 2–6 kW', ssAdd12: 'Strengthening slab 6–12 kW', ssAdd20: 'Strengthening slab >12 kW',
  ssPerKw: 'Strengthening per kW above 20', ssPct: 'Strengthening % of Fix charge slab', gen1: 'Generation meter ≤6 kW', gen2: 'Generation meter 6–40 kW', gen3: 'Generation meter >40 kW', gst: 'GST / liability %',
  c_meter1: 'Code – Bi-dir meter 1 phase', c_meter2: 'Code – Bi-dir meter 3 phase', c_meter3: 'Code – Bi-dir meter CT operated',
  c_meterGst1: 'Code – GST on meter 1 phase', c_meterGst2: 'Code – GST on meter 3 phase', c_meterGst3: 'Code – GST on meter CT operated',
  c_smc1: 'Code – SMC 1 phase', c_smc2: 'Code – SMC 3 phase', c_smc3: 'Code – SMC CT operated',
  c_smcGst1: 'Code – GST on SMC 1 phase', c_smcGst2: 'Code – GST on SMC 3 phase', c_smcGst3: 'Code – GST on SMC CT operated',
  c_test1: 'Code – Testing 1 phase', c_test2: 'Code – Testing 3 phase', c_test3: 'Code – Testing CT operated',
  c_testGst1: 'Code – GST on testing 1 phase', c_testGst2: 'Code – GST on testing 3 phase', c_testGst3: 'Code – GST on testing CT operated',
  c_conn1: 'Code – Connectivity ≤6 kW', c_conn2: 'Code – Connectivity 6–100 kW', c_conn3: 'Code – Connectivity >100 kW'
};
const DEFAULT_SETTINGS = {
  seName: 'B A GOHIL', seDesig: 'Superintending Engineer', circle: 'Baroda O&M Circle', roPrefix: '',
  policy: 'Renewable Energy Policy 2025', settlement: 'As per provisional agreement', fontSize: 11, font: 'Arial',
  dresFrom: '2026-12-05'   // ROs dated on/after this use the GERC DRES Regulation 2026 letter
};
let SET = { ...DEFAULT_SETTINGS }, RATES = { ...DEFAULT_RATES };
try { Object.assign(SET, JSON.parse(localStorage.getItem('geda.settings') || '{}')); } catch (e) { }
try { Object.assign(RATES, JSON.parse(localStorage.getItem('geda.rates') || '{}')); } catch (e) { }

/* ---------------- charges logic (Rooftop Charges › Estimate Sheet) ---------------- */
const slab3 = (x, a, b, c, lim1, lim2) => x < lim1 + 0.1 ? a : (x < lim2 + 0.1 ? b : c);
function meterSlab(x) { return slab3(x, RATES.meter1, RATES.meter2, RATES.meter3, 6, 40); }
function smcSlab(x) { return slab3(x, RATES.smc1, RATES.smc2, RATES.smc3, 6, 40); }
function testSlab(x) { return slab3(x, RATES.test1, RATES.test2, RATES.test3, 6, 40); }
function connSlab(x) { return x <= 0 ? 0 : slab3(x, RATES.conn1, RATES.conn2, RATES.conn3, 6, 100); }
function ssNew(t) { return (t < 6.1 ? 0 : (t < 12.1 ? RATES.ssNew12 : RATES.ssNew20)) + (t > 20 ? (t - 20) * RATES.ssPerKw : 0); }
function ssFull(t) { return (t < 2.1 ? RATES.ssAdd2 : t < 6.1 ? RATES.ssAdd6 : t < 12.1 ? RATES.ssAdd12 : RATES.ssAdd20) + (t > 20 ? (t - 20) * RATES.ssPerKw : 0); }
/** System strengthening (the "Fix Charge Slab") is recovered at RATES.ssPct % of the slab amount. */
function ssPart(gross) { return Math.round(gross * (RATES.ssPct ?? 100) / 100); }
function genSlab(t) { return t <= 0 ? 0 : (t <= 6 ? RATES.gen1 : (t <= 40 ? RATES.gen2 : RATES.gen3)); }
const gstOf = v => Math.round(v * RATES.gst / 100);
/** group code for a charge: finds which slab (1/2/3) the amount belongs to; gst = code of the GST line of that item */
function codeOf(item, amount, gst = false) {
  if (!amount) return '';
  for (const i of [1, 2, 3]) if (Number(RATES[item + i]) === Number(amount)) { const c = RATES['c_' + item + (gst ? 'Gst' : '') + i]; return c ? String(c) : ''; }
  return '';
}

/** type: 'new' | 'add'; cl = contract load; pv = applied (or additional) PV; ex = existing PV; gen = include generation meter */
function calcCharges({ type, cl, pv, ex, gen }) {
  cl = numOr(cl); pv = numOr(pv); ex = numOr(ex);
  const r = { type, cl, pv, ex, total: type === 'add' ? pv + ex : pv, notes: [] };
  if (type !== 'add') {
    const m = Math.max(cl, pv);
    r.meter = cl === 0 ? 0 : meterSlab(m);
    r.smc = cl === 0 ? 0 : smcSlab(pv);
    r.test = cl === 0 ? 0 : testSlab(m);
    r.conn = pv === 0 ? 0 : connSlab(pv);
    r.ssGross = Math.round(ssNew(pv));
    r.ss = ssPart(r.ssGross);
    r.gen = 0;
    r.notes.push(`Meter & testing slab on max(contract load, PV) = ${m} kW; SMC slab on PV ${pv} kW.`);
    if (pv < 6.1) r.notes.push('Strengthening charges nil up to 6 kW.');
    else if (RATES.ssPct !== 100) r.notes.push(`Strengthening = ${RATES.ssPct}% of the Fix charge slab Rs. ${inr(r.ssGross)} = Rs. ${inr(r.ss)}.`);
  } else {
    const t = pv + ex, mo = Math.max(cl, ex), mn = Math.max(cl, t);
    const ch = (o, n) => o === n ? 0 : Math.max(o, n);
    r.meter = cl === 0 ? 0 : ch(meterSlab(mo), meterSlab(mn));
    r.smc = cl === 0 ? 0 : ch(smcSlab(mo), smcSlab(mn));
    r.test = cl === 0 ? 0 : ch(testSlab(mo), testSlab(mn));
    r.conn = ch(connSlab(ex), connSlab(t));
    r.ssGross = t < 6 ? 0 : Math.round(ssFull(t) - ssFull(ex));
    r.ss = ssPart(r.ssGross);
    r.gen = gen ? genSlab(t) : 0;
    r.notes.push(`Total PV after addition ${+t.toFixed(3)} kW. Meter, SMC, testing and connectivity are charged only when the slab changes.`);
    r.notes.push(`Strengthening = slab for ${+t.toFixed(3)} kW (Rs. ${inr(Math.round(ssFull(t)))}) − slab for existing ${ex} kW (Rs. ${inr(Math.round(ssFull(ex)))}) = Rs. ${inr(r.ssGross)}.`);
    if (RATES.ssPct !== 100 && r.ssGross) r.notes.push(`Charged at ${RATES.ssPct}% of that = Rs. ${inr(r.ss)}.`);
  }
  r.meterGst = gstOf(r.meter); r.smcGst = gstOf(r.smc); r.testGst = gstOf(r.test);
  r.liability = r.meterGst + r.smcGst + r.testGst;
  r.meterSmc = r.meter + r.smc + r.gen;                 // Master col "Meter Charge + SMC Box Charge"
  r.grand = r.meterSmc + r.test + r.liability + r.conn + r.ss;
  return r;
}

/* ---------------- UI helpers ---------------- */
function toast(msg, cls = '', ms = 4200) { const d = document.createElement('div'); d.className = cls; d.innerHTML = msg; $('#toast').appendChild(d); setTimeout(() => d.remove(), ms); }
function busy(on, txt) { $('#busy').classList.toggle('on', !!on); if (txt) $('#busyTxt').textContent = txt; }
const tick = () => new Promise(r => setTimeout(r, 30));
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
const safeName = s => String(s).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 90);

/* ---------------- formatted Excel output (needs lib/xlsx.full.min.js = xlsx-js-style) ---------------- */
const XL_THEME = { lt: '1F4E78', ht: '833C0B', pend: '1F4E78', htpend: '833C0B' };   // header fill: blue for LT, brown for HT
/** Header row: bold white on a dark fill, wrapped and centred. Data rows: borders, banding, dates centred. */
function styleSheet(ws, theme = 'lt', o = {}) {
  if (!ws || !ws['!ref']) return ws;
  const rg = XLSX.utils.decode_range(ws['!ref']), head = XL_THEME[theme] || theme;
  const thin = c => ({ style: 'thin', color: { rgb: c } });
  const hb = { top: thin('FFFFFF'), bottom: thin('FFFFFF'), left: thin('FFFFFF'), right: thin('FFFFFF') };
  const db = { top: thin('C9D3E0'), bottom: thin('C9D3E0'), left: thin('C9D3E0'), right: thin('C9D3E0') };
  const font = { name: 'Arial', sz: 10, color: { rgb: '1F2937' } };
  const wrapCols = new Set(o.wrapCols || []);
  for (let r = rg.s.r; r <= rg.e.r; r++) {
    const band = r > 0 && r % 2 === 0;
    for (let c = rg.s.c; c <= rg.e.c; c++) {
      const a = XLSX.utils.encode_cell({ r, c });
      let cell = ws[a];
      if (!cell) { if (r === 0) continue; cell = ws[a] = { t: 's', v: '' }; }
      if (r === 0) {
        cell.s = { font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFF' } }, fill: { patternType: 'solid', fgColor: { rgb: head } },
          alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: hb };
        continue;
      }
      const isDate = cell.t === 'n' && cell.z && /y/i.test(cell.z), isNumC = cell.t === 'n' && !isDate;
      cell.s = { font, border: db, alignment: { vertical: 'top', horizontal: isDate ? 'center' : isNumC ? 'right' : 'left', wrapText: true } };
      if (band) cell.s.fill = { patternType: 'solid', fgColor: { rgb: 'F2F6FA' } };
      if (isNumC && o.money && o.money.has(c)) cell.z = '#,##0';
    }
  }
  // column widths from the contents (header words, then values; capped so long text wraps)
  const W = [];
  for (let c = rg.s.c; c <= rg.e.c; c++) {
    const h = ws[XLSX.utils.encode_cell({ r: 0, c })];
    let w = Math.max(8, ...String(h ? h.v : '').split(/\s+/).map(x => x.length + 2));
    for (let r = 1; r <= Math.min(rg.e.r, 1500); r++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (!cell || cell.v === '' || cell.v == null) continue;
      const len = cell.t === 'n' && cell.z && /y/i.test(cell.z) ? 11 : String(cell.v).length + 2;
      if (len > w) w = len;
    }
    W.push({ wch: Math.min(w, wrapCols.has(c) ? 36 : 30) });
  }
  ws['!cols'] = W;
  ws['!rows'] = [{ hpt: o.headH || 42 }];
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: rg.s.c }, e: { r: Math.max(rg.e.r, 1), c: rg.e.c } }) };
  ws.__freeze = { x: o.freezeX ?? 0, y: 1 };
  return ws;
}
/** Write the workbook and freeze the header row (and first columns) of each sheet, then download. */
async function saveXlsx(wb, name) {
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true, cellStyles: true });
  let blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  try {
    const zip = await JSZip.loadAsync(buf);
    for (let i = 0; i < wb.SheetNames.length; i++) {
      const fz = (wb.Sheets[wb.SheetNames[i]] || {}).__freeze; if (!fz) continue;
      const path = `xl/worksheets/sheet${i + 1}.xml`; const f = zip.file(path); if (!f) continue;
      let x = await f.async('string');
      const cell = XLSX.utils.encode_cell({ r: fz.y, c: fz.x });
      const pane = `<pane${fz.x ? ` xSplit="${fz.x}"` : ''} ySplit="${fz.y}" topLeftCell="${cell}" activePane="${fz.x ? 'bottomRight' : 'bottomLeft'}" state="frozen"/>`;
      const views = `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>`;
      if (/<sheetViews>[\s\S]*?<\/sheetViews>/.test(x)) x = x.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, views);
      else x = x.replace(/(<sheetFormatPr|<cols>|<sheetData)/, views + '$1');
      zip.file(path, x);
    }
    blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: blob.type });
  } catch (e) { console.warn('freeze panes not added', e); }
  download(blob, name);
}
