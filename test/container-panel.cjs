'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appPath = process.argv[2] || path.resolve(__dirname, '..', 'app.js');
const nodes = new Map();

function el(id) {
  if (!nodes.has(id)) {
    nodes.set(id, {
      innerHTML: '',
      classList: { add() {}, remove() {} },
      addEventListener() {},
    });
  }
  return nodes.get(id);
}

const layer = { addTo() { return this; } };
const context = vm.createContext({
  L: {
    Util: { extend: Object.assign },
    CRS: { Simple: {} },
    Transformation: function () {},
    map: () => ({ setView() { return this; } }),
    latLng: (lat, lng) => ({ lat, lng }),
    canvas: () => ({}),
    layerGroup: () => layer,
  },
  document: {
    getElementById: el,
    body: { classList: { add() {}, remove() {} } },
  },
  fetch: () => new Promise(() => {}),
  window: {},
  console,
});

vm.runInContext(fs.readFileSync(appPath, 'utf8'), context, { filename: appPath });

vm.runInContext(`
  S.meta = { usages: ['Town'], values: ['Tier1'], cats: ['food', 'clothing', 'tools'], tags: [] };
  S.P = [[0, 1, 2, 1, 0]];
  S.groups = [{ n: 'Land_Demo', u: 0, m: 6, c: [
    { n: 'Food shelf', c: [0], u: 0, t: [], tm: 0, m: 2, p: 1 },
    { n: 'Coat rack', c: [1], u: 0, t: [], tm: 0, m: 2, p: 1 },
    { n: 'Tool bin', c: [2], u: 0, t: [], tm: 0, m: 2, p: 1 }
  ] }];
  S.items = [
    { n: 'Apple', c: 0, x: 0, u: 0, v: 0, t: 0, nom: 1 },
    { n: 'Bread', c: 0, x: 0, u: 0, v: 0, t: 0, nom: 1 },
    { n: 'Coat', c: 1, x: 0, u: 0, v: 0, t: 0, nom: 1 },
    { n: 'Shirt', c: 1, x: 0, u: 0, v: 0, t: 0, nom: 1 },
    { n: 'Hammer', c: 2, x: 0, u: 0, v: 0, t: 0, nom: 1 },
    { n: 'Wrench', c: 2, x: 0, u: 0, v: 0, t: 0, nom: 1 }
  ];
  const demoSearch = { n: 'Water Bottle', c: 0, x: 0, u: 0, v: 0, t: 0, nom: 1 };
  const originalContainerItems = containerItems;
  let calls = [];
  containerItems = (pi, c) => {
    calls.push(c.n);
    return originalContainerItems(pi, c);
  };
  function render(mode) {
    calls = [];
    S.search = mode === 'none' ? null : demoSearch;
    S.matches = mode === 'none' ? null : mode === 'mixed' ? new Map([[0, [S.groups[0].c[0]]]]) : new Map([[0, []]]);
    openBuilding(0);
    return {
      calls: calls.slice(),
      html: document.getElementById('panel-body').innerHTML,
      selected: S.selected,
      search: S.search ? S.search.n : null,
    };
  }
`, context);

function count(haystack, needle) {
  return haystack.split(needle).length - 1;
}

const mixed = vm.runInContext(`render('mixed')`, context);
const rejected = vm.runInContext(`render('rejected')`, context);
const normal = vm.runInContext(`render('none')`, context);

assert.deepEqual(Array.from(mixed.calls), ['Food shelf']);
assert.equal(mixed.selected, 0);
assert.equal(mixed.search, 'Water Bottle');
assert.ok(mixed.html.includes('<details open><summary>Food shelf '));
assert.ok(mixed.html.includes('<details><summary>Coat rack '));
assert.ok(mixed.html.includes('<details><summary>Tool bin '));
assert.ok(mixed.html.includes('admite Water Bottle'));
assert.equal(count(mixed.html, 'admite Water Bottle'), 1);
assert.equal(count(mixed.html, 'No admite'), 2);
assert.equal(count(mixed.html, 'objetos elegibles (orientativo)'), 1);
assert.ok(mixed.html.includes('2 objetos elegibles (orientativo)'));
assert.ok(mixed.html.includes('Apple') && mixed.html.includes('Bread'));
assert.ok(mixed.html.indexOf('Apple') < mixed.html.indexOf('Bread'));
assert.ok(mixed.html.indexOf('Food shelf') < mixed.html.indexOf('Coat rack'));
assert.ok(mixed.html.indexOf('Coat rack') < mixed.html.indexOf('Tool bin'));

assert.deepEqual(Array.from(rejected.calls), []);
assert.equal(rejected.selected, 0);
assert.equal(rejected.search, 'Water Bottle');
assert.equal(count(rejected.html, 'No admite'), 3);
assert.equal(count(rejected.html, 'objetos elegibles'), 0);
assert.ok(rejected.html.includes('buscando: Water Bottle'));
assert.ok(!rejected.html.includes('<details open>'));
for (const name of ['Food shelf', 'Coat rack', 'Tool bin']) assert.ok(rejected.html.includes(name));

assert.deepEqual(Array.from(normal.calls), ['Food shelf', 'Coat rack', 'Tool bin']);
assert.equal(normal.selected, 0);
assert.equal(normal.search, null);
assert.equal(count(normal.html, 'No admite'), 0);
assert.equal(count(normal.html, 'objetos elegibles (orientativo)'), 3);
assert.ok(!normal.html.includes('<details open>'));
assert.ok(!normal.html.includes('buscando:'));
assert.ok(normal.html.includes('2 objetos elegibles (orientativo)'));
for (const name of ['Apple', 'Bread', 'Shirt', 'Hammer', 'Wrench']) assert.ok(normal.html.includes(name));
assert.ok(normal.html.indexOf('Apple') < normal.html.indexOf('Bread'));
assert.ok(normal.html.indexOf('Hammer') < normal.html.indexOf('Wrench'));
assert.ok(normal.html.indexOf('Food shelf') < normal.html.indexOf('Coat rack'));
assert.ok(normal.html.indexOf('Coat rack') < normal.html.indexOf('Tool bin'));

console.log(JSON.stringify({
  mixedCalls: Array.from(mixed.calls),
  rejectedCalls: Array.from(rejected.calls),
  noSearchCalls: Array.from(normal.calls),
}));
