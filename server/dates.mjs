export function cnTime(ms = Date.now()) {
  return new Date(ms + 8 * 3600000).toISOString().replace('T',' ').slice(0,16);
}
export const cnDay = (ms) => cnTime(ms).slice(0,10);
export function validDay(s) {
  return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0,10) === s;
}
export function days(a,b) {
  return validDay(a) && validDay(b) ? Math.round((Date.parse(b)-Date.parse(a))/86400000) : null;
}
