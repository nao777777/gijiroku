#!/usr/bin/env python3
"""配布するファイルの中身から sw.js の版番号を作る。公開前に毎回実行する（--check は確認だけ）。"""
import hashlib, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent
sw = root / 'sw.js'
text = sw.read_text()
files = re.findall(r"'([^']+)'", re.search(r'FILES = \[(.*?)\]', text).group(1))
h = hashlib.sha256(re.sub(r"gijiroku-app-\w+'", '', text, count=1).encode())
for f in files:
    if f != './':
        h.update((root / f).read_bytes())
new = re.sub(r"(const V = 'gijiroku-app-)\w+'", rf"\g<1>{h.hexdigest()[:10]}'", text, count=1)
if '--check' in sys.argv:
    sys.exit(0 if new == text else 'sw.js の版番号が古いままです。tools/stamp.py を実行してください')
sw.write_text(new)
