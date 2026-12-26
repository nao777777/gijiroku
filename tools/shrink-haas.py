"""Haas-ja-v1.5 の ONNX（sakurasui/Haas-ja-v1.5-sherpa-onnx-int8）を小さくする。
圧縮されずに残っている 1×1 の Conv を、列ごとの int8 の行列積に置き換える。
使い方: python tools/shrink-haas.py encoder.int8.onnx encoder.small.onnx"""
import sys
import numpy as np, onnx
from onnx import helper as h, numpy_helper as nh

m = onnx.load(sys.argv[1]); g = m.graph
W = {i.name: i for i in g.initializer}; out = []; drop = set(); add = []; n = 0
for c in g.node:
    w = W.get(c.input[1]) if c.op_type == 'Conv' else None
    at = {a.name: h.get_attribute_value(a) for a in c.attribute}
    if w is None or len(w.dims) != 3 or w.dims[2] != 1 or at.get('group', 1) != 1:
        out.append(c); continue
    n += 1; p = f'q1x1_{n}'; a = nh.to_array(w)[:, :, 0].T.astype('float32')      # [入力, 出力]
    s = np.maximum(np.abs(a).max(0) / 127, 1e-9).astype('float32'); q = np.clip(np.round(a / s), -127, 127).astype('int8')
    add += [nh.from_array(q, p + '_w'), nh.from_array(s, p + '_s'), nh.from_array(np.zeros(a.shape[1], 'int8'), p + '_z')]; drop.add(w.name)
    N = lambda op, i, o, **k: out.append(h.make_node(op, i, o, name=p + '_' + op + o[0][-2:], **k))
    N('Transpose', [c.input[0]], [p + '_t'], perm=[0, 2, 1])
    N('DynamicQuantizeLinear', [p + '_t'], [p + '_x', p + '_xs', p + '_xz'])
    N('MatMulInteger', [p + '_x', p + '_w', p + '_xz', p + '_z'], [p + '_i'])
    N('Cast', [p + '_i'], [p + '_f'], to=1)
    N('Mul', [p + '_xs', p + '_s'], [p + '_k']); N('Mul', [p + '_f', p + '_k'], [p + '_m'])
    last = p + '_m'
    if len(c.input) > 2 and c.input[2]: N('Add', [last, c.input[2]], [p + '_b']); last = p + '_b'
    N('Transpose', [last], [c.output[0]], perm=[0, 2, 1])
keep = [i for i in g.initializer if i.name not in drop or any(i.name in c.input for c in out)]
del g.initializer[:]; g.initializer.extend(keep + add); del g.node[:]; g.node.extend(out)
onnx.save(m, sys.argv[2]); print(n, 'か所を置き換えました')
