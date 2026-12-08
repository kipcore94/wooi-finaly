import {open} from './lib.mjs';import {loadApp} from './harness.mjs';import fs from 'fs';
const file=process.argv[2],label=process.argv[3];
const cf=JSON.parse(fs.readFileSync('cf.json','utf8'));
const PAIRS=[['UP','CALL','PUT'],['DOWN','PUT','CALL'],['HIGHER','HIGHER','LOWER'],['LOWER','LOWER','HIGHER'],['ENDS BETWEEN','EXPIRYRANGE','EXPIRYMISS'],['ENDS OUTSIDE','EXPIRYMISS','EXPIRYRANGE'],['STAYS BETWEEN','RANGE','UPORDOWN'],['GOES OUTSIDE','UPORDOWN','RANGE'],['HIGH TICK','TICKHIGH','TICKLOW'],['LOW TICK','TICKLOW','TICKHIGH']];
const only=process.env.ONLY?process.env.ONLY.split(','):null, syms=process.env.SYMS?process.env.SYMS.split(','):Object.keys(cf);
const app=loadApp(file),g=app.api.get,E=app.els;
const c=await open();const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function quote(req){let r;for(let k=0;k<20;k++){await sleep(1100);r=await c.send({...req});if(r.error&&r.error.code==='RateLimit'){await sleep(15000);continue;}break;}return r;}
const results=[];
for(const sym of syms){for(const [name,t1,t2] of PAIRS){if(only&&!only.includes(t1))continue;
  const offered=Array.isArray(cf[sym])&&cf[sym].some(a=>a.contract_type===t1);
  app.set('symbol',sym);app.set('duration1','6');app.set('unit1','m');app.set('duration2','6');app.set('unit2','m');app.set('c1','CALL');app.set('c2','PUT');
  for(const id of ['b1','lb1','b2','lb2']){app.set(id,'');delete E[id].dataset.auto;}
  g('setOfferings')(sym,Array.isArray(cf[sym])?cf[sym]:[],Array.isArray(cf[sym])?null:cf[sym].error.message);
  app.set('c1',t1);g('updateExtraContractFields')(1);g('onTradeTypeChange')();
  app.set('c2',t2);g('updateExtraContractFields')(2);g('onTradeTypeChange')();
  if(t1.startsWith('TICK')){app.set('b1','3');app.set('b2','3');}
  const res={sym,name,ct:t1,hedge:t2,offered,duration:E.duration1.value+E.unit1.value+'/'+E.duration2.value+E.unit2.value,b1:E.b1.value,lb1:E.lb1.value,barrierRowShown:E.b1_line.style.display!=='none',barrierLabel:E.b1_line_span.textContent,legs:[]};
  try{g('validateTradeTypes')();g('validateExtraContractInputs')();}catch(e){res.appBlocked=e.message;results.push(res);continue;}
  for(const n of [1,2]){const req=g('proposalRequest')(n,1,'USD');const r=await quote(req);delete req.req_id;res.legs.push({req,ok:!r.error,err:r.error?r.error.code+': '+r.error.message:null,ask:r.proposal?.ask_price,payout:r.proposal?.payout,id:r.proposal?.id,buy:r.proposal?{buy:r.proposal.id,price:Number(r.proposal.ask_price)}:null});}
  res.pass=res.legs.every(l=>l.ok);results.push(res);
  if(!res.pass)console.log('FAIL',sym,name,res.duration,JSON.stringify(res.legs.map(l=>l.err)));
}}
fs.writeFileSync('results-'+label+'.json',JSON.stringify(results,null,1));
const by={};for(const r of results){const k=r.name;const b=by[k]=by[k]||{off:0,pass:0,closed:0,fail:0,unsupBlocked:0,unsupLeak:0,offBlocked:0};
 if(!r.offered){if(r.appBlocked)b.unsupBlocked++;else b.unsupLeak++;continue;}b.off++;if(r.appBlocked){b.offBlocked++;continue;}
 if(r.pass)b.pass++;else if(r.legs.some(l=>/not available from|presently closed/.test(l.err||'')))b.closed++;else b.fail++;}
for(const [k,v] of Object.entries(by))console.log(k.padEnd(14),JSON.stringify(v));
c.close();
