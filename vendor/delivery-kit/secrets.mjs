// Findings contain locations and detector names, never matched values or snippets.
/** @type {Array<[string,string,RegExp]>} */
const detectors = [
  ['PRIVATE_KEY_PEM', 'error', /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g],
  ['AWS_ACCESS_KEY_ID', 'error', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['GITHUB_TOKEN', 'error', /\b(?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})\b/g],
  ['API_SECRET_TOKEN', 'error', /\b(?:sk-proj-[A-Za-z0-9_-]{20,255}|sk_live_[A-Za-z0-9]{16,255}|sk-[A-Za-z0-9]{32,255})\b/g],
  ['AUTHENTICATED_CONNECTION_URI', 'error', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/[^\s:/@]+:[^\s/@]{3,}@/g],
  ['JWT_CANDIDATE', 'warning', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
];
const placeholder = value => /^(?:<[^>]+>|\$\{[^}]+\}|(?:your|example|sample|dummy|fake|test|replace|change)[-_ ].*|redacted|placeholder|x{8,}|0{8,})$/i.test(value);

export function scanSecrets(text, { maxFindings = 100 } = {}) {
  const findings = [];
  let total = 0, errors = 0, warnings = 0;
  function add(code, severity, offset) {
    total++; if (severity === 'error') errors++; else warnings++;
    if (findings.length < maxFindings) findings.push({ code, severity, line: text.slice(0, offset).split('\n').length });
  }
  for (const [code, severity, pattern] of detectors) {
    pattern.lastIndex = 0;
    for (const m of text.matchAll(pattern)) add(code, severity, m.index);
  }
  // Deliberately broad assignment detector: potential credentials need human review.
  const assignments = /\b(?:[A-Za-z][A-Za-z0-9]*[_-])*(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret[_-]?access[_-]?key|password|private[_-]?key|seed[_-]?phrase|mnemonic)\b["']?\s*[:=]\s*["']?([^\r\n"',;]{8,512})/gi;
  for (const m of text.matchAll(assignments)) {
    const value = m[1].trim();
    if (!placeholder(value)) add('CREDENTIAL_ASSIGNMENT', 'error', m.index);
  }
  return { findings, total, errors, warnings, truncated: total > findings.length };
}

export function sensitiveFileName(name) {
  const base = name.split('/').at(-1);
  return /^\.env(?:$|\.)/i.test(base) && !/\.(?:example|sample|template)$/i.test(base)
    || /^(?:id_rsa|id_ed25519|credentials|\.npmrc|\.pypirc)$/i.test(base)
    || /\.(?:pem|key|p12|pfx|keystore)$/i.test(base);
}

export function safeLabel(value) {
  const s = String(value);
  if (/[\x00-\x1f\x7f]/.test(s) || scanSecrets(s, { maxFindings: 0 }).total) return '[redacted filename]';
  return s;
}
