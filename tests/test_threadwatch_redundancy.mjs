import assert from "node:assert/strict";
import {topology,routerState} from "../custom_components/engelsoft_threadwatch/frontend/mesh.js";

const path=(id, quality)=>({complete:true,routers:[1,id],target_router:id,
  target:"BR "+id,hops:["Plug","BR "+id],links:[{quality}]});
function mesh(alt, parent="good", visible=null) {
  const thread={read_at:"2026-12-20T15:00:00Z",parent_router:1,parent:"Plug",
    links:[{parent:true,router:1,quality:parent}],paths:[path(2,"weak"),alt]};
  return topology([{name:"Button",id:"a",thread}],true,[],1200,visible);
}
const weak=g=>g.lines.find(e=>e.kind==="route" && e.quality==="weak");
for(const quality of ["good","medium"]){
  const g=mesh(path(3,quality),"weak");
  assert(weak(g).redundant && !weak(g).onWeakPath);
  assert.match(weak(g).badge.title,/Alternativpfad/);
  assert(g.lines.find(e=>e.kind==="parent").onWeakPath);
  const filtered=mesh(path(3,quality),"weak",new Set([weak(g).from,weak(g).to]));
  assert(weak(filtered).redundant);
}
for(const alt of [path(3,"weak"),path(3,"unknown"),{...path(3,"good"),complete:false},
  {...path(3,"good"),links:[{quality:"good",unconfirmed:true}]}]){
  assert(weak(mesh(alt)).onWeakPath);
}

function plug(id, paths, links=[]) {
  return {id:String(id),name:"Plug "+id,thread:{scope:"home",router:id,
    read_at:"2026-12-20T15:00:00Z",links,paths}};
}
function via(ids,quality) {
  return {routers:ids,target_router:ids.at(-1),target:"Border",complete:true,
    hops:ids.map(String),links:ids.slice(1).map((_,i)=>({quality:i?"good":quality}))};
}
for(const q of ["weak","good","medium"]){
  const first=plug(1,[via([1,2,4],q),via([1,3],"good")]);
  const second=plug(2,[via([2,4],"good")]);
  const lines=topology([first,second],true).lines;
  const cross=lines.find(l=>l.to.endsWith(":2"));
  assert.deepEqual(cross.dash,[8,4]);
  assert.equal(cross.quality,q);
  assert.deepEqual(lines.find(l=>l.from.endsWith(":2")).dash,[]);
  second.thread.paths.push(via([2,1,3],q));
  second.thread.paths.shift();
  first.thread.paths[0].complete=false; // No confirmed exit from plug 2 except via plug 1.
  assert.deepEqual(topology([first,second],true).lines.find(l=>l.to.endsWith(":2")).dash,[]);
}
const shared=topology([plug(1,[via([1,2,3],"good"),via([1,2,4],"good")],
  [{router:5,name:"Neighbor",quality:"weak"}])],true);
assert.deepEqual(shared.lines.find(l=>l.to.endsWith(":2")).dash,[]);
assert.deepEqual(shared.lines.find(l=>l.kind==="neighbor").dash,[2,6]);

// Two routers reach the same border, which has no diagnostic table.
const openPath=(ids,q)=>({...via(ids,q),complete:false,target_router:9});
const direct={router:3,name:"Border",quality:"good",established:true};
const a=plug(1,[openPath([1,2],"weak"),openPath([1,3],"good")],[direct]);
const b=plug(2,[openPath([2,3],"good")],[{...direct}]);
const border=plug(4,[via([4,3],"good")]);
const pair=()=>topology([a,b,border],true).lines.find(l=>l.to.endsWith(":2"));
assert.deepEqual(pair().dash,[8,4]);
b.thread.unconfirmed=true;
assert.deepEqual(pair().dash,[]);
b.thread.unconfirmed=false;
b.thread.links[0].established=false;
assert.deepEqual(pair().dash,[]);
b.thread.links[0].established=true;
b.thread.links[0].quality="weak";
assert.deepEqual(pair().dash,[]);
const equal=topology([plug(1,[via([1,3],"good"),via([1,4],"good")])],true);
assert(equal.lines.every(l=>l.dash.length===0));

{
  const plug={id:"p",name:"Plug",status:"online",router_capable:true};
  assert.equal(routerState(plug)[1],"muted");
  assert.ok(topology([plug],true).columns[0][0].dual);
  plug.thread={read_at:"now",role:4,end_role_confirmed:true,parent_router:1,parent:"Relay",links:[{parent:true,router:1}],paths:[]};
  const graph=topology([plug],true);
  assert.equal(routerState(plug)[0],"Standby");
  assert.ok(graph.columns[0][0].dual);
  assert.equal(graph.lines[0].kind,"parent");
  plug.thread.unconfirmed=true;
  assert.equal(routerState(plug)[1],"muted");
  plug.status="offline";
  assert.equal(routerState(plug)[1],"bad");
  plug.status="online";
  plug.thread={role:5,role_confirmed:true,read_at:"now"};
  assert.equal(routerState(plug)[1],"good");
  console.log("Active, standby, unconfirmed and offline router states passed.");
}
