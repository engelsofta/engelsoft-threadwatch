import {tr, locale} from "./i18n.js?v=0.1.55";
/** Layout and drawing for the observed Thread topology. */
function radioKey(network, address) {
  return network && address ? `radio:${network}:${address}`.toLowerCase() : null;
}

const observationOrder = {neighbor: 0, established: 1, route: 2, parent: 3};
const kinds=()=>({parent:"Parent",neighbor:tr("Funknachbar","Radio neighbor"),established:tr("Direktlink","Direct link"),route:tr("Gemeldeter Next Hop","Reported next hop")});

function radioLines(edges) {
  const lines=[];
  const used=new Set();
  for(const edge of edges.values()){
    if(used.has(edge.key))continue;
    const reverse=edges.get(edge.to+">"+edge.from);
    const directions=reverse?[edge,reverse]:[edge];
    if(reverse)used.add(reverse.key);
    directions.sort((a,b)=>observationOrder[b.kind]-observationOrder[a.kind]);
    const primary=directions[0];
    const strength=link=>link.last_rssi??link.rssi??Infinity;
    const worst=directions.reduce((a,b)=>strength(b)<strength(a)?b:a);
    lines.push({...primary,directions,quality:worst.quality,lqi:worst.lqi,
      rssi:worst.rssi,last_rssi:worst.last_rssi,onWeakPath:directions.some(d=>d.onWeakPath)});
  }
  return lines;
}

// Score each reported route independently, before merging edges for display.
export function bestPath(thread) {
  const unknown={quality:"unknown",alternative:false};
  if(!thread || thread.unconfirmed || !thread.read_at) return unknown;
  const parent=thread.links.find(link=>link.parent);
  const candidates=[];
  let weakSegment=false;
  for(const path of thread.paths){
    const hops=thread.parent_router!=null?[parent,...path.links]:path.links;
    const weak=hops.some(h=>h?.quality==="weak"&&!h.unconfirmed);
    weakSegment ||= weak;
    if(!path.complete || !hops.length || hops.some(h=>h?.unconfirmed))continue;
    if(weak)candidates.push("weak");
    else if(hops.every(h=>["medium","good"].includes(h?.quality)))
      candidates.push(hops.some(h=>h.quality==="medium")?"medium":"good");
    else candidates.push("unknown");
  }
  const quality=candidates.includes("good")?"good":candidates.includes("medium")?"medium":
    candidates.length&&candidates.every(q=>q==="weak")?"weak":"unknown";
  return {quality,alternative:weakSegment&&["good","medium"].includes(quality)};
}

export function routerState(device){
  const t=device.thread;
  if(device.status==="offline")return ["Offline","bad",tr("Gerät nicht erreichbar","Device unavailable")];
  if(t?.read_at&&!t.unconfirmed){
    if(t.role_confirmed&&[5,6].includes(t.role))
      return [tr("Aktiv","Active"),"good",tr("Routerrolle direkt ausgelesen","Router role read directly")];
    if(device.router_capable&&t.end_role_confirmed&&[2,3,4].includes(t.role))
      return ["Standby","warn",tr("Aktuell Endgerät","Currently an end device")];
  }
  return [tr("Unbestätigt","Unconfirmed"),"muted",tr("Keine aktuelle Rollenbestätigung","No current role confirmation")];
}

export function topology(devices, includeNeighbors, services = [], width = 1112, visible = null, zoom = 1) {
  const nodes = new Map();
  const edges = new Map();
  const paths = [];
  const aliases = new Map();
  const locator = (device,id) => `router:${device.thread.mesh_scope ?? device.thread.scope ?? device.id}:${id}`;
  for (const device of devices) {
    const thread = device.thread;
    if (!thread) continue;
    for (const [id,address] of Object.entries(thread.router_radios || {})) {
      const location = locator(device,id);
      const radio = radioKey(thread.network_id,address);
      if (!radio) continue;
      if (!aliases.has(location)) aliases.set(location,new Set());
      aliases.get(location).add(radio);
    }
  }
  function routerKey(device,id) {
    const location = locator(device,id);
    const matches = aliases.get(location);
    if (matches?.size === 1) return [...matches][0];
    return radioKey(device.thread.network_id,device.thread.router_radios?.[id]) || location;
  }
  function nodeKey(device) {
    const thread = device.thread;
    return radioKey(thread?.network_id,thread?.radio_id) ||
      (thread?.router != null ? routerKey(device,thread.router) : `device:${device.id}`);
  }
  const router = (device, id, label, border = false) => {
    const key = routerKey(device,id);
    const previous = nodes.get(key);
    nodes.set(key, {...previous, key, label: previous?.device?.name ?? (border ? label : previous?.label ?? label),
      column: border || previous?.column === 2 ? 2 : 1});
    return key;
  };
  const connect = (from, to, kind, reading = {}) => {
    if (from === to) return;
    const key = `${from}>${to}`;
    const previous = edges.get(key);
    if (previous && observationOrder[previous.kind] > observationOrder[kind]) {
      if (reading.established) previous.established=true;
      if (previous.rssi==null && previous.last_rssi==null && reading.rssi!=null)
        edges.set(key,{...reading,...previous,rssi:reading.rssi,last_rssi:reading.last_rssi,quality:reading.quality,lqi:reading.lqi});
      return;
    }
    if (previous?.kind === kind && (previous.lqi != null || previous.rssi != null)) return;
    edges.set(key, {...previous,...reading, key, from, to, kind});
  };
  for (const device of devices) {
    const key = nodeKey(device);
    const isRouter = device.thread?.router != null || [5,6].includes(device.thread?.role);
    nodes.set(key, {key, label: device.name, device, column: isRouter ? 1 : 0});
  }
  for (const device of devices) {
    const thread = device.thread;
    if (!thread) continue;
    const key = nodeKey(device);
    if (thread.parent_router != null) {
      const parent = router(device, thread.parent_router, thread.parent);
      connect(key, parent, "parent", {...thread.links.find(link => link.parent), observed:Boolean(thread.scope)});
    }
    for (const link of thread.links) {
      if (link.router == null || link.parent || (!includeNeighbors && !link.established)) continue;
      connect(key, router(device, link.router, link.name), link.established?"established":"neighbor", link);
    }
    for (const path of thread.paths) {
      if (path.target_router == null || !path.routers?.length) continue;
      router(device, path.target_router, path.target, true);
      const hops = path.routers.map((id, index) => router(device, id, path.hops[index]));
      if (thread.parent_router != null || hops[0] === key) {
        paths.push({keys:hops[0] === key ? hops : [key,...hops], complete:path.complete, target:path.target, reason:path.reason});
      }
      path.links.forEach((hop, index) => connect(hops[index], hops[index + 1], "route", {...hop, observed:Boolean(thread.scope)}));
    }
  }
  for (const service of services) {
    if(service.kind !== "border_router") continue;
    const key = radioKey(service.metadata?.xp,service.metadata?.xa) || `service:${service.id}`;
    const existing = nodes.get(key);
    nodes.set(key,{...existing,key,label:existing?.device?.name ?? service.name,column:2,
      service,discoveryOnly:!existing,network:service.metadata?.nn,
      host:service.host?.trim().replace(/[.]$/, "") || existing?.host});
  }
  // Evaluate complete, confirmed path suffixes before filtering the view.
  const exits = new Map();
  for (const {keys,complete} of paths) {
    if (!complete || nodes.get(keys.at(-1))?.column !== 2 ||
        new Set(keys).size !== keys.length) continue;
    const report = nodes.get(keys[0])?.device?.thread;
    if (!report?.read_at || report.unconfirmed) continue;
    for (let i=keys.length-2; i>=0; i--) {
      const from=keys[i], to=keys[i+1];
      const hop=edges.get(from+">"+to);
      if (!hop || hop.unconfirmed || !["good","medium"].includes(hop.quality) ||
          !["parent","route"].includes(hop.kind)) break;
      if (!exits.has(from)) exits.set(from,new Set());
      exits.get(from).add(to);
    }
  }
  // An established one-hop link ends at the border, even when that
  // router does not publish its own routing table.
  const directBorder = new Set();
  for (const [key,node] of nodes) {
    const report=node.device?.thread;
    if (node.column!==1 || !report?.read_at || report.unconfirmed ||
        node.device.status==="offline") continue;
    for (const link of report.links) {
      if (link.router==null || !link.established || link.unconfirmed ||
          !["good","medium"].includes(link.quality)) continue;
      const peer=routerKey(node.device,link.router);
      if (nodes.get(peer)?.column===2) directBorder.add(key);
    }
  }
  if (visible) {
    for(const key of nodes.keys()) if(!visible.has(key)) nodes.delete(key);
    for(const [key,e] of edges) if(!nodes.has(e.from)||!nodes.has(e.to)) edges.delete(key);
    for(let i=paths.length-1;i>=0;i--) if(!paths[i].keys.every(k=>nodes.has(k))) paths.splice(i,1);
  }
  const columns = [[], [], []];
  for (const node of nodes.values()) columns[node.column].push(node);
  columns.forEach(column => column.sort((a,b) => a.label.localeCompare(b.label,"de")));
  // Keep the corridor for direct border links clear of intermediate routers.
  const parents = new Map();
  for (const edge of edges.values()) {
    if (edge.kind === "parent") parents.set(edge.from,nodes.get(edge.to));
  }
  const direct = columns[0].filter(node=>parents.get(node.key)?.column===2);
  const other = columns[0].filter(node=>parents.get(node.key)?.column!==2);
  // Scale positions only. Preserve room for fixed-size cards and link labels.
  const baseWidth=Math.max(1200,width);
  width=Math.round(zoom>=1?baseWidth*zoom:1080+(baseWidth-1080)*(zoom-.5)*2);
  const pitch=Math.round(zoom>=1?102*zoom:92+20*(zoom-.5));
  const centers = [Math.round(width*.14), Math.round(width/2), width-Math.round(width*.14)];
  const place = (node,row) => {
    node.dual=Boolean(node.device && node.column!==2 && (node.device.router_capable || node.device.thread?.router!=null || [5,6].includes(node.device.thread?.role)));
    node.x = centers[node.column];
    node.y = 82 + row*pitch;
  };
  let row = 0;
  const positionGroup = (target, children) => {
    place(target,row+Math.max(0,children.length-1)/2);
    children.forEach((child,index)=>place(child,row+index));
    row += Math.max(1,children.length);
  };
  const remainingBorders = [];
  for (const border of columns[2]) {
    const children = direct.filter(node=>parents.get(node.key)===border);
    if (children.length) positionGroup(border,children);
    else remainingBorders.push(border);
  }
  const routerStart = row;
  for (const relay of columns[1]) {
    positionGroup(relay,other.filter(node=>parents.get(node.key)===relay));
  }
  const occupied = new Set(other.filter(node=>parents.has(node.key)).map(node=>node.y));
  let left = routerStart;
  for (const node of other.filter(node=>!parents.has(node.key))) {
    while (occupied.has(82+left*pitch)) left++;
    place(node,left++);
  }
  remainingBorders.forEach((node,index)=>place(node,routerStart+index));
  const height = 64+pitch*Math.max(1,row,left,routerStart+remainingBorders.length);
  const weakPaths = new Set();
  for (const node of nodes.values()) {
    if (node.device?.thread && node.column!==2 && bestPath(node.device.thread).quality==="weak")
      weakPaths.add(node.key);
  }
  for(const edge of edges.values()) edge.onWeakPath=edge.quality==="weak" && ["parent","route"].includes(edge.kind);
  const graph={nodes, edges, lines:radioLines(edges), paths, weakPaths, height, width,baseWidth,pitch,centers,columns};
  for (const line of graph.lines) {
    // Both reported directions share one stroke. Never hide a required hop.
    const routing=line.directions.filter(d=>["parent","route"].includes(d.kind));
    const affected=routing.length ? routing : line.directions.filter(d=>d.kind==="established");
    const independent=directBorder.has(line.from) && directBorder.has(line.to);
    const directHop=["good","medium"].includes(line.quality) && routing.some(d=>d.kind==="route" && nodes.get(d.to)?.column===2);
    line.redundant=!directHop && affected.length>0 && affected.every(d=>
      !d.unconfirmed && !nodes.get(d.from)?.device?.thread?.unconfirmed &&
      (independent || [...(exits.get(d.from) || [])].some(next=>next!==d.to)));
    line.dash=line.kind==="neighbor" ? [2,6] : line.redundant ? [8,4] : [];
    if (line.redundant) line.onWeakPath=false;
  }
  layoutBadges(graph);
  return graph;
}

export function focusPath(graph, selected) {
  const nodes = new Set([selected]);
  const edges = new Set();
  const routes = [];
  function add(edge) {
    if (!edge) return;
    edges.add(edge.key);
    nodes.add(edge.from);
    nodes.add(edge.to);
  }
  // Follow each destination's own next hops, avoiding unrelated branches.
  for (const path of graph.paths) {
    const index = path.keys.indexOf(selected);
    if (index < 0 || index === path.keys.length-1) continue;
    const keys = path.keys.slice(index);
    const links = keys.slice(1).map((to,i)=>graph.edges.get(`${keys[i]}>${to}`));
    if (links.some(link=>!link)) continue;
    if (routes.some(route=>route.target===path.target && route.links.every((link,i)=>links[i]===link) && links.length===route.links.length)) continue;
    links.forEach(add);
    routes.push({target:path.target,complete:path.complete,links,reason:path.reason});
  }
  if (!edges.size) {
    for (const edge of graph.edges.values()) {
      if (edge.from===selected && edge.kind==="parent") add(edge);
    }
  }
  if (!edges.size) {
    for (const edge of graph.edges.values()) {
      if (edge.from===selected || edge.to===selected) add(edge);
    }
  }
  if(graph.nodes.get(selected)?.column>0){
    // Highlight the reported paths through this router, including their children.
    const upstream=new Set([selected]);
    for(const path of graph.paths){
      const index=path.keys.indexOf(selected);
      if(index<1)continue;
      for(let i=0;i<index;i++){
        upstream.add(path.keys[i]);
        add(graph.edges.get(path.keys[i]+">"+path.keys[i+1]));
      }
    }
    for(const edge of graph.edges.values()){
      if(edge.kind==="parent"&&upstream.has(edge.to))add(edge);
    }
  }
  return {nodes,edges,routes};
}

export function reportedConnections(graph) {
  const links = new Map();
  for (const edge of graph.edges.values()) {
    if (!edge.observed || !["parent","route"].includes(edge.kind)) continue;
    if (!links.has(edge.from)) links.set(edge.from, new Set());
    links.get(edge.from).add(edge.to);
  }
  return links;
}

export function connectionChanges(previous, current, now) {
  const changes = new Map();
  for (const [source, targets] of current) {
    const before = previous?.get(source);
    if (!before?.size || !targets.size || ![...before].some(target => !targets.has(target))) continue;
    for (const target of targets) {
      if (!before.has(target)) changes.set(`${source}>${target}`, now);
    }
  }
  return changes;
}

export function layoutBadges(graph) {
  const occupied = [];
  const ports = new Map();
  const edges = graph.lines.sort((a,b)=>observationOrder[b.kind]-observationOrder[a.kind]);
  for (const edge of edges) {
    const from = graph.nodes.get(edge.from);
    const to = graph.nodes.get(edge.to);
    const same = from.column===to.column;
    let side = from.x<to.x ? 1 : -1;
    if (same) {
      side = graph.manual?(from.x>graph.width/2?-1:1):(from.column===2?-1:1);
    }
    const endSide = same ? side : -side;
    const port = (node,direction,peer)=>{
      const key=node.key+":"+direction;
      if(!ports.has(key))ports.set(key,[]);
      const list=ports.get(key);
      const entry={peer,offset:0};
      list.push(entry);
      return entry;
    };
    edge.ends=[port(from,side,to),port(to,endSide,from)];
    edge.side=side;
  }
  for(const list of ports.values()){
    list.sort((a,b)=>a.peer.y-b.peer.y);
    const spacing=Math.min(12,48/Math.max(1,list.length-1));
    list.forEach((entry,i)=>{entry.offset=(i-(list.length-1)/2)*spacing;});
  }
  for (const edge of edges) {
    const from=graph.nodes.get(edge.from);
    const to=graph.nodes.get(edge.to);
    const same=graph.manual?Math.abs(from.x-to.x)<300:from.column===to.column;
    const side=edge.side;
    const startX=from.x+side*(from.dual?144:122);
    const endX=to.x+(same?side:-side)*(to.dual?144:122);
    const startY=from.y+edge.ends[0].offset;
    const endY=to.y+edge.ends[1].offset;
    // Keep each reading in its own link corridor, directly on the curve.
    const x=Math.round(graph.manual?Math.max(52,Math.min(graph.width-52,(startX+endX)/2+(same?side*90:0))):(from.x+graph.centers[from.column+side])/2);
    const idealY=(startY+endY)/2;
    let y=idealY;
    for(let step=1;y<48 || occupied.some(box=>Math.abs(box.x-x)<100 && Math.abs(box.y-y)<30) || (graph.manual && [...graph.nodes.values()].some(n=>Math.abs(n.x-x)<195 && Math.abs(n.y-y)<53));step++){
      y=idealY+(step%2?1:-1)*Math.ceil(step/2)*15;
    }
    occupied.push({x,y});
    graph.height=Math.max(graph.height,Math.ceil(y+20));
    const turn=Math.min(42,Math.abs(endY-startY)/3);
    const sign=Math.sign(endY-startY);
    const first=[startX,startY,startX+side*40,startY,same?x:x-side*38,y-sign*turn,x,y];
    const second=[x,y,same?x:x+side*38,y+sign*turn,endX+(same?side:-side)*40,endY,endX,endY];
    const point=t=>{
      const [ax,ay,bx,by,cx,cy,dx,dy]=t<.5?first:second;
      const v=t<.5?t*2:t*2-1;
      const u=1-v;
      return [u**3*ax+3*u*u*v*bx+3*u*v*v*cx+v**3*dx,
              u**3*ay+3*u*u*v*by+3*u*v*v*cy+v**3*dy];
    };
    edge.curve={first,second,point};
    const rssi=edge.last_rssi??edge.rssi;
    const historical=edge.directions.some(d=>graph.nodes.get(d.from)?.device?.thread?.unconfirmed);
    const text=edge.lqi==null && rssi==null ? tr("Keine Messwerte","No measurements") :
      `LQI ${edge.lqi??"—"} · ${rssi??"—"} dBm`;
    const readings=[];
    const types=kinds();
    const name=node=>[node.label,node.device?.area].filter(Boolean).join(" · ");
    for(const direction of edge.directions){
      const source=graph.nodes.get(direction.from);
      const peer=graph.nodes.get(direction.to);
      const labels=[types[direction.kind]];
      if(direction.established && direction.kind!=="established")labels.push(types.established);
      const details=[];
      const value=direction.last_rssi??direction.rssi;
      if(direction.last_rssi!=null && direction.rssi!=null)details.push(tr("Durchschnitt: ","Average: ")+direction.rssi+" dBm");
      if(direction.age!=null)details.push(tr("Letzter Frame beim Auslesen vor ","Last frame before reading: ")+direction.age+" s");
      if(source.device?.thread?.unconfirmed)details.push(tr("Zuletzt bekannt, aktuell unbestätigt","Last known, currently unconfirmed"));
      if(source.device?.thread)details.push(source.device.thread.read_at?
        tr("Ausgelesen: ","Read: ")+new Date(source.device.thread.read_at).toLocaleString(locale()):tr("Matter-Cache","Matter cache"));
      readings.push({source:name(source),peer:name(peer),labels,details,value,lqi:direction.lqi,quality:direction.quality});
    }
    const note=edge.redundant?tr("Redundante Route · Alternativpfad zum Border Router vorhanden","Redundant route · Alternative path to border router available"):"";
    const titles=readings.map(({source,peer,labels,details,value,lqi})=>[
      source+" → "+peer,...labels,
      tr("Empfang bei ","Reception at ")+source+": LQI "+(lqi??"—")+" · "+(value==null?tr("RSSI unbekannt","RSSI unknown"):value+" dBm"),
      ...details
    ].join("\n"));
    if(note)titles.push(note);
    const caption=historical?"◷ "+text:text;
    edge.badge={x,y,text:caption,width:historical?94:84,title:titles.join("\n\n"),readings,note};
  }
}

export function linkAt(graph,x,y) {
  const edges=graph.lines;
  const badge=edges.find(({badge:b})=>Math.abs(x-b.x)<=b.width/2 && Math.abs(y-b.y)<=9);
  if(badge)return badge;
  let nearest=6;
  let hit=null;
  for(const edge of edges){
    const {point}=edge.curve;
    let [ax,ay]=point(0);
    for(let i=1;i<=32;i++){
      const [bx,by]=point(i/32);
      const dx=bx-ax,dy=by-ay;
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
      const distance=Math.hypot(x-ax-t*dx,y-ay-t*dy);
      if(distance<nearest){nearest=distance;hit=edge;}
      ax=bx;
      ay=by;
    }
  }
  return hit;
}

export function linkTitle(graph,x,y) {
  return linkAt(graph,x,y)?.badge.title??"";
}

export function drawTopology(canvas, graph, selected, changes, now, reducedMotion) {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(graph.width * scale);
  const height = Math.round(graph.height * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.setTransform(scale,0,0,scale,0,0);
  ctx.clearRect(0,0,graph.width,graph.height);
  const style = getComputedStyle(canvas);
  const colors = Object.fromEntries(["good","warn","bad","redundant","muted","accent","panel","text","mesh-link-muted","mesh-badge","mesh-badge-text","mesh-badge-border"]
    .map(name => [name,style.getPropertyValue(`--${name}`).trim()]));
  const labels = [];
  let animate = false;
  for (const edge of graph.lines) {
    const from = graph.nodes.get(edge.from);
    const to = graph.nodes.get(edge.to);
    if (!from || !to) continue;
    const active = selected && edge.directions.some(d=>graph.focus?.edges.has(d.key));
    const {first,second,point}=edge.curve;
    const progress = (now - Math.max(...edge.directions.map(d=>changes.get(d.key)??-Infinity))) / 3000;
    const changing = progress >= 0 && progress < 1;
    animate ||= changing && !reducedMotion;
    const strength=edge.last_rssi??edge.rssi;
    const color = graph.signal ? colors[strength==null?"muted":strength<=-90?"bad":strength<=-85?"warn":"good"] : edge.redundant && edge.quality==="weak" ? colors.redundant : colors[edge.quality==="good"?"good":edge.quality==="medium"?"warn":edge.quality==="weak"?"bad":"mesh-link-muted"];
    ctx.save();
    ctx.globalAlpha = active || changing ? 1 : selected ? .13 : edge.kind==="neighbor" ? .48 : .82;
    ctx.strokeStyle = changing ? colors.accent : color;
    ctx.lineWidth = changing ? 2.5 : edge.kind==="neighbor" ? 1.1 : 1.5;
    if (!selected && edge.onWeakPath) {
      ctx.globalAlpha=1;
      ctx.lineWidth=edge.quality==="weak"?2.8:2.2;
      ctx.shadowColor=colors.bad;
      ctx.shadowBlur=edge.quality==="weak"?6:4;
    }
    if (active) {
      ctx.lineWidth=2.5;
      ctx.shadowColor=color;
      ctx.shadowBlur=5;
    }
    if(graph.signal)ctx.lineWidth=1+(edge.lqi??0);
    if(graph.focusIds&&!graph.focusIds.has(edge.from)&&!graph.focusIds.has(edge.to)&&edge.kind==="neighbor")ctx.globalAlpha=.12;
    if(graph.failed===edge.from||graph.failed===edge.to)ctx.globalAlpha=.12;
    ctx.setLineDash(edge.dash);
    ctx.beginPath();
    ctx.moveTo(first[0],first[1]);
    ctx.bezierCurveTo(...first.slice(2));
    ctx.bezierCurveTo(...second.slice(2));
    ctx.stroke();
    for(const direction of edge.directions){
      if(direction.kind!=="route")continue;
      const forward=direction.from===edge.from;
      const [x,y]=point(forward ? .96 : .04);
      const [px,py]=point(forward ? .90 : .10);
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(Math.atan2(y-py,x-px));
      ctx.fillStyle=ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(3,0);
      ctx.lineTo(-4,-3);
      ctx.lineTo(-4,3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (changing && !reducedMotion) {
      for (let i=0;i<3;i++) {
        const [x,y] = point((progress*2+i/3)%1);
        ctx.fillStyle = colors.accent;
        ctx.shadowColor = colors.accent;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(x,y,3.8,0,Math.PI*2);
        ctx.fill();
      }
    }
    const {x,y}=edge.badge;
    ctx.fillStyle=color;
    for(const [px,py] of [point(0),point(1)]){
      ctx.beginPath();
      ctx.arc(px,py,2,0,Math.PI*2);
      ctx.fill();
    }
    labels.push({edge,x,y,color,active});
    ctx.restore();
  }
  ctx.font = "10.5px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const {edge,x,y,color,active} of labels) {
    const w=edge.badge.width;
    ctx.fillStyle = colors["mesh-badge"];
    ctx.beginPath();
    ctx.roundRect(x-w/2,y-9,w,18,8);
    ctx.fill();
    ctx.globalAlpha=active?1:.75;
    ctx.strokeStyle=active?color:colors["mesh-badge-border"];
    ctx.lineWidth=1;
    ctx.stroke();
    ctx.globalAlpha=selected && !active ? .52 : 1;
    ctx.fillStyle = color;
    const level=edge.lqi, value=edge.last_rssi??edge.rssi;
    const alpha=ctx.globalAlpha;
    for(let i=0;i<3;i++){
      ctx.globalAlpha=alpha*(level==null||i>=level ? .22 : 1);
      ctx.fillRect(x-w/2+7+i*4,y+4-(4+i*3),2.6,4+i*3);
    }
    ctx.globalAlpha=alpha;
    const clock=edge.directions.some(d=>graph.nodes.get(d.from)?.device?.thread?.unconfirmed);
    ctx.fillText((clock?"◷ ":"")+(value==null?"—":value+" dBm"),x+8,y,w-26);
    ctx.globalAlpha=1;
  }
  return animate;
}
