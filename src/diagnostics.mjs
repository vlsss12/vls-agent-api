const STAGES=new Set(['supported','allowance','payment-init','payment-verify','payment-settle','replay-guard','source-read','settlement-start','settlement-finish','request']);
const PATHS=new Set(['/v1/discover','/v1/compare','/v1/activity','/v1/token','/v1/data-check','/v1/delivery-check']);
const REASONS=new Set(['PAYER_RECONCILIATION_REQUIRED','SETTLEMENT_LEDGER_UNAVAILABLE','MERCHANT_CHECK_UNAVAILABLE','MERCHANT_GUARD_BLOCKED']);
const CODES=new Set(['PAYMENTS_NOT_CONFIGURED','PAYMENTS_NOT_ENABLED','FREE_ALLOWANCE_UNAVAILABLE','PAYMENT_SERVICE_UNAVAILABLE','PAYMENT_INIT_UNAVAILABLE','ALLOWANCE_CHECK_UNAVAILABLE','PAYMENT_VERIFY_UNAVAILABLE','PAYMENT_ALREADY_RESERVED','REPLAY_GUARD_UNAVAILABLE','SETTLEMENT_UNKNOWN','SETTLEMENT_NOT_CONFIRMED','SETTLEMENT_PAUSED','SETTLEMENT_LEDGER_FINISH_FAILED','SETTLEMENT_RECONCILIATION_REQUIRED','MERCHANT_LOCKED','CHECK_FAILED','SOURCE_UNAVAILABLE','INTERNAL_ERROR']);
/** @param {{stage?:string,code?:string,status?:number,attempt?:number,elapsedMs?:number,requestId?:string,path?:string,reason?:string,outcome?:string}} [fields] */
export function diagnostic({stage,code,status,attempt,elapsedMs,requestId,path,reason,outcome}={}){
 const record={event:'vls_diagnostic',stage:STAGES.has(stage)?stage:'request',code:CODES.has(code)?code:'DEPENDENCY_READ_FAILED'};
 if(PATHS.has(path))record.path=path;
 if(code==='SETTLEMENT_PAUSED'&&REASONS.has(reason))record.reason=reason;
 if((code==='SETTLEMENT_LEDGER_FINISH_FAILED'||code==='SETTLEMENT_RECONCILIATION_REQUIRED')&&['CONFIRMED','UNCONFIRMED'].includes(outcome))record.outcome=outcome;
 if(Number.isInteger(status)&&status>=100&&status<=599)record.status=status;
 if(Number.isInteger(attempt)&&attempt>=1&&attempt<=2)record.attempt=attempt;
 if(Number.isFinite(elapsedMs))record.elapsedMs=Math.min(60000,Math.max(0,Math.round(elapsedMs)));
 if(typeof requestId==='string'&&/^[a-f0-9-]{36}$/.test(requestId))record.requestId=requestId;
 return record;
}
export function logFailure(fields){console.warn(JSON.stringify(diagnostic(fields)));}
