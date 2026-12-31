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
      setAttribute() {}, removeAttribute() {},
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


vm.runInContext("S.items=[{n:'Crate',nom:1,x:0,c:0},{n:'CrateLarge',nom:1,x:0,c:0},{n:'WoodCrate',nom:1,x:0,c:0},{n:'CrateHidden',nom:1,x:16,c:0},{n:'CrateDisabled',nom:0,x:0,c:0},{n:'CrateCrafted',nom:1,x:1,c:0},{n:'BloodBagEmpty',nom:1,x:0,c:0},{n:'BloodA',nom:1,x:0,c:0},{n:'ABlood',nom:1,x:0,c:0},{n:'crate',nom:1,x:0,c:0}]; S.meta.cats=['General'];",context);
function query(q){el('q').value=q;vm.runInContext('onQuery()',context);return el('sugg').innerHTML}
function names(html){return Array.from(html.matchAll(/data-n="([^"]+)"/g),x=>x[1])}
for (const q of ['constructor','__proto__','unlisted ordinary text']){
 assert.deepEqual(names(query('crate')),['Crate','CrateLarge','WoodCrate']);
 assert.equal(query(q),'',q);
 assert.equal(el('sugg-status').textContent,'Sin resultados');
}
assert.deepEqual(names(query('  CrAtE  ')),['Crate','CrateLarge','WoodCrate']);
assert.deepEqual(names(query('blood')),['BloodBagEmpty','BloodA','ABlood']);
assert.equal(query(''),'');
console.log('ordinary unknown text, aliases, ranking, filtering and empty search: ok');