# SPDX-License-Identifier: MIT OR Apache-2.0
# PROVES: the S18(c) write-up's "Transparent failures" section: for each named file, PDQ hash and quality of the current scan frame (-alpha off), of the same frame flattened on white and on black, and of the reference file path (pdqtool file), the Hamming distances between them, and two checks of whether the reference path ignores alpha.
# INPUTS: argv[1] = corpus directory (read-only), argv[2..] = file names in it. Needs magick, convert and pdqtool on PATH; default ImageMagick policy.
# EFFECTS: writes scratch files in /tmp and prints TSV (one header line, one line per file). No network.
# BENIGN: issues no docker, wsl or host-level kill/stop/prune command; run only inside a throwaway container you created (tj18c-*).
import os, sys, subprocess


def run(cmd):
    return subprocess.run(cmd, capture_output=True, check=True).stdout


def size(p):
    return tuple(map(int, run(['magick', 'identify', '-format', '%w %h', p]).split()))


def frame(p, background):
    """The measure.py scan frame; background None = the pipeline (-alpha off), else flattened on that colour."""
    w, h = size(p)
    small = w <= 512 and h <= 512
    cmd = ['magick', 'png:fd:0']
    cmd += ['-alpha', 'off'] if background is None else ['-background', background, '-alpha', 'remove', '-alpha', 'off']
    cmd += ['-colorspace', 'sRGB']
    if not small:
        cmd += ['-define', 'sample:offset=0', '-sample', '512x512!']
    cmd += ['-depth', '8', 'rgb:fd:1']
    with open(p, 'rb') as fh:
        pr = subprocess.run(cmd, stdin=fh, capture_output=True, check=True)
    assert not pr.stderr, pr.stderr
    open('/tmp/f.raw', 'wb').write(pr.stdout)
    ow, oh = (w, h) if small else (512, 512)
    hx, q = run(['pdqtool', 'raw', '/tmp/f.raw', str(ow), str(oh)]).decode().split()
    return hx, int(q)


def ref(p):
    hx, q, _ = run(['pdqtool', 'file', p]).decode().split()
    return hx, int(q)


def d(a, b):
    return bin(int(a, 16) ^ int(b, 16)).count('1')


cols = ['file', 'cur_hash', 'cur_q', 'white_hash', 'white_q', 'black_hash', 'black_q', 'ref_hash', 'ref_q',
        'd_cur_white', 'd_cur_black', 'd_white_black', 'd_cur_ref', 'd_white_ref', 'd_black_ref',
        'cur_bits', 'white_bits', 'black_bits', 'ref_bits', 'ref_pnm_magic', 'd_ref_alphastripped', 'd_ref_flatwhitefile']
print(*cols, sep='\t')
for f in sys.argv[2:]:
    p = os.path.join(sys.argv[1], f)
    cur, white, black, r = frame(p, None), frame(p, 'white'), frame(p, 'black'), ref(p)
    magic = run(['convert', p, 'pnm:-'])[:2].decode()
    # does the reference path ignore alpha? same file with the alpha channel removed, and flattened on white, as files
    run(['magick', p, '-alpha', 'off', '-depth', '8', '/tmp/stripped.png'])
    run(['magick', p, '-background', 'white', '-alpha', 'remove', '-alpha', 'off', '-depth', '8', '/tmp/white.png'])
    hashes = [cur, white, black, r]
    print(f, *[x for h in hashes for x in h],
          d(cur[0], white[0]), d(cur[0], black[0]), d(white[0], black[0]), d(cur[0], r[0]), d(white[0], r[0]), d(black[0], r[0]),
          *[bin(int(h[0], 16)).count('1') for h in hashes],
          magic, d(r[0], ref('/tmp/stripped.png')[0]), d(r[0], ref('/tmp/white.png')[0]), sep='\t')
