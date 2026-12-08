export function open(url='wss://api.derivws.com/trading/v1/options/ws/public'){return new Promise((res,rej)=>{const ws=new WebSocket(url);let id=0;const p=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.req_id&&p.has(m.req_id)){p.get(m.req_id)(m);p.delete(m.req_id);}};
ws.onerror=()=>rej(new Error('ws error'));
ws.onopen=()=>res({ws,send:(d,t=20000)=>new Promise(r=>{const i=++id;d.req_id=i;p.set(i,r);ws.send(JSON.stringify(d));setTimeout(()=>{if(p.has(i)){p.delete(i);r({error:{code:'Timeout',message:'timeout'}})}},t)}),close:()=>ws.close()});});}
