import assert from "node:assert/strict";
import {dependencies,evidence} from "../custom_components/engelsoft_threadwatch/frontend/diagnostics.js";
import {topology} from "../custom_components/engelsoft_threadwatch/frontend/mesh.js";

const at=Date.now();
const time=new Date(at).toISOString();
const route=(via,quality)=>({target_router:via+10,routers:[1,via,via+10],complete:true,
  hops:["Start","Plug "+via,"Border "+via],links:[{quality},{quality:"good"}]});
const thread={scope:"test",read_at:time,role:5,router:1,links:[],paths:[route(2,"good"),route(3,"weak")]};
const devices=[{id:"start",status:"online",name:"Start",thread}];
const graph=topology(devices,true);
const impact=dependencies(graph).impact;
const start=graph.columns[1].find(n=>n.device).key;
for(const node of graph.columns[1].filter(n=>!n.device)){
  assert.equal(impact.get(node.key).get(start),node.label==="Plug 2"?"warn":"good");
}
const events=[1,2,1,2].map(n=>({time,kind:"hop_change",device_id:"start",detail:"Parent: A ("+n+") -> B ("+(3-n)+")"}));
assert.equal(evidence({devices,events,at},graph).length,1);
events[2].detail="Next Hop: A (1) -> B (2)";
assert.equal(evidence({devices,events,at},graph).length,0);
const peers=[1,2].map(n=>({id:String(n),name:"Plug "+n,status:"online",thread:{
  network_id:"network",radio_id:String(n),router_radios:{1:"1",2:"2"},router:n,read_at:time,
  role:5,paths:[],links:[{router:3-n,rssi:n===1?-60:-90}]}}));
const network=topology(peers,true);
const history=[2,1,0].map(n=>({time:new Date(at-n*60000).toISOString(),devices:{
  1:["online",null,{peers:{"network:2":-60}}],2:["online",null,{peers:{"network:1":-90}}]}}));
assert.equal(evidence({devices:peers,history,at},network).length,1);
history.pop();
assert.equal(evidence({devices:peers,history,at},network).length,0);
