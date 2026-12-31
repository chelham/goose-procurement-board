/* Goose Supply Chain Board v2.1 — Section 2 (Warehouse Stock & FBA/FBM Split) & Section 3 (Excel-style FBA Outbound Plan) */
(function () {
  const SC = {
    activeTab: 'procurement', // procurement | warehouse | fba-plan
    whData: null,
    planData: null,
    whFilter: 'all', // all | instock | over | erp_diff | urgent
    whSeason: 'all',
    whSubTab: 'stock', // stock | snapshots | shipments | ledger
    whSearch: '',
    selectedPlanId: '',
    planShopFilter: 'all', // all | giga | ingozen
    planSeason: 'all',
    planSearch: '',
    loading: false,
  };

  function scEsc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function scToast(msg) {
    if (typeof window.toast === 'function') window.toast(msg);
  }

  function scPerms() {
    const sess = (window.BOARD && window.BOARD.session) || (SC.whData && SC.whData.session) || {};
    return sess.permissions || {};
  }

  function fmtTimeShort(iso) {
    if (!iso) return '-';
    try {
      const d = new Date(iso);
      return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    } catch {
      return String(iso).slice(0, 16);
    }
  }

  function thumbHtml(pic, code, sku, size) {
    const sz = size || 38;
    if (pic) {
      return '<img class="th" src="' + scEsc(pic) + '" style="width:' + sz + 'px;height:' + sz + 'px;cursor:zoom-in" loading="lazy" onclick="openLbUrl(\'' + scEsc(pic) + '\',\'' + scEsc(sku || code) + '\')" />';
    }
    return '<div class="thp" style="width:' + sz + 'px;height:' + sz + 'px;display:grid;place-items:center;font-size:10px">' + scEsc(String(code || sku || '').slice(-3)) + '</div>';
  }

  function renderSeasonPills(items, seasons, activeSeason, onClickFnName) {
    const counts = {};
    (items || []).forEach(function (it) {
      const sid = it.seasonId || 'evergreen';
      counts[sid] = (counts[sid] || 0) + 1;
    });
    const list = (seasons || []).filter(function (se) { return (counts[se.id] || 0) > 0; });
    return '<div class="pills" style="margin-top:8px">'
      + '<span class="sub b">节日/季节：</span>'
      + '<button class="pill ' + (activeSeason === 'all' ? 'on-ac' : '') + '" onclick="SC_API.' + onClickFnName + '(\'all\')">全部季节 (' + (items || []).length + ')</button>'
      + list.map(function (se) {
        return '<button class="pill ' + (activeSeason === se.id ? 'on-ac' : '') + '" onclick="SC_API.' + onClickFnName + '(\'' + scEsc(se.id) + '\')">' + scEsc(se.name) + ' <span class="pcnt">' + counts[se.id] + '</span></button>';
      }).join('')
      + '</div>';
  }

  async function apiJson(url, opts) {
    const res = await fetch(url, opts);
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) {
      throw new Error(json.error || json.detail || ('HTTP ' + res.status));
    }
    return json;
  }

  async function loadSupplyChainData(quiet) {
    try {
      const [wh, fp] = await Promise.all([
        apiJson('/api/warehouse'),
        apiJson('/api/fba-plans'),
      ]);
      SC.whData = wh;
      SC.planData = fp;
      if (!SC.selectedPlanId && fp.plans && fp.plans.length) {
        SC.selectedPlanId = fp.plans[0].id;
      }
      updateTabBadges();
      if (SC.activeTab === 'warehouse') renderWarehouse();
      if (SC.activeTab === 'fba-plan') renderFbaPlan();
    } catch (err) {
      if (!quiet) scToast('加载仓库/计划数据失败：' + err.message);
    }
  }

  function updateTabBadges() {
    const whBadge = document.getElementById('tabBadgeWh');
    const planBadge = document.getElementById('tabBadgePlan');
    if (whBadge && SC.whData && SC.whData.summary) {
      const alertCnt = Number(SC.whData.summary.pendingAnomalyCount || 0) + Number(SC.whData.summary.overAllocatedCount || 0);
      if (alertCnt > 0) {
        whBadge.textContent = String(alertCnt);
        whBadge.style.display = 'inline-flex';
      } else {
        whBadge.style.display = 'none';
      }
    }
    if (planBadge && SC.planData && Array.isArray(SC.planData.plans)) {
      const activeCnt = SC.planData.plans.filter((p) => p.status === 'draft' || p.status === 'locked').length;
      if (activeCnt > 0) {
        planBadge.textContent = String(activeCnt);
        planBadge.style.display = 'inline-flex';
      } else {
        planBadge.style.display = 'none';
      }
    }
  }

  function switchMainTab(tab) {
    SC.activeTab = tab;
    const procEl = document.getElementById('app');
    const whEl = document.getElementById('warehouseApp');
    const planEl = document.getElementById('fbaPlanApp');
    if (procEl) procEl.style.display = tab === 'procurement' ? '' : 'none';
    if (whEl) whEl.style.display = tab === 'warehouse' ? '' : 'none';
    if (planEl) planEl.style.display = tab === 'fba-plan' ? '' : 'none';

    document.querySelectorAll('.main-tab').forEach(function (el) {
      el.classList.toggle('on', el.getAttribute('data-tab') === tab);
    });

    if (tab === 'warehouse') {
      if (!SC.whData) loadSupplyChainData(false);
      else renderWarehouse();
    } else if (tab === 'fba-plan') {
      if (!SC.planData) loadSupplyChainData(false);
      else renderFbaPlan();
    }
  }

  // ==================== SECTION 2: WAREHOUSE STOCK & FBA/FBM SPLIT ====================
  function renderWarehouse() {
    const el = document.getElementById('warehouseApp');
    if (!el) return;
    if (!SC.whData) {
      el.innerHTML = '<div class="card c-pad sub">⏳ 正在加载国内仓鹅服库存账本...</div>';
      return;
    }

    const d = SC.whData;
    const s = d.summary || {};
    const perms = scPerms();
    const canWh = Boolean(perms.warehouse);
    const canFbm = Boolean(perms.fbmReserve);
    const canSync = Boolean(perms.sync);

    const kpiHtml = '<div class="kpi-grid" style="grid-template-columns:repeat(6,minmax(0,1fr))">'
      + '<div class="stat-box"><div class="l">国内仓实物总库存</div><div class="v tnum">' + Number(s.totalPhysicalQty || 0).toLocaleString('en-US') + '</div><div class="sub">有库存 ' + (s.inStockSkus || 0) + ' / ' + (s.totalSkus || 0) + ' 款鹅服</div></div>'
      + '<div class="stat-box"><div class="l">FBM 安全预留池</div><div class="v tnum tt">' + Number(s.totalFbmReserveQty || 0).toLocaleString('en-US') + '</div><div class="sub">国内直发预留保护</div></div>'
      + '<div class="stat-box"><div class="l">FBA 计划预占</div><div class="v tnum" style="color:var(--in)">' + Number(s.totalFbaPlannedQty || 0).toLocaleString('en-US') + '</div><div class="sub">同店同 SKU 取计划余量与货件预占较大值</div></div>'
      + '<div class="stat-box"><div class="l">当地可分配余留</div><div class="v tnum tok">' + Number(s.totalFreeQty || 0).toLocaleString('en-US') + '</div><div class="sub">' + (s.overAllocatedCount > 0 ? ('<span class="td b">⚠️ ' + s.overAllocatedCount + ' 款超分</span>') : '余留充足无超分') + '</div></div>'
      + '<div class="stat-box" style="' + (s.pendingAnomalyCount > 0 ? 'border-color:#FDA29B;background:var(--dg-bg)' : '') + '"><div class="l">待复核领星出库异常</div><div class="v tnum ' + (s.pendingAnomalyCount > 0 ? 'td' : 'tok') + '">' + (s.pendingAnomalyCount || 0) + '</div><div class="sub">差异货件自动拦截</div></div>'
      + '<div class="stat-box"><div class="l">ERP 账实差异款</div><div class="v tnum ' + (s.erpMismatchCount > 0 ? 'tw' : '') + '">' + (s.erpMismatchCount || 0) + '</div><div class="sub">领星同步 ' + fmtTimeShort(d.lastWarehouseSyncAt) + '</div></div>'
      + '</div>';

    // Pending Lingxing Shipment Anomaly Interception Card
    let anomalyHtml = '';
    const anomalies = d.pendingAnomalies || [];
    if (anomalies.length > 0) {
      anomalyHtml = '<div class="card" style="border-color:#FDA29B">'
        + '<div class="c-head" style="background:var(--dg-bg)"><h2 class="td">🚨 待仓管复核的领星 FBA 出库异常（' + anomalies.length + ' 笔已拦截，未盲扣国内仓库存）</h2>'
        + '<span class="sub">防领星出库选错/超发/串码：核对无误点「确认扣账」，确系 ERP 错误点「标记错误忽略」</span></div>'
        + '<div class="c-pad" style="display:flex;flex-direction:column;gap:8px">'
        + anomalies.map(function (a) {
          const itemsTxt = (a.items || []).map(function (it) {
            return '<span class="tag tag-n">' + scEsc(it.sku) + ' × ' + it.qty + '</span>';
          }).join(' ');
          return '<div style="padding:10px 12px;border:1px solid #FECDD3;border-radius:9px;background:#FFF">'
            + '<div class="row-b">'
            + '<div class="row-w"><span class="b tnum">' + scEsc(a.shipmentId) + '</span>'
            + '<span class="tag tag-in">' + scEsc(a.shop === 'ingozen' ? 'InGozen' : 'Giga') + '</span>'
            + (a.destination ? '<span class="tag tag-n">' + scEsc(a.destination) + '</span>' : '')
            + '<span class="sub">' + scEsc(a.date) + '</span></div>'
            + (canWh
              ? ('<div class="row-w">'
                + (a.dispatched && !a.unmappedMskus?.length ? '<button class="btn btn-sm btn-p" onclick="SC_API.resolveAnomaly(\'' + scEsc(a.shipmentId) + '\',\'confirm\')">✅ 按实发确认扣账并记余留</button>' : '')
                + '<button class="btn btn-sm" style="color:var(--dg);border-color:#FDA29B" onclick="SC_API.resolveAnomaly(\'' + scEsc(a.shipmentId) + '\',\'ignore_error\')">🚫 标记领星出库错误(不扣)</button>'
                + '</div>')
              : '<span class="sub">请【仓管】或【管理员】登录后复核</span>')
            + '</div>'
            + '<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:5px">' + itemsTxt + '</div>'
            + '<div class="td" style="margin-top:6px;font-size:12px">⚠️ ' + (a.diffReasons || []).map(scEsc).join(' ｜ ') + '</div>'
            + '</div>';
        }).join('')
        + '</div></div>';
    }

    // Toolbar
    const toolbarHtml = '<div class="card c-pad">'
      + '<div class="row-b">'
      + '<div class="pills">'
      + '<button class="pill ' + (SC.whSubTab === 'stock' ? 'on' : '') + '" onclick="SC_API.setWhSubTab(\'stock\')">🏭 实时分流库存表</button>'
      + '<button class="pill ' + (SC.whSubTab === 'snapshots' ? 'on' : '') + '" onclick="SC_API.setWhSubTab(\'snapshots\')">📋 当日余留库存快照 (' + (d.dailySnapshots || []).length + ')</button>'
      + '<button class="pill ' + (SC.whSubTab === 'shipments' ? 'on' : '') + '" onclick="SC_API.setWhSubTab(\'shipments\')">🚚 领星货件对账 (' + (d.recentShipments || []).length + ')</button>'
      + '<button class="pill ' + (SC.whSubTab === 'ledger' ? 'on' : '') + '" onclick="SC_API.setWhSubTab(\'ledger\')">📜 库存流水账本</button>'
      + '</div>'
      + '<div class="row-w">'
      + (canSync ? '<button class="btn btn-sm btn-p" id="btnWhSync" onclick="SC_API.syncWarehouse()">🔄 抓取领星当天货件 & 库存</button>' : '')
      + ((canWh || perms.fbaPlan) ? '<button class="btn btn-sm btn-soft" onclick="SC_API.takeSnapshot()">📸 手动记录余留快照</button>' : '')
      + (perms.feishu ? '<button class="btn btn-sm" onclick="SC_API.pushWarehouseFeishu()">📨 推余留库存到飞书</button>' : '')
      + '</div>'
      + '</div>'
      + (d.lastSyncError ? ('<div class="sub tw" style="margin-top:6px">提示：' + scEsc(d.lastSyncError) + '</div>') : '')
      + '</div>';

    let bodyHtml = '';
    if (SC.whSubTab === 'stock') {
      const q = SC.whSearch.trim().toLowerCase();
      const baseFiltered = (d.items || []).filter(function (it) {
        if (SC.whFilter === 'instock' && it.physicalQty <= 0 && it.incomingPoQty <= 0) return false;
        if (SC.whFilter === 'over' && !it.overAllocated) return false;
        if (SC.whFilter === 'erp_diff' && (it.erpDiff == null || it.erpDiff === 0)) return false;
        if (SC.whFilter === 'urgent' && !(it.deadlineInfo && (it.deadlineInfo.urgency === 'urgent' || it.deadlineInfo.urgency === 'expired'))) return false;
        if (q) {
          const hay = (it.sku + ' ' + it.code + ' ' + it.name + ' ' + it.seasonName + ' ' + it.season + ' ' + it.gigaMsku + ' ' + it.ingozenMsku).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const filtered = baseFiltered.filter(function (it) {
        return SC.whSeason === 'all' || (it.seasonId || 'evergreen') === SC.whSeason;
      });

      bodyHtml = '<div class="card">'
        + '<div class="c-pad" style="border-bottom:1px solid var(--line)">'
        + '<div class="row-b">'
        + '<div class="pills">'
        + '<button class="pill ' + (SC.whFilter === 'all' ? 'on' : '') + '" onclick="SC_API.setWhFilter(\'all\')">全部鹅服 (' + (d.items || []).length + ')</button>'
        + '<button class="pill ' + (SC.whFilter === 'instock' ? 'on-ac' : '') + '" onclick="SC_API.setWhFilter(\'instock\')">有库存/在途</button>'
        + '<button class="pill ' + (SC.whFilter === 'over' ? 'on-dg' : '') + '" onclick="SC_API.setWhFilter(\'over\')">超分配预警 (' + (s.overAllocatedCount || 0) + ')</button>'
        + '<button class="pill ' + (SC.whFilter === 'erp_diff' ? 'on-ac' : '') + '" onclick="SC_API.setWhFilter(\'erp_diff\')">ERP账实差异 (' + (s.erpMismatchCount || 0) + ')</button>'
        + '<button class="pill ' + (SC.whFilter === 'urgent' ? 'on-dg' : '') + '" onclick="SC_API.setWhFilter(\'urgent\')">临近过季/截单</button>'
        + '</div>'
        + '<input class="ctl" style="width:240px" placeholder="搜索鹅服 SKU / MSKU / 季节 / 品名..." value="' + scEsc(SC.whSearch) + '" oninput="SC_API.setWhSearch(this.value)" />'
        + '</div>'
        + renderSeasonPills(baseFiltered, d.seasons, SC.whSeason, 'setWhSeason')
        + '</div>'
        + '<div class="tw"><table class="ct"><thead><tr>'
        + '<th>产品图 / 鹅服 SKU / 品名</th>'
        + '<th>节日/季节 &amp; 截单预警</th>'
        + '<th>国内仓实物</th>'
        + '<th>FBM 安全预留</th>'
        + '<th>FBA 计划预占</th>'
        + '<th>当地可分配余留</th>'
        + '<th>采购待到</th>'
        + '<th>今日实发(FBA/FBM)</th>'
        + '<th>领星ERP账面</th>'
        + '<th>操作</th>'
        + '</tr></thead><tbody>'
        + filtered.slice(0, 220).map(function (it) {
          const pic = thumbHtml(it.pic, it.code, it.sku, 40);
          const flags = (it.multiShop ? '<span class="tag tag-in" title="Giga与InGozen共用此国内仓SKU">多店铺</span> ' : '')
            + (it.dualSku ? '<span class="tag tag-wn" title="存在双SKU映射，领星出库需防串码">双SKU</span>' : '');
          const dl = it.deadlineInfo
            ? ('<div style="font-size:11px;margin-top:2px" class="' + (it.deadlineInfo.urgency === 'urgent' || it.deadlineInfo.urgency === 'expired' ? 'td b' : 'sub') + '">'
              + (it.deadlineInfo.daysLeft < 0 ? ('过截单' + Math.abs(it.deadlineInfo.daysLeft) + '天') : ('美西截单剩' + it.deadlineInfo.daysLeft + '天')) + '</div>')
            : '';
          const shopSplit = Object.entries(it.fbaPlannedByShop || {}).map(function (kv) {
            return (kv[0] === 'ingozen' ? 'IG:' : 'Giga:') + kv[1];
          }).join(' / ');
          const erpHtml = it.erpStockQty == null
            ? '<span class="sub">未同步</span>'
            : ('<span class="tnum">' + it.erpStockQty + '</span>'
              + (it.erpDiff !== 0 ? (' <span class="tag ' + (it.erpDiff > 0 ? 'tag-wn' : 'tag-dg') + '">差' + (it.erpDiff > 0 ? '+' : '') + it.erpDiff + '</span>') : ' <span class="tag tag-ok">一致</span>'));

          return '<tr style="' + (it.overAllocated ? 'background:#FEF2F2' : '') + '">'
            + '<td><div class="row-w" style="flex-wrap:nowrap">' + pic + '<div style="min-width:0"><div class="b tnum">' + scEsc(it.sku) + ' ' + flags + '</div>'
            + '<div class="sub" style="max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + scEsc(it.name) + '">' + scEsc(it.name || '-') + '</div></div></div></td>'
            + '<td><span class="tag tag-n">' + scEsc(it.seasonName || it.season || '四季/常规') + '</span>' + dl + '</td>'
            + '<td class="tnum b" style="font-size:14px">' + it.physicalQty + (it.lastCountedAt ? '<div class="sub" style="font-size:10.5px">已盘点</div>' : '') + '</td>'
            + '<td>' + (canFbm
              ? ('<input type="number" min="0" class="ctl tnum" style="width:74px" value="' + it.fbmReserveQty + '" onchange="SC_API.saveFbmReserve(\'' + scEsc(it.sku) + '\', this.value)" />')
              : ('<span class="tnum b tt">' + it.fbmReserveQty + '</span>')) + '</td>'
            + '<td class="tnum">' + (it.fbaPlannedQty > 0 ? ('<span class="b" style="color:var(--in)">' + it.fbaPlannedQty + '</span><div class="sub" style="font-size:10.5px">' + scEsc(shopSplit) + (it.erpReservedQty ? '<br>含领星 ' + it.erpReservedQty + ' 件' : '') + '</div>') : '<span class="sub">0</span>') + '</td>'
            + '<td class="tnum b" style="font-size:14px;color:' + (it.overAllocated ? 'var(--dg)' : 'var(--ok)') + '">' + it.availableForFba + (it.overAllocated ? '<div class="td" style="font-size:10.5px">超分配!</div>' : '') + '</td>'
            + '<td class="tnum">' + (it.incomingPoQty > 0 ? ('<span class="tag tag-ac">+' + it.incomingPoQty + '</span>') : '<span class="sub">-</span>') + '</td>'
            + '<td class="tnum">' + (it.todayFbaShipped || it.todayFbmShipped ? ('FBA ' + it.todayFbaShipped + ' / FBM ' + it.todayFbmShipped) : '<span class="sub">-</span>') + '</td>'
            + '<td>' + erpHtml + '</td>'
            + '<td>' + (canWh
              ? ('<button class="btn btn-sm" onclick="SC_API.promptStockAdjust(\'' + scEsc(it.sku) + '\',' + it.physicalQty + ')">盘点/调账</button>')
              : '<span class="sub">只读</span>') + '</td>'
            + '</tr>';
        }).join('')
        + '</tbody></table></div></div>';
    } else if (SC.whSubTab === 'snapshots') {
      const snaps = d.dailySnapshots || [];
      bodyHtml = snaps.length === 0
        ? '<div class="card c-pad sub" style="text-align:center;padding:30px">暂无余留库存快照。点击上方「🔄 抓取领星当天货件 & 库存」或「📸 手动记录余留快照」即可自动沉淀每日余留记录。</div>'
        : snaps.map(function (sn) {
          return '<div class="card" style="margin-bottom:10px">'
            + '<div class="c-head"><div class="row-w"><span class="b">' + scEsc(sn.date) + '</span>'
            + '<span class="tag tag-ac">' + scEsc(sn.trigger) + '</span>'
            + '<span class="sub">' + fmtTimeShort(sn.time) + ' · ' + scEsc(sn.actor) + '</span></div>'
            + '<div class="row-w"><span class="tag tag-in">实发 ' + sn.totalShipped + ' 件</span><span class="tag tag-ok">当地余留 ' + sn.totalRemaining + ' 件</span></div></div>'
            + '<div class="tw"><table class="ct"><thead><tr><th>SKU</th><th>季节</th><th>出库前</th><th>本次FBA实发</th><th>当地余留库存</th><th>FBM预留</th><th>自由可分配</th><th>领星ERP对比</th></tr></thead><tbody>'
            + (sn.items || []).map(function (x) {
              return '<tr><td class="b tnum">' + scEsc(x.sku) + '</td><td>' + scEsc(x.season || '-') + '</td>'
                + '<td class="tnum">' + x.beforeQty + '</td><td class="tnum b" style="color:var(--in)">-' + x.fbaShippedQty + '</td>'
                + '<td class="tnum b tok">' + x.remainingQty + '</td><td class="tnum tt">' + x.fbmReserveQty + '</td>'
                + '<td class="tnum">' + x.freeQty + '</td>'
                + '<td class="tnum">' + (x.erpQty == null ? '-' : (x.erpQty + (x.diffFromErp ? (' (差' + (x.diffFromErp > 0 ? '+' : '') + x.diffFromErp + ')') : ' (一致)'))) + '</td></tr>';
            }).join('')
            + '</tbody></table></div></div>';
        }).join('');
    } else if (SC.whSubTab === 'shipments') {
      const shs = d.recentShipments || [];
      bodyHtml = '<div class="card"><div class="c-head"><h2>🚚 领星 FBA 货件抓取与对账记录（共 ' + shs.length + ' 笔）</h2></div>'
        + '<div class="tw"><table class="ct"><thead><tr><th>货件号</th><th>日期</th><th>店铺/目的仓</th><th>包含鹅服 SKU</th><th>对账状态</th><th>备注/异常说明</th></tr></thead><tbody>'
        + (shs.length ? shs.map(function (sh) {
          const stTag = sh.reconcileStatus === 'reserved' ? '<span class="tag tag-in">已建货件 · 预占未出库</span>'
            : sh.reconcileStatus === 'cancelled' ? '<span class="tag tag-n">已取消 · 已释放</span>'
            : sh.reconcileStatus === 'auto_matched' ? '<span class="tag tag-ok">自动匹配已扣账</span>'
            : sh.reconcileStatus === 'confirmed' ? '<span class="tag tag-ac">仓管确认扣账</span>'
            : sh.reconcileStatus === 'ignored_erp_error' ? '<span class="tag tag-n">已标记ERP错误(未扣)</span>'
            : '<span class="tag tag-dg">待仓管复核</span>';
          return '<tr><td class="b tnum">' + scEsc(sh.shipmentId) + '</td><td class="tnum">' + scEsc(sh.date) + '</td>'
            + '<td>' + scEsc(sh.shop === 'ingozen' ? 'InGozen' : 'Giga') + (sh.destination ? (' · ' + scEsc(sh.destination)) : '') + '</td>'
            + '<td>' + (sh.items || []).map(function (i) { return '<span class="tag tag-n">' + scEsc(i.sku) + '×' + i.qty + '</span>'; }).join(' ') + '</td>'
            + '<td>' + stTag + '</td>'
            + '<td class="sub">' + scEsc(sh.resolveNote || (sh.diffReasons || []).join('；') || '-') + '</td></tr>';
        }).join('') : '<tr><td colspan="6" class="sub" style="text-align:center;padding:24px">暂无抓取到的领星鹅服货件记录</td></tr>')
        + '</tbody></table></div></div>';
    } else {
      const lgs = d.ledger || [];
      const typeMap = { po_arrival: '采购入库', fba_ship: 'FBA出库', fbm_ship: 'FBM直发', stocktake: '盘点校准', manual_in: '手工入库', manual_out: '手工出库', fbm_reserve: 'FBM预留调整' };
      bodyHtml = '<div class="card"><div class="c-head"><h2>📜 国内仓库存变动流水账本（最近 ' + lgs.length + ' 条）</h2></div>'
        + '<div class="tw"><table class="ct"><thead><tr><th>时间</th><th>类型</th><th>SKU</th><th>变动</th><th>变动后实物</th><th>关联单号</th><th>操作人</th><th>说明</th></tr></thead><tbody>'
        + (lgs.length ? lgs.map(function (l) {
          const dClr = l.delta > 0 ? 'tok' : (l.delta < 0 ? 'td' : 'sub');
          return '<tr><td class="tnum sub">' + fmtTimeShort(l.time) + '</td>'
            + '<td><span class="tag tag-n">' + scEsc(typeMap[l.type] || l.type) + '</span></td>'
            + '<td class="b tnum">' + scEsc(l.sku) + '</td>'
            + '<td class="tnum b ' + dClr + '">' + (l.delta > 0 ? '+' : '') + l.delta + '</td>'
            + '<td class="tnum b">' + l.afterQty + '</td>'
            + '<td class="tnum sub">' + scEsc(l.refId || '-') + '</td>'
            + '<td class="sub">' + scEsc(l.actor || '-') + '</td>'
            + '<td class="sub">' + scEsc(l.note || '-') + '</td></tr>';
        }).join('') : '<tr><td colspan="8" class="sub" style="text-align:center;padding:24px">暂无库存变动流水</td></tr>')
        + '</tbody></table></div></div>';
    }

    el.innerHTML = kpiHtml + anomalyHtml + toolbarHtml + bodyHtml;
  }

  // ==================== SECTION 3: EXCEL-STYLE FBA OUTBOUND PLAN & PACKING ====================
  function renderStoreBlockHtml(shop, curPlan, channels, isEditable, seasonFilter, searchQ) {
    const q = (searchQ || '').trim().toLowerCase();
    const shopRows = (curPlan.items || []).filter(function (r) {
      if (r.shop !== shop.id) return false;
      if (seasonFilter !== 'all' && (r.seasonId || 'evergreen') !== seasonFilter) return false;
      if (q) {
        const hay = (r.sku + ' ' + r.msku + ' ' + r.name + ' ' + r.seasonName + ' ' + r.season).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const shopTotalQty = shopRows.reduce(function (s, r) { return s + Number(r.rowTotal || 0); }, 0);
    const shopTotalKg = shopRows.reduce(function (s, r) { return s + Number(r.rowWeightKg || 0); }, 0).toFixed(1);

    // Channel totals row (just like Excel header summary)
    const chTotals = {};
    channels.forEach(function (c) {
      chTotals[c.id] = shopRows.reduce(function (s, r) { return s + Number((r.channels && r.channels[c.id]) || 0); }, 0);
    });

    const copyBtns = channels.filter(function (c) { return chTotals[c.id] > 0; }).map(function (c) {
      return '<button class="btn btn-sm btn-soft" title="复制 MSKU + 数量，直接粘贴到领星创建 FBA 货件" onclick="SC_API.copyLingxingShipment(\'' + shop.id + '\',\'' + c.id + '\')">📋 复制 ' + scEsc(c.label) + ' (' + chTotals[c.id] + ')</button>';
    }).join('');

    return '<div class="card">'
      + '<div class="c-head" style="background:' + (shop.id === 'ingozen' ? '#EFF6FF' : '#ECFDF5') + '">'
      + '<div class="row-w">'
      + '<span class="b" style="font-size:15px">' + scEsc(shop.name) + '</span>'
      + '<span class="tag tag-n">' + scEsc(curPlan.batchDate) + '</span>'
      + '<span class="tag tag-in">本表 ' + shopRows.length + ' 款 · 计划发货 ' + shopTotalQty + ' 件 · ' + shopTotalKg + ' kg</span>'
      + '</div>'
      + '<div class="row-w">'
      + (isEditable ? '<button class="btn btn-sm btn-p" onclick="SC_API.populateInStock(\'' + shop.id + '\')">✨ 一键带入当地有库存产品</button>' : '')
      + copyBtns
      + '</div></div>'
      + '<div class="sub" style="padding:6px 14px;background:#FFFBEB;border-bottom:1px solid var(--line);color:#92400E">'
      + '📌 规则提示：临近过季产品单独走美森美西仓 ｜ 周4–6不发空派 ｜ CA 渠道发票数量填多 15% ｜ 复制按钮可直接导出 <code>MSKU + 数量</code> 用于领星建货件'
      + '</div>'
      + '<div class="tw"><table class="ct"><thead><tr>'
      + '<th style="width:48px">图</th>'
      + '<th>MSKU-自动匹配</th>'
      + '<th>SKU</th>'
      + '<th>当地现货</th>'
      + '<th>发货数</th>'
      + channels.map(function (c) {
        return '<th title="' + scEsc(c.carrier + ' · ' + c.note) + '">'
          + '<div>' + scEsc(c.label) + '</div>'
          + '<div style="font-size:10px;font-weight:500;color:var(--ink3)">' + scEsc(c.carrier) + (chTotals[c.id] ? (' · 合' + chTotals[c.id]) : '') + '</div>'
          + '</th>';
      }).join('')
      + '<th>剩余</th>'
      + '<th>多店铺</th>'
      + '<th>双SKU</th>'
      + '<th>季节</th>'
      + '<th>品名 / 备注</th>'
      + (isEditable ? '<th>删</th>' : '')
      + '</tr></thead><tbody>'
      + (shopRows.length ? shopRows.map(function (r) {
        const dlWarn = r.deadlineInfo && (r.deadlineInfo.urgency === 'urgent' || r.deadlineInfo.urgency === 'expired')
          ? ('<div class="td b" style="font-size:10.5px" title="' + scEsc(r.deadlineInfo.hint) + '">⏰ ' + (r.deadlineInfo.daysLeft < 0 ? '已过截单' : ('截单剩' + r.deadlineInfo.daysLeft + '天')) + '</div>')
          : '';
        return '<tr style="' + (r.overAllocated ? 'background:#FEF2F2' : '') + '">'
          + '<td>' + thumbHtml(r.pic, r.code, r.sku, 36) + '</td>'
          + '<td>' + (isEditable
            ? ('<input class="ctl tnum" style="width:168px;padding:4px 6px;font-weight:600" value="' + scEsc(r.msku || '') + '" placeholder="店铺MSKU" onchange="SC_API.updatePlanMsku(\'' + scEsc(r.id) + '\',this.value)" />')
            : ('<span class="b tnum">' + scEsc(r.msku || '-') + '</span>')) + '</td>'
          + '<td><div class="b tnum">' + scEsc(r.sku) + '</div><div class="sub">' + r.weightG + 'g</div></td>'
          + '<td class="tnum"><div class="b">' + r.physicalQty + '</div>' + (r.fbmReserveQty > 0 ? ('<div class="sub tt" style="font-size:10.5px">FBM留 ' + r.fbmReserveQty + '</div>') : '') + '</td>'
          + '<td class="tnum b" style="font-size:14px;color:var(--in)">' + r.rowTotal + '</td>'
          + channels.map(function (c) {
            const v = Number((r.channels && r.channels[c.id]) || 0);
            return isEditable
              ? ('<td><input type="number" min="0" class="ctl tnum" style="width:66px;padding:4px 6px;' + (v > 0 ? 'border-color:#288bac;background:#F0FDFA;font-weight:700' : '') + '" value="' + v + '" onchange="SC_API.updatePlanCell(\'' + scEsc(r.id) + '\',\'' + scEsc(c.id) + '\',this.value)" /></td>')
              : ('<td class="tnum ' + (v > 0 ? 'b' : 'sub') + '">' + (v || '-') + '</td>');
          }).join('')
          + '<td class="tnum b" style="font-size:14px;color:' + (r.overAllocated ? 'var(--dg)' : 'var(--ok)') + '">' + r.remainingAfterPlan + (r.overAllocated ? '<div class="td" style="font-size:10px">超库存!</div>' : '') + '</td>'
          + '<td style="text-align:center">' + (r.multiShop ? '<span class="tag tag-in">是</span>' : '<span class="sub">-</span>') + '</td>'
          + '<td style="text-align:center">' + (r.dualSku ? '<span class="tag tag-wn">是</span>' : '<span class="sub">-</span>') + '</td>'
          + '<td><span class="tag tag-n">' + scEsc(r.seasonName || r.season || '四季/常规') + '</span>' + dlWarn + '</td>'
          + '<td><div class="sub" style="max-width:210px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + scEsc(r.name) + '">' + scEsc(r.name || '-') + '</div>'
          + (isEditable
            ? ('<input class="ctl" style="width:150px;padding:3px 6px;margin-top:3px;font-size:11.5px" value="' + scEsc(r.note || '') + '" placeholder="备注..." onchange="SC_API.updatePlanNote(\'' + scEsc(r.id) + '\',this.value)" />')
            : (r.note ? ('<div class="sub">' + scEsc(r.note) + '</div>') : '')) + '</td>'
          + (isEditable ? ('<td><button class="btn btn-sm btn-ghost td" onclick="SC_API.deletePlanRow(\'' + scEsc(r.id) + '\')">✕</button></td>') : '')
          + '</tr>';
      }).join('') : '<tr><td colspan="' + (channels.length + 11) + '" class="sub" style="text-align:center;padding:20px">该店铺当前筛选下暂无产品，点击右上角「✨ 一键带入当地有库存产品」自动列出国内仓现货</td></tr>')
      + '</tbody></table></div></div>';
  }

  function renderFbaPlan() {
    const el = document.getElementById('fbaPlanApp');
    if (!el) return;
    if (!SC.planData) {
      el.innerHTML = '<div class="card c-pad sub">⏳ 正在加载 FBA 出库计划表...</div>';
      return;
    }

    const fp = SC.planData;
    const perms = scPerms();
    const canOps = Boolean(perms.fbaPlan);
    const plans = fp.plans || [];
    const curPlan = plans.find((p) => p.id === SC.selectedPlanId) || plans[0] || null;
    if (curPlan && SC.selectedPlanId !== curPlan.id) SC.selectedPlanId = curPlan.id;

    const statusMap = { draft: '草稿编辑中', locked: '已锁定待发货', shipped: '已出库归档', cancelled: '已取消' };
    const topBar = '<div class="card c-pad"><div class="row-b">'
      + '<div class="row-w">'
      + '<span class="b">发货批次：</span>'
      + '<select class="ctl" style="min-width:240px" onchange="SC_API.selectPlan(this.value)">'
      + (plans.length
        ? plans.map(function (p) {
          return '<option value="' + scEsc(p.id) + '"' + (curPlan && p.id === curPlan.id ? ' selected' : '') + '>'
            + scEsc(p.title) + ' [' + (statusMap[p.status] || p.status) + ' · ' + p.totalQty + '件]</option>';
        }).join('')
        : '<option value="">暂无批次，请新建</option>')
      + '</select>'
      + (canOps ? '<button class="btn btn-sm btn-p" onclick="SC_API.createNewPlan(false)">＋ 新建计划(自动带入现货)</button>' : '')
      + (canOps && curPlan ? '<button class="btn btn-sm btn-soft" onclick="SC_API.createNewPlan(true)">📋 复制当前批次</button>' : '')
      + '</div>'
      + '<div class="row-w">'
      + (curPlan && canOps
        ? ('<select class="ctl" onchange="SC_API.changePlanStatus(this.value)">'
          + ['draft', 'locked', 'shipped', 'cancelled'].map(function (st) {
            return '<option value="' + st + '"' + (curPlan.status === st ? ' selected' : '') + '>' + statusMap[st] + '</option>';
          }).join('')
          + '</select>')
        : (curPlan ? '<span class="tag tag-ac">' + (statusMap[curPlan.status] || curPlan.status) + '</span>' : ''))
      + (curPlan ? ('<a class="btn btn-sm" href="/api/fba-plans/export.xlsx?planId=' + encodeURIComponent(curPlan.id) + '">📥 导出 Excel (.xlsx)</a>') : '')
      + '</div></div></div>';

    if (!curPlan) {
      el.innerHTML = topBar
        + '<div class="card c-pad" style="text-align:center;padding:36px">'
        + '<div class="b" style="font-size:15px;margin-bottom:6px">还没有 FBA 出库计划批次</div>'
        + '<div class="sub" style="margin-bottom:14px">已内置 145 款鹅服 MSKU、单品克重、节日季节分类与美森截单日。新建批次时会自动按店铺带入国内仓所有有库存的鹅服，运营直接增减发货数即可！</div>'
        + (canOps ? '<button class="btn btn-p" onclick="SC_API.createNewPlan(false)">＋ 新建今日 FBA 出库计划（自动带入现货）</button>' : '')
        + '</div>';
      return;
    }

    const channels = fp.channels || [];
    const shops = fp.shops || [];
    const whItems = (SC.whData && SC.whData.items) || [];
    const isEditable = canOps && curPlan.status !== 'shipped' && curPlan.status !== 'cancelled';

    // Filter + Quick Add bar
    const filterAndAddCard = '<div class="card c-pad">'
      + '<div class="row-b">'
      + '<div class="pills">'
      + '<button class="pill ' + (SC.planShopFilter === 'all' ? 'on' : '') + '" onclick="SC_API.setPlanShop(\'all\')">全部店铺分块显示 (' + (curPlan.items || []).length + ')</button>'
      + shops.map(function (s) {
        const cnt = (curPlan.items || []).filter((r) => r.shop === s.id).length;
        return '<button class="pill ' + (SC.planShopFilter === s.id ? 'on-ac' : '') + '" onclick="SC_API.setPlanShop(\'' + s.id + '\')">' + scEsc(s.name) + ' (' + cnt + ')</button>';
      }).join('')
      + '</div>'
      + '<div class="row-w">'
      + '<input class="ctl" style="width:200px" placeholder="搜索 SKU / MSKU / 品名..." value="' + scEsc(SC.planSearch) + '" oninput="SC_API.setPlanSearch(this.value)" />'
      + (isEditable ? '<button class="btn btn-sm btn-soft" onclick="SC_API.populateInStock(\'both\')">✨ 一键同步全店有库存现货</button>' : '')
      + '</div></div>'
      + renderSeasonPills(curPlan.items || [], fp.seasons, SC.planSeason, 'setPlanSeason')
      + (isEditable
        ? ('<div class="row-b" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">'
          + '<div class="row-w">'
          + '<span class="sub b">手动补充 SKU：</span>'
          + '<select id="addPlanShop" class="ctl">' + shops.map(function (s) { return '<option value="' + s.id + '">' + scEsc(s.name) + '</option>'; }).join('') + '</select>'
          + '<input id="addPlanSku" list="gooseSkuList" class="ctl" style="width:260px" placeholder="输入或选择鹅服 SKU (如 HM100032_ZUHE)" />'
          + '<datalist id="gooseSkuList">' + whItems.map(function (it) {
            return '<option value="' + scEsc(it.sku) + '">' + scEsc(it.sku + ' | ' + (it.seasonName || '') + ' | 现货' + it.physicalQty + ' | ' + (it.name || '').slice(0, 18)) + '</option>';
          }).join('') + '</datalist>'
          + '<button class="btn btn-sm btn-p" onclick="SC_API.addPlanSku()">＋ 加入本批次</button>'
          + '</div>'
          + '<div class="sub">本批次总发 <b class="tnum">' + curPlan.totalQty + '</b> 件 · 总重 <b class="tnum">' + curPlan.totalWeightKg + '</b> kg'
          + (curPlan.overAllocatedCount > 0 ? (' · <span class="td b">⚠️ ' + curPlan.overAllocatedCount + ' 行超库存</span>') : '') + '</div>'
          + '</div>')
        : '')
      + '</div>';

    // Store blocks (original Excel layout: Giga block + InGozen block!)
    const visibleShops = SC.planShopFilter === 'all' ? shops : shops.filter((s) => s.id === SC.planShopFilter);
    const storeBlocksHtml = visibleShops.map(function (s) {
      return renderStoreBlockHtml(s, curPlan, channels, isEditable, SC.planSeason, SC.planSearch);
    }).join('');

    // Smart Packing Calculator Card (ported from 发货计划.xlsm 「分仓」)
    const packRows = [];
    shops.forEach(function (s) {
      channels.forEach(function (c) {
        const p = curPlan.packingByShopChannel && curPlan.packingByShopChannel[s.id] && curPlan.packingByShopChannel[s.id][c.id];
        if (!p || p.totalQty <= 0) return;
        packRows.push({ shop: s, channel: c, pack: p });
      });
    });

    const packCard = '<div class="card">'
      + '<div class="c-head"><h2>📦 智能分仓配箱计算器（箱重控 11–21kg · 零头一键回流当地余留库存）</h2>'
      + '<span class="sub">自动按 ROUND(总重/23kg) 估算箱数并计算整箱实发与零头余数</span></div>'
      + '<div class="tw"><table class="ct"><thead><tr><th>店铺</th><th>渠道</th><th>计划总数</th><th>总重(kg)</th><th>预计箱数</th><th>单箱均重(kg)</th><th>整箱实发</th><th>零头余数</th><th>箱重状态</th><th>操作</th></tr></thead><tbody>'
      + (packRows.length ? packRows.map(function (x) {
        return '<tr><td><span class="tag tag-ac">' + scEsc(x.shop.name) + '</span></td>'
          + '<td class="b">' + scEsc(x.channel.label) + '</td>'
          + '<td class="tnum">' + x.pack.totalQty + '</td>'
          + '<td class="tnum">' + x.pack.totalKg + '</td>'
          + '<td class="tnum b">' + x.pack.estBoxes + ' 箱</td>'
          + '<td class="tnum">' + x.pack.avgBoxKg + ' kg</td>'
          + '<td class="tnum b tok">' + x.pack.actualTotalQty + '</td>'
          + '<td class="tnum b tw">' + x.pack.totalRemainder + '</td>'
          + '<td>' + (x.pack.weightWarning ? ('<span class="tag tag-wn">' + scEsc(x.pack.weightWarning) + '</span>') : '<span class="tag tag-ok">正常 (11–21kg)</span>') + '</td>'
          + '<td>' + (isEditable && x.pack.totalRemainder > 0
            ? ('<button class="btn btn-sm btn-soft" onclick="SC_API.roundPacking(\'' + x.shop.id + '\',\'' + x.channel.id + '\')">♻️ 整箱取整(余数回流)</button>')
            : '<span class="sub">-</span>') + '</td></tr>';
      }).join('') : '<tr><td colspan="10" class="sub" style="text-align:center;padding:18px">填入各渠道发货数量后自动实时计算箱数与零头</td></tr>')
      + '</tbody></table></div></div>';

    // Linked Lingxing Shipments Card
    const linked = curPlan.linkedShipments || [];
    const linkedCard = linked.length
      ? ('<div class="card"><div class="c-head"><h2>🔗 已自动关联的领星 FBA 货件（' + linked.length + ' 票）</h2></div>'
        + '<div class="c-pad row-w">' + linked.map(function (ls) {
          return '<span class="tag tag-in">' + scEsc(ls.shipmentId) + (ls.destination ? (' · ' + scEsc(ls.destination)) : '') + ' · ' + ls.totalQty + '件</span>';
        }).join('') + '</div></div>')
      : '';

    el.innerHTML = topBar + filterAndAddCard + storeBlocksHtml + packCard + linkedCard;
  }

  // ==================== ACTIONS ====================
  window.SC_API = {
    switchTab: switchMainTab,
    refresh: loadSupplyChainData,
    setWhSubTab: function (t) { SC.whSubTab = t; renderWarehouse(); },
    setWhFilter: function (f) { SC.whFilter = f; renderWarehouse(); },
    setWhSeason: function (se) { SC.whSeason = se; renderWarehouse(); },
    setWhSearch: function (v) { SC.whSearch = v; renderWarehouse(); },
    selectPlan: function (id) { SC.selectedPlanId = id; renderFbaPlan(); },
    setPlanShop: function (sh) { SC.planShopFilter = sh; renderFbaPlan(); },
    setPlanSeason: function (se) { SC.planSeason = se; renderFbaPlan(); },
    setPlanSearch: function (v) { SC.planSearch = v; renderFbaPlan(); },

    copyLingxingShipment: async function (shopId, channelId) {
      const curPlan = (SC.planData?.plans || []).find((p) => p.id === SC.selectedPlanId);
      if (!curPlan) return;
      const lines = (curPlan.items || [])
        .filter((r) => r.shop === shopId && Number(r.channels?.[channelId] || 0) > 0)
        .map((r) => (r.msku || r.sku) + '\t' + Number(r.channels[channelId]));
      if (!lines.length) return scToast('该渠道暂无大于 0 的发货明细');
      const text = 'MSKU\t发货数量\n' + lines.join('\n');
      try {
        await navigator.clipboard.writeText(text);
        scToast('📋 已复制 ' + lines.length + ' 条「MSKU + 数量」，可直接粘贴到领星创建货件！');
      } catch {
        prompt('请按 Ctrl+C 复制以下领星建单数据：', text);
      }
    },

    populateInStock: async function (shop) {
      if (!SC.selectedPlanId) return;
      try {
        const r = await apiJson('/api/fba-plans/populate-instock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: SC.selectedPlanId, shop: shop || 'both' }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        if (r.warehouse) SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        updateTabBadges();
        renderFbaPlan();
        scToast(r.addedCount > 0 ? ('✨ 已自动带入 ' + r.addedCount + ' 条国内仓有库存的鹅服产品！') : '国内仓所有有库存鹅服均已在本批次中');
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    syncWarehouse: async function () {
      const btn = document.getElementById('btnWhSync');
      if (btn) { btn.disabled = true; btn.textContent = '同步中...'; }
      try {
        const r = await apiJson('/api/warehouse/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ daysBack: 3 }) });
        if (r.warehouse) SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        if (r.fbaPlans) SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        updateTabBadges();
        renderWarehouse();
        scToast((r.warnings?.length ? '⚠️ 同步有异常，请查看提示。' : '✅ 同步完成。') + ' 预占 ' + (r.shipmentsReserved || 0) + ' 票，自动扣账 ' + (r.shipmentsAutoDeducted || 0) + ' 票，拦截异常 ' + (r.shipmentsFlagged || 0) + ' 票，FBM 扣减 ' + (r.fbmDeductedQty || 0) + ' 件');
      } catch (err) {
        scToast('❌ 同步失败：' + err.message);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = '🔄 抓取领星当天货件 & 库存'; }
      }
    },

    promptStockAdjust: async function (sku, curQty) {
      const val = prompt('【仓管盘点校准】请输入 ' + sku + ' 国内仓当前实物总库存（当前账面：' + curQty + '）：', String(curQty));
      if (val == null || val.trim() === '') return;
      const qty = Number(val.trim());
      if (!Number.isFinite(qty) || qty < 0) return scToast('请输入大于等于 0 的整数');
      const note = prompt('盘点/调账备注（可留空）：', '仓管实物盘点校准') || '';
      try {
        const r = await apiJson('/api/warehouse/adjust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sku, mode: 'set', qty, note }),
        });
        SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        updateTabBadges();
        renderWarehouse();
        scToast('✅ ' + sku + ' 实物库存已校准为 ' + qty);
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    saveFbmReserve: async function (sku, val) {
      try {
        const r = await apiJson('/api/warehouse/fbm-reserve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sku, fbmReserveQty: Number(val || 0) }),
        });
        SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        updateTabBadges();
        renderWarehouse();
        scToast('✅ ' + sku + ' FBM 安全预留池已更新为 ' + Number(val || 0));
      } catch (err) {
        scToast('❌ ' + err.message);
        renderWarehouse();
      }
    },

    resolveAnomaly: async function (shipmentId, action) {
      const defaultNote = action === 'confirm' ? '仓管核对实发无误，确认扣账' : '领星出库错误/串码，已拦截不扣账';
      const note = prompt((action === 'confirm' ? '确认扣账备注：' : '标记领星出库错误原因：'), defaultNote);
      if (note == null) return;
      try {
        const r = await apiJson('/api/warehouse/shipment/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shipmentId, action, note }),
        });
        SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        if (r.fbaPlans) SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        updateTabBadges();
        renderWarehouse();
        scToast(action === 'confirm' ? '✅ 已确认扣账并记录当日余留库存快照' : '🚫 已标记为领星出库错误，国内仓库存不受影响');
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    takeSnapshot: async function () {
      try {
        const r = await apiJson('/api/warehouse/snapshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trigger: '手动记录当地余留库存快照' }),
        });
        SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        SC.whSubTab = 'snapshots';
        renderWarehouse();
        scToast('📸 已记录当前国内仓余留库存快照');
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    pushWarehouseFeishu: async function () {
      try {
        await apiJson('/api/feishu/warehouse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        scToast('✅ 已推送国内仓实时余留库存与异常汇总到飞书群');
      } catch (err) {
        scToast('❌ 推送失败：' + err.message);
      }
    },

    createNewPlan: async function (copyCurrent) {
      const today = (SC.planData && SC.planData.baseDate) || new Date().toISOString().slice(0, 10);
      const title = prompt('请输入新 FBA 出库计划批次名称：', today + ' 鹅服 FBA 发货计划');
      if (title == null) return;
      try {
        const r = await apiJson('/api/fba-plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            batchDate: today,
            title: title.trim() || (today + ' 鹅服 FBA 发货计划'),
            copyFromPlanId: copyCurrent ? SC.selectedPlanId : '',
            autoLoadInStock: !copyCurrent,
          }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        if (r.warehouse) SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        SC.selectedPlanId = r.plan.id;
        updateTabBadges();
        renderFbaPlan();
        scToast('✅ 已新建批次：' + r.plan.title + (copyCurrent ? '' : '（已自动带入当地有库存鹅服）'));
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    addPlanSku: async function () {
      const skuEl = document.getElementById('addPlanSku');
      const shopEl = document.getElementById('addPlanShop');
      const sku = skuEl ? skuEl.value.trim().toUpperCase() : '';
      const shop = shopEl ? shopEl.value : 'giga';
      if (!sku) return scToast('请先输入或选择一个鹅服 SKU');
      try {
        const r = await apiJson('/api/fba-plans/item', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: SC.selectedPlanId, shop, sku, channels: {} }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        if (r.warehouse) SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        if (skuEl) skuEl.value = '';
        updateTabBadges();
        renderFbaPlan();
        scToast('✅ 已加入 ' + sku);
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    updatePlanMsku: async function (itemId, msku) {
      const curPlan = (SC.planData?.plans || []).find((p) => p.id === SC.selectedPlanId);
      const row = curPlan && (curPlan.items || []).find((r) => r.id === itemId);
      if (!row) return;
      try {
        const r = await apiJson('/api/fba-plans/item', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: SC.selectedPlanId, itemId, shop: row.shop, sku: row.sku, msku, channels: row.channels, note: row.note }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        scToast('✅ MSKU 已更新为 ' + msku);
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    updatePlanCell: async function (itemId, channelId, val) {
      const curPlan = (SC.planData?.plans || []).find((p) => p.id === SC.selectedPlanId);
      const row = curPlan && (curPlan.items || []).find((r) => r.id === itemId);
      if (!row) return;
      const nextChannels = Object.assign({}, row.channels || {});
      nextChannels[channelId] = Math.max(0, Math.round(Number(val || 0)));
      try {
        const r = await apiJson('/api/fba-plans/item', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: SC.selectedPlanId, itemId, shop: row.shop, sku: row.sku, msku: row.msku, channels: nextChannels, note: row.note }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        if (r.warehouse) SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        updateTabBadges();
        renderFbaPlan();
      } catch (err) {
        scToast('❌ ' + err.message);
        renderFbaPlan();
      }
    },

    updatePlanNote: async function (itemId, note) {
      const curPlan = (SC.planData?.plans || []).find((p) => p.id === SC.selectedPlanId);
      const row = curPlan && (curPlan.items || []).find((r) => r.id === itemId);
      if (!row) return;
      try {
        const r = await apiJson('/api/fba-plans/item', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: SC.selectedPlanId, itemId, shop: row.shop, sku: row.sku, msku: row.msku, channels: row.channels, note }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    deletePlanRow: async function (itemId) {
      if (!confirm('确认从当前 FBA 发货计划中移除该 SKU？')) return;
      try {
        const r = await apiJson('/api/fba-plans/item/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: SC.selectedPlanId, itemId }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        if (r.warehouse) SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        updateTabBadges();
        renderFbaPlan();
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    changePlanStatus: async function (status) {
      try {
        const r = await apiJson('/api/fba-plans/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: SC.selectedPlanId, status }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        if (r.warehouse) SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        updateTabBadges();
        renderFbaPlan();
        scToast('✅ 批次状态已更新');
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },

    roundPacking: async function (shop, channelId) {
      try {
        const r = await apiJson('/api/fba-plans/round-packing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: SC.selectedPlanId, shop, channelId }),
        });
        SC.planData = Object.assign({ session: SC.planData?.session }, r.fbaPlans);
        if (r.warehouse) SC.whData = Object.assign({ session: SC.whData?.session }, r.warehouse);
        updateTabBadges();
        renderFbaPlan();
        scToast('♻️ 已按整箱取整，共 ' + r.returnedTotal + ' 件零头自动回流至国内仓余留库存！');
      } catch (err) {
        scToast('❌ ' + err.message);
      }
    },
  };

  // Initial background load & quiet 60s refresh
  setTimeout(function () { loadSupplyChainData(true); }, 300);
  setInterval(function () {
    const ae = document.activeElement;
    const tag = ae && ae.tagName ? ae.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (document.querySelector('.modal-bg.open, .db.open')) return;
    loadSupplyChainData(true);
  }, 60000);
})();
