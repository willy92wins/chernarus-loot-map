"""Synthetic local Chromium: real Leaflet marker identity and zoom transitions."""
import os,sys,json
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
ASSETS=ROOT
APP=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'app.js'
meta={'usages':[], 'values':[], 'cats':['Fixture'], 'game':'test','ce_date':'test','ce_commit':'abc','tiles':'test','stats':{'placements':100,'items':0}}
responses={'/data/meta.json':meta,'/data/items.json':[],'/data/groups.json':[{'u':0,'c':[{'t':[]}]}],'/data/placements.json':[[0,7000+i,7000+i,1,0] for i in range(100)]}
assets={'/': ASSETS/'index.html','/app.js':APP,'/style.css':ASSETS/'style.css','/vendor/leaflet.js':ASSETS/'vendor/leaflet.js','/vendor/leaflet.css':ASSETS/'vendor/leaflet.css'}
types={'.html':'text/html','.css':'text/css','.js':'application/javascript'}
def route(request):
 p=urlparse(request.request.url)
 if p.hostname!='dot-map.test':request.abort()
 elif p.path in responses:request.fulfill(json=responses[p.path])
 elif p.path=='/data/tiers.bin':request.fulfill(body=bytes(1024*1024),content_type='application/octet-stream')
 elif p.path in assets:
  f=assets[p.path];request.fulfill(body=f.read_bytes(),content_type=types[f.suffix])
 else:request.fulfill(status=404,body='')
with sync_playwright() as pw:
 options={'headless':True,'args':['--disable-gpu']}
 if os.environ.get('DOT_MAP_CHROMIUM_PATH'):options['executable_path']=os.environ['DOT_MAP_CHROMIUM_PATH']
 browser=pw.chromium.launch(**options)
 try:
  page=browser.new_page(viewport={'width':1000,'height':700});page.route('**/*',route);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto('http://dot-map.test/');page.wait_for_function("document.getElementById('ver').textContent.includes('CE test')")
  result=page.evaluate('''() => {
    const go=z=>map.setZoom(z,{animate:false});
    const layers=()=>markerLayer.getLayers();
    const count=()=>layers().length;
    function assert(cond,msg){if(!cond)throw Error(msg);}
    go(4);assert(count()===0,'below threshold');go(5);assert(count()===100,'threshold count');
    let before=layers(), projectedBefore=before[0]._point && [before[0]._point.x,before[0]._point.y];go(6);let after=layers();
    const highSame=after.length===before.length&&after.every((x,i)=>x===before[i]);
    const projectedAfter=after[0]._point && [after[0]._point.x,after[0]._point.y];
    const sameLatLng=before.every((x,i)=>x.getLatLng().equals(after[i].getLatLng()));
    go(4);assert(count()===0,'threshold clear');go(3);assert(count()===0,'below stays empty');
    S.search={generic:true};S.matches=new Map([[0,[]],[2,[]],[4,[]]]);rebuildMarkers();assert(count()===3,'search count');before=layers();go(4);after=layers();const searchSame=after.length===before.length&&after.every((x,i)=>x===before[i]);
    S.tierAllowed=0;rebuildMarkers();assert(count()===0,'explicit filter clears');assert(!document.getElementById('msg').classList.contains('hidden'),'filter message visible');
    S.tierAllowed=31;rebuildMarkers();assert(count()===3,'explicit filter restores');assert(document.getElementById('msg').classList.contains('hidden'),'filter message hidden');
    S.search=null;S.matches=null;rebuildMarkers();assert(count()===0,'explicit search clear');go(5);assert(count()===100,'idle threshold restored');
    S.buildings=false;rebuildMarkers();assert(count()===0,'explicit buildings off');go(6);assert(count()===0,'disabled stays hidden');S.buildings=true;rebuildMarkers();assert(count()===100,'explicit buildings on');
    return {highSame,searchSame,sameLatLng,reprojected:JSON.stringify(projectedBefore)!==JSON.stringify(projectedAfter)};
  }''')
  print(json.dumps(result));assert not errors,errors;assert result=={'highSame':True,'searchSame':True,'sameLatLng':True,'reprojected':True},result
 finally:browser.close()