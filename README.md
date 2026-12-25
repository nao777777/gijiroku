# 手元の議事録

録音、文字起こし、話者の区別、まとめを、すべて端末のブラウザの中だけで行う議事録アプリです。無料で、APIキーもサーバー処理も使いません。

## 動かし方

静的ファイルだけなので、HTTPSで配れる場所にこのフォルダを置けば動きます（`publish/` と `tools/` は不要）。パソコンで試す場合は次を実行し、`http://localhost:8000` を開きます。

```bash
python3 -m http.server 8000
```

## 外に出さない仕組み

- `index.html` のCSPと `sw.js` が、同じサイト以外への通信をすべて止めます。
- 通信するのはアプリとモデルの受け取りだけです。音声や文字を送る処理はありません。
- `engine.js` は、処理用ワーカーの中でも同じサイトからの受け取り以外を止めます。
- 画面の文字が外へ渡らないよう、ブラウザの自動翻訳とスペルチェックを無効にしています。
- 録音、文字、まとめは、ブラウザ内のIndexedDBに保存します（暗号化はしていません）。同じ `ユーザー名.github.io` で公開したほかのページからも読めるため、信頼できないページを同じ場所に置かないでください。
- まとめは生成AIではなく、実際の発言から選び出す方式です。

## 構成

| ファイル | 役割 |
|---|---|
| `app.js` | 画面、保存、録音の進行 |
| `engine.js` | 発話の検出、文字起こし、話者の区別（ワーカー） |
| `minutes.js` | 要点、決定事項、ToDo、保留の抽出と、話者の割り当て |
| `importer.js` | 音声ファイルを少しずつ読む |
| `voice.js` | 声の特徴を計算し、長い録音でも同じ人をまとめる |
| `export.js` | Word、ZIP、WAVの作成 |
| `models/` | モデル（分割して圧縮） |
| `tools/build-vendor.py` | npmの `sherpa-onnx` 2.0.4 からブラウザ用の `vendor/` を作る |
| `tools/stamp.py` | `sw.js` の版番号を更新する |
| `tools/make-publish.sh` | ClaudeのArtifact用の版を作る（モデルは `tools/text-models.py` で文字に変換する） |

## 更新するとき

ファイルを変えたら次を実行し、`sw.js` の版番号を更新してから公開します。忘れると、利用者の端末に古い版が残ります。モデルを差し替えるときは、同じファイル名でも `models/manifest.json` の大きさを直してください。

```bash
python3 tools/stamp.py
```

## GitHub Pagesでの公開

リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `main` / `(root)` にします。

## 使用モデル

出典とライセンスは [NOTICE.md](NOTICE.md) を見てください。
