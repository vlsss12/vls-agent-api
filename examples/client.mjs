// Quote inspection only: no wallet, signing, payment header or paid retry.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const ORIGIN = 'https://vls-agent-quality-api.vls-agent-tools.workers.dev';
export const LOCAL_ORIGIN = 'http://127.0.0.1:8421';
const PATHS = {
  discover: '/v1/discover', compare: '/v1/compare', activity: '/v1/activity', token: '/v1/token',
  data: '/v1/data-check', delivery: '/v1/delivery-check' };
const EXPECTED = {
  scheme: 'exact', network: 'eip155:56', amount: '10000000000000000',
  asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  payTo: '0x7069aa6072db19e7b932eae49c7e7c61c68acf74',
};

export function inspectQuote(quote, url) {
  if (quote?.x402Version !== 2 || quote?.resource?.url !== url ||
      !Array.isArray(quote.accepts) || quote.accepts.length !== 1) {
    throw new Error('Unexpected x402 version, resource or payment options. Stop and review the listing.');
  }
  const terms = quote.accepts[0];
  for (const [key, value] of Object.entries(EXPECTED)) {
    if (typeof terms[key] !== 'string' || (['asset','payTo'].includes(key) ? terms[key].toLowerCase() : terms[key]) !== value) {
      throw new Error(`Payment term changed: ${key}. Stop and review the listing.`);
    }
  }
  if (terms.maxTimeoutSeconds !== 120) throw new Error('Unexpected quote timeout.');
  if (terms.extra?.assetTransferMethod !== 'permit2') throw new Error('Unexpected transfer method.');
  return { ...terms, price: '0.01 USDC', tokenDecimals: 18 };
}

export async function requestReport(service, input, { local = false, origin } = {}) {
  if (!Object.hasOwn(PATHS, service)) throw new Error('Choose one of: ' + Object.keys(PATHS).join(', '));
  const base = origin ?? (local ? LOCAL_ORIGIN : ORIGIN);
  // Tests may select a dynamic loopback port. Remote inputs stay on the pinned HTTPS origin.
  if (base !== ORIGIN && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(base)) throw new Error('Unsupported origin.');
  const url = base + PATHS[service], body = JSON.stringify(input);
  if (Buffer.byteLength(body) > 262144) throw new Error('Request exceeds 256 KiB.');
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'VLS-Agent-Integration/0.1' }, body,
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (response.status === 402) {
    const header = response.headers.get('payment-required');
    if (!header || header.length > 65536) throw new Error('Missing or oversized PAYMENT-REQUIRED header.');
    let quote;
    try { quote = JSON.parse(Buffer.from(header, 'base64').toString('utf8')); }
    catch { throw new Error('Malformed PAYMENT-REQUIRED header.'); }
    return { mode: 'unpaid-quote', httpStatus: 402, paymentAuthorized: false,
      reportReceived: false, terms: inspectQuote(quote, url) };
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}; no payment or automatic retry was attempted.`);
  if (!local) throw new Error('Unexpected public success without payment; inspect service readiness.');
  return { mode: 'local-demo', httpStatus: response.status, paymentAuthorized: false,
    paidSettlementVerified: false, report: await response.json() };
}

export async function exampleFor(service) {
  if (!Object.hasOwn(PATHS, service)) throw new Error('Unknown report');
  return JSON.parse(await readFile(new URL(`./fixtures/${service}.json`, import.meta.url), 'utf8'));
}

async function main() {
  const args = process.argv.slice(2), service = args.shift();
  let local = false, file;
  while (args.length) {
    const flag = args.shift();
    if (flag === '--local') local = true;
    else if (flag === '--input' && args.length) file = args.shift();
    else throw new Error('Usage: node examples/client.mjs data|delivery|discover|compare|activity|token [--local] [--input sample.json]');
  }
  if (!Object.hasOwn(PATHS, service)) throw new Error('Choose one of: ' + Object.keys(PATHS).join(', '));
  if (local && !['data','delivery'].includes(service))
    throw new Error('Local reports support data and delivery. For offline intelligence run node examples/decision-demo.mjs');
  const input = file ? JSON.parse(await readFile(file, 'utf8')) : await exampleFor(service);
  console.log(JSON.stringify(await requestReport(service, input, { local }), null, 2));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(error => {
  console.error(error.message); process.exitCode = 1;
});
