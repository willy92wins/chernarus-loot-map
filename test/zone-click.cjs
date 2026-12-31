'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const appPath = process.argv[2] || path.resolve(__dirname, '..', 'app.js');
const state = new Map();
const handlers = Object.create(null);

function el(id) {
  if (!state.has(id)) {
    state.set(id, {
      innerHTML: '',
      value: '',
      classList: { add() {}, remove() {} },
      querySelector() { return el(id + '-child'); },
      querySelectorAll() { return []; },
      appendChild() {},
      addEventListener() {},
    });
  }
  return state.get(id);
}

const fakeMap = {
  setView() { return this; },
  on(name, callback) { handlers[name] = callback; return this; },
  getZoom() { return 2; },
};

const context = vm.createContext({
  L: {
    Util: { extend: Object.assign },
    CRS: { Simple: {} },
    Transformation: function Transformation() {},
    map: () => fakeMap,
    latLng: (lat, lng) => ({ lat, lng }),
    canvas: () => ({}),
    layerGroup: () => ({ addTo() { return this; } }),
  },
  document: {
    addEventListener() {},
    getElementById: el,
    createElement: () => el('temp'),
    body: { classList: { add() {}, remove() {} } },
  },
  fetch: () => new Promise(() => {}),
  window: {},
  console,
});

vm.runInContext(fs.readFileSync(appPath, 'utf8'), context, { filename: appPath });
vm.runInContext(
  `S.meta={usages:[],game:'test',ce_date:'test',ce_commit:'abc',tiles:'test',stats:{placements:0,items:0}};` +
  'S.grid=new Uint8Array(1024*1024);' +
  'buildUi();',
  context,
);

const S = vm.runInContext('S', context);
const UNIT = 256;
const WORLD = 15360;
const C = 0.9644165039;
const toLL = (x, z) => vm.runInContext('toLL(' + String(x) + ',' + String(z) + ')', context);

assert.equal(typeof handlers.click, 'function');

function forwardExpected(x, z) {
  return {
    lat: UNIT * (1 - C * z / WORLD),
    lng: UNIT * C * x / WORLD,
  };
}

const forwardPoints = [[0, 0], [WORLD, 0], [0, WORLD], [WORLD, WORLD], [3847, 7687], [7680, 7680]];
for (const [x, z] of forwardPoints) {
  const actual = toLL(x, z);
  const expected = forwardExpected(x, z);
  assert.equal(actual.lat, expected.lat, `forward lat changed at ${x},${z}`);
  assert.equal(actual.lng, expected.lng, `forward lng changed at ${x},${z}`);
}
assert.equal(toLL(0, 0).lat, UNIT);
assert.equal(toLL(0, 0).lng, 0);

function clickLatLng(latlng) {
  el('panel-body').innerHTML = '';
  handlers.click({ latlng });
  return el('panel-body').innerHTML;
}

function clickWorld(x, z) {
  return clickLatLng(toLL(x, z));
}

function onlyCell(col, row) {
  S.grid.fill(0);
  S.grid[row * 1024 + col] = 4;
}

onlyCell(256, 512);
let html = clickWorld(3847, 7687);
assert.match(html, /x 3847 .* z 7687/);
assert.match(html, /Tier3/);

const validEdges = [
  [0, 0, 0, 0],
  [WORLD, 0, 1023, 0],
  [0, WORLD, 0, 1023],
  [WORLD, WORLD, 1023, 1023],
  [3847, 0, 256, 0],
  [3847, WORLD, 256, 1023],
  [0, 7687, 0, 512],
  [WORLD, 7687, 1023, 512],
];
for (const [x, z, col, row] of validEdges) {
  onlyCell(col, row);
  html = clickWorld(x, z);
  assert.match(html, /Tier3/, `valid edge rejected at ${x},${z}`);
}

S.grid.fill(4);
const invalidClicks = [
  ['negative x', toLL(-1e-6, 7687)],
  ['negative z', toLL(3847, -1e-6)],
  ['past max x', toLL(WORLD + 1e-6, 7687)],
  ['past max z', toLL(3847, WORLD + 1e-6)],
  ['NaN lng', { lat: 128, lng: NaN }],
  ['NaN lat', { lat: NaN, lng: 128 }],
  ['Infinity lng', { lat: 128, lng: Infinity }],
  ['Infinity lat', { lat: Infinity, lng: 128 }],
  ['negative Infinity lat', { lat: -Infinity, lng: 128 }],
];
for (const [label, latlng] of invalidClicks) {
  assert.equal(clickLatLng(latlng), '', label);
}

console.log('zone-click regression: ok');

S.grid.fill(0);
for (let index=0;index<1024;index++){
 S.grid[512*1024+index]=(index%2)+1;
 S.grid[index*1024+256]=(index%2)+1;
}
const expectedTier=index=>new RegExp('>Tier'+((index%2)+1)+'<');
let ties={x:0,z:0};
for(let index=1;index<1024;index++){
 const boundary=15*index;
 assert.match(clickWorld(boundary-1e-8,7687),expectedTier(index-1));
 assert.match(clickWorld(boundary+1e-8,7687),expectedTier(index));
 assert.match(clickWorld(3847,boundary-1e-8),expectedTier(index-1));
 assert.match(clickWorld(3847,boundary+1e-8),expectedTier(index));
 if(!expectedTier(index).test(clickWorld(boundary,7687)))ties.x++;
 if(!expectedTier(index).test(clickWorld(3847,boundary)))ties.z++;
}
console.log('4092 boundary flanks mapped correctly; 2046 exact ties failures',JSON.stringify(ties));
assert.deepEqual(ties,{x:0,z:0});
// The shipped grid samples one source cell out of each 4x4 block. These
// two placement coordinates have building masks 2 and 20, but sampled
// zone masks 0 and 4 respectively. Keep the two concepts distinct.
const gridFile = path.resolve(__dirname, '..', 'data', 'tiers.bin');
const actualGrid = new Uint8Array(fs.readFileSync(gridFile));
assert.equal(actualGrid.length, 1024 * 1024);
S.grid = actualGrid;
for (const [x,z,mask] of [[6476.823,2430.056,0],[1194.104,6209.687,4]]) {
  assert.equal(actualGrid[Math.floor(z/15)*1024+Math.floor(x/15)],mask);
  const html = clickWorld(x,z);
  assert.match(html,/Estimaci\u00f3n por muestreo de 15 \u00d7 15 m/);
  assert.match(html,/consulta su ficha para ver el nivel \(tier\) del edificio/);
  assert.doesNotMatch(html,/Nivel de la celda del mapa de tiers/);
  if(mask === 0) {
    assert.match(html,/>sin nivel en la muestra</);
    assert.doesNotMatch(html,/>Tier[1-4]</);
  } else {
    assert.match(html,/>Tier3</);
    assert.doesNotMatch(html,/>Unique</);
  }
}
console.log('real sampled grid precision: ok');
