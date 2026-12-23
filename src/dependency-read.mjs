// Only for idempotent external reads. Never wrap payment verification or settlement.
export async function retryRead(read, pause = () => new Promise(resolve => setTimeout(resolve, 150)), onFailure = (_fields) => {}) {
  for(let attempt=1;attempt<=2;attempt++){
    const start=Date.now();
    try{return await read();}
    catch(error){onFailure({attempt,elapsedMs:Date.now()-start,status:error?.upstreamStatus});if(attempt===2)throw error;await pause();}
  }
}
/** @param {{read?:Function,now?:()=>number,ttlMs?:number,pause?:()=>Promise<void>,onFailure?:(fields:object)=>void}} [options] */
export function createAllowanceCheck({read,now=Date.now,ttlMs=20000,pause,onFailure}={}) {
  let validUntil=0,inFlight;
  return async () => {
    if(now()<validUntil)return true;
    if(inFlight)return inFlight;
    inFlight=(async()=>{
      const credit=await retryRead(read,pause,onFailure);
      const available=!!credit&&['available','low'].includes(credit.status)&&credit.exhausted===false;
      if(available)validUntil=now()+ttlMs;
      return available;
    })();
    try{return await inFlight;}finally{inFlight=undefined;}
  };
}
