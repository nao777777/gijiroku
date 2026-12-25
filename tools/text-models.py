#!/usr/bin/env python3
"""ClaudeのArtifactはバイナリのモデルを配信できないため、標準モデルを文字（Base85）に変換して publish/ に置く。"""
import json, pathlib
import numpy as np
root = pathlib.Path(__file__).resolve().parent.parent
out = root / 'publish/models'
ALPHA = np.frombuffer(b'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~', np.uint8)
man = json.loads((root / 'models/manifest.json').read_text())
man.pop('accurate', None)
for group in man.values():
    for parts in group.values():
        for p in parts:
            src = (root / 'models' / p[0]).read_bytes()
            if p[0].endswith('.gz.bin'):
                v = np.frombuffer(src + b'\0' * (-len(src) % 4), '>u4').astype(np.uint32)
                d = np.empty((len(v), 5), np.uint8)
                for i in range(4, -1, -1):
                    d[:, i] = ALPHA[v % 85]
                    v = v // 85
                p[0] = p[0][:-4] + '.b85.txt'
                p.append(len(src))          # 元の長さ（末尾の詰め物を除くため）
                src = d.tobytes()
                p[2] = len(src)
            f = out / p[0]
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(src)
(out / 'manifest.json').write_text(json.dumps(man))
