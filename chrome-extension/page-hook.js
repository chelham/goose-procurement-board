(function () {
  if (window.__GOOSE_BITABLE_HOOK_INSTALLED__) return;
  window.__GOOSE_BITABLE_HOOK_INSTALLED__ = true;

  // Accumulated table metadata & records (merged across paginated loads & live edits)
  const state = {
    fieldsById: {},       // { [fldId]: { id, name, type, optionMap } }
    recordsById: {},      // { [recId]: { id, rawFields } }
    namedRecordsByKey: {},// fallback when payload already uses Chinese column names
    lastEmitSig: '',
  };

  function normKey(s) {
    return String(s || '').replace(/\s+/g, '').toLowerCase();
  }

  function classifyFieldRole(name) {
    const k = normKey(name);
    if (!k) return '';
    if (/^(po号|po单号|采购单号|po|采购订单号)$/.test(k) || (k.includes('po') && k.includes('号'))) return 'sn';
    if (/^(spu|sku|商品编码|款号|产品编码|货号)$/.test(k)) return 'sku';
    if (/^(生产进度|进度|回货进度|物流状态|物流进度|跟进状态|订单状态|状态)$/.test(k)) return 'stageText';
    if (/^(计划到货日期|计划到货时间|预计到货日期|预计到货时间|eta)$/.test(k)) return 'eta';
    if (/^(预计发货时间|预计发货日期|计划发货时间|计划发货日期)$/.test(k)) return 'planShipDate';
    if (/^(实际发货日期|实际发货时间|发货日期|发货时间)$/.test(k)) return 'actualShipDate';
    if (/^(发货数量|实发数量|已发数量)$/.test(k)) return 'shipQty';
    if (/^(供应商|工厂|厂家|供应商简称|供应商名称|合作工厂|supplier|factory|vendor)$/.test(k) || k.includes('供应商')) return 'supplier';
    if (/^(备注|物流单号|快递单号|跟进备注|异常说明|工厂备注)$/.test(k)) return 'remark';
    return '';
  }

  function epochToYmd(num) {
    if (typeof num !== 'number' || !Number.isFinite(num) || num < 1000000000) return '';
    const ms = num < 1e11 ? num * 1000 : num;
    const d = new Date(ms + 8 * 3600 * 1000);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getUTCFullYear();
    if (y < 2020 || y > 2035) return '';
    return d.toISOString().slice(0, 10);
  }

  function unwrapValue(val, fieldMeta, role) {
    if (val == null) return '';
    // Feishu client_vars wraps cell values in { type, value }
    if (typeof val === 'object' && !Array.isArray(val) && 'value' in val) {
      return unwrapValue(val.value, fieldMeta, role);
    }
    if (typeof val === 'number') {
      if (role === 'eta' || role === 'planShipDate' || role === 'actualShipDate' || (fieldMeta && fieldMeta.type === 5)) {
        return epochToYmd(val);
      }
      return String(val);
    }
    if (typeof val === 'string') {
      if (fieldMeta && fieldMeta.optionMap && fieldMeta.optionMap[val]) {
        return fieldMeta.optionMap[val];
      }
      if ((role === 'eta' || role === 'planShipDate' || role === 'actualShipDate') && /^\d{10,13}$/.test(val.trim())) {
        return epochToYmd(Number(val.trim()));
      }
      return val.trim();
    }
    if (Array.isArray(val)) {
      const parts = [];
      for (const item of val) {
        if (item == null) continue;
        if (typeof item === 'string') {
          parts.push((fieldMeta && fieldMeta.optionMap && fieldMeta.optionMap[item]) || item);
        } else if (typeof item === 'number') {
          parts.push(unwrapValue(item, fieldMeta, role));
        } else if (typeof item === 'object') {
          if (typeof item.text === 'string') parts.push(item.text);
          else if (typeof item.name === 'string') parts.push(item.name);
          else if (typeof item.id === 'string' && fieldMeta && fieldMeta.optionMap && fieldMeta.optionMap[item.id]) {
            parts.push(fieldMeta.optionMap[item.id]);
          } else if ('value' in item) {
            parts.push(unwrapValue(item.value, fieldMeta, role));
          }
        }
      }
      return parts.join('').trim();
    }
    if (typeof val === 'object') {
      if (typeof val.text === 'string') return val.text.trim();
      if (typeof val.name === 'string') return val.name.trim();
    }
    return '';
  }

  function registerFieldObj(f) {
    if (!f || typeof f !== 'object') return;
    const id = String(f.id || f.field_id || f.fieldId || '').trim();
    const name = String(f.name || f.field_name || f.fieldName || '').trim();
    if (!id || !name) return;
    const optionMap = {};
    const opts = (f.property && Array.isArray(f.property.options))
      ? f.property.options
      : (Array.isArray(f.options) ? f.options : []);
    for (const op of opts) {
      if (op && op.id && op.name) optionMap[String(op.id)] = String(op.name);
    }
    state.fieldsById[id] = {
      id,
      name,
      type: Number(f.type || 0),
      role: classifyFieldRole(name),
      optionMap,
    };
  }

  function extractFromObject(root, depth) {
    if (!root || typeof root !== 'object' || depth > 7) return false;
    let foundAnything = false;

    // Pattern A: fieldMap + recordMap (Feishu Bitable client_vars / block / table snapshot)
    if (root.fieldMap && typeof root.fieldMap === 'object' && !Array.isArray(root.fieldMap)) {
      for (const k of Object.keys(root.fieldMap)) {
        const f = root.fieldMap[k];
        if (f && typeof f === 'object') {
          registerFieldObj(Object.assign({ id: k }, f));
          foundAnything = true;
        }
      }
    }
    if (Array.isArray(root.fields) && root.fields.length && root.fields[0] && (root.fields[0].field_name || root.fields[0].name)) {
      for (const f of root.fields) {
        registerFieldObj(f);
        foundAnything = true;
      }
    }
    if (root.recordMap && typeof root.recordMap === 'object' && !Array.isArray(root.recordMap)) {
      for (const recId of Object.keys(root.recordMap)) {
        const rec = root.recordMap[recId];
        if (rec && typeof rec === 'object') {
          const rf = rec.fields || rec;
          if (rf && typeof rf === 'object') {
            state.recordsById[recId] = Object.assign({}, state.recordsById[recId] || {}, rf);
            foundAnything = true;
          }
        }
      }
    }

    // Pattern B: records / items array (e.g. [{ record_id, fields: {...} }])
    const arr = Array.isArray(root.records) ? root.records : (Array.isArray(root.items) ? root.items : null);
    if (arr && arr.length && arr[0] && typeof arr[0] === 'object' && arr[0].fields && typeof arr[0].fields === 'object') {
      for (let i = 0; i < arr.length; i++) {
        const rec = arr[i];
        const recId = String(rec.record_id || rec.recordId || rec.id || ('idx_' + i));
        const keys = Object.keys(rec.fields);
        const looksById = keys.some(function (k) { return Boolean(state.fieldsById[k]) || /^fld[a-zA-Z0-9]+$/.test(k); });
        if (looksById) {
          state.recordsById[recId] = Object.assign({}, state.recordsById[recId] || {}, rec.fields);
        } else {
          state.namedRecordsByKey[recId] = rec.fields;
        }
        foundAnything = true;
      }
    }

    // Recurse into likely wrapper keys only (avoid scanning giant unrelated subtrees)
    const walkKeys = ['data', 'result', 'client_vars', 'clientVars', 'bitable', 'table', 'tables', 'block', 'blocks', 'snapshot', 'payload'];
    for (const wk of walkKeys) {
      if (root[wk] && typeof root[wk] === 'object') {
        if (Array.isArray(root[wk])) {
          for (let i = 0; i < Math.min(root[wk].length, 15); i++) {
            if (extractFromObject(root[wk][i], depth + 1)) foundAnything = true;
          }
        } else if (wk === 'tables' || wk === 'blocks') {
          const subKeys = Object.keys(root[wk]);
          for (let i = 0; i < Math.min(subKeys.length, 15); i++) {
            if (extractFromObject(root[wk][subKeys[i]], depth + 1)) foundAnything = true;
          }
        } else {
          if (extractFromObject(root[wk], depth + 1)) foundAnything = true;
        }
      }
    }

    return foundAnything;
  }

  function buildCleanRows() {
    const out = [];
    const seen = new Set();

    // 1. Decode fieldId-keyed records using fieldsById
    const hasSnField = Object.values(state.fieldsById).some(function (f) { return f.role === 'sn'; });
    const hasEtaField = Object.values(state.fieldsById).some(function (f) { return f.role === 'eta'; });
    if (hasSnField) {
      for (const recId of Object.keys(state.recordsById)) {
        const rf = state.recordsById[recId];
        if (!rf || typeof rf !== 'object') continue;
        const row = { sn: '', sku: '', supplier: '', stageText: '', planShipDate: '', actualShipDate: '', shipQty: 0, eta: '', hasEtaCol: hasEtaField, remark: '' };
        for (const fldId of Object.keys(rf)) {
          const meta = state.fieldsById[fldId];
          if (!meta || !meta.role) continue;
          const v = unwrapValue(rf[fldId], meta, meta.role);
          if (!v) continue;
          if (meta.role === 'shipQty') {
            const n = Number(String(v).replace(/[^\d.-]/g, ''));
            if (Number.isFinite(n) && n > 0) row.shipQty = Math.round(n);
          } else if (meta.role === 'remark') {
            row.remark = row.remark ? (row.remark + ' ' + v) : v;
          } else {
            row[meta.role] = v;
          }
        }
        if (row.sn && /^PO/i.test(row.sn)) {
          const dedup = row.sn.toUpperCase() + '_' + row.sku.toUpperCase();
          if (!seen.has(dedup)) {
            seen.add(dedup);
            out.push(row);
          }
        }
      }
    }

    // 2. Decode Chinese-named records if present
    for (const recId of Object.keys(state.namedRecordsByKey)) {
      const rf = state.namedRecordsByKey[recId];
      if (!rf || typeof rf !== 'object') continue;
      const hasNamedEta = Object.keys(rf).some(function (c) { return classifyFieldRole(c) === 'eta'; });
      const row = { sn: '', sku: '', supplier: '', stageText: '', planShipDate: '', actualShipDate: '', shipQty: 0, eta: '', hasEtaCol: hasNamedEta, remark: '' };
      for (const colName of Object.keys(rf)) {
        const role = classifyFieldRole(colName);
        if (!role) continue;
        const v = unwrapValue(rf[colName], null, role);
        if (!v) continue;
        if (role === 'shipQty') {
          const n = Number(String(v).replace(/[^\d.-]/g, ''));
          if (Number.isFinite(n) && n > 0) row.shipQty = Math.round(n);
        } else {
          row[role] = v;
        }
      }
      if (row.sn && /^PO/i.test(row.sn)) {
        const dedup = row.sn.toUpperCase() + '_' + row.sku.toUpperCase();
        if (!seen.has(dedup)) {
          seen.add(dedup);
          out.push(row);
        }
      }
    }

    return out;
  }

  let emitTimer = null;
  function scheduleEmit() {
    clearTimeout(emitTimer);
    emitTimer = setTimeout(function () {
      const rows = buildCleanRows();
      const fieldNames = Object.values(state.fieldsById).map(function (f) { return f.name; }).filter(Boolean);
      if (!rows.length && !fieldNames.length) return;
      const sig = rows.length + ':' + rows.map(function (r) {
        return [r.sn, r.sku, r.supplier || '', r.stageText, r.eta, r.actualShipDate, r.planShipDate, r.shipQty, r.remark].join('|');
      }).join('\n');
      if (sig === state.lastEmitSig) return;
      state.lastEmitSig = sig;
      window.postMessage({
        __GOOSE_BITABLE_SYNC__: true,
        type: 'RECORDS',
        rows,
        fieldNames,
        tableUrl: location.href,
        capturedAt: new Date().toISOString(),
      }, '*');
    }, 350);
  }

  function inspectJsonText(url, txt) {
    if (!txt || txt.length < 40 || txt.length > 15 * 1024 * 1024) return;
    if (txt[0] !== '{' && txt[0] !== '[') return;
    // Quick pre-filter: only parse JSON that looks like Bitable metadata/records
    if (!/(fieldMap|recordMap|"fields"|"records"|PO26|PO25|PO27|生产进度|计划到货)/.test(txt)) return;
    try {
      const parsed = JSON.parse(txt);
      if (extractFromObject(parsed, 0)) {
        scheduleEmit();
      }
    } catch {}
  }

  // Passive read-only observer on window.fetch
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function () {
      const url = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url) || '';
      const p = origFetch.apply(this, arguments);
      if (/bitable|client_vars|records|table|base/i.test(url)) {
        p.then(function (res) {
          try {
            if (res && res.ok && typeof res.clone === 'function') {
              res.clone().text().then(function (txt) { inspectJsonText(url, txt); }).catch(function () {});
            }
          } catch {}
        }).catch(function () {});
      }
      return p;
    };
  }

  // Passive read-only observer on XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__gooseUrl = String(url || '');
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    const xhr = this;
    const url = xhr.__gooseUrl || '';
    if (/bitable|client_vars|records|table|base/i.test(url)) {
      xhr.addEventListener('load', function () {
        try {
          if (xhr.status >= 200 && xhr.status < 300 && (!xhr.responseType || xhr.responseType === 'text')) {
            inspectJsonText(url, xhr.responseText);
          }
        } catch {}
      });
    }
    return origSend.apply(this, arguments);
  };

  // Allow content.js to request a fresh re-emit anytime
  window.addEventListener('message', function (ev) {
    if (ev.source !== window || !ev.data || !ev.data.__GOOSE_BITABLE_CMD__) return;
    if (ev.data.type === 'REQUEST_STATE') {
      state.lastEmitSig = '';
      scheduleEmit();
    }
  });
})();
