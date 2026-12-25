// Word・ZIPの書き出し。外部サービスは使わず、この端末の中でファイルを組み立てる。
'use strict';
(() => {
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b, p = 0) => { let c = ~p; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const enc = new TextEncoder();
function zip(files) {
  const out = [], dir = []; let at = 0, n = 0;
  for (const [name, data] of files) {
    const nm = enc.encode(name), b = typeof data === 'string' ? enc.encode(data) : data.blob || data, c = data.blob ? data.crc : crc(b);
    const size = b.size ?? b.length;
    const head = (sig, extra) => { const a = new Uint8Array(sig === 0x04034b50 ? 30 : 46), v = new DataView(a.buffer); let o = 0; const p2 = x => { v.setUint16(o, x, true); o += 2; }, p4 = x => { v.setUint32(o, x, true); o += 4; };
      p4(sig); if (extra) p2(20); p2(20); p2(0x800); p2(0); p2(0); p2(0x5821); p4(c); p4(size); p4(size); p2(nm.length); p2(0); if (extra) { p2(0); p2(0); p2(0); p4(0); p4(at); } return a; };
    dir.push(head(0x02014b50, true), nm); const h = head(0x04034b50); out.push(h, nm, b); at += h.length + nm.length + size; n++;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...out, ...dir, e.buffer], { type: 'application/zip' });
}
const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const run = (t, b, size, color) => `<w:r><w:rPr><w:rFonts w:ascii="Yu Gothic" w:hAnsi="Yu Gothic" w:eastAsia="Yu Gothic"/>${b ? '<w:b/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${size || 21}"/></w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
const para = (inner, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ''}<w:spacing w:before="${o.before || 0}" w:after="${o.after ?? 80}"/>${o.ind ? `<w:ind w:left="${o.ind}" w:hanging="${o.ind}"/>` : ''}</w:pPr>${inner}</w:p>`;
const cell = (t, w, b) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${b ? '<w:shd w:val="clear" w:color="auto" w:fill="DFF5EA"/>' : ''}</w:tcPr>${para(run(t, b), { after: 40, before: 40 })}</w:tc>`;
function docx(d) {
  let b = para(run(d.title, true, 36), { style: 'Title', after: 60 }) + para(run(d.meta, false, 19, '555555'), { after: 200 });
  const h = t => para(run(t, true, 26, '00734A'), { style: 'Heading1', before: 260, after: 100 });
  for (const s of d.sections) {
    b += h(s.title);
    if (s.rows) b += `<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(k => `<w:${k} w:val="single" w:sz="4" w:color="BBBBBB"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="6000"/><w:gridCol w:w="1800"/><w:gridCol w:w="1800"/></w:tblGrid>${s.rows.map((r, i) => `<w:tr>${r.map((c, j) => cell(c, j ? 1800 : 6000, !i)).join('')}</w:tr>`).join('')}</w:tbl>`;
    else for (const i of s.items) b += para(run('・' + i), { ind: 210 });
  }
  if (d.lines) { b += h('全文'); for (const l of d.lines) b += para(run(l[0] + '  ', false, 17, '777777') + (l[1] ? run(l[1] + '：', true) : '') + run(l[2])); }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${b}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1200" w:right="1134" w:bottom="1200" w:left="1134" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const st = (id, n) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${n}"/>${id === 'Heading1' ? '<w:pPr><w:outlineLvl w:val="0"/></w:pPr>' : ''}</w:style>`;
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['word/styles.xml', `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${st('Title', 'Title')}${st('Heading1', 'heading 1')}</w:styles>`],
    ['word/document.xml', doc]]);
}
function wavHead(n) {
  const h = new DataView(new ArrayBuffer(44)), s = (o, t) => [...t].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); h.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, 16000, true); h.setUint32(28, 32000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); s(36, 'data'); h.setUint32(40, n, true);
  return new Uint8Array(h.buffer);
}
const wav = chunks => new Blob([wavHead(chunks.reduce((a, c) => a + c.byteLength, 0)), ...chunks], { type: 'audio/wav' });
self.Files = { zip, docx, wav, wavHead, crc };
})();
