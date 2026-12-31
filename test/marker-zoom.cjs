'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const appPath = process.argv[2] || path.resolve(__dirname, '..', 'app.js');
const nodes = new Map(), handlers = new Map();
function el(id) {
  if (!nodes.has(id)) nodes.set(id, { innerHTML: '', value: '', classList: { add() {}, remove() {} }, querySelector() { return el(id+'-child'); }, querySelectorAll() { return []; }, appendChild() {}, addEventListener() {} });
  return nodes.get(id);
}
let zoom = 4, clears = 0, created = 0, instances = [], failAt = null;
const fakeMap = {setView(){return this;},on(name,callback){handlers.set(name,callback);return this;},getZoom(){return zoom;}};
const layer={ addTo(){return this;},clearLayers(){clears++;instances=[];},addLayer(m){instances.push(m);} };
const context=vm.createContext({L:{Util:{extend:Object.assign},CRS:{Simple:{}},Transformation:function(){},map:()=>fakeMap,latLng:(lat,lng)=>({lat,lng}),canvas:()=>({}),layerGroup:()=>layer,circleMarker:(location,options)=>{created++;if(created===failAt)throw Error("synthetic transient marker failure");return {location,options,on(){return this;}};}},document:{addEventListener(){},getElementById:el,createElement:()=>el('temp'),body:{classList:{add(){},remove(){}}}},fetch:()=>new Promise(()=>{}),window:{},console});
vm.runInContext(fs.readFileSync(appPath,'utf8'),context,{filename:appPath});
vm.runInContext(`S.meta={usages:[],values:[],cats:[],game:'test',ce_date:'test',ce_commit:'abc',tiles:'test',stats:{placements:100,items:0}}; S.groups=[{u:0,c:[{}]}]; S.P=Array.from({length:100},(_,i)=>[0,i,i,1,0]); buildUi(); rebuildMarkers();`,context);
function go(z){zoom=z;handlers.get('zoomend')();}
assert.equal(instances.length,0);
go(5);assert.equal(instances.length,100);const high=instances.slice(), first={clears,created};go(6);assert.equal(instances.length,100);const highDelta={clears:clears-first.clears,created:created-first.created,same:instances.every((x,i)=>x===high[i])};
failAt=created+2;assert.throws(()=>vm.runInContext('rebuildMarkers()',context),/synthetic transient marker failure/);assert.equal(instances.length,1);failAt=null;go(5);assert.equal(instances.length,100,'recover partial layer on same-mode zoom');const recovered=instances.slice();const afterRecovery={clears,created};go(6);assert.equal(instances.length,100,'post-zoom count after recovery');assert.equal(clears-afterRecovery.clears,0,'no clears after recovery');assert.equal(created-afterRecovery.created,0,'no recreates after recovery');assert.ok(instances.every((x,i)=>x===recovered[i]),'stable after recovery');
go(4);assert.equal(instances.length,0);const low={clears,created};go(3);const lowDelta={clears:clears-low.clears,created:created-low.created};
vm.runInContext(`S.search={generic:true}; S.matches=new Map([[0,[]],[2,[]],[4,[]]]); rebuildMarkers();`,context);assert.equal(instances.length,3);const selected=instances.slice(), before={clears,created};go(4);assert.equal(instances.length,3,'post-zoom count in search mode');const searchDelta={clears:clears-before.clears,created:created-before.created,same:instances.every((x,i)=>x===selected[i])};
console.log(JSON.stringify({highDelta,lowDelta,searchDelta}));
assert.deepEqual(highDelta,{clears:0,created:0,same:true});assert.deepEqual(lowDelta,{clears:0,created:0});assert.deepEqual(searchDelta,{clears:0,created:0,same:true});
vm.runInContext('S.tierAllowed=0; rebuildMarkers();',context);assert.equal(instances.length,0);
vm.runInContext('S.tierAllowed=31; rebuildMarkers();',context);assert.equal(instances.length,3);
vm.runInContext('S.search=null; S.matches=new Map(); rebuildMarkers();',context);assert.equal(instances.length,0);
go(5);assert.equal(instances.length,100);const prevData=instances.slice();
vm.runInContext('S.P[0]=[0,S.P[0][1]+10,S.P[0][2],1,0]; rebuildMarkers();',context);assert.equal(instances.length,100);const updatedData=instances.slice();assert.notEqual(updatedData[0],prevData[0],'explicit data rebuild replaces marker');assert.deepEqual(updatedData[0].location,vm.runInContext('toLL(S.P[0][1],S.P[0][2])',context));
const afterData={clears,created};go(6);assert.equal(instances.length,100,'post-zoom count after explicit data replacement');assert.equal(clears-afterData.clears,0,'no clears after explicit data replacement');assert.equal(created-afterData.created,0,'no recreates after explicit data replacement');assert.ok(instances.every((x,i)=>x===updatedData[i]),'stable after explicit data replacement');