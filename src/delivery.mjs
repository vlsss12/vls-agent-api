import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { KitError, validateRequirements, safeRelativePath } from '../vendor/delivery-kit/requirements.mjs';
import { scanSecrets, sensitiveFileName, safeLabel } from '../vendor/delivery-kit/secrets.mjs';

export const DELIVERY_LIMITS = Object.freeze({ maxFiles: 20, maxFileBytes: 65536, maxTotalBytes: 131072, maxFindings: 100 });
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = message => { throw new KitError('INVALID_PACKAGE', message); };

// This transport accepts inline UTF-8 text only. It never reads a server path,
// downloads a URL, extracts an archive, or executes anything supplied by a caller.
export function preparePackage(input) {
  if (!object(input) || Object.keys(input).some(k => !['files', 'requirements'].includes(k))) fail('Use files and requirements only.');
  const rules = validateRequirements(input.requirements);
  if (!Array.isArray(input.files) || input.files.length > DELIVERY_LIMITS.maxFiles) fail('Use an array of at most 20 files.');
  const seen = new Set(); let total = 0;
  const files = input.files.map(file => {
    if (!object(file) || Object.keys(file).some(k => !['path', 'content'].includes(k)) || !safeRelativePath(file.path) || typeof file.content !== 'string' || seen.has(file.path)) fail('Files need unique safe relative paths and UTF-8 content strings.');
    seen.add(file.path);
    const bytes = Buffer.from(file.content, 'utf8');
    if (bytes.length > DELIVERY_LIMITS.maxFileBytes || (total += bytes.length) > DELIVERY_LIMITS.maxTotalBytes) fail('Package exceeds the 64 KiB/file or 128 KiB total limit.');
    return { path: file.path, bytes };
  });
  return { rules, files };
}

export function checkPackage(prepared) {
  const { rules, files } = prepared;
  const inventory = [], issues = [], present = new Set();
  let errors = 0, warnings = 0, issuesTotal = 0, totalBytes = 0;
  const add = (code, severity, file, detail = {}) => {
    issuesTotal++; if (severity === 'error') errors++; else warnings++;
    if (issues.length < DELIVERY_LIMITS.maxFindings) issues.push({ code, severity, file: file ? safeLabel(file) : null, ...detail });
  };
  for (const file of files) {
    present.add(file.path); totalBytes += file.bytes.length;
    const text = file.bytes.toString('utf8');
    const scan = scanSecrets(text, { maxFindings: DELIVERY_LIMITS.maxFindings });
    const sensitive = sensitiveFileName(file.path), unsafeName = safeLabel(file.path) !== file.path;
    if (sensitive) add('SENSITIVE_FILE', 'error', file.path);
    if (unsafeName) add('SENSITIVE_FILENAME', 'error', null);
    for (const f of scan.findings) add(f.code, f.severity, file.path, { line: f.line });
    const detailedErrors = scan.findings.filter(f => f.severity === 'error').length;
    errors += scan.errors - detailedErrors;
    warnings += scan.warnings - (scan.findings.length - detailedErrors);
    issuesTotal += scan.total - scan.findings.length;
    const digest = createHash('sha256').update(file.bytes).digest('hex');
    inventory.push({ id: `file-${String(inventory.length + 1).padStart(3, '0')}`, path: safeLabel(file.path), bytes: file.bytes.length, sha256: scan.total || sensitive || unsafeName ? null : digest, scan: { credentialCandidates: scan.total, sensitiveFile: sensitive, textDecoded: true } });
    const rule = rules.files.find(r => r.path === file.path);
    if (!rule) { add('UNEXPECTED_FILE', rules.allowExtraFiles === false ? 'error' : 'warning', file.path); continue; }
    if (file.bytes.length < (rule.minBytes ?? 1)) add('BELOW_MIN_BYTES', 'error', file.path);
    if (file.bytes.length > (rule.maxBytes ?? DELIVERY_LIMITS.maxFileBytes)) add('ABOVE_MAX_BYTES', 'error', file.path);
    if (rule.sha256 && digest !== rule.sha256.toLowerCase()) add('HASH_MISMATCH', 'error', file.path);
    if (rule.type !== 'binary' && text.includes('\0')) { add('INVALID_UTF8_TEXT', 'error', file.path); continue; }
    if (rule.type === 'binary') add('BINARY_REQUIRES_REVIEW', 'warning', file.path);
    if (rule.type === 'json') {
      let value;
      try { value = JSON.parse(text); } catch { add('INVALID_JSON', 'error', file.path); continue; }
      if (rule.requiredKeys?.length && !object(value)) add('JSON_OBJECT_REQUIRED', 'error', file.path);
      else for (const key of rule.requiredKeys ?? []) if (!Object.hasOwn(value, key)) add('JSON_KEY_MISSING', 'error', file.path);
    }
  }
  for (const rule of rules.files) if (rule.required !== false && !present.has(rule.path)) add('REQUIRED_FILE_MISSING', 'error', rule.path);
  if (!inventory.length) add('EMPTY_DELIVERY', 'error', null);
  return {
    reportVersion: '1.0', tool: { name: 'Delivery Kit API', version: '0.1.0', affiliation: 'Independent tool; not endorsed by TermiX.' },
    status: errors ? 'blocked' : warnings ? 'review' : 'ready',
    summary: { files: inventory.length, bytes: totalBytes, errors, warnings, issuesTotal, issuesReturned: issues.length, issuesTruncated: issuesTotal > issues.length },
    files: inventory, issues,
    limitations: ['Inline UTF-8 files only; no URLs, server filesystem access or archive extraction.', 'Heuristic credential detection can miss secrets and produce false positives.', 'Matched content is not echoed; suspect-file hashes are withheld.', 'Hashes identify bytes, not authenticity or quality.', 'Ready means configured checks passed, not buyer acceptance or official protocol verification.'],
  };
}
