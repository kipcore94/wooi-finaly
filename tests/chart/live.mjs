// Tests the live candle chart with REAL Deriv market data. The app's own <script> runs in a fake DOM; its single socket
// is proxied to Deriv's public market-data WebSocket (same request/response format as the authenticated one).
// Nothing is bought: any `buy` request fails the test. Run: node live.mjs   (from tests/chart, Node 22+)
import {loadApp} from '../trade-types/harness.mjs';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let fails=0,passes=0;const check=(name,ok,extra='')=>{console.log((ok?'PASS':'FAIL')+'  '+name+(extra?'  — '+extra:''));ok?passes++:fails++;};
const app=loadApp('../../public/index.html'),g=app.api.get,E=app.els;
// canvas that records draw calls so we can see what was drawn (labels, colours)
const drawn=[];const ctx=new Proxy({},{get:(t,k)=>k==='measureText'?(s=>({width:String(s).length*6})):k in t?t[k]:(...a)=>{if(k==='fillText')drawn.push(a[0]);},set:(t,k,v)=>{t[k]=v;return true;}});
Object.assign(E.kcCanvas||app.api.get("$('kcCanvas')"),{getContext:()=>ctx,parentElement:{getBoundingClientRect:()=>({width:300,height:236})}});
const ws=new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
const sent=[];let c;const subs=new Map(); // live subscriptions on Deriv: id -> symbol
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.subscription&&m.echo_req&&m.echo_req.ticks)subs.set(m.subscription.id,m.echo_req.ticks);if(m.msg_type==='forget'&&m.forget)subs.delete(sent.find(x=>x.req_id===m.req_id).forget);g('onSocketMessage')(c,{data:e.data});};
await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
c={socket:{readyState:1,send(raw){const m=JSON.parse(raw);sent.push(m);if(m.buy)throw new Error('TEST MUST NOT BUY');ws.send(raw);}},pending:new Map(),account:{account_id:'VRTC123',account_type:'demo',currency:'USD'},wsType:'demo',verified:true,balance:10000,intentional:false};
globalThis.__c=c;g("conn=globalThis.__c;selectedType='demo';selectedAccountId='VRTC123'");
g('kcResize')();
const kc=()=>g('kc');
const candlesOk=k=>k.candles.length>5&&k.candles.every((x,i,a)=>x.epoch%60===0&&(!i||x.epoch-a[i-1].epoch>=60)&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close));
async function selectSymbol(sym){app.set('symbol',sym);
  g('kcClearFeed')(sym);
  const t=g('tickSubscription');if(t){await g('send')({forget:t});g('tickSubscription=null');}await g('subscribeTicks')();}
async function testSymbol(sym,label){await selectSymbol(sym);for(let i=0;i<40&&kc().loading;i++)await wait(100);
  const k=kc();check(label+': 1-minute history loaded for '+sym,!k.loading&&!k.error&&candlesOk(k),k.candles.length+' candles, pip '+k.pip+(k.error?' '+k.error:''));
  const startEpoch=k.lastEpoch,start=k.candles.at(-1).close;await wait(6000);
  const k2=kc(),last=k2.candles.at(-1);
  check(label+': live ticks update the forming candle',k2.lastEpoch>startEpoch&&last.close===g('currentPrice'),'close '+start+' → '+last.close+', live price '+g('currentPrice'));
  check(label+': forming candle starts on the current minute',last.epoch===k2.lastEpoch-(k2.lastEpoch%60));
  check(label+': exactly one tick subscription on Deriv, for '+sym,subs.size===1&&[...subs.values()][0]===sym,[...subs.values()].join(','));
  drawn.length=0;g('kcDraw')();check(label+': price label drawn',drawn.includes(last.close.toFixed(k2.pip)));}
await testSymbol('stpRNG4','Step Index 400');
await testSymbol('stpRNG2','Step Index 200');
await testSymbol('R_50','Volatility 50');
await testSymbol('R_10','Volatility 10');
await testSymbol('1HZ100V','Volatility 100 (1s)');
{const k=kc(),before=sent.filter(m=>m.ticks).length;k.gran=300;g('kcFeed')(k.sym,k.subId,k.lastTick);
 for(let i=0;i<40&&kc().loading;i++)await wait(100);
 check('5-minute timeframe reloads matching candle history without another tick subscription',
   !k.loading&&k.candles.length>5&&k.candles.every((c,i,a)=>!i||c.epoch-a[i-1].epoch===300)&&sent.filter(m=>m.ticks).length===before);
 check('Deriv server clock started the countdown',/^\d\d:\d\d$/.test(E.kcCount.textContent));
 k.gran=60;g('kcFeed')(k.sym,k.subId,k.lastTick);for(let i=0;i<40&&kc().loading;i++)await wait(100);}
// duplicate / stale ticks are ignored
{const k=kc(),n=k.candles.length,last={...k.candles.at(-1)};g('kcOnTick')({symbol:k.sym,id:k.subId,epoch:k.lastEpoch,quote:last.close+999});g('kcOnTick')({symbol:'R_10',id:'old',epoch:k.lastEpoch+1,quote:1});
 check('duplicate and stale-symbol ticks are ignored',k.candles.length===n&&k.candles.at(-1).high===last.high);
 const ep=k.lastEpoch-(k.lastEpoch%60)+60;g('kcOnTick')({symbol:k.sym,id:k.subId,epoch:ep+2,quote:last.close});check('a tick in the next minute opens a new candle',k.candles.length===n+1&&k.candles.at(-1).epoch===ep);}
// barrier from Deriv's proposal for the leg's settings
await selectSymbol('R_50');for(let i=0;i<40&&kc().loading;i++)await wait(100);
app.set('c1','HIGHER');app.set('b1','+0.50');app.set('s1','1');app.set('duration1','6');app.set('unit1','m');app.set('c2','PUT');
for(let i=0;i<6&&!(kc().cfg[1]&&kc().cfg[1].key);i++){g('kcCheckConfig')();await wait(800);}await wait(1500);
{const cfg=kc().cfg[1],bars=g('kcBarriers')(),sp=g('kcLast')();
 check('barrier line from Deriv proposal (HIGHER +0.50 on R_50)',cfg&&cfg.lines.length===1&&Math.abs(cfg.lines[0].rel-0.5)<1e-6&&bars.length===1&&Math.abs(bars[0].price-(sp+0.5))<1e-6,JSON.stringify(cfg&&cfg.lines)+' → line at '+(bars[0]&&bars[0].price.toFixed(4))+', spot '+sp);
 drawn.length=0;g('kcDraw')();check('barrier label drawn',drawn.some(t=>String(t).startsWith('BARRIER: +0.50')));
 check('Rise/Fall leg (no barrier) adds no line',!kc().cfg[2]);}
app.set('c1','CALL');g('kcCheckConfig')();check('barrier hidden when the contract has no barrier',g('kcBarriers')().length===0);
// open contract barrier wins (proposal_open_contract)
g("activePair={legs:{buy:{n:1,contractId:'111',settled:false,contractType:'CALL'},sell:{n:2,contractId:'222',settled:false,contractType:'PUT'}}}");
g('kcOnContract')({contract_id:111,contract_type:'CALL',underlying:'R_50',barrier:'93.1234',status:'open'});
check('open contract barrier comes from Deriv contract data',g('kcBarriers')().map(b=>b.price).join()==='93.1234');
g('kcOnContract')({contract_id:111,contract_type:'CALL',underlying:'R_50',barrier:'93.1234',status:'won',is_sold:1});
check('barrier removed when the contract settles',g('kcBarriers')().length===0);g('activePair=null');
// connection lost → reconnect reloads history on the new socket
g('tickSubscription=null');await g('subscribeTicks')();for(let i=0;i<40&&kc().loading;i++)await wait(100);
check('re-subscribe (as after a reconnect) reloads history',candlesOk(kc())&&kc().sym==='R_50');
check('no buy requests were sent',!sent.some(m=>m.buy));
const forgets=sent.filter(m=>m.forget).length,tsubs=sent.filter(m=>m.ticks).length;
console.log('requests: '+tsubs+' tick subscriptions, '+forgets+' forgets, '+sent.filter(m=>m.ticks_history).length+' ticks_history, '+sent.filter(m=>m.proposal).length+' proposals');
console.log((fails?'FAILED ':'ALL PASSED, ')+passes+' passed'+(fails?', '+fails+' failed':''));ws.close();process.exit(fails?1:0);
