// Strict read-only Lingxing OpenMCP client for Goose Supply Chain Board
// ONLY read-only query endpoints are allowlisted; ZERO write/mutation tools allowed.
const READ_ONLY_TOOL_ALLOWLIST = new Set([
  // Procurement & Product Metadata
  'purchase_order_page_list',
  'purchase_order_detail',
  'products_list',
  'erp_listing',
  'amazon_sc_seller_list',
  // Local Warehouse Inventory (strictly read-only)
  'warehouse_list',
  'warehouse_inventory_details',
  'inventory_details',
  'storage_inventory_details',
  'local_inventory_list',
  // FBA Shipments & FBA Outbound Delivery Orders (strictly read-only)
  'fba_shipment_list',
  'fba_shipment_detail',
  'fba_shipment_page_list',
  'fba_delivery_order_list',
  'fba_delivery_order_detail',
  'shipment_list',
  'inbound_shipment_list',
  'sta_shipment_list',
  // FBM / Self-Shipped Orders & Domestic Outbound (strictly read-only)
  'mfn_order_list',
  'fbm_order_list',
  'order_list',
  'outbound_order_list',
  'warehouse_outbound_list',
]);

// Extra defense-in-depth: never allow any tool ID containing mutation keywords
const FORBIDDEN_MUTATION_RE = /(create|update|delete|remove|edit|modify|save|submit|cancel|audit|approve|reject|write|set_|add_|post_|push_|deduct|adjust|confirm)/i;

let rpcSeq = 1;

export class LingxingMcpClient {
  constructor({ url, apiKey, timeoutMs = 35000 } = {}) {
    this.url = url || process.env.LINGXING_MCP_URL || 'https://openmcp.lingxing.com/mcp-servers/lingxing-mcp';
    this.apiKey = apiKey || process.env.LINGXING_MCP_KEY || '';
    this.timeoutMs = timeoutMs;
    this.resolvedTools = {};
  }

  isConfigured() {
    return Boolean(this.url && this.apiKey && this.apiKey !== 'your_lingxing_mcp_key_here');
  }

  isAllowedReadOnlyTool(toolId) {
    const id = String(toolId || '').trim();
    if (!id || FORBIDDEN_MUTATION_RE.test(id)) return false;
    return READ_ONLY_TOOL_ALLOWLIST.has(id);
  }

  async callRpc(method, params = {}) {
    if (!this.isConfigured()) {
      throw new Error('未配置 LINGXING_MCP_KEY，请检查根目录 .env 文件');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'X-Mcp-Key': this.apiKey,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: rpcSeq++,
          method,
          params,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Lingxing MCP HTTP ${res.status}: ${await res.text().catch(() => '')}`);
      }
      const json = await res.json();
      if (json.error) {
        throw new Error(`Lingxing MCP RPC error: ${json.error.message || JSON.stringify(json.error)}`);
      }
      return json.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async callTool(name, args = {}) {
    const result = await this.callRpc('tools/call', { name, arguments: args });
    const content = result?.content;
    if (Array.isArray(content) && content[0]?.type === 'text') {
      const txt = content[0].text;
      try {
        return JSON.parse(txt);
      } catch {
        return txt;
      }
    }
    return result;
  }

  async action(toolId, params = {}) {
    if (!this.isAllowedReadOnlyTool(toolId)) {
      throw new Error(`Blocked non-allowlisted or write MCP tool: ${toolId}`);
    }
    const resp = await this.callTool('action', { toolId, params });
    if (resp && typeof resp === 'object' && resp.success === false) {
      throw new Error(`Lingxing action ${toolId} failed: ${resp.msg || JSON.stringify(resp)}`);
    }
    if (
      resp?.data &&
      typeof resp.data === 'object' &&
      'data' in resp.data &&
      ('success' in resp.data || 'code' in resp.data || 'traceId' in resp.data)
    ) {
      if (resp.data.success === false) {
        throw new Error(`Lingxing ${toolId} inner error: ${resp.data.msg || JSON.stringify(resp.data)}`);
      }
      return resp.data.data;
    }
    if (resp && typeof resp === 'object' && 'data' in resp && ('code' in resp || 'success' in resp)) {
      return resp.data;
    }
    return resp;
  }

  /**
   * Try a list of allowlisted read-only tool IDs (with optional env override) and cache the first working one.
   */
  async actionFirstWorking(cacheKey, candidates, paramsBuilder) {
    const list = [];
    if (this.resolvedTools[cacheKey]) list.push(this.resolvedTools[cacheKey]);
    for (const c of candidates) {
      const clean = String(c || '').trim();
      if (clean && !list.includes(clean) && this.isAllowedReadOnlyTool(clean)) {
        list.push(clean);
      }
    }
    let lastErr = null;
    for (const toolId of list) {
      try {
        const params = typeof paramsBuilder === 'function' ? paramsBuilder(toolId) : (paramsBuilder || {});
        const data = await this.action(toolId, params);
        this.resolvedTools[cacheKey] = toolId;
        return { toolId, data };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(`No working read-only Lingxing tool for ${cacheKey}`);
  }
}
