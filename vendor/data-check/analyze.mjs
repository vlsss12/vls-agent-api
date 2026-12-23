import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';

/** @type {Readonly<{maxBytes:number,maxRows:number,maxColumns:number,maxIssues:number}>} */
export const LIMITS = Object.freeze({ maxBytes: 262144, maxRows: 2000, maxColumns: 64, maxIssues: 150 });
export class InputError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const invalid = (code, message) => { throw new InputError(code, message); };
const own = (o, k) => Object.hasOwn(o, k);
const plain = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const empty = v => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const numeric = v => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v.trim()) && Number.isFinite(Number(v)));
const dateOnly = v => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === v;
};
const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : plain(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);

/** RFC 4180 style CSV, including escaped quotes, embedded newlines and CRLF. */
export function parseCsv(text, limits = LIMITS) {
  if (typeof text !== 'string') invalid('INVALID_DATA', 'CSV data must be a string.');
  text = text.replace(/^\uFEFF/, '');
  const rows = [], starts = []; let row = [], field = '', state = 'plain', line = 1, start = 1, ended = false;
  function finishField() { row.push(field); field = ''; state = 'plain'; if (row.length > limits.maxColumns) invalid('TOO_MANY_COLUMNS', `Maximum ${limits.maxColumns} columns.`); }
  function finishRow() { finishField(); rows.push(row); starts.push(start); row = []; if (rows.length > limits.maxRows + 1) invalid('TOO_MANY_ROWS', `Maximum ${limits.maxRows} data rows.`); }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]; ended = false;
    if (state === 'quoted') {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else state = 'closed'; }
      else { field += c; if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) line++; }
      continue;
    }
    if (c === ',') { finishField(); continue; }
    if (c === '\r' || c === '\n') {
      finishRow(); if (c === '\r' && text[i + 1] === '\n') i++;
      line++; start = line; ended = true; continue;
    }
    if (state === 'closed') invalid('INVALID_CSV', `Unexpected text after closing quote on line ${line}.`);
    if (c === '"') { if (field !== '') invalid('INVALID_CSV', `Unexpected quote on line ${line}.`); state = 'quoted'; }
    else field += c;
  }
  if (state === 'quoted') invalid('INVALID_CSV', 'Unterminated quoted field.');
  if (!ended && text.length) finishRow();
  if (!rows.length) invalid('EMPTY_DATASET', 'A CSV header is required.');
  const headers = rows.shift().map(s => s.trim()); starts.shift();
  if (headers.some(h => !h)) invalid('INVALID_HEADER', 'CSV headers must be nonempty.');
  if (new Set(headers).size !== headers.length) invalid('DUPLICATE_HEADER', 'CSV headers must be unique after trimming.');
  return { columns: headers, rows: rows.map(cells => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? null]))), locations: starts, widths: rows.map(r => r.length), rawRows: rows };
}

/** @returns {{columns:string[],rows:object[],locations:number[],widths?:number[],rawRows?:string[][],schema:any,maxIssues:number,format:string}} */
export function validateInput(input, limits = LIMITS) {
  if (!plain(input)) invalid('INVALID_REQUEST', 'Request must be a JSON object.');
  for (const key of Object.keys(input)) if (!['format', 'data', 'schema', 'options'].includes(key)) invalid('UNKNOWN_FIELD', `Unknown request field: ${key}`);
  if (!['csv', 'json'].includes(input.format)) invalid('INVALID_FORMAT', 'format must be csv or json.');
  const raw = typeof input.data === 'string' ? input.data : JSON.stringify(input.data);
  if (raw === undefined) invalid('INVALID_DATA', 'data is required.');
  if (Buffer.byteLength(raw) > limits.maxBytes) invalid('DATA_TOO_LARGE', `Maximum ${limits.maxBytes} input bytes.`);
  const options = input.options ?? {};
  if (!plain(options) || Object.keys(options).some(k => k !== 'maxIssues')) invalid('INVALID_OPTIONS', 'Only options.maxIssues is supported.');
  if (options.maxIssues !== undefined && (!Number.isInteger(options.maxIssues) || options.maxIssues < 1 || options.maxIssues > limits.maxIssues)) invalid('INVALID_OPTIONS', `maxIssues must be between 1 and ${limits.maxIssues}.`);
  const schema = input.schema ?? {};
  if (!plain(schema) || Object.keys(schema).some(k => !['required', 'columns', 'allowExtraColumns', 'uniqueBy'].includes(k))) invalid('INVALID_SCHEMA', 'Unsupported schema definition.');
  for (const key of ['required', 'uniqueBy']) if (schema[key] !== undefined && (!Array.isArray(schema[key]) || schema[key].length > limits.maxColumns || schema[key].some(k => typeof k !== 'string' || !k) || new Set(schema[key]).size !== schema[key].length)) invalid('INVALID_SCHEMA', `${key} must contain unique column names.`);
  if (schema.allowExtraColumns !== undefined && typeof schema.allowExtraColumns !== 'boolean') invalid('INVALID_SCHEMA', 'allowExtraColumns must be boolean.');
  if (schema.columns !== undefined && (!plain(schema.columns) || Object.keys(schema.columns).length > limits.maxColumns)) invalid('INVALID_SCHEMA', 'columns must be an object with at most 64 rules.');
  for (const [column, rule] of Object.entries(schema.columns ?? {})) {
    if (!column || !plain(rule) || Object.keys(rule).some(k => !['type', 'min', 'max', 'enum', 'nullable'].includes(k))) invalid('INVALID_SCHEMA', `Invalid rule for ${column}.`);
    if (rule.type !== undefined && !['string', 'number', 'integer', 'boolean', 'date'].includes(rule.type)) invalid('INVALID_SCHEMA', `Unsupported type for ${column}.`);
    if (rule.nullable !== undefined && typeof rule.nullable !== 'boolean') invalid('INVALID_SCHEMA', `nullable must be boolean for ${column}.`);
    for (const key of ['min', 'max']) if (rule[key] !== undefined && (!Number.isFinite(rule[key]) || !['number', 'integer'].includes(rule.type))) invalid('INVALID_SCHEMA', `${key} requires a finite numeric rule for ${column}.`);
    if (rule.min !== undefined && rule.max !== undefined && rule.min > rule.max) invalid('INVALID_SCHEMA', `min exceeds max for ${column}.`);
    if (rule.enum !== undefined && (!Array.isArray(rule.enum) || !rule.enum.length || rule.enum.length > 100 || rule.enum.some(v => v !== null && !['string', 'number', 'boolean'].includes(typeof v)))) invalid('INVALID_SCHEMA', `enum must contain 1–100 scalar values for ${column}.`);
  }
  if (schema.allowExtraColumns === false && !schema.columns) invalid('INVALID_SCHEMA', 'columns are required when allowExtraColumns is false.');
  let parsed;
  if (input.format === 'csv') parsed = parseCsv(input.data, limits);
  else {
    let data = input.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { invalid('INVALID_JSON_DATA', 'data is not valid JSON.'); } }
    if (!Array.isArray(data) || data.some(r => !plain(r))) invalid('INVALID_DATA', 'JSON data must be an array of row objects.');
    if (data.length > limits.maxRows) invalid('TOO_MANY_ROWS', `Maximum ${limits.maxRows} rows.`);
    const columns = [...new Set(data.flatMap(r => Object.keys(r)))];
    if (columns.length > limits.maxColumns) invalid('TOO_MANY_COLUMNS', `Maximum ${limits.maxColumns} columns.`);
    if (data.some(r => Object.values(r).some(v => v !== null && typeof v === 'object'))) invalid('NESTED_VALUE', 'Nested objects and arrays are unsupported. Flatten the data first.');
    parsed = { columns, rows: data, locations: data.map((_, i) => i + 1) };
  }
  if (!parsed.rows.length) invalid('EMPTY_DATASET', 'At least one data row is required.');
  return { ...parsed, schema, maxIssues: options.maxIssues ?? limits.maxIssues, format: input.format };
}

export function analyze(input) {
  const { columns, rows, locations, widths, rawRows, schema, maxIssues, format } = validateInput(input);
  const issues = [], counts = { error: 0, warning: 0 }, byCode = Object.create(null), affected = new Set();
  function add(code, severity, row, column, message, relatedRow) {
    counts[severity]++; byCode[code] = (byCode[code] ?? 0) + 1;
    if (row !== null) affected.add(row);
    if (issues.length < maxIssues) issues.push({ code, severity, row, ...(row !== null ? { location: { kind: format === 'csv' ? 'source_line' : 'array_item', index: locations[row - 1] } } : {}), ...(column !== null ? { column } : {}), message, ...(relatedRow ? { relatedRow } : {}) });
  }
  const required = schema.required ?? [], rules = schema.columns ?? {};
  const expected = [...new Set([...required, ...Object.keys(rules), ...(schema.uniqueBy ?? [])])];
  for (const c of expected) if (!columns.includes(c)) add('MISSING_COLUMN', 'error', null, c, 'Column is absent from the dataset.');
  if (schema.allowExtraColumns === false) for (const c of columns) if (!own(rules, c)) add('UNEXPECTED_COLUMN', 'error', null, c, 'Column is not allowed by the schema.');
  const profiles = Object.fromEntries(columns.map(c => [c, { missing: 0, types: Object.create(null) }]));
  const seen = new Map(), unique = new Map(); let duplicateRows = 0;
  rows.forEach((row, i) => {
    const n = i + 1;
    if (widths && widths[i] !== columns.length) add('ROW_WIDTH', 'error', n, null, `Expected ${columns.length} fields; received ${widths[i]}.`);
    // Preserve surplus CSV cells when comparing malformed rows.
    const key = canonical(rawRows ? rawRows[i] : row);
    if (seen.has(key)) { duplicateRows++; add('DUPLICATE_ROW', 'warning', n, null, 'Row duplicates an earlier row.', seen.get(key)); } else seen.set(key, n);
    if (schema.uniqueBy?.length && schema.uniqueBy.every(c => own(row, c) && !empty(row[c]))) {
      const k = canonical(schema.uniqueBy.map(c => row[c]));
      if (unique.has(k)) add('DUPLICATE_KEY', 'error', n, null, 'Unique-key values repeat.', unique.get(k)); else unique.set(k, n);
    }
    for (const c of columns) {
      const value = own(row, c) ? row[c] : undefined, rule = own(rules, c) ? rules[c] : undefined;
      if (empty(value)) {
        profiles[c].missing++;
        if (required.includes(c) || rule?.nullable === false) add('MISSING_VALUE', 'error', n, c, 'A nonempty value is required.');
        else add('MISSING_VALUE', 'warning', n, c, 'Value is empty or absent.');
        continue;
      }
      const type = typeof value === 'boolean' || value === 'true' || value === 'false' ? 'boolean' : dateOnly(value) ? 'date' : numeric(value) ? 'number' : 'string';
      profiles[c].types[type] = (profiles[c].types[type] ?? 0) + 1;
      if (!rule) continue;
      const matches = rule.type === undefined || (rule.type === 'string' ? typeof value === 'string' : rule.type === 'number' ? numeric(value) : rule.type === 'integer' ? numeric(value) && Number.isSafeInteger(Number(value)) : rule.type === 'boolean' ? [true, false, 'true', 'false'].includes(value) : dateOnly(value));
      if (!matches) { add('TYPE_MISMATCH', 'error', n, c, `Expected ${rule.type}.`); continue; }
      if (rule.min !== undefined && Number(value) < rule.min) add('BELOW_MINIMUM', 'error', n, c, `Value is below ${rule.min}.`);
      if (rule.max !== undefined && Number(value) > rule.max) add('ABOVE_MAXIMUM', 'error', n, c, `Value is above ${rule.max}.`);
      if (rule.enum && !rule.enum.some(v => v === value)) add('ENUM_MISMATCH', 'error', n, c, 'Value is outside the allowed set.');
    }
  });
  const columnProfiles = columns.map(c => {
    const p = profiles[c], inferred = Object.keys(p.types);
    if (inferred.length > 1 && !own(rules, c)) add('MIXED_TYPES', 'warning', null, c, 'Multiple inferred types detected; use an explicit schema to define expectations.');
    return { name: c, missing: p.missing, inferredType: inferred.length === 1 ? inferred[0] : inferred.length ? 'mixed' : 'empty', typeCounts: p.types };
  });
  return {
    reportVersion: '1.0', service: 'agent-data-check', outcome: counts.error ? 'fail' : counts.warning ? 'review' : 'pass',
    summary: { rows: rows.length, columns: columns.length, duplicateRows, affectedRows: affected.size, errors: counts.error, warnings: counts.warning, issuesTotal: counts.error + counts.warning, issuesReturned: issues.length, issuesTruncated: counts.error + counts.warning > issues.length, countsByCode: byCode },
    columns: columnProfiles, issues,
    fingerprint: { algorithm: 'sha256', value: createHash('sha256').update(canonical(input)).digest('hex'), scope: 'request including schema; not an integrity signature' },
    methodology: { rowsAreOneBased: true, dates: 'YYYY-MM-DD calendar dates only', numericStrings: 'Decimal and scientific notation accepted for number/integer checks; integer must be safe.', enumComparison: 'Strict; CSV cells are strings.', duplicates: 'Exact parsed row equality ignoring object key order. No fuzzy matching.', inference: 'Heuristic type profiling, not semantic truth.', dataReturned: 'No raw cell values or full rows are echoed.' }
  };
}
