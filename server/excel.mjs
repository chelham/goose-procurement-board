import zlib from 'node:zlib';

// ==================== CRC32 & MINIMAL PURE-JS ZIP WRITER / READER (ZERO DEPS) ====================
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const rawBuf = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lh.writeUInt16LE(8, 8); // deflate
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, compBuf);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compBuf.length, 20);
    ch.writeUInt32LE(rawBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function readZipEntries(buf) {
  // Locate End of Central Directory (EOCD)
  let eocdPos = -1;
  const minPos = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) throw new Error('无效的 Excel (.xlsx) 文件格式');

  const entryCount = buf.readUInt16LE(eocdPos + 10);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  const files = new Map();
  let pos = cdOffset;

  for (let i = 0; i < entryCount; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lhNameLen = buf.readUInt16LE(localOffset + 26);
    const lhExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    let content = null;
    if (method === 0) content = compData;
    else if (method === 8) content = zlib.inflateRawSync(compData);
    if (content) files.set(name, content);
  }
  return files;
}

// ==================== XLSX GENERATOR (PRE-FILLED PROCUREMENT TEMPLATE, ZERO PRICES) ====================
function xmlEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnesc(s) {
  return String(s == null ? '' : s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function colLetter(idx) {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function colIndexFromRef(ref) {
  const m = String(ref || '').match(/^([A-Z]+)/i);
  if (!m) return -1;
  const letters = m[1].toUpperCase();
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return n - 1;
}

function buildWorksheetXml({ headers, rows, colWidths = [], editCols = new Set(), freezeHeader = true }) {
  const colsXml = colWidths.length
    ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : '';
  const sheetViews = freezeHeader
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';

  const rowXmls = [];
  // Row 1: Headers (style 1 = teal header, style 2 = amber editable header)
  const hdrCells = headers.map((h, ci) => {
    const ref = `${colLetter(ci)}1`;
    const style = editCols.has(ci) ? 2 : 1;
    return `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${xmlEsc(h)}</t></is></c>`;
  });
  rowXmls.push(`<row r="1" ht="24" customHeight="1">${hdrCells.join('')}</row>`);

  // Data rows
  rows.forEach((row, ri) => {
    const rNum = ri + 2;
    const cells = row.map((val, ci) => {
      const ref = `${colLetter(ci)}${rNum}`;
      const style = editCols.has(ci) ? 4 : 3;
      if (typeof val === 'number' && Number.isFinite(val)) {
        return `<c r="${ref}" s="${style}"><v>${val}</v></c>`;
      }
      const txt = val == null ? '' : String(val);
      return `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${xmlEsc(txt)}</t></is></c>`;
    });
    rowXmls.push(`<row r="${rNum}" ht="20" customHeight="1">${cells.join('')}</row>`);
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${sheetViews}
  <sheetFormatPr defaultRowHeight="20"/>
  ${colsXml}
  <sheetData>${rowXmls.join('')}</sheetData>
</worksheet>`;
}

export function buildTemplateXlsx({ orders = [], stageLabelMap = {} }) {
  const headers = [
    '采购单号',
    'SKU',
    '编号',
    '下单日期',
    '中文品名',
    '季节',
    '待到货',
    '供应商(可改)',
    '物流跟进状态(可改)',
    '预计到货日(可改)',
    '工厂/物流备注(可改)',
  ];
  const colWidths = [16, 18, 12, 13, 30, 12, 10, 14, 18, 17, 28];
  const editCols = new Set([7, 8, 9, 10]);

  const rows = orders.map((o) => [
    o.sn,
    o.sku,
    o.code,
    o.orderDate || '',
    o.cnName || '',
    o.seasonName || '',
    Number(o.wait || 0),
    o.supplier || '',
    stageLabelMap[o.stage] || '已下单',
    o.eta || '',
    o.note || '',
  ]);

  const sheet1Xml = buildWorksheetXml({ headers, rows, colWidths, editCols, freezeHeader: true });

  const guideHeaders = ['填写项', '说明与可选值'];
  const guideRows = [
    ['定位方式', '系统优先按「采购单号 + SKU」精确匹配；如果只填「采购单号」不填 SKU，会自动批量更新该采购单下的全部未到货商品。'],
    ['供应商(可改)', '可填写如：YM（米）、FK（康）、SW（吾）、XHS（鑫）、YM（云美）、YF（梵）、YBH（伊）等（留空则保持原值不变）。'],
    ['物流跟进状态(可改)', '可选填写：已下单、排单中、生产中、质检/包装、待发货、已发国内仓、已到货、已结单（留空则保持原状态不变）。'],
    ['预计到货日(可改)', '支持格式：2026-12-25、2026/12/25、12-25 或直接用 Excel 日期格式（留空保持不变，填「清空」可清除原日期）。'],
    ['工厂/物流备注(可改)', '填写工厂交期说明或快递单号（留空保持原备注不变）。'],
    ['重要提醒', '本模板与导入全程隐藏采购单价/金额；直接修改后保存为 .xlsx 或 .csv 上传导入即可（导入前会先预览变更再确认）。'],
  ];
  const sheet2Xml = buildWorksheetXml({
    headers: guideHeaders,
    rows: guideRows,
    colWidths: [22, 84],
    editCols: new Set(),
    freezeHeader: true,
  });

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="11"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF7C2D12"/><name val="Microsoft YaHei"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0D7A6F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFBEB"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD6D3C9"/></left>
      <right style="thin"><color rgb="FFD6D3C9"/></right>
      <top style="thin"><color rgb="FFD6D3C9"/></top>
      <bottom style="thin"><color rgb="FFD6D3C9"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="49" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="49" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="采购跟单导入模板" sheetId="1" r:id="rId1"/>
    <sheet name="填写说明" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return createZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRelsXml },
    { name: 'xl/styles.xml', data: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', data: sheet2Xml },
  ]);
}

export function buildFbaPlanXlsx({ plan, channels = [], shops = [] }) {
  const shopNameMap = Object.fromEntries((shops || []).map((s) => [s.id, s.name]));
  const headers = [
    '店铺',
    'MSKU',
    '本地SKU',
    '国内仓实物',
    'FBM预留',
    '计划总发',
    ...channels.map((c) => c.label),
    '计划后余留',
    '单重(g)',
    '总重(kg)',
    '多店铺',
    '双SKU',
    '季节',
    '品名',
    '备注',
  ];
  const colWidths = [14, 24, 20, 11, 10, 10, ...channels.map(() => 13), 12, 10, 10, 8, 8, 10, 32, 22];
  const editCols = new Set(channels.map((_, idx) => 6 + idx));

  const rows = (plan.items || []).map((r) => [
    shopNameMap[r.shop] || r.shop,
    r.msku || '',
    r.sku || '',
    Number(r.physicalQty || 0),
    Number(r.fbmReserveQty || 0),
    Number(r.rowTotal || 0),
    ...channels.map((c) => Number(r.channels?.[c.id] || 0)),
    Number(r.remainingAfterPlan || 0),
    Number(r.weightG || 150),
    Number(r.rowWeightKg || 0),
    r.multiShop ? '是' : '',
    r.dualSku ? '是' : '',
    r.season || '',
    r.name || '',
    r.note || '',
  ]);

  const sheet1Xml = buildWorksheetXml({ headers, rows, colWidths, editCols, freezeHeader: true });

  // Sheet 2: Packing & Linked Shipments Summary
  const packHeaders = ['店铺', '渠道', '计划总件数', '总重(kg)', '预计箱数', '单箱均重(kg)', '整箱实发', '零头余数(回流本地)', '箱重提示'];
  const packRows = [];
  for (const s of shops || []) {
    for (const c of channels || []) {
      const p = plan.packingByShopChannel?.[s.id]?.[c.id];
      if (!p || p.totalQty <= 0) continue;
      packRows.push([
        s.name,
        c.label,
        p.totalQty,
        p.totalKg,
        p.estBoxes,
        p.avgBoxKg,
        p.actualTotalQty,
        p.totalRemainder,
        p.weightWarning || '正常 (11-21kg)',
      ]);
    }
  }
  if ((plan.linkedShipments || []).length) {
    packRows.push(['', '', '', '', '', '', '', '', '']);
    packRows.push(['关联领星货件号', '目的仓', '渠道', '发货日期', '实发件数', '对账状态', '', '', '']);
    for (const ls of plan.linkedShipments) {
      packRows.push([ls.shipmentId, ls.destination || '', ls.channel || '', ls.date || '', Number(ls.totalQty || 0), ls.reconcileStatus || '', '', '', '']);
    }
  }

  const sheet2Xml = buildWorksheetXml({
    headers: packHeaders,
    rows: packRows,
    colWidths: [16, 18, 12, 11, 10, 14, 12, 20, 26],
    editCols: new Set(),
    freezeHeader: true,
  });

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="11"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF7C2D12"/><name val="Microsoft YaHei"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0D7A6F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFBEB"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD6D3C9"/></left>
      <right style="thin"><color rgb="FFD6D3C9"/></right>
      <top style="thin"><color rgb="FFD6D3C9"/></top>
      <bottom style="thin"><color rgb="FFD6D3C9"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="49" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="49" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="FBA出库计划" sheetId="1" r:id="rId1"/>
    <sheet name="分仓配箱与货件" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return createZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRelsXml },
    { name: 'xl/styles.xml', data: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', data: sheet2Xml },
  ]);
}

// ==================== XLSX & CSV PARSER (HANDLES EXCEL/WPS .XLSX + UTF-8/GBK .CSV) ====================
function parseCsvText(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQ = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQ) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { cell += '"'; i++; }
        else inQ = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => String(v || '').trim() !== ''));
}

function parseSharedStrings(xml) {
  const out = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml))) {
    const inner = m[1];
    let txt = '';
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(inner))) {
      txt += xmlUnesc(tm[1]);
    }
    out.push(txt);
  }
  return out;
}

function parseSheetXml(xml, sharedStrings = []) {
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const rInner = rm[1];
    const rowArr = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let nextIdx = 0;
    while ((cm = cellRe.exec(rInner))) {
      const attrs = cm[1] || '';
      const body = cm[2] || '';
      const refM = attrs.match(/\br="([^"]+)"/);
      const colIdx = refM ? colIndexFromRef(refM[1]) : nextIdx;
      nextIdx = colIdx + 1;
      const typeM = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeM ? typeM[1] : '';

      let val = '';
      if (cellType === 'inlineStr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(body))) val += xmlUnesc(tm[1]);
      } else {
        const vM = body.match(/<v>([\s\S]*?)<\/v>/);
        const rawV = vM ? xmlUnesc(vM[1]) : '';
        if (cellType === 's') {
          val = sharedStrings[Number(rawV)] ?? '';
        } else {
          val = rawV;
        }
      }
      if (colIdx >= 0) rowArr[colIdx] = val;
    }
    if (rowArr.some((v) => String(v == null ? '' : v).trim() !== '')) {
      rows.push(rowArr.map((v) => (v == null ? '' : String(v))));
    }
  }
  return rows;
}

export function parseSpreadsheetBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) {
    throw new Error('上传的文件为空');
  }
  // Check ZIP signature for .xlsx
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const files = readZipEntries(buf);
    const ssBuf = files.get('xl/sharedStrings.xml');
    const sharedStrings = ssBuf ? parseSharedStrings(ssBuf.toString('utf8')) : [];
    const sheetBuf =
      files.get('xl/worksheets/sheet1.xml') ||
      [...files.entries()].find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))?.[1];
    if (!sheetBuf) throw new Error('Excel 文件中未找到有效工作表');
    const matrix = parseSheetXml(sheetBuf.toString('utf8'), sharedStrings);
    if (!matrix.length) throw new Error('Excel 表格内容为空');
    return { headers: matrix[0], rows: matrix.slice(1) };
  }

  // Otherwise parse CSV (try UTF-8 first, fallback to GBK if replacement char appears)
  let text = buf.toString('utf8');
  if (text.includes('\uFFFD')) {
    try {
      text = new TextDecoder('gbk').decode(buf);
    } catch {
      // keep utf8
    }
  }
  const matrix = parseCsvText(text);
  if (!matrix.length) throw new Error('CSV 表格内容为空');
  return { headers: matrix[0], rows: matrix.slice(1) };
}

// ==================== FRIENDLY FIELD NORMALIZERS ====================
const STAGE_ALIASES = [
  ['closed', /^(已结单|结单|已完结|完结|closed)$/i],
  ['arrived', /^(已到货|到货|已入库|入库|已完成|完成|arrived)$/i],
  ['shipped_cn', /^(已发国内仓|已发货|发国内仓|已发出|已出货|在途|shipped_cn|shipped)$/i],
  ['ready_ship', /^(待发货|待发|待出货|准备发货|ready_ship)$/i],
  ['packing', /^(质检\/包装|质检包装|质检|包装|打包|打包中|packing)$/i],
  ['producing', /^(生产中|生产|制作中|大货生产|producing)$/i],
  ['scheduling', /^(排单中|排单|已排单|安排生产|scheduling)$/i],
  ['ordered', /^(已下单|下单|待排单|ordered)$/i],
];

export function normalizeStageInput(raw) {
  const s = String(raw == null ? '' : raw)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
    .trim();
  if (!s) return { empty: true, value: undefined };
  for (const [id, re] of STAGE_ALIASES) {
    if (re.test(s)) return { empty: false, value: id };
  }
  return { empty: false, invalid: true, raw: s };
}

export function normalizeDateInput(raw, baseDate = '') {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { empty: true, value: undefined };
  if (/^(清空|清除|无|-|none|clear)$/i.test(s)) return { empty: false, value: '' };

  // Excel serial date number (e.g. 46381 -> 2026-12-25)
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (num >= 40000 && num <= 60000) {
      const ms = Date.UTC(1899, 11, 30) + Math.round(num) * 86400 * 1000;
      return { empty: false, value: new Date(ms).toISOString().slice(0, 10) };
    }
  }

  // YYYY-MM-DD / YYYY/M/D / YYYY.M.D
  const ymd = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/);
  if (ymd) {
    const y = Number(ymd[1]), m = Number(ymd[2]), d = Number(ymd[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { empty: false, value: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
    }
  }

  // YYYYMMDD
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    const y = Number(compact[1]), m = Number(compact[2]), d = Number(compact[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { empty: false, value: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
    }
  }

  // MM-DD / MM/DD / M月D日 (use current year from baseDate)
  const md = s.match(/^(\d{1,2})[-/.月](\d{1,2})日?$/);
  if (md) {
    const refYear = Number((baseDate || new Date().toISOString().slice(0, 10)).slice(0, 4));
    const m = Number(md[1]), d = Number(md[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { empty: false, value: `${refYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
    }
  }

  return { empty: false, invalid: true, raw: s };
}
