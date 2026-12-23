// Isolated, localhost-only demo. Not imported by the Worker; no payment code.
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { runDataCheck } from '../src/data-check.mjs';
import { preparePackage, checkPackage } from '../src/delivery.mjs';

export function createDemoServer() {
  return http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Demo-Only', 'true');
    const reply = (code, data) => { res.writeHead(code); res.end(JSON.stringify(data)); };
    if (req.method !== 'POST' || !['/v1/data-check', '/v1/delivery-check'].includes(req.url)) {
      return reply(404, { error: 'Use POST /v1/data-check or /v1/delivery-check.' });
    }
    // Browser pages and live authorizations cannot use this local demo.
    if (req.headers.origin || req.headers['payment-signature']) return reply(403, { error: 'Local CLI demo only.' });
    if (!/^application\/json(?:;.*)?$/i.test(req.headers['content-type'] ?? '')) return reply(415, { error: 'Use application/json.' });
    try {
      const chunks = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 262144) return reply(413, { error: 'Input exceeds 256 KiB.' });
        chunks.push(chunk);
      }
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const report = req.url === '/v1/data-check'
        ? runDataCheck(input)
        : checkPackage(preparePackage(input));
      reply(200, report);
    } catch {
      reply(422, { error: 'Invalid input. Check the published schema and limits.' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createDemoServer();
  server.listen(8421, '127.0.0.1', () => console.log('Local demo on http://127.0.0.1:8421; no payments, no on-chain settlement.'));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
}
