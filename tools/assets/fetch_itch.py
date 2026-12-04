#!/usr/bin/env python3
"""Download a free itch.io pack (e.g. Quaternius) through the public free-download flow (brief §8).
Usage: python3 tools/assets/fetch_itch.py https://quaternius.itch.io/downtown-city-megakit OUTDIR [--match zip-name-substring]
Writes every upload of the page (or the ones matching --match) into OUTDIR."""
import sys, re, json, os, argparse, http.cookiejar, urllib.request, urllib.parse
ap = argparse.ArgumentParser(); ap.add_argument('page'); ap.add_argument('out'); ap.add_argument('--match', default=''); a = ap.parse_args()
cj = http.cookiejar.CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj)); UA = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130 Safari/537.36'}
def req(url, data=None, hdr={}):
    r = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode() if data is not None else None, headers={**UA, **hdr}); return op.open(r, timeout=120)
page = req(a.page).read().decode('utf8', 'replace')
csrf = re.search(r'name="csrf_token" value="([^"]+)"', page) or re.search(r'csrf_token&quot;:&quot;([^&]+)', page) or re.search(r'"csrf_token":"([^"]+)"', page)
csrf = csrf.group(1)
dl = json.loads(req(a.page.rstrip('/') + '/download_url', {'csrf_token': csrf}, {'X-Requested-With': 'XMLHttpRequest', 'Referer': a.page}).read())
url = dl['url']; dpage = req(url, hdr={'Referer': a.page}).read().decode('utf8', 'replace')
ids = re.findall(r'data-upload_id="(\d+)"', dpage); names = re.findall(r'class="upload_name"[^>]*>\s*<strong[^>]*title="([^"]+)"', dpage)
csrf2 = (re.search(r'name="csrf_token" value="([^"]+)"', dpage) or re.search(r'"csrf_token":"([^"]+)"', dpage)); csrf2 = csrf2.group(1) if csrf2 else csrf
os.makedirs(a.out, exist_ok=True)
print('uploads:', list(zip(ids, names)))
for i, uid in enumerate(ids):
    nm = names[i] if i < len(names) else uid
    if a.match and a.match.lower() not in nm.lower(): continue
    j = json.loads(req(a.page.rstrip('/') + '/file/' + uid + '?source=view_game&as_props=1&after_download_lightbox=true', {'csrf_token': csrf2}, {'X-Requested-With': 'XMLHttpRequest', 'Referer': url}).read())
    dst = os.path.join(a.out, nm); print('downloading', nm, flush=True)
    with req(j['url']) as r, open(dst, 'wb') as f:
        while True:
            b = r.read(1 << 20)
            if not b: break
            f.write(b)
    print('saved', dst, os.path.getsize(dst), flush=True)
