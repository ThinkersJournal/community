# SPDX-License-Identifier: MIT OR Apache-2.0
# PROVES: S18(c) flat-heavy corpus (2026-12-28-s18c-flat-heavy-corpus-measurement.md): pass3/measure.py (same scan-frame pipeline and reference PDQ quality) plus three descriptive columns: the share of scan-frame pixels that have the single most common RGB value; whether the file has any non-opaque pixel; and, only for those, the quality it would have if flattened on white (a diagnostic, not the pipeline, which drops alpha). Also `--controls` for the three positive controls. The extra columns describe the corpus; no file is selected by it or by quality.
# INPUTS: argv[1] = corpus directory (mounted read-only) or --controls. Needs magick and pdqtool on PATH; default ImageMagick policy.
# EFFECTS: writes /tmp/q.raw and /tmp/control_*.png, prints TSV to stdout: file fmt w h native_le512 quality modal_share status transparent quality_on_white. No network.
# BENIGN: issues no docker, wsl or host-level kill/stop/prune command; run only inside a throwaway container you created (tj18c-*).
import os, sys, subprocess, collections


def sniff(b):
    if b[:3] == b'\xff\xd8\xff': return 'jpeg'
    if b[:8] == b'\x89PNG\r\n\x1a\n': return 'png'
    if b[:6] in (b'GIF87a', b'GIF89a'): return 'gif'
    if b[:4] == b'RIFF' and b[8:12] == b'WEBP': return 'webp'


def quality(cmd, p, ow, oh):
    with open(p, 'rb') as fh:
        pr = subprocess.run(cmd, stdin=fh, capture_output=True)
    if pr.returncode or pr.stderr:
        return pr, None
    open('/tmp/q.raw', 'wb').write(pr.stdout)
    t = subprocess.run(['pdqtool', 'raw', '/tmp/q.raw', str(ow), str(oh)], capture_output=True, text=True).stdout.split()
    return pr, t[1] if len(t) == 2 else ''


def one(p, name):
    fmt = sniff(open(p, 'rb').read(16))
    if not fmt:
        return [name, '?', 0, 0, '', '', '', 'NOFMT', '', '']
    sel = '[0]' if fmt in ('gif', 'webp') else ''
    r = subprocess.run(['magick', 'identify', '-format', '%w %h', f'{fmt}:{p}{sel}'], capture_output=True)
    w, h = map(int, r.stdout.split()[:2])
    small = w <= 512 and h <= 512
    cmd = ['magick', f'{fmt}:fd:0{sel}', '-alpha', 'off', '-colorspace', 'sRGB']
    if not small:
        cmd += ['-define', 'sample:offset=0', '-sample', '512x512!']
    cmd += ['-depth', '8', 'rgb:fd:1']
    ow, oh = (w, h) if small else (512, 512)
    pr, q = quality(cmd, p, ow, oh)
    if q is None:
        return [name, fmt, w, h, int(small), '', '', f'IMERR {pr.stderr[:80]!r}', '', '']
    if not q:
        return [name, fmt, w, h, int(small), '', '', 'PDQERR', '', '']
    raw = pr.stdout
    op = subprocess.run(['magick', 'identify', '-format', '%[opaque]', f'{fmt}:{p}{sel}'], capture_output=True).stdout
    transparent = op.strip().lower() == b'false'
    on_white = ''
    if transparent:
        a = cmd.index('-alpha')
        white = cmd[:a] + ['-background', 'white', '-alpha', 'remove', '-alpha', 'off'] + cmd[a + 2:]
        _, on_white = quality(white, p, ow, oh)
    modal = max(collections.Counter(raw[i:i + 3] for i in range(0, len(raw), 3)).values()) / (ow * oh)
    return [name, fmt, w, h, int(small), q, f'{modal:.3f}', 'ok', int(transparent), on_white]


if sys.argv[1] == '--controls':
    for name, args in (('flat_white', ['-size', '800x600', 'xc:white']),
                       ('red_blue_gradient', ['-size', '800x600', 'gradient:red-blue']),
                       ('white_black_rect_50x20', ['-size', '800x600', 'xc:white', '-fill', 'black', '-draw', 'rectangle 100,100 149,119'])):
        p = f'/tmp/control_{name}.png'
        subprocess.run(['magick', *args, '-depth', '8', p], check=True)
        print(*one(p, name), sep='\t')
else:
    for f in sorted(os.listdir(sys.argv[1])):
        print(*one(os.path.join(sys.argv[1], f), f), sep='\t', flush=True)
