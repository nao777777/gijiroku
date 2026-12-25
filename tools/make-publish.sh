#!/bin/sh
# Claude の Artifact 用の版を publish/ に作る（標準モデルのみ）
cd "$(dirname "$0")/.." && mkdir -p publish/models
grep -v 'Content-Security-Policy\|rel="manifest"\|rel="icon"' index.html > publish/index.html
cp style.css app.js minutes.js export.js importer.js voice.js engine.js recorder-worklet.js publish/
python3 -c "
import json;m=json.load(open('models/manifest.json'));del m['accurate'];json.dump(m,open('publish/models/manifest.json','w'))"
