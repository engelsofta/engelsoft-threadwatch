import {tr,locale} from "./i18n.js?v=0.1.55";
import {dependencies} from "./diagnostics.js?v=0.1.55";
import {topology} from "./mesh.js?v=0.1.55";

const esc=v=>String(v??"—").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const button=(id,label,active=false)=>'<button class="button" data-visual="'+esc(id)+'" aria-pressed="'+active+'">'+esc(label)+'</button>';
const row=(label,value)=>'<div class="pulse-row"><span>'+esc(label)+'</span><b>'+esc(value)+'</b></div>';
const when=ms=>new Date(ms).toLocaleString(locale(),{dateStyle:"short",timeStyle:"short"});
const hour=3600000;
const colors=["#1ac6c0","#d680ed"];
const count=a=>(a?.rx||0)+(a?.tx||0);
const transport=d=>["Wi-Fi","Ethernet"].includes(d?.diagnostics?.transport)&&!d.thread;
const counters=()=>({reboots:tr("Neustarts","Restarts"),detached:tr("Abmeldungen","Detachments"),attach:tr("Anmeldeversuche","Attach attempts"),changes:tr("Parent-Wechsel","Parent changes")});
const noisy=d=>d?.battery!=null&&d.activity?.rx>=120;
const unstable=d=>d?.diagnostics?.attach>=5||d?.diagnostics?.detached>=3;
const download=(file,blob)=>{
  if(!blob)return;
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
};

export async function recorderBattery(hass,device){
  const entity=device?.entities?.find(e=>{
    const a=hass?.states?.[e.id]?.attributes;
    return a?.device_class==="battery"&&a.unit_of_measurement==="%";
  });
  if(!entity)return [];
  try{
    const rows=await hass.callWS({type:"recorder/statistics_during_period",period:"hour",types:["mean"],
      statistic_ids:[entity.id],start_time:new Date(Date.now()-30*24*hour).toISOString()});
    return (rows[entity.id]||[]).filter(r=>Number.isFinite(r.mean)&&r.mean>=0&&r.mean<=100);
  }catch{return [];}
}

export function trends(archive,id,recorder=[]){
  const battery=[],signal=[];
  for(const [key,bucket] of Object.entries(archive||{})){
    const r=bucket.devices?.[id],time=Number(key)*hour;
    if(!r||time<Date.now()-30*24*hour)continue;
    if(Number.isFinite(r.battery)){
      if(battery.length&&r.battery>battery.at(-1).value+4)battery.length=0;
      battery.push({time,value:r.battery});
    }
    if(r.count)signal.push({time,value:r.sum/r.count});
  }
  if(recorder.length){
    const history=recorder.map(r=>({time:typeof r.start==="number"?r.start:Date.parse(r.start),value:r.mean}))
      .filter(p=>Number.isFinite(p.time)&&p.time>=Date.now()-30*24*hour).sort((a,b)=>a.time-b.time);
    if(history.length>1){
      const combined=history.concat(battery.filter(p=>p.time>history.at(-1).time));
      battery.length=0;
      for(const point of combined){
        if(battery.length&&point.value>battery.at(-1).value+4)battery.length=0;
        battery.push(point);
      }
    }
  }
  let days=null;
  if(battery.length>=12){
    const first=battery[0],last=battery.at(-1),drop=first.value-last.value;
    if(drop>=3&&last.time-first.time>=72*hour&&Date.now()-last.time<48*hour)
      days=Math.round(last.value*(last.time-first.time)/(drop*24*hour));
  }
  return {battery,signal,days};
}

export function chart(series,label,low,high){
  const now=Date.now(),span=168*hour,points=series.filter(p=>now-p.time<=span);
  if(!points.length)return "";
  let previous;
  const path=points.map(p=>{
    const command=previous&&p.time-previous<=hour*2?"L":"M";
    previous=p.time;
    const x=4+292*(1-(now-p.time)/span),y=6+46*(high-Math.max(low,Math.min(p.value,high)))/(high-low);
    return command+x.toFixed(1)+" "+y.toFixed(1)+"h.1";
  }).join(" ");
  return '<div class="pulse-row">'+esc(label)+' · 7 d<b>'+points.at(-1).value.toFixed(0)+'</b></div><svg viewBox="0 0 300 58" style="width:100%" role="img" aria-label="'+esc(label)+'"><path d="M4 29H296" stroke="currentColor" opacity=".14" stroke-dasharray="3 4"/><path d="'+path+'" stroke="#36b8a2" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>';
}

export function sample(){
  const time=new Date().toISOString();
  const thread={role:5,role_confirmed:true,read_at:time,network_id:"demo",scope:"demo",mesh_scope:"demo/1",router_radios:{1:"a",2:"b",3:"c"}};
  const devices=["Bewegung","Türkontakt","Temperatur","Leselicht","Steckdose","Flurlicht"].map((name,i)=>{
    const parent=i<2?1:i<4?2:3;
    const link={router:parent,parent:i<4,established:i>=4,quality:i===2?"weak":"good",rssi:i===2?-93:-59-i*4,lqi:i===2?1:3};
    const path={routers:[parent===3?i-3:parent,3],hops:[parent===1?"Steckdose":"Flurlicht","Border"],target:"Border",target_router:3,complete:true,links:[{quality:"good",rssi:-65,lqi:3}]};
    return {name,id:"demo"+i,area:i%2?"Flur":"Studio",status:"online",entities:[],battery:i<4?77-i*15:null,
      activity:{rx:20+i*9,tx:5,recent:4+i,ms:82+i*65},thread:{...thread,links:[link],paths:[path],
        ...(i<4?{parent_router:parent,parent:path.hops[0],role:2,role_confirmed:false}:{router:i-3})}};
  });
  return {devices,updated_at:time,version:"Demo",health:{score:90,findings:[]},discovery:{services:[]},events:[],history:[],partitions:[],radio:{thread:[20],wifi:[1,6],zigbee:[15]}};
}

export const visualStyles=`
.pulse-row {display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid var(--border);font-size:12px;color:var(--muted)}
.pulse-row b {color:var(--text);font-weight:550;text-align:right;overflow-wrap:anywhere;min-width:0}
.pulse-strip {display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0;font-size:12px}
.pulse-strip .button {padding:6px 10px;font-size:12px}
.pulse-key {display:flex;gap:12px;padding:4px 8px 8px;color:var(--muted);font-size:11px}
.pulse-key span:before {content:"";display:inline-block;width:6px;height:6px;border-radius:50%;margin:0 5px 1px 0;background:#1ac6c0}
.pulse-key span+span:before {background:#d680ed}
.mesh-node.dual:has(.pulse-tag),.mesh-node.dual[data-mark]{overflow:visible}
.pulse-strip .metric {display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:11px;padding:5px 9px;background:var(--control);border-radius:8px}
.pulse-strip .metric::before {content:"";height:6px;width:6px;border-radius:50%;background:var(--metric)}
.pulse-tag {position:absolute;top:-9px;right:9px;display:flex;gap:5px;border:1px solid var(--border);padding:2px 7px;background:var(--panel);color:var(--accent);border-radius:8px;font-size:10px;font-weight:600;pointer-events:none}
.pulse-zone {position:absolute;pointer-events:none;left:0;right:0;border-radius:12px;background:linear-gradient(90deg,color-mix(in srgb,var(--zone) 10%,transparent),transparent);border-left:3px solid var(--zone)}
.pulse-live {font:500 11px system-ui;color:var(--muted)}
#map-options .pulse-strip {display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--border);padding-top:6px;gap:2px;margin:2px 0}
#map-options .pulse-strip .button {font-size:12px;padding:7px}
#map-options .pulse-strip .button:last-child {grid-column:span 2}
.pulse-wall .shell {display:block!important}
.pulse-wall nav,.pulse-wall header,.pulse-wall .tools,.pulse-wall .footer,.pulse-wall .status-region,.pulse-wall .mesh-legend,.pulse-wall .partition-strip,.pulse-wall .mesh-heading,.pulse-wall .pulse-strip {display:none!important}
main.pulse-wall {padding:0!important;background:#101419!important}
.pulse-wall .mesh-card {background:#101419;border:none;box-shadow:none;padding:0}
.pulse-wall .mesh-scroll {height:100dvh;max-height:100dvh;overflow:hidden}
.pulse-wall .mesh-stage {transform-origin:center top}
#exit-wall {position:fixed;right:14px;top:14px;z-index:5;opacity:.55}
.pulse-search {outline:2px solid var(--accent);outline-offset:3px}
`;

export class Visual {
  constructor(host){
    this.host=host;
    this.pulses=[];
    this.session=new Map();
    this.batteries=new Map();
    this.live=true;
    this.motion=true;
  }
  stop(){
    clearInterval(this.demoTimer);
    this.audio?.close();
    this.audio=null;
    this.sound=false;
    this.pulses=[];
  }
  receive(packet){
    const host=this.host;
    if(host.replay||document.hidden||Boolean(host.demo)!==Boolean(packet.demo))return;
    const item=this.session.get(packet.id)||{rx:0,tx:0};
    item[packet.out?"tx":"rx"]++;
    item.last=packet.at;
    if(packet.ms!=null)item.ms=packet.ms;
    this.session.set(packet.id,item);
    if(host.tab!=="mesh")return;
    const node=[...host.meshGraph?.nodes.values()||[]].find(n=>n.device?.id===packet.id);
    const counter=host.shadowRoot.getElementById("pulse-live");
    if(counter&&host.diag.full.nodes.get(host.diag.selected)?.device?.id===packet.id)counter.textContent=this.counter(item);
    if(!node)return;
    if(this.sound&&this.audio?.state==="running"){
      const oscillator=this.audio.createOscillator(),gain=this.audio.createGain(),now=this.audio.currentTime;
      oscillator.frequency.value=packet.out?440:880;
      gain.gain.value=.025;gain.gain.exponentialRampToValueAtTime(.0001,now+.055);
      oscillator.connect(gain).connect(this.audio.destination);oscillator.start();oscillator.stop(now+.06);
    }
    if(!this.live||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    this.pulses.push({key:node.key,start:performance.now(),out:packet.out,duration:Math.min(2600,Math.max(500,(packet.ms??item.ms??400)+400))});
    this.pulses=this.pulses.slice(-48);
    if(this.pulses.length===1){cancelAnimationFrame(host.meshFrame);host.meshFrame=requestAnimationFrame(()=>host.drawMesh());}
  }
  counter(item){
    return tr("Seit Öffnen","Since opening")+" · ↑ "+(item?.tx||0)+" ↓ "+(item?.rx||0)+(item?.ms!=null?" · "+item.ms+" ms":"");
  }
  prepare(graph){
    const host=this.host;
    this.separate=[...graph.nodes.values()].filter(n=>transport(n.device));
    this.paths=new Map();
    this.forwarded=new Map();
    const lines=new Map();
    for(const edge of graph.lines)for(const d of edge.directions)lines.set(d.key,edge);
    for(const n of graph.nodes.values()){
      const path=host.diag.routes.paths.get(n.key)?.slice().sort((a,b)=>a.keys.length-b.keys.length)[0];
      const keys=path?.keys||[];
      let from=n.key;
      const steps=[];
      for(const to of keys){
        const edge=lines.get(from+">"+to);
        if(!edge)break;
        steps.push({edge,forward:edge.from===from});
        if(this.heat){
          const weight=n.device?.activity?.recent||0;
          edge.traffic=(edge.traffic||0)+weight;
          this.forwarded.set(to,(this.forwarded.get(to)||0)+weight);
        }
        from=to;
      }
      this.paths.set(n.key,steps);
    }
    if(host.replay)this.pulses=[];
    if(this.separate.length){
      graph.columns[0]=graph.columns[0].filter(n=>!transport(n.device));
      graph.separateKeys=new Set(this.separate.map(n=>n.key));
    }
  }
  draw(canvas){
    const graph=this.host.meshGraph;
    const ctx=canvas.getContext("2d"),now=performance.now();
    if(!ctx)return false;
    ctx.save();
    if(this.heat)for(const edge of graph.lines){
      if(!edge.traffic)continue;
      ctx.strokeStyle="#f1a13d";ctx.globalAlpha=Math.min(.48,.08*Math.log2(edge.traffic+1));
      ctx.lineWidth=Math.min(13,3+Math.log2(edge.traffic));ctx.beginPath();
      for(let i=0;i<=40;i++)ctx.lineTo(...edge.curve.point(i/40));
      ctx.stroke();
    }
    ctx.globalAlpha=1;
    this.pulses=this.pulses.filter(p=>this.live&&now-p.start<p.duration&&graph.nodes.has(p.key));
    for(const pulse of this.pulses){
      const steps=this.paths.get(pulse.key)||[];
      const progress=Math.max(0,(now-pulse.start)/pulse.duration);
      const position=(pulse.out?1-progress:progress)*steps.length;
      const index=Math.min(steps.length-1,Math.floor(position));
      const step=steps[index],node=graph.nodes.get(pulse.key);
      const [x,y]=step?step.edge.curve.point(step.forward?position-index:1-position+index):[node.x,node.y-39];
      ctx.shadowBlur=12;ctx.shadowColor=ctx.fillStyle=colors[Number(pulse.out)];
      ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="white";ctx.beginPath();ctx.arc(x,y,2,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
    return this.pulses.length>0;
  }
  menu(){
    const items=[["live","Live"],["heat",tr("Auslastung","Traffic")],["latency",tr("Reaktionszeit","Response time")],["sound",tr("Ton","Sound")],
      ["fit",tr("Einpassen","Fit")],["motion",tr("Bewegung","Motion")],["wall","Ambient"],["demo","Demo"],["report",tr("Bericht · anonym","Report · anonymous")],
      ["png","PNG · "+tr("anonym","anonymous")],["named","PNG · "+tr("mit Gerätenamen","with device names")]];
    const key='<div class="pulse-key"><span>'+tr("Meldung","Report")+'</span><span>'+tr("Befehl","Command")+'</span></div>';
    return key+'<div class="pulse-strip">'+items.map(([id,label])=>button(id,label,id==="demo"?this.host.demo:id==="fit"?this.fitted:this[id]===true)).join("")+'</div>';
  }
  tag(node){
    const d=node.device;
    const badges=[];
    if(this.update(d))badges.push("↑ FW");
    if(unstable(d)||noisy(d))badges.push("⚠");
    if(d?.battery!=null)badges.push(d.battery+"%");
    if(this.heat&&this.forwarded.get(node.key))badges.push("≈ "+this.forwarded.get(node.key));
    if(this.latency&&d?.activity?.ms!=null)badges.push(d.activity.ms+" ms");
    return badges.length?'<span class="pulse-tag">'+esc(badges.join(" · "))+'</span>':"";
  }
  state(id){
    if(this.host.replay||this.host.demo)return null;
    return this.host.ha?.()?.states?.[id];
  }
  update(d){
    return d?.entities?.find(e=>e.id.startsWith("update.")&&this.state(e.id)?.state==="on");
  }
  identify(d){
    return d?.entities?.find(e=>e.id.startsWith("button.")&&this.state(e.id)?.attributes?.device_class==="identify");
  }
  strip(){
    const host=this.host;
    if(this.wall)return '<button class="button" id="exit-wall" data-visual="wall">× Ambient</button>';
    let html=host.demo?button("demo",tr("Demo beenden","Exit demo")):"";
    if(this.heat)html+='<span class="metric" style="--metric:var(--warn)">'+tr("Geschätzte Weiterleitungen · 10 min","Estimated forwards · 10 min")+'</span>';
    if(this.latency)html+='<span class="metric" style="--metric:var(--good)">'+tr("HA-Befehl bis Statuswechsel · ms","HA command to state change · ms")+'</span>';
    const others=this.separate||[];
    if(others.length)html+='<b>Wi-Fi / LAN</b>'+others.map(n=>button("node:"+n.key,n.label)).join("");
    return html?'<div class="pulse-strip">'+html+'</div>':"";
  }

  details(node){
    const d=node.device,s=node.service,host=this.host;
    if(!d){
      const neighbors=[...host.diag.full.edges.values()].filter(e=>e.to===node.key).map(e=>host.diag.full.nodes.get(e.from)?.device).filter(Boolean);
      const network=s?.metadata?.xp||neighbors.find(n=>n.thread?.network_id)?.thread.network_id;
      const members=network?host.data.devices.filter(n=>!n.reserve&&n.thread?.network_id===network):[];
      const report=members.find(n=>n.diagnostics?.channel)?.diagnostics;
      return row(tr("Modell","Model"),[s?.metadata?.vn,s?.metadata?.mn].filter(Boolean).join(" ")||s?.name)+
        row(tr("Netzwerk","Network"),s?.metadata?.nn)+row("Host",s?.host)+row(tr("Kanal","Channel"),report?.channel)+
        row("PAN ID",report?.pan?.toString(16))+row("Leader",members.find(n=>n.thread.role===6&&n.thread.role_confirmed)?.name)+
        row("Router",members.filter(n=>n.thread.role_confirmed).map(n=>n.name).join(", ")||"—");
    }
    const attrs=d.diagnostics||{},a=d.activity||{};
    const update=this.update(d);
    let html='<div class="pulse-strip">'+(this.identify(d)?button("identify",tr("Identifizieren","Identify")):"")+
      (update?button("update",tr("Update verfügbar","Update available")):"")+'</div>';
    for(const [key,name] of Object.entries(counters()))if(attrs[key]!=null)html+=row(name,attrs[key]);
    if(attrs.systems?.length)html+=row(tr("Matter-Systeme","Matter systems"),attrs.systems.join(", "));
    if(attrs.transport)html+=row("Matter",attrs.transport);
    if(attrs.wifi_rssi!=null)html+=row("Wi-Fi",attrs.wifi_rssi+" dBm");
    if(attrs.channel||attrs.wifi_channel)html+=row(tr("Kanal","Channel"),attrs.channel||attrs.wifi_channel);
    if(attrs.pan!=null)html+=row("PAN ID",attrs.pan.toString(16).padStart(4,"0"));
    if(attrs.battery_type)html+=row(tr("Batterietyp","Battery type"),attrs.battery_type);
    html+='<h3>'+tr("HA-Aktivität","HA activity")+'</h3>'+row("1 min / 1 h",a.last?a.minute+" / "+count(a):"—")+
      row(tr("Letztes Ereignis","Last event"),a.last?when(a.last*1000):null)+row(tr("Reaktionszeit · letzte / Ø","Response · latest / mean"),a.ms!=null?a.ms+" / "+a.mean+" ms":"—");
    if(!host.replay)html+='<p id="pulse-live" class="pulse-live">'+esc(this.counter(this.session.get(d.id)))+'</p>';
    const history=trends(host.diag.archive,d.id,this.batteries.get(d.id));
    if(!host.replay){
      html+=chart(history.signal,"RSSI · dBm",-110,-30)+chart(history.battery,tr("Batterie · %","Battery · %"),0,100);
      if(d.battery!=null)html+=row(tr("Restlaufzeit · linear geschätzt","Estimated battery life · linear"),history.days==null?tr("Zu wenig Verlauf","Insufficient history"):"≈ "+history.days+" d");
    }
    const entities=(d.entities||[]).filter(e=>this.state(e.id));
    if(entities.length)html+='<details data-key="states"><summary>'+tr("Aktuelle Werte","Current values")+'</summary>'+entities.map(e=>{
      const state=this.state(e.id);
      return row(state.attributes.friendly_name||e.id,state.state+" "+(state.attributes.unit_of_measurement||"")+(state.last_changed?" · "+when(state.last_changed):""));
    }).join("")+'</details>';
    return html;
  }
  overview(devices){
    const host=this.host;
    const graph=topology(devices,true,host.data.discovery?.services||[]);
    const rows=[...graph.nodes.values()];
    const byId=new Map(rows.map(n=>[n.device?.id,n]));
    const strongest=d=>d.thread?.links?.find(l=>l.parent);
    const value=d=>strongest(d)?.last_rssi??strongest(d)?.rssi;
    const list=(name,body)=>'<details data-key="'+esc(name)+'"><summary>'+esc(name)+'</summary>'+(body||"—")+'</details>';
    const open=(d,label)=>'<div class="pulse-row">'+button("node:"+byId.get(d.id).key,d.name)+'<b>'+esc(label)+'</b></div>';
    const ranking=[...dependencies(graph).impact].map(([key,impact])=>[graph.nodes.get(key)?.label,[...impact.values()].filter(v=>v==="bad").length,impact.size]).filter(r=>r[0]&&r[2]).sort((a,b)=>b[1]-a[1]);
    const active=devices.filter(d=>count(d.activity)).sort((a,b)=>count(b.activity)-count(a.activity));
    const top=active.slice(0,10).map(d=>open(d,(noisy(d)?"⚠ ":"")+count(d.activity)+" / h")).join("");
    const updates=devices.filter(d=>this.update(d)||devices.some(other=>d.model&&d.model===other.model&&d.manufacturer===other.manufacturer&&other.firmware&&d.firmware&&other.firmware!==d.firmware));
    const children=devices.filter(d=>d.battery!=null).sort((a,b)=>(value(a)??1)-(value(b)??1));
    const weak=graph.lines.filter(e=>e.quality==="weak"&&graph.nodes.get(e.from).column&&graph.nodes.get(e.to).column);
    const sorted=devices.slice().sort((a,b)=>String(this.sort==="signal"?(value(a)??0):a[this.sort]||a.name).localeCompare(String(this.sort==="signal"?(value(b)??0):b[this.sort]||b.name),locale(),{numeric:true})*(this.desc?-1:1));
    if(this.sort==="signal")sorted.sort((a,b)=>((value(a)??1)-(value(b)??1))*(this.desc?-1:1));
    const grid='<div class="diag-table"><table><thead><tr>'+[["name",tr("Gerät","Device")],["area",tr("Raum","Room")],["signal","RSSI"],["firmware","Firmware"]].map(([key,title])=>'<th>'+button("sort:"+key,title+(this.sort===key?(this.desc?" ↓":" ↑"):""))+'</th>').join("")+'<th>Parent</th><th>'+tr("Rolle","Role")+'</th><th>HA / h</th></tr></thead><tbody>'+sorted.map(d=>'<tr><td>'+button("node:"+byId.get(d.id).key,d.name)+'</td>'+[d.area,value(d),d.firmware,d.thread?.parent,d.diagnostics?.transport||["—","—","Sleepy","End","REED","Router","Leader"][d.thread?.role],count(d.activity)].map(v=>'<td>'+esc(v)+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
    return list(tr("Geräteübersicht","Device overview"),grid)+
      list(tr("Router · ohne Ersatzweg / abhängig","Routers · no alternate path / dependent"),ranking.map(([name,lost,total])=>row(name,lost+" / "+total)).join(""))+list(tr("HA-Aktivität · Top 10","HA activity · Top 10"),top)+
      list(tr("Updates und abweichende Firmware","Updates and mixed firmware"),updates.map(d=>open(d,(this.update(d)?"↑ ":"")+(d.firmware||"—"))).join(""))+
      list(tr("Batteriegeräte und schwache Routerverbindungen","Battery devices and weak router links"),children.map(d=>open(d,(d.thread?.parent||"—")+" · "+(value(d)??"—")+" dBm")).join("")+weak.map(e=>row(graph.nodes.get(e.from).label+" ↔ "+graph.nodes.get(e.to).label,(e.last_rssi??e.rssi??"—")+" dBm")).join(""));
  }
  fit(){
    const root=this.host.shadowRoot,viewport=root.querySelector(".mesh-scroll"),stage=root.querySelector(".mesh-stage");
    if(!stage)return;
    stage.getAnimations().forEach(a=>a.cancel());
    stage.style.zoom=1;
    const scale=Math.min(1,viewport.clientWidth/stage.offsetWidth,(this.wall?innerHeight:viewport.clientHeight)/stage.offsetHeight);
    stage.style.zoom=scale;
    viewport.scrollTo(0,0);
    if(this.wall&&this.motion&&!matchMedia("(prefers-reduced-motion: reduce)").matches)
      stage.animate([{transform:"scale(1)"},{transform:"scale(1.055)"}],{duration:28000,direction:"alternate",iterations:Infinity,easing:"ease-in-out"});
  }
  export(kind){
    const graph=this.host.meshGraph;
    const labels=new Map([...graph.nodes.values()].map((n,i)=>[n.key,kind==="named"?n.label:tr("Gerät ","Device ")+(i+1)]));
    if(kind==="report"){
      const safe=v=>String(v||"—").replace(/[^\p{L}\p{N} ._+-]/gu," ");
      const lines=["# ThreadWatch "+safe(this.host.data.version),"","Health · "+(this.host.data.health?.score??"—")+"/100",""];
      for(const node of graph.nodes.values()){
        const d=node.device;
        lines.push("- "+labels.get(node.key)+" · "+[d?.manufacturer,d?.model,d?.firmware,d?.status,d?.thread?.role].map(safe).join(" · "));
      }
      lines.push("","## Mesh","");
      for(const edge of graph.lines)lines.push("- "+labels.get(edge.from)+" → "+labels.get(edge.to)+" · "+edge.kind+" · "+(edge.last_rssi??edge.rssi??"—")+" dBm · "+edge.quality);
      download("threadwatch.md",new Blob([lines.join("\n")],{type:"text/markdown"}));
      return;
    }
    const source=this.host.shadowRoot.querySelector(".mesh-stage canvas");
    if(!source)return;
    const canvas=document.createElement("canvas");
    const scale=Math.min(2,15000/graph.height,15000/graph.width,Math.sqrt(24000000/(graph.height*graph.width)));
    canvas.width=graph.width*scale;canvas.height=graph.height*scale;
    const ctx=canvas.getContext("2d");ctx.scale(scale,scale);
    ctx.fillStyle=getComputedStyle(source).getPropertyValue("--panel");ctx.fillRect(0,0,graph.width,graph.height);
    ctx.drawImage(source,0,0,graph.width,graph.height);
    ctx.font="600 15px system-ui";ctx.textAlign="center";
    for(const n of graph.nodes.values()){
      ctx.fillStyle="#223546";ctx.beginPath();ctx.roundRect(n.x-122,n.y-30,244,60,14);ctx.fill();
      ctx.fillStyle="#fff";ctx.fillText(labels.get(n.key),n.x,n.y-3,220);
      ctx.fillStyle="#9fddce";ctx.fillText(["Matter","Router","Border Router"][n.column],n.x,n.y+17);
    }
    canvas.toBlob(blob=>download("threadwatch.png",blob));
  }
  async action(key,el){
    const host=this.host;
    const menu=host.shadowRoot.getElementById("map-options");
    if(menu?.matches(":popover-open"))menu.hidePopover();
    if(key.startsWith("node:")){
      host.diag.selected=key.slice(5);host.diag.link=null;host.tab="mesh";host.filter="";host.status="all";host.diag.group="";host.diag.mode="network";
      host.render();this.center(host.diag.selected);return;
    }
    if(key.startsWith("sort:")){
      this.desc=this.sort===key.slice(5)&&!this.desc;this.sort=key.slice(5);host.render(true);return;
    }
    if(["png","named","report"].includes(key)){this.export(key);return;}
    if(key==="identify"||key==="update"){
      const d=host.diag.full.nodes.get(host.diag.selected)?.device;
      const entity=key==="identify"?this.identify(d):this.update(d);
      if(!entity)return;
      if(key==="update"){
        host.dispatchEvent(new CustomEvent("hass-more-info",{detail:{entityId:entity.id},bubbles:true,composed:true}));return;
      }
      el.disabled=true;
      try{await host.ha().callService("button","press",{entity_id:entity.id});el.textContent="✓";}
      catch{el.textContent=tr("Fehlgeschlagen","Failed");}
      finally{el.disabled=false;}
      return;
    }
    if(key==="fit"){this.fitted=!this.fitted;host.render();return;}
    if(key==="demo"){
      if(host.frames)host.exitTimeline();
      host.diag.selected=host.diag.link=host.diag.failed=null;
      host.diag.group="";host.filter="";host.status="all";host.panel=null;
      this.pulses=[];this.session.clear();clearInterval(this.demoTimer);
      host.demo=!host.demo;host.snapshotSignature=null;
      host.snapshot=host.demo?sample():host.live;
      if(host.demo)this.demoTimer=setInterval(()=>this.receive({demo:true,id:"demo"+Math.floor(Math.random()*6),out:Math.random()>.5,at:Date.now()/1000}),1700);
      return;
    }
    if(key==="sound"&&!this.sound){
      this.audio??=new AudioContext();await this.audio.resume();
    }
    if(["live","heat","latency","motion","sound","wall"].includes(key))this[key]=!this[key];
    if(!this.live)this.pulses=[];
    if(this.wall){host.diag.selected=host.diag.link=null;host.panel=null;host.reserveOpen=false;}
    host.render();
  }
  center(key){
    const el=[...this.host.shadowRoot.querySelectorAll("[data-mesh-node]")].find(n=>n.dataset.meshNode===key);
    el?.scrollIntoView({block:"center",inline:"center",behavior:"smooth"});
  }
  bindStage(stage,root){
    const host=this.host;
    stage.querySelector("canvas").ondblclick=()=>this.fit();
    stage.querySelectorAll(".pulse-zone").forEach(z=>z.remove());
    if(host.diag.arrange==="area")host.meshGraph.sections.forEach((s,i)=>{
      const zone=document.createElement("div");
      zone.className="pulse-zone";
      zone.style.cssText="top:"+s.top+"px;height:"+((host.meshGraph.sections[i+1]?.top||host.meshGraph.height)-s.top-4)+"px;--zone:hsl("+(165+i*63)%360+" 55% 60%)";
      stage.prepend(zone);
    });
    for(const el of stage.querySelectorAll("[data-mesh-node]")){
      const node=host.meshGraph.nodes.get(el.dataset.meshNode),ms=node.device?.activity?.ms;
      if(this.latency&&ms!=null)el.style.boxShadow="0 0 0 3px var(--"+(ms<250?"good":ms<900?"warn":"bad")+")";
      if(host.filter&&node.label.toLowerCase().includes(host.filter.toLowerCase()))el.classList.add("pulse-search");
    }
    const search=root.getElementById("filter");
    if(search)search.onkeydown=e=>{
      if(e.key!=="Enter"||!search.value)return;
      const text=search.value.toLowerCase();
      const node=[...host.meshGraph.nodes.values()].find(n=>[n.label,n.device?.area].some(v=>v?.toLowerCase().includes(text)));
      if(node){host.diag.selected=node.key;host.diag.link=null;host.render();this.center(node.key);}
    };
    if(this.wall||this.fitted)this.fit();
  }
  bind(root){
    const host=this.host;
    for(const el of root.querySelectorAll("[data-visual]"))el.onclick=()=>this.action(el.dataset.visual,el);
    if(host.tab!=="mesh")return;
    if(host.demo){
      for(const id of ["refresh","reserve-tile","time-toggle"])if(root.getElementById(id))root.getElementById(id).disabled=true;
    }
    const stage=root.querySelector(".mesh-stage");
    if(stage)this.bindStage(stage,root);
    const selected=host.diag.full?.nodes.get(host.diag.selected)?.device;
    if(selected&&selected.battery!=null&&!host.demo&&!host.replay&&!this.batteries.has(selected.id)){
      this.batteries.set(selected.id,[]);
      recorderBattery(host.ha?.(),selected).then(values=>{
        this.batteries.set(selected.id,values);
        if(values.length&&host.diag.selected&&host.isConnected)host.render(true);
      });
    }
    if(host.diag.selected&&!host.replay&&!host.demo&&!host.diag.archive&&!this.loading&&host.statisticsRequest){
      this.loading=true;
      host.statisticsRequest?.().then(archive=>{
        host.diag.archive=archive;
        if(host.diag.selected&&host.isConnected)host.render(true);
      }).catch(()=>{}).finally(()=>{this.loading=false;});
    }
  }
}
