#!/usr/bin/env python3
"""Build loot data (items, groups, placements, tier overlay) from a DayZ mission.

Usage: python build_data.py <mission_dir> <out_dir>
Mission dir needs: db/types.xml, mapgroupproto.xml, mapgrouppos.xml,
cfglimitsdefinition.xml, areaflags.map.

areaflags.map layout (verified against the 22 official CETool TGA layers):
  0..19   header: 5 uint32 W, H, worldX, worldZ, usageBits (4096 4096 15360 15360 32)
  20..    usage grid: W*H uint32 little-endian (bit k = k-th usage flag)
  20+4N   uint32 valueBits (= 8)
  24+4N   value grid: W*H bytes, 4-byte blocks byte-reversed -> logical i = raw[i ^ 3]
"""
import datetime
import json
import struct
import sys
from pathlib import Path

import numpy as np
import xml.etree.ElementTree as ET
from PIL import Image

TIER_COLORS = {1: (228, 78, 58), 2: (240, 160, 48), 4: (250, 224, 64), 8: (90, 200, 96), 16: (150, 90, 220)}
TIER_NAMES = ["Tier1", "Tier2", "Tier3", "Tier4", "Unique"]


def load_areaflags(path):
    raw = np.fromfile(path, dtype=np.uint8)
    w, h, wx, wz, ubits = struct.unpack_from("<5I", raw, 0)
    n = w * h
    assert (w, h, wx, wz, ubits) == (4096, 4096, 15360, 15360, 32), (w, h, wx, wz, ubits)
    assert raw.size == 24 + 5 * n, raw.size
    assert struct.unpack_from("<I", raw, 20 + 4 * n)[0] == 8
    usage = np.frombuffer(raw, dtype="<u4", count=n, offset=20).reshape(h, w)
    value = raw[24 + 4 * n : 24 + 5 * n].reshape(-1, 4)[:, ::-1].reshape(h, w)
    return w, h, wx, wz, usage, value


def main(mission, outdir):
    m = Path(mission)
    out = Path(outdir)
    out.mkdir(parents=True, exist_ok=True)

    lim = ET.parse(m / "cfglimitsdefinition.xml").getroot()
    usages = [e.get("name") for e in lim.findall("usageflags/usage")]
    values = [e.get("name") for e in lim.findall("valueflags/value")]
    cats = [e.get("name") for e in lim.findall("categories/category")]
    tags = [e.get("name") for e in lim.findall("tags/tag")]
    assert values == TIER_NAMES, values

    def bit(table, name):
        if name not in table:
            table.append(name)
        return 1 << table.index(name)

    # ---- items
    items = []
    for t in ET.parse(m / "db/types.xml").getroot().findall("type"):
        name = t.get("name")
        nominal = int(t.findtext("nominal", "0"))
        minimum = int(t.findtext("min", "0"))
        restock = int(t.findtext("restock", "0"))
        fl = t.find("flags")
        crafted = int(fl.get("crafted", "0")) if fl is not None else 0
        deloot = int(fl.get("deloot", "0")) if fl is not None else 0
        cname = t.find("category")
        cname = cname.get("name") if cname is not None else ""
        umask = 0
        for u in t.findall("usage"):
            umask |= bit(usages, u.get("name"))
        vmask = 0
        for v in t.findall("value"):
            vmask |= bit(values, v.get("name"))
        tmask = 0
        for g in t.findall("tag"):
            tmask |= bit(tags, g.get("name"))
        exc = 0
        if nominal == 0:
            exc |= 1
        if crafted:
            exc |= 2
        if deloot:
            exc |= 4
        if cname == "lootdispatch":
            exc |= 8
        if umask == 0 and nominal > 0:
            exc |= 16
        items.append({
            "n": name, "c": cats.index(cname) if cname in cats else -1,
            "u": umask, "v": vmask, "t": tmask,
            "nom": nominal, "min": minimum, "r": restock, "x": exc,
        })

    # ---- groups
    proto = ET.parse(m / "mapgroupproto.xml").getroot()
    defaults = {}
    for d in proto.findall("defaults/default"):
        if d.get("lootmax") is not None:
            defaults[d.get("name")] = int(d.get("lootmax"))
    groups = []
    for g in proto.findall("group"):
        gname = g.get("name")
        gm = int(g.get("lootmax", defaults.get("group", 0)))
        gmask = 0
        for u in g.findall("usage"):
            gmask |= bit(usages, u.get("name"))
        gvmask = 0
        for v in g.findall("value"):
            gvmask |= bit(values, v.get("name"))
        conts = []
        for c in g.findall("container"):
            cm = int(c.get("lootmax", defaults.get("container", 0)))
            pts = len(c.findall("point"))
            if not (gm > 0 and cm > 0 and pts > 0):
                continue
            ccats = sorted({cats.index(x.get("name")) for x in c.findall("category") if x.get("name") in cats})
            ctags = sorted({tags.index(x.get("name")) for x in c.findall("tag") if x.get("name") in tags})
            cuse = 0
            for u in c.findall("usage"):
                cuse |= bit(usages, u.get("name"))
            conts.append({"n": c.get("name"), "m": cm, "c": ccats, "t": ctags, "u": cuse, "p": pts})
        groups.append({"n": gname, "m": gm, "u": gmask, "v": gvmask, "c": conts})

    gidx = {g["n"].casefold(): i for i, g in enumerate(groups)}

    # ---- areaflags
    W, H, WX, WZ, usage_grid, value_grid = load_areaflags(m / "areaflags.map")
    pos_root = ET.parse(m / "mapgrouppos.xml").getroot()
    placements = []
    no_proto = 0
    for p in pos_root.findall("group"):
        x, _, z = map(float, p.get("pos").split())
        gi = gidx.get(p.get("name").casefold())
        if gi is None:
            no_proto += 1
            gi = -1
        col = min(int(x * W / WX), W - 1)
        row = min(int(z * H / WZ), H - 1)
        placements.append([gi, round(x, 3), round(z, 3), int(value_grid[row, col]), int(usage_grid[row, col])])

    # ---- stats
    with_loot = sum(1 for pl in placements if pl[0] >= 0 and groups[pl[0]]["c"])
    contam = [pl for pl in placements if pl[4] & (1 << usages.index("ContaminatedArea"))]
    contam_w = [pl for pl in contam if pl[0] >= 0 and any(groups[pl[0]]["m"] > 0 and (cats.index("weapons") in c["c"]) for c in groups[pl[0]]["c"])]
    rify = sum(1 for pl in contam_w if pl[1] > WX / 2)
    stats = {
        "items": len(items),
        "items_indexed": sum(1 for it in items if it["x"] == 0),
        "groups": len(groups),
        "containers": sum(len(g["c"]) for g in groups),
        "placements": len(placements),
        "placements_with_loot": with_loot,
        "no_proto": no_proto,
        "contaminated": len(contam),
        "contaminated_with_weapons": len(contam_w),
        "rify": rify,
        "pavlovo": len(contam_w) - rify,
    }

    # ---- write data
    meta = {
        "built": datetime.date.today().isoformat(),
        "mission": "dayzOffline.chernarusplus",
        "ce_commit": "c20a6ac521ced0e8be437a66a468c59e707a5778",
        "ce_date": "2026-11-30",
        "game": "1.30",
        "tiles": "iZurvive ChernarusPlus-Top 1.30.6",
        "world": WX,
        "grid": W,
        "coverage": 0.9644165039,
        "usages": usages,
        "values": values,
        "cats": cats,
        "tags": tags,
        "stats": stats,
    }
    dump = lambda obj, name: (out / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    dump(meta, "meta.json")
    dump(items, "items.json")
    dump(groups, "groups.json")
    dump(placements, "placements.json")

    # ---- tier overlay PNG (2048, alpha)
    prio = np.zeros((H, W), np.uint8)
    for bitv in (1, 2, 4, 8):
        prio[(value_grid & bitv) != 0] = bitv
    prio[(value_grid & 16) != 0] = 16
    rgba = np.zeros((H, W, 4), np.uint8)
    for bitv, rgb in TIER_COLORS.items():
        msk = prio == bitv
        rgba[msk, 0], rgba[msk, 1], rgba[msk, 2], rgba[msk, 3] = rgb[0], rgb[1], rgb[2], 130
    img = Image.fromarray(np.flipud(rgba), "RGBA").resize((2048, 2048), Image.LANCZOS)
    img.save(out / "tiers.png", optimize=True)
    # 1024x1024 lookup grid (1 byte per cell, tier mask) for "what tier is at this point"
    (out / "tiers.bin").write_bytes(value_grid[2::4, 2::4].astype(np.uint8).tobytes())

    print(json.dumps(stats, indent=1))
    print("meta:", meta["built"], "| bytes items/groups/placements:",
          (out / "items.json").stat().st_size, (out / "groups.json").stat().st_size, (out / "placements.json").stat().st_size,
          "| tiers.png", (out / "tiers.png").stat().st_size)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "data")
