import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataExample } from '../src/examples.mjs';
import { connectLocal } from './connect.mjs';

export async function runWorkflow() {
  const session = await connectLocal();
  async function call(name, args) {
    const answer = await session.client.callTool({ name, arguments: args });
    if (answer.isError) throw new Error('The local workflow tool rejected its input.');
    const output = answer.structuredContent;
    if (output?.mode !== 'local' || output.paymentAuthorized !== false) throw new Error('Unexpected local result.');
    return output;
  }
  try {
    const before = await call('vls_data_check', dataExample);
    // These are explicitly authored corrections to fictional input, not guessed fixes to customer data.
    const correctedInput = { ...dataExample, data: 'id,date,price\n1,2026-02-28,10\n2,2026-11-27,20' };
    const after = await call('vls_data_check', correctedInput);
    const reportText = JSON.stringify(after.report, null, 2) + '\n';
    const summary = '# Fictional dataset quality review\n\nThe original input fails. The explicitly corrected fixture passes.\n'
      + 'Changes: fix an impossible date, supply a fictional missing price, and remove the repeated row.\n'
      + 'No payment, buyer approval, marketplace delivery or reputation event occurred.\n';
    const files = [
      { path: 'quality-report.json', content: reportText },
      { path: 'dataset.csv', content: correctedInput.data + '\n' },
      { path: 'findings.md', content: summary },
    ];
    const requirements = { version: 1, allowExtraFiles: false, files: [
      { path: 'quality-report.json', type: 'json', requiredKeys: ['reportVersion', 'outcome', 'summary'] },
      { path: 'dataset.csv', type: 'text' }, { path: 'findings.md', type: 'text' },
    ] };
    const incomplete = await call('vls_delivery_preflight', { files: files.slice(0, 2), requirements });
    const complete = await call('vls_delivery_preflight', { files, requirements });
    if (before.report.outcome !== 'fail' || after.report.outcome !== 'pass' ||
        incomplete.report.status !== 'blocked' || complete.report.status !== 'ready') {
      throw new Error('Workflow did not reach the expected real check outcomes.');
    }
    return { beforeInput: dataExample, correctedInput, before, after, incomplete, complete, files,
      summary: { input: 'fictional', transport: 'actual MCP over stdio', protocol: '2026-07-28',
        stages: ['failing data', 'explicitly corrected data passes', 'incomplete package blocked', 'complete package ready'],
        paymentAuthorized: false, paidSettlementVerified: false, marketplaceSubmission: false } };
  } finally { await session.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--out')) {
    console.error('Usage: node mcp/demo-workflow.mjs [--out output-directory]'); process.exitCode = 1;
  } else try {
    const demo = await runWorkflow();
    if (args.length) {
      const out = resolve(args[1]); await mkdir(out, { recursive: true });
      await writeFile(resolve(out, 'workflow.json'), JSON.stringify(demo, null, 2) + '\n');
      for (const file of demo.files) await writeFile(resolve(out, file.path), file.content);
    }
    console.log(JSON.stringify({ ...demo.summary, before: demo.before.report.summary,
      after: demo.after.report.summary, delivery: demo.complete.report.summary }, null, 2));
  } catch {
    console.error('Local MCP demonstration failed. No payment or marketplace action was performed.'); process.exitCode = 1;
  }
}
