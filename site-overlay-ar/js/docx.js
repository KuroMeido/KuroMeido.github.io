// Word (.docx) writer, our own code. No DOM here, so it also runs in Node for testing.
// buildDocx({ JSZip, template, fields, blocks, images }) -> Promise<Uint8Array>
//   template: ArrayBuffer of a .docx/.dotx, or null for the built-in layout
//   fields:   { SITE, ADDRESS, DATE, PREPARED_BY, VISIT_NAME } -> replaces {{SITE}} etc. in the template
//   blocks:   [{type:'title'|'h1'|'h2'|'p'|'note'|'table'|'image'|'pagebreak', ...}]
//   images:   { id: { data: Uint8Array, ext: 'jpeg'|'png', w, h } }
// With a template, content goes where a paragraph holds {{REPORT}}, or at the end of the document.

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const IMG_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
const EMU_PER_TWIP = 635;

export function xmlEsc(s) {
  return String(s ?? '')
    // drop characters XML 1.0 does not allow
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function runXml(text, { bold, italic, color, size } = {}) {
  const rPr = [];
  if (bold) rPr.push('<w:b/>');
  if (italic) rPr.push('<w:i/>');
  if (color) rPr.push(`<w:color w:val="${color}"/>`);
  if (size) rPr.push(`<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`);
  const pr = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
  const parts = String(text ?? '').split('\n');
  return parts.map((t, i) => `<w:r>${pr}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(t)}</w:t></w:r>`).join('');
}

function paraXml(runs, { style, align, spaceAfter, keepNext } = {}) {
  const pPr = [];
  if (style) pPr.push(`<w:pStyle w:val="${style}"/>`);
  if (keepNext) pPr.push('<w:keepNext/>');
  if (spaceAfter != null) pPr.push(`<w:spacing w:after="${spaceAfter}"/>`);
  if (align) pPr.push(`<w:jc w:val="${align}"/>`);
  return `<w:p>${pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''}${runs}</w:p>`;
}

class Writer {
  constructor({ styles, usableTwips, firstDocPr }) {
    this.styles = styles;          // Set of style ids available
    this.usable = usableTwips;     // text width in twips
    this.docPr = firstDocPr;
    this.imageRels = [];           // {rid, target, imageId}
    this.relCount = 0;
  }

  heading(text, level) {
    const id = level === 0 ? 'Title' : 'Heading' + level;
    if (this.styles.has(id)) return paraXml(runXml(text), { style: id, keepNext: true });
    const size = level === 0 ? 40 : level === 1 ? 30 : 25;
    return paraXml(runXml(text, { bold: true, size, color: '14212E' }), { keepNext: true, spaceAfter: 120 });
  }

  para(b) {
    if (Array.isArray(b.runs)) return paraXml(b.runs.map((r) => runXml(r.text, r)).join(''), { align: b.align });
    return paraXml(runXml(b.text, b), { align: b.align });
  }

  table(b) {
    const ncol = Math.max(...b.rows.map((r) => r.length));
    const widths = b.widths && b.widths.length === ncol
      ? b.widths.map((f) => Math.round(f * this.usable))
      : Array(ncol).fill(Math.round(this.usable / ncol));
    const border = '<w:top w:val="single" w:sz="4" w:space="0" w:color="BFC8D0"/><w:left w:val="single" w:sz="4" w:space="0" w:color="BFC8D0"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFC8D0"/><w:right w:val="single" w:sz="4" w:space="0" w:color="BFC8D0"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="BFC8D0"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="BFC8D0"/>';
    let x = `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, c) => a + c, 0)}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>`;
    x += `<w:tblGrid>${widths.map((wd) => `<w:gridCol w:w="${wd}"/>`).join('')}</w:tblGrid>`;
    b.rows.forEach((row, ri) => {
      const isHead = b.header && ri === 0;
      x += `<w:tr>${isHead ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>'}`;
      for (let ci = 0; ci < ncol; ci++) {
        let cell = row[ci] ?? '';
        if (typeof cell !== 'object') cell = { text: cell };
        const fill = cell.fill || (isHead ? 'E3EDF8' : (b.labelCol && ci === 0 ? 'F3F6F9' : null));
        const tcPr = `<w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>`;
        const bold = cell.bold ?? (isHead || (b.labelCol && ci === 0));
        x += `<w:tc>${tcPr}${paraXml(runXml(cell.text, { bold, color: cell.color, size: b.size || 18 }), { spaceAfter: 0 })}</w:tc>`;
      }
      x += '</w:tr>';
    });
    x += '</w:tbl>';
    // Word needs a paragraph between two tables and after a table at the end of a cell/body
    return x + paraXml('', { spaceAfter: 0 });
  }

  image(b, images) {
    const img = images[b.imageId];
    if (!img) return '';
    const rid = 'rIdSc' + (++this.relCount);
    const target = `media/sc_${this.relCount}.${img.ext === 'png' ? 'png' : 'jpeg'}`;
    this.imageRels.push({ rid, target, imageId: b.imageId });
    const maxW = Math.min(this.usable * EMU_PER_TWIP, (b.widthCm || 16) * 360000);
    const maxH = (b.maxHeightCm || 20) * 360000;
    let cx = maxW, cy = Math.round((maxW * img.h) / img.w);
    if (cy > maxH) { cy = maxH; cx = Math.round((maxH * img.w) / img.h); }
    const id = ++this.docPr;
    const name = xmlEsc(b.name || `Picture ${id}`);
    const drawing = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="${name}" descr="${xmlEsc(b.alt || '')}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${A_NS}" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="${A_NS}"><a:graphicData uri="${PIC_NS}"><pic:pic xmlns:pic="${PIC_NS}"><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    let x = paraXml(drawing, { align: 'center', spaceAfter: b.caption ? 40 : 160, keepNext: !!b.caption });
    if (b.caption) x += paraXml(runXml(b.caption, { italic: true, size: 18, color: '4B5A68' }), { align: 'center', spaceAfter: 200 });
    return x;
  }

  blocks(list, images) {
    let out = '';
    for (const b of list) {
      if (b.type === 'title') out += this.heading(b.text, 0);
      else if (b.type === 'h1') out += this.heading(b.text, 1);
      else if (b.type === 'h2') out += this.heading(b.text, 2);
      else if (b.type === 'p') out += this.para(b);
      else if (b.type === 'note') out += paraXml(runXml(b.text, { italic: true, color: '8A3B00', size: 18 }), { spaceAfter: 160 });
      else if (b.type === 'table') out += this.table(b);
      else if (b.type === 'image') out += this.image(b, images);
      else if (b.type === 'pagebreak') out += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    }
    return out;
  }
}

// ---------- built-in layout ----------

const DEFAULT_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="200"/></w:pPr><w:rPr><w:b/><w:color w:val="14212E"/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1F5FA8"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="14212E"/><w:sz w:val="25"/><w:szCs w:val="25"/></w:rPr></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

function defaultDocument(bodyXml) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}"><w:body>${bodyXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

const DEFAULT_CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;

const DEFAULT_ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;

const DEFAULT_DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

function coreXml(title, author) {
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(title)}</dc:title><dc:creator>${xmlEsc(author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
}

// ---------- template helpers ----------

// Replace {{FIELD}} in every paragraph, even when Word split the text over several runs.
export function fillPlaceholders(xml, fields) {
  return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
    const texts = [...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)];
    if (!texts.length) return p;
    const joined = texts.map((m) => m[1]).join('');
    if (!/\{\{\s*[A-Z_]+\s*\}\}/.test(joined)) return p;
    const replaced = joined.replace(/\{\{\s*([A-Z_]+)\s*\}\}/g, (all, key) => (key in fields ? xmlEsc(fields[key]) : all));
    let i = 0;
    return p.replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g, () => (i++ === 0 ? `<w:t xml:space="preserve">${replaced}</w:t>` : '<w:t></w:t>'));
  });
}

function ensureNamespaces(docXml) {
  return docXml.replace(/<w:document\b([^>]*)>/, (all, attrs) => {
    let a = attrs;
    const need = { 'xmlns:w': W_NS, 'xmlns:r': R_NS, 'xmlns:wp': WP_NS, 'xmlns:a': A_NS, 'xmlns:pic': PIC_NS };
    for (const [k, v] of Object.entries(need)) if (!new RegExp(`\\s${k}=`).test(a)) a += ` ${k}="${v}"`;
    return `<w:document${a}>`;
  });
}

function usableWidth(docXml) {
  const sect = docXml.slice(docXml.lastIndexOf('<w:sectPr'));
  const pgW = +(sect.match(/<w:pgSz[^>]*\bw:w="(\d+)"/) || [])[1] || 11906;
  const l = +(sect.match(/<w:pgMar[^>]*\bw:left="(\d+)"/) || [])[1] || 1134;
  const r = +(sect.match(/<w:pgMar[^>]*\bw:right="(\d+)"/) || [])[1] || 1134;
  return Math.max(4000, pgW - l - r);
}

function styleIds(stylesXml) {
  return new Set([...String(stylesXml || '').matchAll(/w:styleId="([^"]+)"/g)].map((m) => m[1]));
}

function addImageParts(zip, ctXml, relsXml, writer, images) {
  for (const r of writer.imageRels) zip.file('word/' + r.target, images[r.imageId].data);
  const relAdd = writer.imageRels.map((r) => `<Relationship Id="${r.rid}" Type="${IMG_REL}" Target="${r.target}"/>`).join('');
  relsXml = relsXml.replace('</Relationships>', relAdd + '</Relationships>');
  for (const [ext, type] of [['jpeg', 'image/jpeg'], ['png', 'image/png']]) {
    if (writer.imageRels.some((r) => r.target.endsWith('.' + ext)) && !new RegExp(`Extension="${ext}"`, 'i').test(ctXml)) {
      ctXml = ctXml.replace('<Default ', `<Default Extension="${ext}" ContentType="${type}"/><Default `);
    }
  }
  return { ctXml, relsXml };
}

export async function buildDocx({ JSZip, template = null, fields = {}, blocks = [], images = {}, title = 'Site visit report', author = '' }) {
  if (!template) {
    const zip = new JSZip();
    const writer = new Writer({ styles: styleIds(DEFAULT_STYLES), usableTwips: 11906 - 2268, firstDocPr: 1 });
    const body = writer.blocks(blocks, images);
    const { ctXml, relsXml } = addImageParts(zip, DEFAULT_CT, DEFAULT_DOC_RELS, writer, images);
    zip.file('[Content_Types].xml', ctXml);
    zip.file('_rels/.rels', DEFAULT_ROOT_RELS);
    zip.file('word/document.xml', defaultDocument(body));
    zip.file('word/styles.xml', DEFAULT_STYLES);
    zip.file('word/_rels/document.xml.rels', relsXml);
    zip.file('docProps/core.xml', coreXml(title, author));
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  const zip = await JSZip.loadAsync(template);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('The template is not a Word file (word/document.xml missing).');
  let doc = await docFile.async('string');
  let ct = await zip.file('[Content_Types].xml').async('string');
  const relsFile = zip.file('word/_rels/document.xml.rels');
  let rels = relsFile ? await relsFile.async('string')
    : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  const stylesFile = zip.file('word/styles.xml');
  const styles = styleIds(stylesFile ? await stylesFile.async('string') : '');

  // a .dotx (template) saved as .docx must say it is a document
  ct = ct.replace('wordprocessingml.template.main+xml', 'wordprocessingml.document.main+xml');

  const maxDocPr = Math.max(0, ...[...doc.matchAll(/<wp:docPr[^>]*\bid="(\d+)"/g)].map((m) => +m[1]));
  const writer = new Writer({ styles, usableTwips: usableWidth(doc), firstDocPr: maxDocPr + 100 });
  const content = writer.blocks(blocks, images);

  doc = ensureNamespaces(doc);
  // put the content at the {{REPORT}} paragraph, or before the final section settings
  const marker = doc.match(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?\{\{\s*REPORT\s*\}\}[\s\S]*?<\/w:p>/);
  let placed = false;
  if (marker) {
    doc = doc.replace(marker[0], content);
    placed = true;
  } else {
    // {{REPORT}} may be split over runs: check paragraph text
    doc = doc.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
      if (placed) return p;
      const t = [...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('');
      if (/\{\{\s*REPORT\s*\}\}/.test(t)) { placed = true; return content; }
      return p;
    });
  }
  if (!placed) {
    const bodyEnd = doc.lastIndexOf('</w:body>');
    const sect = doc.lastIndexOf('<w:sectPr', bodyEnd);
    const at = sect > -1 && !doc.slice(sect, bodyEnd).includes('</w:p>') ? sect : bodyEnd;
    doc = doc.slice(0, at) + content + doc.slice(at);
  }
  doc = fillPlaceholders(doc, fields);
  zip.file('word/document.xml', doc);

  for (const name of Object.keys(zip.files)) {
    if (/^word\/(header|footer)\d*\.xml$/.test(name)) {
      const x = await zip.file(name).async('string');
      zip.file(name, fillPlaceholders(x, fields));
    }
  }
  const out = addImageParts(zip, ct, rels, writer, images);
  zip.file('[Content_Types].xml', out.ctXml);
  zip.file('word/_rels/document.xml.rels', out.relsXml);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
