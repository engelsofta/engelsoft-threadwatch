import {tr} from "./i18n.js?v=0.1.55";

const hour=3600000;
export function signalTrend(points,now){
  const current=points.at(-1);
  if(!current||now-current.time>15*60000)return null;
  const before=points.filter(p=>Math.abs(p.time-current.time+hour)<=10*60000);
  if(!before.length)return null;
  const closest=before.reduce((a,b)=>Math.abs(a.time-current.time+hour)<Math.abs(b.time-current.time+hour)?a:b);
  return current.value-closest.value;
}

// Local advisory findings only. They do not change the Health Score.
export function insights(data,now=Date.now()){
  const devices=new Map((data.devices||[]).filter(d=>!d.reserve).map(d=>[d.id,d]));
  const findings=[],parents=new Map(),events=new Map(),cluster=new Set();
  const add=(code,subject,title,detail,level="warning")=>findings.push({code,level,subject,title,detail});
  for(const event of data.events||[]){
    const age=now-Date.parse(event.time);
    if(!(age>=0&&age<=24*hour)||!devices.has(event.device_id))continue;
    if(!events.has(event.device_id))events.set(event.device_id,[]);
    events.get(event.device_id).push(event);
  }
  for(const d of devices.values()){
    const list=events.get(d.id)||[];
    if(d.battery!=null&&d.activity?.rx>=120)add("talkative",d.name,tr("Häufige Meldungen","Frequent reports"),d.activity.rx+tr(" HA-Statusmeldungen in 1 h"," HA state events in 1 h"));
    const c=d.diagnostics;
    if(c?.attach>=5||c?.detached>=3)add("attachment",d.name,tr("Thread-Zähler auffällig","Elevated Thread counters"),
      tr("Anmeldeversuche","Attach attempts")+" "+(c.attach??"—")+" · "+tr("Abmeldungen","Detachments")+" "+(c.detached??"—"));
    const restarts=list.filter(e=>e.kind==="counter"&&e.detail.startsWith("reboots")).length;
    if(restarts>=3)add("restart",d.name,tr("Wiederholte Neustarts","Repeated restarts"),restarts+" / 24 h");
    const losses=list.filter(e=>e.kind==="availability"&&e.detail?.endsWith("offline"));
    const moves=list.filter(e=>e.kind==="hop_change"&&now-Date.parse(e.time)<=hour);
    if(losses.some(e=>now-Date.parse(e.time)<=120000))cluster.add(d.id);
    const stable=d.status==="online"&&now-Date.parse(d.online_since)>=2*hour;
    if(losses.length>=3)add("unstable",d.name,stable?tr("Wieder stabil","Stable again"):tr("Wiederholte Ausfälle","Repeated outages"),
      losses.length+tr(" Ausfälle in 24 h"," outages in 24 h")+(stable?tr(" · seit mindestens 2 h online"," · online for at least 2 h"):""),stable?"info":"warning");
    if(moves.length>=4)add("hops",d.name,tr("Häufige Routerwechsel","Frequent route changes"),moves.length+tr(" Parent-/Next-Hop-Wechsel in 1 h"," parent/next-hop changes in 1 h"));
    const t=d.thread;
    if(!t?.read_at||t.unconfirmed||d.status==="offline")continue;
    if(t.parent_router!=null&&t.mesh_scope){
      const key=t.mesh_scope+":"+t.parent_router;
      const group=parents.get(key)||{label:t.parent,count:0};
      group.count++;parents.set(key,group);
    }
  }
  for(const group of parents.values())if(group.count>=6)add("shared",group.label,tr("Gemeinsamer Parent","Shared parent"),group.count+tr(" Endgeräte melden denselben Parent. Das ist kein Nachweis einer Überlastung."," end devices report the same parent. This does not establish overload."));
  if(cluster.size>=2)add("cluster",[...cluster].map(id=>devices.get(id).name).join(", "),tr("Zeitgleiche Ausfälle","Concurrent outages"),tr("Mehrere Geräte gingen innerhalb der letzten zwei Minuten offline. Gemeinsame Ursache möglich.","Several devices went offline in the last two minutes. They may share a cause."));
  return findings;
}
