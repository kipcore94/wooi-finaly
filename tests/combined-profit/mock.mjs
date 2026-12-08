// Tests the Combined Profit Monitor against a simulated Deriv socket. Nothing is bought or sold on Deriv.
// The mock follows Deriv's documented sell semantics: `price` is the MINIMUM sell price (0 = market). A sale fills at the current bid,
// and Deriv refuses the sale when the bid is below the requested minimum.
// Run: node mock.mjs   (from tests/combined-profit)
import {loadApp} from '../trade-types/harness.mjs';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let fails=0,passes=0;const check=(name,ok,extra='')=>{console.log((ok?'PASS':'FAIL')+'  '+name+(extra?'  — '+extra:''));if(ok)passes++;else fails++;};
const NOW=Math.floor(Date.now()/1000);

// k: {type, buy, profit, symbol, valid, reason, code, start, expiry, ticks, ticksPassed, maxTicks, status, sold, expired, sellPrice}
function setup(contracts,opt={}){
  const app=loadApp('../../public/index.html'),g=app.api.get;const sent=[];let c;let cid=5000;
  const sellRules=opt.sell||{}; // id -> array of 'ok' | {error:{code,message}} | {move:profit} | 'timeout-sold'
  const msg=m=>g('onSocketMessage')(c,{data:JSON.stringify(m)});
  const reply=m=>setTimeout(()=>msg(m),3);
  const poc=id=>{const k=contracts[id];if(!k)return null;const buy=k.buy??1;const sold=!!k.sold;const st=k.status||(sold?'sold':'open');
    const p={contract_id:Number(id),contract_type:k.type,underlying_symbol:k.symbol||'R_100',buy_price:buy,bid_price:sold?undefined:Math.round((buy+k.profit)*100)/100,profit:k.profit,payout:k.payout??buy*1.9,
      is_sold:sold||['won','lost'].includes(st)?1:0,is_expired:k.expired||['won','lost'].includes(st)?1:0,status:st,is_valid_to_sell:sold||k.expired||k.valid===false?0:1,
      date_start:k.start??NOW-10,purchase_time:k.start??NOW-10,longcode:'Mock '+k.type};
    if(k.expiry!==null)p.date_expiry=k.expiry??NOW+300;
    if(k.valid===false&&!sold){p.validation_error=k.reason||'Resale of this contract is not offered.';if(k.code)p.validation_error_code=k.code;}
    if(k.ticks){p.tick_count=k.ticks;p.tick_stream=Array.from({length:k.ticksPassed||0},(_,i)=>({epoch:NOW+i,tick:100+i}));delete p.date_expiry;}
    if(k.type==='ACCU'){p.tick_passed=k.ticksPassed||0;p.validation_params={max_ticks:k.maxTicks||230};delete p.tick_count;delete p.tick_stream;delete p.date_expiry;}
    if(sold){p.sell_price=k.sellPrice;p.sell_time=NOW;}
    return p;};
  c={socket:{readyState:1,send(raw){const m=JSON.parse(raw);sent.push(m);
      if(m.balance)reply({req_id:m.req_id,msg_type:'balance',balance:{balance:10000,currency:'USD',loginid:'VRTC123'}});
      else if(m.proposal)reply({req_id:m.req_id,msg_type:'proposal',proposal:{id:'prop-'+m.contract_type,ask_price:1,payout:1.9}});
      else if(m.buy)reply({req_id:m.req_id,msg_type:'buy',buy:{contract_id:++cid,buy_price:1,balance_after:9999,purchase_time:100,start_time:100,transaction_id:cid*10}});
      else if(m.contracts_for)reply({req_id:m.req_id,msg_type:'contracts_for',contracts_for:{available:Object.values(contracts).map(k=>({contract_type:k.type,contract_category:'mock-'+k.type.toLowerCase(),expiry_type:k.ticks?'tick':'intraday',min_contract_duration:k.ticks?'1t':'15s',max_contract_duration:k.ticks?'10t':'1d'}))}});
      else if(m.proposal_open_contract){const p=poc(m.contract_id);if(!p)reply({req_id:m.req_id,msg_type:'proposal_open_contract',error:{code:'InvalidContractId',message:'Contract not found.'}});
        else reply({req_id:m.req_id,msg_type:'proposal_open_contract',proposal_open_contract:p,...(m.subscribe?{subscription:{id:'sub-'+m.contract_id}}:{})});}
      else if(m.sell){const id=String(m.sell),k=contracts[id];const rule=(sellRules[id]||[]).shift()||'ok';
        if(rule&&rule.move!=null)k.profit=rule.move; // market moves before Deriv executes the sale
        if(rule&&rule.error){reply({req_id:m.req_id,msg_type:'sell',error:rule.error});return;}
        if(!k||k.sold||k.expired){reply({req_id:m.req_id,msg_type:'sell',error:{code:'InvalidSellContractProposal',message:'This contract has been sold.'}});return;}
        const bid=Math.round((k.buy??1)*100+k.profit*100);
        if(m.price>0&&bid<Math.round(m.price*100)){reply({req_id:m.req_id,msg_type:'sell',error:{code:'InvalidSellContractProposal',message:'The underlying market has moved too much since you priced the contract. The contract sell price has changed from '+(m.price).toFixed(2)+' USD to '+(bid/100).toFixed(2)+' USD.'}});return;}
        k.sold=true;k.sellPrice=bid/100;
        if(rule==='timeout-sold')return; // Deriv sold it but the reply never arrives
        reply({req_id:m.req_id,msg_type:'sell',sell:{contract_id:Number(id),sold_for:bid/100,transaction_id:Number(id+'9'),balance_after:10000}});
        setTimeout(()=>msg({msg_type:'proposal_open_contract',proposal_open_contract:poc(id),subscription:{id:'sub-'+id}}),5);}
      else if(m.portfolio)reply({req_id:m.req_id,msg_type:'portfolio',portfolio:{contracts:Object.entries(contracts).filter(([,k])=>!k.sold).map(([id,k])=>({contract_id:Number(id),contract_type:k.type,buy_price:k.buy??1,purchase_time:Number(id),symbol:k.symbol||'R_100',expiry_time:k.expiry??NOW+300}))}});
      else if(m.forget||m.ping)reply({req_id:m.req_id,msg_type:m.forget?'forget':'ping',forget:1});
    }},pending:new Map(),account:{account_id:'VRTC123',account_type:'demo',currency:'USD'},wsType:'demo',verified:true,balance:10000};
  globalThis.__c=c;g("conn=globalThis.__c;selectedType='demo';selectedAccountId='VRTC123'");
  const push=(id,profit,extra={})=>{Object.assign(contracts[id],{profit},extra);msg({msg_type:'proposal_open_contract',proposal_open_contract:poc(id),subscription:{id:'sub-'+id}});};
  const cpm=()=>g('cpm');
  return {app,g,sent,push,contracts,cpm,sells:()=>sent.filter(m=>m.sell),logTail:(n=4)=>app.els.log.textContent.trim().split('\n').slice(-n).join(' / '),logText:()=>app.els.log.textContent,leg:id=>g('cpmLeg')(id)};
}
async function addAll(t,ids){const errs=await t.g('cpmAddMany')(ids);return errs;}
async function start(t){let err=null;await t.g('cpmStart')().catch(e=>err=e.message);return err;}
async function stop(t){t.g('cpmStop')('test end');t.g('cpmClear')(true);}
async function pair(rise,fall,opt={}){const t=setup({'111':{type:'CALL',buy:2,profit:0},'222':{type:'PUT',buy:1,profit:0}},opt);
  await addAll(t,['111','222']);const err=await start(t);if(err)throw new Error(err);await wait(20);t.push('222',fall);t.push('111',rise);return t;}

console.log('--- Part 1: combined P/L and closing rule ---');
// The reported bug: RISE buy 2.00 → bid 2.34 (+0.34), FALL buy 1.00 → bid 0.60 (-0.40). Combined -0.06.
{const t=await pair(0.34,-0.40);await wait(150);
  check('Test A: +0.34 + -0.40 = -0.06 → DOES NOT CLOSE',t.sells().length===0&&t.cpm().state==='monitoring','sells '+t.sells().length+', state '+t.cpm().state);await stop(t);}
{const t=await pair(0.25,-0.20);await wait(150);
  check('Test B: +0.25 + -0.20 = +0.05 → DOES NOT CLOSE',t.sells().length===0&&t.cpm().state==='monitoring');await stop(t);}
{const t=await pair(0.35,-0.25);await wait(300);const s=t.sells(),idx=s.map(x=>t.sent.indexOf(x)),m=t.cpm();
  const minSum=Math.round(s.reduce((a,x)=>a+x.price*100,0));
  check('Test C: +0.35 + -0.25 = +0.10 → both protected sells sent back-to-back',s.length===2&&idx[1]-idx[0]===1&&s.every(x=>x.price>0),'prices '+s.map(x=>x.sell+'@'+x.price).join(', '));
  check('Test C: minimum prices cover cost 3.00 + target 0.10',minSum>=310,'sum of minimums '+(minSum/100).toFixed(2));
  check('Test C: both sale confirmations verified with Deriv, Finished, realised +0.10',m.state==='done'&&m.legs.every(l=>l.verified&&l.final&&l.final.status==='sold')&&m.realisedCents===10,'state '+m.state+', realised '+m.realisedCents);}
{const t=await pair(0.70,-0.30);await wait(300);const s=t.sells(),m=t.cpm();const minSum=Math.round(s.reduce((a,x)=>a+x.price*100,0));
  check('Test D: +0.70 + -0.30 = +0.40 → protected close, realised +0.40',s.length===2&&minSum>=310&&minSum<=340&&m.state==='done'&&m.realisedCents===40,'minimums '+s.map(x=>x.price).join('+')+', realised '+m.realisedCents);}
// Bug reproduction: the old code sold at market (price 0) and then re-sold refused legs at market. Here the FALL price drops between
// the trigger and execution. Deriv refuses FALL at the protected minimum. RISE is kept and FALL is NOT re-sold lower.
{const t=await pair(0.35,-0.25,{sell:{'222':[{move:-0.40}]}});await wait(300);const m=t.cpm(),r=t.leg('111'),f=t.leg('222');
  check('Price moves at execution → FALL refused at its minimum (not filled lower), RISE sale kept',r.sell&&r.verified&&!f.sell&&!f.final&&/moved too much/.test(f.sellError||'')&&m.state==='monitoring','fall error: '+f.sellError);
  check('Partial close is shown (state + log)',/PARTIAL CLOSE/.test(t.logText())&&t.app.els.cpmState.textContent.includes('partially closed'),t.app.els.cpmState.textContent);
  const n0=t.sells().length;await wait(1700);t.push('222',-0.30);await wait(100);
  check('Remaining FALL at -0.30 (total +0.05 with realised +0.35) → not sold',t.sells().length===n0);
  t.push('222',-0.25);await wait(300);const s=t.sells().slice(n0);
  check('Remaining FALL back to -0.25 → only FALL re-sold (protected), RISE never re-sold',s.length===1&&String(s[0].sell)==='222'&&s[0].price>=0.75&&t.sells().filter(x=>String(x.sell)==='111').length===1,'new sells '+s.map(x=>x.sell+'@'+x.price).join(','));
  check('Finished only after both closed; realised = +0.10',m.state==='done'&&m.realisedCents===10,'state '+m.state+' realised '+m.realisedCents);}
// Remaining leg keeps falling and expires: monitor never sells it at a loss and reports an honest final result.
{const t=await pair(0.35,-0.25,{sell:{'222':[{move:-0.40}]}});await wait(300);t.push('222',-0.6);await wait(1700);t.push('222',-0.7);await wait(100);const n=t.sells().length;
  t.push('222',-1,{status:'lost',expired:true});await wait(100);const m=t.cpm();
  check('Remaining leg never sold below target; Finished only once it settled; result reported honestly as NOT meeting target',n===2&&m.state==='done'&&m.realisedCents===-65&&/was NOT met/.test(t.logText()),'sells '+n+', realised '+m.realisedCents);}
// Individual big winner never closes on its own.
{const t=await pair(5.00,-0.95);await wait(100);
  check('Individual winner +5.00 with combined +4.05 → only a COMBINED close (both legs), never one alone',t.sells().length===2);}
{const t=await pair(5.00,-4.95);await wait(100);
  check('Individual winner +5.00 with combined +0.05 → nothing sold',t.sells().length===0&&t.cpm().state==='monitoring');await stop(t);}
// Adjustable target.
{const t=setup({'111':{type:'CALL',buy:2,profit:0},'222':{type:'PUT',buy:1,profit:0}});t.app.set('cpmTarget','0.50');await addAll(t,['111','222']);await start(t);await wait(20);
  t.push('222',-0.30);t.push('111',0.70);await wait(100);const a=t.sells().length;t.push('111',0.80);await wait(300);
  check('Adjustable target 0.50: +0.40 keeps monitoring, +0.50 closes',a===0&&t.sells().length===2&&t.cpm().realisedCents===50);}
{const t=setup({});check('Default target is +0.10',t.app.els.cpmTarget.value==='0.10'&&t.g('CPM_DEFAULT_TARGET_CENTS')===10);}

console.log('--- Part 2/5: resale eligibility and safety ---');
// Test E1: Deriv says one contract cannot be resold → nothing is sold, and the exact Deriv text is shown.
{const t=setup({'111':{type:'CALL',buy:2,profit:0},'222':{type:'DIGITEVEN',buy:1,profit:0,valid:false,reason:'Resale of this contract is not offered.',code:'ResaleNotOffered'}});
  await addAll(t,['111','222']);await start(t);await wait(20);t.push('111',0.50);t.push('222',-0.20);await wait(150);
  const html=t.app.els.cpmList.innerHTML;
  check('Test E1: one contract not resellable (Deriv flag) → no sells, exact Deriv message shown',t.sells().length===0&&/Resale of this contract is not offered/.test(t.logText())&&/Not right now — Deriv: &quot;Resale of this contract is not offered.&quot; \[ResaleNotOffered\]/.test(html)&&/Yes \(Deriv reports/.test(html));await stop(t);}
// Test E2: Deriv flags both as sellable but the sell API refuses one → it is not reported as sold, the API reply is shown.
{const t=await pair(0.35,-0.25,{sell:{'222':[{error:{code:'InvalidSellContractProposal',message:'Resale of this contract is not offered.'}}]}});await wait(300);
  const r=t.leg('111'),f=t.leg('222'),html=t.app.els.cpmList.innerHTML;
  check('Test E2: sell API refuses one → that one NOT reported sold, the other confirmed sold',r.sell&&r.verified&&!f.sell&&!f.final&&t.cpm().state==='monitoring');
  check('Test E2: exact Deriv API response and explanation displayed',/Deriv API: (&quot;|")Resale of this contract is not offered.(&quot;|") \[InvalidSellContractProposal\]/.test(html)&&/does not allow this contract to be sold/.test(html)&&/sell NOT completed\. Deriv API response: "Resale of this contract is not offered\."/.test(t.logText()));
  check('Test E2: Monitor not Finished while a contract is still open',t.app.els.cpmState.textContent!=='Finished');await stop(t);}
// Test H: partial closing failure (generic refusal), the sold leg is preserved and never re-sold.
{const t=await pair(0.50,-0.20,{sell:{'111':[{error:{code:'MarketIsClosed',message:'This market is presently closed.'}}]}});await wait(300);
  const r=t.leg('111'),f=t.leg('222');const n0=t.sells().length;
  check('Test H: one sell fails, other succeeds → partial close shown',!r.sell&&f.sell&&f.verified&&/PARTIAL CLOSE/.test(t.logText())&&t.cpm().state==='monitoring');
  t.push('111',0.45);await wait(1700);await wait(300);const s=t.sells().slice(n0);
  check('Test H: only the remaining open contract is managed; confirmed sale never re-sent',s.length===1&&String(s[0].sell)==='111'&&t.sells().filter(x=>String(x.sell)==='222').length===1&&t.cpm().state==='done'&&t.cpm().realisedCents===25,'realised '+t.cpm().realisedCents);}
// Sell reply lost (timeout), but Deriv did sell → verified via proposal_open_contract, no duplicate sell.
{const t=setup({'111':{type:'CALL',buy:2,profit:0},'222':{type:'PUT',buy:1,profit:0}},{sell:{'111':['timeout-sold']}});
  await addAll(t,['111','222']);await start(t);await wait(20);
  t.push('222',-0.25);t.push('111',0.35);await wait(21500);
  const r=t.leg('111');check('Lost sell reply → Deriv asked, sale recognised from Deriv status, never sent twice',r.final&&r.final.status==='sold'&&t.sells().filter(x=>String(x.sell)==='111').length===1&&t.cpm().state==='done','state '+t.cpm().state);}
// No duplicate sells after finishing.
{const t=await pair(0.35,-0.25);await wait(300);const n=t.sells().length;t.push('111',0.9);t.push('222',0.1);await wait(100);
  check('No duplicate sell requests after contracts are closed',n===2&&t.sells().length===2);}
// One contract settles at expiry on its own while monitoring → recorded with its Deriv result; the other is never sold alone at a loss.
{const t=await pair(0.10,-0.05);await wait(50);t.push('111',-2,{status:'lost'});await wait(150);
  check('A contract settles LOST at expiry → shown as SETTLED (lost), other not sold, monitor keeps running on the total',t.leg('111').final.status==='lost'&&t.sells().length===0&&t.cpm().state==='monitoring'&&/SETTLED \(lost\)/.test(t.app.els.cpmList.innerHTML));await stop(t);}
{const t=await pair(0.10,-0.05);await wait(50);t.push('111',0.9,{status:'won'});await wait(300);
  check('A contract settles WON (+0.90) → total with the open one (-0.05) is +0.85, so only the open one is sold, protected',t.leg('111').final.status==='won'&&t.sells().length===1&&String(t.sells()[0].sell)==='222'&&t.sells()[0].price>0&&t.cpm().state==='done'&&t.cpm().realisedCents===85,'realised '+t.cpm().realisedCents);}
// Expired-but-not-settled contracts are never sold.
{const t=await pair(0.10,-0.05);await wait(20);t.push('111',0.5,{expired:true});await wait(150);
  check('Expired (awaiting settlement) contract is never sold',t.sells().length===0&&/EXPIRED \(awaiting settlement\)/.test(t.app.els.cpmList.innerHTML));await stop(t);}
// Selection and refusal rules.
for(const [name,contracts,ids,re] of [
  ['unknown ID refused',{'111':{type:'CALL',profit:0}},['999'],/Contract not found|not found/],
  ['already sold contract refused',{'111':{type:'CALL',profit:0,sold:true,sellPrice:1}},['111'],/already closed/],
  ['expired contract refused',{'111':{type:'CALL',profit:0,expired:true}},['111'],/already expired/],
  ['duplicate ID refused',{'111':{type:'CALL',profit:0}},['111','111'],/already selected/]]){
  const t=setup(contracts);const errs=await addAll(t,ids);check('Add: '+name,errs.length===1&&re.test(errs[0])&&t.sells().length===0,errs.join(' | '));}
{const t=setup({'111':{type:'CALL',profit:0}});await addAll(t,['111']);const err=await start(t);
  check('Start with one contract refused (never closes a contract on its own)',/at least two/.test(err||''));}
{const t=setup({'111':{type:'CALL',profit:0},'222':{type:'PUT',profit:0},'333':{type:'DIGITODD',profit:0}});await addAll(t,['111','222','333']);await start(t);await wait(20);
  const ok=t.g('cpmRemove')('333');const f=t.sent.filter(m=>m.forget).length;
  check('Remove a contract from monitoring → no sell sent, stream forgotten, monitoring continues with the others',ok&&t.sells().length===0&&t.cpm().legs.length===2&&f>=1&&t.cpm().state==='monitoring'&&/NOT sold/.test(t.logText()));
  t.g('cpmRemove')('222');check('Removing down to one contract stops the run (nothing sold)',t.cpm().state==='stopped'&&t.sells().length===0);}
{const t=setup({'301':{type:'CALL',profit:0},'302':{type:'MULTUP',profit:0},'303':{type:'DIGITEVEN',profit:0}});const list=await t.g('cpmFill')();
  check('Load open positions from Deriv portfolio (all contract types listed)',list.length===3&&/MULTUP/.test(t.app.els.cpmPortfolio.innerHTML)&&/DIGITEVEN/.test(t.app.els.cpmPortfolio.innerHTML));}

console.log('--- Part 2/3: different contract types and durations ---');
{const types={'401':{type:'CALL',profit:0.1},'402':{type:'ONETOUCH',profit:-0.1},'403':{type:'EXPIRYRANGE',profit:0.05},'404':{type:'UPORDOWN',profit:0},'405':{type:'DIGITOVER',profit:0,ticks:5,ticksPassed:2,valid:false,reason:'Resale of this contract is not offered.'},
   '406':{type:'ACCU',profit:0.2,ticksPassed:12,maxTicks:230,expiry:null},'407':{type:'MULTUP',profit:-0.15,expiry:null},'408':{type:'TURBOSLONG',profit:0.3},'409':{type:'VANILLALONGCALL',profit:-0.2},'410':{type:'HIGHER',profit:0}};
  const t=setup(types);const errs=await addAll(t,Object.keys(types));await wait(30);const html=t.app.els.cpmList.innerHTML;
  const names={'401':'Rise','402':'Touch','403':'Ends Between','404':'Goes Outside','405':'Digit Over','406':'Accumulator','407':'Multiplier Up','408':'Turbos Long','409':'Vanilla Call','410':'Higher'};
  const okNames=Object.entries(names).every(([id,n])=>t.leg(id).typeName.startsWith(n)&&html.includes('#'+id+' · '+n));
  check('Test F: 10 different contract types added and named correctly',errs.length===0&&okNames,errs.join('|'));
  check('Test F: buy price, resale price and P/L shown per contract',/Buy price: \$1\.00 · Resale price now: \$1\.30/.test(html)&&/Current P\/L \(estimate\): <span class="good">\+\$0\.30/.test(html));
  check('Test F: resale eligibility comes from Deriv per contract (DIGITOVER no, others yes)',!t.leg('405').validToSell&&Object.keys(types).filter(id=>id!=='405').every(id=>t.leg(id).validToSell));
  check('Test F: contracts_for offering looked up per symbol',/Offered on symbol: mock-onetouch · intraday 15s–1d/.test(html));
  check('Test F: accumulator / multiplier duration recognised',/up to 230 ticks/.test(html)&&/12 ticks passed, at most 218 left/.test(html)&&/No fixed expiry \(multiplier\)/.test(html));
  // mixed types monitored together and closed together
  await t.g('cpmStart')().catch(()=>{});await wait(50);
  check('Mixed types: start refused? no — combined close blocked only because DIGITOVER is not resellable',t.cpm().state==='monitoring'&&t.sells().length===0&&/not sellable right now/.test(t.logText()));
  t.g('cpmRemove')('405');await wait(1100);await wait(300);const s=t.sells();
  check('Mixed types: after removing the non-resellable one, 9 different types close together with protected prices',s.length===9&&s.every(x=>x.price>0)&&t.cpm().state==='done'&&t.cpm().realisedCents===20,'sells '+s.length+', realised '+t.cpm().realisedCents);}
{const d=(start,expiry,extra={})=>({type:'CALL',profit:0,start,expiry,...extra});
  const t=setup({'501':d(NOW-10,NOW+20),'502':d(NOW-60,NOW+240),'503':d(NOW-600,NOW+6600),'504':d(NOW-3600,NOW+3*86400-3600),'505':{type:'DIGITEVEN',profit:0,ticks:5,ticksPassed:3}});
  await addAll(t,['501','502','503','504','505']);const D=id=>t.g('cpmDurationInfo')(t.leg(id),NOW);
  const r=['501','502','503','504','505'].map(D);
  check('Test G: seconds  → original 30s (seconds), remaining 20s',r[0].original==='30s (seconds)'&&r[0].remaining==='20s'&&r[0].kind==='seconds',JSON.stringify(r[0]));
  check('Test G: minutes  → original 5m 0s (minutes), remaining 4m 0s',r[1].original==='5m 0s (minutes)'&&r[1].remaining==='4m 0s',JSON.stringify(r[1]));
  check('Test G: hours    → original 2h 0m (hours), remaining 1h 50m',r[2].original==='2h 0m (hours)'&&r[2].remaining==='1h 50m',JSON.stringify(r[2]));
  check('Test G: days     → original 3d 0h 0m (days), remaining 2d 23h 0m',r[3].original==='3d 0h 0m (days)'&&r[3].remaining==='2d 23h 0m',JSON.stringify(r[3]));
  check('Test G: ticks    → original 5 ticks, remaining 2 ticks',r[4].original==='5 ticks'&&/^2 ticks \(3 of 5/.test(r[4].remaining)&&r[4].kind==='ticks',JSON.stringify(r[4]));
  check('Test G: expiry time shown for time-based contracts',r[1].expiry===new Date((NOW+240)*1000).toLocaleString()&&r[4].expiry==='After the final tick');}

console.log('--- Existing features ---');
{const t=setup({});const g=t.g;const avail=['CALL','PUT'].map(ct=>({contract_type:ct,expiry_type:'intraday',min_contract_duration:'1m',max_contract_duration:'1d'}));
  t.app.set('symbol','R_100');t.app.set('c1','CALL');t.app.set('c2','PUT');t.app.set('unit1','m');t.app.set('unit2','m');g('setOfferings')('R_100',avail,null);t.app.set('b1','');t.app.set('b2','');
  await g('runPair')('manual');await wait(50);const p=g('activePair');const buys=t.sent.filter(m=>m.buy);
  for(const l of Object.values(p.legs))g('onSocketMessage')(globalThis.__c,{data:JSON.stringify({msg_type:'proposal_open_contract',proposal_open_contract:{contract_id:Number(l.contractId),is_sold:1,status:l.key==='buy'?'won':'lost',profit:l.key==='buy'?0.9:-1}})});
  check('Existing BUY BOTH still works (2 buys, pair completed, monitor sends no sells)',buys.length===2&&p.confirmed&&g('completedPairs')===1&&t.sells().length===0);}
console.log((fails?fails+' FAILED, ':'ALL PASSED, ')+passes+' passed');process.exit(fails?1:0);
