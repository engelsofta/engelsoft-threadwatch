import {signalTrend} from "./insights.js?v=0.1.55";
import {tr, locale} from "./i18n.js?v=0.1.55";
import {bestPath} from "./mesh.js?v=0.1.55";
const esc=value=>String(value??"—").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const finite=value=>Number.isFinite(value)&&value>=-128&&value<=0;
const rssi=link=>link?.last_rssi??link?.rssi;
const peerKey=(thread,link)=>{
  const address=thread?.router_radios?.[String(link?.router)];
  return thread?.network_id&&address?thread.network_id+":"+address:null;
};
const statusLabel=status=>({online:tr("Verfügbar","Available"),offline:tr("Nicht verfügbar","Unavailable"),partial:tr("Teilweise verfügbar","Partially available"),unknown:tr("Unbekannt","Unknown")}[status]||tr("Nicht gemessen","Not measured"));
const tone=value=>!finite(value)?"muted":value<=-90?"bad":value<=-85?"warn":"good";
const timeLabel=(value,includeDate=false)=>new Date(value).toLocaleString(locale(),includeDate?{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}:{hour:"2-digit",minute:"2-digit"});
const dateLabel=value=>new Date(value).toLocaleString(locale(),{dateStyle:"short",timeStyle:"short"});

// A border router may not provide its own report. Use only a neighbor
// measurement actually read on a reporting Matter device, not a path estimate.
export function radioSource(node, graph){
  const device=node.device, thread=device?.thread;
  const parent=thread?.links?.find(l=>l.parent);
  if(parent)return {device,link:parent,key:peerKey(thread,parent),mode:"parent",label:thread.parent||parent.name||"Parent"};
  const own=(thread?.links||[]).filter(l=>finite(rssi(l))).sort((a,b)=>Number(Boolean(peerKey(thread,b)))-Number(Boolean(peerKey(thread,a)))||rssi(b)-rssi(a));
  if(own.length)return {device,link:own[0],key:peerKey(thread,own[0]),mode:"peer",label:own[0].name||tr("Funknachbar","Radio neighbor")};
  if(node.column===2||node.column===1){
    const candidates=[];
    for(const edge of graph.edges.values()){
      if(edge.to!==node.key)continue;
      const reporter=graph.nodes.get(edge.from)?.device;
      const report=reporter?.thread;
      const id=edge.router??edge.to_router;
      const link=report?.links?.find(l=>id!=null&&l.router===id&&finite(rssi(l)));
      if(link)candidates.push({device:reporter,link,key:peerKey(report,link),mode:"incoming",label:reporter.name});
    }
    candidates.sort((a,b)=>Number(Boolean(a.device.thread.unconfirmed))-Number(Boolean(b.device.thread.unconfirmed))||rssi(b.link)-rssi(a.link));
    if(candidates.length)return candidates[0];
  }
  return null;
}

export function radioSeries(history,source,now=Date.now()){
  if(!source)return [];
  const {device,key,mode}=source;
  const observed=new Map();
  for(const sample of history||[]){
    const entry=sample.devices?.[device.id];
    if(!Array.isArray(entry))continue;
    const value=mode==="parent"?entry[1]:key?entry[2]?.peers?.[key]:null;
    const time=Date.parse(entry[2]?.time||sample.time);
    if(finite(value)&&Number.isFinite(time)&&time>=now-86400000&&time<=now)
      observed.set(time,value);
  }
  return [...observed].sort((a,b)=>a[0]-b[0]).map(([time,value])=>({time,value}));
}

function chart(points){
  if(!points.length)return '<div class="hover-no-data"><ha-icon icon="mdi:chart-line-variant"></ha-icon>'+tr("Noch keine bestätigten Verlaufsmessungen.","No confirmed history readings yet.")+'</div>';
  const last=points.at(-1),first=points[0],values=points.map(p=>p.value);
  const low=Math.min(...values),high=Math.max(...values);
  const min=Math.min(-100,Math.floor((low-4)/10)*10),max=Math.max(-60,Math.ceil((high+4)/10)*10);
  const start=Math.min(first.time,last.time-15*60000),end=last.time;
  const x=t=>42+260*(t-start)/(end-start);
  const y=v=>9+88*(max-v)/(max-min);
  let path="";
  points.forEach((p,i)=>{
    const gap=i===0||p.time-points[i-1].time>10*60000;
    path+=(gap?"M":"L")+x(p.time).toFixed(2)+" "+y(p.value).toFixed(2)+" ";
  });
  const ticks=[max,Math.round((max+min)/2),min];
  const guides=ticks.map(v=>'<line x1="42" x2="302" y1="'+y(v)+'" y2="'+y(v)+'"/><text x="34" y="'+(y(v)+3)+'" text-anchor="end">'+v+'</text>').join("");
  const dots=points.map((p,i)=>'<circle cx="'+x(p.time).toFixed(2)+'" cy="'+y(p.value).toFixed(2)+'" fill="var(--'+tone(p.value)+')" r="'+(i===points.length-1?3:points.length>80 ? 0.85 : 1.2)+'"/>').join("");
  const includeDate=new Date(start).toDateString()!==new Date(end).toDateString();
  const title=tr("RSSI-Verlauf in dBm","RSSI history in dBm");
  const bands=[["good",max,-85,tr("Gut","Good")],["warn",-85,-90,tr("Mittel","Moderate")],["bad",-90,min,tr("Schwach","Weak")]];
  const stops=bands.map(([color,top,bottom])=>[top,bottom].map(v=>'<stop offset="'+((max-v)/(max-min))+'" stop-color="var(--'+color+')"/>').join("")).join("");
  const zones=bands.map(([color,top,bottom])=>'<rect x="42" width="260" y="'+y(top)+'" height="'+(y(bottom)-y(top))+'" fill="var(--'+color+')" opacity=".055"/>').join("");
  const legend=bands.map(([color,,,label])=>'<span style="--key:var(--'+color+')">'+label+'</span>').join("");
  const stat=v=>'<b style="color:var(--'+tone(v)+')">'+v+'</b>';
  const average=Math.round(values.reduce((a,b)=>a+b,0)/values.length);
  return '<div class="signal-key">'+legend+'</div>'+
    '<svg class="hover-chart" style="color:var(--signal)" viewBox="0 0 310 120" role="img" aria-label="'+esc(title)+'">'+
    '<defs><linearGradient id="signal-bands" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="9" y2="97">'+stops+'</linearGradient></defs>'+
    zones+'<g class="chart-guides">'+guides+'</g>'+
    [-85,-90].map(v=>'<line class="weak-guide" style="stroke:var(--'+tone(v)+')" x1="42" x2="302" y1="'+y(v)+'" y2="'+y(v)+'"/>').join("")+
    '<path class="rssi-path" d="'+path+'"/><g class="rssi-points">'+dots+'</g>'+
    '<circle cx="302" cy="'+y(last.value)+'" r="6" fill="var(--'+tone(last.value)+')" opacity=".18"/>'+
    '<g class="chart-times"><text x="42" y="115">'+esc(timeLabel(start,includeDate))+'</text><text x="302" y="115" text-anchor="end">'+esc(timeLabel(end,includeDate))+'</text></g></svg>'+
    '<div class="hover-stats"><span>Min. '+stat(low)+'</span><span>Ø '+stat(average)+'</span><span>Max. '+stat(high)+'</span><span>'+points.length+' '+tr("Messw.","readings")+'</span></div>';
}

function deviceSummary(data,id){
  if(!id)return "";
  const start=(data.at??Date.now())-86400000;
  const states=(data.history||[]).filter(s=>Date.parse(s.time)>=start).map(s=>s.devices?.[id]?.[0]).filter(v=>v&&v!=="unknown");
  const events=(data.events||[]).filter(e=>e.device_id===id&&Date.parse(e.time)>=start);
  const availability=states.length?Math.round(100*states.filter(v=>v==="online").length/states.length)+" %":"–";
  const lost=events.filter(e=>e.kind==="availability"&&e.detail?.endsWith("offline")).length;
  const moves=events.filter(e=>e.kind==="hop_change").length;
  return '<div class="hover-summary"><span><b>'+availability+'</b>'+tr("Verfügbar","Available")+'</span><span><b>'+lost+'</b>'+tr("Ausfälle","Dropouts")+'</span><span><b>'+moves+'</b>'+tr("Hop-Wechsel","Hop changes")+'</span></div>';
}

export function activityLabel(activity){
  const labels={
    exchange:tr("Rückverkehr beobachtet","Return traffic observed"),
    incoming:tr("Eingang beobachtet","Inbound traffic"),
    sent:tr("Ausgang beobachtet","Outbound traffic"),
    quiet:tr("Mehrfach ohne Antwort","Repeatedly unanswered"),
    idle:tr("Kein Verkehr beobachtet","No traffic observed"),
    unmapped:tr("MAC nicht zugeordnet","MAC not mapped"),
    no_targets:tr("Keine Thread-Adressen","No Thread addresses"),
    permission:tr("Kein Zugriff auf Paketheader","Packet headers inaccessible"),
    unsupported:tr("Paketbeobachtung nicht verf\u00fcgbar","Packet monitoring unavailable")
  };
  return labels[activity?.state]||"";
}

function activityDetails(a){
  const label=activityLabel(a);
  if(!label)return "";
  const row=(name,value)=>'<div class="hover-relation"><span>'+name+'</span><b>'+esc(value)+'</b></div>';
  return '<div class="hover-section"><div class="hover-kind">'+tr("Matter-Verkehr","Matter traffic")+' · 10 min</div><strong>'+esc(label)+'</strong>'+
    (a.tx==null?"":row(tr("Sendevorg\u00e4nge","Outbound exchanges"),a.tx)+
    row(tr("Pakete empfangen","Packets received"),a.rx)+
    row(tr("R\u00fcckverkehr binnen 30 s","Return traffic within 30 s"),a.replies)+
    row(tr("Davon anderer R\u00fcckweg","Via another router"),a.other)+
    (a.via?row(tr("Letzter R\u00fcckweg","Last return path"),a.via):"")+
    (a.last?row(tr("Letzter Rückverkehr","Last return traffic"),dateLabel(a.last*1000)):"")+
    '<small>'+tr("Passive Beobachtung. Keine Aussage über die Matter-Sitzung.","Passive observation. Does not verify Matter session health.")+'</small>')+'</div>';
}

function borderHover(node,graph){
  const service=node.service;
  const network=node.network||tr("Thread-Netz unbekannt","Unknown Thread network");
  const count=[...graph.edges.values()].filter(e=>e.to===node.key&&e.kind==="parent").length;
  const row=(name,value)=>value?'<div class="hover-section"><div class="hover-kind">'+name+'</div><div class="hover-address">'+esc(value)+'</div></div>':"";
  return '<div class="hover-head"><div><div class="hover-kind">'+esc(network)+'</div><strong>'+esc(node.label)+'</strong></div></div>'+
    activityDetails(service?.activity)+row("Extended PAN ID",service?.metadata?.xp||node.device?.thread?.network_id)+row("Host",node.host)+
    row(tr("IP-Adressen","IP addresses"),service?.addresses?.join(" · ")||tr("Keine Adresse aufgelöst","No address resolved"))+
    '<div class="hover-relation"><span>'+tr("Direkte Endgeräte","Direct end devices")+'</span><b>'+count+'</b></div>';
}

export function confirmedLeader(device){
  const t=device?.thread;
  return !device?.reserve&&["online","partial"].includes(device?.status)&&
    t?.role===6&&t.role_confirmed&&!t.unconfirmed&&!!t.read_at;
}

export function leaderLabel(member){
  const text={
    good:tr("Gute Routeranbindung","Good router link"),
    warn:tr("Eingeschränkte Routeranbindung","Limited router link"),
    bad:tr("Anhaltend schwache Routeranbindung","Persistently weak router link")
  }[member?.tone]||tr("Keine aktuelle Routermessung","No current router reading");
  return text+(Number.isFinite(member?.best)?" · "+member.best+" dBm":"");
}

export function deviceHover(node,graph,data){
  const device=node.device,thread=device?.thread;
  if(node.column===2)return borderHover(node,graph);
  const source=radioSource(node,graph),report=source?.device?.thread;
  const value=rssi(source?.link),confirmed=Boolean(report?.read_at&&!report.unconfirmed&&!source?.link?.unconfirmed);
  const points=radioSeries(data.history,source,data.at??Date.now());
  const now=data.at??Date.now();
  const delta=confirmed?signalTrend(points,now):null;
  const lastMove=(data.events||[]).filter(e=>e.device_id===device?.id&&e.kind==="hop_change").at(-1);
  const duration=Math.floor((now-Date.parse(device?.online_since))/60000);
  const fact=(label,value)=>'<div class="hover-relation"><span>'+label+'</span><b>'+esc(value)+'</b></div>';
  const level=device?.battery;
  const battery=Number.isFinite(level)&&level>=0&&level<=100?
    '<span class="phone-battery" role="img" aria-label="'+tr("Batterie","Battery")+' '+level+' %" style="--charge:var(--'+(level<=20?"bad":level<=35?"warn":"good")+')">'+
    level+' %<i aria-hidden="true"><span style="width:'+level+'%"></span></i></span>':"";
  const membership=(data.partitions||[]).flatMap(n=>n.groups).find(g=>g.members.some(m=>m.id===device?.id));
  const leader=membership?.members.find(m=>m.id===device?.id&&m.leader)||(confirmedLeader(device)?{}:null);
  const moves=(data.events||[]).filter(e=>e.kind==="partition_change"&&e.device_id===device?.id&&
    Date.parse(e.time)>=now-86400000&&Date.parse(e.time)<=now);
  const leaderInfo=leader?
    '<div style="color:var(--'+(leader.tone||"muted")+')">'+
    fact(tr("Leader","Leader"),leaderLabel(leader))+'</div>'+
    fact(tr("Leader-Wechsel · 1 h","Leader changes · 1 h"),leader.changes??"\u2014"):"";
  const partitionInfo=thread?.mesh_scope||moves.length||leader?
    '<div class="hover-section"><div class="hover-kind">Thread · Partition</div>'+
    (thread?.mesh_scope?fact(membership?tr("Bestätigt","Confirmed"):tr("Zuletzt bekannt","Last known"),
      (membership?.id||thread.mesh_scope.split("/")[1])+(leader?" · Leader":"")):"")+
    leaderInfo+fact(tr("Erfasste Wechsel · 24 h","Recorded changes · 24 h"),moves.length)+
    moves.slice(-3).reverse().map(e=>fact(dateLabel(e.time),e.detail.replace(/^Partition /,""))).join("")+'</div>':"";
  const facts=
    (duration>=0?fact(tr("Durchgehend online beobachtet","Observed online"),Math.floor(duration/60)+" h "+duration%60+" min"):"")+
    (lastMove?fact(tr("Letzter Routerwechsel","Last route change"),dateLabel(lastMove.time)):"")+
    (delta!=null?fact(tr("Signaltrend · 1 h","Signal trend · 1 h"),(delta>0?"+":"")+delta+" dB"):"");
  const type=node.column===2?"Border Router":node.column===1?"Thread Router":tr("Matter-Gerät","Matter device");
  const status=device?statusLabel(device.status):node.discoveryOnly?tr("Per mDNS entdeckt","Discovered via mDNS"):tr("Gemeldeter Router","Reported router");
  const statusTone=device?.status==="online"?"good":device?.status==="offline"?"bad":device?.status==="partial"?"warn":"muted";
  const relation=source?.mode==="parent"?"Parent":source?.mode==="incoming"?tr("Empfang gemeldet von","Reception reported by"):tr("Gemessener Funknachbar","Measured radio neighbor");
  const lqiTone=confirmed?({1:"bad",2:"warn",3:"good"}[source?.link?.lqi]||"muted"):"muted";
  const readings=source?'<div class="hover-readings"><div><span>RSSI</span><strong style="color:var(--'+(confirmed?tone(value):"muted")+')">'+(finite(value)?esc(value):"—")+' <small>dBm</small></strong></div><div style="--level:var(--'+lqiTone+')"><span>LQI</span><strong style="color:var(--level)">'+esc(source.link.lqi??"—")+'</strong><div class="hover-lqi">'+[1,2,3].map(n=>'<i class="'+(Number(source.link.lqi)>=n?"on":"")+'"></i>').join("")+'</div></div></div>'+
    '<div class="hover-relation"><span>'+relation+'</span><b>'+esc(source.label)+'</b></div>'+
    '<div class="hover-measurement">'+(confirmed?tr("Bestätigte Messung","Confirmed reading"):tr("Zuletzt bekannt / unbestätigt","Last known / unconfirmed"))+(report?.read_at?" · "+esc(dateLabel(report.read_at)):"")+'</div>':'<div class="hover-no-data">'+tr("Keine eigenen oder zuordenbaren Funkmessungen.","No direct or attributable radio measurements.")+'</div>';
  const path=thread?bestPath(thread):null;
  const pathLabel=path?({good:tr("Gut","Good"),medium:tr("Mittel","Moderate"),weak:tr("Schwach","Weak"),unknown:tr("Nicht bestätigt","Unconfirmed")}[path.quality]):null;
  const pathTone=path?({good:"good",medium:"warn",weak:"bad",unknown:"muted"}[path.quality]):"muted";
  const children=[...graph.edges.values()].filter(e=>e.to===node.key&&e.kind==="parent");
  const direct=children.length;
  const routerState=node.dual?'<div class="hover-relation"><span>'+tr("Routerrolle","Router role")+'</span><b style="color:var(--'+node.radioTone+')">'+(node.radioStatus?esc(node.radioStatus):tr("Unbekannt","Unknown"))+'</b></div><div class="hover-measurement">'+esc(node.radioReason)+'</div>':"";
  const extra=node.column>0?'<div class="hover-relation"><span>'+tr("Direkte Endgeräte","Direct end devices")+'</span><b>'+direct+'</b></div>':"";
  const pathRow=path?'<div class="hover-relation"><span>'+tr("Pfad zum Border Router","Path to border router")+'</span><b style="color:var(--'+pathTone+')">'+pathLabel+'</b></div>':"";
  const detail=[device?.area,device?.floor,device?.model&&device.model!==node.label?device.model:null,node.network,node.host].filter(Boolean).map(esc).join(" · ");
  return '<div class="hover-head"><div><div class="hover-kind device-kind">'+type+battery+'</div><strong>'+esc(node.label)+'</strong>'+(detail?'<div class="hover-detail">'+detail+'</div>':'')+'</div></div>'+
    '<div class="hover-status" style="color:var(--'+statusTone+')"><i style="background:var(--'+statusTone+')"></i>'+esc(status)+'</div>'+readings+pathRow+routerState+extra+partitionInfo+(facts?'<div class="hover-facts">'+facts+'</div>':"")+
    '<div class="hover-section"><div class="hover-chart-head"><b>'+tr("RSSI-Verlauf","RSSI history")+'</b><span>≤ 24 h · dBm</span></div>'+deviceSummary(data,device?.id)+'<div style="--signal:var(--'+(confirmed?tone(value):'muted')+')">'+chart(points)+'</div>'+'</div>';
}
