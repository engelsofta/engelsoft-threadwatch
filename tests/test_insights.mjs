import assert from "node:assert/strict";
import {insights,signalTrend} from "../custom_components/engelsoft_threadwatch/frontend/insights.js";
const now=Date.now(), ago=m=>new Date(now-m*60000).toISOString();
const devices=Array.from({length:7},(_,i)=>({id:String(i),name:"Device "+i,status:"online",reserve:i===6,
  thread:{mesh_scope:"mesh",parent_router:0,parent:"Router",read_at:ago(1)}}));
const events=[1,30,50].map(m=>({kind:"availability",time:ago(m),detail:"online → offline",device_id:"0"}));
events.push({...events[0],device_id:"1"});
for(let i=0;i<4;i++)events.push({kind:"hop_change",time:ago(5+i),device_id:"2"});
const history=[61,1].map((m,i)=>({time:ago(m),devices:{3:["online",i?-85:-69]}}));
const data={devices,events,history};
assert.deepEqual(insights(data,now).map(f=>f.code).sort(),["cluster","hops","shared","unstable"]);
devices[0].reserve=true;
assert.deepEqual(insights(data,now).map(f=>f.code).sort(),["hops"]);
// A 10 dB drop remains visible in details without triggering an issue.
const drop=[{time:now-3600000,value:-65},{time:now,value:-75}];
assert.equal(signalTrend(drop,now),-10);
assert.deepEqual(insights({devices:[devices[3]],history:drop.map(p=>({time:new Date(p.time).toISOString(),devices:{3:["online",p.value]}}))},now),[]);
assert.equal(signalTrend([],now),null);
assert.equal(signalTrend([{time:now,value:-77}],now),null);
console.log("Advisories, reserve exclusion and missing readings passed.");
