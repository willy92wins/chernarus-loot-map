/* Mapa de loot de Chernarus — app estática (Leaflet + datos CE).
   Datos: dayzOffline.chernarusplus (CE 1.30, commit c20a6ac5) · tiles: iZurvive 1.30.6 */
'use strict';

const C = 0.9644165039, WORLD = 15360;
const TIERS = [
  { bit: 1, n: 'Tier1', c: '#e4513c' },
  { bit: 2, n: 'Tier2', c: '#f2a13c' },
  { bit: 4, n: 'Tier3', c: '#f5e04c' },
  { bit: 8, n: 'Tier4', c: '#57cc63' },
  { bit: 16, n: 'Unique', c: '#9b6ee0' },
];
const ALIASES = { m4: 'M4A1', m4a1: 'M4A1', ak: 'AKM', ak74: 'AKS74U', aks74u: 'AKS74U', svd: 'SVD', vss: 'VSS', morphine: 'Morphine', blood: 'BloodBagEmpty' };

const S = {
  meta: null, items: [], groups: [], P: [], grid: null,
  tierAllowed: 31, usage: -1, buildings: true,
  search: null, matches: null, selected: -1,
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

function names(mask, table) {
  const out = [];
  for (let i = 0; i < table.length; i++) if (mask & (1 << i)) out.push(table[i]);
  return out;
}
function tierMaskNames(mask) {
  return TIERS.filter((t) => mask & t.bit).map((t) => t.n);
}
function tierColor(mask) {
  for (const t of [TIERS[4], TIERS[3], TIERS[2], TIERS[1], TIERS[0]]) if (mask & t.bit) return t.c;
  return '#7d8a99';
}
function pretty(name) {
  return String(name).replace(/^Land_/, '').replace(/_/g, ' ').trim();
}

// ---------- mapa ----------
// CRS.Simple de Leaflet: scale(zoom) = 2^zoom → mundo de 256 unidades = 1 tile en zoom 0.
const UNIT = 256;
const CRS = L.Util.extend({}, L.CRS.Simple, { transformation: new L.Transformation(1, 0, 1, 0) });
const map = L.map('map', {
  crs: CRS, minZoom: 1, maxZoom: 6, zoomSnap: 1, zoomDelta: 1,
  maxBounds: [[-10, -10], [UNIT + 10, UNIT + 10]], attributionControl: true,
});
const toLL = (x, z) => L.latLng(UNIT * (1 - C * z / WORLD), UNIT * C * x / WORLD);
const renderer = L.canvas({ padding: 0.4 });
const markerLayer = L.layerGroup().addTo(map);
let overlay = null, tileLayer = null;
map.setView(toLL(7680, 7680), 2);

function initMapLayers() {
  tileLayer = L.tileLayer('tiles/{z}/{x}/{y}.webp', {
    tileSize: 256, minZoom: 1, maxZoom: 6, noWrap: true,
    bounds: [[0, 0], [UNIT, UNIT]],
    attribution: 'Tiles © iZurvive / Bohemia Interactive · Datos CE 1.30 (c20a6ac5)',
  }).addTo(map);
  overlay = L.imageOverlay('data/tiers.png', [[UNIT * (1 - C), 0], [UNIT, UNIT * C]], {
    opacity: 0.75, interactive: false, zIndex: 400,
  }).addTo(map);
}

// ---------- datos ----------
async function load() {
  const get = async (url, body) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + url);
    return r[body]();
  };
  const [meta, items, groups, P] = await Promise.all([
    get('data/meta.json', 'json'),
    get('data/items.json', 'json'),
    get('data/groups.json', 'json'),
    get('data/placements.json', 'json'),
  ]);
  const bin = await get('data/tiers.bin', 'arrayBuffer');
  if (bin.byteLength !== 1024 * 1024) throw new Error('Invalid tiers.bin byteLength');
  S.meta = meta; S.items = items; S.groups = groups; S.P = P; S.grid = new Uint8Array(bin);
  for (const g of S.groups) {
    for (const c of g.c) {
      c.tm = 0;
      for (const t of c.t) c.tm |= 1 << t;
    }
  }
  buildUi();
  initMapLayers();
  rebuildMarkers();
  $('ver').textContent = `CE ${meta.game} · ${meta.ce_date}`;
}

// ---------- UI estática ----------
function buildUi() {
  const tf = $('tierFilter');
  for (const t of TIERS) {
    const lab = document.createElement('label');
    lab.className = 'tchip';
    lab.innerHTML = `<input type="checkbox" checked data-bit="${t.bit}"><span class="tdot" style="background:${t.c}"></span>${t.n}`;
    lab.querySelector('input').addEventListener('change', () => {
      let mask = 0;
      for (const inp of tf.querySelectorAll('input')) if (inp.checked) mask |= Number(inp.dataset.bit);
      S.tierAllowed = mask;
      rebuildMarkers();
    });
    tf.appendChild(lab);
  }
  const uf = $('usageFilter');
  uf.innerHTML = '<option value="-1">Cualquiera</option>' +
    S.meta.usages.map((u, i) => `<option value="${i}">${esc(u)}</option>`).join('');
  uf.addEventListener('change', () => { S.usage = Number(uf.value); rebuildMarkers(); });
  $('ltiers').addEventListener('change', (e) => { overlay.setOpacity(e.target.checked ? 0.75 : 0); });
  $('lbuild').addEventListener('change', (e) => { S.buildings = e.target.checked; rebuildMarkers(); });

  $('legend').innerHTML = `<b>Niveles de la zona</b>
    <div class="lg">${TIERS.map((t) => `<span class="row"><span class="tdot" style="background:${t.c}"></span>${t.n}</span>`).join('')}</div>
    <div class="note">Datos: misión <b>dayzOffline.chernarusplus</b> (CE ${esc(S.meta.game)}, ${esc(S.meta.ce_date)}, <code>${esc(S.meta.ce_commit.slice(0, 8))}</code>) · tiles iZurvive ${esc(S.meta.tiles.split(' ').pop())} · ${S.meta.stats.placements} edificios · ${S.meta.stats.items} objetos</div>`;

  $('closepanel').addEventListener('click', closePanel);
  $('q').addEventListener('input', onQuery);
  $('q').addEventListener('focus', sugOnFocus);
  $('q').addEventListener('focusout', sugOnFocusOut);
  $('sugg').addEventListener('focusout', sugOnFocusOut);
  $('sugg').addEventListener('pointerdown', sugOnPointerDown);
  $('sugg').addEventListener('mousedown', sugOnPointerDown);
  $('sugg').addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key !== 'Escape') return;
    const status = $('sugg-status');
    const statusShown = !!(status && status.textContent);
    const ul = $('sugg');
    if (!ul.classList.contains('hidden') || statusShown) e.preventDefault();
    $('q').focus();
    sugDismissPopup();
  });
  document.addEventListener('pointerdown', sugOnDocPointerDown, true);
  document.addEventListener('mousedown', sugOnDocPointerDown, true);
  document.addEventListener('pointerup', sugOnPointerEnd, true);
  document.addEventListener('mouseup', sugOnPointerEnd, true);
  document.addEventListener('pointercancel', sugOnPointerCancel, true);
  $('q').addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Tab') {
      sugDismissPopup();
      return;
    }
    const q = $('q');
    const ul = $('sugg');
    const open = !ul.classList.contains('hidden');
    const opts = open ? sugOptionNodes() : [];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!open || !opts.length) return;
      e.preventDefault();
      const current = sugActiveIndex >= 0 && sugActiveIndex < opts.length ? sugActiveIndex : -1;
      if (e.key === 'ArrowDown') {
        setSugActive(current < 0 ? 0 : Math.min(current + 1, opts.length - 1));
      } else {
        setSugActive(current < 0 ? opts.length - 1 : Math.max(current - 1, 0));
      }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      resetSugActive();
      return;
    }
    if (e.key === 'Enter') {
      const query = q.value.trim();
      if (!query || !open) return;
      const li = sugActiveIndex >= 0 && sugActiveIndex < opts.length ? opts[sugActiveIndex] : opts[0];
      if (li) {
        e.preventDefault();
        li.click();
      }
      return;
    }
    if (e.key === 'Escape') {
      const status = $('sugg-status');
      const statusShown = !!(status && status.textContent);
      if (open || statusShown) e.preventDefault();
      sugDismissPopup();
    }
  });
  map.on('click', (e) => {
    const lng = e.latlng.lng, lat = e.latlng.lat;
    const x = (lng * WORLD) / (UNIT * C);
    const z = ((UNIT - lat) * WORLD) / (UNIT * C);
    const eps = 1e-9;
    const validX = Number.isFinite(x) && x >= -eps && x <= WORLD + eps;
    if (!validX || !Number.isFinite(z) || z < -eps) return;
    let zSafe = Math.min(WORLD, Math.max(0, z));
    if (z > WORLD + eps) {
      const lp = e.layerPoint;
      if (!lp || !Number.isFinite(lp.x) || !Number.isFinite(lp.y) ||
          typeof map.layerPointToLatLng !== 'function' ||
          typeof map.latLngToLayerPoint !== 'function') return;
      const projected = map.layerPointToLatLng(lp);
      if (projected.lat !== lat || projected.lng !== lng) return;
      const topLeft = map.latLngToLayerPoint(toLL(0, WORLD));
      const bottomRight = map.latLngToLayerPoint(toLL(WORLD, 0));
      if (lp.y !== topLeft.y || lp.x < topLeft.x || lp.x >= bottomRight.x) return;
      zSafe = WORLD;
    }
    showZone(Math.min(WORLD, Math.max(0, x)), zSafe);
  });
  map.on('zoomend', rebuildMarkers);
}

// ---------- marcadores ----------
function passesFilters(pi) {
  const p = S.P[pi];
  if (!(p[3] & S.tierAllowed)) return false;
  if (S.usage >= 0 && !((S.groups[p[0]].u | p[4]) & (1 << S.usage))) return false;
  return true;
}
function rebuildMarkers() {
  markerLayer.clearLayers();
  const z = map.getZoom();
  let shown = 0;
  const add = (i, color) => {
    const p = S.P[i];
    const m = L.circleMarker(toLL(p[1], p[2]), {
      renderer, radius: S.search ? 4.2 : 3.1, weight: 0, fillColor: color, fillOpacity: 0.92,
    });
    m.on('click', (ev) => { L.DomEvent.stopPropagation(ev); openBuilding(i); });
    markerLayer.addLayer(m);
    shown++;
  };
  if (S.search) {
    for (const i of S.matches.keys()) if (passesFilters(i)) add(i, '#58b0ff');
  } else if (S.buildings && z >= 5) {
    for (let i = 0; i < S.P.length; i++) {
      const p = S.P[i];
      if (p[0] < 0 || !S.groups[p[0]].c.length || !passesFilters(i)) continue;
      add(i, tierColor(p[3]));
    }
  }
  const filtered = S.tierAllowed !== 31 || S.usage >= 0;
  const mapActive = S.search || (S.buildings && z >= 5);
  if (shown === 0 && filtered && mapActive) showFiltersMsg(); else hideMsg();
}

// ---------- reglas CE ----------
function containerAdmits(it, c, combo, tierMask) {
  if (it.c < 0 || !c.c.includes(it.c)) return false;
  if (it.u && !(it.u & (combo | c.u))) return false;
  if (it.v && !(it.v & tierMask)) return false;
  if (it.t && c.tm && !(it.t & c.tm)) return false;
  return true;
}
function admits(it, pi) {
  const p = S.P[pi];
  if (p[0] < 0) return null;
  const g = S.groups[p[0]];
  const combo = g.u | p[4];
  let hit = null;
  for (const c of g.c) {
    if (containerAdmits(it, c, combo, p[3])) (hit = hit || []).push(c);
  }
  return hit;
}
function containerItems(pi, c) {
  const p = S.P[pi], g = S.groups[p[0]], combo = g.u | p[4];
  const out = [];
  for (const it of S.items) {
    if (it.x !== 0 || it.c < 0) continue;
    if (containerAdmits(it, c, combo, p[3])) out.push(it);
  }
  return out;
}

// ---------- búsqueda ----------
let sugActiveIndex = -1;
let sugCommitted = false;
let sugPointerSelecting = false;
let sugPointerDownOption = null;

function sugOptionNodes() {
  return Array.from($('sugg').querySelectorAll('li[data-n]'));
}

function setSugActive(index) {
  const q = $('q');
  const opts = sugOptionNodes();
  for (const li of opts) {
    li.classList.remove('on');
    li.setAttribute('aria-selected', 'false');
  }
  if (index < 0 || index >= opts.length) {
    sugActiveIndex = -1;
    q.removeAttribute('aria-activedescendant');
    return;
  }
  const li = opts[index];
  sugActiveIndex = index;
  li.classList.add('on');
  li.setAttribute('aria-selected', 'true');
  q.setAttribute('aria-activedescendant', li.id);
  if (typeof li.scrollIntoView === 'function') {
    li.scrollIntoView({ block: 'nearest' });
  }
}

function resetSugActive() {
  setSugActive(-1);
}

function sugDismissPopup() {
  const q = $('q');
  const ul = $('sugg');
  const status = $('sugg-status');
  resetSugActive();
  ul.classList.add('hidden');
  ul.innerHTML = '';
  q.setAttribute('aria-expanded', 'false');
  if (status) status.textContent = '';
  sugPointerSelecting = false;
  sugPointerDownOption = null;
}

function sugTargetOption(e) {
  const t = e && e.target;
  return t && typeof t.closest === 'function' ? t.closest('#sugg li[data-n]') : null;
}

function sugOnPointerDown(e) {
  if (e.type === 'pointerdown' && e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.type === 'mousedown' && e.button !== 0) return;
  const opt = sugTargetOption(e);
  if (!opt) return;
  sugPointerSelecting = true;
  sugPointerDownOption = opt;
  e.preventDefault();
}

function sugIsInternalFocus(node) {
  if (!node || typeof node.nodeType !== 'number') return false;
  const q = $('q');
  const ul = $('sugg');
  return node === q || q.contains(node) || node === ul || ul.contains(node);
}

function sugFocusIsInternal() {
  return sugIsInternalFocus(document.activeElement);
}

function sugOnPointerEnd(e) {
  if (!sugPointerSelecting) return;
  const down = sugPointerDownOption;
  sugPointerSelecting = false;
  sugPointerDownOption = null;
  const ul = $('sugg');
  if (ul.classList.contains('hidden')) return;
  const up = sugTargetOption(e);
  if (sugFocusIsInternal() && down && up === down) return;
  const active = document.activeElement;
  if (active && ul.contains(active)) $('q').focus();
  sugDismissPopup();
}

function sugOnPointerCancel() {
  if (!sugPointerSelecting) return;
  sugPointerSelecting = false;
  sugPointerDownOption = null;
  if (!sugFocusIsInternal()) sugDismissPopup();
}

function sugOnDocPointerDown(e) {
  const t = e && e.target;
  if (!t || typeof t.closest !== 'function') return;
  if (t.closest('#q') || t.closest('#sugg')) return;
  sugDismissPopup();
}

function sugOnFocusOut(e) {
  if (sugIsInternalFocus(e.relatedTarget)) return;
  sugDismissPopup();
}

function sugOnFocus() {
  const q = $('q');
  const ul = $('sugg');
  if (sugCommitted || !q.value.trim() || !ul.classList.contains('hidden')) return;
  onQuery();
}

let sugAutoCache = null;

function sugAutoRows() {
  if (sugAutoCache && sugAutoCache.items === S.items) return sugAutoCache;
  const rows = [];
  const seen = new Set();
  const items = S.items;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.x === 16) continue;
    if (it.nom <= 0 || it.x & 1) continue;
    const nm = it.n.toLowerCase();
    if (seen.has(nm)) continue;
    seen.add(nm);
    rows.push({ it, nm, pos: i });
  }
  sugAutoCache = { items, rows, results: new Map() };
  return sugAutoCache;
}

function sugAutoCmp(a, b) {
  return a.it.n.localeCompare(b.it.n) || a.pos - b.pos;
}

function sugAutoInsert(bucket, row) {
  let lo = 0, hi = bucket.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sugAutoCmp(row, bucket[mid]) < 0) hi = mid;
    else lo = mid + 1;
  }
  bucket.splice(lo, 0, row);
  if (bucket.length > 14) bucket.pop();
}

function onQuery() {
  const input = $('q');
  const q = input.value.trim().toLowerCase();
  const ul = $('sugg');
  const status = $('sugg-status');
  sugCommitted = false;
  sugPointerSelecting = false;
  sugPointerDownOption = null;
  resetSugActive();
  input.setAttribute('aria-expanded', 'false');
  if (status) status.textContent = '';
  if (!q) {
    if (S.search) clearSearch();
    else { ul.classList.add('hidden'); ul.innerHTML = ''; }
    return;
  }
  const alias = Object.prototype.hasOwnProperty.call(ALIASES, q) && typeof ALIASES[q] === 'string' ? ALIASES[q].toLowerCase() : '';
  const cache = sugAutoRows();
  const cached = cache.results.get(q);
  let topItems;
  if (cached && cached.alias === alias) {
    topItems = cached.items;
  } else {
    const b1 = [], b2 = [], b3 = [];
    for (const row of cache.rows) {
      const nm = row.nm;
      let score = 0;
      if (nm === q || (alias && nm === alias)) score = 1;
      else if (nm.startsWith(q)) score = 2;
      else if (nm.includes(q)) score = 3;
      if (!score) continue;
      const bucket = score === 1 ? b1 : score === 2 ? b2 : b3;
      if (bucket.length === 14 && sugAutoCmp(row, bucket[13]) >= 0) continue;
      sugAutoInsert(bucket, row);
    }
    const top = b1.concat(b2, b3).slice(0, 14);
    topItems = top.map((row) => row.it);
    if (cache.results.size >= 256) cache.results.clear();
    cache.results.set(q, { alias, items: topItems });
  }
  if (!topItems.length) {
    ul.innerHTML = '';
    ul.classList.add('hidden');
    if (status) status.textContent = 'Sin resultados';
    return;
  }
  ul.innerHTML = topItems.map((it, i) =>
    `<li id="sugg-opt-${i}" role="option" aria-selected="false" data-n="${esc(it.n)}"><span>${esc(it.n)}</span><small>${esc(S.meta.cats[it.c] || '')}</small></li>`).join('');
  ul.classList.remove('hidden');
  input.setAttribute('aria-expanded', 'true');
  for (const li of ul.querySelectorAll('li[data-n]')) {
    li.addEventListener('click', () => {
      const it = S.items.find((x) => x.n === li.dataset.n);
      sugDismissPopup();
      input.value = it.n;
      sugCommitted = true;
      input.focus();
      runSearch(it);
    });
  }
}

function runSearch(it) {
  const matches = new Map();
  for (let i = 0; i < S.P.length; i++) {
    const hit = admits(it, i);
    if (hit) matches.set(i, hit);
  }
  S.search = it; S.matches = matches; S.selected = -1;
  rebuildMarkers();
  renderSearchPanel();
  if (matches.size) {
    const b = L.latLngBounds([]);
    for (const i of matches.keys()) b.extend(toLL(S.P[i][1], S.P[i][2]));
    const z = Math.min(5, Math.max(2, map.getBoundsZoom(b, false, L.point(30, 30))));
    map.flyTo(b.getCenter(), z, { duration: 0.6 });
  }
}

function clearSearch() {
  S.search = null; S.matches = null; S.selected = -1;
  sugCommitted = false;
  sugPointerSelecting = false;
  sugPointerDownOption = null;
  resetSugActive();
  $('q').value = '';
  $('q').setAttribute('aria-expanded', 'false');
  $('sugg').classList.add('hidden');
  $('sugg').innerHTML = '';
  const status = $('sugg-status');
  if (status) status.textContent = '';
  hideMsg();
  rebuildMarkers();
  closePanel();
}

function renderSearchPanel() {
  const it = S.search, m = S.matches;
  const us = names(it.u, S.meta.usages), vs = names(it.v, S.meta.values);
  const cat = it.c >= 0 ? S.meta.cats[it.c] : '—';
  const groupsHit = new Map();
  for (const [pi, conts] of m) {
    const g = S.groups[S.P[pi][0]];
    const k = g.n;
    const e = groupsHit.get(k) || { name: g.n, count: 0, first: pi, tiers: 0 };
    e.count++; e.tiers |= S.P[pi][3];
    groupsHit.set(k, e);
  }
  const list = [...groupsHit.values()].sort((a, b) => b.count - a.count);
  const html = `
    <h2>${esc(it.n)}</h2>
    <div class="sub">${esc(cat)} · nominal ${it.nom} · min ${it.min} · restock ${it.r}s</div>
    <div class="row">
      <span class="tag">uso: ${us.length ? esc(us.join(', ')) : 'sin uso (sin confirmar)'}</span>
      <span class="tag">nivel: ${vs.length ? esc(vs.join(', ')) : 'cualquiera'}</span>
    </div>
    <h3>Dónde puede salir</h3>
    ${m.size === 0
      ? `<div class="why">Ningún edificio cumple las reglas de este objeto con los datos actuales${us.length ? `: pide el uso «${esc(us.join(' / '))}» y suele aparecer en zonas marcadas con ese uso` : ''}.</div>`
      : `<div class="why"><b>${m.size}</b> edificios compatibles en <b>${list.length}</b> tipos. Pulsa uno para ir y abrir su ficha. Son ubicaciones candidatas, no existencias.</div>
         <div>${list.slice(0, 60).map((e) => `<div class="match"><span>${esc(pretty(e.name))}<br><small class="why">${esc(tierMaskNames(e.tiers).join(' · '))}</small></span><span><span class="tag">${e.count}</span> <button class="btn" data-go="${e.first}">ir</button></span></div>`).join('')}</div>`}
    <div class="row"><button class="btn" id="clearsearch">Quitar búsqueda</button></div>`;
  openPanel(html);
  $('clearsearch').addEventListener('click', clearSearch);
  for (const b of $('panel-body').querySelectorAll('[data-go]')) {
    b.addEventListener('click', () => {
      const pi = Number(b.dataset.go);
      map.flyTo(toLL(S.P[pi][1], S.P[pi][2]), Math.max(map.getZoom(), 5), { duration: 0.5 });
      openBuilding(pi);
    });
  }
}

// ---------- ficha de edificio ----------
function openBuilding(pi) {
  const p = S.P[pi], g = S.groups[p[0]];
  S.selected = pi;
  const tnames = tierMaskNames(p[3]);
  const zuse = names(p[4], S.meta.usages).filter((u) => u !== 'Town' && u !== 'Village');
  const guse = names(g.u, S.meta.usages);
  const hitConts = S.search ? (S.matches.get(pi) || []) : null;
  let contHtml = '';
  for (const c of g.c) {
    const items = containerItems(pi, c);
    const ok = hitConts ? hitConts.includes(c) : null;
    const cats = c.c.map((i) => S.meta.cats[i]).join(', ');
    const tgs = c.t.map((i) => S.meta.tags[i]).join(', ');
    let body = '';
    if (S.search && ok === false) {
      body = `<div class="why">No admite <b>${esc(S.search.n)}</b>: ${esc(whyNot(c, p, g))}</div>`;
    } else {
      const byCat = new Map();
      for (const it of items) {
        const k = S.meta.cats[it.c] || '—';
        (byCat.get(k) || byCat.set(k, []).get(k)).push(it);
      }
      let total = items.length;
      const parts = [];
      for (const [k, arr] of byCat) {
        arr.sort((a, b) => a.n.localeCompare(b.n));
        parts.push(`<details><summary>${esc(k)} <span class="cnt">${arr.length}</span></summary>
          <div class="ilist">${arr.slice(0, 120).map((x) => `<span class="ic">${esc(x.n)}</span>`).join('')}${arr.length > 120 ? `<span class="ic">+${arr.length - 120}</span>` : ''}</div></details>`);
      }
      body = `<div class="why">${total} objetos elegibles (orientativo)</div>${parts.join('')}`;
    }
    contHtml += `<details${ok ? ' open' : ''}><summary>${esc(c.n)} <span class="cnt">· máx ${c.m}${ok ? ' · <span class="ok">admite ' + esc(S.search.n) + '</span>' : ok === false ? ' · <span class="no">no</span>' : ''}</span></summary>
      <div class="why">categorías: ${esc(cats)}${tgs ? ' · etiquetas: ' + esc(tgs) : ''} · ${c.p} puntos</div>${body}</details>`;
  }
  const html = `
    <h2>${esc(pretty(g.n))}</h2>
    <div class="sub">x ${fmt(p[1])} · z ${fmt(p[2])} · <button class="btn" id="center">centrar</button></div>
    <div class="row">
      ${tnames.map((n) => { const t = TIERS.find((x) => x.n === n); return `<span class="tag tier" style="background:${t.c}">${n}</span>`; }).join('') || '<span class="tag">zona sin nivel</span>'}
      ${zuse.length ? `<span class="tag">zona: ${esc(zuse.join(', '))}</span>` : ''}
    </div>
    <div class="row"><span class="tag">usos del edificio: ${esc(guse.join(', ') || '—')}</span><span class="tag">cupo grupo: ${g.m}</span></div>
    ${S.search ? `<div class="row"><span class="tag" style="border-color:var(--acc)">buscando: ${esc(S.search.n)}</span></div>` : ''}
    <h3>Contenedores</h3>${contHtml}`;
  openPanel(html);
  $('center').addEventListener('click', () => map.flyTo(toLL(p[1], p[2]), Math.max(map.getZoom(), 5), { duration: 0.4 }));
}

function whyNot(c, p, g) {
  const it = S.search, combo = g.u | p[4];
  const cats = c.c.map((i) => S.meta.cats[i]).join(', ');
  if (!c.c.includes(it.c)) return `su categoría (${S.meta.cats[it.c] || '?'}) no está en las del contenedor (${cats})`;
  if (it.u && !(it.u & (combo | c.u))) return `su uso (${names(it.u, S.meta.usages).join(', ')}) no cruza con los usos del sitio (${names(combo, S.meta.usages).join(', ') || 'ninguno'})`;
  if (it.v && !(it.v & p[3])) return `pide nivel ${names(it.v, S.meta.values).join(', ')} y la zona es ${tierMaskNames(p[3]).join(', ') || '—'}`;
  if (it.t && c.tm && !(it.t & c.tm)) return 'la etiqueta de posición no coincide';
  return 'no cumple las reglas';
}
function fmt(v) { return Math.round(v * 100) / 100; }

// ---------- zona ----------
function showZone(x, z) {
  if (!S.grid) return;
  if (!Number.isFinite(x) || !Number.isFinite(z) || x < 0 || x > WORLD || z < 0 || z > WORLD) return;
  const snap = (v) => {
    const r = Math.round(v);
    return Math.abs(v - r) <= 1e-10 ? r : v;
  };
  const col = Math.min(1023, Math.floor(snap(x * 1024 / WORLD)));
  const row = Math.min(1023, Math.floor(snap(z * 1024 / WORLD)));
  if (col < 0 || row < 0 || col > 1023 || row > 1023) return;
  const mask = S.grid[row * 1024 + col];
  const tn = tierMaskNames(mask);
  const html = `
    <h2>Zona</h2>
    <div class="sub">x ${fmt(x)} · z ${fmt(z)}</div>
    <div class="row">${tn.length ? tn.map((n) => { const t = TIERS.find((q) => q.n === n); return `<span class="tag tier" style="background:${t.c}">${n}</span>`; }).join('') : '<span class="tag">sin nivel en la muestra</span>'}</div>
    <div class="why">Estimación por muestreo de 15 × 15 m: la malla de 1024×1024 toma una de cada 4×4 celdas del mapa de origen (areaflags.map, 4096×4096). Los edificios cercanos aparecen al acercar el mapa; haz clic en uno para ver su loot y consulta su ficha para ver el nivel (tier) del edificio.</div>`;
  openPanel(html);
}

// ---------- panel ----------
function openPanel(html) {
  $('panel-body').innerHTML = html;
  $('panel').classList.remove('hidden');
  document.body.classList.add('panel-open');
}
function closePanel() {
  $('panel').classList.add('hidden');
  document.body.classList.remove('panel-open');
}
function hideMsg() { $('msg').classList.add('hidden'); }
function showFiltersMsg() {
  $('msg').innerHTML = 'Los filtros dejan el mapa vacío. <button class="btn" id="clearf">Quitar filtros</button>';
  $('msg').classList.remove('hidden');
  $('clearf').addEventListener('click', () => {
    S.tierAllowed = 31; S.usage = -1;
    for (const inp of $('tierFilter').querySelectorAll('input')) inp.checked = true;
    $('usageFilter').value = '-1';
    hideMsg(); rebuildMarkers();
    if (S.search) renderSearchPanel();
  });
}

// ---------- test hooks ----------
window.LOOT = {
  map,
  state: S,
  admits: (name, x, z) => {
    const it = S.items.find((i) => i.n === name);
    let best = -1, d = 1e9;
    for (let i = 0; i < S.P.length; i++) {
      const dx = S.P[i][1] - x, dz = S.P[i][2] - z, dd = dx * dx + dz * dz;
      if (dd < d) { d = dd; best = i; }
    }
    const p = S.P[best], g = S.groups[p[0]];
    return { pi: best, gx: p[1], gz: p[2], dist: Math.sqrt(d), tier: p[3], zone: p[4], group: g.n,
             ok: admits(it, best) ? admits(it, best).map((c) => c.n) : null };
  },
  tierAt: (x, z) => {
    const col = Math.min(1023, Math.floor(x * 1024 / WORLD)), row = Math.min(1023, Math.floor(z * 1024 / WORLD));
    return S.grid[row * 1024 + col];
  },
};

load().catch((e) => { document.body.innerHTML = '<pre style="padding:20px;color:#f88">' + esc(e.stack || e) + '</pre>'; });
