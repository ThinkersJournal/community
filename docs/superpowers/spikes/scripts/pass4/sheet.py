# SPDX-License-Identifier: MIT OR Apache-2.0
# PROVES: the pre-measurement content review of the S18(c) corpus: one contact sheet per category, four per row, in file-name order.
# INPUTS: argv[1] = corpus directory (read-only), argv[2] = output directory. Needs magick.
# EFFECTS: writes <category>.png sheets to argv[2]. No network.
# BENIGN: issues no docker kill/stop/prune command; run only inside a throwaway container you created (tj18c-*).
import os, sys, subprocess, collections
cats = collections.defaultdict(list)
for f in sorted(os.listdir(sys.argv[1])):
    cats[f.rsplit('_', 1)[0]].append(os.path.join(sys.argv[1], f))
for cat, files in cats.items():
    cmd = ['magick']
    for i in range(0, len(files), 4):
        cmd.append('(')
        for p in files[i:i + 4]:
            cmd += ['(', p + '[0]', '-thumbnail', '300x220', '-background', '#888888', '-alpha', 'remove', '-gravity', 'center',
                    '-extent', '300x220', '-bordercolor', '#ff00ff', '-border', '3', ')']
        cmd += ['+append', ')']
    cmd += ['-background', '#ff00ff', '-append', os.path.join(sys.argv[2], cat + '.png')]
    subprocess.run(cmd, check=True)
