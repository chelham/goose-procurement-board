import crypto from 'node:crypto';

const SESSION_SECRET = crypto
  .createHash('sha256')
  .update(
    [
      process.env.BUYER_TOKENS || 'default',
      process.env.OPS_TOKENS || '',
      process.env.WAREHOUSE_TOKENS || '',
      process.env.ADMIN_TOKENS || '',
      process.env.LINGXING_MCP_KEY || 'local',
      'pb-v2',
    ].join('|')
  )
  .digest('hex');

export const ROLE_LABELS = {
  admin: '管理员',
  buyer: '采购',
  ops: '运营/物流',
  warehouse: '仓管',
  viewer: '只读访客',
  locked: '未登录',
};

function parseTokenList(raw, defaultName) {
  const map = new Map();
  const str = String(raw || '').trim();
  if (!str) return map;
  for (const part of str.split(',')) {
    const item = part.trim();
    if (!item) continue;
    const colon = item.indexOf(':');
    if (colon > 0) {
      const name = item.slice(0, colon).trim() || defaultName;
      const code = item.slice(colon + 1).trim();
      if (code) map.set(code, name);
    } else {
      map.set(item, defaultName);
    }
  }
  return map;
}

export function parseAllStaffTokens() {
  const byCode = new Map();
  const register = (raw, role, defaultName) => {
    const m = parseTokenList(raw, defaultName);
    for (const [code, name] of m.entries()) {
      byCode.set(code, { role, name });
    }
  };

  register(process.env.BUYER_TOKENS, 'buyer', '采购员');
  register(process.env.OPS_TOKENS, 'ops', '运营/物流');
  register(process.env.WAREHOUSE_TOKENS, 'warehouse', '仓管');
  register(process.env.ADMIN_TOKENS, 'admin', '管理员');

  // Backward-compatible default only when zero staff tokens are configured in .env
  if (byCode.size === 0) {
    byCode.set('cg2026', { role: 'buyer', name: '采购员' });
    byCode.set('yy2026', { role: 'ops', name: '运营/物流' });
    byCode.set('ck2026', { role: 'warehouse', name: '仓管' });
    byCode.set('admin2026', { role: 'admin', name: '管理员' });
  }
  return byCode;
}

export function parseBuyerTokens() {
  const map = new Map();
  for (const [code, info] of parseAllStaffTokens().entries()) {
    if (info.role === 'buyer' || info.role === 'admin') {
      map.set(code, info.name);
    }
  }
  return map;
}

export function getViewPasscode() {
  return String(process.env.VIEW_PASSCODE || '').trim();
}

export function permissionsForRole(role) {
  const r = String(role || 'viewer');
  return {
    procurement: r === 'admin' || r === 'buyer',
    warehouse: r === 'admin' || r === 'warehouse',
    fbaPlan: r === 'admin' || r === 'ops',
    fbmReserve: r === 'admin' || r === 'ops' || r === 'warehouse',
    sync: r === 'admin' || r === 'buyer' || r === 'ops' || r === 'warehouse',
    feishu: r === 'admin' || r === 'buyer' || r === 'ops' || r === 'warehouse',
  };
}

function buildSession(role, name, canView = true) {
  const permissions = permissionsForRole(role);
  return {
    role,
    roleLabel: ROLE_LABELS[role] || role,
    name,
    canView,
    // Keep canEdit mapped to procurement edit permission for backward compatibility
    canEdit: permissions.procurement,
    canEditAny: permissions.procurement || permissions.warehouse || permissions.fbaPlan,
    permissions,
  };
}

function signPayload(obj) {
  const data = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const data = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = String(req.headers?.cookie || '');
  const out = {};
  for (const seg of header.split(';')) {
    const eq = seg.indexOf('=');
    if (eq <= 0) continue;
    const k = seg.slice(0, eq).trim();
    const v = seg.slice(eq + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

const VALID_STAFF_ROLES = new Set(['admin', 'buyer', 'ops', 'warehouse']);

export function getSession(req) {
  const cookies = parseCookies(req);
  const authHdr = String(req.headers?.authorization || '');
  const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
  const staffRaw = bearer || cookies.pb_buyer || '';
  const staff = verifyToken(staffRaw);
  if (staff && VALID_STAFF_ROLES.has(staff.role)) {
    return buildSession(staff.role, staff.name || ROLE_LABELS[staff.role], true);
  }
  const viewCode = getViewPasscode();
  if (!viewCode) {
    return buildSession('viewer', '只读访客', true);
  }
  const viewer = verifyToken(cookies.pb_view || '');
  if (viewer && viewer.role === 'viewer') {
    return buildSession('viewer', '公司成员', true);
  }
  return buildSession('locked', '', false);
}

export function loginStaff(passcode) {
  const code = String(passcode || '').trim();
  const map = parseAllStaffTokens();
  if (!code || !map.has(code)) return null;
  const info = map.get(code);
  const exp = Date.now() + 30 * 86400 * 1000;
  const token = signPayload({ role: info.role, name: info.name, exp });
  const session = buildSession(info.role, info.name, true);
  return {
    ...session,
    token,
    cookie: `pb_buyer=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}`,
  };
}

// Backward-compatible helper used by Chrome extension & procurement sync
export function loginBuyer(passcode) {
  const res = loginStaff(passcode);
  if (!res || !res.permissions.procurement) return null;
  return res;
}

export function loginViewer(passcode) {
  const expected = getViewPasscode();
  if (!expected) return { token: '', cookie: '' };
  if (String(passcode || '').trim() !== expected) return null;
  const exp = Date.now() + 30 * 86400 * 1000;
  const token = signPayload({ role: 'viewer', exp });
  return { token, cookie: `pb_view=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}` };
}

export function logoutBuyerCookie() {
  return 'pb_buyer=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}
