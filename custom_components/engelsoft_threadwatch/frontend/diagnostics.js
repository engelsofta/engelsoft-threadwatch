import {tr,locale} from "./i18n.js?v=0.1.55";
import {activityLabel,radioSeries,radioSource} from "./device-hover.js?v=0.1.55";
import {signalTrend} from "./insights.js?v=0.1.55";
import {layoutBadges} from "./mesh.js?v=0.1.55";

const hour=3600000;
const esc=value=>String(value??"—").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const date=time=>new Date(time).toLocaleString(locale());
const button=(key,label,value="",pressed=false)=>'<button class="button" data-action="'+key+'" data-value="'+esc(value)+'" aria-pressed="'+pressed+'">'+esc(label)+'</button>';
const option=(value,label,current)=>'<option value="'+esc(value)+'" '+(value===current?"selected":"")+'>'+esc(label)+'</option>';
const table=(heads,rows)=>'<div class="diag-table"><table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
const fresh=(d,now)=>d?.thread?.read_at&&!d.thread.unconfirmed&&Math.abs(now-Date.parse(d.thread.read_at))<=(d.radio_valid_for??300)*1000;
const strength=link=>link?.last_rssi??link?.rssi;
const percent=(part,total)=>total?Math.round(part/total*100)+" %":"—";
const statusNames=()=>({good:tr("Alternative","Alternative"),warn:tr("Schwache Alternative","Weak alternative"),bad:tr("Kein anderer Weg bekannt","No other known path"),muted:tr("Daten fehlen","Missing data")});

export function dependencies(graph){
  const paths=new Map();
  for(const path of graph.paths){
    if(!path.complete||graph.nodes.get(path.keys.at(-1))?.column!==2||new Set(path.keys).size!==path.keys.length)continue;
    const source=graph.nodes.get(path.keys[0])?.device;
    if(!source?.thread?.read_at||source.thread.unconfirmed||source.status==="offline")continue;
    const links=path.keys.slice(1).map((key,i)=>graph.edges.get(path.keys[i]+">"+key));
    if(links.some(link=>!link||link.unconfirmed||graph.nodes.get(link.from)?.device?.thread?.unconfirmed))continue;
    if(!paths.has(path.keys[0]))paths.set(path.keys[0],[]);
    paths.get(path.keys[0]).push({keys:path.keys.slice(1),links});
  }
  for(const edge of graph.edges.values()){
    const d=graph.nodes.get(edge.from)?.device;
    if(!edge.established||edge.unconfirmed||!d?.thread?.read_at||d.thread.unconfirmed||d.status==="offline"||graph.nodes.get(edge.to)?.column!==2)continue;
    if(!paths.has(edge.from))paths.set(edge.from,[]);
    const rows=paths.get(edge.from);
    if(!rows.some(p=>p.keys.length===1&&p.keys[0]===edge.to))rows.push({keys:[edge.to],links:[edge]});
  }
  const impact=new Map();
  for(const router of graph.nodes.values()){
    if(!router.column)continue;
    const affected=new Map();
    for(const [key,routes] of paths){
      if(!routes.some(p=>p.keys.includes(router.key)))continue;
      const others=routes.filter(p=>!p.keys.includes(router.key));
      const known=others.filter(p=>p.links.every(l=>["good","medium","weak"].includes(l.quality)));
      const good=known.some(p=>p.links.every(l=>l.quality!=="weak"));
      affected.set(key,good?"good":known.length?"warn":others.length?"muted":"bad");
    }
    for(const path of graph.paths)if(path.keys.slice(1).includes(router.key)&&!affected.has(path.keys[0]))affected.set(path.keys[0],"muted");
    for(const edge of graph.edges.values())if(edge.kind==="parent"&&edge.to===router.key&&!affected.has(edge.from))affected.set(edge.from,"muted");
    impact.set(router.key,affected);
  }
  return {paths,impact};
}

function peerSeries(data,graph,direction){
  const device=graph.nodes.get(direction.from)?.device;
  const peer=graph.nodes.get(direction.to);
  const thread=device?.thread;
  const address=thread?.router_radios?.[direction.router??direction.to_router]||peer?.device?.thread?.radio_id;
  if(!address||!thread.network_id)return [];
  return radioSeries(data.history,{device,key:thread.network_id+":"+address,mode:"peer"},data.at??Date.now());
}
function spark(points){
  if(!points.length)return '<p class="meta">'+tr("Keine bestätigten Werte","No confirmed readings")+'</p>';
  const values=points.map(p=>p.value);
  const avg=values.reduce((a,b)=>a+b,0)/values.length;
  const sigma=Math.sqrt(values.reduce((a,b)=>a+(b-avg)**2,0)/values.length);
  const start=points[0].time,end=points.at(-1).time;
  const dots=points.map(({value,time})=>'<circle cx="'+(4+292*(time-start)/Math.max(1,end-start))+'" cy="'+(5+64*(-value/128))+'" r="2" fill="var(--'+(value<=-90?"bad":value<=-85?"warn":"good")+')"><title>'+date(time)+' · '+value+' dBm</title></circle>');
  return '<svg viewBox="0 0 300 76" class="diag-chart">'+dots.join("")+'</svg><div class="meta">'+date(start)+' – '+date(end)+'</div><p>Min '+Math.min(...values)+' · Ø '+avg.toFixed(1)+' · Max '+Math.max(...values)+' dBm · σ '+sigma.toFixed(1)+' dB</p>';
}

export function evidence(data,graph){
  const now=data.at??Date.now(),findings=[];
  const events=(data.events||[]).filter(e=>Date.parse(e.time)>=now-24*hour&&Date.parse(e.time)<=now);
  const devices=new Map((data.devices||[]).filter(d=>!d.reserve).map(d=>[d.id,d]));
  const moves=new Map(),losses=[];
  for(const event of events){
    if(!devices.has(event.device_id))continue;
    if(event.kind==="availability"&&event.detail.endsWith("offline"))losses.push(event);
    if(event.kind!=="hop_change"||now-Date.parse(event.time)>hour)continue;
    const match=event.detail.match(/^([^:]+): .*\((\d+)\) -> .*\((\d+)\)$/);
    if(!match)continue;
    const key=event.device_id+":"+match[1];
    const chain=moves.get(key)||[];
    chain.push(match.slice(2));
    moves.set(key,chain);
    const last=chain.slice(-4);
    if(last.length===4&&last.every(([a,b],i)=>!i||(a===last[i-1][1]&&b===last[i-1][0]))){
      findings.push({level:"warning",subject:event.subject,ids:[event.device_id],time:event.time,title:tr("Pendelt zwischen zwei Routern","Alternating between routers"),detail:event.detail});
      moves.set(key,[]);
    }
  }
  for(let i=0;i<losses.length;){
    const first=losses[i],group=[];
    do{group.push(losses[i++]);}while(i<losses.length&&Date.parse(losses[i].time)-Date.parse(first.time)<=120000);
    const ids=[...new Set(group.map(e=>e.device_id))];
    if(ids.length<2)continue;
    const parents=new Map();
    for(const event of group){
      if(!event.parent_key)continue;
      if(!parents.has(event.parent_key))parents.set(event.parent_key,new Set());
      parents.get(event.parent_key).add(event.device_id);
    }
    const shared=group.find(event=>parents.get(event.parent_key)?.size>=2);
    const router=shared&&group.find(event=>event.device_id===shared.parent_device);
    const common=shared?parents.get(shared.parent_key).size:0;
    findings.push({level:"info",time:first.time,ids,subject:ids.map(id=>devices.get(id).name).join(", "),
      title:tr("Gemeinsamer Ausfall","Concurrent outage"),detail:date(first.time)+" · "+(common?common+tr(" Geräte am selben Parent"," devices on one parent")+" · "+shared.parent+(router?tr(" ebenfalls offline, Stromversorgung prüfen"," also offline, check power"):""):tr("Letztbekannte Parents","Last known parents")+" · "+group.map(e=>e.parent||"—").join(", "))});
  }
  for(const edge of graph.lines){
    if(edge.directions.length!==2)continue;
    const nodes=edge.directions.map(d=>graph.nodes.get(d.from));
    if(!nodes.every(n=>fresh(n.device,now))||edge.directions.some(d=>d.unconfirmed||d.age>=300))continue;
    const [a,b]=edge.directions.map(d=>peerSeries(data,graph,d).slice(-3));
    if(a.length!==3||b.length!==3||now-a[2].time>300000||now-b[2].time>300000)continue;
    const diff=a.map((p,i)=>p.value-b[i].value);
    if(a.some((p,i)=>Math.abs(p.time-b[i].time)>120000||now-p.time>hour)||!diff.every(v=>v>=20)&&!diff.every(v=>v<=-20))continue;
    findings.push({level:"warning",ids:nodes.map(n=>n.device.id),subject:nodes.map(n=>n.label).join(" ↔ "),
      title:tr("Asymmetrischer Empfang","Asymmetric reception"),detail:Math.abs(diff[2])+tr(" dB Unterschied · 3 Messpaare"," dB difference · 3 paired readings")});
  }
  return findings;
}

function totals(hours,id){
  const sum={samples:0,online:0,losses:0,moves:0,active:0,roles:0,count:0,sum:0,square:0};
  const means=[];
  for(const bucket of hours){
    const row=bucket.devices?.[id];
    if(!row)continue;
    for(const key of Object.keys(sum))sum[key]+=row[key]||0;
    if(row.count)means.push(row.sum/row.count);
  }
  const mean=sum.sum/sum.count;
  const size=Math.floor(means.length/2);
  const avg=values=>values.reduce((a,b)=>a+b,0)/values.length;
  const delta=size?avg(means.slice(-size))-avg(means.slice(0,size)):null;
  return {...sum,mean:sum.count?mean.toFixed(1):null,delta:delta?.toFixed(1),sigma:sum.count?Math.sqrt(Math.max(0,sum.square/sum.count-mean**2)).toFixed(1):null};
}

export const styles=`
.diag-tools {display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}
.diag-tools .button,.diag-tools select,.diag-tools input,.drawer .button,.finding .button {font-size:12px;padding:6px 9px;min-width:0;max-width:100%;width:auto}
.diag-tools .button[aria-pressed=true],.mesh-legend [aria-pressed=false] {color:var(--accent);border-color:var(--accent)}
.mesh-legend [role=button]{cursor:pointer}
.mesh-legend [aria-pressed=false]{opacity:.55;text-decoration:line-through}
#map-options {position:fixed;inset:auto;margin:0;width:min(244px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;padding:9px;background:var(--panel);color:var(--text);border:1px solid var(--border);border-radius:15px;box-shadow:var(--shadow);font-size:13px}
#map-options:popover-open {display:grid;gap:3px}
#map-options strong,#map-options label {padding:7px 10px;color:var(--muted);font-size:11px}
#map-options label {display:grid;gap:6px;border-block:1px solid var(--border);margin:4px 0}
#map-options select {font-size:13px;width:100%}
#map-options .button {background:transparent;text-align:left;border:0;padding:8px 10px}
#map-options .button:hover,#map-options .button[aria-pressed=true] {background:var(--control);color:var(--accent)}
#map-options .button[aria-pressed=true]::after {content:"✓";float:right}
#layers.active {color:var(--accent);border-color:var(--accent)}
.diag-table {overflow:auto;max-height:42vh;margin:12px 0}
.diag-table td,.diag-table th {white-space:nowrap;padding:9px 12px;font-variant-numeric:tabular-nums}
.diag-page {overflow:auto;min-width:0}
.diag-page h3,.drawer h3 {margin:20px 0 8px;font-size:14px}
.drawer {position:fixed;right:12px;top:12px;z-index:1010;max-height:calc(100dvh - 24px);width:min(410px,calc(100vw - 24px));overflow:auto;padding:20px;box-shadow:0 12px 48px #0005;background:var(--panel);border:1px solid var(--border);border-radius:16px;overflow-wrap:anywhere}
.drawer h2 {margin-right:45px}
.drawer .close {float:right}
.diag-chart {width:100%;background:var(--control);border-radius:10px;margin:12px 0}
[data-tone=good]{--mark:var(--good)}
[data-tone=bad]{--mark:var(--bad)}
[data-tone=warn]{--mark:var(--warn)}
[data-tone=muted]{--mark:var(--muted)}
[data-tone=accent]{--mark:var(--accent)}
.mesh-node[data-mark]{outline:2px solid var(--mark);outline-offset:2px}
.mesh-node[data-mark]::after{content:attr(data-mark);position:absolute;bottom:-10px;right:10px;background:var(--panel);color:var(--mark);border-radius:6px;padding:1px 5px;font:600 10px system-ui}
.diag-section {position:absolute;left:8px;max-width:23%;border-top:1px solid var(--border);color:var(--accent);font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
.mesh-stage.editing .mesh-node {touch-action:none;cursor:move}
.band {position:relative;height:9px;background:var(--control);margin:5px 0 12px;border-radius:6px}
.band i {position:absolute;height:100%;background:var(--accent);border-radius:6px}
.diag-page details {padding:10px 0;border-bottom:1px solid var(--border)}
.diag-page summary {cursor:pointer}
@media(max-width:440px){.engelsoft nav button[data-tab]{font-size:10px;padding:2px;min-width:0}}
`;

export class Diagnostics {
  constructor(host){
    this.host=host;
    this.mode="network";
    this.hours=24;
    this.hidden=new Set();
    this.prefs={positions:{},favorites:[],widths:{}};
    try{Object.assign(this.prefs,JSON.parse(localStorage.getItem("threadwatch.layout.v1")));}catch{}
  }
  save(){
    try{localStorage.setItem("threadwatch.layout.v1",JSON.stringify(this.prefs));}
    catch{this.message=tr("Speichern im Browser fehlgeschlagen","Browser storage unavailable");}
  }
  prepare(full){
    this.full=full;
    this.routes=dependencies(full);
    const host=this.host;
    const devices=host.data.devices.filter(d=>!d.reserve);
    this.radios=devices.filter(d=>d.thread||!["Wi-Fi","Ethernet"].includes(d.diagnostics?.transport));
    this.missing=this.radios.filter(d=>!fresh(d,host.data.at??Date.now()));
    this.issues=new Set(host.advice.flatMap(f=>f.ids||[]));
    for(const f of [...host.advice,...(host.data.health?.findings||[])]){
      for(const d of devices)if(f.subject===d.name)this.issues.add(d.id);
    }
    if(this.failed&&!this.routes.impact.has(this.failed))this.failed=null;
    if(this.selected&&!full.nodes.has(this.selected))this.selected=null;
    if(this.link&&!full.lines.some(e=>e.key===this.link))this.link=null;
    this.availability=new Map();
    const now=host.data.at??Date.now();
    for(const sample of host.data.history||[]){
      if(Date.parse(sample.time)<now-24*hour)continue;
      for(const [id,[state]] of Object.entries(sample.devices||{})){
        const counts=this.availability.get(id)||[0,0];
        counts[0]+=Number(state==="online");
        counts[1]++;
        this.availability.set(id,counts);
      }
    }
  }
  matches(node){
    const d=node.device;
    if(this.mode==="issues"&&!this.full.weakPaths.has(node.key)&&!this.issues.has(d?.id)&&!["partial","offline"].includes(d?.status))return false;
    if(this.group==="favorites")return this.prefs.favorites.includes(node.key);
    if(this.group==="missing")return this.missing.includes(d);
    if(this.group==="focus")return this.focus?.includes(d?.id);
    if(this.group)return this.group==="f:"+d?.floor||this.group==="a:"+d?.area;
    return true;
  }
  layout(graph){
    graph.signal=this.mode==="signal";
    const positions=this.prefs.positions;
    graph.manual=!this.arrange&&[...graph.nodes.keys()].some(key=>positions[key]);
    graph.sections=[];
    if(this.arrange){
      const groups=new Map();
      for(const node of graph.nodes.values()){
        const label=node.device?.[this.arrange]||tr("Ohne Zuordnung","Unassigned");
        if(!groups.has(label))groups.set(label,[[],[],[]]);
        groups.get(label)[node.column].push(node);
      }
      let top=56;
      for(const [label,columns] of [...groups].sort(([a],[b])=>a.localeCompare(b,locale()))){
        graph.sections.push({label,top});
        top+=64;
        for(const column of columns)column.forEach((node,i)=>node.y=top+i*graph.pitch);
        top+=Math.max(...columns.map(c=>c.length))*graph.pitch;
      }
      graph.height=top;
      layoutBadges(graph);
    }
    if(graph.manual){
      const placed=[];
      const nodes=[...graph.nodes.values()].sort((a,b)=>Number(!!positions[b.key])-Number(!!positions[a.key]));
      for(const node of nodes){
        const pos=positions[node.key];
        if(Array.isArray(pos)&&pos.length===2&&pos.every(Number.isFinite)){
          node.x=Math.max(150,Math.min(graph.width-150,pos[0]*graph.width));
          node.y=Math.max(82,Math.min(graph.height,82+pos[1]*graph.pitch));
        }
        while(placed.some(p=>Math.abs(p.x-node.x)<294&&Math.abs(p.y-node.y)<82))node.y+=graph.pitch;
        placed.push(node);
        graph.height=Math.max(graph.height,node.y+65);
      }
      layoutBadges(graph);
    }
    graph.lines=graph.lines.filter(e=>!this.hidden.has(e.kind)&&!(e.redundant&&this.hidden.has("redundant")));
    graph.failed=this.failed;
    if(this.group==="focus"){
      graph.focusIds=new Set([...graph.nodes.values()].filter(n=>this.focus.includes(n.device?.id)).map(n=>n.key));
    }
  }
  mark(node){
    let tone,label;
    if(this.failed){
      tone=this.routes.impact.get(this.failed)?.get(node.key);
      label=statusNames()[tone];
      if(node.key===this.failed){tone="bad";label=tr("Simuliert offline","Simulated outage");}
    }else if(this.mode==="dependencies"&&node.column){
      const affected=this.routes.impact.get(node.key);
      const lost=[...affected.values()].filter(v=>v==="bad").length;
      tone=lost?"bad":affected.size?"warn":"muted";
      label=lost+" / "+affected.size;
    }else if(this.mode==="stability"){
      const [online,total]=this.availability.get(node.device?.id)||[0,0];
      tone=!total?"muted":online===total?"good":online/total>=.95?"warn":"bad";
      label=percent(online,total);
    }else if(this.group==="missing"&&this.missing.includes(node.device)){
      tone="warn";
      const stamp=node.device.thread?.read_at;
      label=stamp?new Date(stamp).toLocaleTimeString(locale()):tr("Keine Messung","No reading");
    }else if(this.prefs.favorites.includes(node.key)){tone="accent";label="★";}
    return tone?'data-mark="'+esc(label)+'" data-tone="'+tone+'"':"";
  }
  filterOptions(){
    const devices=this.host.data.devices.filter(d=>!d.reserve);
    const groups=[["favorites","★ "+tr("Favoriten","Favorites")],["missing",tr("Messung fehlt","Missing reading")]];
    if(this.focus)groups.push(["focus",tr("Betroffene Geräte","Affected devices")]);
    for(const [field,prefix,title] of [["floor","f:",tr("Etage","Floor")],["area","a:",tr("Raum","Room")]]){
      const names=new Set(devices.map(d=>d[field]).filter(Boolean));
      for(const name of [...names].sort())groups.push([prefix+name,title+" · "+name]);
    }
    return '<optgroup label="'+tr("Geräte und Bereiche","Devices and areas")+'">'+groups.map(([id,label])=>option("group:"+id,label,"group:"+this.group)).join("")+'</optgroup>';
  }
  coverage(){
    const count=this.radios.length;
    return '<div class="diag-tools">'+button("coverage",(count-this.missing.length)+"/"+count+tr(" Funkmessungen aktuell"," fresh radio readings"),"",this.group==="missing")+'</div>';
  }
  layers(){
    const modes=[["network",tr("Netzwerk","Network")],["signal","Signal · RSSI / LQI"],["stability",tr("Stabilität · 24 h","Stability · 24 h")],["dependencies",tr("Abhängigkeiten","Dependencies")],["issues",tr("Störungen","Issues")]];
    const title=tr("Kartenansicht","Map view");
    const icon=this.edit?"pencil":this.mode==="network"?"layers-outline":"layers";
    return '<button class="button" id="layers" popovertarget="map-options" title="'+title+'" aria-label="'+title+'"><ha-icon icon="mdi:'+icon+'"></ha-icon></button>'+
      '<div id="map-options" popover="auto"><strong>'+title+'</strong>'+
      modes.map(([key,label])=>button("mode",label,key,this.mode===key)).join("")+this.host.visual.menu()+
      '<label>'+tr("Gruppierung","Grouping")+'<select id="arrange">'+[["",tr("Nach Pfad","By path")],["area",tr("Nach Raum","By room")],["floor",tr("Nach Etage","By floor")]].map(([key,title])=>option(key,title,this.arrange||"")).join("")+'</select></label>'+
      button("edit",this.edit?tr("Bearbeitung beenden","Finish editing"):tr("Geräte verschieben","Move devices"),"",this.edit)+
      (this.edit||Object.keys(this.prefs.positions).length?button("reset",tr("Positionen zurücksetzen","Reset positions")):"")+'</div>';
  }
  notice(){
    if(this.failed)return '<div class="diag-tools"><strong>'+tr("Ausfallsimulation","Outage simulation")+" · "+esc(this.full.nodes.get(this.failed).label)+'</strong>'+button("stop",tr("Beenden","End"))+'</div>';
    return this.message?'<p role="status">'+esc(this.message)+'</p>':"";
  }
  drawer(){
    const node=this.full.nodes.get(this.selected);
    const link=this.full.lines.find(e=>e.key===this.link);
    if(!node&&!link)return "";
    const data=this.host.data;
    let content="";
    if(link){
      content=link.directions.map((direction,i)=>{
        const row=link.badge.readings[i];
        return '<h3>'+esc(row.source)+" → "+esc(row.peer)+'</h3>'+tr("Empfang bei ","Reception at ")+esc(row.source)+" · LQI "+esc(row.lqi)+" · "+esc(row.value)+" dBm"+
          '<p class="meta">'+row.details.map(esc).join(" · ")+'</p>'+spark(peerSeries(data,this.full,direction));
      }).join("")+esc(link.badge.note);
    }else{
      const d=node.device;
      const source=radioSource(node,this.full);
      const series=radioSeries(data.history,source,data.at??Date.now());
      const events=(data.events||[]).filter(e=>d&&e.device_id===d.id&&Date.parse(e.time)>=(data.at??Date.now())-24*hour);
      const trend=signalTrend(series,data.at??Date.now());
      const counts=this.availability.get(d?.id)||[];
      const fav=this.prefs.favorites.includes(node.key);
      const schedule=d?.radio_interval?'<h3>'+tr("Funkdiagnose","Radio diagnostics")+'</h3>'+
        tr("Letzte Abfrage","Last attempt")+" · "+(d.last_attempt?date(d.last_attempt*1000):"—")+
        '<br>'+tr("Letzte Messung","Last reading")+" · "+(d.thread?.read_at?date(d.thread.read_at):"—")+
        (data.at||data.cached_at||!d.next_attempt?"":'<br>'+tr("Nächste Abfrage ca.","Next attempt around")+" · "+
          (d.next_attempt*1000>Date.now()?date(d.next_attempt*1000):tr("nächster Scan","next scan"))):"";
      content='<p class="meta">'+[d?.floor,d?.area,d?.model,d?.firmware,d?.status].filter(Boolean).map(esc).join(" · ")+'</p><div class="diag-tools">'+button("favorite",fav?"★":"☆",node.key,fav)+
        (node.column?button("simulate",tr("Ausfall simulieren","Simulate outage"),node.key):"")+
        (d&&!this.host.demo?button("events",tr("Ereignisse","Events"),d.id)+'<a href="/config/devices/device/'+encodeURIComponent(d.id)+'" target="_blank" rel="noopener">HA ↗</a>':"")+'</div>'+
        (d?'<h3>'+tr("Verfügbarkeit","Availability")+' · 24 h · '+percent(...counts)+'</h3>'+
          events.filter(e=>e.kind==="availability"&&e.detail.endsWith("offline")).length+tr(" Ausfälle · "," outages · ")+events.filter(e=>e.kind==="hop_change").length+tr(" Wechsel"," changes"):"")+
        schedule+'<h3>RSSI · '+esc(source?.label)+' · LQI '+esc(source?.link?.lqi)+'</h3>'+esc(strength(source?.link))+' dBm · Δ 1 h '+esc(trend)+' dB'+spark(series)+
        '<h3>'+tr("Bestätigte Wege","Confirmed paths")+'</h3>'+((this.routes.paths.get(node.key)||[]).map(p=>p.keys.map(k=>esc(this.full.nodes.get(k).label)).join(" → ")).join("<br>")||"—")+
        '<h3>'+tr("Direkte Endgeräte","Direct children")+'</h3>'+([...this.full.edges.values()].filter(e=>e.kind==="parent"&&e.to===node.key).map(e=>esc(this.full.nodes.get(e.from).label)).join(", ")||"—")+
        events.slice(-6).reverse().map(e=>'<p class="meta">'+date(e.time)+" · "+esc(e.detail)+'</p>').join("");
    }
    if(node)content+=this.host.visual.details(node);
    return '<aside class="drawer" role="dialog"><div class="close">'+button("close","×")+'</div><h2>'+esc(node?.label||tr("Funkverbindung","Radio link"))+'</h2>'+content+'</aside>';
  }
  radio(){
    const radio=this.host.data.radio||{};
    const sources=this.host.demo?[]:this.host.channelSources?.()||[];
    const zigbee=new Set(radio.zigbee||[]);
    for(const state of Object.values(this.host.demo?{}:this.host.ha?.()?.states||{})){
      const attrs=state.attributes||{};
      const channel=Number(attrs.zigbee_channel??(/(?:zigbee|zha).*channel/.test(state.entity_id)?state.state:null));
      if(Number.isInteger(channel)&&channel>=11&&channel<=26)zigbee.add(channel);
    }
    for(const d of this.host.data.devices){
      const channel=d.diagnostics?.wifi_channel;
      if(channel>=1&&channel<=13&&!d.reserve)sources.push({name:d.name,channel});
    }
    const bands=[];
    const wifi=[...sources,...(radio.wifi||[]).map(channel=>({name:"WLAN",channel}))];
    for(const ap of wifi){
      const key=ap.name+" · "+ap.channel;
      const width=this.prefs.widths[key]||([20,40].includes(ap.width)?ap.width:20);
      bands.push({label:key,center:2407+5*ap.channel,width,key});
    }
    for(const [type,channels] of [["Thread",radio.thread],["Thread · HA",radio.detected],["Zigbee",[...zigbee]]]){
      for(const channel of channels||[])bands.push({label:type+" · "+channel,center:2405+5*(channel-11),width:2});
    }
    if(!bands.length)return '<h3>2,4 GHz</h3><p class="meta">'+tr("Keine Kanaldaten verfügbar. Kanäle in den Integrationsoptionen hinterlegen.","No channel readings. Set channels in the integration options.")+'</p>';
    const clear=Array.from({length:16},(_,i)=>11+i).filter(channel=>bands.every(b=>Math.abs(2405+5*(channel-11)-b.center)>b.width/2+1));
    const suggestion=wifi.length&&clear.length?'<p class="good-text">'+tr("Thread-Kandidaten nach Kanalplan","Thread candidates from channel plan")+" · "+clear.join(", ")+'</p>':"";
    return '<h3>2,4 GHz · 2390 – 2500 MHz</h3>'+suggestion+bands.map(b=>{
      const overlaps=bands.filter(other=>other!==b&&Math.abs(other.center-b.center)<(other.width+b.width)/2&&Boolean(b.key)!==Boolean(other.key));
      return '<div class="diag-tools">'+esc(b.label)+(b.key?'<select aria-label="MHz" data-width="'+esc(b.key)+'">'+[20,40].map(w=>option(w,w+" MHz",b.width)).join("")+'</select>':"")+
        '<span class="warn-text">'+overlaps.map(o=>" ↔ "+esc(o.label)).join("")+'</span></div><div class="band"><i style="left:'+((b.center-b.width/2-2390)/1.1)+'%;width:'+b.width/1.1+'%"></i></div>';
    }).join("")+'<p class="meta">'+tr("Näherung um die Kanalmitte · WLAN standardmäßig 20 MHz · Überlappungen sind mögliche Störquellen.","Approximate channel centers · Wi-Fi defaults to 20 MHz · overlaps are potential interference sources.")+'</p>';
  }

  stats(){
    const data=this.host.data;
    const devices=data.devices.filter(d=>!d.reserve);
    const buckets=Object.entries(this.archive||{}).filter(([key,b])=>b?.start&&Number(key)>Math.floor(Date.now()/hour)-this.hours).sort(([a],[b])=>a-b).map(([,v])=>v);
    const ranked=devices.map(d=>({d,...totals(buckets,d.id)})).sort((a,b)=>b.losses-a.losses||b.moves-a.moves);
    const losses=tr("Ausfälle","Outages"),moves=tr("Wechsel","Changes");
    let html='<section class="card diag-page"><h2>'+tr("Statistik","Statistics")+'</h2><div class="diag-tools">'+
      [1,24,168,720].map(h=>button("range",h<48?h+" h":h/24+" d",h,this.hours===h)).join("")+button("reload","↻")+'</div>';
    html+='<p class="meta">'+(this.message?esc(this.message):buckets.length?date(buckets[0].start*1000)+" – "+date(buckets.at(-1).end*1000):tr("Noch keine Stundenwerte","No hourly data yet"))+'</p>';
    html+='<p>'+tr("Seit Integrationsstart bis 5 min ohne Status-, Rollen-, Parent- oder Partitionswechsel","Integration start to 5 min without status, role, parent or partition changes")+" · "+(data.settled==null?"—":data.settled+" s")+'</p>';
    if(buckets.length){
      const top=ranked.filter(r=>r.losses||r.moves).slice(0,5);
      if(top.length)html+='<h3>Top 5 · '+losses+' / '+moves+'</h3><div class="diag-tools">'+top.map(r=>button("events",r.d.name+' · '+r.losses+' / '+r.moves,r.d.id)).join("")+'</div>';
      html+=table([tr("Gerät","Device"),losses,moves,tr("Online-Anteil","Online samples"),"Ø dBm","σ dB","Δ dB",tr("Router aktiv (min)","Router active (min)"),tr("Rollenwechsel","Role changes")],
        ranked.filter(r=>r.samples).map(r=>[r.d.name,r.losses,r.moves,percent(r.online,r.samples),r.mean,r.sigma,r.delta,r.active?Math.round(r.active/60):"—",r.roles]));
      html+='<p class="meta">'+tr("Stundenblöcke inkl. laufender Stunde · RSSI vom Parent oder stärksten gemessenen Nachbarn · Δ zweite gegenüber erster Hälfte · aktive Zeit zwischen bestätigten Messungen bis 5 min Abstand.","Hourly buckets including current hour · parent or strongest measured neighbor · Δ second vs first half · active time between confirmed samples up to 5 min apart.")+'</p>';
      const groups=new Map();
      for(const row of ranked.filter(r=>r.samples)){
        const key=[row.d.manufacturer,row.d.model,row.d.firmware].map(v=>v||"—").join(" · ");
        const group=groups.get(key)||[key,0,0,0];
        group[1]++;group[2]+=row.losses;group[3]+=row.moves;
        groups.set(key,group);
      }
      html+='<details data-key="firmware"><summary>'+tr("Aktuelle Modelle & Firmware","Current models & firmware")+'</summary>'+table(["Hardware · Firmware","N",losses,moves],[...groups.values()])+'</details>';
      const daily=new Map();
      for(const bucket of buckets){
        const h=new Date(bucket.start*1000).getHours();
        const row=daily.get(h)||[h,0,0,0];
        row[1]++;
        for(const [id,value] of Object.entries(bucket.devices)){
          if(!devices.some(d=>d.id===id))continue;
          row[2]+=value.losses||0;row[3]+=value.moves||0;
        }
        daily.set(h,row);
      }
      html+='<details data-key="daily"><summary>'+tr("Nach Tageszeit","By time of day")+'</summary>'+table([tr("Stunde","Hour"),tr("Tage","Days"),losses,moves],[...daily.values()].sort((a,b)=>a[0]-b[0]))+'</details>';
      const samples=buckets.reduce((n,b)=>n+b.samples,0);
      const borders=new Map((data.discovery?.services||[]).filter(s=>s.kind==="border_router").map(s=>[s.id,s]));
      for(const b of buckets)for(const id of Object.keys(b.borders))if(!borders.has(id))borders.set(id,{id,name:b.names?.[id]||id});
      if(borders.size)html+='<h3>Border Router</h3>'+table(["Router","mDNS",tr("Verkehr · 10 min","Traffic · 10 min"),"TX","RX"],[...borders.values()].map(s=>[s.name,percent(buckets.reduce((n,b)=>n+(b.borders[s.id]||0),0),samples),activityLabel(s.activity),s.activity?.tx,s.activity?.rx]));
      html+='<details data-key="bands"><summary>'+tr("Kanäle und Funkprobleme im Verlauf","Channel and signal history")+'</summary>'+table([tr("Zeit","Time"),"WLAN","Thread","Zigbee",losses,"Ø ≤ −90 dBm"],buckets.slice().reverse().map(b=>{
        const values=devices.map(d=>b.devices[d.id]).filter(Boolean);
        return [date(b.start*1000),b.radio.wifi.join(", "),[...new Set([...b.radio.thread,...(b.radio.detected||[])])].join(", "),b.radio.zigbee.join(", "),values.reduce((n,r)=>n+(r.losses||0),0),values.filter(r=>r.count&&r.sum/r.count<=-90).length];
      }))+'</details>';
    }
    return html+this.host.visual.overview(devices)+this.radio()+'</section>';
  }
  async load(){
    this.message="";
    try{this.archive=await this.host.statisticsRequest();}
    catch{this.message=tr("Statistik nicht verfügbar","Statistics unavailable");}
    if(this.host.tab==="stats")this.host.render(true);
  }
  compareControls(){
    const frames=this.host.frames;
    if(!frames?.length)return "";
    const select=(id,index)=>'<select aria-label="'+id+'" id="'+id+'">'+frames.map((f,i)=>option(i,date(f.time),index)).join("")+'</select>';
    return '<div class="diag-tools">'+select("before",this.before??0)+" → "+select("after",this.after??frames.length-1)+button("compare",tr("Vergleichen","Compare"))+'</div>'+(this.comparison||"");
  }
  async compare(){
    const host=this.host;
    const times=["before","after"].map(id=>{
      this[id]=Number(host.shadowRoot.getElementById(id).value);
      return host.frames[this[id]].time;
    });
    const token=this.request=(this.request||0)+1;
    try{
      const [a,b]=await Promise.all(times.map(time=>host.timelineRequest(time)));
      if(this.request!==token||!host.frames)return;
      const byId=data=>new Map(data.devices.map(d=>[d.id,d]));
      const old=byId(a),next=byId(b),rows=[];
      const describe=d=>{
        if(!d)return ["—"];
        const t=d.thread||{};
        const value=strength(t.links?.find(l=>l.parent));
        const peers=(t.links||[]).filter(l=>!l.parent&&!l.unconfirmed&&strength(l)!=null).map(l=>(l.name||l.router)+" "+strength(l)).sort().join(", ");
        return [d.status,t.parent,t.mesh_scope,t.role,(t.paths||[]).map(p=>p.hops.join(" → ")).sort().join(", "),t.unconfirmed?null:value,t.unconfirmed?null:peers];
      };
      for(const id of new Set([...old.keys(),...next.keys()])){
        const first=describe(old.get(id)),last=describe(next.get(id));
        const fields=["Status","Parent","Partition",tr("Rolle","Role"),tr("Wege","Paths"),"RSSI (dBm)",tr("Nachbarn (dBm)","Peers (dBm)")];
        fields.forEach((field,i)=>{
          if((first[i]??null)!==(last[i]??null))rows.push([(next.get(id)||old.get(id)).name,field,first[i],last[i]]);
        });
      }
      this.comparison=rows.length?table([tr("Gerät","Device"),tr("Merkmal","Field"),date(times[0]),date(times[1])],rows):tr("Keine Unterschiede","No differences");
    }catch{this.comparison=tr("Aufnahme nicht verfügbar","Snapshot unavailable");}
    host.render(true);
  }
  async focusEvent(ids,time){
    const host=this.host;
    this.focus=ids;this.group=ids.length?"focus":"";
    host.status="all";host.filter="";host.panel=null;host.tab="mesh";
    this.mode="network";this.failed=null;this.selected=this.link=null;
    host.render();
    if(!time)return;
    if(!host.frames)await host.openTimeline();
    if(host.tab!=="mesh")return;
    const frames=host.frames||[];
    const index=frames.findLastIndex(f=>Date.parse(f.time)<=Date.parse(time));
    if(index>=0){host.stopPlayback();await host.seek(index);}
    else{this.message=tr("Keine frühere Aufnahme · Live-Ansicht","No earlier snapshot · live view");host.render(true);}
  }
  action(key,value){
    const host=this.host;
    this.message="";
    switch(key){
      case "mode":this.mode=value;this.failed=null;this.selected=this.link=null;break;
      case "edit":this.edit=!this.edit;this.arrange="";break;
      case "reset":this.prefs.positions={};this.save();break;
      case "coverage":host.panel=null;this.mode="network";this.failed=null;host.filter="";host.status="all";this.group=this.group==="missing"?"":"missing";break;
      case "close":this.selected=this.link=null;break;
      case "favorite":{
        const fav=new Set(this.prefs.favorites);
        if(fav.has(value))fav.delete(value);else fav.add(value);
        this.prefs.favorites=[...fav];this.save();break;
      }
      case "events":if(host.frames)host.exitTimeline();this.eventId=value;host.tab="events";this.selected=null;break;
      case "clear":this.eventId=null;break;
      case "simulate":this.failed=value;this.selected=null;this.mode="dependencies";this.group="";host.status="all";host.filter="";break;
      case "stop":this.failed=null;this.mode="network";break;
      case "range":this.hours=Number(value);break;
      case "reload":this.load();return;
      case "compare":this.compare();return;
      case "focus":{
        const {ids,time}=JSON.parse(value);
        this.focusEvent(ids,time);return;
      }
    }
    host.render();
  }
  focusButton(f){
    const ids=f.ids||this.host.data.devices.filter(d=>f.device_id?d.id===f.device_id:d.name===f.subject).map(d=>d.id);
    if(!ids.length&&!f.time)return "";
    const time=f.time||this.host.data.events?.findLast(e=>ids.includes(e.device_id)&&
      (f.code==="hops"?e.kind==="hop_change":e.kind==="availability"&&e.detail.endsWith("offline")))?.time;
    return button("focus","Mesh ↗",JSON.stringify({ids,time}));
  }
  bind(root){
    const host=this.host;
    for(const el of root.querySelectorAll("[data-action]"))el.onclick=()=>this.action(el.dataset.action,el.dataset.value);
    for(const el of root.querySelectorAll("[data-width]"))el.onchange=()=>{
      this.prefs.widths[el.dataset.width]=Number(el.value);this.save();host.render(true);
    };
    if(host.tab!=="mesh")return;
    const layers=root.getElementById("layers");
    if(!layers)return;
    const menu=root.getElementById("map-options");
    layers.classList.toggle("active",!!this.edit||!!this.arrange||this.mode!=="network");
    const positionMenu=()=>{
      if(!menu.matches(":popover-open"))return;
      const rect=layers.getBoundingClientRect();
      menu.style.left=Math.max(12,Math.min(innerWidth-menu.offsetWidth-12,rect.right-menu.offsetWidth))+"px";
      menu.style.top=Math.max(12,Math.min(innerHeight-menu.offsetHeight-12,rect.bottom+6))+"px";
    };
    menu.ontoggle=positionMenu;
    positionMenu();
    root.getElementById("arrange").onchange=e=>{this.arrange=e.target.value;this.edit=false;host.render();};
    for(const id of ["before","after"]){
      const select=root.getElementById(id);
      if(select)select.onchange=()=>{this[id]=Number(select.value);this.comparison="";host.render();};
    }
    const legend=root.querySelectorAll(".mesh-legend span");
    ["parent","route","redundant","neighbor"].forEach((kind,i)=>{
      const el=legend[i+1];
      el.setAttribute("role","button");el.tabIndex=0;
      el.setAttribute("aria-pressed",String(!this.hidden.has(kind)));
      el.onclick=()=>{if(this.hidden.has(kind))this.hidden.delete(kind);else this.hidden.add(kind);host.render();};
      el.onkeydown=e=>{if(["Enter"," "].includes(e.key)){e.preventDefault();el.click();}};
    });
    const canvas=root.querySelector(".mesh-stage canvas");
    if(!canvas)return;
    const viewport=root.querySelector(".mesh-scroll");
    const stage=canvas.parentElement;
    stage.classList.toggle("editing",!!this.edit);
    canvas.onpointerdown=e=>{
      if(e.button!==0||e.pointerType==="touch")return;
      const left=viewport.scrollLeft,top=viewport.scrollTop;
      canvas.setPointerCapture(e.pointerId);
      this.panned=false;
      canvas.addEventListener("pointermove",move);
      canvas.onlostpointercapture=()=>canvas.removeEventListener("pointermove",move);
      const self=this;
      function move(p){
        const dx=e.clientX-p.clientX,dy=e.clientY-p.clientY;
        if(Math.hypot(dx,dy)>4)self.panned=true;
        if(self.panned)viewport.scrollTo(left+dx,top+dy);
      }
    };
    for(const el of root.querySelectorAll("[data-mesh-node]")){
      const key=el.dataset.meshNode,node=host.meshGraph.nodes.get(key);
      el.oncontextmenu=e=>{e.preventDefault();if(node.column)this.action("simulate",key);else{this.selected=key;this.link=null;host.render();}};
      if(this.edit){
        el.draggable=false;
        el.onclick=null;el.ondblclick=null;
        el.onpointerdown=e=>{
          if(e.button!==0)return;
          el.setPointerCapture(e.pointerId);
          el.onpointermove=p=>{
            el.style.left=Math.max(150,Math.min(host.meshGraph.width-150,node.x+p.clientX-e.clientX))+"px";
            el.style.top=Math.max(82,Math.min(host.meshGraph.height-45,node.y+p.clientY-e.clientY))+"px";
          };
          el.onpointerup=()=>{
            this.prefs.positions[key]=[parseFloat(el.style.left)/host.meshGraph.width,(parseFloat(el.style.top)-82)/host.meshGraph.pitch];
            this.save();host.render();
          };
          el.onpointercancel=()=>host.render();
        };
      }
    }
  }
}
