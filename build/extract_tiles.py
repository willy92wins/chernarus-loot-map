#!/usr/bin/env python3
"""Extract iZurvive mbtiles -> tiles/{z}/{x}/{y}.webp (XYZ scheme).

Usage: python extract_tiles.py ChernarusPlus-Top.mbtiles tiles
"""
import os
import sqlite3
import sys


def main(mbtiles, outdir):
    con = sqlite3.connect(mbtiles)
    meta = dict(con.execute("select name, value from metadata where length(value) < 200"))
    print("metadata:", {k: meta.get(k) for k in ("name", "format", "minzoom", "maxzoom", "version")})
    rows = con.execute("select zoom_level, tile_column, tile_row, tile_data from tiles").fetchall()
    total = 0
    for z, x, row, data in rows:
        # iZurvive mbtiles store rows top-down already (metadata online_tiles_flip_y_axis=0): no TMS flip
        y = row
        d = os.path.join(outdir, str(z), str(x))
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, f"{y}.webp"), "wb") as fh:
            fh.write(data)
        total += len(data)
    print(f"tiles: {len(rows)}  bytes: {total/1e6:.1f} MB")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
