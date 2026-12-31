"""Synthetic local Chromium: real Leaflet marker identity and zoom transitions."""
import os,sys,json
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
ASSETS=ROOT
APP=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'app.js'
meta={'usages':['FixtureA','FixtureB'], 'values':[], 'cats':['Fixture','Other'], 'tags':[], 'game':'test','ce_date':'test','ce_commit':'abc','tiles':'test','stats':{'placements':100,'items':1}}
item={'n':'FixtureCrate','nom':1,'x':0,'c':0,'u':0,'v':0,'min':1,'r':0}
groups=[{'n':'Fixture_Hall','u':1,'m':10,'c':[{'n':'Container','c':[0],'t':[],'u':0,'m':4,'p':1}]}, {'n':'Fixture_Other','u':2,'m':10,'c':[{'n':'Storage','c':[1],'t':[],'u':0,'m':4,'p':1}]}]
placements=[[0 if i<3 else 1, 7430+50*(i%10), 7430+50*(i//10),1,0] for i in range(100)]
responses={'/data/meta.json':meta,'/data/items.json':[item],'/data/groups.json':groups,'/data/placements.json':placements}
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
  page=browser.new_page(viewport={'width':1000,'height':700});page.route('**/*',route);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.add_init_script("""(() => {const old=window.fetch; let release; const gate=new Promise(r=>release=r); window.releaseFixture=release; window.fetch=async (...args)=>{const response=await old(...args); if(String(args[0]).endsWith('placements.json')) await gate; return response;};})();""")
  page.goto('http://dot-map.test/');page.wait_for_function("typeof map !== 'undefined'");page.evaluate("map.setZoom(5,{animate:false}); releaseFixture();");page.wait_for_function("document.getElementById('ver').textContent.includes('CE test')")
  result=page.evaluate('''() => {
    const go=z=>map.setZoom(z,{animate:false});
    const layers=()=>markerLayer.getLayers();
    const count=()=>layers().length;
    function assert(cond,msg){if(!cond)throw Error(msg);}
    const coords=x=>{const p=x.getLatLng();return [p.lat,p.lng]};
    const point=x=>{assert(x._point,'missing projected point');return [x._point.x,x._point.y]};
    const expected=x=>{const p=map.latLngToLayerPoint(x.getLatLng());return [p.x,p.y]};
    const style=x=>[x.options.radius,x.options.fillColor,x.options.weight,x.options.fillOpacity];
    assert(count()===100,'initial delayed render at zoom 5');
    go(4);assert(count()===0,'below threshold');go(5);assert(count()===100,'threshold count');
    let before=layers(), spatial=before.map(coords), styling=before.map(style), projectedBefore=point(before[0]);go(6);let after=layers();
    const highSame=after.length===before.length&&after.every((x,i)=>x===before[i]);
    const projectedAfter=point(after[0]);
    const sameLatLng=after.every((x,i)=>JSON.stringify(coords(x))===JSON.stringify(spatial[i]));
    assert(after.every((x,i)=>JSON.stringify(style(x))===JSON.stringify(styling[i])),'style parity');
    assert(after.every(x=>JSON.stringify(point(x))===JSON.stringify(expected(x))),'projected position');
    assert(JSON.stringify(projectedBefore)!==JSON.stringify(projectedAfter),'projection changed');
    go(4);assert(count()===0,'threshold clear');go(3);assert(count()===0,'below stays empty');
    return {highSame,sameLatLng,reprojected:true};
  }''')
  assert result=={'highSame':True,'sameLatLng':True,'reprojected':True},result
  xy=page.evaluate("""() => {
    function assert(cond,msg){if(!cond)throw Error(msg);}
    const target=toLL(S.P[55][1],S.P[55][2]);
    const targetProj5=map.project(target,5);
    const viewCenter=map.unproject(L.point(targetProj5.x-40,targetProj5.y-30),5);
    map.setView(viewCenter,5,{animate:false});
    assert(map.getZoom()===5,'expected zoom 5 before click transition');
    const at5=markerLayer.getLayers();
    assert(at5.length===100,'expected 100 markers at zoom 5');
    const markerAt5=at5[55];
    assert(markerAt5&&markerAt5.getLatLng().equals(target),'expected fixture marker 55 at zoom 5');
    assert(markerAt5._point,'missing projected point at zoom 5');
    const expectedPoint5=map.latLngToLayerPoint(markerAt5.getLatLng());
    assert(markerAt5._point.x===expectedPoint5.x&&markerAt5._point.y===expectedPoint5.y,'projected point mismatch at zoom 5');
    const p5=map.layerPointToContainerPoint(markerAt5._point);
    map.setZoom(6,{animate:false});
    assert(map.getZoom()===6,'expected zoom 6 before click');
    const at6=markerLayer.getLayers();
    assert(at6.length===100,'expected 100 markers at zoom 6');
    assert(at6[55]===markerAt5&&at6.every((x,i)=>x===at5[i]),'marker 55 not retained across zoom 5->6');
    assert(at6[55]._point,'missing projected point at zoom 6');
    const expectedPoint6=map.latLngToLayerPoint(at6[55].getLatLng());
    assert(at6[55]._point.x===expectedPoint6.x&&at6[55]._point.y===expectedPoint6.y,'projected point mismatch at zoom 6');
    const p6=map.layerPointToContainerPoint(at6[55]._point);
    const expectedContainer6=map.latLngToContainerPoint(at6[55].getLatLng());
    assert(Math.hypot(p6.x-expectedContainer6.x,p6.y-expectedContainer6.y)<1e-6,'container point mismatch at zoom 6');
    const b=document.getElementById('map').getBoundingClientRect();
    assert(p6.x>10&&p6.x<b.width-10&&p6.y>10&&p6.y<b.height-10,'marker 55 out of map bounds at zoom 6');
    const shift=Math.hypot(p6.x-p5.x,p6.y-p5.y);
    assert(shift>=20,'expected meaningful projected pixel shift across zoom 5->6, got '+shift);
    const minOtherDist=Math.min(...at6.filter((_,i)=>i!==55).map(m=>{const q=map.layerPointToContainerPoint(m._point);return Math.hypot(q.x-p6.x,q.y-p6.y);}));
    assert(minOtherDist>Math.max(8,(at6[55].options.radius||4)*2),'marker 55 within adjacent marker radius at zoom 6: '+minOtherDist);
    assert(S.selected!==55,'marker 55 already selected before click');
    return [b.left+p6.x,b.top+p6.y];
  }""")
  page.mouse.click(*xy);assert page.evaluate('S.selected')==55;assert page.locator('#panel-body h2').inner_text()=='Fixture Other'
  page.locator('#closepanel').click()
  page.locator('#q').fill('FixtureCrate')
  page.evaluate("""() => {
    if(map.getZoom()!==6) throw Error('expected zoom 6 before first search click');
    const state={zoomends:0,atZoomEndZoom:null,atZoomEndCount:null};
    state.handler=()=>{state.zoomends+=1;state.atZoomEndZoom=map.getZoom();state.atZoomEndCount=markerLayer.getLayers().length;};
    map.on('zoomend',state.handler);
    window.__searchFlight=state;
  }""")
  page.locator('#sugg li[data-n="FixtureCrate"]').click()
  page.wait_for_function("window.__searchFlight && window.__searchFlight.zoomends>0 && map.getZoom()===5 && markerLayer.getLayers().length===3",timeout=5000)
  search_flight=page.evaluate("""() => {
    const state=window.__searchFlight;
    map.off('zoomend',state.handler);
    delete window.__searchFlight;
    return {
      zoomends:state.zoomends,
      atZoomEndZoom:state.atZoomEndZoom,
      atZoomEndCount:state.atZoomEndCount,
      zoom:map.getZoom(),
      count:markerLayer.getLayers().length,
      search:S.search&&S.search.n
    };
  }""")
  assert search_flight=={'zoomends':1,'atZoomEndZoom':5,'atZoomEndCount':3,'zoom':5,'count':3,'search':'FixtureCrate'},search_flight
  assert page.evaluate('S.search.n')=='FixtureCrate'
  search=page.evaluate("""() => {const before=markerLayer.getLayers(), values=before.map(x=>[x.getLatLng().lat,x.getLatLng().lng]);map.setZoom(4,{animate:false});const after=markerLayer.getLayers();return after.length===3&&after.every((x,i)=>x===before[i]&&x.options.radius===4.2&&x.options.fillColor==='#58b0ff'&&JSON.stringify([x.getLatLng().lat,x.getLatLng().lng])===JSON.stringify(values[i]));}""");assert search
  page.locator('#tierFilter input[data-bit="1"]').uncheck();assert page.evaluate('markerLayer.getLayers().length')==0;assert page.locator('#msg').is_visible()
  page.locator('#tierFilter input[data-bit="1"]').check();assert page.evaluate('markerLayer.getLayers().length')==3;assert not page.locator('#msg').is_visible()
  page.locator('#usageFilter').select_option('1');assert page.evaluate('markerLayer.getLayers().length')==0;assert page.locator('#msg').is_visible()
  page.locator('#usageFilter').select_option('-1');assert page.evaluate('markerLayer.getLayers().length')==3;assert not page.locator('#msg').is_visible()
  page.locator('#clearsearch').click();assert page.evaluate('markerLayer.getLayers().length')==0
  page.evaluate('() => {map.setZoom(5,{animate:false});}');assert page.evaluate('markerLayer.getLayers().length')==100
  page.locator('#lbuild').uncheck();assert page.evaluate('markerLayer.getLayers().length')==0;page.evaluate('() => {map.setZoom(6,{animate:false});}');assert page.evaluate('markerLayer.getLayers().length')==0;page.locator('#lbuild').check();assert page.evaluate('markerLayer.getLayers().length')==100
  # Actual search/clear listeners run synchronously while flyTo is pending from zoom 4 -> 5; verify real zoomend settles idle zoom 5 with 100 markers.
  page.evaluate("() => {map.stop(); map.setZoom(4,{animate:false});}")
  assert page.evaluate('map.getZoom()===4 && S.search===null && markerLayer.getLayers().length===0')
  page.locator('#q').fill('FixtureCrate')
  flight_start=page.evaluate("""() => {
    const item=document.querySelector('#sugg li[data-n="FixtureCrate"]');
    if(!item) throw Error('missing FixtureCrate suggestion');
    const state={zoomends:0,atZoomEndZoom:null,atZoomEndCount:null};
    state.handler=()=>{state.zoomends+=1;state.atZoomEndZoom=map.getZoom();state.atZoomEndCount=markerLayer.getLayers().length;};
    map.on('zoomend',state.handler);
    window.__clearFlight=state;
    item.click();
    const duringSearchCount=markerLayer.getLayers().length;
    const duringSearchZoomends=state.zoomends;
    document.getElementById('clearsearch').click();
    return {
      duringSearchCount,
      duringSearchZoomends,
      afterClearSearch:S.search,
      afterClearCount:markerLayer.getLayers().length,
      afterClearZoom:map.getZoom(),
      afterClearZoomends:state.zoomends
    };
  }""")
  assert flight_start['duringSearchCount']==3 and flight_start['duringSearchZoomends']==0,flight_start
  assert flight_start['afterClearSearch'] is None and flight_start['afterClearCount']==0 and flight_start['afterClearZoomends']==0 and flight_start['afterClearZoom']<5,flight_start
  page.wait_for_function("window.__clearFlight && window.__clearFlight.zoomends>0 && map.getZoom()===5 && markerLayer.getLayers().length===100 && S.search===null",timeout=5000)
  flight_end=page.evaluate("""() => {
    const state=window.__clearFlight;
    map.off('zoomend',state.handler);
    delete window.__clearFlight;
    return {
      zoomends:state.zoomends,
      atZoomEndZoom:state.atZoomEndZoom,
      atZoomEndCount:state.atZoomEndCount,
      zoom:map.getZoom(),
      count:markerLayer.getLayers().length,
      search:S.search
    };
  }""")
  assert flight_end=={'zoomends':1,'atZoomEndZoom':5,'atZoomEndCount':100,'zoom':5,'count':100,'search':None},flight_end
  # Explicit data rebuild installs new instances even when semantic visibility mode does not change.
  page.evaluate('() => {map.setZoom(5,{animate:false});}');assert page.evaluate("""() => {const previous=markerLayer.getLayers();S.P[0]=[0,S.P[0][1]+10,S.P[0][2],1,0];rebuildMarkers();const updated=markerLayer.getLayers();map.setZoom(6,{animate:false});const after=markerLayer.getLayers();return previous.length===100&&updated.length===100&&after.length===100&&updated[0]!==previous[0]&&updated[0].getLatLng().equals(toLL(S.P[0][1],S.P[0][2]))&&after.every((x,i)=>x===updated[i]);}""")
  print(json.dumps({**result,'searchSame':search,'actualClick':True,'controls':True,'delayedLoad':True,'clearDuringFlight':True,'explicitData':True}));assert not errors,errors
 finally:browser.close()