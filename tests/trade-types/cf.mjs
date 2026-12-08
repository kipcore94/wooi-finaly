import {open} from './lib.mjs';import fs from 'fs';
const c=await open();
const as=await c.send({active_symbols:'brief'});
fs.writeFileSync('active.json',JSON.stringify(as.active_symbols,null,1));
const html=fs.readFileSync('../../backup/index.original.html','utf8');
const syms=[...html.matchAll(/<option value="([^"]+)"[^>]*>[^<]*<\/option>/g)].map(m=>m[1]).filter(v=>/^(stpRNG|R_|1HZ|JD|RDB|WLD|frx|OTC_)/.test(v));
const out={};
for(const s of syms){const r=await c.send({contracts_for:s});if(r.error){out[s]={error:r.error};console.log(s,'ERROR',r.error.code,r.error.message);continue;}
 out[s]=r.contracts_for.available;const types=[...new Set(r.contracts_for.available.map(a=>a.contract_type))].sort();console.log(s,types.join(' '));}
fs.writeFileSync('cf.json',JSON.stringify(out,null,1));
console.log('sample keys',Object.keys(Object.values(out).find(v=>Array.isArray(v))[0]).join(','));
const inApp=new Set(syms);console.log('Active symbols not in app:',as.active_symbols.filter(a=>!inApp.has(a.underlying_symbol)).map(a=>a.underlying_symbol+'('+a.underlying_symbol_name+')').join(', '));
c.close();
