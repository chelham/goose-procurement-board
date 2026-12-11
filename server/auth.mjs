import crypto from 'node:crypto';

const SESSION_SECRET = crypto
  .createHash('sha256')
  .update(String(process.env.BUYER_TOKENS || 'default') + '|' + String(process.env.LINGXING_MCP_KEY || 'local') + '|pb-v1')
  .digest('hex');

export function parseBuyerTokens() {
  const raw = String(process.env.BUYER_TOKENS || '').trim();
  const map = new Map();
  if (!raw) {
    map.set('cg2026', '采购员');
    return map;
  }
  for (const part of raw.split(',')) {
    const item = part.trim();
    if (!item) continue;
    const colon = item.indexOf(':');
    if (colon > 0) {
      const name = item.slice(0, colon).trim() || '采购员';
      const code = item.slice(colon + 1).trim();
      if (code) map.set(code, name);
    } else {
      map.set(item, '采购员');
    }
  }
  return map;
}

export function getViewPasscode() {
  return String(process.env.VIEW_PASSCODE || '').trim();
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

export function getSession(req) {
  const cookies = parseCookies(req);
  const authHdr = String(req.headers?.authorization || '');
  const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
  const buyerRaw = bearer || cookies.pb_buyer || '';
  const buyer = verifyToken(buyerRaw);
  if (buyer && buyer.role === 'buyer') {
    return { role: 'buyer', name: buyer.name || '采购员', canEdit: true, canView: true };
  }
  const viewCode = getViewPasscode();
  if (!viewCode) {
    return { role: 'viewer', name: '只读访客', canEdit: false, canView: true };
  }
  const viewer = verifyToken(cookies.pb_view || '');
  if (viewer && viewer.role === 'viewer') {
    return { role: 'viewer', name: '公司成员', canEdit: false, canView: true };
  }
  return { role: 'locked', name: '', canEdit: false, canView: false };
}

export function loginBuyer(passcode) {
  const code = String(passcode || '').trim();
  const map = parseBuyerTokens();
  if (!code || !map.has(code)) return null;
  const name = map.get(code);
  const exp = Date.now() + 30 * 86400 * 1000;
  const token = signPayload({ role: 'buyer', name, exp });
  return { name, token, cookie: `pb_buyer=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}` };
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
