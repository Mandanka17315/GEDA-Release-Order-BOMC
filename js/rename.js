/* ===================================================================
   js/rename.js – "Rename Scans" tab (admin).
   Open the folder of scanned Release Orders, preview each PDF, search
   the RO by GEDA Application No. and the file is renamed in place to:
     <GEDA App No>_<Consumer No>_<Consumer Name>_<Sub Division>.pdf
   Uses the browser File System Access API (Chrome / Edge on a PC).
   Without it (phone, Firefox) the renamed copy is downloaded instead.
   =================================================================== */
(function () {
  'use strict';
  const FS_OK = 'showDirectoryPicker' in window;
  const R = { dir: null, files: [], idx: -1, url: '', onlyTodo: true, last: null, hits: [] };

  /* ---------- naming ---------- */
  const part = s => String(s ?? '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/[\u0000-\u001F]/g, '').replace(/\s+/g, ' ').trim();
  const appPart = k => String(k ?? '').toUpperCase().replace(/\s+/g, '').replace(/[\\/]+/g, '-').replace(/[:*?"<>|]+/g, '');
  function recInfo(key) {
    const r = S.mByKey.get(key);
    if (r) { const v = r.v; return { key, cons: clean(v.cons), name: clean(v.name), sdn: sdnName(v) || clean(v.sdn), ro: clean(v.roNo), roDate: showVal(v.roDate), src: 'RO' }; }
    const g = S.geda.get(key);
    if (g) { const v = { cons: gv(g, 'Consumer No.'), sdn: gv(g, 'Sub-division') }; return { key, cons: clean(v.cons), name: clean(gName(g)), sdn: sdnName(v) || clean(v.sdn), ro: '', roDate: '', src: 'Portal' }; }
    return null;
  }
  function newName(info) {
    const sdn = part(info.sdn).replace(/\s*(O\s*&\s*M|S\/?D|SUB ?DIVISION)\s*$/i, '').trim() || part(info.sdn);
    return [appPart(info.key), part(info.cons), part(info.name), sdn].filter(Boolean).join('_').slice(0, 200) + '.pdf';
  }
  const isRenamed = n => /^GUJ-RT-/i.test(n);

  /* ---------- search (RO entries first, then portal) ---------- */
  function search(q) {
    q = clean(q).toUpperCase(); if (q.length < 3) return [];
    const qa = q.replace(/[\s\-]+/g, '').replace(/\\/g, '/'), out = [], seen = new Set();
    const add = (key, hay) => { if (out.length >= 15 || seen.has(key)) return; if (hay.includes(q) || hay.replace(/\s+/g, '').includes(qa)) { seen.add(key); out.push(key); } };
    for (const r of S.mRows) add(r.key, (r.key + ' ' + r.v.cons + ' ' + r.v.name + ' ' + r.v.roNo).toUpperCase());
    for (const g of S.gList) { const k = appKey(g.__app); add(k, (k + ' ' + gv(g, 'Consumer No.') + ' ' + gName(g)).toUpperCase()); }
    return out;
  }

  /* ---------- folder ---------- */
  async function pickFolder() {
    if (!FS_OK) { $('#rnPick').click(); return; }
    try {
      const dir = await window.showDirectoryPicker({ id: 'geda-scans', mode: 'readwrite' });
      await KV.set('rn_dir', dir); await openDir(dir);
    } catch (e) { if (e.name !== 'AbortError') toast('Could not open the folder: ' + esc(e.message), 'bad'); }
  }
  async function reopen() {
    const dir = await KV.get('rn_dir'); if (!dir) return pickFolder();
    try { if (await dir.requestPermission({ mode: 'readwrite' }) !== 'granted') return; await openDir(dir); }
    catch (e) { pickFolder(); }
  }
  async function openDir(dir) {
    R.dir = dir; R.files = [];
    for await (const [name, h] of dir.entries()) if (h.kind === 'file' && /\.pdf$/i.test(name)) R.files.push({ name, h });
    sortFiles(); $('#rnFolder').textContent = dir.name;
    R.idx = -1; renderList(); nextTodo(-1);
  }
  function filesPicked(list) {
    R.dir = null; R.files = [...list].filter(f => /\.pdf$/i.test(f.name)).map(f => ({ name: f.name, f }));
    sortFiles(); $('#rnFolder').textContent = R.files.length + ' files chosen'; R.idx = -1; renderList(); nextTodo(-1);
  }
  const sortFiles = () => R.files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const fileOf = async it => it.f || await it.h.getFile();

  /* ---------- list & preview ---------- */
  function renderList() {
    const done = R.files.filter(x => isRenamed(x.name)).length;
    $('#rnCount').textContent = R.files.length ? `${done} of ${R.files.length} renamed` : '';
    const rows = R.files.map((x, i) => ({ x, i })).filter(o => !R.onlyTodo || !isRenamed(o.x.name) || o.i === R.idx);
    $('#rnList').innerHTML = rows.length ? rows.map(({ x, i }) =>
      `<button class="rn-file${i === R.idx ? ' on' : ''}${isRenamed(x.name) ? ' done' : ''}" data-i="${i}" title="${esc(x.name)}">
        <span class="rn-ic">${isRenamed(x.name) ? '✓' : 'PDF'}</span><span class="rn-fn">${esc(x.name)}</span></button>`).join('')
      : `<div class="muted small" style="padding:14px">${R.files.length ? 'All files are renamed. Untick “Only not renamed” to see them.' : 'Open the folder that has the scanned Release Orders.'}</div>`;
  }
  async function show(i) {
    R.idx = i; renderList();
    const it = R.files[i]; if (R.url) URL.revokeObjectURL(R.url);
    if (!it) { R.url = ''; $('#rnFrame').replaceWith(Object.assign(document.createElement('iframe'), { id: 'rnFrame', title: 'PDF preview' })); $('#rnCur').textContent = ''; $('#rnEmpty').style.display = ''; return; }
    try {
      const f = await fileOf(it);
      R.url = URL.createObjectURL(new Blob([f], { type: 'application/pdf' }));
      setSrc(); $('#rnEmpty').style.display = 'none';
      $('#rnCur').textContent = it.name;
    } catch (e) { toast('Could not open ' + esc(it.name) + ': ' + esc(e.message), 'bad'); }
    const el = $(`#rnList [data-i="${i}"]`); if (el) el.scrollIntoView({ block: 'nearest' });
    $('#rnQ').value = ''; renderHits(); $('#rnQ').focus();
  }
  const ZOOMS = ['fit', '100', '125', '150', '200', '250', '300'];
  function setSrc() {
    if (!R.url) return;
    const z = $('#rnZoom').value;
    // navpanes=0 hides the thumbnail strip so the page gets the full width.
    // A new frame each time, so the built-in PDF viewer applies the new zoom.
    const u = R.url + '#navpanes=0&' + (z === 'fit' ? 'view=FitH' : 'zoom=' + z);
    const old = $('#rnFrame'), f = document.createElement('iframe');
    f.id = 'rnFrame'; f.title = 'PDF preview'; f.src = u;
    old.replaceWith(f);
  }
  function zoomStep(d) { const i = Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf($('#rnZoom').value) + d)); $('#rnZoom').value = ZOOMS[i]; zoomChanged(); }
  function zoomChanged() { try { localStorage.setItem('geda.rn.zoom', $('#rnZoom').value); } catch (e) { } setSrc(); }
  function setListOn(on) { $('#p-ren').classList.toggle('rn-nolist', !on); try { localStorage.setItem('geda.rn.list', on ? '1' : '0'); } catch (e) { } }
  function setFull(on) { document.body.classList.toggle('rn-full', on); $('#rnMax').innerHTML = on ? '✕ Exit full screen' : '⤢ Full screen'; }

  function nextTodo(from) {
    for (let i = from + 1; i < R.files.length; i++) if (!isRenamed(R.files[i].name)) return show(i);
    for (let i = 0; i <= from && i < R.files.length; i++) if (!isRenamed(R.files[i].name)) return show(i);
    show(R.files.length ? Math.max(0, Math.min(from, R.files.length - 1)) : -1);
  }

  /* ---------- search results ---------- */
  function renderHits() {
    const q = $('#rnQ').value; R.hits = search(q);
    const cur = R.files[R.idx];
    $('#rnHits').innerHTML = R.hits.map((k, n) => {
      const x = recInfo(k);
      return `<button class="rn-hit${n === 0 ? ' first' : ''}" data-k="${esc(k)}"${cur ? '' : ' disabled'}>
        <b>${esc(k)}</b> ${x.src === 'RO' ? `<span class="pill info">RO ${esc(x.ro)}</span>` : '<span class="pill">Portal only</span>'}
        <span class="rn-meta">${esc(x.cons)} · ${esc(x.name)} · ${esc(x.sdn)}</span>
        <span class="rn-new">${esc(newName(x))}</span></button>`;
    }).join('') || (clean(q).length >= 3 ? '<div class="muted small" style="padding:10px 2px">No application found.</div>' : '');
  }

  /* ---------- rename ---------- */
  async function exists(name) { try { await R.dir.getFileHandle(name); return true; } catch (e) { return false; } }
  async function freeName(name, self) {
    if (name === self || !(await exists(name))) return name;
    const base = name.replace(/\.pdf$/i, '');
    for (let n = 2; n < 100; n++) { const t = `${base}_${n}.pdf`; if (t === self || !(await exists(t))) return t; }
    throw new Error('Too many files with this name');
  }
  async function renameItem(it, target) {
    if (it.name === target) return target;
    const h = it.h;
    if (typeof h.move === 'function') {
      try { await h.move(target); it.name = target; return target; } catch (e) { console.warn('move() failed, copying instead', e); }
    }
    const f = await h.getFile();
    const nh = await R.dir.getFileHandle(target, { create: true });
    const w = await nh.createWritable(); await w.write(f); await w.close();
    await R.dir.removeEntry(it.name);
    it.h = nh; it.name = target; return target;
  }
  async function pick(key) {
    const it = R.files[R.idx]; if (!it) { toast('Choose a PDF first.', 'bad'); return; }
    const info = recInfo(key); if (!info) return;
    if (!info.cons || !info.name) { toast('Consumer no. or name is missing for ' + esc(key) + ' – fill it in the RO first.', 'bad'); return; }
    let target = newName(info);
    if (!R.dir) {                       // no folder access: download a renamed copy
      download(await fileOf(it), target); it.name = target; R.last = null;
      toast('Downloaded as <b>' + esc(target) + '</b>', 'ok'); renderList(); nextTodo(R.idx); return;
    }
    busy(true, 'Renaming…');
    try {
      const old = it.name;
      target = await freeName(target, old);
      await renameItem(it, target);
      R.last = { it, old };
      $('#rnUndo').style.display = '';
      $('#rnLast').innerHTML = `<span class="pill ok">Renamed</span> <span class="small">${esc(old)} → <b>${esc(target)}</b></span>`;
      if (target !== newName(info)) toast('A file with that name already exists, so this one was saved as <b>' + esc(target) + '</b>.', 'warn', 7000);
      sortFiles(); const i = R.files.indexOf(it); nextTodo(i);
    } catch (e) { console.error(e); toast('Rename failed: ' + esc(e.message) + '. Close the PDF if it is open in another program.', 'bad', 7000); }
    finally { busy(false); }
  }
  async function undo() {
    const l = R.last; if (!l || !R.dir) return;
    busy(true, 'Undoing…');
    try { const back = await freeName(l.old, l.it.name); await renameItem(l.it, back); R.last = null; $('#rnUndo').style.display = 'none'; $('#rnLast').innerHTML = `<span class="small muted">Name restored: ${esc(back)}</span>`; sortFiles(); show(R.files.indexOf(l.it)); }
    catch (e) { toast('Undo failed: ' + esc(e.message), 'bad'); }
    finally { busy(false); }
  }

  window.RenameScans = { openDir, newName, recInfo };

  /* ---------- wiring ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    if (!$('#p-ren')) return;
    if (!FS_OK) $('#rnNote').style.display = '';
    $('#rnOpen').onclick = pickFolder;
    $('#rnReopen').onclick = reopen;
    KV.get('rn_dir').then(d => { if (d && FS_OK) { $('#rnReopen').style.display = ''; $('#rnReopen').title = 'Open “' + d.name + '” again'; } });
    $('#rnPick').onchange = e => { if (e.target.files.length) filesPicked(e.target.files); e.target.value = ''; };
    $('#rnTodo').onchange = e => { R.onlyTodo = e.target.checked; renderList(); };
    $('#rnList').onclick = e => { const b = e.target.closest('[data-i]'); if (b) show(+b.dataset.i); };
    $('#rnQ').addEventListener('input', renderHits);
    $('#rnQ').addEventListener('keydown', e => {
      if (e.key === 'Enter' && R.hits.length) { e.preventDefault(); pick(R.hits[0]); }
      if (e.key === 'PageDown' || (e.key === 'ArrowDown' && e.altKey)) { e.preventDefault(); if (R.idx < R.files.length - 1) show(R.idx + 1); }
      if (e.key === 'PageUp' || (e.key === 'ArrowUp' && e.altKey)) { e.preventDefault(); if (R.idx > 0) show(R.idx - 1); }
    });
    $('#rnHits').onclick = e => { const b = e.target.closest('[data-k]'); if (b) pick(b.dataset.k); };
    $('#rnPrev').onclick = () => R.idx > 0 && show(R.idx - 1);
    $('#rnNext').onclick = () => R.idx < R.files.length - 1 && show(R.idx + 1);
    $('#rnUndo').onclick = undo;
    try { const z = localStorage.getItem('geda.rn.zoom'); if (z && ZOOMS.includes(z)) $('#rnZoom').value = z; } catch (e) { }
    try { if (localStorage.getItem('geda.rn.list') === '0') setListOn(false); } catch (e) { }
    $('#rnZoom').onchange = zoomChanged;
    $$('.rn-zoom [data-z]').forEach(b => b.onclick = () => zoomStep(b.dataset.z === '+' ? 1 : -1));
    $('#rnList2').onclick = () => setListOn($('#p-ren').classList.contains('rn-nolist'));
    $('#rnMax').onclick = () => setFull(!document.body.classList.contains('rn-full'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('rn-full')) setFull(false); });
    // leave full screen when another tab is opened
    const tabs = $('#tabs'); if (tabs) tabs.addEventListener('click', () => setFull(false));
  });
})();
