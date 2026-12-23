import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';

export async function connectLocal({ modern = true, enableQuotes = false } = {}) {
  const client = new Client({ name: 'vls-local-workflow', version: '0.1.0' }, {
    versionNegotiation: { mode: modern ? { pin: '2026-07-28' } : 'legacy' },
  });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('./server.mjs', import.meta.url)), ...(enableQuotes ? ['--enable-quotes'] : [])],
    env: {}, stderr: 'pipe', maxBufferSize: 1048576,
  });
  const diagnostics = [];
  transport.stderr?.on('data', chunk => diagnostics.push(chunk.toString()));
  try { await client.connect(transport, { timeout: 10000 }); }
  catch (error) { await transport.close(); throw error; }
  return { client, diagnostics, close: () => client.close() };
}
