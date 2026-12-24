import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connectLocal } from '../connect.mjs';
import { runWorkflow } from '../demo-workflow.mjs';
import { dataExample, deliveryExample } from '../../src/examples.mjs';

async function withSession(options, fn) {
  const session = await connectLocal(options);
  try { await fn(session.client); assert.equal(session.diagnostics.join(''), ''); }
  finally { await session.close(); }
}
async function expectToolFailure(client, name, args) {
  let failed = false;
  try { failed = (await client.callTool({ name, arguments: args })).isError === true; }
  catch { failed = true; }
  assert.ok(failed, 'Invalid input or an unavailable tool must fail.');
}

for (const modern of [true, false]) test(`real stdio ${modern ? '2026' : 'legacy'} connection exposes only local tools by default`, async () => {
  await withSession({ modern }, async client => {
    const list = await client.listTools();
    assert.deepEqual(list.tools.map(x => x.name).sort(), ['vls_data_check', 'vls_delivery_preflight']);
    for (const tool of list.tools) {
      assert.equal(tool.annotations.readOnlyHint, true); assert.equal(tool.annotations.openWorldHint, false);
      assert.equal(tool.inputSchema.additionalProperties, false);
    }
    const result = await client.callTool({ name: 'vls_data_check', arguments: dataExample });
    assert.equal(result.structuredContent.report.outcome, 'fail');
    assert.equal(result.structuredContent.paymentAuthorized, false);
    const guide = await client.readResource({ uri: 'vls://guide' });
    assert.ok(guide.contents[0].text.includes('No tool can sign or pay'));
    await expectToolFailure(client, 'vls_get_payment_quote', { service: 'data' });
  });
});

test('complete real MCP workflow progresses from failing data to a ready package with matching file hashes', async () => {
  const demo = await runWorkflow();
  assert.equal(demo.before.report.summary.errors, 4); assert.equal(demo.before.report.summary.warnings, 1);
  assert.equal(demo.after.report.summary.errors, 0); assert.equal(demo.after.report.outcome, 'pass');
  assert.equal(demo.incomplete.report.status, 'blocked'); assert.equal(demo.complete.report.status, 'ready');
  assert.ok(demo.incomplete.report.issues.some(x => x.code === 'REQUIRED_FILE_MISSING'));
  for (const file of demo.files) {
    const record = demo.complete.report.files.find(x => x.path === file.path);
    assert.equal(record.sha256, createHash('sha256').update(file.content).digest('hex'));
  }
  assert.equal(demo.summary.paidSettlementVerified, false); assert.equal(demo.summary.marketplaceSubmission, false);
});

test('credential-candidate detection survives the MCP transport without matched values or suspect hashes', async () => {
  const secret = 'ghp_' + 'z'.repeat(36);
  const input = { ...deliveryExample, files: [{ path: 'report.json', content: JSON.stringify({ summary: secret, findings: [] }) }] };
  await withSession({}, async client => {
    const result = await client.callTool({ name: 'vls_delivery_preflight', arguments: input });
    assert.equal(result.structuredContent.report.status, 'blocked');
    assert.equal(result.structuredContent.report.files[0].sha256, null);
    assert.ok(!JSON.stringify(result).includes(secret));
  });
});

test('MCP rejects oversized data, surplus fields, path traversal and URL-based inputs', async () => {
  await withSession({}, async client => {
    for (const input of [
      { format: 'csv', data: 'value\n' + 'é'.repeat(32768) },
      { format: 'json', data: Array.from({ length: 501 }, (_, id) => ({ id })) },
      { ...dataExample, options: { maxIssues: 101 } },
      { ...dataExample, command: 'caller-input-is-not-a-command' },
    ]) await expectToolFailure(client, 'vls_data_check', input);
    for (const files of [
      [{ path: '../private.txt', content: 'test' }],
      [{ path: '/private.txt', content: 'test' }],
      [{ path: 'report.json', url: 'https://example.com/private' }],
    ]) await expectToolFailure(client, 'vls_delivery_preflight', { ...deliveryExample, files });
  });
});

test('remote quote tool is available only with an explicit operator flag and has no payment fields', async () => {
  await withSession({ enableQuotes: true }, async client => {
    const list = await client.listTools(); const quote = list.tools.find(x => x.name === 'vls_get_payment_quote');
    assert.equal(list.tools.length, 3); assert.equal(quote.annotations.openWorldHint, true);
    assert.deepEqual(Object.keys(quote.inputSchema.properties), ['service']);
    assert.deepEqual(quote.inputSchema.properties.service.enum, ['data','delivery','discover','compare','activity','token']);
    await expectToolFailure(client, 'vls_get_payment_quote', { service: 'data', signature: 'not-a-payment' });
  });
});
