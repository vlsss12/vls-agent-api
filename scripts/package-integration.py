"""Build the public integration kit from an explicit non-secret allowlist."""
from pathlib import Path
import hashlib
import json
import zipfile
import base64

root = Path(__file__).resolve().parents[1]
out = root / 'dist' / 'TermiX-Agent-Integration-Kit.zip'
out.parent.mkdir(exist_ok=True)
fixtures = ['fixtures/' + name + '.json' for name in ['discover', 'compare', 'activity', 'token']]
files = [root / path for path in [
    *['examples/' + path for path in fixtures],
    'src/intel.mjs', 'examples/decision-demo.mjs', 'examples/README.md', 'examples/client.mjs', 'examples/client.py',
    'examples/customer-demo/run.mjs', 'examples/customer-demo/README.md',
    'examples/consumer-agent/agent.mjs', 'examples/consumer-agent/README.md',
    'examples/consumer-agent/proposed-fictional.json',
    'examples/market-research/run.mjs', 'examples/market-research/README.md',
    'examples/market-research/recorded.json', 'examples/market-research/summary.md',
    'examples/demo-server.mjs', 'examples/fixtures/data.json', 'examples/fixtures/delivery.json',
    'examples/workflow/workflow.json', 'examples/workflow/quality-report.json',
    'examples/workflow/dataset.csv', 'examples/workflow/findings.md',
    'mcp/server.mjs', 'mcp/connect.mjs', 'mcp/demo-workflow.mjs',
    'mcp/README.md', 'mcp/mcp-config.example.json', 'mcp/package.json', 'mcp/package-lock.json',
    'mcp/test/mcp.test.mjs',
]]
files += [root / 'src/data-check.mjs', root / 'src/delivery.mjs', root / 'src/examples.mjs', root / 'test/clients.test.mjs']
files += list((root / 'vendor').rglob('*.mjs'))
package = {'name': 'vls-agent-integration-kit', 'version': '0.2.0', 'private': True,
           'type': 'module', 'engines': {'node': '>=22'},
           'scripts': {'demo': 'node examples/demo-server.mjs', 'test': 'node --test test/clients.test.mjs',
                       'mcp': 'node mcp/server.mjs', 'demo:mcp': 'node mcp/demo-workflow.mjs',
                       'test:mcp': 'npm --prefix mcp test'}}

def add(archive, name, text):
    # Stable metadata makes repeated builds with identical source byte-identical.
    info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o100644 << 16
    archive.writestr(info, text)

with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
    for file in sorted(files):
        text = file.read_text(encoding='utf-8')
        if '/Users/' in text or 'mehdipiran' in text.lower():
            raise ValueError('Personal path or name in public integration source.')
        add(archive, str(file.relative_to(root)), text)
    add(archive, 'README.md', (root / 'examples/README.md').read_text(encoding='utf-8'))
    add(archive, 'package.json', json.dumps(package, indent=2) + '\n')

assets = {}
for path in [*fixtures, 'README.md', 'client.mjs', 'client.py', 'fixtures/data.json', 'fixtures/delivery.json']:
    assets['/integration/' + ('guide.md' if path == 'README.md' else path)] = {
        'type': 'application/json' if path.endswith('.json') else 'text/plain; charset=utf-8',
        'body': (root / 'examples' / path).read_text(encoding='utf-8'),
    }
assets['/integration/kit.zip'] = {'type': 'application/zip', 'encoding': 'base64',
                                  'body': base64.b64encode(out.read_bytes()).decode('ascii')}
assets['/integration/mcp.md'] = {'type': 'text/plain; charset=utf-8', 'body': (root / 'mcp/README.md').read_text(encoding='utf-8')}
assets['/integration/mcp-config.json'] = {'type': 'application/json', 'body': (root / 'mcp/mcp-config.example.json').read_text(encoding='utf-8')}
assets['/integration/workflow.json'] = {'type': 'application/json', 'body': (root / 'examples/workflow/workflow.json').read_text(encoding='utf-8')}
customer_out = root / 'dist' / 'VLS-Customer-Quickstart.zip'
with zipfile.ZipFile(customer_out, 'w', zipfile.ZIP_DEFLATED) as archive:
    for name in ['README.md', 'quote-preview.mjs', 'data-check.json', 'delivery-check.json']:
        text = (root / 'examples/customer-quickstart' / name).read_text(encoding='utf-8')
        if '/Users/' in text or 'mehdipiran' in text.lower():
            raise ValueError('Personal information in public customer quickstart.')
        add(archive, 'VLS-Customer-Quickstart/' + name, text)
assets['/integration/customer-quickstart.zip'] = {
    'type': 'application/zip', 'encoding': 'base64',
    'filename': 'VLS-Customer-Quickstart.zip',
    'body': base64.b64encode(customer_out.read_bytes()).decode('ascii')}
for name, mime in [('README.md', 'text/plain; charset=utf-8'), ('recorded.json', 'application/json'), ('summary.md', 'text/plain; charset=utf-8')]:
    public_name = {'README.md': 'market-research.md', 'recorded.json': 'market-research.json', 'summary.md': 'market-summary.md'}[name]
    assets['/integration/' + public_name] = {'type': mime, 'body': (root / 'examples/market-research' / name).read_text(encoding='utf-8')}
assets['/integration/consumer-agent.md'] = {'type': 'text/plain; charset=utf-8', 'body': (root / 'examples/consumer-agent/README.md').read_text(encoding='utf-8')}
assets['/integration/customer-demo.md'] = {'type': 'text/plain; charset=utf-8', 'body': (root / 'examples/customer-demo/README.md').read_text(encoding='utf-8')}
(root / 'src/integration-assets.mjs').write_text(
    '// Generated by scripts/package-integration.py from an explicit public-file allowlist.\n'
    + 'export const integrationAssets = ' + json.dumps(assets, ensure_ascii=True) + ';\n', encoding='utf-8')
print(json.dumps({'kitBytes': out.stat().st_size, 'sha256': hashlib.sha256(out.read_bytes()).hexdigest(),
                  'publicAssets': len(assets)}))
