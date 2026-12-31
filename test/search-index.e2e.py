"""Synthetic local Chromium autocomplete parity and reuse; no external data."""
import os
from pathlib import Path
import random
import sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
APP = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "app.js"
items = [{"n": ("Crate" if i % 3 == 0 else "Box" if i % 3 == 1 else "Shelf") + str(i),
          "nom": 0 if i % 17 == 0 else 1, "x": 16 if i % 19 == 0 else 1 if i % 23 == 0 else 0,
          "c": i % 2, "u": 0, "v": 0, "min": 1, "r": 0} for i in range(5000)]
items += [{"n": n, "nom": nom, "x": x, "c": c, "u": 0, "v": 0, "min": 1, "r": 0}
          for n, nom, x, c in [("Crate", 0, 0, 0), ("CRATE", 1, 0, 1), ("crate", 1, 0, 0),
                              ("CrateÅ", 1, 0, 0), ("CrateA", 1, 0, 0), ("Cratea", 1, 0, 1),
                              ("BloodBagEmpty", 1, 0, 0), ("BloodA", 1, 0, 0), ("ABlood", 1, 0, 0)]]
random.Random(13).shuffle(items)
meta = {"usages": [], "values": [], "cats": ["First", "Second"], "game": "test", "ce_date": "test",
        "ce_commit": "abc", "tiles": "test", "stats": {"placements": 0, "items": len(items)}}
responses = {"/data/meta.json": meta, "/data/items.json": items, "/data/groups.json": [], "/data/placements.json": []}
assets = {"/": ROOT / "index.html", "/app.js": APP, "/style.css": ROOT / "style.css",
          "/vendor/leaflet.js": ROOT / "vendor/leaflet.js", "/vendor/leaflet.css": ROOT / "vendor/leaflet.css"}
types = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"}

def route(request):
    p = urlparse(request.request.url)
    if p.hostname != "dot-map.test":
        request.abort()
    elif p.path in responses:
        request.fulfill(json=responses[p.path])
    elif p.path == "/data/tiers.bin":
        request.fulfill(body=bytes(1024 * 1024), content_type="application/octet-stream")
    elif p.path in assets:
        f = assets[p.path]
        request.fulfill(body=f.read_bytes(), content_type=types[f.suffix])
    else:
        request.fulfill(status=404, body="")

with sync_playwright() as pw:
    options = {"headless": True, "args": ["--disable-gpu"]}
    if os.environ.get("DOT_MAP_CHROMIUM_PATH"):
        options["executable_path"] = os.environ["DOT_MAP_CHROMIUM_PATH"]
    b = pw.chromium.launch(**options)
    try:
        page = b.new_page(viewport={"width": 1000, "height": 700})
        page.route("**/*", route)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://dot-map.test/")
        page.wait_for_function("document.getElementById('ver').textContent.includes('CE test')")
        result = page.evaluate("""() => {
          const lower = String.prototype.toLowerCase;
          const compare = String.prototype.localeCompare;
          function expected(value) {
            const q = lower.call(value.trim());
            if (!q) return [];
            const alias = Object.prototype.hasOwnProperty.call(ALIASES, q) && typeof ALIASES[q] === 'string' ? lower.call(ALIASES[q]) : '';
            const seen = new Set(), hits = [];
            for (const it of S.items) {
              if (it.x === 16 || it.nom <= 0 || it.x & 1) continue;
              const nm = lower.call(it.n);
              const score = nm === q || (alias && nm === alias) ? 1 : nm.startsWith(q) ? 2 : nm.includes(q) ? 3 : 0;
              if (!score || seen.has(nm)) continue;
              seen.add(nm); hits.push([score, it]);
            }
            hits.sort((a,b) => a[0]-b[0] || compare.call(a[1].n,b[1].n));
            return hits.slice(0,14).map(([,it]) => [it.n, S.meta.cats[it.c] || '']);
          }
          const queries = ['crate','  CrAtE  ','box2','shelf','A','blood','constructor','__proto__','unknown',''];
          function query(q) {
            document.getElementById('q').value = q; onQuery();
            return [...document.querySelectorAll('#sugg li')].map(li=>[li.dataset.n,li.querySelector('small').textContent]);
          }
          function check(q) {
            const actual=query(q), want=expected(q);
            if (JSON.stringify(actual)!==JSON.stringify(want)) throw Error('parity: '+q+' '+JSON.stringify({actual,want}));
            const status=document.getElementById('sugg-status').textContent;
            if (status!==(q.trim() && !want.length?'Sin resultados':'')) throw Error('status: '+q);
          }
          for (const q of queries) check(q);
          let lowerCalls=0, compareCalls=0;
          try {
            String.prototype.toLowerCase=function(...args){lowerCalls++;return lower.apply(this,args)};
            String.prototype.localeCompare=function(...args){compareCalls++;return compare.apply(this,args)};
            for(let i=0;i<15;i++)for(const q of queries)query(q);
          } finally {String.prototype.toLowerCase=lower;String.prototype.localeCompare=compare;}
          const before=S.items;
          S.items=[{...before[0],n:'NewCrateX',nom:1,x:0}, ...before.slice(0,7)];
          for(const q of ['crate','newcrate','box','unknown'])check(q);
          S.items=before;check('crate');
          for (let i=0;i<300;i++) {
            check('unique-missing-'+i);
            if (typeof sugAutoCache !== 'undefined' && sugAutoCache.results.size > 256) throw Error('unbounded cache');
          }
          for(const q of queries) check(q);
          for (let i=0;i<4;i++) {
            const long='a'.repeat(4096+i);check(long);
            if (typeof sugAutoCache !== 'undefined' && sugAutoCache.results.has(long)) throw Error('oversize query retained');
          }
          return {lowerCalls,compareCalls};
        }""")
        assert not errors, errors
        assert result["lowerCalls"] < 3000, result
        print("Search index parity/reuse passed:", result)
    finally:
        b.close()
