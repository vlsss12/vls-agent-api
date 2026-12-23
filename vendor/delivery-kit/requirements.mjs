export class KitError extends Error { constructor(code, message) { super(message); this.code = code; } }
const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const own = (x, k) => Object.hasOwn(x, k);
function keys(value, allowed) { if (Object.keys(value).some(k => !allowed.includes(k))) throw new KitError('INVALID_REQUIREMENTS', 'Unsupported requirements field.'); }
export function safeRelativePath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 500
    && !/[\\\x00-\x1f\x7f]/.test(value) && !value.startsWith('/') && !/^[A-Za-z]:/.test(value)
    && value.split('/').every(p => p && p !== '.' && p !== '..');
}
export function validateRequirements(input) {
  if (!isObject(input)) throw new KitError('INVALID_REQUIREMENTS', 'Requirements must be an object.');
  keys(input, ['version', 'allowExtraFiles', 'files']);
  if (input.version !== 1 || !Array.isArray(input.files) || input.files.length < 1 || input.files.length > 100) throw new KitError('INVALID_REQUIREMENTS', 'Use version 1 and 1–100 file rules.');
  if (own(input, 'allowExtraFiles') && typeof input.allowExtraFiles !== 'boolean') throw new KitError('INVALID_REQUIREMENTS', 'allowExtraFiles must be boolean.');
  const seen = new Set();
  for (const rule of input.files) {
    if (!isObject(rule)) throw new KitError('INVALID_REQUIREMENTS', 'Each file rule must be an object.');
    keys(rule, ['path', 'required', 'type', 'minBytes', 'maxBytes', 'sha256', 'requiredKeys']);
    if (!safeRelativePath(rule.path) || seen.has(rule.path)) throw new KitError('INVALID_REQUIREMENTS', 'File paths must be unique, safe relative paths.');
    seen.add(rule.path);
    if (own(rule, 'required') && typeof rule.required !== 'boolean') throw new KitError('INVALID_REQUIREMENTS', 'required must be boolean.');
    if (!['text', 'json', 'binary'].includes(rule.type)) throw new KitError('INVALID_REQUIREMENTS', 'File type must be text, json or binary.');
    for (const k of ['minBytes', 'maxBytes']) if (own(rule, k) && (!Number.isInteger(rule[k]) || rule[k] < 0 || rule[k] > 2097152)) throw new KitError('INVALID_REQUIREMENTS', 'File size constraints must be within 0–2 MiB.');
    if ((rule.minBytes ?? 0) > (rule.maxBytes ?? 2097152)) throw new KitError('INVALID_REQUIREMENTS', 'minBytes cannot exceed maxBytes.');
    if (own(rule, 'sha256') && (typeof rule.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(rule.sha256))) throw new KitError('INVALID_REQUIREMENTS', 'Expected SHA-256 must contain 64 hex characters.');
    if (own(rule, 'requiredKeys') && (rule.type !== 'json' || !Array.isArray(rule.requiredKeys) || rule.requiredKeys.length > 100 || rule.requiredKeys.some(x => typeof x !== 'string' || !x || x.length > 120))) throw new KitError('INVALID_REQUIREMENTS', 'requiredKeys supports up to 100 top-level JSON object keys.');
  }
  return input;
}
