# SPDX-License-Identifier: MIT OR Apache-2.0
# PROVES: S18(c) flat-heavy corpus (2026-12-28-s18c-flat-heavy-corpus-measurement.md, Result and Manifest): computes the shares of quality <= 49 with Wilson 95% intervals, the per-category table and the manifest table.
# INPUTS: argv[1] = work directory holding manifest.tsv, measure.tsv and cand.json. Pure file processing.
# EFFECTS: prints markdown to stdout. No network, no docker.
# usage: python -I report.py WORKDIR
import sys, os, json, math, statistics, collections

sys.stdout.reconfigure(encoding='utf-8', newline='\n')
root = sys.argv[1]


def table(name, cols):
    rows = [l.split('\t') for l in open(os.path.join(root, name), encoding='utf-8').read().splitlines() if l]
    assert all(len(r) == cols for r in rows), name
    return rows


man = {r[0]: r for r in table('manifest.tsv', 7)[1:]}
orig = {c['title']: f"{c['w']}x{c['h']}" for c in json.load(open(os.path.join(root, 'cand.json'), encoding='utf-8'))['picked']}
meas = table('measure.tsv', 10)
assert sorted(man) == sorted(r[0] for r in meas), 'manifest and measure.tsv differ'
ok = [r for r in meas if r[7] == 'ok']
bad = [r for r in meas if r[7] != 'ok']


def wilson(k, n, z=1.96):
    p = k / n
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    a = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return max(0, (c - a) / d), min(1, (c + a) / d)


def row(name, rs):
    k = sum(int(r[5]) <= 49 for r in rs)
    lo, hi = wilson(k, len(rs))
    f = collections.Counter(r[1] for r in rs)
    print(f"| {name} | {len(rs)} | {k} | {100*k/len(rs):.1f}% | {100*lo:.1f}% to {100*hi:.1f}% | {min(int(r[5]) for r in rs)} "
          f"| {statistics.median(int(r[5]) for r in rs):.0f} | {statistics.median(float(r[6]) for r in rs):.2f} "
          f"| {sum(r[4] == '1' for r in rs)} | {', '.join(f'{a} {b}' for a, b in sorted(f.items()))} |")


print('| category | n | q <= 49 | share | Wilson 95% | min q | median q | median modal-colour share | native <= 512 | formats |')
print('|---|---|---|---|---|---|---|---|---|---|')
cats = collections.defaultdict(list)
for r in ok:
    cats[man[r[0]][1]].append(r)
for c, rs in sorted(cats.items()):
    row(c, rs)
row('**all**', ok)
print()
q = sorted(int(r[5]) for r in ok)
print('quality percentiles (p10 p25 p50 p75):', [q[int((len(q) - 1) * p)] for p in (.1, .25, .5, .75)], 'count at 100:', q.count(100))
for label, lo_, hi_ in (('modal share < 0.25', 0, .25), ('0.25 to < 0.50', .25, .5), ('0.50 to < 0.75', .5, .75), ('>= 0.75', .75, 1.01)):
    rs = [r for r in ok if lo_ <= float(r[6]) < hi_]
    k = sum(int(r[5]) <= 49 for r in rs)
    if rs:
        lo, hi = wilson(k, len(rs))
        print(f'| {label} | {len(rs)} | {k} | {100*k/len(rs):.1f}% | {100*lo:.1f}% to {100*hi:.1f}% |')
print()
for label, t in (('opaque', '0'), ('has transparency', '1')):
    rs = [r for r in ok if r[8] == t]
    k = sum(int(r[5]) <= 49 for r in rs)
    if rs:
        lo, hi = wilson(k, len(rs))
        extra = f"; flattened on white, q <= 49: {sum(int(r[9]) <= 49 for r in rs)}" if t == '1' else ''
        print(f'{label}: n {len(rs)}, q <= 49: {k} ({100*k/len(rs):.1f}%, Wilson {100*lo:.1f}% to {100*hi:.1f}%){extra}')
w = [int(r[9]) if r[8] == '1' else int(r[5]) for r in ok]
k = sum(x <= 49 for x in w)
lo, hi = wilson(k, len(w))
print(f'diagnostic, all files with transparency flattened on white: {k} of {len(w)} ({100*k/len(w):.1f}%, Wilson {100*lo:.1f}% to {100*hi:.1f}%)')
print('\n### Images at quality <= 49\n\n| file | title | q | size | transparent | q on white | modal share |\n|---|---|---|---|---|---|---|')
for r in sorted(ok, key=lambda r: (man[r[0]][1], r[0])):
    if int(r[5]) <= 49:
        print(f"| {r[0]} | {man[r[0]][5].removeprefix('File:')} | {r[5]} | {r[2]}x{r[3]} | {'yes' if r[8] == '1' else 'no'} | {r[9] or '-'} | {r[6]} |")
print('\nerrors:', len(bad))
for r in bad:
    print(f'- {r[0]} ({man[r[0]][5]}): {r[7]}')
print('\n```tsv')
print('file\ttitle\tlicence\tauthor\turl\tcategory\toriginal_wxh\tmeasured_wxh\tfetched\tformat\tpdq_quality\tnative_or_sampled\tmodal_colour_share\ttransparent\tquality_on_white')
for r in meas:
    _, cat, lic, au, url, title, via = man[r[0]]
    print('\t'.join([r[0], title.removeprefix('File:'), lic, au, url, cat, orig[title], f'{r[2]}x{r[3]}', via, r[1],
                     r[5] or r[7], 'native' if r[4] == '1' else 'sampled', r[6], {'1': 'yes', '0': 'no'}.get(r[8], '-'), r[9] or '-']))
print('```')
