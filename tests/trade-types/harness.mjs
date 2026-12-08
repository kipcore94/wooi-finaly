// Loads the app's <script> with a minimal fake DOM so its real functions can be exercised in Node.
import fs from 'fs';
export function loadApp(file,clock=performance){
  const html=fs.readFileSync(file,'utf8');
  const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
  const vals={};const opts={};
  for(const m of html.matchAll(/<(input|select)[^>]*id="([^"]+)"[^>]*>/g)){const id=m[2];const v=m[0].match(/value="([^"]*)"/);vals[id]=v&&m[1]==='input'?v[1]:'';}
  const els={};const optsFor=id=>{const sel=html.match(new RegExp('<select id="'+id+'">([\\s\\S]*?)</select>'));return sel?[...sel[1].matchAll(/<option value="([^"]+)"[^>]*>([^<]*)<\/option>/g)].map(m=>({value:m[1],textContent:m[2],dataset:{}})):[];};
  const mk=id=>els[id]||(els[id]={id,value:vals[id]??'',checked:false,disabled:false,textContent:'',innerHTML:'',placeholder:'',min:'',step:'',title:'',style:{},className:'',options:optsFor(id),dataset:{},closest(){return mk(id+'_line')},
    classList:{toggle(){},add(){},remove(){},contains(){return false}},addEventListener(){},appendChild(){},querySelector(q){const m=/value="([^"]+)"/.exec(q);if(m)return (els[id].options.find(o=>o.value===m[1])||null);return mk(id+'_span')},querySelectorAll(){return[]},setAttribute(){},removeAttribute(){},scrollTop:0,scrollHeight:0});
  const document={getElementById:mk,createElement:()=>mk('_c'+Math.random()),querySelectorAll:()=>[],addEventListener(){}};
  const window={addEventListener(){}};
  const fn=new Function('document','window','WebSocket','performance','confirm','fetch',script+'\n;return {proposalRequest,validateExtraContractInputs,applyExtraContractParams,updateExtraContractFields,typeof_validateTradeInputs:typeof validateTradeInputs,get:n=>eval(n)};');
  const api=fn(document,window,{OPEN:1},clock,()=>false,()=>{throw new Error('no fetch')});
  return {api,els,set:(id,v)=>{mk(id).value=v;}};
}
