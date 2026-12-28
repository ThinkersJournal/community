# SPDX-License-Identifier: MIT OR Apache-2.0
# PROVES: the S18(c) write-up's tables and manifest (2026-12-28-s18c-flat-heavy-corpus-measurement.md) come from report.py's output and drop.tsv; the narrative here is fixed text written after reading that output.
# INPUTS: argv[1] = report.py output, argv[2] = drop.tsv, argv[3] = the write-up to write, argv[4] = alpha.py output (alpha.tsv). Pure file processing.
# EFFECTS: overwrites argv[3]. No network, no docker.
import sys
report = open(sys.argv[1], encoding='utf-8').read().replace('\r\n', '\n')
tables, manifest = report.split('\n```tsv\n')
main_table = tables[:tables.index('\nquality percentiles')].rstrip()
low = tables[tables.index('### Images at quality <= 49'):tables.index('\nerrors:')].strip()
head = '''# S18(c): share of PDQ quality <= 49 on flat-heavy images (C8, second corpus)

**Date:** 2026-12-28. **Part of #114.** Follows `2026-10-08-c8-real-corpus-measurement.md`, whose corpus under-represented mostly-flat
images. Evidence for `../specs/2026-10-08-vps-image-service-design.md` section 7 item 9. Provider named only as HMS-A. No HMS-A call,
no database. The images are not committed.

## Result

**10 of 98 images have quality <= 49: 10.2%, Wilson 95% interval 5.6% to 17.8%.** This bounds THIS selection of public-domain files,
not user uploads.

**Nine of the ten are transparent PNGs.** The pipeline runs `-alpha off` (pass 1: it matches the reference, which ignores alpha).
Dropping alpha shows whatever colour is stored under the transparent pixels; dark ink over dark hidden pixels becomes an all-black or
nearly all-black frame.

| subset | n | quality <= 49 | share | Wilson 95% |
|---|---|---|---|---|
| opaque files | 59 | 1 | 1.7% | 0.3% to 9.0% |
| files with any non-opaque pixel | 39 | 9 | 23.1% | 12.6% to 38.3% |
| diagnostic only: all 98, transparent ones flattened on white first | 98 | 2 | 2.0% | 0.6% to 7.1% |

The flattened row is **not** the pipeline and is not a proposed fix: flattening departs from the reference (pass 1 measured d = 52 to
54 on transparent fixtures), and white ink on transparency would be lost on a white background instead. It only shows how much of the
failure count comes from the alpha rule acting on transparent logos and pictograms rather than from flat content.

### Per category

'''
method = '''

Quality distribution (n = 98): min 0, p10 28, p25 100, median 100; 82 of 98 are exactly 100. ImageMagick errors: 0.

"Modal-colour share" is the share of scan-frame pixels with the single most common RGB value: how flat the measured frame is. It
describes the corpus and selected nothing. By band: below 0.25, 1 of 5 fail; 0.25 to 0.50, 0 of 20; 0.50 to 0.75, 1 of 34; 0.75 and
above, 8 of 39 (20.5%, Wilson 10.8% to 35.5%). The median file's frame is 68% one colour, so a large flat area alone does not fail an
image that also has text or hard edges.

'''
rest = '''

The one opaque failure is a plain blue vertical gradient (a default icon background): featureless content.@@ALPHA@@

## Method

- **Build.** The pass-1 image no longer existed; `scripts/pass4/Dockerfile` rebuilds it as `tj18c-pdq:1` (id
  `sha256:0b40e1b662a2cf90d834894fea4f165cf159c2af828caf7f189015bde70180bd`, local only). Same base digest
  (`debian@sha256:a29215f6...`), same ImageMagick `7.1.1-43 Q16` (Debian `8:7.1.1.43+dfsg1-1+deb13u12`) and the same libjpeg,
  libwebp, libpng, lcms2, libtiff and libheif versions as the pass-1 table, taken from `snapshot.debian.org` (2026-10-08) because the
  current mirror has moved on. Same `facebook/ThreatExchange` commit `85978d7cabdf631c0e4be9cb2be2816b2b9a6911`, CImg 220 from that
  tree, `scripts/pass1/pdqtool.cpp` unchanged. g++ is Debian `4:14.2.0-1` (compiler 14.2.0-19). **Not known:** the original build
  command was not recorded, so compiler flags beyond `-O3` may differ.
- **Build sanity control.** `pdqtool file` on `pdq/data/reg-test-input/dih/bridge-1-original.jpg` gives the hash and quality in the
  repository's own `pdq/cpp/reg_test/expected/out`.
- **Pipeline.** As the first C8 run (`scripts/pass4/measure.py`, from pass 3): `magick <fmt>:fd:0[0 for gif/webp] -alpha off
  -colorspace sRGB [-define sample:offset=0 -sample 512x512!] -depth 8 rgb:fd:1`, no auto-orient, no resize when both sides are
  <= 512, default ImageMagick policy, reference PDQ core. Containers ran with `--rm --network none`, the corpus read-only.
- **Corpus.** Wikimedia Commons, `LicenseShortName` CC0 (26) or public domain (72), bitmap formats, original size <= 3 MB, searched
  per category, round-robin over several queries, at most 16 per category and 4 per named author per category
  (`scripts/pass4/fetch.py`).
- **Thumbnails.** Commons refused bulk original downloads from a generic client (HTTP 429, "use thumbnail images"). So files wider
  than 500 px were measured as the largest standard Commons thumbnail narrower than the file (500, 960, 1280 or 1920 px: 59 files);
  the other 39 are originals. See limits.

### Positive control (the measurement can fail)

Same container image and pipeline, generated in this run:

| control | quality | rejected at <= 49 | first C8 run |
|---|---|---|---|
| 800x600 flat white PNG | 0 | yes | 0 |
| 800x600 red-blue gradient | 0 | yes | 0 |
| flat white with one 50x20 black rectangle | 13 | yes | 13 |

## Exclusions

All were decided before any quality score existed. No file was added, dropped or replaced because of its quality. Excluded files were
not replaced.

| excluded title | why | how found |
|---|---|---|
| High impact sexual violence template.png | sexual | title pattern |
| Orange brown minimalist school logo, копия.png | children | title pattern |
| Screen of YouPorn login page.png | sexual | title pattern |
'''
extra = []
for l in open(sys.argv[2], encoding='utf-8').read().splitlines():
    t, why = l.split('\t')
    how = 'visual check' if 'visual check' in why else 'title review'
    extra.append(f"| {t.removeprefix('File:')} | {why.split(' (found')[0]} | {how} |")
limits = '''

The visual check was one contact sheet per category (`scripts/pass4/sheet.py`), looked at once, for content only. It did not judge
flatness or category fit. 15 exclusions in all; 98 files measured (101 downloaded, 3 removed at the visual check).

## Limits

- **Not an upload sample.** Public-domain Commons sources have **no phone chat screenshots and no real uploads**. The result bounds
  this selection, not uploads.
- **Categories are search results, not verified labels.** "Mostly blank screenshot" includes a satellite picture, a music-notation
  image and a busy browser window; several "one-colour" logos use more than one colour; some "blank editors" are full of text.
- **Caption memes are thin** (6 files after the content exclusions), and solid-colour bands over a picture are barely represented.
- **The interval assumes independent samples, and these are not.** Several files come in series (similar terminal windows, settings
  dialogs, pictogram sets), so the true uncertainty is wider than shown. Per-category n is 6 to 16.
- **Thumbnails.** 59 of 98 are Commons-resampled. 24 files whose original exceeds 512 px were measured at thumbnail size with no
  resize, where an upload of the original would be sampled down to 512x512. Resampling softens edges; its effect on these scores was
  not measured. It is not what makes a frame all black.
- **The share depends heavily on the share of transparent files** (39 of 98 here, mostly logos, icons and pictograms). How often real
  uploads are transparent is not known from this work.
- One decoder (ImageMagick 7.1.1-43); frame 0 only for GIF and WebP; the TypeScript PDQ port was not tested.

## Manifest

Columns: file, Commons title, licence, author, page URL, category, original size, measured size, how fetched, format, PDQ quality,
native (no resize) or sampled, modal-colour share, any non-opaque pixel, quality if flattened on white (diagnostic). The same files are
listed in `scripts/pass4/manifest.tsv`. Gaps in the file numbering are the visual-check removals.

```tsv
'''
rows = [l.split('\t') for l in open(sys.argv[4], encoding='utf-8').read().splitlines()]
alpha = []
for r in (dict(zip(rows[0], x)) for x in rows[1:]):
    def q(k):
        return r[k + '_q'] + (' (zero)' if r[k + '_bits'] == '0' else '')
    alpha.append(f"| {r['file']} | {q('cur')} | {q('white')} | {q('black')} | {q('ref')} | {r['d_cur_white']} | {r['d_cur_black']} "
                 f"| {r['d_white_black']} | {r['d_cur_ref']} | {r['d_white_ref']} | {r['d_black_ref']} |")
transparent = '''

## The nine transparent failures: flattened, and what hash matching would see

Measured with `scripts/pass4/alpha.py` (full hashes in `scripts/pass4/alpha.tsv`). **cur** is the pipeline frame (`-alpha off`);
**white** and **black** are the same frame flattened on that colour instead; **ref** is the reference PDQ file path (`pdqtool file`)
on the same file the frames came from (for thumbnails, the thumbnail). Quality columns: "(zero)" marks an all-zero hash. d is the
Hamming distance in bits of 256.

| file | q cur | q white | q black | q ref | d cur-white | d cur-black | d white-black | d cur-ref | d white-ref | d black-ref |
|---|---|---|---|---|---|---|---|---|---|---|
''' + '\n'.join(alpha) + '''

- **The reference file path ignores alpha.** It runs `convert "<file>" pnm:-` (PNM carries no alpha) and resizes the result. For
  all nine, its hash of the file equals its hash of the same file with the alpha channel removed (distance 0), and differs from its
  hash of the white-flattened file. All nine are 8-bit sources, so pass 1's non-8-bit reading defect is not in play.
- **So the refusal is not an artefact of our frame.** cur equals ref in hash for 8 of 9. The other (`one_colour_logo_06.png`, resized
  from 960x934) differs by 14 bits, with quality 0 on both paths.
- **Degenerate hashes.** The pipeline hash is all-zero for 6 of 9 and the black-flattened hash for 7 of 9. An all-zero hash carries
  no picture: any two of them are 0 bits apart, and its distance to an ordinary hash is just that hash's count of set bits (128),
  so those cells say nothing about similarity. `flat_art_11.png` (quality 3) and `one_colour_logo_06.png` (quality 0) have non-zero
  hashes that are still far below the quality floor.
- **Flattening changes what is hashed.** On white, all nine pass the quality floor (55 to 100). Where the pipeline hash is not
  all-zero the white-flattened hash is far from it (106, 226 and 158 bits); the 128s on the six all-zero rows measure
  nothing. On black, seven are all-zero, `flat_art_01.png` passes (quality 100, 150 bits from the pipeline hash) and
  `flat_art_11.png` stays at quality 3 (2 bits from it).
- **Threshold.** The repo documents Meta's default match distance as <= 31 (`../specs/2026-10-07-upload-scan-design.md` sections 3.1
  and 4.4). HMS-A applies its own threshold, which we cannot see. No HMS-A call was made, and what HMS-A's lists were built from is
  not known.

**The recommendation is unchanged: keep refusing these files (fail closed).** This section measures only and proposes no design.'''
out = head + main_table + method + low + rest + '\n'.join(extra) + limits + manifest.rstrip('\n') + '\n'
assert out.count('@@ALPHA@@') == 1
out = out.replace('@@ALPHA@@', transparent)
open(sys.argv[3], 'w', encoding='utf-8', newline='\n').write(out)
