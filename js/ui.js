/* ===================================================================
   js/ui.js – app shell only (sidebar, mobile drawer, page titles).
   Adds no business logic and changes no data. Everything here is
   presentation; if this file is removed the app still works.
   =================================================================== */
(function () {
  'use strict';
  const q = s => document.querySelector(s);
  const body = document.body;
  const MOBILE = () => window.matchMedia('(max-width:1024px)').matches;

  /* ---------- collapse (desktop) ---------- */
  const KEY = 'geda.sidebar.collapsed';
  try { if (localStorage.getItem(KEY) === '1') body.classList.add('sb-collapsed'); } catch (e) { }
  const toggleBtn = q('#btnSbToggle');
  if (toggleBtn) toggleBtn.addEventListener('click', () => {
    const on = body.classList.toggle('sb-collapsed');
    toggleBtn.title = on ? 'Expand menu' : 'Collapse menu';
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { }
  });

  /* ---------- drawer (mobile) ---------- */
  const openDrawer = () => { body.classList.add('sb-open'); };
  const closeDrawer = () => { body.classList.remove('sb-open'); };
  const menu = q('#btnMenu'), scrim = q('#scrim');
  if (menu) menu.addEventListener('click', () => body.classList.contains('sb-open') ? closeDrawer() : openDrawer());
  if (scrim) scrim.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (body.classList.contains('sb-open')) closeDrawer();
  });
  const tabs = q('#tabs');
  if (tabs) tabs.addEventListener('click', e => { if (e.target.closest('button') && MOBILE()) closeDrawer(); });
  window.addEventListener('resize', () => { if (!MOBILE()) closeDrawer(); });

  /* ---------- hide the shell's nav when the app can't connect ---------- */
  if (tabs) new MutationObserver(() => {
    body.classList.toggle('nav-hidden', tabs.style.display === 'none');
  }).observe(tabs, { attributes: true, attributeFilter: ['style'] });

  /* ---------- page heading follows the active tab ---------- */
  const TITLES = {
    ro: ['Release Order', 'Fetch an application, fill in the details and generate the Word release order.'],
    ht: ['HT Connection', 'Record an HT solar connection. No Release Order is generated.'],
    inc: ['Incomplete Files', 'Files whose Release Order cannot be issued yet. They are not counted in pendency.']
  };
  const t = q('#roPageTitle'), sub = q('#roPageSub');
  if (tabs && t && sub) new MutationObserver(() => {
    const on = tabs.querySelector('button.on');
    const p = on && on.dataset.p;
    if (TITLES[p]) { t.textContent = TITLES[p][0]; sub.textContent = TITLES[p][1]; }
  }).observe(tabs, { subtree: true, attributes: true, attributeFilter: ['class'] });
})();
