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
    const attrs = new Map();
    let html = '', children = [];
    const element = {
      nodeType: 1, value: '', classes, events,
      focus() {
        const old=context.document.activeElement;
        if(old===element)return;
        context.document.activeElement=element;
        old?.events?.get('focusout')?.({target:old,relatedTarget:element});
        events.get('focus')?.({target:element,relatedTarget:old});
      },
      setAttribute: (k,v) => attrs.set(k,String(v)), removeAttribute: k => attrs.delete(k), getAttribute: k => attrs.get(k) ?? null,
      classList: {add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x)},
      get innerHTML() { return html; },
      set innerHTML(value) {
        html = value;
        children = id === 'sugg' ? [...value.matchAll(/<li([^>]*)>/g)].map(m => {
          const handlers = new Map(), props = new Map([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(x=>[x[1],x[2]])), classes = new Set();
          return {nodeType:1,id:props.get('id'),dataset:props.has('data-n')?{n:props.get('data-n')}:{},
            classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},
            getAttribute:k=>props.get(k)??null,setAttribute:(k,v)=>props.set(k,String(v)),
            addEventListener:(e,fn)=>handlers.set(e,fn),click:()=>handlers.get('click')?.(),scrollIntoView(){}};
        }) : [];
      },
      querySelector(selector) {
        if (id !== 'sugg') return el(id+'-child');
        return selector === 'li[data-n]' ? children.find(x => x.dataset.n) || null : children[0] || null;
      },
      querySelectorAll(selector) { return id === 'sugg' && selector === 'li[data-n]' ? children.filter(x => x.dataset.n) : []; },
      contains: child => child === element || children.includes(child),
      appendChild() {}, addEventListener:(e,fn) => events.set(e,fn),
    };
    nodes.set(id,element);
  }
  return nodes.get(id);
}
const map = {setView(){return this;},on(){return this;},getZoom(){return 2;}};
const documentEvents=new Map();
const context=vm.createContext({L:{Util:{extend:Object.assign},CRS:{Simple:{}},Transformation:function(){},map:()=>map,latLng:(lat,lng)=>({lat,lng}),canvas:()=>({}),layerGroup:()=>({addTo(){return this;}})},document:{addEventListener:(e,fn)=>documentEvents.set(e,fn),getElementById:el,createElement:()=>el('temp'),body:{classList:{add(){},remove(){}}}},fetch:()=>new Promise(()=>{}),window:{},console});
vm.runInContext(fs.readFileSync(appPath,'utf8'),context,{filename:appPath});
const calls=[];context.record = name => calls.push(name);
vm.runInContext("S.meta={usages:[],values:[],cats:['General'],game:'test',ce_date:'test',ce_commit:'abc',tiles:'test',stats:{placements:0,items:1}}; S.items=[{n:'Crate',nom:1,x:0,c:0}]; S.grid=new Uint8Array(1024*1024); rebuildMarkers=()=>{}; hideMsg=()=>{}; closePanel=()=>{}; runSearch=it=>{S.search=it;record(it.n);}; buildUi();",context);
const q=el('q'),suggestions=el('sugg');
function input(text){q.value=text;q.events.get('input')({target:q});}
function key(k,extra={}){let prevented=false;q.events.get('keydown')({key:k,target:q,...extra,preventDefault(){prevented=true;}});return prevented;}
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

// Multiple visible suggestions must be selectable without a mouse.
calls.length=0;vm.runInContext("clearSearch(); S.items=[{n:'Crate',nom:1,x:0,c:0},{n:'CrateBlue',nom:1,x:0,c:0}];",context);
input('crate');key('ArrowDown');key('ArrowDown');key('Enter');
assert.deepEqual(calls,['CrateBlue'],'keyboard must reach a non-first visible suggestion');

assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);
function assertActive(n){
  const opts=suggestions.querySelectorAll('li[data-n]');
  assert.equal(q.getAttribute('aria-expanded'),'true');
  assert.equal(q.getAttribute('aria-activedescendant'),opts[n].id);
  for(let i=0;i<opts.length;i++){
    assert.equal(opts[i].getAttribute('aria-selected'),String(i===n));
    assert.equal(opts[i].classList.contains('on'),i===n);
  }
}
input('crate');key('ArrowUp');assertActive(1);key('ArrowUp');key('ArrowUp');assertActive(0);
key('ArrowDown');key('ArrowDown');assertActive(1);key('Escape');
assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);
input('crate');key('ArrowDown');key('ArrowDown');assertActive(1);input('crat');assert.equal(q.getAttribute('aria-activedescendant'),null);
key('Enter');assert.equal(calls.at(-1),'Crate');
input('crate');suggestions.querySelectorAll('li[data-n]')[1].click();assert.equal(calls.at(-1),'CrateBlue');
assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);
input('unknown');key('ArrowDown');key('ArrowUp');assert.equal(q.getAttribute('aria-activedescendant'),null);
assert.equal(suggestions.querySelectorAll('li[data-n]').length,0);
vm.runInContext('clearSearch()',context);assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);
console.log('keyboard options, ARIA, reset and mouse selection: ok');

input('crate');const beforeIME=calls.length;assert.equal(key('ArrowDown',{isComposing:true}),false);
assert.equal(q.getAttribute('aria-activedescendant'),null);
assert.equal(key('Enter',{isComposing:true}),false);assert.equal(calls.length,beforeIME);
assert.equal(key('ArrowDown',{keyCode:229}),false);assert.equal(q.getAttribute('aria-activedescendant'),null);
key('ArrowDown');key('ArrowDown');assertActive(1);
assert.equal(key('ArrowLeft'),false);assert.equal(q.getAttribute('aria-activedescendant'),null);
key('ArrowDown');assertActive(0);assert.equal(key('ArrowRight'),false);assert.equal(q.getAttribute('aria-activedescendant'),null);
assert.equal(key('Escape'),true);assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.value,'crate');
input('unknown');assert.equal(q.getAttribute('aria-expanded'),'false');
assert.equal(suggestions.classes.has('hidden'),true);assert.equal(el('sugg-status').textContent,'Sin resultados');
assert.equal(key('Escape'),true);assert.equal(el('sugg-status').textContent,'');
input('crate');assert.equal(el('sugg-status').textContent,'');
console.log('composition, caret and live empty-state semantics: ok');

// Popup dismissal does not commit a different result or alter typed text.
calls.length=0;input('crate');key('ArrowDown');key('Enter');
input('crat');key('ArrowDown');const committed=vm.runInContext('S.search.n',context);
const beforeTab=calls.length;assert.equal(key('Tab'),false);assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);assert.equal(q.value,'crat');assert.equal(calls.length,beforeTab);assert.equal(vm.runInContext('S.search.n',context),committed);
q.events.get('focus')({target:q});assert.equal(q.getAttribute('aria-expanded'),'true');
q.events.get('focusout')({target:q,relatedTarget:null});assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);
input('unknown');assert.equal(el('sugg-status').textContent,'Sin resultados');key('Tab',{shiftKey:true});assert.equal(el('sugg-status').textContent,'');assert.equal(q.value,'unknown');
input('crate');documentEvents.get('pointerdown')({target:{closest:()=>null}});assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.value,'crate');
input('crate');const opt=suggestions.querySelectorAll('li[data-n]')[1];const count=calls.length;opt.click();assert.equal(calls.length,count+1);q.events.get('focusout')({target:q,relatedTarget:null});q.events.get('focus')({target:q});assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.value,'CrateBlue');
console.log('focus departure, refocus and committed selection: ok');

// Dragging from an option and losing focus must not leave the popup open.
input('crate');key('ArrowDown');const from=suggestions.querySelectorAll('li[data-n]')[0], to=suggestions.querySelectorAll('li[data-n]')[1];
const downEvent={type:'pointerdown',pointerType:'mouse',button:0,target:{closest:()=>from},preventDefault(){}};
vm.runInContext("document.activeElement=document.getElementById('q')",context);
suggestions.events.get('pointerdown')(downEvent);
vm.runInContext("document.activeElement=document.getElementById('ltiers')",context);
const beforeDrag=calls.length;q.events.get('focusout')({target:q,relatedTarget:el('ltiers')});
documentEvents.get('pointerup')({target:{closest:()=>to}});
assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);assert.equal(calls.length,beforeDrag);
// Native touch scrolling emits pointercancel while retaining combobox focus.
input('crate');vm.runInContext("document.activeElement=document.getElementById('q')",context);
let active=suggestions.querySelectorAll('li[data-n]')[0];
suggestions.events.get('pointerdown')({...downEvent,pointerType:'touch',target:{closest:()=>active}});documentEvents.get('pointercancel')({target:{closest:()=>null}});
assert.equal(q.getAttribute('aria-expanded'),'true');assert.equal(calls.length,beforeDrag);
// Editing while a pointer is held replaces the options and must invalidate stale selection.
input('crate');active=suggestions.querySelectorAll('li[data-n]')[0];suggestions.events.get('pointerdown')({...downEvent,target:{closest:()=>active}});
input('crateb');const fresh=suggestions.querySelectorAll('li[data-n]')[0];documentEvents.get('pointerup')({target:{closest:()=>fresh}});
assert.equal(q.value,'crateb');assert.equal(q.getAttribute('aria-expanded'),'true');assert.equal(calls.length,beforeDrag);
console.log('cross-option drag, external focus, touch scroll and changed-query pointer state: ok');

// Focus can enter a native focusable overflowing list, then leave it.
input('crate');key('ArrowDown');assertActive(0);
q.events.get('focusout')({target:q,relatedTarget:suggestions});
assert.equal(q.getAttribute('aria-expanded'),'true');
assert.equal(typeof suggestions.events.get('focusout'),'function');
suggestions.events.get('focusout')({target:suggestions,relatedTarget:q});
assert.equal(q.getAttribute('aria-expanded'),'true');assertActive(0);
q.events.get('focusout')({target:q,relatedTarget:suggestions});
suggestions.events.get('focusout')({target:suggestions,relatedTarget:el('ltiers')});
assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);
assert.equal(q.value,'crate');assert.equal(calls.length,beforeDrag);
console.log('focus inside and departure from the scrollable suggestion list: ok');

// A focused native scroll region is also internal to the suggestion popup.
input('crate');key('ArrowDown');vm.runInContext("document.activeElement=document.getElementById('sugg')",context);
let picked=suggestions.querySelectorAll('li[data-n]')[1];
suggestions.events.get('pointerdown')({...downEvent,target:{closest:()=>picked}});
documentEvents.get('pointerup')({target:{closest:()=>picked}});
assert.equal(q.getAttribute('aria-expanded'),'true');
picked.click();assert.equal(q.value,'CrateBlue');assert.equal(q.getAttribute('aria-expanded'),'false');
input('crate');vm.runInContext("document.activeElement=document.getElementById('sugg')",context);
picked=suggestions.querySelectorAll('li[data-n]')[0];
suggestions.events.get('pointerdown')({...downEvent,pointerType:'touch',target:{closest:()=>picked}});
documentEvents.get('pointercancel')({target:{closest:()=>null}});
assert.equal(q.getAttribute('aria-expanded'),'true');
// Cross-option pointer end still dismisses when list owns focus.
const other=suggestions.querySelectorAll('li[data-n]')[1];
suggestions.events.get('pointerdown')({...downEvent,target:{closest:()=>picked}});
documentEvents.get('pointerup')({target:{closest:()=>other}});
assert.equal(q.getAttribute('aria-expanded'),'false');
assert.equal(context.document.activeElement,q);assert.equal(q.value,'crate');
console.log('focused suggestion list: selection, scroll cancellation, and cross-option drag: ok');

// Selection and Escape from a focused overflow region return focus to input
// without reopening or changing the previously committed search.
input('crate');key('ArrowDown');suggestions.focus();
let chosen=suggestions.querySelectorAll('li[data-n]')[1];
suggestions.events.get('pointerdown')({...downEvent,target:{closest:()=>chosen}});
documentEvents.get('pointerup')({target:{closest:()=>chosen}});
chosen.click();assert.equal(context.document.activeElement,q);
assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.value,'CrateBlue');
const previous=vm.runInContext('S.search.n',context);
input('crate');suggestions.focus();let escPrevented=false;
suggestions.events.get('keydown')({key:'Escape',preventDefault(){escPrevented=true;}});
assert.equal(escPrevented,true);assert.equal(context.document.activeElement,q);
assert.equal(q.getAttribute('aria-expanded'),'false');assert.equal(q.getAttribute('aria-activedescendant'),null);
assert.equal(q.value,'crate');assert.equal(vm.runInContext('S.search.n',context),previous);
console.log('focused list restores input after selection and Escape: ok');
