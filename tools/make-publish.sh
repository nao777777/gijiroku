#!/bin/sh
# Claude の Artifact 用の版を publish/ に作る（標準モデルのみ）
cd "$(dirname "$0")/.." && mkdir -p publish/models
grep -v 'Content-Security-Policy\|rel="manifest"\|rel="icon"' index.html > publish/index.html
cp style.css app.js minutes.js yomi.js check.js export.js importer.js voice.js engine.js recorder-worklet.js publish/
mkdir -p publish/vendor && cp vendor/* publish/vendor/
python3 tools/text-models.py
