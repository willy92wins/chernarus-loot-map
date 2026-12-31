'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const appPath=process.argv[2]||path.resolve(__dirname,'..','app.js');
const state=new Map();
function makeEl(id){
 if(!state.has(id))state.set(id,{innerHTML:'',classList:{add(){},remove(){}},style:{},value:'',appendChild(){},addEventListener(){},querySelector(){return makeEl(id+'-child')},querySelectorAll(){return[]}});
 return state.get(id);
}
const document={addEventListener(){},documentElement:{style:{}},getElementById:makeEl,createElement:()=>makeEl('temp'),body:makeEl('body')};
const context=vm.createContext({console,document,navigator:{userAgent:'node-vm',platform:'Win32'},screen:{},devicePixelRatio:1,setTimeout,clearTimeout,fetch:()=>new Promise(()=>{})});
context.window=context;context.self=context;
vm.runInContext(fs.readFileSync((process.argv[3]||path.resolve(__dirname,'..','vendor','leaflet.js')),'utf8'),context,{filename:'leaflet-pinned.js'});
const L=context.L;assert.equal(L.version,'1.9.4');
let map,renderedOverlay;
const viewport={style:{},clientLeft:0,clientTop:0,offsetWidth:900,offsetHeight:700,getBoundingClientRect(){return{left:0,top:0,width:900,height:700}}};
L.map=function(id,options){
 map=Object.create(L.Map.prototype);map.options=Object.assign({},L.Map.prototype.options,options);map._zoom=6;map._pixelOrigin=L.point(7000,550);map._mapPane={};map._container=viewport;map._targets={[L.stamp(viewport)]:map};map._loaded=true;map.setView=function(){return this};return map;
};
L.canvas=()=>({});L.layerGroup=L.tileLayer=()=>({addTo(){return this}});
const realImageOverlay=L.imageOverlay;
L.imageOverlay=function(url,bounds,options){
 const overlay=realImageOverlay(url,bounds,options);
 overlay.addTo=function(map){this._map=map;this._image={style:{}};this._reset();renderedOverlay=this;return this};return overlay;
};
vm.runInContext(fs.readFileSync(appPath,'utf8'),context,{filename:'app.js'});
vm.runInContext("S.meta={usages:[],game:'test',ce_date:'test',ce_commit:'abc',tiles:'test',stats:{placements:0,items:0}};S.grid=new Uint8Array(1024*1024);S.grid.fill(4);buildUi();initMapLayers();",context);
let latlng;
map.on('click',e=>{latlng=e.latlng});
function click(x,y){makeEl('panel-body').innerHTML='';latlng=undefined;map._fireDOMEvent({type:'click',clientX:x,clientY:y,target:viewport},'click');assert.ok(latlng);const html=makeEl('panel-body').innerHTML;return{tier3:/>Tier3</.test(html),empty:html==='',lat:latlng.lat,lng:latlng.lng}}
let fails=[];
for(const zoom of [1,2,3,4,5,6]){
 for(const offset of [0,37]){
  map._zoom=zoom;map._pixelOrigin=L.point(Math.round(7000*2**(zoom-6))+offset,Math.round(550*2**(zoom-6))-offset);
  renderedOverlay._reset();
  const pos=L.DomUtil.getPosition(renderedOverlay._image),width=parseInt(renderedOverlay._image.style.width),height=parseInt(renderedOverlay._image.style.height);
  const midX=pos.x+Math.floor(width/2),midY=pos.y+Math.floor(height/2);
  const first=click(midX,pos.y),above=click(midX,pos.y-1),second=click(midX,pos.y+1);
  const left=click(pos.x,midY),last=click(pos.x+width-1,midY),bottom=click(midX,pos.y+height-1);
  if(!first.tier3)fails.push({zoom,offset,type:'top',lat:first.lat});
  makeEl('panel-body').innerHTML='';
  map.fire('click',{latlng:L.latLng(-200,first.lng),layerPoint:map.containerPointToLayerPoint(L.point(midX,pos.y))});
  assert.equal(makeEl('panel-body').innerHTML,'','mismatched synthetic event must not alias top edge');
  assert.ok(above.empty&&second.tier3&&left.tier3&&last.tier3&&bottom.tier3,JSON.stringify({zoom,offset,first,above,second,left,last,bottom}));
 }
}
console.log('real Leaflet',L.version,'12 view/zoom combinations; failures',JSON.stringify(fails));
assert.equal(fails.length,0,'first actually painted row must have a zone panel');
