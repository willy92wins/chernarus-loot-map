# Chernarus Loot Map

Web estática (sin backend) con el mapa de Chernarus y los tiers de loot reales del Central Economy:
mapa de niveles, 11.679 edificios con su nivel y usos, ficha por edificio y buscador de objetos («¿dónde puede salir la M4A1?»).

## Datos

- Misión: `dayzOffline.chernarusplus` del repo oficial
  [BohemiaInteractive/DayZ-Central-Economy](https://github.com/BohemiaInteractive/DayZ-Central-Economy),
  commit `c20a6ac521ced0e8be437a66a468c59e707a5778` (30 nov 2026, DayZ 1.30).
  Ficheros: `db/types.xml` (2.389 objetos), `mapgroupproto.xml` (436 grupos, 815 contenedores con loot),
  `mapgrouppos.xml` (11.679 colocaciones), `cfglimitsdefinition.xml`, `areaflags.map` (tiers + usos por celda 4096×4096).
- Tiles topográficos: iZurvive `ChernarusPlus-Top` 1.30.6 (mbtiles → `tiles/{z}/{x}/{y}.webp`). Créditos a iZurvive / Bohemia Interactive.

### Cómo se lee `areaflags.map`

- Cabecera: 5 uint32 `W, H, worldX, worldZ, usageBits` (4096, 4096, 15360, 15360, 32).
- Usos: rejilla de `W*H` uint32 little-endian desde el byte 20 (bit k = k-ésimo `usage` de `cfglimitsdefinition.xml`).
- En `20 + 4*N`: uint32 con los bits de valor (8). Niveles en `24 + 4*N`, un byte por celda, con los bytes de cada
  bloque de cuatro invertidos: `nivel(i) = raw[24 + 4*N + (i ^ 3)]`.
- Bits de nivel: `1=Tier1, 2=Tier2, 4=Tier3, 8=Tier4, 16=Unique`.
- Verificado contra las 22 capas TGA del proyecto CE oficial: 0 discrepancias en 16.777.216 celdas.

### Regla de elegibilidad (orientativa)

Un objeto puede salir en un contenedor de un edificio si:
`category` del objeto ∈ categorías del contenedor, su `usage` cruza con los usos del edificio **o de la zona**
(`areaflags.map`), su `value` tiene algún bit en común con el nivel de la celda (si no tiene `value`, cualquier nivel),
y la etiqueta `floor/shelves/ground` coincide solo si los dos lados declaran etiquetas.

No es una probabilidad: el CE real tiene restock, topes `lootmax`, eventos dinámicos y `cfgspawnabletypes.xml`.
Quedan fuera del índice ordinario `nominal=0`, `crafted=1`, `deloot=1` y `lootdispatch`
(los 15 objetos con `nominal>0` y sin `usage` se marcan como «ubicación sin confirmar»).

## Rebuild

```bash
# 1) datos (necesita la carpeta de misión con db/types.xml, mapgroupproto.xml, mapgrouppos.xml,
#    cfglimitsdefinition.xml y areaflags.map) y Pillow + numpy
python build/build_data.py ruta/a/dayzOffline.chernarusplus data

# 2) tiles (opcional; ya están en el repo)
curl -LO https://assets.izurvive.com/maps/ChernarusPlus-Top.mbtiles
python build/extract_tiles.py ChernarusPlus-Top.mbtiles tiles

# 3) servir en local
python -m http.server 8791
```

## Estructura

- `index.html`, `app.js`, `style.css` — app (Leaflet 1.9.4 vendorizado, ES modules no; script clásico).
- `data/meta.json`, `data/items.json`, `data/groups.json`, `data/placements.json`, `data/tiers.png` (overlay 2048 px), `data/tiers.bin` (rejilla 1024×1024 de niveles para consultar un punto).
- `build/build_data.py`, `build/extract_tiles.py` — pipeline reproducible.
- `tiles/{z}/{x}/{y}.webp` — 5.461 tiles (zooms 0-6).

## Proyección a los tiles de iZurvive

El mapa ocupa el `0.9644165039` del cuadrado de tiles, anclado al suroeste:
`u = c*x/15360` (izquierda→derecha) y `v = 1 - c*z/15360` (desde arriba). La app usa CRS.Simple con unidades de 256 px y
`lat = 256*(1 - c*z/15360)`, `lng = 256*c*x/15360`. Ese factor **no** se aplica al leer `areaflags.map`.

## Notas

- Licencia de los tiles: iZurvive / Bohemia Interactive. Para uso comunitario es lo habitual; dar crédito.
- Snapshot de datos: CE 1.30 (30-11-2026). Si se actualiza la misión, re-ejecutar `build_data.py` y subir `data/`.
