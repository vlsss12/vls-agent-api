import {readFile,writeFile} from 'node:fs/promises';
const origin='https://vls-agent-quality-api.vls-agent-tools.workers.dev';
const results=[];
for(const name of ['data-check','delivery-check']) {
 const input=JSON.parse(await readFile(new URL(`./${name}.json`,import.meta.url),'utf8'));
 const response=await fetch(`${origin}/v1/${name}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(20000)});
 if(response.status!==402) throw new Error(`${name}: expected unpaid HTTP 402, got ${response.status}`);
 const header=response.headers.get('payment-required');
 if(!header)throw new Error(`${name}: missing payment requirements`);
 const quote=JSON.parse(Buffer.from(header,'base64').toString('utf8'));
 if(quote.x402Version!==2 || !Array.isArray(quote.accepts) || quote.accepts.length!==1 || quote.resource?.url!==origin+'/v1/'+name)throw new Error(`${name}: invalid x402 v2 quote`);
 const option=quote.accepts[0];
 if(option.scheme!=='exact'||option.maxTimeoutSeconds!==120||option.extra?.assetTransferMethod!=='permit2'||typeof option.amount!=='string')throw new Error(name+': unexpected scheme, timeout, transfer method or amount type');
 const terms=quote.accepts.map(x=>({scheme:x.scheme,network:x.network,asset:x.asset,amount:x.amount,payTo:x.payTo}));
 for(const x of terms)if(x.network!=='eip155:56'||x.asset?.toLowerCase()!=='0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'||String(x.amount)!=='10000000000000000'||x.payTo?.toLowerCase()!=='0x7069aa6072db19e7b932eae49c7e7c61c68acf74')throw new Error(`${name}: terms differ from the documented 0.01 USDC BNB Chain quote; stop for review`);
 results.push({endpoint:`/v1/${name}`,httpStatus:402,terms,reportReceived:false,paymentAuthorized:false});
}
const evidence={checkedAt:new Date().toISOString(),mode:'unpaid-quote-preview',results};
await writeFile(new URL('./quote-evidence.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence,null,2));
