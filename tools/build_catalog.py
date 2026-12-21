#!/usr/bin/env python3
"""Build the online shop's catalogue from the clean product list (junior_pos).

Reads a junior_pos SQL dump (phpMyAdmin or mysqldump) and the catalogue photos, and writes:
  assets/data/catalog.json   departments, sub-departments and products with their sizes/brands and prices
  images/catalog/<id>.webp   one web-sized photo per product or department (600 px, about 30 KB)

Only live products are listed (deleted ones, and anything under a deleted folder or "Unidentified",
are left out). Nothing is written back to the database; it is read-only.

    python3 tools/build_catalog.py <junior_pos.sql> <path to new_junior_plumbers/v/images>

Run it again whenever the catalogue changes, then deploy the site. Needs cwebp.
"""
import hashlib, json, os, re, subprocess, sys, datetime
from collections import defaultdict

if len(sys.argv) != 3:
    sys.exit(__doc__)
DUMP, IMAGES = sys.argv[1], sys.argv[2].rstrip("/")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_JSON = os.path.join(ROOT, "assets", "data", "catalog.json")
OUT_IMG = os.path.join(ROOT, "images", "catalog")
WIDTH, QUALITY = 600, 78
SKIP_DEPTS = {"Unidentified"}

sql = open(DUMP, encoding="utf8").read()
unq = lambda s: s.replace("\\'", "'").replace('\\"', '"').replace("\\\\", "\\")

# ---- catalogue tree: (catalog, name, parent, deleted)
cat = {}
for m in re.finditer(r"^\((\d+), '((?:[^'\\]|\\.)*)', (NULL|\d+), ([01])\)[,;]$", sql, re.M):
    cat[int(m[1])] = {"name": unq(m[2]), "parent": None if m[3] == "NULL" else int(m[3]), "deleted": m[4] == "1"}
children = defaultdict(list)
for k, c in cat.items():
    if c["parent"] is not None:
        children[c["parent"]].append(k)

def chain(c):
    out, seen = [], set()
    while c is not None and c in cat and c not in seen:
        seen.add(c); out.append(c); c = cat[c]["parent"]
    return out[::-1]

# ---- products: (product, catalog, name, sale_price, buy_price, unit, deleted, image)
rows = re.findall(r"^\((\d+), (\d+), '((?:[^'\\]|\\.)*)', ([^,]+), ([^,]+), (\d+), ([01]), (NULL|'(?:[^'\\]|\\.)*')\)[,;]$", sql, re.M)
if not rows:
    sys.exit("No product rows found: is this a junior_pos dump?")

def photo_file(path):
    """The dump may still say products/<id>/studio.jpg; the files were renamed (names.json maps them)."""
    if not path:
        return None
    folder = os.path.join(IMAGES, os.path.dirname(path))
    name = os.path.basename(path)
    if os.path.isfile(os.path.join(folder, name)):
        return os.path.join(folder, name)
    try:
        renamed = json.load(open(os.path.join(folder, "names.json"))).get(name)
        if renamed and os.path.isfile(os.path.join(folder, renamed)):
            return os.path.join(folder, renamed)
    except (OSError, ValueError):
        pass
    for f in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if f.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
            return os.path.join(folder, f)
    return None

def folder_photo(catalog_id):
    folder = os.path.join(IMAGES, "folders", str(catalog_id))
    if not os.path.isdir(folder):
        return None
    for f in sorted(os.listdir(folder)):
        if f.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
            return os.path.join(folder, f)
    return None

os.makedirs(OUT_IMG, exist_ok=True)
made = set()
same_photo = {}   # md5 of a source photo -> the web file already made from it
def web_photo(src, key):
    """Write images/catalog/<key>.webp once (skipped when it is already newer than its source).
    Sizes that share an identical photo share one web file, so a product page shows it once."""
    if not src:
        return None
    digest = hashlib.md5(open(src, "rb").read()).hexdigest()
    if digest in same_photo:
        return same_photo[digest]
    out = os.path.join(OUT_IMG, key + ".webp")
    if not (os.path.isfile(out) and os.path.getmtime(out) >= os.path.getmtime(src)):
        r = subprocess.run(["cwebp", "-quiet", "-q", str(QUALITY), "-resize", str(WIDTH), "0", "-metadata", "none", src, "-o", out])
        if r.returncode != 0 or not os.path.isfile(out):
            print("  could not convert", src, file=sys.stderr)
            return None
    made.add(key + ".webp")
    same_photo[digest] = key + ".webp"
    return key + ".webp"

def size_key(label):
    """Sort sizes naturally: 20 MM before 110 MM, 1/2" before 1-1/4"."""
    m = re.search(r"(\d+)(?:-(\d+)/(\d+)|/(\d+))?", label)
    if not m:
        return (1, 0, label)
    whole = float(m[1])
    if m[2]:
        whole += float(m[2]) / float(m[3])
    elif m[4]:
        whole = whole / float(m[4])
    return (0, whole, label)

groups = {}
skipped = 0
for pid, cid, name, sale, _buy, _unit, deleted, image in rows:
    pid, cid = int(pid), int(cid)
    if deleted == "1" or cid not in cat:
        skipped += 1; continue
    ch = chain(cid)
    if any(cat[c]["deleted"] for c in ch) or cat[ch[0]]["name"] in SKIP_DEPTS:
        skipped += 1; continue
    name = unq(name).strip()
    # A product's group is its folder when that folder is a lowest folder (e.g. PPR F ELBOW);
    # products hanging from a wider folder stand on their own.
    leaf = not children.get(cid)
    gkey = cid if leaf else -pid
    g = groups.setdefault(gkey, {"cat": cid, "leaf": leaf, "chain": ch, "items": []})
    price = None if sale.strip() == "NULL" else float(sale)
    if price is not None and price <= 0:
        price = None                      # never show a 0 price
    g["items"].append({"id": pid, "name": name, "price": price, "src": photo_file(None if image == "NULL" else unq(image.strip("'")))})

depts, subs = {}, {}
out_groups = []
for gkey, g in groups.items():
    ch = g["chain"]
    d, s = ch[0], (ch[1] if len(ch) > 1 else ch[0])
    gname = cat[g["cat"]]["name"]
    variants = []
    for it in g["items"]:
        label = it["name"]
        if g["leaf"] and len(g["items"]) > 1 and label.upper().startswith(gname.upper()):
            label = label[len(gname):].strip(" -,") or "Standard"
        variants.append([it["id"], label, it["price"], web_photo(it["src"], str(it["id"]))])
    variants.sort(key=lambda v: size_key(v[1]))
    title = gname if (g["leaf"] and len(variants) > 1) else g["items"][0]["name"]
    prices = [v[2] for v in variants if v[2] is not None]
    photo = next((v[3] for v in variants if v[3]), None)
    out_groups.append({
        "id": gkey, "t": title, "d": d, "s": s,
        "path": [cat[c]["name"] for c in ch[1:-1]] if g["leaf"] else [cat[c]["name"] for c in ch[1:]],
        "v": variants, "lo": min(prices) if prices else None, "hi": max(prices) if prices else None, "p": photo,
    })
    for key, store in ((d, depts), (s, subs)):
        e = store.setdefault(key, {"id": key, "name": cat[key]["name"], "n": 0, "priced": 0})
        e["n"] += 1
        e["priced"] += 1 if prices else 0
        if store is subs:
            e["d"] = d

# Department and sub-department pictures: the folder's own photo, else the first product photo in it.
for store in (depts, subs):
    for key, e in store.items():
        e["p"] = web_photo(folder_photo(key), "f" + str(key))
        if not e["p"]:
            e["p"] = next((g["p"] for g in out_groups if (g["d"] if store is depts else g["s"]) == key and g["p"] and g["lo"] is not None), None) \
                  or next((g["p"] for g in out_groups if (g["d"] if store is depts else g["s"]) == key and g["p"]), None)

def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower().replace("&", "and")).strip("-")

dept_list = sorted(depts.values(), key=lambda e: -e["n"])
for e in dept_list:
    e["slug"] = slug(e["name"])
    e["subs"] = sorted(({"id": x["id"], "name": x["name"], "n": x["n"], "p": x["p"], "slug": slug(x["name"])}
                        for x in subs.values() if x["d"] == e["id"] and x["id"] != e["id"]), key=lambda x: -x["n"])

# Best-shown first: photo and price, then price, then photo, then the rest; then by name.
out_groups.sort(key=lambda g: (-(bool(g["p"]) + 2 * (g["lo"] is not None)), g["t"]))
data = {
    "built": datetime.date.today().isoformat(),
    "source": os.path.basename(DUMP),
    "depts": [{k: e[k] for k in ("id", "name", "slug", "n", "priced", "p", "subs")} for e in dept_list],
    "groups": out_groups,
    "offers": [],      # filled from the new POS once offers exist there (owner-only)
}
os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
with open(OUT_JSON, "w") as f:
    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))

# Remove photos of products that are no longer listed.
stale = [f for f in os.listdir(OUT_IMG) if f.endswith(".webp") and f not in made]
for f in stale:
    os.remove(os.path.join(OUT_IMG, f))

nv = sum(len(g["v"]) for g in out_groups)
print(f"{len(out_groups)} products ({nv} sizes/brands) in {len(dept_list)} departments; "
      f"{sum(1 for g in out_groups if g['lo'] is not None)} priced, {sum(1 for g in out_groups if g['p'])} with a photo; "
      f"{skipped} skipped; {len(made)} photos; {len(stale)} old photos removed")
print("wrote", OUT_JSON, f"({os.path.getsize(OUT_JSON) // 1024} KB)")
