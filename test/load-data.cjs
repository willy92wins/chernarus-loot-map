'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(process.argv[2]||require('node:path').join(__dirname,'..','app.js'),'utf8');
async function boot(kind){
 const node={textContent:'',innerHTML:'',classList:{add(){},remove(){}}};
 const doc={getElementById:()=>node,body:{innerHTML:'',classList:{add(){},remove(){}}}};
 const map={setView(){return this;}};
 const meta={game:'test',ce_date:'test',usages:[],values:[],cats:[]};
 const calls=[];
 const ctx=vm.createContext({L:{Util:{extend:Object.assign},CRS:{Simple:{}},Transformation:function(){},map:()=>map,latLng:(lat,lng)=>({lat,lng}),canvas:()=>({}),layerGroup:()=>({addTo(){return this;}})},document:doc,window:{},console,
 fetch:async url=>{
   calls.push(url);
   if(url==='data/tiers.bin'){
     const n=kind==='truncated'?17:kind==='oversized'?1048577:1048576;
     return {ok:kind!=='http404',status:kind==='http404'?404:200,arrayBuffer:async()=>new ArrayBuffer(n)};
   }
   return {ok:!(kind==='json404'&&url==='data/meta.json'),status:kind==='json404'&&url==='data/meta.json'?404:200,json:async()=>url==='data/meta.json'?meta:[]};
 }});
 // Preserve actual load logic and startup catch; replace UI methods via injectable stub
 // before asynchronous fetch resumes; record whether map/rendering was activated.
 vm.runInContext(src,ctx,{filename:'app.js'});
 const ui=[];ctx.record=x=>ui.push(x);
 vm.runInContext("buildUi=()=>record('ui');initMapLayers=()=>record('layers');rebuildMarkers=()=>record('markers')",ctx);
 await new Promise(resolve=>setImmediate(resolve));
 return {ui,grid:vm.runInContext('S.grid?.length ?? null',ctx),error:doc.body.innerHTML.includes('<pre'),calls};
}
(async()=>{
 const baseline=await boot('valid');
 assert.deepEqual(baseline.ui,['ui','layers','markers']);assert.equal(baseline.grid,1048576);assert.equal(baseline.error,false);
 const broken={};
 for(const k of ['truncated','oversized','http404','json404']) broken[k]=await boot(k);
 console.log(JSON.stringify({baseline,broken},null,2));
 for(const k of Object.keys(broken)){
  assert.equal(broken[k].error,true,k+' must report load failure');
  assert.equal(broken[k].grid,null,k+' must not publish data');
  assert.deepEqual(broken[k].ui,[],k+' must not enable UI');
 }
 console.log('data load guards: ok');
})().catch(e=>{console.error(e);process.exitCode=1;});