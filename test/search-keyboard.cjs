'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const appPath = process.argv[2] || path.resolve(__dirname, '..', 'app.js');
const nodes = new Map();
function el(id) {
  if (!nodes.has(id)) {
    const classes = new Set(id === 'sugg' ? ['hidden'] : []);
    const events = new Map();
    let html = '', children = [];
    const element = {
      value: '', classes, events,
      classList: {add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x)},
      get innerHTML() { return html; },
      set innerHTML(value) {
        html = value;
        children = id === 'sugg' ? [...value.matchAll(/<li(?: data-n="([^"]+)")?>/g)].map(m => {
          const handlers = new Map();
          return {dataset: m[1] ? {n:m[1]} : {}, addEventListener:(e,fn) => handlers.set(e,fn), click: () => handlers.get('click')?.()};
        }) : [];
      },
      querySelector(selector) {
        if (id !== 'sugg') return el(id+'-child');
        return selector === 'li[data-n]' ? children.find(x => x.dataset.n) || null : children[0] || null;
      },
      querySelectorAll(selector) { return id === 'sugg' && selector === 'li[data-n]' ? children.filter(x => x.dataset.n) : []; },
      appendChild() {}, addEventListener:(e,fn) => events.set(e,fn),
    };
    nodes.set(id,element);
  }
  return nodes.get(id);
}
const map = {setView(){return this;},on(){return this;},getZoom(){return 2;}};
const context=vm.createContext({L:{Util:{extend:Object.assign},CRS:{Simple:{}},Transformation:function(){},map:()=>map,latLng:(lat,lng)=>({lat,lng}),canvas:()=>({}),layerGroup:()=>({addTo(){return this;}})},document:{getElementById:el,createElement:()=>el('temp'),body:{classList:{add(){},remove(){}}}},fetch:()=>new Promise(()=>{}),window:{},console});
vm.runInContext(fs.readFileSync(appPath,'utf8'),context,{filename:appPath});
const calls=[];context.record = name => calls.push(name);
vm.runInContext("S.meta={usages:[],values:[],cats:['General'],game:'test',ce_date:'test',ce_commit:'abc',tiles:'test',stats:{placements:0,items:1}}; S.items=[{n:'Crate',nom:1,x:0,c:0}]; S.grid=new Uint8Array(1024*1024); rebuildMarkers=()=>{}; hideMsg=()=>{}; closePanel=()=>{}; runSearch=it=>{S.search=it;record(it.n);}; buildUi();",context);
const q=el('q'),suggestions=el('sugg');
function input(text){q.value=text;q.events.get('input')({target:q});}
function key(k){q.events.get('keydown')({key:k,target:q,preventDefault(){}});}
input('crate');assert.equal(suggestions.classes.has('hidden'),false);key('Enter');assert.deepEqual(calls,['Crate']);assert.equal(suggestions.classes.has('hidden'),true);
vm.runInContext('clearSearch()',context);assert.equal(q.value,'');assert.equal(vm.runInContext('S.search',context),null);key('Enter');
const afterClear={calls:[...calls],query:q.value,selected:vm.runInContext('S.search?.n ?? null',context)};
calls.length=0;vm.runInContext('clearSearch()',context);input('crate');key('Escape');assert.equal(suggestions.classes.has('hidden'),true);key('Enter');
const afterDismiss={calls:[...calls],selected:vm.runInContext('S.search?.n ?? null',context)};
calls.length=0;input('crate');key('Enter');assert.deepEqual(calls,['Crate'],'a new visible query still selects its first result');
input('unknown');key('Enter');assert.deepEqual(calls,['Crate'],'no-results row is not selectable');
assert.deepEqual({afterClear,afterDismiss},{afterClear:{calls:['Crate'],query:'',selected:null},afterDismiss:{calls:[],selected:null}},'cleared or dismissed suggestions must not be reactivated');
console.log('keyboard select, clear and dismiss: ok');

// Emptying the search field after selecting a result must clear active state.
let rebuilds=0, closes=0;
context.rebuild = () => rebuilds++;
context.close = () => closes++;
vm.runInContext("clearSearch(); rebuildMarkers=()=>rebuild(); closePanel=()=>close(); runSearch=it=>{S.search=it; S.matches=new Map([[0,[]]]); S.selected=0;record(it.n);};",context);
input('crate');key('Enter');
input('cr');assert.equal(vm.runInContext('S.search?.n',context),'Crate','nonempty draft does not clear active search');
input('');
const emptyActive={search:vm.runInContext('S.search?.n ?? null',context),matches:vm.runInContext('S.matches?.size ?? null',context),selected:vm.runInContext('S.selected',context),rebuilds,closes,hidden:suggestions.classes.has('hidden'),suggestions:suggestions.innerHTML};
// A blank input with no active result should not reset filters or close an unrelated panel.
vm.runInContext('clearSearch()',context);rebuilds=0;closes=0;input('');
assert.deepEqual({rebuilds,closes},{rebuilds:0,closes:0},'inactive empty input is a no-op');
assert.deepEqual(emptyActive,{search:null,matches:null,selected:-1,rebuilds:1,closes:1,hidden:true,suggestions:''},'empty active search resets results and redraws unfiltered');
console.log('empty active search resets state: ok');
