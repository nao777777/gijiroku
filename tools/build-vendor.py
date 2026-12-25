"""npm の sherpa-onnx (Node 用 WASM) をブラウザのワーカーで動くように変換する。
使い方: python3 tools/build-vendor.py <npm展開先/package>"""
import sys, pathlib
src = pathlib.Path(sys.argv[1]); out = pathlib.Path(__file__).parent.parent / 'vendor'
s = (src / 'sherpa-onnx-wasm-nodejs.js').read_text()
a = s.index('if(!ENVIRONMENT_IS_NODE){throw new Error("NODERAWFS')
end = 'FS[_key]=_wrapNodeError(NODERAWFS[_key])}'
b = s.index(end, a) + len(end)
s = s[:a] + s[b:]                                  # ディスク直結FSを外し、メモリ上のFSを使う
# Node の path モジュールの代わり（POSIX形式だけで足りる）
shim = '''(()=>{const norm=p=>{const abs=p[0]=="/",tail=p.endsWith("/"),o=[];for(const x of p.split("/")){if(!x||x==".")continue;if(x==".."&&o.length&&o[o.length-1]!="..")o.pop();else if(x!=".."||!abs)o.push(x)}let r=o.join("/");if(!r&&!abs)r=".";if(r&&tail)r+="/";return(abs?"/":"")+r};
const P={normalize:norm,isAbsolute:p=>p[0]=="/",join:(...a)=>norm(a.filter(Boolean).join("/")||"."),dirname:p=>{p=p.replace(/\\/+$/,"");const i=p.lastIndexOf("/");return i<0?".":i?p.slice(0,i):"/"},basename:p=>p.replace(/\\/+$/,"").split("/").pop()};P.resolve=(...a)=>{let r="";for(const x of a.reverse()){if(!x)continue;r=r?x+"/"+r:x;if(x[0]=="/")break}r=norm(r[0]=="/"?r:"/"+r);return r.length>1?r.replace(/\\/$/,""):r};P.relative=(f,t)=>{const a=P.resolve(f).split("/").filter(Boolean),b=P.resolve(t).split("/").filter(Boolean);let i=0;while(i<a.length&&a[i]===b[i])i++;return[...a.slice(i).map(()=>".."),...b.slice(i)].join("/")};P.posix=P;return P})()'''
s = s.replace('require("path")', shim)
(out / 'sherpa.js').write_text(s)
(out / 'sherpa.wasm').write_bytes((src / 'sherpa-onnx-wasm-nodejs.wasm').read_bytes())
for n in ('asr', 'vad', 'speaker-diarization'):
    t = (src / f'sherpa-onnx-{n}.js').read_text()
    (out / f'{n}.js').write_text('(function(){\n' + t + '\nObject.assign(self,{'
        + {'asr': 'OfflineRecognizer', 'vad': 'createVad', 'speaker-diarization': 'createOfflineSpeakerDiarization'}[n] + '});\n})();\n')
