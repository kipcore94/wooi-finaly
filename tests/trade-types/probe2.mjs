import {open} from './lib.mjs';const c=await open();const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const base={proposal:1,amount:1,basis:'stake',currency:'USD'};
const tests=JSON.parse(process.argv[2]);
for(const t of tests){let r;for(let k=0;k<10;k++){await sleep(1200);r=await c.send({...base,...t});if(r.error&&r.error.code==='RateLimit'){await sleep(15000);continue;}break;}
console.log(JSON.stringify(t),'=>',r.error?('ERR '+r.error.code+': '+r.error.message+(r.error.details?' '+JSON.stringify(r.error.details):'')):('OK ask='+r.proposal.ask_price+' payout='+r.proposal.payout+' '+(r.proposal.longcode||'').slice(0,120)));}
c.close();
