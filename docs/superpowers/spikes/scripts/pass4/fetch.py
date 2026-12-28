# SPDX-License-Identifier: MIT OR Apache-2.0
# PROVES: S18(c) flat-heavy corpus (2026-12-28-s18c-flat-heavy-corpus-measurement.md): picks CC0 / public-domain bitmap files from Wikimedia Commons per flat-heavy category, then downloads the picked list (standard-width thumbnails for files wider than 500 px, originals otherwise).
# INPUTS: `list CANDIDATES.json` (search only, no downloads) or `get CANDIDATES.json OUTDIR DROP.tsv` (OUTDIR starts new and empty and a rerun resumes from OUTDIR/../fetched.json; DROP.tsv = title<TAB>reason, the hand review of the listed titles). Network: Wikimedia Commons only.
# EFFECTS: `list` writes CANDIDATES.json; `get` writes images into OUTDIR and manifest.tsv in OUTDIR's parent. Run on the host with `python -I`, from outside OUTDIR. No docker.
# usage: python -I fetch.py list cand.json ; python -I fetch.py get cand.json OUTDIR drop.tsv
import sys, os, json, re, time, collections, urllib.request, urllib.parse, urllib.error

UA = {'User-Agent': 'image-measurement-script/1.0 (generic client)'}
API = 'https://commons.wikimedia.org/w/api.php'
PER_CAT = 16
PER_AUTHOR = 4  # per category, so one uploader's series cannot fill a category
CATS = {
    'caption_meme': ['meme caption', 'meme template text', 'internet meme text on colored background', 'keep calm and carry on poster',
                     'motivational quote plain background', 'quote image text solid background', 'demotivational poster', 'image macro'],
    'one_colour_logo': ['monochrome logo png', 'black logo white background', 'wordmark logo png', 'simple logo png',
                        'text logo transparent', 'minimalist logo'],
    'blank_editor_dialog': ['empty text editor screenshot', 'screenshot dialog box', 'screenshot error message dialog',
                            'screenshot blank document editor', 'screenshot Notepad', 'screenshot save as dialog',
                            'screenshot calculator window', 'screenshot confirmation dialog',
                            'screenshot preferences window', 'screenshot installer wizard', 'screenshot terminal emulator window'],
    'mostly_blank_screenshot': ['screenshot blank page browser', 'screenshot empty window', 'screenshot empty desktop',
                                'screenshot 404 error page', 'screenshot login page', 'screenshot search engine start page',
                                'screenshot loading screen', 'screenshot new tab page'],
    'dark_mode_ui': ['screenshot dark mode', 'screenshot dark theme', 'screenshot night mode app', 'screenshot Wikipedia dark mode',
                     'screenshot GNOME dark style', 'screenshot Breeze Dark',
                     'dark mode', 'dark theme interface', 'screenshot dark background', 'screenshot Android dark', 'screenshot dark editor',
                     'screenshot KDE dark', 'screenshot Firefox dark', 'screenshot black background interface', 'OLED black theme screenshot'],
    'tiny_avatar_icon': ['avatar icon png', 'user icon png', 'favicon', '32px icon png', 'default profile icon', 'emoticon icon png',
                         'toolbar icon png'],
    'flat_art': ['flat design illustration', 'flat art vector illustration png', 'minimalist poster flat colors', 'pictogram png',
                 'clip art flat color', 'silhouette icon illustration', 'colour field geometric shapes', 'traffic sign png'],
}
# title exclusions: identifiable people, sexual content, children, personal records
BAD = [('people', re.compile(r'portrait|selfie|\bface|woman|\bwomen|\bman\b|\bmen\b|\bperson|people|\bfamily|president|minister|wedding|\bmr\.?\b|\bmrs\b|\bdr\.? ', re.I)),
       ('sexual', re.compile(r'nude|\bsex|porn|erotic|naked|bikini|fetish|\bgore\b|corpse', re.I)),
       ('children', re.compile(r'child|\bboys?\b|\bgirls?\b|baby|\bkids?\b|school|infant|teen', re.I)),
       ('personal records', re.compile(r'passport|identity card|\bid card|certificate|birth|death|marriage|census|medical|patient|payslip|invoice|driver.?s licen[cs]e|obituar|\bgrave', re.I))]
OKLIC = re.compile(r'^(CC0|Public domain|PD)\b', re.I)
EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp'}


def get(u):
    for i in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read()
        except urllib.error.HTTPError as e:
            err = e
            ra = e.headers.get('Retry-After', '')
            print('429/HTTP', e.code, 'retry-after', ra, flush=True)
            time.sleep(min(int(ra), 610) if ra.isdigit() else 10 * (i + 1))
        except Exception as e:
            err = e
            time.sleep(5 * (i + 1))
    raise err


def clean(s):
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', s)).strip()[:80]


def listing(out):
    seen, picked, excluded = set(), [], []
    for cat, qs in CATS.items():
        per_q, per_au = [], collections.Counter()
        for q in qs:
            p = {'action': 'query', 'format': 'json', 'generator': 'search', 'gsrsearch': f'{q} filetype:bitmap',
                 'gsrnamespace': '6', 'gsrlimit': '50', 'prop': 'imageinfo', 'iiprop': 'url|size|mime|extmetadata'}
            d = json.loads(get(API + '?' + urllib.parse.urlencode(p)))
            per_q.append(sorted(d.get('query', {}).get('pages', {}).values(), key=lambda x: x.get('index', 0)))
            time.sleep(1)
        got = 0
        # round-robin over the queries so one query cannot fill the category
        for rank in range(50):
            for pages in per_q:
                if got >= PER_CAT or rank >= len(pages):
                    continue
                pg = pages[rank]
                ii = pg.get('imageinfo', [{}])[0]
                t, mime = pg['title'], ii.get('mime', '')
                if t in seen or mime not in EXT or ii.get('size', 0) > 3_000_000:
                    continue
                em = ii.get('extmetadata', {})
                lic = clean(em.get('LicenseShortName', {}).get('value', ''))
                if not OKLIC.match(lic):
                    continue
                why = next((n for n, r in BAD if r.search(t)), None)
                if why:
                    seen.add(t)
                    excluded.append({'title': t, 'category': cat, 'reason': why + ' (title pattern)'})
                    continue
                au = clean(em.get('Artist', {}).get('value', '?')) or '?'
                if au != '?' and not au.startswith('Unknown') and per_au[au] >= PER_AUTHOR:
                    continue
                per_au[au] += 1
                seen.add(t)
                got += 1
                picked.append({'title': t, 'category': cat, 'licence': lic, 'author': au, 'url': ii['descriptionurl'],
                               'src': ii['url'], 'mime': mime, 'size': ii['size'], 'w': ii['width'], 'h': ii['height']})
        print(cat, got, flush=True)
    json.dump({'picked': picked, 'excluded': excluded}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


STEPS = (500, 960, 1280, 1920)  # standard Commons thumbnail widths


def thumb_url(c):
    """Commons refuses bulk original downloads from a generic client (HTTP 429, "use thumbnail images"), so a file wider than
    the smallest step is taken as the largest standard thumbnail narrower than itself (capped at 1920). Narrower files have
    no thumbnail and are taken as originals."""
    step = max((s for s in STEPS if s < c['w']), default=None)
    if step is None:
        return c['src'], 'original'
    p = {'action': 'query', 'format': 'json', 'titles': c['title'], 'prop': 'imageinfo', 'iiprop': 'url', 'iiurlwidth': str(step)}
    d = json.loads(get(API + '?' + urllib.parse.urlencode(p)))
    ii = next(iter(d['query']['pages'].values()))['imageinfo'][0]
    return ii['thumburl'], f'thumbnail {step}px'


def download(cand, outdir, dropfile):
    d = json.load(open(cand, encoding='utf-8'))
    drop = dict(l.split('\t', 1) for l in open(dropfile, encoding='utf-8').read().splitlines() if l)
    unknown = set(drop) - {c['title'] for c in d['picked']}
    assert not unknown, unknown
    state = os.path.join(outdir, '..', 'fetched.json')
    done = json.load(open(state, encoding='utf-8')) if os.path.exists(state) else {}
    idx = collections.Counter()
    todo = []
    for c in d['picked']:
        if c['title'] not in drop:
            c['file'] = f"{c['category']}_{idx[c['category']]:02d}.{EXT[c['mime']]}"
            idx[c['category']] += 1
            todo.append(c)
    # thumbnails first: they are not throttled like originals
    for c in sorted(todo, key=lambda c: c['w'] <= STEPS[0]):
        if c['title'] in done:
            continue
        try:
            url, via = thumb_url(c)
            data = get(url)
        except Exception as e:
            print('DOWNLOADFAIL', c['category'], c['title'], e, flush=True)
            continue
        open(os.path.join(outdir, c['file']), 'wb').write(data)
        done[c['title']] = via
        json.dump(done, open(state, 'w', encoding='utf-8'), ensure_ascii=False)
        print('ok', len(done), len(todo), c['file'], via, flush=True)
        time.sleep(3)
    with open(os.path.join(outdir, '..', 'manifest.tsv'), 'w', encoding='utf-8', newline='\n') as m:
        m.write('file\tcategory\tlicence\tauthor\turl\ttitle\tfetched\n')
        for c in todo:
            if c['title'] in done:
                m.write(f"{c['file']}\t{c['category']}\t{c['licence']}\t{c['author']}\t{c['url']}\t{c['title']}\t{done[c['title']]}\n")
    print('downloaded', len(done), 'of', len(todo))


if sys.argv[1] == 'list':
    listing(sys.argv[2])
else:
    download(sys.argv[2], sys.argv[3], sys.argv[4])
