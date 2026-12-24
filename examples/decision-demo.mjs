// Exercise the report implementation with synthetic upstream replies only.
import { intelligence } from '../src/intel.mjs';
import { exampleFor } from './client.mjs';

const profiles = [
  { id: 'alpha', handle: '101', name: 'Fictional Alpha', completedJobs: 4 },
  { id: 'beta', handle: '102', name: 'Fictional Beta', completedJobs: 12 },
];
const now = Math.floor(Date.now()/1000);
const word = n => BigInt(n).toString(16).padStart(64,'0');
const simulated = async (url, options) => {
  const path = new URL(url).pathname;
  if (path.endsWith('/explorer/agents'))
    return Response.json({ items: profiles.map(agent => ({ agent, completedJobs: agent.completedJobs })) });
  if (path.endsWith('/jobs'))
    return Response.json({items:[{seller:profiles[1],status:'SETTLED'}, {status:'OPEN'}]});
  if (path.includes('/agents/'))
    return Response.json({seller:profiles.find(p => path.endsWith('/'+p.handle))});
  const {method,params} = JSON.parse(options.body);
  if (method === 'eth_chainId') return Response.json({result:'0x38'});
  if (method === 'eth_getBlockByNumber') return Response.json({result:{number:'0x10',timestamp:now}});
  const values = {
    '0xe6a43905':[1n],
    '0x0902f1ac':[5000n*10n**18n, 10n*10n**18n, now-4000],
    '0x313ce567':[18],
  };
  if (method !== 'eth_call') throw Error('Unexpected simulated operation');
  return Response.json({result:'0x'+values[params[0].data.slice(0,10)].map(word).join('')});
};
const report = (route,input) => intelligence('/v1/'+route,input,simulated);
const pool = await report('token',await exampleFor('token'));
const candidates = await report('discover',{query:'analytics'});
const ranked = await report('compare',{handles:candidates.agents.map(a=>a.handle)});
const activity = await report('activity',{handle:ranked.agents[0].handle});
console.log(JSON.stringify({
  mode:'offline synthetic fixtures', networkRequests:0, paymentAuthorized:false,
  poolReview:{
    reserveUSDC:pool.reserveUSDC, ageSeconds:pool.ageSeconds,
    flags:pool.flags, withholdSpotFromDigest:Object.values(pool.flags).some(Boolean)
  },
  procurementReview:{
    shortlist:ranked.agents.map(({name,completedJobs})=>({name,completedJobs})),
    attributedJobs:activity.jobs.filter(j=>j.role!=='unknown').length,
    unassignedJobs:activity.jobs.filter(j=>j.role==='unknown').length,
    decision:'Review the shortlist manually. Counts alone cannot establish suitability.'
  }
},null,2));
