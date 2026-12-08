import {open} from './lib.mjs';import {loadApp} from './harness.mjs';import fs from 'fs';
const file=process.argv[2]||'../../backup/index.original.html';const label=process.argv[3]||'initial';
const cf=JSON.parse(fs.readFileSync('cf.json','utf8'));
const TYPES=[['UP','CALL'],['DOWN','PUT'],['HIGHER','HIGHER'],['LOWER','LOWER'],['ENDS BETWEEN','EXPIRYRANGE'],['ENDS OUTSIDE','EXPIRYMISS'],['STAYS BETWEEN','RANGE'],['GOES OUTSIDE','UPORDOWN'],['HIGH TICK','TICKHIGH'],['LOW TICK','TICKLOW']];
const app=loadApp(file);
const c=await open();
const results=[];const unsupSeen={};const sleep=ms=>new Promise(r=>setTimeout(r,ms));const only=process.env.ONLY?process.env.ONLY.split(','):null;
const mode=process.argv[4]||'default'; // default: app defaults (6 m). auto: let the app pick (after fix)
for(const sym of Object.keys(cf)){
  for(const [name,ct] of TYPES){if(only&&!only.includes(ct))continue;
    const offered=Array.isArray(cf[sym])&&cf[sym].some(a=>a.contract_type===ct);
    const off=Array.isArray(cf[sym])?cf[sym].filter(a=>a.contract_type===ct):[];
    // choose barrier inputs the way a user following Deriv's suggested barriers would
    const intr=off.find(a=>a.expiry_type==='intraday')||off.find(a=>a.expiry_type==='tick')||off[0]||{};
    let b='',lb='';
    if(['HIGHER','LOWER'].includes(ct))b=intr.barrier||'+0.1';
    if(['EXPIRYRANGE','EXPIRYMISS','RANGE','UPORDOWN'].includes(ct)){b=intr.high_barrier||'+1';lb=intr.low_barrier||'-1';}
    if(['TICKHIGH','TICKLOW'].includes(ct))b='3';
    app.set('symbol',sym);app.set('c1',ct);app.set('b1',b);app.set('lb1',lb);app.set('duration1','6');app.set('unit1','m');app.set('duration2','6');app.set('unit2','m');
    if(app.api.updateExtraContractFields)app.api.updateExtraContractFields(1);
    if(mode==='auto'&&app.api.api&&app.api.api.applyDurationFor)app.api.api.applyDurationFor(1,off);
    let req,err=null,r;
    try{app.api.validateExtraContractInputs();req=app.api.proposalRequest(1,1,'USD');}catch(e){err='APP VALIDATION: '+e.message;}
    if(!err){if(!offered&&unsupSeen[ct+'|'+(cf[sym].error?'nosym':'sym')]){err='SKIPPED (not offered by Deriv for this symbol)';}else{unsupSeen[ct+'|'+(cf[sym].error?'nosym':'sym')]=!offered;for(let k=0;k<20;k++){await sleep(1100);r=await c.send(req);if(r.error&&r.error.code==='RateLimit'){await sleep(15000);continue;}break;}if(r.error)err=r.error.code+': '+r.error.message;}}
    const res={sym,name,ct,offered,pass:!err,err,req:req?{...req,req_id:undefined}:null,ask:r&&r.proposal?r.proposal.ask_price:null,payout:r&&r.proposal?r.proposal.payout:null,id:r&&r.proposal?r.proposal.id:null};
    results.push(res);
  }
}
fs.writeFileSync('results-'+label+'.json',JSON.stringify(results,null,1));
// summary
const by={};for(const r of results){const k=r.name;by[k]=by[k]||{off:0,pass:0,fail:{},unsup:0,unsupPass:0};if(!r.offered){by[k].unsup++;if(!/SKIPPED/.test(r.err||''))by[k].unsupErr=r.err;if(r.pass)by[k].unsupPass++;continue;}by[k].off++;if(r.pass)by[k].pass++;else{const e=r.err.replace(/[\d.]+/g,'#');by[k].fail[e]=(by[k].fail[e]||0)+1;}}
for(const [k,v] of Object.entries(by))console.log(k.padEnd(14),'offered on',v.off,'symbols; PASS',v.pass,'; unsupported',v.unsup,'(unsup that still quoted:',v.unsupPass+')\n    unsupported sample error:',v.unsupErr||'-','\n    fails:',JSON.stringify(v.fail));
c.close();
