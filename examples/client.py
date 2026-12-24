"""Standard-library client. Inspects quotes; never signs or pays."""
import argparse
import base64
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

ORIGIN = 'https://vls-agent-quality-api.vls-agent-tools.workers.dev'
LOCAL_ORIGIN = 'http://127.0.0.1:8421'
PATHS = {
    'discover': '/v1/discover', 'compare': '/v1/compare', 'activity': '/v1/activity', 'token': '/v1/token',
    'data': '/v1/data-check', 'delivery': '/v1/delivery-check'}
EXPECTED = {
    'scheme': 'exact', 'network': 'eip155:56', 'amount': '10000000000000000',
    'asset': '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
    'payTo': '0x7069aa6072db19e7b932eae49c7e7c61c68acf74',
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def inspect_quote(quote, url):
    if (quote.get('x402Version') != 2 or quote.get('resource', {}).get('url') != url
            or not isinstance(quote.get('accepts'), list) or len(quote['accepts']) != 1):
        raise ValueError('Unexpected x402 version, resource or payment options.')
    terms = quote['accepts'][0]
    for key, value in EXPECTED.items():
        actual = terms.get(key)
        if not isinstance(actual, str) or (actual.lower() if key in ('asset', 'payTo') else actual) != value:
            raise ValueError(f'Payment term changed: {key}. Stop and review the listing.')
    if terms.get('maxTimeoutSeconds') != 120:
        raise ValueError('Unexpected quote timeout.')
    if terms.get('extra', {}).get('assetTransferMethod') != 'permit2':
        raise ValueError('Unexpected transfer method.')
    return {**terms, 'price': '0.01 USDC', 'tokenDecimals': 18}


def request_report(service, data, local=False):
    url = (LOCAL_ORIGIN if local else ORIGIN) + PATHS[service]
    body = json.dumps(data).encode('utf-8')
    if len(body) > 262144:
        raise ValueError('Request exceeds 256 KiB.')
    request = Request(url, data=body, headers={
        'Content-Type': 'application/json', 'User-Agent': 'VLS-Agent-Integration/0.1'
    }, method='POST')
    # Do not forward inputs through environment-configured proxies or redirects.
    opener = build_opener(ProxyHandler({}), NoRedirect())
    try:
        response = opener.open(request, timeout=20)
    except HTTPError as error:
        response = error
    with response:
        if response.code == 402:
            header = response.headers.get('PAYMENT-REQUIRED', '')
            if not header or len(header) > 65536:
                raise ValueError('Missing or oversized PAYMENT-REQUIRED header.')
            try:
                quote = json.loads(base64.b64decode(header, validate=True))
            except (ValueError, TypeError) as error:
                raise ValueError('Malformed PAYMENT-REQUIRED header.') from error
            return {'mode': 'unpaid-quote', 'httpStatus': 402, 'paymentAuthorized': False,
                    'reportReceived': False, 'terms': inspect_quote(quote, url)}
        if response.code != 200:
            raise ValueError(f'HTTP {response.code}; no payment or automatic retry was attempted.')
        if not local:
            raise ValueError('Unexpected public success without payment; inspect service readiness.')
        return {'mode': 'local-demo', 'httpStatus': 200, 'paymentAuthorized': False,
                'paidSettlementVerified': False, 'report': json.load(response)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('service', choices=PATHS)
    parser.add_argument('--local', action='store_true', help='Use the separate localhost-only demo.')
    parser.add_argument('--input', type=Path, help='Synthetic or redacted JSON input only.')
    args = parser.parse_args()
    if args.local and args.service not in ('data', 'delivery'):
        parser.error('Local reports support data and delivery. For offline intelligence run node examples/decision-demo.mjs')
    file = args.input or Path(__file__).parent / 'fixtures' / f'{args.service}.json'
    try:
        data = json.loads(file.read_text(encoding='utf-8'))
        print(json.dumps(request_report(args.service, data, args.local), indent=2))
    except Exception as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()
