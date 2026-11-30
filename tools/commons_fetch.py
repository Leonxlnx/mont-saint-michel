# usage: python -I tools/commons_fetch.py <outdir> <max_per_query> "query1" "query2" ...
import json, os, sys, time, urllib.parse, urllib.request
UA = {"User-Agent": "cook-reference-fetch/1.0 (local research script)"}
out = sys.argv[1]; per = int(sys.argv[2]); queries = sys.argv[3:]
os.makedirs(out, exist_ok=True)
index_path = os.path.join(out, "index.json")
index = json.load(open(index_path)) if os.path.exists(index_path) else {}
def get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()
for q in queries:
    params = {"action": "query", "format": "json", "generator": "search", "gsrsearch": q + " filetype:bitmap",
              "gsrnamespace": "6", "gsrlimit": str(per), "prop": "imageinfo", "iiprop": "url|size|extmetadata",
              "iiurlwidth": "1600"}
    data = json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params)))
    pages = sorted(data.get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
    for p in pages:
        ii = p.get("imageinfo", [{}])[0]
        if ii.get("width", 0) < 1200: continue
        title = p["title"]
        if title in [v["title"] for v in index.values()]: continue
        n = len(index) + 1
        name = f"w{n:03d}.jpg"
        try:
            blob = get(ii["thumburl"])
        except Exception as e:
            print("fail", title, e); continue
        open(os.path.join(out, name), "wb").write(blob)
        md = ii.get("extmetadata", {})
        index[name] = {"title": title, "query": q, "url": ii.get("descriptionurl"),
                       "license": md.get("LicenseShortName", {}).get("value"),
                       "artist": md.get("Artist", {}).get("value", "")[:200]}
        print(name, title[:90])
        time.sleep(0.4)
    json.dump(index, open(index_path, "w"), indent=1)
print("total", len(index))
