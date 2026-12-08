import {loadApp} from './harness.mjs';import fs from 'fs';
import assert from 'node:assert/strict';
const cf=JSON.parse(fs.readFileSync('cf.json','utf8'));
const CASES=[['R_100','CALL','PUT'],['R_100','HIGHER','LOWER'],['R_100','EXPIRYRANGE','EXPIRYMISS'],['R_100','RANGE','UPORDOWN'],['R_100','TICKHIGH','TICKLOW'],['frxEURUSD','HIGHER','LOWER']];
for(const [sym,t1,t2] of CASES){
  const app=loadApp('../../public/index.html'),g=app.api.get,E=app.els;const sent=[];let c;
  const source=t1==='HIGHER'?'automatic':'manual';
  const serverGap=source==='automatic'?1000:0;
  let firstBuySeen=false,yieldedAfterFirstBuy=false,secondBuyBeforeYield=false;
  const reply=(m)=>setTimeout(()=>g('onSocketMessage')(c,{data:JSON.stringify(m)}),5);
  let cid=1000;
  c={socket:{readyState:1,send(p){const m=JSON.parse(p);sent.push(m);
      if(m.balance)reply({req_id:m.req_id,msg_type:'balance',balance:{balance:10000,currency:'USD',loginid:'VRTC123'}});
      else if(m.proposal)reply({req_id:m.req_id,msg_type:'proposal',proposal:{id:'prop-'+m.contract_type,ask_price:1,payout:1.9}});
      else if(m.buy){
        if(firstBuySeen)secondBuyBeforeYield=!yieldedAfterFirstBuy;
        else{firstBuySeen=true;queueMicrotask(()=>{yieldedAfterFirstBuy=true;});}
        const purchaseTime=1700000000+(cid===1000?0:serverGap/1000);
        reply({req_id:m.req_id,msg_type:'buy',buy:{contract_id:++cid,buy_price:1,balance_after:9999,purchase_time:purchaseTime,start_time:purchaseTime}});
      }
      else if(m.proposal_open_contract){const id=m.contract_id;reply({req_id:m.req_id,msg_type:'proposal_open_contract',proposal_open_contract:{contract_id:id,is_sold:0,status:'open',profit:0.1,is_valid_to_sell:1}});
        setTimeout(()=>g('onSocketMessage')(c,{data:JSON.stringify({msg_type:'proposal_open_contract',proposal_open_contract:{contract_id:id,is_sold:1,status:id%2?'won':'lost',profit:id%2?0.9:-1}})}),30);}
    }},pending:new Map(),account:{account_id:'VRTC123',account_type:'demo',currency:'USD'},wsType:'demo',verified:true,balance:10000};
  globalThis.__c=c;g("conn=globalThis.__c;selectedType='demo';selectedAccountId='VRTC123';kcLiveCatalogue=[{symbol:'"+sym+"'}]");
  app.set('symbol',sym);app.set('duration1','6');app.set('unit1','m');app.set('duration2','6');app.set('unit2','m');app.set('c1',t1);app.set('c2',t2);app.set('s1','1');app.set('s2','1');
  for(const id of ['b1','lb1','b2','lb2']){app.set(id,'');}
  g('setOfferings')(sym,cf[sym],null);g('updateExtraContractFields')(1);g('updateExtraContractFields')(2);g('onTradeTypeChange')();
  if(t1.startsWith('TICK')){app.set('b1','2');app.set('b2','4');}
  if(sym==='R_100'&&t1==='CALL'){app.set('b1','+0.5');} // stale value left in the now-hidden barrier field
  await g('runPair')(source);
  await new Promise(r=>setTimeout(r,200));
  const props=sent.filter(m=>m.proposal),buys=sent.filter(m=>m.buy),pocs=sent.filter(m=>m.proposal_open_contract);
  const pair=g('activePair');
  assert.equal(buys.length,2);
  assert.equal(sent.indexOf(buys[1]),sent.indexOf(buys[0])+1);
  assert.ok(secondBuyBeforeYield,`${source} pair must send both buys before yielding`);
  assert.equal(pair.openingDiffMs.server,serverGap);
  assert.match(E.log.textContent,/browser socket write attempts \(not Deriv opening times\)/);
  assert.match(E.log.textContent,serverGap===0?/not proof of identical opening times/:/different server seconds/);
  assert.match(E.log.textContent,/reply arrival in the browser, not how far apart the contracts opened/);
  console.log('\n== '+sym+' '+t1+' / '+t2+' (duration '+E.duration1.value+E.unit1.value+'/'+E.duration2.value+E.unit2.value+')');
  for(const p of props){const {req_id,...r}=p;console.log('  proposal:',JSON.stringify(r));}
  for(const b of buys){const {req_id,...r}=b;console.log('  buy     :',JSON.stringify(r));}
  console.log('  monitoring subscriptions:',pocs.map(p=>p.contract_id+(p.subscribe?' (subscribe)':'')).join(', '));
  console.log('  legs:',Object.values(pair.legs).map(l=>l.label+' '+l.contractType+' #'+l.contractId+' '+l.status+' settled='+l.settled+' profit='+l.profit).join(' | '));
  console.log('  pair confirmed='+pair.confirmed+' partial='+pair.partial+' completedPairs='+g('completedPairs')+' sessionNet='+g('sessionNet').toFixed(2)+' buyOrdersSentTogether='+(buys.length===2&&sent.indexOf(buys[1])-sent.indexOf(buys[0])===1));
}
