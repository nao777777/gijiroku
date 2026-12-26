# 使用しているモデルとソフトウェア

いずれも配布用に分割・圧縮しています。Haas-ja-v1.5 は、重みの一部を int8 に変換しています。ほかの重みの内容は変えていません。

| 名前 | 作者 | 出典 | ライセンス |
|---|---|---|---|
| SenseVoiceSmall（int8、`models/light`） | Alibaba Group / FunAudioLLM | https://github.com/FunAudioLLM/SenseVoice | FunASR Model Open Source License 1.1 |
| Haas-ja-v1.5（int8、`models/haas`。[sakurasui 氏のONNX変換版](https://huggingface.co/sakurasui/Haas-ja-v1.5-sherpa-onnx-int8)を、`tools/shrink-haas.py` でさらに圧縮） | Third Intelligence | https://huggingface.co/third-intelligence/Haas-ja-v1.5 | Apache 2.0 |
| Silero VAD | Silero Team | https://github.com/snakers4/silero-vad | MIT |
| pyannote segmentation 3.0（int8） | CNRS | https://huggingface.co/pyannote/segmentation-3.0 | MIT |
| 3D-Speaker CAM++（zh_en common advanced） | Alibaba Group | https://github.com/modelscope/3D-Speaker | Apache 2.0 |
| sherpa-onnx 2.0.4（WASM。`tools/build-vendor.py` でブラウザ用に改変） | k2-fsa / Xiaomi | https://github.com/k2-fsa/sherpa-onnx | Apache 2.0 |
| Mediabunny 1.66.8（`vendor/mediabunny.js`、無改変） | Vanilagy | https://github.com/Vanilagy/mediabunny | MPL 2.0 |
| ONNX Runtime Web 1.22.0（`vendor/ort*`、ファイル名のみ変更） | Microsoft | https://github.com/microsoft/onnxruntime | MIT |
| 漢字の読み（`yomi.js`。KANJIDIC から読みだけを抜き出して並べ直したもの） | Electronic Dictionary Research and Development Group | https://www.edrdg.org/wiki/index.php/KANJIDIC_Project （[davidluzgouveia/kanji-data](https://github.com/davidluzgouveia/kanji-data) 経由） | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

ONNX形式への変換は [k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases) の配布物によります。ライセンス本文は `licenses/` にあります。
