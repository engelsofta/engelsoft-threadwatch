import assert from "node:assert/strict";
import {radioSeries, deviceHover} from "../custom_components/engelsoft_threadwatch/frontend/device-hover.js";
const now=Date.now();
const time=minutes=>new Date(now-minutes*60000).toISOString();
const device={id:"sensor",name:"Sensor",status:"online",thread:{network_id:"n",router_radios:{1:"a",2:"b"},parent:"Parent",read_at:time(1),links:[{parent:true,router:1,rssi:-65,lqi:3}],paths:[]}};
const samples=[
  {time:time(1500),devices:{sensor:["online",-99]}},
  {time:time(30),devices:{sensor:["online",-70,{time:time(30),peers:{"n:a":-70,"n:b":-90}}]}},
  {time:time(29),devices:{sensor:["online",null]}},
  {time:time(3),devices:{sensor:["online",-65,{time:time(3),peers:{"n:a":-65,"n:b":-95}}]}},
  {time:time(2),devices:{sensor:["online",-66,{time:time(3),peers:{"n:a":-65}}]}},
];
assert.deepEqual(radioSeries(samples,{device,mode:"peer",key:"n:b"},now).map(p=>p.value),[-90,-95]);
assert.deepEqual(radioSeries(samples,{device,mode:"peer",key:"missing"},now),[]);
assert.deepEqual(radioSeries(samples,{device,mode:"peer",key:null},now),[]);
const node={key:"sensor",label:"Sensor",column:0,device};
const html=deviceHover(node,{nodes:new Map(),edges:new Map()}, {history:samples});
assert.match(html,/class="rssi-path" d="M[^"]+ M/); // Long gap has no connecting line.
assert.match(html,/RSSI-Verlauf/);
console.log("Peer history isolation, time window, no fabricated points and measurement gaps passed.");

const graph={edges:new Map(),nodes:new Map()};
const border=deviceHover({column:2,label:"Gateway",network:"Home & Garden",host:"router.local",
  service:{metadata:{xp:"aabbccdd"},addresses:["192.0.2.1","2001:db8::1"]}},graph,{});
for(const field of ["Home &amp; Garden","router.local","aabbccdd","192.0.2.1","2001:db8::1"])assert.ok(border.includes(field));
assert.doesNotMatch(border,/RSSI|hover-chart/);
const summary=deviceHover(node,graph,{history:samples,events:[1,1500].map(m=>({time:time(m),device_id:"sensor",kind:"hop_change"}))});
assert.match(summary,/100 %/);
assert.match(summary,/>1<\/b>Hop-Wechsel/);
console.log("Border router identity and 24-hour device metrics passed.");

const passive=deviceHover({column:2,label:"Gateway",service:{activity:{state:"exchange",tx:3,rx:2,replies:2,other:1,last:1700000000}}},graph,{});
assert.match(passive,/R.ckverkehr beobachtet/);
assert.match(passive,/Davon anderer R.*ckweg.*<b>1<\/b>/);
assert.doesNotMatch(passive,/undefined|NaN/);
