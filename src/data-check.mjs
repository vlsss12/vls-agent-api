import { analyze, validateInput, InputError } from '../vendor/data-check/analyze.mjs';
import { Buffer } from 'node:buffer';

export const DATA_LIMITS = Object.freeze({ maxBytes: 65536, maxRows: 500, maxColumns: 32, maxIssues: 100 });

export function runDataCheck(input) {
  if (Buffer.byteLength(JSON.stringify(input) ?? '') > 262144) {
    throw new InputError('BODY_TOO_LARGE', 'Request exceeds 256 KiB.');
  }
  // The vendored analyzer has its own wider defaults and accepts only one argument.
  // Validate the smaller API/MCP limits explicitly before calling it.
  validateInput(input, DATA_LIMITS);
  const report = analyze(input);
  report.issues = report.issues.slice(0, DATA_LIMITS.maxIssues);
  report.summary.issuesReturned = report.issues.length;
  report.summary.issuesTruncated = report.summary.issuesTotal > report.issues.length;
  return report;
}
