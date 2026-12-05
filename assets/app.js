import { inspect, repack, createIdentity, importPrivateKey, parseCertificate, sha256, pngSize } from './rpk.js';
import { readZip, dataOf, crc32 } from './zip.js';

const BUILD = window.__PAGE_VERSION__ || '20261205180000';
const VERSION = { code: 2401, name: '2.4.1' };

(function syncVersion() {
  if (window.__PAGE_VERSION__ === BUILD) return;
  try {
    const key = `rpk-reload-${BUILD}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch { }
  const u = new URL(location.href);
  u.searchParams.set('v', BUILD);
  location.replace(u.toString());
})();

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const fmtSize = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const te = new TextEncoder();
const hexUpper = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
const raf = () => new Promise(r => requestAnimationFrame(() => r()));
const yieldToUI = () => new Promise(resolve => {
  if (typeof scheduler !== 'undefined' && typeof scheduler.yield === 'function') {
    scheduler.yield().then(resolve, resolve);
    return;
  }
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
  ch.port2.postMessage(0);
});

const PAGES = [
  { id: 'overview', label: '包', path: 'M12 2 3 6.5v11L12 22l9-4.5v-11L12 2zm0 2.2 6.5 3.2L12 10.6 5.5 7.4 12 4.2z' },
  { id: 'edit', label: '编辑', path: 'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z' },
  { id: 'toolbox', label: '工具箱', path: 'M21 6h-2.6l-1.2-1.8A2 2 0 0 0 15.5 3h-7a2 2 0 0 0-1.7 1.2L5.6 6H3a1 1 0 0 0-1 1v4h2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8h2V7a1 1 0 0 0-1-1zm-9 0h3l.8 1H11l.8-1z' },
  { id: 'history', label: '历史', path: 'M13 3a9 9 0 1 0 8.5 12h-2.2A7 7 0 1 1 13 5v3l4-4-4-4v3zm-1 5v5l4 2 .8-1.3-3.3-2V8H12z' },
  { id: 'settings', label: '设置', path: 'M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.38.12-.6l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.22-.07.46.12.6l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.38-.12.6l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.46-.12-.6l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z' },
];

const DEFAULT_SETTINGS = {
  theme: 'auto',
  optVerify: true,
  optWatch: true,
  record: true,
  storeFiles: true,
  autoIdentity: true,
  updAuto: true,
  updMirror: '',
  barTopBlur: false,
  barTopPx: 16,
  barNavBlur: false,
  barNavPx: 20,
  roundTop: false,
  barFloat: false,
};

const S = {
  pkg: null,
  identity: null,
  images: {},
  urls: new Map(),
  sizes: new Map(),
  tab: 'images',
  page: 0,
  fileName: '',
  busy: false,
  pending: null,
  dupes: null,
  layer: null,
  stale: false,
  lastExport: null,
  settings: { ...DEFAULT_SETTINGS },
  settingsView: 'main',
  idMode: 'auto',
  tbOs: 'os4',
  tbCatalog: null,
  history: [],
  fileEdits: {},
};

const ReleaseTool = { pkg: null, fileName: '', iconBytes: null, iconLabel: '不修改图标', iconUrl: '', lastExport: null, deviceType: 'normal', iconSizeMode: 'match', iconDimensions: null, iconMime: 'image/png' };
const RELEASE_ICONS = [
  ['aivs', '小爱同学'], ['bluetooth', '蓝牙'], ['camera', '遥控拍照'], ['card', '卡包'],
  ['centre', '设备融合中心'], ['code', '代码'], ['findphone', '找手机'], ['interconnect', '多端联动'],
  ['mijia', '米家'], ['music', '音乐'], ['mute', '手机静音'], ['weather', '天气'],
];

/* ---------- 提示 / 遮罩 ---------- */

let snackTimer = null;
function snack(text) {
  const bar = $('snackbar');
  bar.textContent = text;
  bar.classList.add('is-open');
  document.body.classList.add('snack-open');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => {
    bar.classList.remove('is-open');
    document.body.classList.remove('snack-open');
  }, 3800);
}

let scrimTimer = null;
function showScrim(text, sub = '') {
  clearTimeout(scrimTimer);
  scrimTimer = setTimeout(() => {
    $('scrimText').textContent = text;
    $('scrimSub').textContent = sub;
    $('scrim').hidden = false;
    document.body.classList.add('is-busy');
  }, 140);
}
function setScrimProgress(done, total, label) {
  if (!$('scrim') || $('scrim').hidden) return;
  const bar = $('scrimBar');
  bar.hidden = false;
  bar.firstElementChild.style.width = total ? `${Math.round(done / total * 100)}%` : '0%';
  if (label) $('scrimText').textContent = label;
  $('scrimSub').textContent = total ? `${done} / ${total}` : '';
}
function hideScrim() {
  clearTimeout(scrimTimer);
  $('scrim').hidden = true;
  $('scrimBar').hidden = true;
  $('scrimBar').firstElementChild.style.width = '0%';
  document.body.classList.remove('is-busy');
}

/* ---------- 保存 / 分享 ---------- */

const IN_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function download(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function saveBlob(name, bytes) {
  if (IN_TAURI) {
    try {
      const path = await window.__TAURI__.core.invoke('save_bytes', { name, base64: bytesToBase64(bytes) });
      if (path) snack(`已保存 ${String(path).split(/[\\/]/).pop()}`);
      return true;
    } catch (e) {
      snack(`保存失败：${e}`);
      return false;
    }
  }
  download(name, bytes);
  return true;
}

async function shareBlob(name, bytes) {
  if (IN_TAURI) {
    try {
      await window.__TAURI__.core.invoke('share_bytes', { name, base64: bytesToBase64(bytes) });
      return true;
    } catch (e) {
      snack(`分享失败：${e}`);
      return false;
    }
  }
  const file = new File([bytes], name, { type: 'application/octet-stream' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch { }
  }
  download(name, bytes);
  return true;
}

/* ---------- 本地存储：IndexedDB ---------- */

const DB_NAME = 'rpk-studio';
const DB_VER = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('history')) {
        const st = db.createObjectStore('history', { keyPath: 'id' });
        st.createIndex('at', 'at');
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'k' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function dbPut(store, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbAll(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function dbDel(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbClear(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

function saveSettings() {
  try { localStorage.setItem('rpk-settings', JSON.stringify(S.settings)); } catch { }
}

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem('rpk-settings') || '{}');
    S.settings = { ...DEFAULT_SETTINGS, ...raw };
  } catch {
    S.settings = { ...DEFAULT_SETTINGS };
  }
  const num = (v, d, a, b) => {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, a, b) : d;
  };
  S.settings.barTopPx = num(S.settings.barTopPx, 16, 4, 40);
  S.settings.barNavPx = num(S.settings.barNavPx, 20, 4, 40);
}

/* ---------- 历史记录 ---------- */

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function addHistory(rec, bytes) {
  if (!S.settings.record) return;
  const item = {
    id: uid(),
    at: Date.now(),
    kind: rec.kind,
    file: rec.file || '',
    pkg: rec.pkg || '',
    name: rec.name || '',
    version: rec.version || '',
    size: rec.size || 0,
    verified: rec.verified ?? null,
    hasBlob: Boolean(bytes) && S.settings.storeFiles,
  };
  if (item.hasBlob) item.blob = new Blob([bytes], { type: 'application/octet-stream' });
  await dbPut('history', item);
  await refreshHistory();
}

async function refreshHistory() {
  S.history = await dbAll('history');
  S.history.sort((a, b) => b.at - a.at);
  renderHistory();
  updateStorageHint();
}

function timeLabel(ts) {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return hm;
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}

function renderHistory() {
  const ul = $('histList');
  ul.textContent = '';
  $('histEmpty').hidden = S.history.length > 0;
  $('clearHistory').disabled = S.history.length === 0;

  for (const item of S.history) {
    const li = document.createElement('li');
    const btn = el('button', 'md-history__item');
    btn.type = 'button';

    const kind = el('span', `md-history__kind md-history__kind--${item.kind === 'export' ? 'export' : 'load'}`,
      item.kind === 'export' ? '导出' : '载入');

    const body = el('span', 'md-history__body');
    body.append(
      el('span', 'md-body-medium', item.pkg || item.file || '—'),
      el('span', 'md-history__meta',
        [item.name, item.version, item.size ? fmtSize(item.size) : '', item.hasBlob ? '' : '仅元数据'].filter(Boolean).join(' · ')),
    );
    btn.append(kind, body, el('span', 'md-history__time', timeLabel(item.at)));
    btn.addEventListener('click', () => openHistorySheet(item));
    li.appendChild(btn);
    ul.appendChild(li);
  }
}

function openHistorySheet(item) {
  const actions = [];
  if (item.hasBlob) {
    actions.push({
      label: '继续编辑',
      icon: 'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
      onPick: () => continueFromHistory(item),
    });
    actions.push({
      label: '另存为',
      icon: 'M11 3h2v9.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V3zM5 19h14v2H5z',
      onPick: async () => {
        const buf = new Uint8Array(await item.blob.arrayBuffer());
        await saveBlob(item.file || `${item.pkg || 'package'}.rpk`, buf);
      },
    });
  }
  actions.push({
    label: '删除记录',
    icon: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    danger: true,
    onPick: async () => {
      await dbDel('history', item.id);
      await refreshHistory();
      snack('已删除');
    },
  });
  openSheet(item.pkg || item.file || '记录', actions);
}

async function continueFromHistory(item) {
  if (!item.blob) { snack('这条记录没有保存文件'); return; }
  const buf = await item.blob.arrayBuffer();
  const file = new File([buf], item.file || 'restored.rpk', { type: 'application/octet-stream' });
  await loadFile(file, { fromHistory: true });
  goTo(1, true);
}

async function updateStorageHint() {
  const n = S.history.length;
  let bytes = 0;
  for (const h of S.history) if (h.blob) bytes += h.blob.size;
  const id = S.identity ? 1 : 0;
  $('histUsage').textContent = n ? `${n} 条记录 · ${fmtSize(bytes)}` : '暂无记录';
  $('storageHint').textContent = `${n} 条 · ${fmtSize(bytes)}${id ? ' · 已保存身份' : ''}`;
  $('stUsage').textContent = '';
  $('stUsage').append(
    el('dt', null, '历史'), el('dd', null, `${n} 条 · ${fmtSize(bytes)}`),
    el('dt', null, '签名'), el('dd', null, id ? '已保存' : '未保存'),
  );
}

/* ---------- 导航 ---------- */

function buildNav() {
  const icon = p => `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${p}"/></svg>`;
  const html = PAGES.map((v, i) => `
    <button class="md-nav-item" type="button" data-page="${v.id}" data-index="${i}" aria-current="${i === 0 ? 'page' : 'false'}" aria-label="${v.label}">
      <span class="md-nav-item__icon">${icon(v.path)}</span>
      <span class="md-nav-item__label">${v.label}</span>
    </button>`).join('');
  $('rail').innerHTML = html;
  $('navBar').innerHTML = html;

  for (const root of [$('rail'), $('navBar')]) {
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-index]');
      if (!b) return;
      goTo(Number(b.dataset.index), true);
      showNavBar();
    });
  }
}

function pageWidth() {
  return $('pager').clientWidth || 1;
}

function setTrack(x, animate) {
  const track = $('track');
  const pager = $('pager');
  if (pager.scrollLeft) pager.scrollLeft = 0;
  track.style.transition = animate ? 'transform .34s cubic-bezier(.2, 0, 0, 1)' : 'none';
  track.style.transform = `translate3d(${x}px, 0, 0)`;
}

function goTo(index, animate = true) {
  index = clamp(index, 0, PAGES.length - 1);
  S.page = index;
  if (S.settingsView === 'appearance') closeAppearancePane(true);
  setTrack(-index * pageWidth(), animate);
  for (const b of document.querySelectorAll('.md-nav-item')) {
    b.setAttribute('aria-current', Number(b.dataset.index) === index ? 'page' : 'false');
  }
  $('topTitle').textContent = PAGES[index].label;
  showNavBar();
  if (index === 1 && S.stale) {
    S.stale = false;
    if (S.tab === 'files') renderFiles(); else renderImages();
  }
  if (index === 3) refreshHistory();
  if (index === 4) renderSettingsPage();
}

/* ---------- 横向手势 ---------- */

let swipe = null;

function swipeTarget(e) {
  if (S.layer) return false;
  const t = e.target;
  if (!t.closest) return false;
  if (t.closest('input, textarea, select, .md-slider, .md-segmented, [data-no-swipe]')) return false;
  return true;
}

$('pager').addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!swipeTarget(e)) return;
  swipe = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    t: performance.now(),
    axis: null,
    base: -S.page * pageWidth(),
    dx: 0,
  };
}, { passive: true });

$('pager').addEventListener('pointermove', e => {
  if (!swipe || e.pointerId !== swipe.id) return;
  const dx = e.clientX - swipe.x;
  const dy = e.clientY - swipe.y;

  if (!swipe.axis) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    swipe.axis = Math.abs(dx) > Math.abs(dy) * 1.1 ? 'x' : 'y';
    if (swipe.axis === 'y') { swipe = null; return; }
    try { $('pager').setPointerCapture(e.pointerId); } catch { }
    document.body.classList.add('is-swiping');
  }

  e.preventDefault();
  let off = swipe.base + dx;
  const atEdge = (S.page === 0 && dx > 0) || (S.page === PAGES.length - 1 && dx < 0);
  if (atEdge) off = swipe.base + dx * 0.32;
  swipe.dx = dx;
  setTrack(off, false);
}, { passive: false });

function endSwipe(e) {
  if (!swipe || (e && e.pointerId !== swipe.id)) return;
  const s = swipe;
  swipe = null;
  document.body.classList.remove('is-swiping');
  if (s.axis !== 'x') return;

  const dx = s.dx || 0;
  if (Math.abs(dx) > 8) suppressClick = true;
  const dt = Math.max(1, performance.now() - s.t);
  const v = dx / dt;
  const w = pageWidth();
  let next = S.page;

  if (dx < -w * 0.22 || v < -0.45) next = S.page + 1;
  else if (dx > w * 0.22 || v > 0.45) next = S.page - 1;

  goTo(clamp(next, 0, PAGES.length - 1), true);
}

$('pager').addEventListener('pointerup', endSwipe);
$('pager').addEventListener('pointercancel', () => {
  document.body.classList.remove('is-swiping');
  if (swipe) { const p = S.page; swipe = null; setTrack(-p * pageWidth(), true); }
});

let suppressClick = false;
document.addEventListener('click', e => {
  if (!suppressClick) return;
  suppressClick = false;
  e.stopPropagation();
  e.preventDefault();
}, true);

/* ---------- 顶栏与底栏收放 ---------- */

const navBar = $('navBar');
let navHidden = false;

function hideNavBar() {
  if (navHidden) return;
  navHidden = true;
  navBar.classList.add('is-hidden');
  $('topBar').classList.add('is-hidden');
}

function showNavBar() {
  if (!navHidden) return;
  navHidden = false;
  navBar.classList.remove('is-hidden');
  $('topBar').classList.remove('is-hidden');
}

for (const page of document.querySelectorAll('.md-page')) {
  let last = 0;
  let ticking = false;
  page.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (S.layer) return;
      const y = page.scrollTop;
      const dy = y - last;
      last = y;
      if (y < 12) { showNavBar(); return; }
      const atBottom = y + page.clientHeight >= page.scrollHeight - 12;
      if (atBottom) { showNavBar(); return; }
      if (dy > 8) hideNavBar();
      else if (dy < -8) showNavBar();
    });
  }, { passive: true });
}

/* ---------- 二级页面 ---------- */

function layerEl(name) {
  return document.querySelector(`.md-layer[data-layer="${name}"]`);
}

function showLayer(name) {
  const el = layerEl(name);
  if (!el) return;
  S.layer = name;
  el.classList.add('is-open');
  el.setAttribute('aria-hidden', 'false');
  hideNavBar();
  syncBackBtn();
  history.pushState({ layer: name }, '', location.href);
}

function hideLayer(name) {
  const el = layerEl(name);
  if (!el) return;
  el.classList.remove('is-open');
  el.setAttribute('aria-hidden', 'true');
  if (S.layer === name) S.layer = null;
  syncBackBtn();
  showNavBar();
}

function openLayer(name) {
  showLayer(name);
}

function closeLayer() {
  if (!S.layer) return;
  const name = S.layer;
  hideLayer(name);
  if (history.state && history.state.layer) {
    try { history.back(); } catch { }
  }
}

function syncBackBtn() {
  $('backBtn').hidden = !(S.layer || S.settingsView === 'appearance');
}

$('backBtn').addEventListener('click', () => {
  if (S.layer) { closeLayer(); return; }
  closeAppearancePane();
});

window.addEventListener('popstate', () => {
  if (S.layer) {
    const name = S.layer;
    hideLayer(name);
  } else if (S.settingsView === 'appearance') {
    closeAppearancePane(true);
  }
});

/* ---------- 设置 · 外观子页 ---------- */

function openAppearancePane() {
  if (S.settingsView === 'appearance') return;
  const page = document.querySelector('.md-page[data-page="settings"]');
  S.settingsScroll = page ? page.scrollTop : 0;
  S.settingsView = 'appearance';
  $('settingsMain').hidden = true;
  $('appearancePane').hidden = false;
  $('topTitle').textContent = '顶栏与底栏';
  syncBackBtn();
  if (page) page.scrollTop = 0;
  renderAppearance();
  history.pushState({ view: 'appearance' }, '', location.href);
}

function closeAppearancePane(fromPop = false) {
  if (S.settingsView !== 'appearance') return;
  S.settingsView = 'main';
  $('appearancePane').hidden = true;
  $('settingsMain').hidden = false;
  $('topTitle').textContent = PAGES[4].label;
  syncBackBtn();
  const page = document.querySelector('.md-page[data-page="settings"]');
  if (page) page.scrollTop = S.settingsScroll || 0;
  if (!fromPop) {
    try { history.back(); } catch { }
  }
}

/* ---------- 底部弹层 ---------- */

let sheetOpen = false;
let sheetTimer = null;

function openSheet(title, items) {
  document.body.classList.add('sheet-open');
  $('sheetTitle').textContent = title;
  const list = $('sheetList');
  list.textContent = '';

  for (const it of items) {
    const b = el('button', 'md-sheet-item' + (it.danger ? ' is-danger' : ''));
    b.type = 'button';
    if (it.icon) {
      const span = el('span', 'md-sheet-item__icon');
      span.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${it.icon}"/></svg>`;
      b.appendChild(span);
    }
    b.appendChild(el('span', 'md-grow', it.label));
    b.addEventListener('click', async () => {
      closeSheet();
      await it.onPick();
    });
    list.appendChild(b);
  }

  clearTimeout(sheetTimer);
  $('sheetScrim').hidden = false;
  requestAnimationFrame(() => {
    $('sheetScrim').classList.add('is-open');
    $('sheet').classList.add('is-open');
    $('sheet').setAttribute('aria-hidden', 'false');
  });
  sheetOpen = true;
}

function closeSheet() {
  if (!sheetOpen) return;
  sheetOpen = false;
  document.body.classList.remove('sheet-open');
  $('sheet').classList.remove('is-open');
  $('sheetScrim').classList.remove('is-open');
  $('sheet').setAttribute('aria-hidden', 'true');
  clearTimeout(sheetTimer);
  sheetTimer = setTimeout(() => { $('sheetScrim').hidden = true; }, 220);
}

$('sheetScrim').addEventListener('click', closeSheet);

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (sheetOpen) { closeSheet(); return; }
  if (S.layer) closeLayer();
});

/* ---------- 概览 ---------- */

function setChip(state, text) {
  const chip = $('badge');
  chip.className = `md-chip${state ? ' is-' + state : ''}`;
  chip.textContent = text;
}

function renderKV() {
  const kv = $('kv');
  kv.textContent = '';
  const rows = S.pkg ? [
    ['包名', S.pkg.manifest?.package || '—'],
    ['名称', S.pkg.manifest?.name || '—'],
    ['版本', S.pkg.manifest?.versionName || '—'],
    ['版本号', String(S.pkg.manifest?.versionCode ?? '—')],
    ['页面', String(S.pkg.manifest?.pages?.length ?? '—')],
    ['文件', `${S.pkg.entries.length}`],
    ['图片', `${S.pkg.images.length}`],
    ['体积', fmtSize(S.pkg.bytes.length)],
  ] : [
    ['包名', '—'], ['名称', '—'], ['版本', '—'], ['版本号', '—'],
    ['页面', '—'], ['文件', '—'], ['图片', '—'], ['体积', '—'],
  ];
  for (const [k, v] of rows) kv.append(el('dt', null, k), el('dd', null, v));
}

function renderVerify() {
  const box = $('verify');
  box.textContent = '';
  if (!S.pkg) {
    box.appendChild(el('p', 'md-body-small md-muted', '载入包后显示校验结果'));
    return;
  }
  const v = S.pkg.verify;
  const row = (label, ok, text) => {
    const r = el('div', 'md-row md-row--between');
    r.append(el('span', 'md-body-small md-muted', label), el('span', `md-chip${ok ? ' is-ok' : ' is-bad'}`, text));
    box.appendChild(r);
  };
  if (!v) {
    row('签名块', false, '不存在');
    return;
  }
  row('RSA 验签', v.rsaOk, v.rsaOk ? '通过' : '失败');
  row('三段摘要', v.digestOk, v.digestOk ? '匹配' : '不匹配');
  row('文件摘要', v.badFiles === 0, v.badFiles === 0 ? `${v.fileCount} 项一致` : `${v.badFiles} 项异常`);
  if (S.pkg.sig?.certDer) {
    const info = el('p', 'md-body-small md-muted');
    info.textContent = `证书：${S.pkg.verify.cert?.cn || '未知'} · ${S.pkg.sig.signature.length * 8} 位签名`;
    box.appendChild(info);
  }
}

function renderNotice() {
  const box = $('notice');
  const pkg = S.pkg;
  if (!pkg) { box.hidden = true; return; }
  const emb = pkg.embedded;
  if (!emb || !emb.text) { box.hidden = true; return; }
  const cur = String(pkg.manifest?.versionCode ?? '');
  const old = (emb.text.match(/"versionCode":(\d+)/) || [])[1];
  if (old && cur && old !== cur) {
    box.hidden = false;
    box.textContent = `注意：${emb.source} 内嵌的版本号仍为 ${old}，外层已改为 ${cur}。字节码不会随 JSON 一起变。`;
  } else {
    box.hidden = true;
  }
}

/* ---------- 编辑页 ---------- */

const entryByName = n => S.pkg?.entries.find(e => e.name === n) || null;
const imageBytes = n => S.images[n] || (entryByName(n) ? dataOf(entryByName(n)) : null);
const iconName = () => (S.pkg?.manifest?.icon || '/common/icon.png').replace(/^\//, '');

function imgMeta(name) {
  const fromSize = S.sizes.get(name);
  if (fromSize) return fromSize;
  const meta = S.pkg?.images.find(i => i.name === name);
  if (!meta) return null;
  if (!meta.w) {
    try {
      const d = imageBytes(name);
      const wh = d ? pngSize(d) : null;
      if (wh) actualSize(name, wh);
      return { w: wh?.w || 0, h: wh?.h || 0 };
    } catch { return { w: 0, h: 0 }; }
  }
  return { w: meta.w, h: meta.h };
}

function actualSize(name, wh) {
  S.sizes.set(name, { w: wh.w, h: wh.h });
}

function renderForm() {
  const m = S.pkg?.manifest;
  const on = Boolean(m);
  for (const [id, val] of [['fName', m?.name], ['fPackage', m?.package], ['fVersionName', m?.versionName], ['fVersionCode', m?.versionCode]]) {
    const node = $(id);
    node.disabled = !on;
    node.value = val ?? '';
  }
  $('pickIcon').disabled = !on;
  $('search').disabled = !on;
  $('openAdvancedEditor').disabled = !on;
  updateFab();
  renderIcon();
  if (!on) $('detailState').textContent = '载入包后可编辑';
  else renderDirty();
}

function renderIcon() {
  const box = $('iconPreview');
  box.textContent = '';
  const name = iconName();
  const bytes = S.pkg ? imageBytes(name) : null;
  if (!bytes) {
    box.appendChild(el('span', 'md-body-small md-muted', '无'));
    $('iconHint').textContent = '—';
    return;
  }
  const meta = imgMeta(name);
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  img.onload = () => URL.revokeObjectURL(img.src);
  box.appendChild(img);
  $('iconHint').textContent = meta?.w ? `${meta.w} × ${meta.h} PNG` : 'PNG';
}

function renderDirty() {
  if (!S.pkg) { $('detailState').textContent = '载入包后可编辑'; return; }
  const dirty = Object.keys(S.images).length;
  const fileDirty = Object.keys(S.fileEdits).length;
  const m = collectPatch().manifest;
  const changed = m.name !== S.pkg.manifest.name || m.package !== S.pkg.manifest.package
    || m.versionName !== S.pkg.manifest.versionName || Number(m.versionCode) !== Number(S.pkg.manifest.versionCode);
  $('detailState').textContent = (changed || dirty || fileDirty)
    ? `已修改${dirty ? ` · ${dirty} 张图` : ''}${fileDirty ? ` · ${fileDirty} 个文件` : ''}，导出时生效`
    : '与包内一致';
  updateFab();
}

function collectPatch() {
  const base = S.pkg?.manifest || {};
  const m = { ...base };
  m.name = $('fName').value.trim();
  m.package = $('fPackage').value.trim();
  m.versionName = $('fVersionName').value.trim();
  m.versionCode = Number($('fVersionCode').value);

  const watch = S.pkg?.watch
    ? { ...S.pkg.watch, name: m.name, package: m.package, versionName: m.versionName, versionCode: m.versionCode }
    : null;
  const changed = (a, b) => JSON.stringify(a) !== JSON.stringify(b);

  return {
    manifestText: S.pkg && changed(S.pkg.manifest, m) ? JSON.stringify(m, null, 2) + '\n' : null,
    watchText: (S.settings.optWatch && watch && changed(S.pkg.watch, watch)) ? JSON.stringify(watch, null, 2) + '\n' : null,
    images: S.images,
    files: S.fileEdits,
    manifest: m,
  };
}

function validate(m) {
  if (!m.name) return '应用名称不能为空';
  if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(m.package)) return '包名格式不对，应类似 com.example.app';
  if (!m.versionName) return '版本名不能为空';
  if (!Number.isInteger(m.versionCode) || m.versionCode <= 0) return '版本号需为正整数';
  return null;
}


/* ---------- 进阶文件管理器 ---------- */

const Adv = {
  path: '',
  selected: '',
  mode: 'text',
  original: null,
  dirty: false,
  editing: false,
  previewUrl: '',
  isImage: false,
};

function updateAdvancedSummary() {
  const box = $('advancedSummary');
  const btn = $('openAdvancedEditor');
  if (!box || !btn) return;
  if (!S.pkg) {
    box.textContent = '载入包后可查看和编辑全部文件';
    btn.disabled = true;
    return;
  }
  const dirs = S.pkg.entries.filter(e => e.isDir).length;
  const files = S.pkg.entries.filter(e => !e.isDir).length;
  const changed = Object.keys(S.fileEdits).length + Object.keys(S.images).length;
  box.textContent = `${files} 个文件 · ${dirs} 个目录${changed ? ` · ${changed} 项待保存` : ''}`;
  btn.disabled = false;
}

function advExt(name) {
  const m = name.toLowerCase().match(/\.([a-z0-9]{1,12})$/);
  return m ? m[1] : '';
}

function isLikelyText(bytes, name) {
  const ext = advExt(name);
  const textExt = new Set(['txt','json','js','jsc','ts','css','html','htm','xml','svg','md','csv','ini','cfg','conf','log','lua','yaml','yml','properties','sh','bat','cmd','toml','gradle','rs','c','h','cpp','hpp','java','kt','sql','py']);
  if (textExt.has(ext)) return true;
  if (!bytes.length) return true;
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
  let bad = 0;
  for (const b of sample) if (b === 0 || b < 7 || (b >= 14 && b < 32)) bad++;
  return bad / sample.length < 0.02;
}

function decodeText(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16 LE' };
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16 BE' };
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'UTF-8 BOM' };
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(bytes), encoding: 'UTF-8' };
}

function encodeText(text, encoding) {
  if (encoding === 'UTF-16 LE') {
    const out = new Uint8Array(2 + text.length * 2); out[0] = 0xff; out[1] = 0xfe;
    const v = new DataView(out.buffer); for (let i = 0; i < text.length; i++) v.setUint16(2 + i * 2, text.charCodeAt(i), true); return out;
  }
  if (encoding === 'UTF-16 BE') {
    const out = new Uint8Array(2 + text.length * 2); out[0] = 0xfe; out[1] = 0xff;
    const v = new DataView(out.buffer); for (let i = 0; i < text.length; i++) v.setUint16(2 + i * 2, text.charCodeAt(i), false); return out;
  }
  const body = te.encode(text);
  return encoding === 'UTF-8 BOM' ? new Uint8Array([0xef,0xbb,0xbf,...body]) : body;
}

function bytesToHex(bytes) {
  const rows = [];
  for (let i = 0; i < bytes.length; i += 16) rows.push([...bytes.subarray(i, i + 16)].map(b => b.toString(16).padStart(2, '0')).join(' '));
  return rows.join('\n');
}

function hexToBytes(text) {
  const clean = text.replace(/[^0-9a-f]/gi, '');
  if (clean.length % 2) throw new Error('十六進位內容必須是完整的位元組');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function advEntry(name) { return S.pkg?.entries.find(e => e.name === name) || null; }
function advCurrentBytes(name) { if (S.fileEdits[name]) return S.fileEdits[name]; const e = advEntry(name); return !e || e.isDir ? new Uint8Array(0) : dataOf(e); }

function advParentPath(path) {
  const clean = path.replace(/\/$/, '');
  const i = clean.lastIndexOf('/');
  return i < 0 ? '' : clean.slice(0, i + 1);
}

function advDisplayName(path) {
  const clean = path.replace(/\/$/, '');
  if (!clean) return 'RPK 根目錄';
  return clean.split('/').pop();
}

function advDirectEntries(path) {
  if (!S.pkg) return [];
  const prefix = path;
  const map = new Map();
  for (const e of S.pkg.entries) {
    if (e.name === prefix) continue;
    if (!e.name.startsWith(prefix)) continue;
    const rest = e.name.slice(prefix.length);
    if (!rest) continue;
    const slash = rest.indexOf('/');
    if (slash < 0) {
      map.set(e.name, e);
    } else {
      const dirName = prefix + rest.slice(0, slash + 1);
      if (!map.has(dirName)) map.set(dirName, { name: dirName, isDir: true, usize: 0 });
    }
  }
  return [...map.values()].sort((a,b) => {
    if (!!a.isDir !== !!b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function advItemLabel(e) {
  const raw = e.name.endsWith('/') ? e.name.slice(0,-1) : e.name;
  return raw.slice(raw.lastIndexOf('/') + 1) || 'RPK 根目錄';
}

function renderAdvancedList() {
  const list = $('advFileList');
  if (!list || !S.pkg) return;
  list.textContent = '';
  const q = ($('advSearch').value || '').trim().toLowerCase();
  let entries = advDirectEntries(Adv.path);
  if (q) entries = S.pkg.entries.filter(e => e.name.toLowerCase().includes(q));
  $('advFileCount').textContent = String(entries.length);

  if (Adv.path) {
    const up = document.createElement('button');
    up.type = 'button'; up.className = 'md-advanced__file md-advanced__folder-up';
    up.innerHTML = '<span class="md-advanced__file-icon">..</span><span class="md-advanced__file-name">上一層</span><span class="md-advanced__file-meta">返回上一個資料夾</span>';
    up.addEventListener('click', () => { Adv.path = advParentPath(Adv.path); renderAdvancedList(); });
    list.appendChild(up);
  }

  for (const e of entries) {
    const row = document.createElement('div');
    row.className = 'md-advanced__file-row';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'md-advanced__file';
    const icon = document.createElement('span'); icon.className = 'md-advanced__file-icon'; icon.textContent = e.isDir ? '資料夾' : '檔案';
    const name = document.createElement('span'); name.className = 'md-advanced__file-name'; name.textContent = advItemLabel(e);
    const meta = document.createElement('span'); meta.className = 'md-advanced__file-meta';
    meta.textContent = e.isDir ? '資料夾' : `${fmtSize(S.fileEdits[e.name]?.length ?? e.usize ?? 0)}${S.fileEdits[e.name] ? ' · 已修改' : ''}`;
    b.append(icon, name, meta);
    b.addEventListener('click', () => e.isDir ? (Adv.path = e.name, $('advSearch').value = '', renderAdvancedList()) : openAdvancedFile(e.name));
    row.appendChild(b);
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'md-btn md-btn--outlined md-advanced__delete';
    del.textContent = '刪除'; del.setAttribute('aria-label', `刪除${e.isDir ? '資料夾' : '檔案'} ${e.name}`);
    del.addEventListener('click', ev => { ev.stopPropagation(); e.isDir ? deleteAdvancedFolder(e.name) : deleteAdvancedFile(e.name); });
    row.appendChild(del);
    const rename = document.createElement('button');
    rename.type = 'button'; rename.className = 'md-btn md-btn--outlined md-advanced__rename';
    rename.textContent = '重新命名'; rename.setAttribute('aria-label', `重新命名${e.isDir ? '資料夾' : '檔案'} ${e.name}`);
    rename.addEventListener('click', ev => { ev.stopPropagation(); renameAdvancedEntry(e.name, e.isDir); });
    row.appendChild(rename);
    list.appendChild(row);
  }
  if (!entries.length) list.appendChild(el('p', 'md-body-small md-muted', '此資料夾沒有檔案'));
  $('advBreadcrumb').textContent = Adv.path ? `RPK / ${Adv.path}` : 'RPK /';
}

function renameAdvancedEntry(oldName, isDir) {
  if (!S.pkg) return;
  const oldPath = isDir ? (oldName.endsWith('/') ? oldName : `${oldName}/`) : oldName;
  const oldBase = (isDir ? oldPath.slice(0, -1) : oldPath).split('/').pop();
  const input = window.prompt(`輸入新的${isDir ? '資料夾' : '檔案'}名稱：`, oldBase);
  if (input == null) return;
  const baseName = input.trim().replace(/[\\/]/g, '');
  if (!baseName || baseName === '.' || baseName === '..') { snack('名稱無效'); return; }
  if (baseName === oldBase) return;
  const parent = oldPath.includes('/') ? oldPath.slice(0, oldPath.lastIndexOf('/') + 1) : '';
  const newPath = `${parent}${baseName}${isDir ? '/' : ''}`;
  const oldPrefix = isDir ? oldPath : '';
  const conflicts = S.pkg.entries.some(entry => {
    if (isDir) {
      const affected = entry.name === oldPath || entry.name.startsWith(oldPrefix);
      const targetName = affected ? newPath + entry.name.slice(oldPath.length) : entry.name;
      return !affected && targetName === newPath;
    }
    return entry.name !== oldName && entry.name === newPath;
  });
  if (conflicts) { snack('此名稱已存在'); return; }
  const mapName = name => isDir && (name === oldPath || name.startsWith(oldPrefix)) ? newPath + name.slice(oldPath.length) : (!isDir && name === oldName ? newPath : name);
  for (const entry of S.pkg.entries) entry.name = mapName(entry.name);
  for (const store of [S.fileEdits, S.images]) {
    const moved = [];
    for (const key of Object.keys(store)) if (mapName(key) !== key) { moved.push([key, mapName(key), store[key]]); delete store[key]; }
    for (const [oldKey, newKey, value] of moved) store[newKey] = value;
  }
  if (S.sizes) {
    const moved = [];
    for (const [key, value] of S.sizes.entries()) if (mapName(key) !== key) { moved.push([key, mapName(key), value]); S.sizes.delete(key); }
    for (const [oldKey, newKey, value] of moved) S.sizes.set(newKey, value);
  }
  if (Adv.selected && mapName(Adv.selected) !== Adv.selected) Adv.selected = mapName(Adv.selected);
  if (Adv.path && (Adv.path === oldPath || Adv.path.startsWith(oldPrefix))) Adv.path = mapName(Adv.path);
  $('advSearch').value = '';
  renderAdvancedList(); renderFiles(); renderImages(); renderDirty(); updateAdvancedSummary();
  snack(`已重新命名為 ${newPath}；匯出時會套用變更`);
}

function deleteAdvancedFile(name) {
  if (!S.pkg) return;
  if (!window.confirm(`確定要刪除檔案「${name}」嗎？此變更會在重新打包匯出時生效。`)) return;
  const index = S.pkg.entries.findIndex(e => e.name === name && !e.isDir);
  if (index < 0) { snack('找不到這個檔案'); return; }
  S.pkg.entries.splice(index, 1);
  delete S.fileEdits[name];
  delete S.images[name];
  S.sizes?.delete(name);
  if (Adv.selected === name) {
    Adv.selected = ''; Adv.original = null; Adv.editing = false; Adv.dirty = false;
    $('advancedBrowser').hidden = false; $('advancedEditor').hidden = true;
  }
  renderAdvancedList(); renderFiles(); renderImages();
  renderDirty(); updateAdvancedSummary();
  snack(`已刪除 ${name}；匯出時會套用變更`);
}

function deleteAdvancedFolder(path) {
  if (!S.pkg) return;
  const prefix = path.endsWith('/') ? path : `${path}/`;
  if (!window.confirm(`確定要刪除資料夾「${path.replace(/\/$/, '')}」及其中所有內容嗎？此變更會在重新打包匯出時生效。`)) return;
  const removedNames = S.pkg.entries.filter(e => e.name === path || e.name === prefix || e.name.startsWith(prefix)).map(e => e.name);
  if (!removedNames.length) {
    // 合成資料夾可能沒有獨立目錄項目，但仍可依路徑刪除其內容。
    for (const e of S.pkg.entries) if (e.name.startsWith(prefix)) removedNames.push(e.name);
  }
  const removeSet = new Set(removedNames);
  S.pkg.entries = S.pkg.entries.filter(e => !removeSet.has(e.name) && e.name !== path && !e.name.startsWith(prefix));
  for (const key of Object.keys(S.fileEdits)) if (key === path || key.startsWith(prefix)) delete S.fileEdits[key];
  for (const key of Object.keys(S.images)) if (key === path || key.startsWith(prefix)) delete S.images[key];
  if (S.sizes) for (const key of [...S.sizes.keys()]) if (key === path || key.startsWith(prefix)) S.sizes.delete(key);
  if (Adv.selected && (Adv.selected === path || Adv.selected.startsWith(prefix))) {
    Adv.selected = ''; Adv.original = null; Adv.editing = false; Adv.dirty = false;
    $('advancedBrowser').hidden = false; $('advancedEditor').hidden = true;
  }
  if (Adv.path === path || Adv.path.startsWith(prefix)) Adv.path = advParentPath(path);
  renderAdvancedList(); renderFiles(); renderImages(); renderDirty(); updateAdvancedSummary();
  snack(`已刪除資料夾 ${path.replace(/\/$/, '')} 及其內容`);
}

function advNewZipEntry(name, isDir, bytes = new Uint8Array(0)) {
  const now = new Date();
  const mtime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const mdate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  return { name, data: bytes, raw: null, isDir, method: isDir ? 0 : 8, flags: 0, mtime, mdate, usize: bytes.length, csize: bytes.length, crc: 0, reuseRaw: false };
}

function createAdvancedFile() {
  if (!S.pkg) { snack('先載入一個包'); return; }
  const input = window.prompt('輸入新檔案名稱（例如 config.json）：');
  if (input == null) return;
  const baseName = input.trim().replace(/[\\/]/g, '');
  if (!baseName || baseName === '.' || baseName === '..') { snack('檔案名稱無效'); return; }
  const name = `${Adv.path || ''}${baseName}`;
  if (S.pkg.entries.some(e => e.name === name)) { snack('此名稱已存在'); return; }
  const entry = advNewZipEntry(name, false);
  S.pkg.entries.push(entry); S.fileEdits[name] = new Uint8Array(0);
  $('advSearch').value = ''; renderAdvancedList(); renderFiles(); renderDirty(); updateAdvancedSummary();
  hideAdvancedAddMenu(); openAdvancedFile(name); snack(`已建立檔案 ${name}`);
}

function createAdvancedFolder() {
  if (!S.pkg) { snack('先載入一個包'); return; }
  const input = window.prompt('輸入新資料夾名稱：');
  if (input == null) return;
  const baseName = input.trim().replace(/[\\/]/g, '');
  if (!baseName || baseName === '.' || baseName === '..') { snack('資料夾名稱無效'); return; }
  const name = `${Adv.path || ''}${baseName}/`;
  if (S.pkg.entries.some(e => e.name === name) || advDirectEntries(Adv.path).some(e => advItemLabel(e) === baseName && e.isDir)) { snack('此資料夾已存在'); return; }
  S.pkg.entries.push(advNewZipEntry(name, true));
  $('advSearch').value = ''; renderAdvancedList(); renderFiles(); renderDirty(); updateAdvancedSummary();
  hideAdvancedAddMenu(); snack(`已建立資料夾 ${name}`);
}

function hideAdvancedAddMenu() {
  const menu = $('advAddMenu');
  const button = $('advAddFiles');
  if (menu) menu.hidden = true;
  if (button) button.setAttribute('aria-expanded', 'false');
}

async function addAdvancedFiles(fileList) {
  if (!S.pkg || !fileList?.length) return;
  let added = 0, replaced = 0;
  for (const file of fileList) {
    const baseName = file.name.replace(/[\\/]/g, '_').trim();
    if (!baseName || baseName === '.' || baseName === '..') continue;
    const name = `${Adv.path || ''}${baseName}`;
    let entry = S.pkg.entries.find(e => e.name === name && !e.isDir);
    if (entry) {
      if (!window.confirm(`「${name}」已存在，要以選取的檔案取代嗎？`)) continue;
      const bytes = new Uint8Array(await file.arrayBuffer());
      entry.data = bytes; entry.raw = null; entry.method = 8; entry.reuseRaw = false; entry.usize = bytes.length;
      S.fileEdits[name] = bytes;
      replaced++;
    } else {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const now = new Date();
      const mtime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
      const mdate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
      S.pkg.entries.push({ name, data: bytes, raw: null, isDir: false, method: 8, flags: 0, mtime, mdate, usize: bytes.length, csize: bytes.length, crc: 0, reuseRaw: false });
      S.fileEdits[name] = bytes;
      added++;
    }
  }
  $('advSearch').value = '';
  renderAdvancedList(); renderFiles(); renderDirty(); updateAdvancedSummary();
  snack(`已新增 ${added} 個檔案${replaced ? `，取代 ${replaced} 個檔案` : ''}；匯出時會套用變更`);
}

function advancedImageMime(name, bytes) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const byExt = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', jpe:'image/jpeg', gif:'image/gif', webp:'image/webp', bmp:'image/bmp', svg:'image/svg+xml', ico:'image/x-icon', avif:'image/avif', apng:'image/apng' };
  if (byExt[ext]) return byExt[ext];
  if (bytes.length >= 8 && bytes[0]===137 && bytes[1]===80 && bytes[2]===78 && bytes[3]===71) return 'image/png';
  if (bytes.length >= 3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
  if (bytes.length >= 6 && String.fromCharCode(...bytes.slice(0,6)).match(/^GIF8[79]a$/)) return 'image/gif';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP') return 'image/webp';
  return '';
}

function openAdvancedFile(name) {
  if (!S.pkg) return;
  const e = advEntry(name); if (!e || e.isDir) return;
  if (Adv.previewUrl) { URL.revokeObjectURL(Adv.previewUrl); Adv.previewUrl = ''; }
  Adv.selected = name; Adv.original = advCurrentBytes(name).slice(); Adv.dirty = false; Adv.editing = true;
  const bytes = Adv.original;
  const area = $('advText');
  let preview = $('advImagePreview');
  if (!preview) {
    preview = document.createElement('div'); preview.id = 'advImagePreview'; preview.className = 'md-advanced-image-preview'; preview.hidden = true;
    const img = document.createElement('img'); img.alt = '圖片預覽'; img.id = 'advImagePreviewImg';
    preview.appendChild(img); area.parentNode.insertBefore(preview, area);
  }
  const imgMime = advancedImageMime(name, bytes);
  Adv.isImage = !!imgMime;
  preview.hidden = !Adv.isImage;
  area.hidden = Adv.isImage;
  if (Adv.isImage) {
    Adv.mode = 'image';
    Adv.previewUrl = URL.createObjectURL(new Blob([bytes], { type: imgMime }));
    $('advImagePreviewImg').src = Adv.previewUrl;
    $('advFileMeta').textContent = `${fmtSize(bytes.length)} · 圖片 · ${imgMime}`;
    $('advHint').textContent = '圖片預覽模式；此處不會修改圖片內容。';
    $('advSave').disabled = true; $('advRevert').disabled = true;
  } else {
    Adv.mode = isLikelyText(bytes, name) ? 'text' : 'hex';
    if (Adv.mode === 'text') {
      const d = decodeText(bytes); area.value = d.text; area.dataset.encoding = d.encoding;
      $('advFileMeta').textContent = `${fmtSize(bytes.length)} · ${d.encoding} · 文字檔`;
      $('advHint').textContent = '修改完成後按「保存」，會返回上一個資料夾。';
    } else {
      area.value = bytesToHex(bytes); area.dataset.encoding = 'HEX';
      $('advFileMeta').textContent = `${fmtSize(bytes.length)} · HEX · 二進位檔案`;
      $('advHint').textContent = '二進位檔案以 HEX 編輯。保存後會返回上一個資料夾。';
    }
    $('advSave').disabled = false; $('advRevert').disabled = false;
  }
  area.disabled = false;
  $('advFileName').textContent = name;
  $('advancedBrowser').hidden = true; $('advancedEditor').hidden = false;
}

function openAdvancedBrowser() {
  if (Adv.previewUrl) { URL.revokeObjectURL(Adv.previewUrl); Adv.previewUrl = ''; }
  Adv.isImage = false;
  const imagePreview = $('advImagePreview'); if (imagePreview) imagePreview.hidden = true;
  $('advText').hidden = false;
  Adv.editing = false; Adv.selected = ''; Adv.original = null; Adv.dirty = false;
  $('advancedBrowser').hidden = false; $('advancedEditor').hidden = true;
  $('advSearch').value = ''; renderAdvancedList();
  $('advSub').textContent = `${S.pkg.entries.filter(e => !e.isDir).length} 個檔案 · ${S.pkg.entries.filter(e => e.isDir).length} 個資料夾`;
}

function openAdvancedEditor() {
  if (!S.pkg) { snack('先載入一個包'); return; }
  Adv.path = ''; openAdvancedBrowser(); openLayer('advanced');
}

function saveAdvancedFile() {
  if (Adv.isImage || !Adv.selected || !S.pkg || !Adv.original) return;
  try {
    const bytes = Adv.mode === 'text' ? encodeText($('advText').value, $('advText').dataset.encoding || 'UTF-8') : hexToBytes($('advText').value);
    S.fileEdits[Adv.selected] = bytes;
    Adv.original = bytes.slice(); Adv.dirty = false;
    renderDirty(); updateAdvancedSummary();
    const saved = Adv.selected;
    Adv.editing = false;
    $('advancedBrowser').hidden = false; $('advancedEditor').hidden = true;
    renderAdvancedList();
    snack(`已保存 ${saved}`);
  } catch (e) { snack(`保存失敗：${e.message || e}`); }
}

function revertAdvancedFile() {
  if (Adv.isImage || !Adv.selected || !S.pkg) return;
  delete S.fileEdits[Adv.selected];
  const saved = Adv.selected;
  Adv.editing = false; $('advancedBrowser').hidden = false; $('advancedEditor').hidden = true;
  renderDirty(); updateAdvancedSummary(); renderAdvancedList(); snack(`已還原 ${saved}`);
}

/* ---------- 文件列表 ---------- */

let fileToken = 0;

async function renderFiles() {
  const token = ++fileToken;
  const list = $('fileList');
  const q = ($('search').value || '').trim().toLowerCase();
  list.textContent = '';
  const status = $('listStatus');
  status.hidden = true;

  if (!S.pkg) {
    list.classList.add('is-empty');
    list.appendChild(el('p', 'md-body-small md-muted', '载入包后显示文件'));
    $('entryCount').textContent = '';
    return;
  }
  list.classList.remove('is-empty');

  const all = S.pkg.entries.filter(e => !q || e.name.toLowerCase().includes(q));
  $('entryCount').textContent = `${all.length}`;
  const BATCH = 60;

  for (let i = 0; i < all.length; i += BATCH) {
    if (token !== fileToken) return;
    const frag = document.createDocumentFragment();
    for (const e of all.slice(i, i + BATCH)) {
      const li = el('li');
      const btn = el('button', 'md-list-item');
      btn.type = 'button';
      btn.append(
        el('span', 'md-list-item__name', e.name),
        el('span', 'md-list-item__meta', e.isDir ? '目录' : fmtSize(e.usize)),
      );
      btn.addEventListener('click', () => openFileSheet(e));
      li.appendChild(btn);
      frag.appendChild(li);
    }
    list.appendChild(frag);
    if (all.length > BATCH) {
      status.hidden = false;
      status.textContent = `已显示 ${Math.min(i + BATCH, all.length)} / ${all.length}`;
      await yieldToUI();
    }
  }
}

function openFileSheet(entry) {
  if (entry.isDir) { snack('这是目录'); return; }
  openSheet(entry.name.split('/').pop(), [
    {
      label: '取出这个文件',
      icon: 'M11 3h2v9.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V3zM5 19h14v2H5z',
      onPick: () => saveBlob(entry.name.split('/').pop(), dataOf(entry)),
    },
    {
      label: '替换内容',
      icon: 'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25z',
      onPick: () => pickForImage(entry.name),
    },
  ]);
}

/* ---------- 图片网格 ---------- */

let imgToken = 0;
const hydration = [];
let pumping = false;

const io = 'IntersectionObserver' in window
  ? new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      hydration.push(e.target);
    }
    pumpHydration();
  }, { rootMargin: '220px' })
  : null;

async function pumpHydration() {
  if (pumping) return;
  pumping = true;
  let n = 0;
  while (hydration.length) {
    const tile = hydration.shift();
    if (tile && tile.isConnected && tile.classList.contains('is-skeleton')) hydrateTile(tile);
    if (++n % 4 === 0) await yieldToUI();
  }
  pumping = false;
}

function duplicateBases(list) {
  const count = new Map();
  for (const i of list) {
    const b = i.name.split('/').pop();
    count.set(b, (count.get(b) || 0) + 1);
  }
  const dup = new Set();
  for (const [b, n] of count) if (n > 1) dup.add(b);
  return dup;
}

function subLabel(name) {
  const parts = name.split('/');
  return parts.length > 1 ? parts[parts.length - 2] : '';
}

function skeletonTile(img, index) {
  const tile = el('div', 'md-tile is-skeleton');
  tile.dataset.name = img.name;
  tile.title = img.name;
  const frame = el('div', 'md-tile__img');
  frame.appendChild(el('span', 'md-tile__ph'));
  const base = img.name.split('/').pop();
  const dir = S.dupes?.has(base) ? subLabel(img.name) : '';
  tile.append(frame,
    el('div', 'md-tile__name', base),
    el('div', 'md-tile__meta', dir ? `${dir} · ${fmtSize(img.bytes)}` : fmtSize(img.bytes)));
  tile.style.animationDelay = `${Math.min(index, 12) * 8}ms`;
  return tile;
}

function hydrateTile(tile) {
  const name = tile.dataset.name;
  const meta = imgMeta(name);
  tile.classList.remove('is-skeleton');
  const frame = tile.querySelector('.md-tile__img');
  frame.textContent = '';
  const bytes = imageBytes(name);
  if (bytes) {
    const im = new Image();
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    S.urls.set(name, url);
    im.src = url;
    im.alt = name;
    frame.appendChild(im);
  }
  const base = name.split('/').pop();
  const dir = S.dupes?.has(base) ? subLabel(name) : '';
  const dim = meta?.w ? `${meta.w}×${meta.h}` : '';
  tile.querySelector('.md-tile__meta').textContent = dir ? `${dir} · ${dim}` : dim;
  if (S.images[name]) tile.classList.add('is-changed');
  tile.addEventListener('click', () => openImageSheet(name));
}

async function renderImages() {
  const token = ++imgToken;
  const grid = $('imageGrid');
  const status = $('gridStatus');
  const q = ($('search').value || '').trim().toLowerCase();
  grid.textContent = '';
  status.hidden = true;

  if (!S.pkg) {
    grid.classList.add('is-empty');
    grid.appendChild(el('p', 'md-body-small md-muted', '载入包后显示图片'));
    $('imgCount').textContent = '';
    return;
  }
  grid.classList.remove('is-empty');

  const all = S.pkg.images;
  const list = q ? all.filter(i => i.name.toLowerCase().includes(q)) : all;
  S.dupes = duplicateBases(all);
  $('imgCount').textContent = String(all.length);

  if (!list.length) {
    grid.appendChild(el('p', 'md-body-small md-muted', '没有匹配的图片'));
    return;
  }

  const BATCH = 20;
  for (let i = 0; i < list.length; i += BATCH) {
    if (token !== imgToken) return;
    const frag = document.createDocumentFragment();
    const fresh = [];
    for (const img of list.slice(i, i + BATCH)) {
      const tile = skeletonTile(img, i);
      frag.appendChild(tile);
      fresh.push(tile);
    }
    grid.appendChild(frag);
    for (const t of fresh) {
      if (io) io.observe(t); else hydration.push(t);
    }
    if (!io) pumpHydration();
    if (list.length > BATCH) {
      status.hidden = false;
      status.textContent = `已加载 ${Math.min(i + BATCH, list.length)} / ${list.length}`;
      await raf();
      await yieldToUI();
    }
  }
}

function updateTile(name) {
  const tile = document.querySelector(`.md-tile[data-name="${CSS.escape(name)}"]`);
  if (!tile) return;
  tile.classList.add('is-changed');
  const frame = tile.querySelector('.md-tile__img');
  if (!frame) return;
  frame.textContent = '';
  const bytes = imageBytes(name);
  if (bytes) {
    const im = new Image();
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    S.urls.set(name, url);
    im.src = url;
    frame.appendChild(im);
  }
  const meta = imgMeta(name);
  const base = name.split('/').pop();
  const dir = S.dupes?.has(base) ? subLabel(name) : '';
  const dim = meta?.w ? `${meta.w}×${meta.h}` : '';
  tile.querySelector('.md-tile__meta').textContent = dir ? `${dir} · ${dim}` : dim;
}

function openImageSheet(name) {
  const items = [
    {
      label: '调整这张图',
      icon: 'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25z',
      onPick: () => openEditor(name),
    },
    {
      label: '换一张图',
      icon: 'M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5l3.5-4.5z',
      onPick: () => pickForImage(name),
    },
  ];
  if (S.images[name]) {
    items.push({
      label: '还原成原图',
      danger: true,
      icon: 'M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z',
      onPick: () => { delete S.images[name]; updateTile(name); renderDirty(); snack('已还原'); },
    });
  }
  openSheet(name.split('/').pop(), items);
}

function setTab(tab) {
  S.tab = tab;
  const images = tab === 'images';
  $('tabImages').setAttribute('aria-selected', String(images));
  $('tabFiles').setAttribute('aria-selected', String(!images));
  $('imageGrid').hidden = !images;
  $('fileList').hidden = images;
  $('exportImages').classList.toggle('hidden', !images);
  $('search').placeholder = images ? '筛选图片名称' : '筛选文件路径';
  S.stale = false;
  if (images) renderImages(); else renderFiles();
}

/* ---------- 图片编辑器 ---------- */

const Ed = {};

const HINTS = {
  fit: '整张图缩放到目标尺寸内，四周补透明。',
  cover: '按比例铺满目标尺寸，超出部分裁掉，可拖动。',
  stretch: '直接拉伸到目标尺寸，比例会变。',
  raw: '保持原图像素尺寸，不做任何缩放。',
};

function openEditor(name) {
  const meta = imgMeta(name);
  if (!meta) { snack('读不到尺寸'); return; }
  const bytes = imageBytes(name);
  if (!bytes) { snack('这张图读不出来'); return; }

  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  Ed.name = name;
  Ed.W = meta.w || 0;
  Ed.H = meta.h || 0;
  Ed.file = null;
  Ed.circle = false;
  Ed.lock = true;
  Ed.zoom = 1;
  Ed.dx = 0;
  Ed.dy = 0;

  $('edSub').textContent = name;
  $('edCircle').checked = false;
  $('edLock').setAttribute('aria-pressed', 'true');

  const img = new Image();
  img.onload = () => {
    Ed.img = img;
    Ed.iw = img.naturalWidth;
    Ed.ih = img.naturalHeight;
    if (!Ed.W || !Ed.H) { Ed.W = Ed.iw; Ed.H = Ed.ih; }
    openLayer('editor');
    requestAnimationFrame(() => { setMode('fit'); scaleCanvas(); });
  };
  img.onerror = () => snack('图片解码失败');
  img.src = url;
  setTimeout(() => URL.revokeObjectURL(url), 12000);
}

function pickForImage(name) {
  S.pending = { name };
  $('imageInput').click();
}

function setMode(mode) {
  Ed.mode = mode;
  for (const b of $('edModes').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('edHint').textContent = HINTS[mode];

  const raw = mode === 'raw';
  $('edZoomRow').style.display = (mode === 'stretch' || raw) ? 'none' : '';
  $('edW').disabled = raw;
  $('edH').disabled = raw;
  $('edLock').disabled = raw;

  if (raw) {
    $('edW').value = Ed.iw;
    $('edH').value = Ed.ih;
  } else {
    $('edW').value = Ed.W;
    $('edH').value = Ed.H;
  }

  $('edZoom').min = mode === 'fit' ? 10 : 100;
  $('edZoom').max = mode === 'fit' ? 100 : 400;
  Ed.zoom = mode === 'fit' ? 1 : Math.max(1, Ed.zoom);
  $('edZoom').value = Math.round(Ed.zoom * 100);
  $('edZoomVal').textContent = `${Math.round(Ed.zoom * 100)}%`;
  Ed.dx = 0;
  Ed.dy = 0;
  draw();
}

function readSize() {
  return {
    w: clamp(Math.round(Number($('edW').value) || 1), 1, 8192),
    h: clamp(Math.round(Number($('edH').value) || 1), 1, 8192),
  };
}

function applySize() {
  if (Ed.mode === 'raw') return;
  const { w, h } = readSize();
  Ed.W = w;
  Ed.H = h;
  draw();
}

function onWidthInput() {
  const w = clamp(Math.round(Number($('edW').value) || 1), 1, 8192);
  if (Ed.lock && Ed.iw && Ed.ih) $('edH').value = Math.max(1, Math.round(w * (Ed.ih / Ed.iw)));
  applySize();
}

function onHeightInput() {
  const h = clamp(Math.round(Number($('edH').value) || 1), 1, 8192);
  if (Ed.lock && Ed.iw && Ed.ih) $('edW').value = Math.max(1, Math.round(h * (Ed.iw / Ed.ih)));
  applySize();
}

function draw() {
  const cv = $('edCanvas');
  if (!Ed.img) return;

  const raw = Ed.mode === 'raw';
  const W = raw ? Ed.iw : Ed.W;
  const H = raw ? Ed.ih : Ed.H;
  if (!W || !H) return;

  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (Ed.circle) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, Math.min(W, H) / 2, 0, Math.PI * 2);
    ctx.clip();
  }

  if (raw) {
    ctx.drawImage(Ed.img, 0, 0);
  } else if (Ed.mode === 'stretch') {
    ctx.drawImage(Ed.img, 0, 0, W, H);
  } else {
    const base = Ed.mode === 'fit' ? Math.min(W / Ed.iw, H / Ed.ih) : Math.max(W / Ed.iw, H / Ed.ih);
    const s = base * Ed.zoom;
    const dw = Ed.iw * s;
    const dh = Ed.ih * s;
    let x = (W - dw) / 2 + Ed.dx;
    let y = (H - dh) / 2 + Ed.dy;
    if (Ed.mode === 'cover') {
      x = clamp(x, W - dw, 0);
      y = clamp(y, H - dh, 0);
      Ed.dx = x - (W - dw) / 2;
      Ed.dy = y - (H - dh) / 2;
    }
    ctx.drawImage(Ed.img, x, y, dw, dh);
  }

  if (Ed.circle) ctx.restore();

  scaleCanvas();
  updateInfo(W, H);
}

function scaleCanvas() {
  const cv = $('edCanvas');
  const stage = $('edStage');
  if (!cv.width || !stage.clientWidth) return;
  const aw = stage.clientWidth - 32;
  const ah = stage.clientHeight - 32;
  if (aw <= 0 || ah <= 0) return;
  const k = Math.min(aw / cv.width, ah / cv.height, 4);
  cv.style.width = `${Math.max(40, Math.round(cv.width * k))}px`;
  cv.style.height = `${Math.max(40, Math.round(cv.height * k))}px`;
}

function updateInfo(outW, outH) {
  const kv = $('edInfo');
  kv.textContent = '';
  for (const [k, v] of [
    ['目标', `${Ed.W} × ${Ed.H}`],
    ['原图', `${Ed.iw} × ${Ed.ih}`],
    ['输出', `${outW} × ${outH}`],
    ['格式', Ed.circle ? 'PNG · 圆形透明' : 'PNG'],
  ]) kv.append(el('dt', null, k), el('dd', null, v));
}

async function applyEditor() {
  if (!Ed.img) return;
  const btn = $('edApply');
  btn.disabled = true;
  btn.classList.add('is-loading');
  await raf();

  try {
    const cv = $('edCanvas');
    let bytes;
    if (Ed.mode === 'raw' && !Ed.circle && Ed.file && Ed.file.type === 'image/png') {
      bytes = new Uint8Array(await Ed.file.arrayBuffer());
    } else {
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      if (!blob) throw new Error('导出失败');
      bytes = new Uint8Array(await blob.arrayBuffer());
    }

    const before = imageBytes(Ed.name)?.length || 0;
    S.images[Ed.name] = bytes;

    const meta = S.pkg.images.find(i => i.name === Ed.name);
    if (meta) { meta.w = cv.width; meta.h = cv.height; }
    S.sizes.set(Ed.name, { w: cv.width, h: cv.height });

    closeLayer();
    if (Ed.name === iconName()) renderIcon();
    updateTile(Ed.name);
    renderDirty();
    snack(`已应用 · ${fmtSize(before)} → ${fmtSize(bytes.length)}`);
  } catch (e) {
    snack(`处理失败：${e.message || e}`);
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-loading');
  }
}

async function loadIntoEditor(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    Ed.img = img;
    Ed.iw = img.naturalWidth;
    Ed.ih = img.naturalHeight;
    Ed.file = file;
    if (!Ed.W || !Ed.H) { Ed.W = Ed.iw; Ed.H = Ed.ih; }
    Ed.zoom = 1;
    Ed.dx = 0;
    Ed.dy = 0;

    $('edSub').textContent = `${Ed.name} · 新图 ${Ed.iw}×${Ed.ih}`;
    if (S.layer !== 'editor') openLayer('editor');
    requestAnimationFrame(() => {
      const sameRatio = Math.abs(Ed.ih / Ed.iw - Ed.H / Ed.W) < 0.02;
      setMode(sameRatio ? 'fit' : 'cover');
    });
    setTimeout(() => URL.revokeObjectURL(url), 12000);
  };
  img.onerror = () => { snack('无法解码这张图片'); URL.revokeObjectURL(url); };
  img.src = url;
}

/* ---------- 签名身份 ---------- */

function fingerprint() {
  const id = S.identity;
  if (!id) return '';
  return hexUpper(id.fingerprint?.slice(0, 8) || new Uint8Array(8));
}

function renderIdentity() {
  const id = S.identity;
  $('idChip').textContent = id ? '已就绪' : '未设置';
  $('idChip').className = `md-chip${id ? ' is-ok' : ''}`;
  $('idName').textContent = id ? id.cn || '未命名' : '未设置身份';
  const fp = id ? fingerprint() : '';
  $('idSub').textContent = id
    ? `${fp ? fp.match(/../g).join(' ') + ' · ' : ''}${new Date(id.notBefore).toLocaleDateString()} 起`
    : '导出前需要一把私钥';

  for (const b of ['copyFingerprint', 'exportId', 'exportCert', 'exportPub', 'exportZip']) {
    const node = $(b);
    if (node) node.disabled = !id;
  }
  updateFab();
  if (typeof releaseRenderIdentity === 'function') releaseRenderIdentity();
}

async function persistIdentity() {
  try {
    if (!S.settings.autoIdentity) { await dbDel('kv', 'identity'); return; }
    const id = S.identity;
    if (!id) return;
    await dbPut('kv', {
      k: 'identity',
      pkcs8: id.pkcs8,
      certDer: id.certDer,
      pubDer: id.pubDer,
      cn: id.cn,
      notBefore: id.notBefore,
      notAfter: id.notAfter,
      fingerprint: id.fingerprint,
    });
  } catch { }
}

async function restoreIdentity() {
  if (!S.settings.autoIdentity) return;
  try {
    const rec = await dbGet('kv', 'identity');
    if (!rec) return;
    const key = await importPrivateKey(rec.pkcs8, 'pkcs8');
    S.identity = {
      key,
      certDer: new Uint8Array(rec.certDer),
      pubDer: new Uint8Array(rec.pubDer),
      cn: rec.cn,
      notBefore: rec.notBefore,
      notAfter: rec.notAfter,
      fingerprint: rec.fingerprint ? new Uint8Array(rec.fingerprint) : null,
      pkcs8: rec.pkcs8,
    };
    renderIdentity();
  } catch { }
}

function randomCn() {
  const s = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `RPK-${s}`;
}

async function generateIdentity() {
  const mode = S.idMode;
  const cn = ($('cnInput').value || '').trim() || (mode === 'auto' ? randomCn() : 'RPK Studio');
  const days = clamp(Number($('daysInput').value) || 3650, 1, 36500);
  const opts = {
    cn,
    days,
    o: mode === 'manual' ? ($('orgInput').value || '').trim() : '',
    ou: mode === 'manual' ? ($('ouInput').value || '').trim() : '',
    c: mode === 'manual' ? ($('countryInput').value || '').trim().toUpperCase() : '',
  };

  const btn = $('genId');
  btn.disabled = true;
  btn.classList.add('is-loading');
  try {
    const id = await createIdentity(opts);
    const fp = new Uint8Array(await crypto.subtle.digest('SHA-256', id.certDer));
    S.identity = { ...id, fingerprint: fp };
    $('cnInput').value = cn;
    await persistIdentity();
    renderIdentity();
    snack('身份已生成');
  } catch (e) {
    snack(`生成失败：${e.message || e}`);
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-loading');
  }
}

/* ---------- 导入 / 导出身份 ---------- */

const PEM_KINDS = [
  ['BEGIN RSA PRIVATE KEY', 'pkcs1'],
  ['BEGIN PRIVATE KEY', 'pkcs8'],
  ['BEGIN CERTIFICATE', 'cert'],
  ['BEGIN PUBLIC KEY', 'pub'],
];

function sniffPem(text) {
  for (const [tag, kind] of PEM_KINDS) if (text.includes(tag)) return kind;
  return null;
}

/** 把 DER 里的 RSA 公钥与私钥做一次签名自检，确认配对。 */
async function keysMatch(key, certDer) {
  try {
    const cert = parseCertificate(certDer);
    const spki = cert.spki;
    const pub = await crypto.subtle.importKey('spki', spki, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const probe = te.encode('rpk-studio');
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, probe);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pub, sig, probe);
  } catch {
    return false;
  }
}

async function importIdentityFiles(files) {
  let key = null;
  let certDer = null;
  let cn = '';
  let pubDer = null;

  for (const file of files) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const name = file.name.toLowerCase();

    if (name.endsWith('.p12') || name.endsWith('.pfx')) {
      snack('暂不支持 .p12，请用 openssl 转成 pem 再导入');
      continue;
    }

    const text = (name.endsWith('.pem') || name.endsWith('.key') || name.endsWith('.crt') || name.endsWith('.cer') || name.endsWith('.pub') || name.endsWith('.txt'))
      ? new TextDecoder().decode(buf) : '';
    const kind = text ? sniffPem(text) : null;

    try {
      if (kind === 'pkcs1') {
        key = await importPrivateKey(text, 'pkcs1');
      } else if (kind === 'pkcs8') {
        key = await importPrivateKey(text, 'pkcs8');
      } else if (kind === 'cert') {
        certDer = base64ToBytes(text);
      } else if (kind === 'pub') {
        pubDer = base64ToBytes(text);
      } else if (!kind) {
        // 无 PEM 头，按 DER 猜：证书 → PKCS#8
        try {
          const cert = parseCertificate(buf);
          if (cert && cert.spki) { certDer = buf; cn = cert.cn || ''; }
          else key = await importPrivateKey(buf, 'pkcs8');
        } catch {
          key = await importPrivateKey(buf, 'pkcs8');
        }
      }
    } catch (e) {
      snack(`无法识别 ${file.name}`);
    }
  }

  if (!key) { snack('没有找到私钥'); return; }

  if (!certDer) {
    const id = await createIdentity({ cn: cn || ($('cnInput').value || '').trim() || randomCn(), key });
    S.identity = id;
  } else {
    const ok = await keysMatch(key.key, certDer);
    if (!ok) { snack('私钥与证书不匹配'); return; }
    const cert = parseCertificate(certDer);
    S.identity = {
      key: key.key,
      certDer,
      pubDer: cert.spki,
      cn: cert.cn,
      notBefore: cert.notBefore,
      notAfter: cert.notAfter,
    };
  }

  const fp = new Uint8Array(await crypto.subtle.digest('SHA-256', S.identity.certDer));
  S.identity.fingerprint = fp;
  if (S.identity.key && S.identity.key.extractable) {
    try { S.identity.pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', S.identity.key)); } catch { }
  }
  await persistIdentity();
  renderIdentity();
  snack('身份已导入');
}

function base64ToBytes(pem) {
  const b64 = pem.split('\n').filter(l => l && !l.startsWith('-----')).join('').trim();
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function derToPem(der, label) {
  const b64 = btoa(String.fromCharCode.apply(null, der));
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

async function exportIdentityPart(part) {
  const id = S.identity;
  if (!id) return;
  if (part === 'key') {
    const der = id.pkcs8 || new Uint8Array(await crypto.subtle.exportKey('pkcs8', id.key));
    await saveBlob('private.pem', te.encode(derToPem(der, 'PRIVATE KEY')));
  } else if (part === 'cert') {
    await saveBlob('certificate.pem', te.encode(derToPem(id.certDer, 'CERTIFICATE')));
  } else if (part === 'pub') {
    await saveBlob('public.pem', te.encode(derToPem(id.pubDer, 'PUBLIC KEY')));
  } else {
    const files = [
      { name: 'private.pem', data: te.encode(derToPem(id.pkcs8 || new Uint8Array(await crypto.subtle.exportKey('pkcs8', id.key)), 'PRIVATE KEY')) },
      { name: 'certificate.pem', data: te.encode(derToPem(id.certDer, 'CERTIFICATE')) },
      { name: 'public.pem', data: te.encode(derToPem(id.pubDer, 'PUBLIC KEY')) },
      { name: 'readme.txt', data: te.encode(`CN: ${id.cn}\n有效: ${new Date(id.notBefore).toISOString()} → ${new Date(id.notAfter).toISOString()}\n\nopenssl pkcs12 -export -inkey private.pem -in certificate.pem -out key.p12\n`) },
    ];
    const zip = makeZip(files);
    await saveBlob('identity.zip', zip);
  }
}

/** 极简 STORE-only ZIP，用于身份包。 */
function makeZip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  for (const f of files) {
    const name = te.encode(f.name);
    const crc = crc32(f.data);
    const lh = new Uint8Array(30 + name.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    lh.set(name, 30);
    chunks.push(lh, f.data);

    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    ch.set(name, 46);
    central.push(ch);
    offset += lh.length + f.data.length;
  }

  let cdSize = 0;
  for (const c of central) cdSize += c.length;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + 22;
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  for (const c of central) { out.set(c, p); p += c.length; }
  out.set(eocd, p);
  return out;
}

/* ---------- 载入与导出 ---------- */

async function loadFile(file, opts = {}) {
  if (S.busy) return;
  S.busy = true;
  showScrim('正在读取文件', file.name);

  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const t0 = performance.now();

    $('scrimText').textContent = '正在解析包结构';
    const pkg = await inspect(buf, p => {
      if (p.stage === 'verify') setScrimProgress(p.done, p.total, '校验文件摘要');
    });

    S.pkg = pkg;
    S.fileName = file.name;
    S.images = {};
    S.fileEdits = {};
    S.sizes = new Map();
    for (const u of S.urls.values()) URL.revokeObjectURL(u);
    S.urls.clear();
    S.stale = true;

    $('drop').classList.add('hidden');
    $('overviewBody').classList.remove('hidden');
    $('fileName').textContent = file.name;
    $('fileMeta').textContent = `${fmtSize(file.size)} · ${pkg.entries.length} 项 · ${pkg.manifest?.package || '未知包名'}`;

    hideScrim();
    renderForm();
    renderKV();
    renderVerify();
    renderNotice();
    renderDirty();
    updateAdvancedSummary();
    setChip(pkg.verify && pkg.verify.rsaOk && pkg.verify.digestOk && pkg.verify.badFiles === 0 ? 'ok' : 'warn',
      pkg.verify ? '签名已校验' : '未签名');

    const v = pkg.verify;
    const ok = v && v.digestOk && v.rsaOk && v.badFiles === 0;
    if (!opts.fromHistory) {
      await addHistory({
        kind: 'load',
        file: file.name,
        pkg: pkg.manifest?.package || '',
        name: pkg.manifest?.name || '',
        version: pkg.manifest?.versionName || '',
        size: file.size,
        verified: Boolean(ok),
      }, S.settings.storeFiles ? buf : null);
    }
    snack(`解析完成 ${Math.round(performance.now() - t0)} ms · ${v ? (ok ? '签名有效' : '签名异常') : '未签名'}`);
  } catch (e) {
    setChip('bad', '无法解析');
    snack(String(e.message || e));
  } finally {
    hideScrim();
    S.busy = false;
    renderDirty();
  }
}

function updateFab() {
  const ready = Boolean(S.pkg && S.identity && !S.busy);
  const btn = $('exportBtn');
  if (btn) btn.disabled = !ready;
  const state = $('toolState');
  if (state) state.textContent = S.pkg ? '可用' : '载入包后可用';
}

async function doExport() {
  if (!S.pkg || S.busy) return;
  if (!S.identity) {
    expandSignature(true);
    snack('先设置签名身份');
    return;
  }
  const patch = collectPatch();
  const err = validate(patch.manifest);
  if (err) { snack(err); return; }

  S.busy = true;
  const btn = $('exportBtn');
  btn.classList.add('is-loading');
  btn.disabled = true;
  const before = S.pkg.bytes.length;
  showScrim('正在重新打包', '计算文件摘要');

  try {
    const out = await repack(S.pkg, patch, S.identity, p => {
      if (p.stage === 'digest') setScrimProgress(p.done, p.total, '计算文件摘要');
    });
    const outName = `${patch.manifest.package}.release.${patch.manifest.versionName}.rpk`;
    await saveBlob(outName, out);

    S.lastExport = { name: outName, bytes: out };
    $('recentCard').classList.remove('hidden');
    $('recentName').textContent = outName;

    const delta = out.length - before;
    const sign = `${delta >= 0 ? '+' : '-'}${fmtSize(Math.abs(delta))}`;
    hideScrim();

    let ok = null;
    if (S.settings.optVerify) {
      showScrim('正在自检导出的包', '重新解析刚生成的文件');
      const check = await inspect(out);
      ok = Boolean(check.verify.digestOk && check.verify.rsaOk && check.verify.badFiles === 0);
      hideScrim();
      snack(`已导出 ${fmtSize(out.length)}（${sign}）· ${ok ? '签名自检通过' : '签名自检失败'}`);
    } else {
      snack(`已导出 ${fmtSize(out.length)}（${sign}）`);
    }

    await addHistory({
      kind: 'export',
      file: outName,
      pkg: patch.manifest.package,
      name: patch.manifest.name,
      version: patch.manifest.versionName,
      size: out.length,
      verified: ok,
    }, S.settings.storeFiles ? out : null);
  } catch (e) {
    snack(`导出失败：${e.message || e}`);
  } finally {
    hideScrim();
    S.busy = false;
    btn.classList.remove('is-loading');
    renderDirty();
  }
}

/* ---------- 工具箱：应用伪装 ---------- */

async function loadCatalog() {
  if (S.tbCatalog) return S.tbCatalog;
  const res = await fetch('assets/icons/catalog.json', { cache: 'force-cache' });
  S.tbCatalog = await res.json();
  return S.tbCatalog;
}

async function renderToolbox() {
  const grid = $('tbGrid');
  let cat;
  try {
    cat = await loadCatalog();
  } catch (e) {
    grid.textContent = '';
    grid.appendChild(el('p', 'md-body-small md-muted', '图标库读取失败'));
    return;
  }
  const set = cat[S.tbOs];
  grid.textContent = '';
  for (const item of set) {
    const tile = el('div', 'md-tile');
    tile.dataset.name = item.id;
    const frame = el('div', 'md-tile__img');
    const im = new Image();
    im.src = `assets/icons/${S.tbOs}/${item.id}.png`;
    im.alt = item.name;
    im.loading = 'lazy';
    frame.appendChild(im);
    tile.append(frame,
      el('div', 'md-tile__name', item.name),
      el('div', 'md-tile__meta', item.id));
    tile.addEventListener('click', () => applyDisguise(item, S.tbOs));
    grid.appendChild(tile);
  }
}

async function applyDisguise(item, os) {
  if (!S.pkg) { snack('先载入一个包'); return; }
  try {
    const bytes = new Uint8Array(await (await fetch(`assets/icons/${os}/${item.id}.png`)).arrayBuffer());
    const name = iconName();
    const meta = imgMeta(name) || { w: 100, h: 100 };
    const out = await resizePng(bytes, meta.w || 100, meta.h || 100);

    S.images[name] = out;
    S.sizes.set(name, { w: meta.w || 100, h: meta.h || 100 });
    $('fName').value = item.name;

    closeLayer();
    goTo(1, true);
    renderIcon();
    updateTile(name);
    renderDirty();
    snack(`已套用「${item.name}」`);
  } catch (e) {
    snack(`套用失败：${e.message || e}`);
  }
}

function resizePng(bytes, w, h) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    const img = new Image();
    img.onload = async () => {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d');
      const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * s;
      const dh = img.naturalHeight * s;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      URL.revokeObjectURL(url);
      if (!blob) { reject(new Error('转换失败')); return; }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('解码失败')); };
    img.src = url;
  });
}


/* ---------- 工具箱：MiBandkey-Lite AuthKey 本机日志解析 ---------- */
const MiBandkey = {
  candidates: new Map(),
  models: {
    'miwear.watch.n67cn': '小米手环9 Pro',
    'miwear.watch.n67': '小米手环9',
    'miwear.watch.p67': '小米手环9 Pro',
    'miwear.watch.n66': '小米手表S3',
    'mijia.watch.n62': '小米手表4',
    'hqbd3.watch.l67': '小米手环7 Pro',
    'lchz.watch.m67': '小米手环8 Pro',
    'hmpace.watch.v7': '小米手环7'
  },
  merge(key, data) {
    if (!/^[0-9a-f]{32}$/i.test(key)) return;
    key = key.toLowerCase();
    const old = this.candidates.get(key);
    if (!old) {
      this.candidates.set(key, { key, hits: 1, ...data });
      return;
    }
    old.hits += 1;
    if ((data.score || 0) > old.score) {
      old.score = data.score || 0;
      old.context = data.context || '';
      old.sourceName = data.sourceName || '';
      old.matchType = data.matchType || 'scan';
    }
    if (!old.mac && data.mac) old.mac = data.mac;
    if (!old.deviceName && data.deviceName) old.deviceName = data.deviceName;
  },
  score(context) {
    const s = context.toLowerCase();
    return (s.includes('auth') ? 50 : 0) + (s.includes('key') ? 25 : 0) + (s.includes('secret') ? 25 : 0);
  },
  modelName(line) {
    const m = /model='([^']+)'/.exec(line);
    if (!m) return '';
    return Object.keys(this.models).sort((a,b) => b.length-a.length)
      .find(k => m[1].includes(k)) ? this.models[Object.keys(this.models).sort((a,b) => b.length-a.length).find(k => m[1].includes(k))] : '';
  },
  parseFile(text, sourceName) {
    const lines = text.split(/\r?\n/);
    let listenerSeen = false, jsonCollecting = false, jsonLines = [];
    const parseJson = () => {
      if (!jsonLines.length) return;
      try {
        const obj = JSON.parse(jsonLines.join('\n'));
        const d = obj?.deviceInfo?.device, detail = d?.detail;
        const token = typeof detail?.token === 'string' ? detail.token : '';
        if (/^[0-9a-f]{32}$/i.test(token)) {
          const mac = typeof detail.mac === 'string' ? detail.mac : '';
          const name = typeof d.name === 'string' ? d.name : '';
          this.merge(token, { context: jsonLines.join(' ').replace(/\s+/g,' ').slice(0,160), sourceName,
            score: 90 + (mac ? 5 : 0) + (name ? 5 : 0), matchType: 'mainLogJson', mac, deviceName: name });
        }
      } catch {}
    };
    for (const line of lines) {
      if (jsonCollecting) {
        if (line.trimStart().startsWith('20') || jsonLines.length >= 1000) {
          parseJson(); jsonCollecting = false; jsonLines = [];
        } else {
          jsonLines.push(line); continue;
        }
      }
      if (line.includes('deviceKey:')) {
        const re = /deviceKey:([0-9a-zA-Z:]+)/g;
        let m;
        while ((m = re.exec(line))) {
          const v = m[1];
          if (v.length === 41) {
            const mac = v.slice(0,9), key = v.slice(9).toLowerCase();
            this.merge(key, { context: line.replace(/\s+/g,' ').trim().slice(0,160), sourceName,
              score: 95, matchType: 'deviceKey', mac, deviceName: '设备' + mac });
          }
        }
      }
      if (line.includes('encryptKey') && line.includes('token') && line.includes('mac') && line.includes('model')) {
        for (const segment of line.split('Device')) {
          const km = /encryptKey=([0-9a-fA-F]+)/.exec(segment);
          const mm = /mac=([0-9A-Fa-f:]+)/.exec(segment);
          if (!km || !mm || km[1].length < 32) continue;
          const key = km[1].slice(-32), mac = mm[1], deviceName = this.modelName(segment);
          this.merge(key, { context: segment.replace(/\s+/g,' ').trim().slice(0,160), sourceName,
            score: 90 + (mac ? 5 : 0) + (deviceName ? 5 : 0), matchType: 'encryptKey', mac, deviceName });
        }
      }
      if (line.includes('addDeviceChangeListener')) listenerSeen = true;
      else if (listenerSeen) {
        listenerSeen = false;
        if (line.trimStart().startsWith('{')) { jsonCollecting = true; jsonLines = [line]; }
      }
      const re = /[0-9a-fA-F]{32,}/g;
      let m;
      while ((m = re.exec(line))) {
        const run = m[0];
        if (![32,64].includes(run.length) || /^([0-9a-f])\1+$/i.test(run)) continue;
        const key = (run.length === 32 ? run : run.slice(-32)).toLowerCase();
        const context = line.slice(Math.max(0,m.index-60), Math.min(line.length,m.index+run.length+60)).replace(/\s+/g,' ').trim();
        this.merge(key, { context, sourceName, score: this.score(context), matchType: 'scan', mac: '', deviceName: '' });
      }
    }
    if (jsonCollecting) parseJson();
  },
  render() {
    const list = $('miBandkeyResults');
    list.textContent = '';
    const items = [...this.candidates.values()].sort((a,b) => b.score-a.score || b.hits-a.hits);
    $('miBandkeyCount').textContent = `${items.length} 个候选`;
    $('miBandkeyResultCard').hidden = !items.length;
    for (const item of items) {
      const card = el('div', 'md-card md-card--filled md-stack');
      const row = el('div', 'md-row md-row--between');
      const key = el('strong', 'md-body-medium', item.key);
      const copy = el('button', 'md-btn md-btn--text', '复制');
      copy.type = 'button';
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(item.key); snack('AuthKey 已复制'); }
        catch { snack('复制失败，请检查浏览器剪贴板权限'); }
      });
      row.append(key, copy);
      card.appendChild(row);
      const details = [item.deviceName, item.mac, `置信 ${item.score}`, `出现 ${item.hits} 次`].filter(Boolean).join(' · ');
      card.appendChild(el('p', 'md-body-small md-muted', details));
      const typeLabel = ({ encryptKey: '旧日志格式', deviceKey: '新日志格式', mainLogJson: 'main log JSON', scan: '通用扫描' })[item.matchType] || '通用扫描';
      card.appendChild(el('p', 'md-body-small md-muted', `${item.sourceName} · ${typeLabel}`));
      if (item.context) card.appendChild(el('p', 'md-body-small md-muted', item.context));
      list.appendChild(card);
    }
  }
};

$('toolMiBandkey').addEventListener('click', () => {
  MiBandkey.candidates.clear();
  $('miBandkeyFiles').value = '';
  $('miBandkeyStatus').textContent = '尚未选择日志文件。';
  $('miBandkeyResultCard').hidden = true;
  $('miBandkeyResults').textContent = '';
  openLayer('miBandkey');
});
$('miBandkeyPick').addEventListener('click', () => $('miBandkeyFiles').click());
$('miBandkeyLayer').querySelector('[data-back]').addEventListener('click', () => closeLayer());
$('miBandkeyFiles').addEventListener('change', async event => {
  const files = [...(event.target.files || [])];
  if (!files.length) return;
  MiBandkey.candidates.clear();
  $('miBandkeyResultCard').hidden = true;
  $('miBandkeyStatus').textContent = `正在解析 ${files.length} 个文件…`;
  $('miBandkeyPick').disabled = true;
  try {
    let done = 0, bytes = 0;
    for (const file of files) {
      if (file.size > 50 * 1024 * 1024) {
        $('miBandkeyStatus').textContent = `${file.name} 超过 50 MB，已跳过。`;
        continue;
      }
      const text = await file.text();
      bytes += file.size;
      MiBandkey.parseFile(text, file.name);
      done++;
      $('miBandkeyStatus').textContent = `已解析 ${done}/${files.length} 个文件…`;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    MiBandkey.render();
    const count = MiBandkey.candidates.size;
    $('miBandkeyStatus').textContent = count
      ? `完成：已读取 ${done} 个文件（${fmtSize(bytes)}），找到 ${count} 个候选密钥。${count > 1 ? '请核对设备信息与置信度。' : ''}`
      : `已读取 ${done} 个文件，但未找到候选密钥。请确认选择的是 com.mi.health 的 log 日志文件。`;
  } catch (error) {
    $('miBandkeyStatus').textContent = `解析失败：${error.message || error}`;
  } finally {
    $('miBandkeyPick').disabled = false;
    event.target.value = '';
  }
});

/* ---------- 工具箱：app-release RPK / BIN 图标与信息配置 ---------- */
function releaseRenderIdentity() {
  const id = S.identity;
  const chip = $('releaseIdentityChip');
  if (!chip) return;
  chip.textContent = id ? '已就绪' : '未设置';
  chip.className = `md-chip${id ? ' is-ok' : ''}`;
  $('releaseIdentityName').textContent = id ? (id.cn || '未命名身份') : '未设置签名身份';
  const fp = id ? fingerprint() : '';
  $('releaseIdentityInfo').textContent = id
    ? `${fp ? `指纹 ${fp.match(/../g).join(' ')}` : '身份已加载'} · 与编辑页同步`
    : '与「编辑 → 签名与导出」共用同一签名身份';
  for (const idName of ['releaseIdentityExportKey', 'releaseIdentityExportCert', 'releaseIdentityExportPub', 'releaseIdentityExportZip']) {
    $(idName).disabled = !id;
  }
}

function releaseSetPreview(bytes, label, sizeText = '') {
  const box = $('releaseIconPreview');
  if (ReleaseTool.iconUrl) URL.revokeObjectURL(ReleaseTool.iconUrl);
  ReleaseTool.iconUrl = '';
  box.textContent = '';
  if (bytes) {
    const blob = new Blob([bytes], { type: ReleaseTool.iconMime || 'image/png' });
    ReleaseTool.iconUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.alt = label;
    img.src = ReleaseTool.iconUrl;
    box.appendChild(img);
  } else {
    box.appendChild(el('span', 'md-body-small md-muted', '原图标'));
  }
  $('releaseIconLabel').textContent = label;
  $('releaseIconSize').textContent = sizeText || (bytes ? '已选择新图标' : '保留原图标');
}

function releaseRenderIcons() {
  const grid = $('releaseIconGrid');
  grid.textContent = '';
  for (const [id, label] of RELEASE_ICONS) {
    const tile = el('div', 'md-tile');
    tile.dataset.icon = id;
    const frame = el('div', 'md-tile__img');
    const img = new Image();
    img.src = `assets/toolbox-release-icons/${id}.png`;
    img.alt = label;
    img.loading = 'lazy';
    frame.appendChild(img);
    tile.append(frame, el('div', 'md-tile__name', label));
    tile.addEventListener('click', async () => {
      try {
        const bytes = new Uint8Array(await (await fetch(`assets/toolbox-release-icons/${id}.png`)).arrayBuffer());
        const size = pngSize(bytes);
        ReleaseTool.iconBytes = bytes;
        ReleaseTool.iconLabel = label;
        ReleaseTool.iconSizeMode = 'match';
        ReleaseTool.iconDimensions = size || null;
        ReleaseTool.iconMime = 'image/png';
        for (const item of grid.children) item.classList.toggle('is-selected', item === tile);
        releaseSetPreview(bytes, label, size ? `${size.w} × ${size.h} PNG` : 'PNG');
      } catch (e) { snack(`读取内置图标失败：${e.message || e}`); }
    });
    grid.appendChild(tile);
  }
}

function releaseResetConfig() {
  const pkg = ReleaseTool.pkg;
  if (!pkg?.manifest) return;
  $('releaseName').value = pkg.manifest.name || '';
  $('releasePackage').value = pkg.manifest.package || '';
  ReleaseTool.iconBytes = null;
  ReleaseTool.iconLabel = '不修改图标';
  ReleaseTool.iconSizeMode = 'match';
  ReleaseTool.iconDimensions = null;
  ReleaseTool.iconMime = 'image/png';
  for (const item of $('releaseIconGrid').children) item.classList.remove('is-selected');
  const originalSize = pkg.icon ? pngSize(pkg.icon) : null;
  releaseSetPreview(pkg.icon || null, '不修改图标', originalSize ? `保留原图标 · ${originalSize.w} × ${originalSize.h}` : '保留原图标');
  $('releaseStatus').textContent = '配置已重置。';
}

async function releaseLoadFile(file) {
  if (!file) return;
  $('releaseStatus').textContent = '正在读取并检查文件…';
  $('releaseFileInfo').textContent = file.name;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pkg = await inspect(bytes, p => {
      if (p.stage === 'verify') $('releaseStatus').textContent = `正在校验文件… ${p.done}/${p.total}`;
    });
    if (!pkg.manifest || !pkg.entries.some(e => e.name === 'manifest.json')) {
      throw new Error('未找到有效的 manifest.json，不是可处理的 Vela RPK / BIN 文件');
    }
    if (!pkg.manifest.router) throw new Error('manifest.json 缺少 router 字段，无法按 app-release 规则处理');
    if (!pkg.manifest.router.entry) throw new Error('manifest.json 缺少 router.entry，无法按 app-release 规则处理');
    ReleaseTool.pkg = pkg;
    ReleaseTool.fileName = file.name;
    ReleaseTool.lastExport = null;
    $('releaseConfigPanel').hidden = false;
    $('releaseIconPanel').hidden = false;
    $('releaseActions').hidden = false;
    $('releaseShare').disabled = true;
    $('releaseFileInfo').textContent = `${file.name} · ${fmtSize(bytes.length)} · ${pkg.entries.length} 项 · ${pkg.manifest.package || '未知包名'}`;
    releaseResetConfig();
    try {
      const saved = JSON.parse(localStorage.getItem('rpk-app-release-config') || '{}');
      if (saved.name) $('releaseName').value = saved.name;
      if (saved.package) $('releasePackage').value = saved.package;
    } catch {}
    $('releaseStatus').textContent = pkg.sig?.present
      ? '文件已载入。处理后会使用当前签名身份重新签名。'
      : '文件已载入。处理后会使用当前签名身份生成签名。';
  } catch (e) {
    ReleaseTool.pkg = null;
    $('releaseConfigPanel').hidden = true;
    $('releaseIconPanel').hidden = true;
    $('releaseActions').hidden = true;
    $('releaseFileInfo').textContent = file.name;
    $('releaseStatus').textContent = `读取失败：${e.message || e}`;
    snack(`无法处理文件：${e.message || e}`);
  }
}

function releaseDeviceWidth() { return ReleaseTool.deviceType === 'pro' ? 336 : 192; }
function releaseCurrentConfig() {
  return {
    deviceType: ReleaseTool.deviceType,
    name: $('releaseName').value,
    package: $('releasePackage').value,
    iconLabel: ReleaseTool.iconLabel,
  };
}
function releaseSaveConfigSilent() { try { localStorage.setItem('rpk-app-release-config', JSON.stringify(releaseCurrentConfig())); } catch {} }
function releaseSaveConfig() {
  try {
    localStorage.setItem('rpk-app-release-config', JSON.stringify(releaseCurrentConfig()));
    snack('配置已保存');
  } catch (e) { snack(`保存配置失败：${e.message || e}`); }
}
function releaseLoadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem('rpk-app-release-config') || '{}');
    if (saved.deviceType === 'normal' || saved.deviceType === 'pro') ReleaseTool.deviceType = saved.deviceType;
    for (const radio of document.querySelectorAll('input[name="releaseDeviceType"]')) radio.checked = radio.value === ReleaseTool.deviceType;
  } catch {}
}
function releaseFormatNumber(value) {
  if (!Number.isFinite(value)) return String(value);
  return String(Math.round(value * 100) / 100);
}
function releaseScalePx(source, factor) {
  if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 0.0001) return source;
  return source.replace(/(\d+\.?\d*)\s*px\b/g, (all, n) => `${releaseFormatNumber(Number(n) * factor)}px`);
}
function releaseScaleNumbersInContext(source, fromWidth, toWidth) {
  const factor = fromWidth > 0 ? toWidth / fromWidth : 1;
  let result = releaseScalePx(source, factor);
  if (Number.isFinite(factor) && factor > 0 && Math.abs(factor - 1) >= 0.0001) {
    result = result.replace(/(["'])\s*[:=]\s*(\d+\.?\d*)(?=[\s,}\n\r])/g,
      (all, quote, number) => `${quote}: ${releaseFormatNumber(Number(number) * factor)}`);
  }
  // 保留 uri 的完整路徑；BLT 返回目標已在封裝前替換為原始 router.entry。
  return result;
}
// 與 app-release 的 RpkProcessor.modifyManifest() 一致：
// router.entry 固定指向 pages/blt，並在 router.pages 中註冊 BLT 元件。
function releaseApplyManifest(manifest, name, packageName) {
  const next = JSON.parse(JSON.stringify(manifest || {}));
  if (name) next.name = name;
  if (packageName) next.package = packageName;
  const router = next.router && typeof next.router === 'object' ? { ...next.router } : {};
  const pages = router.pages && typeof router.pages === 'object' ? { ...router.pages } : {};
  router.entry = 'pages/blt';
  pages['pages/blt'] = { component: 'blt' };
  router.pages = pages;
  next.router = router;
  return next;
}
function releaseResolveIconChoice(sourceSize, targetSize) {
  if (!sourceSize || !targetSize || (sourceSize.w === targetSize.w && sourceSize.h === targetSize.h)) return Promise.resolve('match');
  $('releaseSizeMessage').textContent = `所选图标为 ${sourceSize.w} × ${sourceSize.h}，原图标为 ${targetSize.w} × ${targetSize.h}。请选择处理方式。`;
  const backdrop = $('releaseSizeDialog');
  backdrop.hidden = false;
  return new Promise(resolve => {
    const finish = value => {
      backdrop.hidden = true;
      $('releaseSizeMatch').removeEventListener('click', onMatch);
      $('releaseSizeIgnore').removeEventListener('click', onIgnore);
      $('releaseSizeCancel').removeEventListener('click', onCancel);
      resolve(value);
    };
    const onMatch = () => finish('match');
    const onIgnore = () => finish('ignore');
    const onCancel = () => finish(null);
    $('releaseSizeMatch').addEventListener('click', onMatch, { once: true });
    $('releaseSizeIgnore').addEventListener('click', onIgnore, { once: true });
    $('releaseSizeCancel').addEventListener('click', onCancel, { once: true });
  });
}

async function releaseProcess() {
  const pkg = ReleaseTool.pkg;
  if (!pkg?.manifest) { snack('请先选择 RPK / BIN 文件'); return; }
  if (!S.identity?.key || !S.identity?.certDer || !S.identity?.pubDer) {
    snack('请先到「编辑 → 签名与导出」建立或导入签名身份'); return;
  }
  const name = $('releaseName').value.trim();
  const packageName = $('releasePackage').value.trim();
  if (packageName && !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(packageName)) {
    snack('包名格式不正确，例如 com.example.app'); return;
  }
  const oldPackage = String(pkg.manifest.package || '');
  if (packageName && packageName !== oldPackage && !confirm(`即将修改包名为：\n${packageName}\n\n这会导致设备将应用视为全新应用，旧应用数据不会自动迁移。是否继续？`)) return;

  const manifest = releaseApplyManifest(pkg.manifest, name, packageName);
  const patch = { manifestText: JSON.stringify(manifest, null, 2) + '\n', images: {}, files: {} };
  // app-release 也會同步修改存在的 manifest-watch.json。
  if (pkg.entries.some(e => e.name === 'manifest-watch.json' && !e.isDir)) {
    if (!pkg.watch) throw new Error('manifest-watch.json 格式無效，app-release 無法修改');
    const watchManifest = releaseApplyManifest(pkg.watch, name, packageName);
    patch.watchText = JSON.stringify(watchManifest, null, 2) + '\n';
  }
  const btn = $('releaseProcess');
  btn.disabled = true; btn.classList.add('is-loading');
  showScrim('正在处理 RPK / BIN', '注入设备页面、修改信息与图标并重新签名');
  try {
    const scriptAsset = ReleaseTool.deviceType === 'pro' ? 'assets/toolbox-release-core/bltpro.js' : 'assets/toolbox-release-core/blt.js';
    const scriptResponse = await fetch(scriptAsset, { cache: 'no-store' });
    if (!scriptResponse.ok) throw new Error(`无法读取 ${ReleaseTool.deviceType === 'pro' ? 'Pro' : '普通'}版页面资源`);
    let bltSource = await scriptResponse.text();
    // BLT 頁面連點五次後，返回原始 RPK 的 router.entry；manifest.router.entry
    // 會在 releaseApplyManifest() 中改成 pages/blt，因此必須在修改前從原始 manifest 讀取。
    const originalEntry = String(pkg.manifest?.router?.entry || '').trim();
    if (!originalEntry) throw new Error('原始 manifest.json 缺少 router.entry，無法設定 BLT 頁面的返回目標');
    const originalEntryUri = originalEntry.startsWith('/') ? originalEntry : `/${originalEntry}`;
    const routePlaceholder = "'__RPK_ORIGINAL_ROUTER_ENTRY__'";
    if (!bltSource.includes(routePlaceholder)) throw new Error('BLT 页面资源缺少原始入口路由占位符');
    bltSource = bltSource.replaceAll(routePlaceholder, JSON.stringify(originalEntryUri));
    const sourceWidth = Number(pkg.manifest?.config?.designWidth) || (ReleaseTool.deviceType === 'pro' ? 336 : 192);
    bltSource = releaseScaleNumbersInContext(bltSource, sourceWidth, releaseDeviceWidth());
    // app-release 將原始資源檔名保留在 pages/blt/ 下，不覆寫原 router.entry 檔案。
    const scriptName = ReleaseTool.deviceType === 'pro' ? 'bltpro.js' : 'blt.js';
    patch.files[`pages/blt/${scriptName}`] = new TextEncoder().encode(bltSource);
    const bluetoothResponse = await fetch('assets/toolbox-release-core/bluetooth.png', { cache: 'no-store' });
    if (bluetoothResponse.ok) patch.images['common/bluetooth.png'] = new Uint8Array(await bluetoothResponse.arrayBuffer());

    if (ReleaseTool.iconBytes) {
      const iconPath = String(manifest.icon || '/common/icon.png').replace(/^\//, '');
      const target = pkg.icon ? pngSize(pkg.icon) : { w: 96, h: 96 };
      const sourceSize = ReleaseTool.iconDimensions || pngSize(ReleaseTool.iconBytes) || { w: 96, h: 96 };
      let choice = ReleaseTool.iconSizeMode;
      if (ReleaseTool.iconLabel.startsWith('自定义') || ReleaseTool.iconLabel.includes('.')) {
        choice = await releaseResolveIconChoice(sourceSize, target);
        if (!choice) throw new Error('已取消图标设置');
      }
      const w = choice === 'match' ? target.w : sourceSize.w;
      const h = choice === 'match' ? target.h : sourceSize.h;
      patch.images[iconPath] = await resizePng(ReleaseTool.iconBytes, w || 96, h || 96);
    }
    const out = await repack(pkg, patch, S.identity, p => {
      if (p.stage === 'digest') setScrimProgress(p.done, p.total, '正在计算文件摘要');
      else if (p.stage === 'prepare') setScrimProgress(p.done, p.total, '正在准备文件');
    });
    const base = ReleaseTool.fileName.replace(/\.(rpk|bin|zip)$/i, '');
    const ext = /\.bin$/i.test(ReleaseTool.fileName) ? '.bin' : /\.zip$/i.test(ReleaseTool.fileName) ? '.zip' : '.rpk';
    const outName = `${base}-configured${ext}`;
    ReleaseTool.lastExport = { name: outName, bytes: out };
    await saveBlob(outName, out);
    $('releaseShare').disabled = false;
    $('releaseStatus').textContent = `处理完成：${outName} · ${fmtSize(out.length)}。已注入${ReleaseTool.deviceType === 'pro' ? ' Pro' : ' 普通'}版页面并重新签名。`;
    await addHistory({ kind: 'export', file: outName, pkg: manifest.package, name: manifest.name, version: manifest.versionName, size: out.length, verified: null }, out);
    snack(`处理完成：${outName}`);
  } catch (e) {
    $('releaseStatus').textContent = `处理失败：${e.message || e}`;
    snack(`处理失败：${e.message || e}`);
  } finally {
    hideScrim(); btn.disabled = false; btn.classList.remove('is-loading');
  }
}

/* ---------- 设置 ---------- */

function applyTheme(choice) {
  const root = document.documentElement;
  if (choice === 'auto') root.removeAttribute('data-theme');
  else root.dataset.theme = choice;
  try { localStorage.setItem('rpk-theme', choice); } catch { }
  for (const b of $('themeSeg').children) {
    b.setAttribute('aria-pressed', String(b.dataset.themeChoice === choice));
  }
}

function renderSettingsPage() {
  $('updAuto').checked = S.settings.updAuto;
  $('updMirror').value = S.settings.updMirror;
  $('stRecord').checked = S.settings.record;
  $('stFiles').checked = S.settings.storeFiles;
  $('stIdentity').checked = S.settings.autoIdentity;
  $('optVerify').checked = S.settings.optVerify;
  $('optWatch').checked = S.settings.optWatch;
  $('appearanceHint').textContent = appearanceSummary();
  updateStorageHint();
}

/* ---------- 顶栏与底栏 ---------- */

const APPEARANCE_DEFAULTS = {
  barTopBlur: false,
  barTopPx: 16,
  barNavBlur: false,
  barNavPx: 20,
  roundTop: false,
  barFloat: false,
};

function appearanceSummary() {
  const s = S.settings;
  const on = [];
  if (s.barTopBlur) on.push('顶栏模糊');
  if (s.roundTop) on.push('圆形顶栏');
  if (s.barNavBlur) on.push('底栏模糊');
  if (s.barFloat) on.push('悬浮底栏');
  return on.length ? on.join(' · ') : '全部关闭';
}

function paintSlider(input) {
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const v = Number(input.value);
  const p = max > min ? ((v - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--p', `${p.toFixed(2)}%`);
}

function applyAppearance() {
  const s = S.settings;
  const blurTop = s.barTopBlur && s.barTopPx > 0;
  const blurNav = s.barNavBlur && s.barNavPx > 0;
  const root = document.documentElement;

  document.body.classList.toggle('has-top-blur', blurTop);
  document.body.classList.toggle('has-nav-blur', blurNav);
  document.body.classList.toggle('top-round', Boolean(s.roundTop));
  document.body.classList.toggle('nav-floating', Boolean(s.barFloat));

  root.style.setProperty('--top-blur', `${s.barTopPx}px`);
  root.style.setProperty('--nav-blur', `${s.barNavPx}px`);
}

function renderAppearance() {
  const s = S.settings;

  $('apTopBlur').checked = s.barTopBlur;
  $('apNavBlur').checked = s.barNavBlur;
  $('apRoundTop').checked = s.roundTop;
  $('apFloatNav').checked = s.barFloat;

  $('apTopPx').value = s.barTopPx;
  $('apNavPx').value = s.barNavPx;

  $('apTopPx').disabled = !s.barTopBlur;
  $('apNavPx').disabled = !s.barNavBlur;

  $('apTopPxSlot').classList.toggle('is-off', !s.barTopBlur);
  $('apNavPxSlot').classList.toggle('is-off', !s.barNavBlur);

  $('apTopPxVal').textContent = `${s.barTopPx} px`;
  $('apNavPxVal').textContent = `${s.barNavPx} px`;
  $('apTopChip').textContent = s.roundTop ? '圆形' : '标准';

  paintSlider($('apTopPx'));
  paintSlider($('apNavPx'));

  applyAppearance();
}

/* ---------- 更新检查 ---------- */

const UPDATE_URL = 'https://raw.githubusercontent.com/Baiyanscript/test/main/version.json';

async function checkUpdate(manual = false) {
  const mirror = (S.settings.updMirror || '').trim();
  const url = mirror ? mirror.replace(/\/+$/, '') + '/' + UPDATE_URL : UPDATE_URL;
  if (manual) $('updState').textContent = '正在检查…';
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const info = await res.json();
    if (Number(info.versionCode) > VERSION.code) {
      $('updState').textContent = `发现 ${info.versionName}`;
      openSheet(`新版本 ${info.versionName}`, [
        {
          label: '前往下载',
          icon: 'M11 3h2v9.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V3zM5 19h14v2H5z',
          onPick: () => {
            const android = /Android/i.test(navigator.userAgent);
            const target = (android && info.apk) || info.url || 'https://github.com/baiyanscript/test/releases';
            window.open(target, '_blank', 'noopener');
          },
        },
        { label: '稍后', icon: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 5v5.6l4 2.4-.9 1.5L11 13V7h2z', onPick: () => { } },
      ]);
      if (!manual) return;
    } else {
      $('updState').textContent = '已是最新';
      if (manual) snack('已是最新版本');
    }
  } catch (e) {
    if (manual) $('updState').textContent = `检查失败：${e.message || e}`;
  }
}

/* ---------- 条款 ---------- */

const CONSENT_KEY = 'rpk-consent-v2';
let gateMode = 'first';
let gateBound = false;
let gateRefresh = () => { };

function readConsent() {
  try { return JSON.parse(localStorage.getItem(CONSENT_KEY) || 'null'); } catch { return null; }
}

function bindGate() {
  if (gateBound) return;
  gateBound = true;

  const scroll = $('gateScroll');
  const box = $('gateConsent').querySelector('input');
  const accept = $('gateAccept');

  gateRefresh = () => {
    const max = scroll.scrollHeight - scroll.clientHeight;
    const ratio = max <= 0 ? 1 : Math.min(1, scroll.scrollTop / max);
    $('gateBar').style.width = `${(ratio * 100).toFixed(1)}%`;

    if (gateMode === 'view') { accept.disabled = false; return; }

    const atEnd = ratio >= 0.999;
    if (atEnd && box.disabled) {
      box.disabled = false;
      $('gateConsent').classList.remove('is-locked');
    }
    accept.disabled = !(atEnd && box.checked);
  };

  scroll.addEventListener('scroll', gateRefresh, { passive: true });
  box.addEventListener('change', () => {
    $('gateConsent').classList.toggle('is-signed', box.checked);
    gateRefresh();
  });

  accept.addEventListener('click', () => {
    if (gateMode === 'first') {
      try {
        localStorage.setItem(CONSENT_KEY, JSON.stringify({ accepted: true, at: new Date().toISOString(), version: 2 }));
      } catch { }
      renderTermsHint();
    }
    closeGate();
  });
}

function closeGate() {
  const gate = $('consentGate');
  gate.classList.add('is-closing');
  document.body.classList.remove('is-busy');
  setTimeout(() => {
    gate.hidden = true;
    gate.classList.remove('is-closing');
  }, 220);
}

function openGate(mode) {
  bindGate();
  gateMode = mode;

  const gate = $('consentGate');
  const scroll = $('gateScroll');
  const box = $('gateConsent').querySelector('input');
  const label = $('gateConsent');
  const accept = $('gateAccept');

  gate.hidden = false;
  gate.classList.remove('is-closing');
  scroll.scrollTop = 0;

  if (mode === 'view') {
    box.checked = true;
    box.disabled = true;
    label.classList.add('is-signed');
    label.classList.remove('is-locked');
    accept.textContent = '关闭';
    $('gateBar').style.width = '100%';
  } else {
    box.checked = false;
    box.disabled = true;
    label.classList.remove('is-signed');
    label.classList.add('is-locked');
    accept.textContent = '继续';
    accept.disabled = true;
    $('gateBar').style.width = '0%';
    document.body.classList.add('is-busy');
  }

  requestAnimationFrame(gateRefresh);
}

function renderTermsHint() {
  const saved = readConsent();
  $('termsHint').textContent = saved?.accepted
    ? `已于 ${new Date(saved.at).toLocaleString('zh-CN', { hour12: false })} 同意`
    : '查看条款与隐私说明';
}

function initConsent() {
  const saved = readConsent();
  if (saved && saved.accepted) { renderTermsHint(); return; }
  openGate('first');
}

/* ---------- 签名区块展开 ---------- */

function expandSignature(open) {
  const body = $('sigBody');
  const toggle = $('sigToggle');
  body.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  $('sigBlock').classList.toggle('is-open', open);
  if (open) $('sigBlock').scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/* ---------- 初始化 ---------- */

loadSettings();
buildNav();

const savedTheme = (() => { try { return localStorage.getItem('rpk-theme') || S.settings.theme; } catch { return S.settings.theme; } })();
applyTheme(savedTheme);
applyAppearance();
renderKV();
renderVerify();
renderImages();
renderForm();
renderIdentity();
renderSettingsPage();
renderAppearance();
renderHistory();
updateAdvancedSummary();
initConsent();
restoreIdentity().then(() => updateStorageHint());
$('topTitle').textContent = PAGES[0].label;
setTrack(0, false);

/* ---------- 事件绑定 ---------- */

$('drop').addEventListener('click', () => $('fileInput').click());
$('drop').addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fileInput').click(); }
});

document.addEventListener('dragover', e => {
  e.preventDefault();
  $('drop').classList.add('over');
});
document.addEventListener('dragleave', e => {
  if (!e.relatedTarget) $('drop').classList.remove('over');
});
document.addEventListener('drop', e => {
  e.preventDefault();
  $('drop').classList.remove('over');
  const f = e.dataTransfer?.files?.[0];
  if (f) loadFile(f);
});

$('fileInput').addEventListener('change', e => {
  const f = e.target.files?.[0];
  if (f) loadFile(f);
  e.target.value = '';
});

$('changeFile').addEventListener('click', () => $('fileInput').click());

for (const id of ['fName', 'fPackage', 'fVersionName', 'fVersionCode']) {
  $(id).addEventListener('input', renderDirty);
}

$('pickIcon').addEventListener('click', () => {
  S.pending = { name: iconName() };
  $('imageInput').click();
});

$('imageInput').addEventListener('change', e => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  const target = S.pending?.name;
  if (!target) return;
  if (!Ed.name || Ed.name !== target) {
    const meta = imgMeta(target) || { w: 0, h: 0 };
    Ed.name = target;
    Ed.W = meta.w;
    Ed.H = meta.h;
    Ed.circle = false;
    Ed.lock = true;
    Ed.zoom = 1;
    Ed.dx = 0;
    Ed.dy = 0;
    $('edSub').textContent = target;
  }
  loadIntoEditor(f);
});

$('tabImages').addEventListener('click', () => setTab('images'));
$('tabFiles').addEventListener('click', () => setTab('files'));
$('search').addEventListener('input', () => { if (S.tab === 'files') renderFiles(); else renderImages(); });

$('exportImages').addEventListener('click', async () => {
  if (!S.pkg) return;
  const files = S.pkg.images.map(i => ({ name: i.name, data: imageBytes(i.name) })).filter(f => f.data);
  const out = makeZip(files);
  await saveBlob(`${S.pkg.manifest?.package || 'rpk'}-images.zip`, out);
  snack(`已导出 ${files.length} 张图片`);
});

/* 进阶文件编辑器 */
$('openAdvancedEditor').addEventListener('click', openAdvancedEditor);
$('advSearch').addEventListener('input', renderAdvancedList);
$('advAddFiles').addEventListener('click', () => {
  if (!S.pkg) { snack('先載入一個包'); return; }
  const menu = $('advAddMenu');
  menu.hidden = !menu.hidden;
  $('advAddFiles').setAttribute('aria-expanded', String(!menu.hidden));
});
$('advCreateFile').addEventListener('click', createAdvancedFile);
$('advCreateFolder').addEventListener('click', createAdvancedFolder);
$('advUploadFiles').addEventListener('click', () => {
  hideAdvancedAddMenu();
  if (!S.pkg) { snack('先載入一個包'); return; }
  $('advAddFilesInput').click();
});
document.addEventListener('click', e => {
  if (!e.target.closest('.md-advanced-actions')) hideAdvancedAddMenu();
});
$('advAddFilesInput').addEventListener('change', async e => {
  try { await addAdvancedFiles(e.target.files); }
  catch (err) { snack(`新增檔案失敗：${err.message || err}`); }
  finally { e.target.value = ''; }
});
$('advText').addEventListener('input', () => { Adv.dirty = true; });
$('advSave').addEventListener('click', saveAdvancedFile);
$('advRevert').addEventListener('click', revertAdvancedFile);
$('advancedLayer').querySelector('[data-back]').addEventListener('click', () => {
  if (Adv.editing) { openAdvancedBrowser(); return; }
  if (Adv.path) { Adv.path = advParentPath(Adv.path); renderAdvancedList(); return; }
  closeLayer();
});

/* 编辑器 */
for (const b of $('edModes').children) {
  b.addEventListener('click', () => setMode(b.dataset.mode));
}
$('edW').addEventListener('input', onWidthInput);
$('edH').addEventListener('input', onHeightInput);
$('edLock').addEventListener('click', () => {
  Ed.lock = !Ed.lock;
  $('edLock').setAttribute('aria-pressed', String(Ed.lock));
});
$('edZoom').addEventListener('input', e => {
  Ed.zoom = Number(e.target.value) / 100;
  $('edZoomVal').textContent = `${e.target.value}%`;
  draw();
});
$('edCircle').addEventListener('change', e => { Ed.circle = e.target.checked; draw(); });
$('editorLayer').querySelector('[data-back]').addEventListener('click', () => closeLayer());
$('edApply').addEventListener('click', applyEditor);
$('edPick').addEventListener('click', () => { S.pending = { name: Ed.name }; $('imageInput').click(); });

/* 拖动画布 */
let drag = null;
$('edCanvas').addEventListener('pointerdown', e => {
  if (Ed.mode !== 'cover') return;
  drag = { x: e.clientX, y: e.clientY, dx: Ed.dx, dy: Ed.dy };
  $('edCanvas').setPointerCapture(e.pointerId);
});
$('edCanvas').addEventListener('pointermove', e => {
  if (!drag) return;
  const k = $('edCanvas').width / Math.max(1, $('edCanvas').getBoundingClientRect().width);
  Ed.dx = drag.dx + (e.clientX - drag.x) * k;
  Ed.dy = drag.dy + (e.clientY - drag.y) * k;
  draw();
});
$('edCanvas').addEventListener('pointerup', () => { drag = null; });
$('edCanvas').addEventListener('pointercancel', () => { drag = null; });

/* 签名 */
$('sigToggle').addEventListener('click', () => expandSignature($('sigBody').hidden));
$('genId').addEventListener('click', generateIdentity);
$('loadKey').addEventListener('click', () => $('keyInput').click());
$('keyInput').addEventListener('change', async e => {
  const files = [...(e.target.files || [])];
  e.target.value = '';
  if (files.length) await importIdentityFiles(files);
});
$('exportId').addEventListener('click', () => exportIdentityPart('key'));
$('exportCert').addEventListener('click', () => exportIdentityPart('cert'));
$('exportPub').addEventListener('click', () => exportIdentityPart('pub'));
$('exportZip').addEventListener('click', () => exportIdentityPart('zip'));
$('copyFingerprint').addEventListener('click', async () => {
  if (!S.identity) return;
  const text = fingerprint();
  try { await navigator.clipboard.writeText(text); snack('指纹已复制'); }
  catch { snack(text); }
});

for (const b of $('idMode').children) {
  b.addEventListener('click', () => {
    S.idMode = b.dataset.mode;
    for (const x of $('idMode').children) x.setAttribute('aria-pressed', String(x === b));
    $('idManual').hidden = S.idMode !== 'manual';
    if (S.idMode === 'auto' && !$('cnInput').value) $('cnInput').value = '';
  });
}

/* 导出 */
$('exportBtn').addEventListener('click', doExport);
$('recentShare').addEventListener('click', async () => {
  if (!S.lastExport) return;
  await shareBlob(S.lastExport.name, S.lastExport.bytes);
});
$('optVerify').addEventListener('change', e => { S.settings.optVerify = e.target.checked; saveSettings(); });
$('optWatch').addEventListener('change', e => { S.settings.optWatch = e.target.checked; saveSettings(); });

/* 工具箱 */
$('toolDisguise').addEventListener('click', async () => {
  if (!S.pkg) { snack('先载入一个包'); return; }
  openLayer('tb');
  await renderToolbox();
});
$('toolReleaseConfig').addEventListener('click', () => {
  releaseRenderIdentity();
  releaseLoadConfig();
  ReleaseTool.pkg = null;
  ReleaseTool.fileName = '';
  ReleaseTool.iconBytes = null;
  ReleaseTool.lastExport = null;
  $('releaseFileInfo').textContent = '尚未选择文件';
  $('releaseConfigPanel').hidden = true;
  $('releaseIconPanel').hidden = true;
  $('releaseActions').hidden = true;
  $('releaseFileInput').value = '';
  $('releaseStatus').textContent = '选择文件后可配置。';
  releaseRenderIcons();
  openLayer('release');
});
$('releaseLayer').querySelector('[data-back]').addEventListener('click', () => closeLayer());
$('releasePickFile').addEventListener('click', () => $('releaseFileInput').click());
$('releaseFileInput').addEventListener('change', e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) releaseLoadFile(file); });
$('releaseIdentitySetup').addEventListener('click', () => {
  closeLayer();
  goTo(1, true);
  expandSignature(true);
});
$('releaseIdentityImport').addEventListener('click', () => $('keyInput').click());
$('releaseIdentityExportKey').addEventListener('click', () => exportIdentityPart('key'));
$('releaseIdentityExportCert').addEventListener('click', () => exportIdentityPart('cert'));
$('releaseIdentityExportPub').addEventListener('click', () => exportIdentityPart('pub'));
$('releaseIdentityExportZip').addEventListener('click', () => exportIdentityPart('zip'));
$('releaseCustomIcon').addEventListener('click', () => $('releaseIconInput').click());
async function releaseReadImageDimensions(bytes, type = 'image/png') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('无法读取图片尺寸')); img.src = url; });
    return { w: img.naturalWidth || img.width, h: img.naturalHeight || img.height };
  } finally { URL.revokeObjectURL(url); }
}

$('releaseIconInput').addEventListener('change', async e => {
  const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!/^image\//i.test(file.type) && !pngSize(bytes)) throw new Error('请选择有效图片');
    const size = await releaseReadImageDimensions(bytes, file.type || 'image/png');
    ReleaseTool.iconBytes = bytes;
    ReleaseTool.iconLabel = `自定义：${file.name}`;
    ReleaseTool.iconSizeMode = 'match';
    ReleaseTool.iconDimensions = size;
    ReleaseTool.iconMime = file.type || 'image/png';
    for (const item of $('releaseIconGrid').children) item.classList.remove('is-selected');
    releaseSetPreview(bytes, file.name, size ? `${size.w} × ${size.h}` : '自定义图片');
  } catch (err) { snack(`读取图片失败：${err.message || err}`); }
});
$('releaseKeepIcon').addEventListener('click', () => {
  ReleaseTool.iconBytes = null; ReleaseTool.iconLabel = '不修改图标';
  ReleaseTool.iconSizeMode = 'match';
  ReleaseTool.iconDimensions = null;
  ReleaseTool.iconMime = 'image/png';
  for (const item of $('releaseIconGrid').children) item.classList.remove('is-selected');
  const original = ReleaseTool.pkg?.icon || null;
  const originalSize = original ? pngSize(original) : null;
  releaseSetPreview(original, '不修改图标', originalSize ? `保留原图标 · ${originalSize.w} × ${originalSize.h}` : '保留原图标');
});
$('releaseProcess').addEventListener('click', releaseProcess);
$('releaseReset').addEventListener('click', () => { if (confirm('确定重置当前配置吗？')) releaseResetConfig(); });
$('releaseSaveConfig').addEventListener('click', releaseSaveConfig);
for (const radio of document.querySelectorAll('input[name="releaseDeviceType"]')) radio.addEventListener('change', () => { if (radio.checked) { ReleaseTool.deviceType = radio.value; releaseSaveConfigSilent(); } });
$('releaseShare').addEventListener('click', async () => { if (ReleaseTool.lastExport) await shareBlob(ReleaseTool.lastExport.name, ReleaseTool.lastExport.bytes); });
$('tbLayer').querySelector('[data-back]').addEventListener('click', () => closeLayer());
for (const b of $('tbTabs').children) {
  b.addEventListener('click', async () => {
    S.tbOs = b.dataset.os;
    for (const x of $('tbTabs').children) x.setAttribute('aria-pressed', String(x === b));
    await renderToolbox();
  });
}

/* 历史 */
$('clearHistory').addEventListener('click', () => {
  if (!S.history.length) return;
  openSheet('清空全部历史记录？', [
    {
      label: '清空，无法恢复',
      danger: true,
      icon: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
      onPick: async () => {
        await dbClear('history');
        await refreshHistory();
        snack('已清空');
      },
    },
  ]);
});

/* 设置 */
for (const b of $('themeSeg').children) {
  b.addEventListener('click', () => {
    S.settings.theme = b.dataset.themeChoice;
    applyTheme(S.settings.theme);
    saveSettings();
  });
}
$('openStorage').addEventListener('click', async () => {
  renderSettingsPage();
  await updateStorageHint();
  openLayer('storage');
});
$('storageLayer').querySelector('[data-back]').addEventListener('click', () => closeLayer());
$('openTerms').addEventListener('click', () => openGate('view'));

/* 顶栏与底栏 */
$('openAppearance').addEventListener('click', () => openAppearancePane());
$('apBack').addEventListener('click', () => closeAppearancePane());

for (const [id, key] of [['apTopBlur', 'barTopBlur'], ['apNavBlur', 'barNavBlur'], ['apRoundTop', 'roundTop'], ['apFloatNav', 'barFloat']]) {
  $(id).addEventListener('change', e => {
    S.settings[key] = e.target.checked;
    saveSettings();
    renderAppearance();
    renderSettingsPage();
  });
}

for (const [id, key] of [['apTopPx', 'barTopPx'], ['apNavPx', 'barNavPx']]) {
  $(id).addEventListener('input', e => {
    S.settings[key] = Number(e.target.value);
    renderAppearance();
  });
  $(id).addEventListener('change', () => {
    saveSettings();
    renderSettingsPage();
  });
}

$('apReset').addEventListener('click', () => {
  Object.assign(S.settings, APPEARANCE_DEFAULTS);
  saveSettings();
  renderAppearance();
  renderSettingsPage();
  snack('已恢复默认');
});

$('stRecord').addEventListener('change', e => { S.settings.record = e.target.checked; saveSettings(); });
$('stFiles').addEventListener('change', e => { S.settings.storeFiles = e.target.checked; saveSettings(); });
$('stIdentity').addEventListener('change', async e => {
  S.settings.autoIdentity = e.target.checked;
  saveSettings();
  if (S.settings.autoIdentity) await persistIdentity();
  else await dbDel('kv', 'identity');
  updateStorageHint();
});
$('stClearHistory').addEventListener('click', async () => {
  await dbClear('history');
  await refreshHistory();
  snack('历史已清空');
});
$('stClearIdentity').addEventListener('click', async () => {
  await dbDel('kv', 'identity');
  S.identity = null;
  renderIdentity();
  await updateStorageHint();
  snack('身份已删除');
});
$('updAuto').addEventListener('change', e => { S.settings.updAuto = e.target.checked; saveSettings(); });
$('updMirror').addEventListener('change', e => { S.settings.updMirror = e.target.value.trim(); saveSettings(); });
$('updCheck').addEventListener('click', () => checkUpdate(true));

$('aboutVersion').textContent = `${VERSION.name} · Material 3`;

/* 启动时的静默检查 */
if (S.settings.updAuto) setTimeout(() => checkUpdate(false), 2500);
