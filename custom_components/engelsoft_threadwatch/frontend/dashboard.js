import {Visual,visualStyles} from "./visual.js?v=0.1.55";
import {Diagnostics,evidence,styles as diagnosticStyles} from "./diagnostics.js?v=0.1.55";
import {insights} from "./insights.js?v=0.1.55";
import {deviceHover, activityLabel, leaderLabel, confirmedLeader} from "./device-hover.js?v=0.1.55";
import {tr, locale, setLanguage, diagnosticText} from "./i18n.js?v=0.1.55";
/** ThreadWatch shared UI -- local data only, no CDN. */
import {bestPath, connectionChanges, drawTopology, focusPath, linkAt, reportedConnections, routerState, topology} from "./mesh.js?v=0.1.55";
const esc = value => String(value ?? "–").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const stamp = value => value ? new Date(value).toLocaleString(locale(), {dateStyle:"short", timeStyle:"medium"}) : "–";
const val = value => value === null || value === undefined ? "–" : esc(value);
const signal = ({lqi, rssi}) => [lqi == null ? "" : "LQI " + esc(lqi), rssi == null ? "" : esc(rssi) + " dBm"].filter(Boolean).join(" · ") || tr("Keine Messwerte","No measurements");
function pathStatus(thread){
  if(!thread)return null;
  const {quality,alternative}=bestPath(thread);
  const label={good:tr("Gut","Good"),medium:tr("Mittel","Moderate"),weak:tr("Schwach","Weak"),unknown:tr("Offen","Open")}[quality];
  const tone={good:"good",medium:"warn",weak:"bad",unknown:"neutral"}[quality];
  const description=quality==="unknown"?tr("Kein aktuell bewertbarer Gesamtpfad","No currently assessable end-to-end path"):
    tr("Bester bestätigter Pfad: ","Best confirmed path: ")+label+(alternative?tr(" · Schwache Alternativstrecke"," · Weak alternative link"):"");
  return {tone,label,description,alternative};
}
const labels = () => ({reserve:tr("Reservegerät","Reserve device"),online:tr("Verfügbar","Available"),offline:tr("Nicht verfügbar","Unavailable"),partial:tr("Teilweise verfügbar","Partially available"),unknown:tr("Unbekannt","Unknown"),ready:tr("Aktiv","Active"),starting:tr("Startet","Starting"),error:tr("Fehler","Error"),alert:tr("Störung","Issue"),warning:tr("Hinweis","Warning"),info:"Info"});
const txt = value => esc(labels()[value] ?? value);
const tag = value => '<span class="tag '+(['online','connected','ready','ok','measured'].includes(value)?'good':['offline','alert','no_route','error','unreachable','unauthorized'].includes(value)?'bad':['partial','warning','stale'].includes(value)?'warn':'neutral')+'">'+txt(value)+'</span>';
const empty = text => '<div class="empty">'+esc(text)+'</div>';
const table = (heads, rows, sort) => '<div class="table-wrap"><table><thead><tr>'+heads.map((h,i)=>{
  if(!sort)return '<th>'+esc(h)+'</th>';
  const direction=sort.column===i?(sort.desc?"descending":"ascending"):"none";
  return '<th scope="col" aria-sort="'+direction+'"><button type="button" data-sort="'+i+'" aria-label="'+esc(tr("Sortieren nach ","Sort by ")+h)+'">'+esc(h)+'<span aria-hidden="true">'+(direction==="none"?"↕":sort.desc?"↓":"↑")+'</span></button></th>';
}).join('')+'</tr></thead><tbody>'+rows.map(cells=>'<tr>'+cells.map((c,i)=>'<td data-label="'+esc(heads[i])+'">'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
// Keep existing DOM and canvas during data-driven updates. Mesh nodes have
// stable keys, so an inserted device does not recreate its neighbors.
function patchChildren(target, next){
  const keyed=new Map([...target.children].filter(n=>n.hasAttribute("data-mesh-node"))
    .map(n=>[n.getAttribute("data-mesh-node"),n]));
  let cursor=target.firstChild;
  for(const incoming of [...next.childNodes]){
    const key=incoming.nodeType===1?incoming.getAttribute("data-mesh-node"):null;
    let node=key!==null?keyed.get(key):cursor;
    const matches=node&&node.nodeType===incoming.nodeType&&node.nodeName===incoming.nodeName&&
      (key!==null||node.nodeType!==1||!node.hasAttribute("data-mesh-node"));
    if(!matches){
      target.insertBefore(incoming.cloneNode(true),cursor);
      continue;
    }
    if(node!==cursor)target.insertBefore(node,cursor);
    if(node.nodeType===1){
      for(const attr of [...node.attributes]){
        if(node.nodeName==="CANVAS"&&["width","height"].includes(attr.name))continue;
        if(!incoming.hasAttribute(attr.name))node.removeAttribute(attr.name);
      }
      for(const attr of [...incoming.attributes]){
        if(node.getAttribute(attr.name)!==attr.value)node.setAttribute(attr.name,attr.value);
      }
      patchChildren(node,incoming);
    }else if(node.nodeValue!==incoming.nodeValue)node.nodeValue=incoming.nodeValue;
    cursor=node.nextSibling;
  }
  while(cursor){const following=cursor.nextSibling;cursor.remove();cursor=following;}
}
const styles = `
:host{display:block;color:var(--primary-text-color,#e4edf7);font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;--bg:var(--primary-background-color,#101925);--panel:var(--card-background-color,#182433);--border:var(--divider-color,#293b4e);--muted:var(--secondary-text-color,#9baec2);--accent:#37b9ae;--bad:#ed7d83;--warn:#dfa958;--good:#54c9a8}
*{box-sizing:border-box}button,input,select{font:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
main{min-height:100vh;background:var(--bg);padding:clamp(16px,3%,34px);max-width:1800px;margin:auto}header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:24px}
.brand{display:flex;gap:14px;align-items:center}.brandmark{background:#236e72;color:#e4fffa;width:46px;height:46px;display:grid;place-items:center;border-radius:13px;font-weight:800;font-size:23px;border:1px solid #45a8a5}
h1{font-size:clamp(23px,3vw,31px);font-weight:680;letter-spacing:-.7px;margin:0}h2{font-size:17px;font-weight:650;margin:0 0 14px}h3{font-size:14px;margin:0 0 8px}p{margin:0}.subtitle,.meta,small{color:var(--muted);font-size:12px}
.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.button{border:1px solid var(--border);background:var(--panel);color:inherit;padding:9px 13px;border-radius:8px}.button:hover{border-color:var(--accent)}.button.primary{background:#237d76;color:white;border:1px solid #36968d}.button:disabled{opacity:.5;cursor:wait}
.scan-status{display:inline-flex;align-items:center;gap:5px;color:var(--muted);font-size:11px}
.scan-status[data-running="true"]::before{content:"";width:9px;height:9px;border:1px solid var(--border);border-top-color:var(--accent);border-radius:50%;animation:scan-spin .9s linear infinite}
@keyframes scan-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.scan-status[data-running="true"]::before{animation:none}}
nav{display:flex;gap:6px;border-bottom:1px solid var(--border);margin-bottom:20px;overflow-x:auto}nav button{white-space:nowrap;padding:11px 16px;background:none;border:0;border-bottom:2px solid transparent;color:var(--muted)}nav button.active{border-bottom-color:var(--accent);color:var(--primary-text-color,#e4edf7);font-weight:650}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px;margin-bottom:18px}.metric,.card{background:var(--panel);border:1px solid var(--border);border-radius:13px;padding:18px;min-width:0}.metric .label{font-size:12px;color:var(--muted);font-weight:550}.metric .value{font-size:31px;font-weight:660;letter-spacing:-1px;margin:5px 0}.metric .sub{font-size:11px;color:var(--muted)}.good-text{color:var(--good)}.bad-text{color:var(--bad)}.warn-text{color:var(--warn)}
.score-track{height:5px;background:var(--border);border-radius:8px;overflow:hidden;margin-top:8px}.score-track i{height:100%;display:block;background:var(--accent);border-radius:8px}
.grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:16px;margin-bottom:16px}.section{margin-bottom:16px}.cardhead{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}.cardhead h2{margin:0}
.tag{display:inline-flex;font-size:11px;font-weight:600;white-space:nowrap;padding:3px 8px;line-height:1.55;border-radius:6px;border:1px solid var(--border);color:var(--muted)}.tag.good{color:var(--good);background:#47bb9a15;border-color:#47bb9a40}.tag.warn{color:var(--warn);background:#dca95e13;border-color:#dca95e40}.tag.bad{color:var(--bad);background:#ed7d8312;border-color:#ed7d8340}
.finding{border-left:3px solid var(--border);background:var(--bg);padding:12px 13px;margin:8px 0;border-radius:5px;display:grid;gap:4px}.finding.warning{border-left-color:var(--warn)}.finding.alert{border-left-color:var(--bad)}.finding .lead{display:flex;justify-content:space-between;gap:8px}.empty{padding:16px;color:var(--muted);background:var(--bg);border-radius:8px}
.dot{width:7px;height:7px;border-radius:50%;background:var(--muted);display:inline-block;flex:none}.dot.on{background:var(--good)}
.netgroup{padding:14px 0;border-top:1px solid var(--border)}.netgroup:first-of-type{border-top:0;padding-top:0}.nettitle{display:flex;align-items:center;gap:8px;font-weight:650}.nettitle:before{content:"";width:11px;height:11px;background:var(--accent);border-radius:4px}.routerlist{padding:10px 0 0 18px;border-left:1px solid var(--border);margin:7px 0 0 5px;display:grid;gap:6px}.router{padding:9px 11px;background:var(--bg);border:1px solid var(--border);border-radius:7px;overflow-wrap:anywhere}.router b{font-size:13px}
.table-wrap{overflow:auto;max-height:560px;border:1px solid var(--border);border-radius:8px}table{width:100%;border-collapse:collapse;text-align:left;font-size:12px}th{position:sticky;top:0;background:var(--panel);color:var(--muted);font-weight:650;z-index:1;white-space:nowrap}td,th{padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:top}td{overflow-wrap:anywhere;min-width:70px}tr:last-child td{border-bottom:0}td:first-child{font-weight:550}code,.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;overflow-wrap:anywhere}details{margin-top:5px}summary{cursor:pointer;color:var(--muted)}.entity-list{padding:6px 0;max-height:220px;overflow:auto}.entity{padding:4px 0;border-bottom:1px solid var(--border);display:flex;gap:12px;justify-content:space-between}
input,select{border:1px solid var(--border);background:var(--bg);color:inherit;border-radius:8px;padding:9px 11px;max-width:100%}.filters{display:flex;gap:9px;flex-wrap:wrap;margin-bottom:12px}.filters input{flex:1;min-width:180px}.notice{font-size:13px;padding:11px;background:var(--bg);border:1px solid var(--border);border-radius:8px;margin-bottom:16px;color:var(--muted)}.notice.error{border-color:var(--bad);color:var(--bad)}
.chart{width:100%;height:174px;display:block}.chart-label{display:flex;justify-content:space-between;color:var(--muted);font-size:11px;margin-left:10px}.radio-list{display:flex;gap:7px;flex-wrap:wrap;margin:8px 0 14px}.radio-list span{padding:6px 9px;border-radius:6px;background:var(--bg);border:1px solid var(--border)}.range{font-size:12px;color:var(--muted)}.footer{margin-top:18px;color:var(--muted);font-size:11px}.menu{display:none}
@media(max-width:850px){.grid{grid-template-columns:1fr}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.metric{padding:13px}.menu{display:inline-block}main{padding:16px}.card{padding:13px}header{margin-bottom:16px}}
@media(prefers-color-scheme:light){:host{--bg:var(--primary-background-color,#eef3f6);--panel:var(--card-background-color,#fff);--border:var(--divider-color,#cdd8df);--muted:var(--secondary-text-color,#597080);--bad:#b4293a;--warn:#92610d;--good:#17785c;color:var(--primary-text-color,#172f43)}nav button.active{color:var(--primary-text-color,#172f43)}}
.engelsoft {
  --text:#f1f0ee; --muted:#bcbcc1; --accent:#d9bd8b; --border:rgba(235,229,219,.21);
  --bg:rgba(25,25,28,.65); --panel:#29292d; --control:rgba(255,255,255,.065);
  --good:#9cd0b4; --warn:#e5c28c; --bad:#f0a3ab; --redundant:#e4a06e;
  --glass:linear-gradient(135deg,rgba(67,66,69,.49),rgba(34,34,38,.51) 58%,rgba(68,58,50,.44));
  --mesh-divider:rgba(234,232,237,.10); --mesh-node:#29292d; --mesh-node-edge:rgba(230,228,234,.18);
  --mesh-badge:#242428; --mesh-badge-text:#e3e1e4; --mesh-badge-border:rgba(221,219,226,.24);
  --mesh-icon:#a4bcde; --mesh-link-muted:#aaa9b3;
  --wallpaper:linear-gradient(90deg,rgba(7,8,8,.24),rgba(9,9,8,.42) 48%,rgba(8,7,6,.2)),url("${new URL("./room-interior.png",import.meta.url).href}") center center / cover fixed,#171512;
  --shadow:0 18px 46px rgba(0,0,0,.42),0 2px 9px rgba(0,0,0,.22),inset 0 1px rgba(255,255,255,.2),inset 0 -1px rgba(0,0,0,.24);
  max-width:none; color:var(--text); background:var(--wallpaper);
  font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
}
.engelsoft.light {
  --text:#303138; --muted:#64636c; --accent:#886735; --border:rgba(85,83,89,.20);
  --bg:rgba(248,248,249,.70); --panel:#f3f3f5; --control:rgba(255,255,255,.46);
  --good:#347457; --warn:#926517; --bad:#a63e50; --redundant:#ac581f;
  --glass:rgba(249,249,250,.66);
  --mesh-divider:rgba(78,76,88,.13); --mesh-node:#fafafb; --mesh-node-edge:rgba(82,80,94,.20);
  --mesh-badge:#f8f8fa; --mesh-badge-text:#44434d; --mesh-badge-border:rgba(82,80,94,.22);
  --mesh-icon:#5574a0; --mesh-link-muted:#777580;
  --wallpaper:radial-gradient(ellipse 48% 35% at 25% 35%,rgba(202,220,238,.48),transparent 80%),linear-gradient(115deg,rgba(224,232,239,.82),rgba(237,231,216,.78)),url("${new URL("./room-background.png",import.meta.url).href}") center center / cover fixed,#dfe5e9;
  --shadow:0 15px 38px rgba(42,55,71,.15),0 2px 6px rgba(42,55,71,.07),inset 0 1px rgba(255,255,255,.9),inset 0 -1px rgba(70,86,104,.13);
}
.engelsoft .shell {max-width:1760px;margin:auto;display:grid;grid-template-columns:48px minmax(0,1fr);gap:18px}
.engelsoft .workspace {min-width:0}
.engelsoft header {padding-bottom:14px;margin-bottom:18px;border-bottom:1px solid color-mix(in srgb,var(--accent) 42%,transparent)}
.engelsoft h1 {font-weight:620;letter-spacing:-.03em}
.engelsoft .card,.engelsoft .metric,.engelsoft nav {background:var(--glass);box-shadow:var(--shadow);border:1px solid var(--border);border-radius:27px;backdrop-filter:blur(22px) saturate(120%);-webkit-backdrop-filter:blur(22px) saturate(120%)}
.engelsoft.light .card,.engelsoft.light .metric,.engelsoft.light nav{border-color:rgba(255,255,255,.85)}
.engelsoft nav {position:sticky;top:24px;align-self:start;margin:16px 0 0;padding:9px 5px;flex-direction:column;gap:8px;overflow:visible;border-radius:24px}
.engelsoft nav button {display:flex;align-items:center;justify-content:center;gap:7px;min-height:36px;width:36px;padding:0;border:0;border-radius:50%}
.engelsoft nav button:hover,.engelsoft .button:hover {background:var(--control);border-color:var(--accent)}
.engelsoft .button.primary {color:var(--accent);background:color-mix(in srgb,var(--accent) 13%,transparent);border:1px solid color-mix(in srgb,var(--accent) 42%,transparent)}
.engelsoft nav button.active {color:var(--accent);background:rgba(255,255,255,.12);border:0}
.engelsoft.light nav button.active {background:rgba(80,109,119,.13)}
.engelsoft ha-icon {width:20px;height:20px;--mdc-icon-size:20px}
.engelsoft nav button span {display:none}
.engelsoft .button,.engelsoft input,.engelsoft select {background:var(--control);color:var(--text);border-radius:10px}
.engelsoft option {background:var(--panel);color:var(--text)}
.engelsoft .metric .value {font-weight:600}
.route-options {display:grid;gap:6px}
.route-card {padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--control)}
.route-chain {display:flex;flex-wrap:wrap;align-items:center;gap:5px 7px}
.route-hop {display:inline-flex;align-items:center;gap:5px;min-width:0;padding:2px 6px;border-radius:5px;background:var(--control)}
.route-hop.parent,.route-hop.destination {color:var(--accent);font-weight:600}
.route-chain ha-icon {width:15px;height:15px;--mdc-icon-size:15px;color:var(--accent)}
.route-arrow,.route-gap {color:var(--muted)}
.route-gap {padding:1px 5px;border-bottom:1px dashed currentColor}
.route-meta {margin-top:5px}
.engelsoft nav button {position:relative}
.nav-count {position:absolute;right:0;top:0;background:var(--bad);color:var(--bg);border-radius:8px;min-width:15px;font:700 10px/15px system-ui}
.tools {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tools {margin:12px 0;justify-content:space-between}
.tools .filters {flex:1;min-width:min(100%,360px);margin:0}
.mesh-tiles+.card {margin-top:12px}
.mesh-grid {display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.status-region {position:relative;z-index:3;--gold-divider:rgba(217,189,139,.55);
  --tile-neutral:#c5d0df;--tile-hover:rgba(185,202,225,.055);
  --tile-selected-label:#e2e8f0}
.light .status-region {--gold-divider:rgba(136,103,53,.42);
  --tile-neutral:#526b85;--tile-hover:rgba(72,101,132,.055);
  --tile-selected-label:#3a4e66}
.mesh-tiles {display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:0;padding:9px 5px;
  background:var(--glass);box-shadow:var(--shadow);border:1px solid var(--border);border-radius:23px;
  backdrop-filter:blur(22px) saturate(120%);-webkit-backdrop-filter:blur(22px) saturate(120%)}
.light .mesh-tiles {border-color:rgba(255,255,255,.85)}
.mesh-tile {position:relative;isolation:isolate;display:grid;grid-template-columns:24px minmax(0,1fr);grid-template-rows:auto auto;
  align-content:center;align-items:center;gap:1px 9px;min-width:0;min-height:77px;text-align:left;padding:9px 12px;
  border:0;border-radius:0;background:transparent;color:var(--text);font-size:12px;transition:background .2s}
.mesh-tile:not(:first-child)::before {content:"";position:absolute;left:0;top:15%;bottom:15%;width:1px;background:var(--gold-divider);pointer-events:none}
.mesh-tile:first-child {border-radius:17px 0 0 17px}
.mesh-tile:last-child {border-radius:0 17px 17px 0}
.mesh-tile ha-icon {grid-row:1/3;--mdc-icon-size:22px;width:24px;height:24px;color:var(--tone)}
.mesh-tile .tile-label {color:var(--muted);line-height:1.3}
.mesh-tile .tile-value,.reserve-tile b {grid-column:2}
.mesh-tile b {font-size:28px;line-height:1.1;font-family:"Segoe UI Variable Display","Segoe UI",sans-serif;font-weight:400;color:var(--tone);font-variant-numeric:tabular-nums;letter-spacing:-.03em}
.mesh-tile:not(.reserve-tile)::after {
  content:"";position:absolute;inset:auto 8% -4px;height:40px;pointer-events:none;z-index:-1;
  background:linear-gradient(90deg,transparent,var(--tile-neutral) 35% 65%,transparent) center bottom / 76% 2px no-repeat,
    radial-gradient(ellipse at 50% 100%,color-mix(in srgb,var(--tile-neutral) 14%,transparent),transparent 72%);
  opacity:0;transform:scaleX(.45);transition:opacity .22s ease,transform .28s ease}
.mesh-tile:not(.reserve-tile):hover::after {opacity:.38;transform:scaleX(.8)}
.mesh-tile:not(.reserve-tile)[aria-pressed=true]::after {opacity:1;transform:scaleX(1)}
.mesh-tile[aria-pressed=true] .tile-label {font-weight:550}
.mesh-tile .tile-note {font-size:10px;font-weight:400;line-height:1.15;letter-spacing:0;color:var(--muted);text-wrap:balance}
.mesh-tile .tile-note span {white-space:nowrap}
.mesh-tile .tile-value {display:flex;align-items:center;gap:8px;flex-wrap:wrap;row-gap:1px}
.mesh-tiles:has(.mesh-tile:nth-child(6):last-child){grid-template-columns:repeat(6,minmax(0,1fr))}
@media(max-width:1150px){.mesh-tiles:has(.mesh-tile:nth-child(6):last-child){grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:620px){.mesh-tiles:has(.mesh-tile:nth-child(6):last-child){grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(prefers-reduced-motion:reduce){.mesh-tile:not(.reserve-tile)::after{transition:none}}
.reserve-tile:hover,.reserve-tile[aria-expanded=true] {background:var(--tile-hover)}
.mesh-tile:focus-visible {outline-offset:-3px}
.mesh-tile[aria-pressed=true] .tile-label,.mesh-tile[aria-expanded=true] .tile-label {color:var(--tile-selected-label)}
.reserve-tile {--tone:var(--accent)}
.reserve-tile::after {content:"";position:absolute;inset:3px 4px;pointer-events:none;border:1px dashed transparent;border-radius:13px;transition:border-color .15s,background .15s}
.reserve-tile .drop-label {display:none;color:var(--accent);font-weight:550;line-height:1.2}
.reserve-tile.drop-ready {background:color-mix(in srgb,var(--accent) 12%,transparent)}
.reserve-tile.drop-ready::after {border-color:var(--accent);animation:reserve-pulse 1.15s ease-in-out infinite}
.reserve-tile.drop-ready .tile-label {display:none}
.reserve-tile.drop-ready .drop-label {display:block}
.reserve-tile.drop-over {background:color-mix(in srgb,var(--accent) 25%,transparent)}
.reserve-tile.drop-over::after {border-style:solid;animation:none;box-shadow:inset 0 0 16px color-mix(in srgb,var(--accent) 20%,transparent)}
.reserve-tile.drop-confirmed {animation:reserve-confirm 1s ease-out}
@keyframes reserve-pulse {0%,100%{opacity:.55}50%{opacity:1;box-shadow:0 0 13px color-mix(in srgb,var(--accent) 45%,transparent)}}
@keyframes reserve-confirm {0%,35%{background:color-mix(in srgb,var(--accent) 34%,transparent);box-shadow:inset 0 0 0 1px var(--accent)}100%{background:transparent;box-shadow:none}}
@media(prefers-reduced-motion:reduce){.reserve-tile.drop-ready::after,.reserve-tile.drop-confirmed{animation:none}.reserve-tile.drop-confirmed{background:color-mix(in srgb,var(--accent) 22%,transparent)}}
@media(max-width:1250px){
  .mesh-tiles{grid-template-columns:repeat(4,minmax(0,1fr));row-gap:7px}
  .mesh-tile:nth-child(4n+1)::before{display:none}
  .mesh-tile:first-child,.mesh-tile:last-child{border-radius:12px}
  .mesh-tile.reserve-tile:last-child{grid-column:span 2}
}
@media(max-width:760px){
  .mesh-tiles{grid-template-columns:repeat(2,minmax(0,1fr));padding:5px}
  .mesh-tile:nth-child(odd)::before{display:none}
  .mesh-tile{min-height:66px;padding:8px 10px;font-size:12px}
  .mesh-tile b{font-size:25px}
}
.mesh-card {min-width:0}
.engelsoft .mesh-card {padding:16px;border-radius:22px}
.mesh-card .cardhead {margin-bottom:10px}
.mesh-card h2 {font-size:16px;font-weight:600;letter-spacing:-.02em}
.reserve-popover {position:absolute;top:calc(100% + 8px);right:0;width:min(380px,100%);max-height:min(480px,65dvh);overflow:auto;
  background:var(--panel);background:linear-gradient(145deg,color-mix(in srgb,var(--panel) 91%,var(--accent)),var(--panel));
  box-shadow:0 15px 40px rgba(0,0,0,.32);border:1px solid var(--gold-divider);border-radius:19px;padding:14px;z-index:5}
.reserve-popover[hidden] {display:none}
.reserve-popover .cardhead {margin-bottom:8px}
.reserve-popover .cardhead h2 {font-size:16px}
.reserve-popover .close-reserve {padding:4px 8px;display:grid;place-items:center}
.reserve-entry {display:flex;align-items:center;gap:10px;padding:12px 0;border-top:1px solid var(--gold-divider)}
.reserve-entry .reserve-info {min-width:0;flex:1}
.reserve-entry strong {display:block;overflow-wrap:anywhere;font-size:13px;font-weight:550}
.reserve-entry .button {flex:none;font-size:12px;padding:7px 10px}
.reserve-popover .empty {padding:10px;font-size:12px}
[draggable="true"] {cursor:grab}
[draggable="true"]:active {cursor:grabbing}
.mesh-scroll {overflow:auto;max-height:clamp(340px,calc(var(--threadwatch-available-height,100dvh) - 235px),1100px);background:transparent;border:0;border-radius:0}
.mesh-stage {position:relative;margin:0 auto;background:
  linear-gradient(90deg,transparent calc(31% - .5px),var(--mesh-divider) calc(31% - .5px),var(--mesh-divider) calc(31% + .5px),transparent calc(31% + .5px),transparent calc(69% - .5px),var(--mesh-divider) calc(69% - .5px),var(--mesh-divider) calc(69% + .5px),transparent calc(69% + .5px))}
.mesh-stage canvas {position:absolute;inset:0;pointer-events:auto}
.mesh-heading {position:absolute;top:15px;transform:translateX(-50%);white-space:nowrap;color:var(--muted);font-size:11px;font-weight:550;letter-spacing:.025em}
.mesh-node {position:absolute;display:grid;grid-template-columns:26px minmax(0,1fr);align-items:center;text-align:left;
  transform:translate(-50%,-50%);width:244px;height:68px;gap:9px;padding:7px 10px;
  border:1px solid var(--mesh-node-edge);border-radius:11px;background:var(--mesh-node);box-shadow:0 3px 9px rgba(0,0,0,.13),inset 0 1px rgba(255,255,255,.05);color:var(--text)}
.mesh-node:hover,.mesh-node[aria-pressed="true"] {border-color:var(--accent)}
.mesh-node[aria-pressed="true"] {box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 25%,transparent)}
.mesh-node.changed {animation:mesh-change 3s ease-out}
.mesh-node[data-health] {border-color:color-mix(in srgb,var(--health) 62%,var(--mesh-node-edge))}
.mesh-node[data-health="online"] {--health:var(--good)}
.mesh-node[data-health="offline"] {--health:var(--bad)}
.mesh-node[data-health="partial"] {--health:var(--warn)}
.mesh-node[data-health="unknown"] {--health:var(--muted)}
.mesh-node.dual[data-health] {border:0}
.mesh-node.dual .function {border:1px solid color-mix(in srgb,var(--state) 62%,var(--mesh-node-edge));border-radius:11px 0 0 11px;border-right:0}
.mesh-node.dual .radio {border-radius:0 11px 11px 0;border-right:1px solid color-mix(in srgb,var(--state) 62%,var(--mesh-node-edge));border-left:0}
.mesh-node:hover {outline:1px solid var(--mesh-icon);outline-offset:2px}
.reserve-info .meta {display:block;overflow-wrap:anywhere}
.reserve-return {
  position:relative;display:flex;width:fit-content;align-items:center;margin-top:6px;
  padding:3px 9px 3px 23px;border-radius:20px;font-size:11px;font-weight:550;
  color:var(--good);background:color-mix(in srgb,currentColor 9%,transparent);
  border:1px solid color-mix(in srgb,currentColor 18%,transparent)
}
.reserve-return::before,.reserve-return::after {
  content:"";position:absolute;left:9px;top:calc(50% - 3px);width:6px;height:6px;
  border-radius:50%;background:currentColor;pointer-events:none
}
.reserve-return::after {animation:ready-ring 2.4s ease-out infinite}
@keyframes ready-ring {
  0% {transform:scale(1);opacity:.48}
  72%,100% {transform:scale(2.7);opacity:0}
}
.reserve-return.partial {color:var(--warn)}
.reserve-return.partial::after {display:none}
.reserve-entry:has(.reserve-return:not(.partial)) .button {
  color:var(--good);border-color:color-mix(in srgb,var(--good) 40%,transparent);
  background:color-mix(in srgb,var(--good) 9%,transparent);transition:background .2s,border-color .2s
}
.reserve-entry:has(.reserve-return:not(.partial)) .button:is(:hover,:focus-visible) {
  border-color:var(--good);background:color-mix(in srgb,var(--good) 18%,transparent)
}
@media(prefers-reduced-motion:reduce){.reserve-return::after {animation:none;display:none}}
.route-grade {display:block;font-size:10px;line-height:14px;font-weight:500}
.route-grade.neutral-text {color:var(--muted)}
.mesh-node[data-column="0"] {height:66px;padding-block:7px}
.mesh-node[data-column="0"] .route-grade {display:block;margin-top:1px}
.mesh-node.dual .radio:has(.route-grade) {gap:0}
.mesh-node.dual .route-grade {font-size:10px}
.mesh-node .mesh-icon {display:grid;place-items:center;width:26px;height:26px;border-radius:7px;background:var(--control);color:var(--accent)}
.mesh-node strong,.mesh-node small {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mesh-node strong {font-size:12px}
.br-activity {display:inline-block;width:6px;height:6px;margin:0 6px 2px 0;border-radius:50%;background:currentColor;box-shadow:0 0 0 3px color-mix(in srgb,currentColor 10%,transparent)}
.mesh-node[data-column="1"] {--tone:var(--accent)}
.mesh-node[data-column="2"] {--tone:var(--accent)}
.mesh-node .mesh-icon {color:var(--tone,var(--mesh-icon));background:color-mix(in srgb,currentColor 9%,transparent)}
.mesh-node .mesh-icon ha-icon {width:17px;height:17px;--mdc-icon-size:17px}
.mesh-node strong {font-weight:550;font-size:12.5px;line-height:16px;margin-bottom:2px;letter-spacing:-.01em}
.mesh-node small {font-size:10.5px;line-height:14px}
.mesh-node .mesh-meta {display:flex;align-items:center;gap:5px;min-width:0}
.mesh-meta .node-state {display:inline-flex;align-items:center;gap:4px;flex:none;color:var(--muted)}
.mesh-meta .node-area {min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mesh-node .mesh-host {font:10px/13px ui-monospace,Consolas,monospace;color:var(--muted);margin-top:2px}
.mesh-node:has(.mesh-host) {height:76px}
.mesh-node.dual {width:288px;height:82px;padding:0;gap:0;grid-template-columns:minmax(0,1fr) 120px;overflow:hidden}
.dual .function {display:grid;align-content:center;gap:3px;height:100%;padding:0 12px;min-width:0;background:none}
.dual .radio {position:relative;background:rgba(127,127,137,.055)}
.dual .radio:before {content:"";position:absolute;inset:10px auto 10px 0;width:1px;background:color-mix(in srgb,var(--accent) 45%,transparent)}
.dual .cap {display:flex;align-items:center;gap:6px;color:var(--accent);font-size:9.5px;font-weight:550;letter-spacing:.07em;text-transform:uppercase}
.dual .cap ha-icon {--mdc-icon-size:16px;display:inline-flex}
.dual .cap em {margin-left:auto;font-style:normal;color:var(--muted);text-transform:none;letter-spacing:0;font-size:11px;font-weight:450;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mesh-node.dual strong {margin:0;line-height:16px}
.dual .state {display:flex;align-items:center;gap:6px;color:var(--state);font-size:10.5px;font-weight:500;white-space:nowrap}
.dual .state:before {content:"";width:5px;height:5px;border-radius:50%;background:currentColor}
.dual .radio small {font-size:10px;line-height:14px}
.dual .radio .state {font-size:11px;line-height:15px}
.mesh-node {transition:opacity .2s,border-color .2s}
.mesh-heading {color:var(--muted);font-size:11.5px}
.mesh-heading b {display:inline-block;margin-left:6px;border-radius:8px;padding:1px 6px;background:var(--control);color:var(--accent);font-weight:500;font-variant-numeric:tabular-nums}
/* One floating glass layer, outside the scrolling canvas and its stacking context. */
.mesh-hover {position:fixed;z-index:1000;width:min(360px,calc(100vw - 24px));padding:18px;
  max-height:calc(100dvh - 24px);overflow:hidden;pointer-events:none;
  background:linear-gradient(145deg,rgba(49,49,56,.97),rgba(27,27,32,.97));
  border:1px solid rgba(202,204,217,.23);border-radius:19px;
  box-shadow:0 18px 48px rgba(0,0,0,.42),inset 0 1px rgba(255,255,255,.09);
  backdrop-filter:blur(28px);color:var(--text);font-size:12px}
.mesh-hover[hidden]{display:none}
.link-hover {width:min(330px,calc(100vw - 24px));padding:15px 17px;line-height:1.4;
  overflow-wrap:anywhere;letter-spacing:normal}
.link-reading+.link-reading {border-top:1px solid var(--border);margin-top:12px;padding-top:12px}
.link-route {display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:9px;
  font-size:13px;font-weight:600;line-height:1.25}
.link-route span:last-child {text-align:right}
.link-route b {font-size:17px;color:var(--accent)}
.link-metrics {display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:9px 0;
  font-variant-numeric:tabular-nums}
.link-metrics div {display:flex;align-items:baseline;gap:6px;padding:6px 10px;
  border-radius:9px;background:color-mix(in srgb,var(--muted) 10%,transparent)}
.link-metrics strong {font-size:16px;font-weight:600}
.link-metrics small,.link-details {font-size:11px;color:var(--muted)}
.link-metrics .signal {color:var(--signal);background:color-mix(in srgb,var(--signal) 11%,transparent)}
.link-metrics .signal small {color:inherit}
.link-details {display:grid;gap:2px}
.link-note {margin-top:10px;color:var(--redundant);font-size:11px}
.link-reading .hover-kind {display:block;margin-bottom:5px}
.light .mesh-hover {background:linear-gradient(145deg,rgba(255,255,255,.97),rgba(238,240,244,.97));
  border-color:rgba(95,108,128,.25);box-shadow:0 15px 40px rgba(42,55,71,.21),inset 0 1px white}
.hover-head {padding:2px 1px 3px}
.hover-kind {font-size:10px;font-weight:600;color:var(--accent);letter-spacing:.04em;overflow-wrap:anywhere}
.hover-head .hover-kind {letter-spacing:.1em;text-transform:uppercase}
.device-kind {display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:15px}
.phone-battery {display:inline-flex;align-items:center;gap:6px;padding-right:3px;white-space:nowrap;
  font:600 11px/1.2 system-ui;letter-spacing:0;font-variant-numeric:tabular-nums;color:var(--text)}
.phone-battery i {position:relative;width:24px;height:12px;border:1px solid var(--muted);border-radius:3.5px;padding:1.5px}
.phone-battery i::after {content:"";position:absolute;right:-3px;top:3px;width:2px;height:4px;background:var(--muted);border-radius:0 2px 2px 0}
.phone-battery i span {display:block;height:100%;border-radius:1.5px;background:var(--charge)}
.hover-head strong {display:block;margin-top:8px;font-size:17px;line-height:1.3;letter-spacing:-.02em;overflow-wrap:anywhere;font-weight:600}
.hover-detail {font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px}
.hover-status {display:flex;align-items:center;gap:6px;color:var(--muted);margin:8px 0 14px}
.hover-status i {width:6px;height:6px;border-radius:50%}
.hover-readings {display:grid;grid-template-columns:1fr 1fr;padding:12px 0 13px;border-block:1px solid color-mix(in srgb,var(--accent) 21%,transparent);margin-bottom:13px}
.hover-readings>div {display:flex;flex-direction:column;justify-content:center;gap:3px}
.hover-readings>div {padding-left:14px}
.hover-readings>div+div {padding-left:24px}
.hover-readings>div+div,.hover-summary span+span {position:relative}
.hover-readings>div+div::before,.hover-summary span+span::before {
  content:"";position:absolute;inset:0 auto 0 0;width:1px;
  background:linear-gradient(transparent,var(--accent) 25% 75%,transparent);opacity:.62
}
.hover-readings span,.hover-chart-head span {font-size:10px;color:var(--muted)}
.hover-readings strong {font:500 27px/1.05 system-ui;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.hover-readings strong small {font-size:11px;letter-spacing:0;font-weight:400}
.hover-lqi {display:flex;gap:3px;align-items:end;height:8px;margin-top:2px}
.hover-lqi i {width:13px;height:5px;border-radius:2px;background:var(--border)}
.hover-lqi i.on {background:var(--level)}
.hover-facts {margin-top:10px;padding:7px 0 0;border-top:1px solid var(--border)}
.hover-facts .hover-relation {margin:2px 0;font-size:11px;font-variant-numeric:tabular-nums}
.hover-status {width:fit-content;background:color-mix(in srgb,currentColor 8%,transparent);border-radius:20px;padding:3px 8px}
.hover-lqi i:nth-child(1){height:3px}
.hover-lqi i:nth-child(3){height:8px}
.hover-relation {display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px;margin-top:10px;color:var(--muted)}
.hover-relation b {font-weight:550;color:var(--text);max-width:100%;overflow-wrap:anywhere}
.hover-measurement {color:var(--muted);font-size:10px;margin-top:3px}
.hover-section {border-top:1px solid var(--border);margin-top:11px;padding-top:10px}
.hover-chart-head,.hover-stats {display:flex;align-items:center;justify-content:space-between;gap:7px}
.hover-chart-head b {font-weight:570}
.hover-chart {display:block;width:100%;height:auto;margin:6px 0 2px;color:var(--mesh-icon)}
.hover-chart text {font:9px system-ui;fill:var(--muted)}
.hover-chart .chart-guides line {stroke:var(--border);stroke-width:.7}
.hover-chart .weak-guide {stroke:var(--bad);opacity:.5;stroke-dasharray:3 4;stroke-width:.7}
.signal-key {display:flex;justify-content:center;gap:15px;margin-top:9px;color:var(--muted);font-size:10px}
.signal-key span {display:flex;gap:5px;align-items:center}
.signal-key span::before {content:"";width:12px;height:2px;border-radius:2px;background:var(--key)}
.hover-chart .rssi-path {fill:none;stroke:url(#signal-bands);stroke-width:1.45;stroke-linecap:round;stroke-linejoin:round}
.hover-chart .rssi-points {fill:currentColor}
.hover-stats {font-size:10px;color:var(--muted);font-variant-numeric:tabular-nums}
.hover-stats b {color:var(--text);font-weight:550}
.hover-no-data {color:var(--muted);font-size:11px;display:flex;align-items:center;gap:6px;padding:8px 0}
.hover-no-data ha-icon {width:17px;height:17px;--mdc-icon-size:17px}
@media(max-height:500px){.mesh-hover {max-height:calc(100dvh - 16px);padding:10px}.hover-chart{max-height:75px}.hover-detail{display:none}}
.mesh-node .dot {width:5px;height:5px;margin:0;background:currentColor}
.partition-strip,.part-line,.scope-chip {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.partition-strip {font-size:11px;color:var(--muted);gap:7px 16px;margin-bottom:10px;padding-bottom:9px;border-bottom:1px solid color-mix(in srgb,var(--accent) 23%,transparent)}
.part-line>span {font-weight:550}
.scope-chip {font:11px ui-monospace,monospace;gap:6px;border:1px solid var(--border);background:var(--control);border-radius:8px;color:inherit;padding:5px 8px;cursor:pointer}
.scope-chip:hover,.scope-chip[aria-pressed=true] {border-color:var(--group);background:color-mix(in srgb,var(--group) 14%,transparent)}
.scope-chip i {width:6px;height:6px;border-radius:50%;background:var(--group)}
.scope-chip b {font-weight:600;border-left:1px solid var(--border);padding-left:6px}
.scope-chip ha-icon,.mesh-node .part-leader {--mdc-icon-size:14px;color:var(--accent)}
.mesh-node .part-leader {position:absolute;top:3px;right:6px;line-height:14px}
.mesh-node .part-rail {position:absolute;left:3px;top:20%;bottom:20%;width:3px;border-radius:3px;background:var(--group)}
@media(max-width:650px){.scope-chip {min-height:32px}.part-line{gap:5px}.part-pending{font-size:10px}}
.mesh-legend {display:flex;gap:7px 14px;flex-wrap:wrap;margin:0 0 12px;color:var(--muted);font-size:10.5px}
.mesh-legend span {display:inline-flex;align-items:center;gap:6px}
.mesh-legend i {width:17px;border-top:1px solid currentColor}
.mesh-legend .sample-route {border-top-style:dashed}
.mesh-legend .sample-neighbor {border-top-style:dotted}
.mesh-options {display:flex;align-items:center;gap:6px;color:var(--muted);font-size:12px}
.mesh-options input {accent-color:var(--accent)}
@keyframes mesh-change {
  0%,35% {border-color:var(--accent);box-shadow:0 0 20px color-mix(in srgb,var(--accent) 30%,transparent)}
  100% {box-shadow:var(--shadow)}
}
@media(prefers-reduced-motion:reduce){.mesh-node.changed {animation:none}}
@media(max-width:1150px){.mesh-grid {grid-template-columns:minmax(0,1fr)}}
.engelsoft .device-card th:nth-child(5),.engelsoft .device-card th:nth-child(6) {min-width:175px}
.engelsoft.table-view {height:var(--threadwatch-available-height,100dvh);min-height:320px;padding-bottom:max(8px,env(safe-area-inset-bottom))}
.engelsoft.table-view .shell {height:100%;grid-template-rows:minmax(0,1fr)}
.table-view .workspace,.table-view .workspace>.card {display:flex;flex-direction:column;min-height:0}
.table-view .workspace>.card,.table-view .table-wrap {flex:1 1 0;min-height:0}
.table-view .workspace>.card {padding-bottom:10px}
.table-view .table-wrap {max-height:none;overflow:auto;overscroll-behavior:contain}
.table-view header,.table-view .cardhead {flex:none}
.table-view .footer {display:none}
@media(max-width:440px){
  .engelsoft nav button[data-tab] {font-size:12px;gap:4px;padding:3px}
  .engelsoft nav button[data-tab] ha-icon {display:none}
  .engelsoft nav button[data-tab="events"] {flex:1.35}
}
@media(max-width:900px){
  .engelsoft .shell {display:block}
  .engelsoft.table-view .shell {display:flex;flex-direction:column}
  .table-view .workspace {flex:1 1 0}
  .table-view nav {flex:none;align-self:stretch}
  .engelsoft nav {position:static;flex-direction:row;overflow-x:auto;margin-bottom:14px}
  .engelsoft nav button {flex:1;padding:7px}
  .engelsoft nav button span {display:inline}
}
.actions .action-icon {display:none}
@media(max-width:900px){
  main.engelsoft {padding:10px 12px 22px;min-height:100dvh}
  .engelsoft nav {margin:0 0 8px;padding:2px;gap:0;border-radius:15px;overflow:visible;box-shadow:0 3px 14px #0001}
  .engelsoft nav button {flex-direction:row;width:auto;min-width:0;min-height:40px;font-size:13px;border-radius:12px}
  .engelsoft nav button.active,.engelsoft.light nav button.active {background:linear-gradient(to top,color-mix(in srgb,var(--accent) 10%,transparent),transparent);color:var(--text);font-weight:550}
  .engelsoft nav button.active::after {content:"";position:absolute;bottom:0;left:18%;right:18%;height:2px;background:linear-gradient(90deg,transparent,var(--accent),transparent)}
  .engelsoft nav .nav-count {position:static;padding:0 4px;color:var(--panel)}
  .engelsoft nav ha-icon {width:17px;height:17px;--mdc-icon-size:17px}
  .engelsoft header {display:grid;grid-template-columns:minmax(0,1fr) 40px 40px;gap:0 5px;padding:0 0 9px;margin:0 0 9px}
  .brand {min-width:0}
  .brand .subtitle,.actions .meta {display:none}
  .engelsoft h1 {font-size:clamp(16px,4.6vw,21px);line-height:1.15;letter-spacing:-.03em}
  .engelsoft .actions {display:contents}
  .engelsoft .actions .button {display:grid;place-items:center;grid-row:1;width:40px;height:40px;padding:0;font-size:0;border-radius:12px}
  #export {grid-column:2}
  #refresh {grid-column:3}
  .actions .action-icon {display:block}
  .scan-status {grid-row:2;grid-column:1/-1;font-size:11px;line-height:1.4;margin-top:1px}
  .scan-status::before {flex:none}
  .tools {margin:8px 0}
  .engelsoft .card {padding:12px;border-radius:17px}
  .cardhead {gap:4px 10px;margin-bottom:9px}
  .cardhead h2,.engelsoft h2 {font-size:15px}
  .mesh-tools {justify-content:space-between;flex:1}
  .mesh-tools .button {min-width:40px;min-height:39px}
}
@media(max-width:850px){
  .engelsoft nav {margin-left:44px}
  :host(:fullscreen) nav,:host(.expanded) nav {margin-left:0}
}
@media(max-width:760px){
  .table-wrap {border:0;max-height:none;overflow:visible}
  table,tbody,tr {display:block}
  thead {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  tr {padding:9px 0;border-top:1px solid var(--gold-divider)}
  td {display:grid;grid-template-columns:30% minmax(0,1fr);gap:8px;border:0;padding:3px 0;align-items:start;justify-items:start}
  td::before {content:attr(data-label);font-weight:400;color:var(--muted)}
  td:first-child {font-size:13px}
  td code,.finding,.notice {overflow-wrap:anywhere;min-width:0}
  .mesh-tiles,.mesh-tiles:has(.mesh-tile:nth-child(6):last-child) {grid-template-columns:repeat(3,minmax(0,1fr));border-radius:16px;row-gap:5px}
  .mesh-tile {display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:4px 1px;gap:2px;min-height:56px;font-size:11px}
  .mesh-tile:not(:first-child)::before {display:block}
  .mesh-tile:nth-child(3n+1)::before {display:none}
  .mesh-tile .tile-note,.mesh-tile ha-icon {display:none}
  .mesh-tile b {font-size:21px}
  .mesh-tile.reserve-tile:last-child {grid-column:1/-1;flex-direction:row;gap:8px;min-height:38px;border-top:1px solid var(--border);border-radius:0}
  .mesh-tile.reserve-tile.drop-confirmed {animation:none;background:var(--tile-hover)}
  .mesh-tile.reserve-tile ha-icon {display:block;--mdc-icon-size:16px;width:16px;height:16px}
  .reserve-tile b {font-size:16px}
  .tools .filters {display:grid;grid-template-columns:minmax(0,1fr) 43%;gap:6px;min-width:100%}
  .filters input,.filters select {min-width:0;width:100%;padding:8px;font-size:13px;min-height:40px}
  .filters input {font-size:16px}
  .filters input::placeholder {font-size:12px}
  .mesh-legend {gap:4px 9px;font-size:10px}
  .engelsoft .mesh-card {padding:10px}
  .mesh-scroll {max-height:65dvh}
}
.hover-summary {display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-top:8px}
.hover-summary span {font-size:10px;color:var(--muted);text-align:center;padding:4px 2px}
.hover-summary b {display:block;font-size:16px;font-weight:550;font-variant-numeric:tabular-nums;color:var(--text);margin-bottom:2px}
.hover-address {font:11px/1.5 monospace;overflow-wrap:anywhere;margin-top:5px}
.mesh-tools,.timeline {display:flex;align-items:center;gap:5px}
.mesh-tools .button {padding:6px 9px;min-height:34px;font-variant-numeric:tabular-nums}
.mesh-tools ha-icon {--mdc-icon-size:17px}
.timeline {padding:9px 12px;gap:12px;margin-bottom:12px;flex-wrap:wrap;font-size:12px}
.time-track {position:relative;flex:1;min-width:120px}
.time-track input {width:100%;margin:0;accent-color:var(--accent);cursor:pointer}
.time-track i {position:absolute;top:-4px;height:5px;width:2px;background:currentColor;pointer-events:none}
.low-battery {position:absolute;right:5px;bottom:4px;color:var(--bad);--mdc-icon-size:15px}
:host(:fullscreen),:host(.expanded) {position:fixed;inset:0;overflow:auto;background:var(--primary-background-color,#222);z-index:10000}
:host(:fullscreen) .mesh-scroll,:host(.expanded) .mesh-scroll {max-height:calc(100dvh - 180px)}
:host(:fullscreen) header,:host(.expanded) header {display:none}
@media(max-height:760px){.mesh-hover {padding:10px}.hover-chart{max-height:96px}.hover-relation {margin-top:3px}}
.partitions th {padding:0}
.partitions [data-sort] {display:flex;align-items:center;gap:7px;width:100%;padding:11px 12px;color:inherit;background:none;border:0;text-align:left}
.partitions [data-sort] span {opacity:.55;font-size:14px}
.partitions th:not([aria-sort="none"]),.partitions [data-sort]:hover {color:var(--accent)}
.partitions th:not([aria-sort="none"]) span {opacity:1}
.partitions [data-sort]:focus-visible {outline-offset:-3px}
@media(max-width:760px){
  .partitions thead {display:block;position:sticky;top:0;width:auto;height:auto;clip-path:none;z-index:2;background:var(--panel)}
  .partitions thead tr {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:0;border:0}
  .partitions th {position:static;white-space:normal;min-width:0}
  .partitions [data-sort] {font-size:11px;gap:2px;min-height:44px;padding:3px;justify-content:center;line-height:1.15;overflow-wrap:anywhere}
}
.part-head,.part-bar,.part-search,.part-actions,.part-chip,.part-choice {display:flex;align-items:center;gap:8px}
.part-head {justify-content:space-between;margin-bottom:12px}
.part-head h2 {margin:0}
.part-count {white-space:nowrap;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.part-bar {flex-wrap:wrap;margin-bottom:10px}
.part-search {flex:1;min-width:190px;background:var(--control);border:1px solid var(--border);border-radius:13px;padding:0 12px;color:var(--muted)}
.part-search:focus-within {border-color:var(--accent)}
.engelsoft .part-search input {width:100%;min-width:0;background:none;border:0;padding:10px 0;outline:0}
.part-actions {position:relative;gap:5px}
.part-actions button,.part-chip {border:1px solid var(--border);border-radius:12px;background:var(--control);color:var(--text);padding:10px 13px;font-size:13px}
.part-actions button:hover,.part-actions button[aria-expanded=true],.part-actions button.active,.part-chip {color:var(--accent);border-color:color-mix(in srgb,var(--accent) 45%,transparent);background:color-mix(in srgb,var(--accent) 9%,transparent)}
.part-actions button::after {content:"";display:inline-block;width:5px;height:5px;margin:0 1px 3px 9px;border:solid currentColor;border-width:0 1px 1px 0;transform:rotate(45deg)}
.part-menu {position:absolute;right:0;top:calc(100% + 7px);z-index:6;width:min(315px,100%);padding:9px;max-height:min(42dvh,350px);overflow:auto;border:1px solid var(--border);border-radius:17px;background:color-mix(in srgb,var(--panel) 95%,var(--accent));box-shadow:var(--shadow)}
.part-choice {padding:9px;cursor:pointer;border-radius:9px;font-size:13px;overflow-wrap:anywhere}
.part-choice:hover,.part-choice:has(:checked) {background:var(--control)}
.part-choice input {accent-color:var(--accent);width:16px;height:16px;flex:none}
.part-choice small {margin-left:auto}
.part-tags {display:flex;gap:5px;overflow:auto;flex:none}
.part-chip {white-space:nowrap;font-size:12px;padding:5px 9px;margin-bottom:10px;border-radius:18px}
.part-clear {background:none;border:none;color:var(--muted);white-space:nowrap;font-size:12px;margin-bottom:10px}
.part-clear:hover {color:var(--text)}
@media(max-width:760px){
  .part-search,.part-actions {width:100%;flex-basis:100%}
  .part-search input {font-size:16px}
  .part-actions button {flex:auto;font-size:12px;padding:10px 2px}
  .part-actions button::after {margin-left:5px}
  .part-head h2 {font-size:14px}
}
`;
const scoreTone=score=>score==null?"muted":score>=90?"good":score>=70?"warn":"bad";
const themeQuery = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
const navIcons = {mesh:"lan-connect",thread:"lan",events:"history",stats:"chart-line"};
export class ThreadWatchDashboard extends HTMLElement {
  constructor(){super();this.diag=new Diagnostics(this);this.visual=new Visual(this);this.zoom=1;this.sequence=0;this.attachShadow({mode:"open"});this.tab="mesh";
    this.filter="";this.status="all";this.range="24";this.data=null;this.error="";this.busy=false;this.reserveOpen=false;}
  connectedCallback(){
    this.onSystemTheme = () => {if(this.darkMode===undefined)this.render();};
    themeQuery?.addEventListener("change",this.onSystemTheme);
    this.hideHoverOnScroll=()=>this.hideDeviceHover();
    this.onScreenResize=()=>{this.updateScanStatus();this.searchHint();};
    window.addEventListener("resize",this.onScreenResize);
    this.shadowRoot.addEventListener("scroll",this.hideHoverOnScroll,true);
    window.addEventListener("scroll",this.hideHoverOnScroll,true);
    window.addEventListener("resize",this.hideHoverOnScroll);
    this.hideHoverOnEscape=e=>{
      if(e.key!=="Escape")return;
      if(this.diag.selected||this.diag.link)this.diag.action("close");
      this.hideDeviceHover();
    };
    window.addEventListener("keydown",this.hideHoverOnEscape);
    this.render();
  }
  disconnectedCallback(){this.visual.stop();window.removeEventListener("resize",this.onScreenResize);this.stopPlayback();this.sequence++;this.hideDeviceHover();this.shadowRoot.removeEventListener('scroll',this.hideHoverOnScroll,true);window.removeEventListener('scroll',this.hideHoverOnScroll,true);window.removeEventListener('resize',this.hideHoverOnScroll);window.removeEventListener('keydown',this.hideHoverOnEscape);clearTimeout(this.reserveFeedbackTimer);this.meshResize?.disconnect();themeQuery?.removeEventListener("change",this.onSystemTheme);cancelAnimationFrame(this.meshFrame);}
  set language(value){if(setLanguage(value))this.render();}
  set theme(darkMode){if(this.darkMode!==darkMode){this.darkMode=darkMode;this.render();}}
  set snapshot(data){
    if(!data)return;
    if(!data.at&&data.version!=="Demo"){
      this.live=data;
      if(this.demo)return;
    }
    if(this.replay&&!data.at)return;
    const {scan,history,events,updated_at,...content}=data;
    const signature=JSON.stringify([content,history?.length,history?.at(-1),events?.length,events?.at(-1)]);
    if(signature===this.snapshotSignature&&!this.error){
      this.data=data;
      this.updateScanStatus();
      return;
    }
    this.snapshotSignature=signature;
    this.advice=insights(data,data.at??Date.now());
    const now=performance.now();
    const analysis=topology((data.devices||[]).filter(d=>!d.reserve),true,data.discovery?.services||[]);
    this.advice.push(...evidence(data,analysis));
    const connections=reportedConnections(analysis);
    const changes=connectionChanges(this.meshConnections,connections,now);
    this.meshChanges=new Map([...(this.meshChanges||[])].filter(([,start])=>now-start<3000));
    for(const [key,start] of changes)this.meshChanges.set(key,start);
    this.meshConnections=connections;
    this.data=data;this.error="";
    if(this.dragDevice)return;
    const f=this.shadowRoot.activeElement;
    const caret=f?.id==="filter"?[f.selectionStart,f.selectionEnd]:null;
    if(f?.id==="status"||f?.id==="range"){
      this.updateScanStatus();
      f.addEventListener("blur",()=>this.render(true),{once:true});
      return;
    }
    this.render(true);
    if(caret){
      const input=this.shadowRoot.getElementById("filter");
      input?.focus({preventScroll:true});input?.setSelectionRange(...caret);
    }
  }
  searchHint(){
    const input=this.shadowRoot.getElementById("filter");
    if(input)input.placeholder=window.matchMedia("(max-width:760px)").matches?tr("Gerät suchen","Find device"):tr("Gerät, Raum, Modell, Parent oder Entität suchen","Search device, room, model, parent or entity");
  }
  updateScanStatus(){
    const d=this.data,s=d?.scan;
    const status=this.shadowRoot.getElementById("scan-status");
    const refresh=this.shadowRoot.getElementById("refresh");
    if(!status||!refresh)return;
    if(this.demo){refresh.disabled=true;status.textContent="Demo";return;}
    if(this.replay){refresh.disabled=true;status.textContent=tr("Historische Ansicht","Historical view");return;}
    const running=Boolean(this.busy||s?.running);
    const parts=[];
    if(d?.cached_at)parts.push(tr("Letzter gespeicherter Stand: ","Last cached snapshot: ")+stamp(d.cached_at));
    if(running)parts.push(tr("Hintergrundscan läuft","Background scan running"));
    else if(s?.error)parts.push(tr("Scan fehlgeschlagen","Scan failed"));
    else if(s?.counts?.attempted&&!s.counts.confirmed)parts.push(tr("Keine neuen Funkdaten","No new radio data"));
    else if(s&&!s.last_finished)parts.push(tr("Erster Scan ausstehend","Initial scan pending"));
    if(s?.last_success)parts.push(tr("Funkmessung: ","Radio measurement: ")+stamp(s.last_success));
    else if(s)parts.push(tr("Noch keine bestätigte Funkmessung","No confirmed radio measurement yet"));
    status.title=parts.join(" · ");
    const compact=window.matchMedia("(max-width:900px)").matches;
    const time=d?.updated_at?new Date(d.updated_at).toLocaleTimeString(locale(),{hour:"2-digit",minute:"2-digit"}):"";
    const label=compact?[time,d?.cached_at?tr("Cache","Cached"):null,running?tr("Scan läuft","Scanning"):s?.error?tr("Scan fehlgeschlagen","Scan failed"):parts.at(-1)].filter(Boolean).join(" · "):parts.join(" · ");
    if(status.textContent!==label)status.textContent=label;
    status.dataset.running=String(running);
    refresh.disabled=running;
  }
  set failure(err){this.error=String(err||tr("Daten nicht verfügbar","Data unavailable"));this.render();}
  findings(score){
    const h=this.data.health||{};
    const rows=(h.findings||[]).filter(f=>score||f.level!=="info").concat(score?[]:this.advice||[]);
    const title=score?"Health Score · "+(h.score??"–")+" / 100":tr("Aktive Befunde","Active findings");
    return '<section class="card"><h2>'+title+'</h2>'+(score?tr('<p class="meta">Startwert 100 · Abzüge nach Befund · Minimum 0. Fehlende Messbereiche zählen nicht als Störung.</p>','<p class="meta">Starts at 100 · deductions per finding · minimum 0. Missing measurements are not counted as issues.</p>'):'')+
      (rows.length?rows.map(f=>'<div class="finding '+esc(f.level)+'"><div class="lead"><b>'+esc(diagnosticText(f.title))+'</b>'+(score?'<b>−'+esc(f.points??0)+'</b>':tag(f.level))+'</div>'+esc([f.subject,diagnosticText(f.detail),f.code==="radio_overlap"?(this.data.radio?.overlaps||[]).map(o=>o.a.replace("WLAN",tr("WLAN","Wi-Fi"))+" ↔ "+o.b).join(", "):null].filter(Boolean).join(" · "))+' '+this.diag.focusButton(f)+'</div>').join(""):empty(tr("Keine aktiven Befunde.","No active findings.")))+'</section>';
  }
  reservePopover(rows){
    const content=rows.map(d=>'<article class="reserve-entry"><div class="reserve-info"><strong>'+esc(d.name)+'</strong><span class="meta">'+esc(d.area||d.model||"")+(d.area||d.model?" · ":"")+txt(d.status)+'</span>'+(d.reserve_returned?'<span class="reserve-return '+(d.status==="partial"?"partial":"")+'">'+(d.status==="partial"?tr("Wieder teilweise erreichbar","Partially reachable again"):tr("Wieder erreichbar","Reachable again"))+'</span>':'')+'</div><button type="button" class="button" data-reserve-id="'+esc(d.id)+'" '+(this.reserveBusy?"disabled":"")+tr('>Einwechseln</button></article>','>Reactivate</button></article>')).join("");
    return '<section class="reserve-popover" id="reserve-popover" role="dialog" aria-labelledby="reserve-heading" '+(this.reserveOpen?"":"hidden")+tr('><div class="cardhead"><h2 id="reserve-heading">Reservegeräte (','><div class="cardhead"><h2 id="reserve-heading">Reserve devices (')+rows.length+tr(')</h2><button class="button close-reserve" type="button" aria-label="Reserve schließen"><ha-icon aria-hidden="true" icon="mdi:close"></ha-icon></button></div>',')</h2><button class="button close-reserve" type="button" aria-label="Close reserve"><ha-icon aria-hidden="true" icon="mdi:close"></ha-icon></button></div>')+(content||empty(tr("Keine Reservegeräte.","No reserve devices.")))+'</section>';
  }
  setReservePopover(open, restoreFocus=false){
    this.reserveOpen=open;
    const tile=this.shadowRoot.querySelector("#reserve-tile"),popover=this.shadowRoot.querySelector("#reserve-popover");
    if(tile&&popover){
      tile.setAttribute("aria-expanded",String(open));
      popover.hidden=!open;
      if(restoreFocus)tile.focus({preventScroll:true});
    }
  }
  confirmReserveDrop(){
    this.reserveFeedback=true;
    clearTimeout(this.reserveFeedbackTimer);
    this.reserveFeedbackTimer=setTimeout(()=>{
      this.reserveFeedback=false;
      this.shadowRoot.querySelector("#reserve-tile")?.classList.remove("drop-confirmed");
    },1000);
  }
  clearReserveDrag(){
    this.dragDevice=null;
    this.shadowRoot.querySelector("#reserve-tile")?.classList.remove("drop-ready","drop-over");
  }
  meshTools(){
    const tool=(id,icon,label)=>'<button type="button" class="button" id="'+id+'" title="'+label+'" aria-label="'+label+'"><ha-icon icon="mdi:'+icon+'"></ha-icon></button>';
    return '<div class="mesh-tools">'+this.diag.layers()+tool("zoom-out","minus",tr("Verkleinern","Zoom out"))+
      '<button class="button" id="zoom-reset">'+Math.round(this.zoom*100)+'%</button>'+
      tool("zoom-in","plus",tr("Vergrößern","Zoom in"))+tool("time-toggle","history",tr("Mesh-Zeitreise","Mesh history"))+
      tool("fullscreen","fullscreen",tr("Vollbild","Fullscreen"))+'</div>';
  }
  timeBar(){
    if(!this.frames)return "";
    const n=this.frames.length;
    const label=this.timeError||(!n?tr("Noch keine Aufnahmen","No snapshots yet"):this.replay?stamp(this.data.updated_at):"Live");
    const markers='<small class="time-key"><span class="warn-text">● '+tr("Änderung","Change")+'</span> · <span class="bad-text">● '+tr("Ausfall","Outage")+'</span></small>';
    const ticks=this.frames.map((f,i)=>f.kind==="sample"?"":'<i class="'+(f.kind==="offline"?"bad":"warn")+'-text" style="left:'+100*i/n+'%"></i>').join("");
    return '<div class="card timeline"><button class="button" id="play" '+(!n?"disabled":"")+'>'+(this.playing?tr("Pause","Pause"):tr("Abspielen","Play"))+'</button>'+
      (n?'<span>'+esc(stamp(this.frames[0].time))+'</span>':"")+'<div class="time-track">'+ticks+'<input type="range" min="0" max="'+n+'" value="'+(this.replay?this.position:n)+'" aria-label="'+tr("Mesh-Aufnahme","Mesh snapshot")+'"></div>'+
      markers+'<span role="status">'+esc(label)+'</span><button class="button" id="live">Live ×</button></div>';
  }
  stopPlayback(){
    clearTimeout(this.playTimer);
    this.playing=false;
  }
  exitTimeline(){
    this.sequence++;this.stopPlayback();this.frames=null;this.replay=false;this.timeError="";
    this.diag.before=this.diag.after=null;this.diag.comparison="";this.diag.message="";
    this.meshConnections=null;this.meshChanges=new Map();
    this.snapshotSignature=null;
    if(this.live)this.snapshot=this.live;
  }
  async openTimeline(){
    if(this.frames){this.exitTimeline();return;}
    this.reserveOpen=false;
    const token=++this.sequence;
    try{
      const frames=await this.timelineRequest();
      if(token!==this.sequence||this.tab!=="mesh")return;
      this.frames=frames;this.position=frames.length;
    }catch{
      if(token!==this.sequence)return;
      this.frames=[];this.timeError=tr("Verlauf nicht verfügbar","History unavailable");
    }
    this.render(true);
  }
  async seek(index){
    const token=++this.sequence;
    if(index>=this.frames.length){this.exitTimeline();return;}
    const frame=this.frames[index];
    try{
      const copy=await this.timelineRequest(frame.time);
      if(token!==this.sequence)return;
      const at=Date.parse(frame.time);
      const before=row=>Date.parse(row.time)<=at;
      this.position=index;this.replay=true;this.reserveOpen=false;this.timeError="";
      this.hideDeviceHover();
      if(index===this.frames.length-1)this.stopPlayback();
      this.snapshot={...copy,at,version:this.live.version,history:(this.live.history||[]).filter(before),events:(this.live.events||[]).filter(before)};
      if(this.playing)this.playTimer=setTimeout(()=>this.seek(index+1),3100);
    }catch{
      if(token!==this.sequence)return;
      this.stopPlayback();this.timeError=tr("Aufnahme nicht verfügbar","Snapshot unavailable");this.render(true);
    }
  }
  bindTools(root){
    const byId=id=>root.getElementById(id);
    if(!byId("zoom-in"))return;
    const viewport=root.querySelector(".mesh-scroll");
    const zoom=(step,event)=>{
      const factor=Math.max(.5,Math.min(2,Math.round((step?this.zoom+step:1)*10)/10));
      if(factor===this.zoom)return;
      const previous=this.meshGraph;
      this.visual.fitted=false;
      this.zoom=factor;
      byId("zoom-reset").textContent=Math.round(factor*100)+"%";
      if(!viewport)return;
      this.hideDeviceHover();
      const bounds=viewport.getBoundingClientRect();
      const x=event?event.clientX-bounds.left:bounds.width/2,y=event?event.clientY-bounds.top:bounds.height/2;
      const stage=viewport.querySelector(".mesh-stage").getBoundingClientRect();
      const fx=(bounds.left+x-stage.left)/previous.width;
      const row=(bounds.top+y-stage.top-82)/previous.pitch;
      this.render(true);
      viewport.scrollTo(fx*this.meshGraph.width-x,82+row*this.meshGraph.pitch-y);
    };
    if(viewport)viewport.onwheel=e=>{if(e.ctrlKey||e.altKey||this.diag.edit){e.preventDefault();zoom(e.deltaY<0 ? .1 : -.1,e);}};
    byId("zoom-in").onclick=()=>zoom(.1);
    byId("zoom-out").onclick=()=>zoom(-.1);
    byId("zoom-reset").onclick=()=>zoom(0);
    byId("fullscreen").onclick=async()=>{
      try{if(this.matches(":fullscreen"))await document.exitFullscreen();else await this.requestFullscreen();}
      catch{this.classList.toggle("expanded");}
    };
    byId("time-toggle").onclick=()=>this.openTimeline();
    if(!this.frames)return;
    byId("live").onclick=()=>this.exitTimeline();
    root.querySelector(".time-track input").value=this.replay?this.position:this.frames.length;
    root.querySelector(".time-track input").oninput=e=>{
      this.stopPlayback();this.seek(Number(e.target.value));
    };
    byId("play").onclick=()=>{
      if(this.playing){this.sequence++;this.stopPlayback();this.render(true);return;}
      this.playing=true;
      this.seek(this.position>=this.frames.length-1?0:this.position+1);
    };
  }
  partitionStrip(){
    const nets=this.data.partitions||[];
    const colors=["#95b8e4","#d8a1cd","#80cabb","#e6af79","#b1a3e5"];
    const members=new Map();
    const lines=nets.map((net,index)=>{
      const labels={
        single:tr("Gemeinsame Partition","Shared partition"),
        limited:tr("Nur eine Messung","One device measured"),
        split:tr("Mehrere Partitionen","Multiple partitions"),
        persistent:tr("Anhaltende Aufteilung","Persistent split")
      };
      const tone={single:"good",limited:"muted",split:"warn",persistent:"bad"}[net.state]||"muted";
      const items=net.groups.map((g,i)=>{
        const color=colors[i%colors.length];
        const scope=net.network+"/"+g.id;
        const leaders=[];
        const leader=g.members.find(m=>m.leader);
        const tone=leader?.tone||"muted";
        for(const m of g.members){
          members.set(m.id,{scope,color,leader:m.leader,tone,health:leaderLabel(leader),grouped:net.groups.length>1});
          if(m.leader)leaders.push(this.data.devices.find(d=>d.id===m.id)?.name||"Leader");
        }
        const hint=tr("Partition filtern","Filter partition")+" · "+scope+(leaders.length?" · Leader "+leaders.join(", ")+" / "+leaderLabel(leader):"");
        return '<button type="button" class="scope-chip" style="--group:'+color+'" data-scope="'+esc(scope)+'" title="'+esc(hint)+'" aria-label="'+esc(hint)+'" aria-pressed="'+(this.filter===scope)+'">'+
          '<i></i>'+esc(g.id)+'<b>'+g.members.length+'</b>'+(leaders.length?'<ha-icon style="color:var(--'+tone+')" icon="mdi:crown-outline"></ha-icon>':'')+'</button>';
      }).join("");
      return '<div class="part-line"><span style="color:var(--'+tone+')" title="'+esc(net.network)+'">'+
        (nets.length>1?esc(net.network.slice(-6))+" · ":"")+labels[net.state]+
        (net.scans?" · "+net.scans+"×":"")+'</span>'+items+'</div>';
    });
    const total=this.data.devices.filter(d=>!d.reserve&&d.thread).length;
    const fallback=this.data.devices.filter(d=>confirmedLeader(d)&&!members.get(d.id)?.leader);
    for(const device of fallback){
      lines.push('<span class="part-pending"><ha-icon style="--mdc-icon-size:14px" icon="mdi:crown-outline"></ha-icon> Leader '+esc(device.name)+' \u00b7 '+tr("Partitionszuordnung offen","Partition pending")+'</span>');
    }
    if(total&&!fallback.length&&![...members.values()].some(m=>m.leader)){
      lines.push('<span class="part-pending">'+tr("Leader aktuell unbekannt","Leader currently unknown")+'</span>');
    }
    if(total>members.size)lines.push('<span class="part-pending">'+(total-members.size)+' '+tr("ohne aktuelle Bestätigung","without current confirmation")+'</span>');
    return {members,html:lines.length?'<div class="partition-strip">'+lines.join("")+'</div>':""};
  }
  mesh(){
    const strip=this.partitionStrip();
    const all=this.data.devices||[];
    const active=all.filter(d=>!d.reserve);
    const bench=all.filter(d=>d.reserve);
    const build=visible=>topology(active,true,this.data.discovery?.services||[],this.meshWidth,visible,this.zoom);
    const full=build();
    this.diag.prepare(full);
    const filter=this.status;
    const offline=[...full.nodes.values()].filter(n=>n.device?.status==="offline").map(n=>n.key);
    const groups={offline,weak:[...full.weakPaths.keys()],border:full.columns[2].map(n=>n.key)};
    const score=this.data.health?.score;
    const tiles=[
      ["score","Health Score",score??"–","heart-pulse",scoreTone(score)],
      ["all",tr("Matter-Geräte","Matter devices"),active.length,"devices","tile-neutral"],
      ["offline",tr("Nicht verfügbar","Unavailable"),offline.length,"lan-disconnect","bad"],
      ["weak",tr("Schwacher Pfad","Weak path"),groups.weak.length,"signal-cellular-1","bad"],
      ["border","Border Router",groups.border.length,"router-wireless","good"],
      ["issues",tr("Störungen","Issues"),this.warnings,"alert-circle-outline",this.warnings?"bad":"good"]
    ].map(([id,label,count,icon,tone])=>'<button type="button" class="mesh-tile" data-filter-mesh="'+id+'" aria-pressed="'+((this.panel||filter)===id)+'" style="--tone:var(--'+tone+')"><ha-icon aria-hidden="true" icon="mdi:'+icon+'"></ha-icon><span class="tile-label">'+label+'</span><span class="tile-value"><b>'+count+'</b>'+(id==="all"?'<span class="tile-note">'+tr('inkl. <span>Thread-Router</span>','incl. <span>Thread routers</span>')+'</span>':'')+'</span></button>').join("");
    const reserveTile='<button type="button" class="mesh-tile reserve-tile'+(this.reserveFeedback?" drop-confirmed":"")+'" id="reserve-tile" data-filter-mesh="reserve" data-reserve-drop="true" aria-haspopup="dialog" aria-controls="reserve-popover" aria-expanded="'+this.reserveOpen+tr('" title="Gerät hier ablegen oder Reserve öffnen"><ha-icon aria-hidden="true" icon="mdi:archive-outline"></ha-icon><span class="tile-label">Reserve</span><span class="drop-label">Hier ablegen</span><b>','" title="Drop device here or open reserve"><ha-icon aria-hidden="true" icon="mdi:archive-outline"></ha-icon><span class="tile-label">Reserve</span><span class="drop-label">Drop here</span><b>')+bench.length+'</b></button>';
    const filters=tr('<div class="filters"><input id="filter" type="search" placeholder="Gerät, Raum, Modell, Parent oder Entität suchen" aria-label="Geräte suchen" value="','<div class="filters"><input id="filter" type="search" placeholder="Search device, room, model, parent or entity" aria-label="Search devices" value="')+esc(this.filter)+tr('"><select id="status" aria-label="Geräte filtern">','"><select id="status" aria-label="Filter devices">')+["all","weak","border","online","offline","partial","unknown"].map(v=>'<option value="'+v+'" '+(!this.diag.group&&v===this.status?"selected":"")+'>'+ (v==="all"?tr("Alle aktiven Geräte","All active devices"):v==="weak"?tr("Schwacher Pfad","Weak path"):v==="border"?"Border Router":txt(v))+'</option>').join("")+this.diag.filterOptions()+'</select></div>';
    const header='<div class="status-region"><div class="mesh-tiles">'+tiles+(this.replay?'':reserveTile)+'</div>'+ (this.replay?'':this.reservePopover(bench))+'</div>'+(this.panel?this.panel==="score"?this.diag.coverage()+this.healthChart()+this.findings(true):this.findings(false):"")+
      '<div class="tools">'+filters+this.meshTools()+'</div>'+this.timeBar()+this.diag.compareControls();
    const query=this.filter.trim().toLowerCase();
    const matches=[...full.nodes.values()].filter(n=>{
      const d=n.device;
      if(!this.diag.matches(n))return false;
      if(groups[filter]?!groups[filter].includes(n.key):filter!=="all"&&d?.status!==filter)return false;
      return [n.label,n.host,n.network,strip.members.get(d?.id)?.scope,d?.area,d?.manufacturer,d?.model,d?.thread?.parent,...(d?.entities||[]).map(e=>e.id)].join(" ").toLowerCase().includes(query);
    });
    let graph=full;
    if(filter!=="all"||query||this.diag.group||this.diag.mode==="issues"){
      const visible=new Set(matches.map(n=>n.key));
      if(filter!=="border")for(const {key} of matches){
        for(const peer of focusPath(full,key).nodes)if(full.nodes.get(peer)?.column>0)visible.add(peer);
      }
      graph=build(visible);
    }
    this.diag.layout(graph);
    this.visual.prepare(graph);
    this.meshGraph=graph;
    const selected=graph.nodes.get(this.meshSelected);
    if(!selected)this.meshSelected=null;
    if(!graph.nodes.has(this.hoverKey))this.hoverKey=null;
    graph.focus=focusPath(graph,this.hoverKey||this.meshSelected);
    const recent=[...(this.meshChanges||[])].filter(([,start])=>performance.now()-start<3000);
    const nodes=[...graph.nodes.values()].filter(node=>!graph.separateKeys?.has(node.key)).map(node=>{
      const {device,key,x,y,column,label}=node;
      const status=device?.status;
      const count=[...graph.edges.values()].filter(edge=>edge.to===key&&edge.kind==="parent").length;
      const subtitle=status?txt(status):node.discoveryOnly?tr("Per mDNS entdeckt","Discovered via mDNS"):node.network?esc(node.network):column===2?"Border Router":tr("Thread-Router","Thread routers");
      const details=[device?.area?esc(device.area):"",subtitle,count?count+tr(" direkt"," direct"):""].filter(Boolean).join(" · ");
      const changed=recent.some(([edge])=>edge.startsWith(key+">")||edge.endsWith(">"+key));
      const model=label+" "+(device?.model||"");
      const icon=column===2?"router-wireless":/plug|grillplats/i.test(model)?"power-socket-eu":column===1?"access-point-network":/motion|myggspray/i.test(model)?"motion-sensor":/door|myggbett/i.test(model)?"door":/water|klippbok/i.test(model)?"water-alert-outline":/bulb|light/i.test(model)?"lightbulb-outline":/taster|button/i.test(model)?"gesture-tap-button":"chip";
      node.icon=icon;
      const problems=graph.weakPaths.has(key);
      const path=column===2?null:pathStatus(device?.thread);
      const badge=path&&path.tone!=="neutral"?'<span class="route-grade '+path.tone+'-text">'+path.label+(path.alternative?' <span class="warn-text">ⓘ</span>':'')+'</span>':"";
      let title=node.host?label+"\nHostname: "+node.host:label;
      const secondary=status?'<small class="mesh-meta"><span class="node-area">'+[device?.area?esc(device.area):"",count?count+tr(" direkt"," direct"):""].filter(Boolean).join(" · ")+'</span></small>':'<small>'+details+'</small>';
      const activity=node.service?.activity;
      const activityText=activityLabel(activity);
      const activityTone=activity?.state==="exchange"?"good":activity?.state==="quiet"?"warn":"muted";
      const indicator=activityText?'<i class="br-activity" aria-label="'+esc(activityText)+'" style="color:var(--'+activityTone+')"></i>':"";
      if(activityText)title+="\n"+activityText;
      let content='<span class="mesh-icon"><ha-icon aria-hidden="true" icon="mdi:'+icon+'"></ha-icon></span><span><strong>'+indicator+esc(label)+'</strong>'+secondary+badge+(node.host?'<small class="mesh-host">'+esc(node.host)+'</small>':'')+'</span>';
      if(node.dual){
        const incoming=[...full.edges.values()].filter(e=>e.to===key&&e.kind==="parent");
        const [radio,radioTone,reason]=routerState(device);
        const sub=radioTone==="good"?incoming.length+tr(" direkt"," direct"):radioTone==="warn"?reason:"";
        const tone=status==="offline"?"bad":status==="online"?"good":status==="partial"?"warn":"muted";
        node.radioTone=radioTone;
        node.radioStatus=radio;node.radioReason=reason;
        const children=incoming.length+tr(" direkt gemeldet"," directly reported");
        title=[label,device.area,"Matter: "+(labels()[status]||status),"Thread: "+radio,reason,children,path?.description].filter(Boolean).join("\n");
        content='<span class="function" style="--state:var(--'+tone+')"><span class="cap"><ha-icon aria-hidden="true" icon="mdi:'+icon+'"></ha-icon>Matter<em>'+esc(device.area||"")+'</em></span><strong>'+esc(label)+'</strong></span>'+
          '<span class="function radio" style="--state:var(--'+radioTone+')"><span class="cap"><ha-icon aria-hidden="true" icon="mdi:access-point-network"></ha-icon>Router</span><span class="state">'+esc(radio)+'</span>'+(sub?'<small>'+esc(sub)+'</small>':badge)+'</span>';
      }
      const partition=strip.members.get(device?.id);
      if(partition){
        title+="\nPartition "+partition.scope.split("/")[1]+(partition.leader?" · Leader / "+partition.health:"");
        if(partition.grouped)content+='<i class="part-rail" style="--group:'+partition.color+'"></i>';
      }
      if(partition?.leader||confirmedLeader(device)){
        const health=partition?.leader?partition.health:leaderLabel(null);
        const tone=partition?.leader?partition.tone:"muted";
        if(!partition?.leader)title+="\nLeader / "+health;
        content+='<ha-icon aria-hidden="true" class="part-leader" style="color:var(--'+tone+')" title="'+esc(health)+'" icon="mdi:crown-outline"></ha-icon>';
      }
      if(device?.battery!=null&&device.battery<=20){
        content+='<ha-icon class="low-battery" icon="mdi:battery-alert-variant-outline"></ha-icon>';
        title+=" · "+tr("Batterie","Battery")+" "+device.battery+" %";
      }
      if(!node.dual)title=[title,device?.area,status?labels()[status]:null,path?.description].filter(Boolean).join("\n");
      return '<button class="mesh-node'+(node.dual?" dual":"")+(changed?" changed":"")+(problems?" problem":"")+'" '+(status?'data-health="'+esc(status)+'" ':'')+'data-column="'+column+'" type="button" '+(device&&!this.demo&&!this.replay?'draggable="'+(!this.reserveBusy)+'" data-drag-device="'+esc(device.id)+'"':"")+' data-mesh-node="'+esc(key)+'" aria-pressed="'+(selected===node)+'" aria-label="'+esc(title)+'" '+this.diag.mark(node)+' style="left:'+x+'px;top:'+y+'px">'+content+this.visual.tag(node)+'</button>';
    }).join("");
    const legend=tr('<div class="mesh-legend"><span>◷ Zuletzt bekannt, unbestätigt</span><span><i></i>Parent</span><span>→ Gemeldeter Next Hop</span><span><i class="sample-route"></i>Redundante Route</span><span><i class="sample-neighbor"></i>Funknachbar</span><span class="good-text"><i></i>Gut</span><span class="warn-text"><i></i>Mittel</span><span style="color:var(--redundant)"><i></i>Schwach mit Alternative</span><span class="bad-text"><i></i>Schwach</span><span><i></i>Qualität unbekannt</span></div>','<div class="mesh-legend"><span>◷ Last known, unconfirmed</span><span><i></i>Parent</span><span>→ Reported next hop</span><span><i class="sample-route"></i>Redundant route</span><span><i class="sample-neighbor"></i>Radio neighbor</span><span class="good-text"><i></i>Good</span><span class="warn-text"><i></i>Moderate</span><span style="color:var(--redundant)"><i></i>Weak with alternative</span><span class="bad-text"><i></i>Weak</span><span><i></i>Unknown quality</span></div>');
    const headings=[tr("Matter-Endgeräte","Matter end devices"),tr("Thread-Router","Thread routers"),"Border Router"].map((label,index)=>'<span class="mesh-heading" style="left:'+graph.centers[index]+'px">'+label+'<b>'+graph.columns[index].length+'</b></span>').join("");
    const sections=graph.sections.map(s=>'<span class="diag-section" style="top:'+s.top+'px">'+esc(s.label)+'</span>').join("");
    const stage=nodes?'<div class="mesh-scroll"><div class="mesh-stage" style="width:'+graph.width+'px;height:'+graph.height+'px"><canvas aria-hidden="true" style="width:'+graph.width+'px;height:'+graph.height+'px"></canvas>'+headings+sections+nodes+'</div></div>':this.visual.separate.length?"":empty(filter==="all"?tr("Keine Matter-Geräte gefunden.","No Matter devices found."):tr("Keine Treffer für diesen Filter.","No matches for this filter."));
    return header+'<div class="mesh-grid"><section class="card mesh-card">'+this.diag.notice()+this.visual.strip()+strip.html+legend+stage+'</section></div>'+this.diag.drawer();
  }
  changeReserve(device_id,reserve){
    if(this.demo||this.replay||this.reserveBusy)return;
    this.meshSelected=null;
    this.dispatchEvent(new CustomEvent("reserve-change",{detail:{device_id,reserve}}));
  }
  bindLinkHover(canvas,viewport){
    const popup=this.shadowRoot.getElementById("link-hover");
    let active=null;
    const hide=()=>{
      active=null;
      popup.hidden=true;
      canvas.style.cursor="";
    };
    canvas.onpointerleave=canvas.onpointercancel=viewport.onscroll=hide;
    canvas.onpointermove=event=>{
      const edge=linkAt(this.meshGraph,event.offsetX,event.offsetY);
      if(event.buttons||this.diag.link||!edge||event.pointerType==="touch"||this.dragDevice||this.reserveOpen||this.meshSelected){
        hide();
        return;
      }
      if(edge!==active){
        active=edge;
        canvas.style.cursor="help";
        const {readings,note}=edge.badge;
        popup.innerHTML=readings.map(({source,peer,labels,details,value,lqi,quality})=>{
          const signal=({good:"good",medium:"warn",weak:"bad"})[quality]||"muted";
          return `<section class="link-reading">
            <span class="hover-kind">${esc(labels.join(" · "))}</span>
            <div class="link-route"><span>${esc(source)}</span><b>→</b><span>${esc(peer)}</span></div>
            <div class="link-metrics">
              <div><small>LQI</small><strong>${esc(lqi)}</strong></div>
              <div class="signal" style="--signal:var(--${signal})"><small>RSSI</small>
                <strong>${esc(value)}</strong><small>dBm</small></div>
            </div>
            <div class="link-details">${details.map(text=>`<span>${esc(text)}</span>`).join("")}</div>
          </section>`;
        }).join("")+(note?`<div class="link-note">${esc(note)}</div>`:"");
        popup.hidden=false;
        popup.style.zoom=1;
        if(popup.scrollHeight>window.innerHeight-24)popup.style.zoom=(window.innerHeight-26)/popup.scrollHeight;
      }
      const {width,height}=popup.getBoundingClientRect();
      const {clientX:x,clientY:y}=event;
      const left=x+width+28<=window.innerWidth?x+16:x-width-16;
      const top=y+height+28<=window.innerHeight?y+16:y-height-16;
      popup.style.left=Math.max(12,Math.min(window.innerWidth-width-12,left))+"px";
      popup.style.top=Math.max(12,Math.min(window.innerHeight-height-12,top))+"px";
    };
  }
  highlightLinks(key){
    this.hoverKey=key;
    if(!this.meshGraph||!this.isConnected)return;
    this.meshGraph.focus=focusPath(this.meshGraph,key||this.meshSelected);
    cancelAnimationFrame(this.meshFrame);
    this.meshFrame=requestAnimationFrame(()=>this.drawMesh());
  }
  hideDeviceHover(){
    this.meshSelected=null;
    this.highlightLinks(null);
    const popup=this.shadowRoot.getElementById("mesh-hover");
    if(popup)popup.hidden=true;
    this.shadowRoot.querySelectorAll("[data-mesh-node][aria-pressed=true]").forEach(el=>{
      el.setAttribute("aria-pressed","false");
      el.removeAttribute("aria-describedby");
    });
  }
  showDeviceHover(){
    const popup=this.shadowRoot.getElementById("mesh-hover");
    const anchor=[...this.shadowRoot.querySelectorAll("[data-mesh-node]")].find(b=>b.dataset.meshNode===this.meshSelected);
    const node=this.meshGraph?.nodes.get(this.meshSelected);
    if(!popup||!anchor||!node||this.tab!=="mesh"||this.dragDevice||this.reserveOpen){this.hideDeviceHover();return;}
    const r=anchor.getBoundingClientRect();
    const viewport=this.shadowRoot.querySelector(".mesh-scroll")?.getBoundingClientRect();
    const vw=window.innerWidth,vh=window.innerHeight;
    if(r.bottom<0||r.top>vh||r.right<0||r.left>vw||(viewport&&(r.right<=viewport.left||r.left>=viewport.right||r.bottom<=viewport.top||r.top>=viewport.bottom))){this.hideDeviceHover();return;}
    popup.innerHTML=deviceHover(node,this.meshGraph,this.data)+'<button class="button open-diagnosis" style="pointer-events:auto;margin-top:8px">'+tr("Diagnose öffnen","Open diagnostics")+'</button>';
    popup.querySelector(".open-diagnosis").onclick=()=>{
      this.diag.selected=this.meshSelected;
      this.diag.link=null;
      this.render();
    };
    popup.hidden=false;
    popup.style.zoom=1;
    if(popup.scrollHeight>vh-24)popup.style.zoom=(vh-26)/popup.scrollHeight;
    const {width:w,height:h}=popup.getBoundingClientRect();
    let x=r.right+12;
    if(x+w>vw-12)x=r.left-w-12;
    let y=r.top+(r.height-h)/2;
    if(x<12){x=r.left+(r.width-w)/2;y=r.bottom+10;if(y+h>vh-12)y=r.top-h-10;}
    popup.style.left=Math.max(12,Math.min(vw-w-12,x))+"px";
    popup.style.top=Math.max(12,Math.min(vh-h-12,y))+"px";
    anchor.setAttribute("aria-describedby","mesh-hover");
  }
  drawMesh(){
    if(document.hidden||!this.isConnected)return;
    const canvas=this.shadowRoot.querySelector(".mesh-stage canvas");
    if(!canvas||!this.meshGraph)return;
    const reduced=globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const changing=drawTopology(canvas,this.meshGraph,this.hoverKey||this.meshSelected,this.meshChanges||new Map(),performance.now(),reduced);
    if(this.visual.draw(canvas)||changing){
      this.meshFrame=requestAnimationFrame(()=>this.drawMesh());
    }
  }
  thread(){
    const heads=[tr("Gerät","Device"),tr("Raum","Room"),tr("Netz-ID","Network ID"),"Partition (hex)"];
    const rows=(this.data.devices||[]).filter(d=>d.thread?.mesh_scope).map(d=>
      [d.name||"-",d.area||"-",d.thread.network_id||"-",d.thread.mesh_scope.split("/")[1]||"-"].map(String));
    const filters=this.partitionFilters??=heads.map(()=>new Set());
    const terms=(this.partitionQuery||"").toLowerCase().split(/\s+/).filter(Boolean);
    const matches=rows.filter(row=>terms.every(t=>row.join(" ").toLowerCase().includes(t)));
    const passes=(row,skip)=>filters.every((set,i)=>i===skip||!set.size||set.has(row[i]));
    const result=matches.filter(row=>passes(row));
    const sort=this.partitionSort??={column:null,desc:false};
    if(sort.column!=null){
      const i=sort.column;
      const collator=new Intl.Collator(locale(),{numeric:true,sensitivity:"base"});
      const hex=v=>/^[0-9a-f]+$/i.test(v);
      result.sort((a,b)=>{
        const x=a[i],y=b[i];
        if(x==="-"||y==="-")return Number(x==="-")-Number(y==="-");
        const order=i>=2&&hex(x)&&hex(y)?Number(BigInt("0x"+x)-BigInt("0x"+y)):collator.compare(x,y);
        return sort.desc?-order:order;
      });
    }
    const col=this.partitionColumn;
    const buttons=heads.map((h,i)=>'<button type="button" data-col="'+i+'" aria-expanded="'+(i===col)+'" class="'+(filters[i].size?"active":"")+'">'+(i===3?"Partition":h)+(filters[i].size?" · "+filters[i].size:"")+'</button>').join("");
    let menu="";
    if(col!=null){
      const counts=new Map();
      for(const row of matches)if(passes(row,col))counts.set(row[col],(counts.get(row[col])||0)+1);
      const values=[...new Set([...rows.map(r=>r[col]),...filters[col]])].sort((a,b)=>a.localeCompare(b,locale(),{numeric:true}));
      menu='<div class="part-menu" role="group" aria-label="'+heads[col]+'">'+values.map(v=>
        '<label class="part-choice"><input type="checkbox" value="'+esc(v)+'" '+(filters[col].has(v)?"checked":"")+'><span>'+esc(v)+'</span><small>'+(counts.get(v)||0)+'</small></label>').join("")+'</div>';
    }
    const tags=filters.flatMap((set,i)=>[...set].map(v=>'<button class="part-chip" data-remove="'+i+'" value="'+esc(v)+'">'+heads[i]+' · '+esc(v)+' ×</button>')).join("");
    const search=tr("Alle Spalten durchsuchen","Search all columns");
    return '<section class="card partitions"><div class="part-head"><h2>'+tr("Gemeldete Partitionen","Reported partitions")+'</h2><span class="part-count" aria-live="polite">'+result.length+' / '+rows.length+'</span></div>'+
      '<div class="part-bar"><label class="part-search"><ha-icon icon="mdi:magnify"></ha-icon><input type="search" id="part-query" aria-label="'+search+'" placeholder="'+search+'" value="'+esc(this.partitionQuery||"")+'"></label><div class="part-actions">'+buttons+menu+'</div></div>'+
      '<div class="part-tags">'+(tags||terms.length?'<button class="part-clear">'+tr("Zurücksetzen","Reset")+'</button>':"")+tags+'</div>'+
      (result.length?table(heads,result.map(row=>row.map(esc)),sort):empty(rows.length?tr("Keine passenden Partitionen.","No matching partitions."):tr("Keine Partitionen gemeldet.","No partitions reported.")))+'</section>';
  }
  bindPartitions(root){
    const input=root.getElementById("part-query");
    if(!input)return;
    const update=()=>{
      this.render(true);
      root.querySelector(".table-wrap")?.scrollTo(0,0);
    };
    root.querySelectorAll("[data-sort]").forEach(button=>button.onclick=()=>{
      const column=Number(button.dataset.sort);
      this.partitionSort={column,desc:this.partitionSort.column===column&&!this.partitionSort.desc};
      this.partitionColumn=null;
      update();
    });
    input.oninput=()=>{this.partitionQuery=input.value;this.partitionColumn=null;update();};
    root.querySelectorAll("[data-col]").forEach(b=>b.onclick=()=>{
      const i=Number(b.dataset.col);
      this.partitionColumn=this.partitionColumn===i?null:i;
      update();
    });
    root.querySelectorAll(".part-choice input").forEach(box=>{
      box.checked=this.partitionFilters[this.partitionColumn].has(box.value);
      box.onchange=()=>{
        const set=this.partitionFilters[this.partitionColumn];
        if(box.checked)set.add(box.value);else set.delete(box.value);
        update();
      };
    });
    root.querySelectorAll("[data-remove]").forEach(b=>b.onclick=()=>{
      this.partitionFilters[b.dataset.remove].delete(b.value);
      this.partitionColumn=null;update();
    });
    const clear=root.querySelector(".part-clear");
    if(clear)clear.onclick=()=>{
      this.partitionFilters=null;this.partitionColumn=null;
      this.partitionQuery=input.value="";update();input.focus();
    };
  }
  chartMarkup(){return tr('<canvas class="chart" id="chart" aria-label="Health Score Verlauf 0 bis 100"></canvas><div class="chart-label"><span id="chartStart">–</span><span id="chartEnd">–</span></div>','<canvas class="chart" id="chart" aria-label="Health score history 0 to 100"></canvas><div class="chart-label"><span id="chartStart">–</span><span id="chartEnd">–</span></div>');}
  healthChart(){
    return tr('<section class="card section"><div class="cardhead"><h2>Health-Verlauf</h2><select id="range" aria-label="Zeitbereich">','<section class="card section"><div class="cardhead"><h2>Health history</h2><select id="range" aria-label="Time range">')+["1","6","24","48"].map(v=>'<option value="'+v+'" '+(this.range===v?"selected":"")+'>'+v+' h</option>').join("")+'</select></div>'+this.chartMarkup()+'</section>';}
  history(){
    const e=[...(this.data.events||[])].filter(x=>!this.diag.eventId||x.device_id===this.diag.eventId).reverse();return tr('<section class="card"><div class="cardhead"><h2>Ereignisprotokoll</h2><span class="meta">','<section class="card"><div class="cardhead"><h2>Event log</h2><span class="meta">')+e.length+tr(' Ereignisse</span></div>',' Events</span></div>')+(this.diag.eventId?this.diag.focusButton({device_id:this.diag.eventId})+' <button class="button" data-action="clear">'+tr("Alle Ereignisse","All events")+'</button>':"")+(e.length?table([tr("Zeit","Time"),tr("Stufe","Level"),tr("Objekt","Object"),tr("Ereignis","Event"),"Mesh"],e.map(x=>[esc(stamp(x.time)),tag(x.level),esc([x.subject,this.data.devices?.find(d=>d.id===x.device_id)?.area].filter(Boolean).join(" · ")),esc(x.kind==="availability"?x.detail.split(" → ").map(v=>labels()[v]??v).join(" → "):diagnosticText(x.detail)),this.diag.focusButton(x)])):empty(tr("Noch keine Ereignisse erfasst.","No events recorded yet.")))+'</section>';}
  draw(){const canvas=this.shadowRoot.getElementById("chart");if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;
    const rect=canvas.getBoundingClientRect();const w=rect.width,h=rect.height;if(w<10||h<10)return;const ratio=devicePixelRatio||1;canvas.width=w*ratio;canvas.height=h*ratio;ctx.scale(ratio,ratio);
    const palette=getComputedStyle(canvas);
    const color=palette.getPropertyValue("--muted").trim()||"#8ba3b5";const border=palette.getPropertyValue("--border").trim()||"#577";ctx.font="11px system-ui";ctx.fillStyle=color;ctx.strokeStyle=border;
    const left=34,right=w-12,top=10,bottom=h-14;for(const tick of [0,25,50,75,100]){const y=bottom-(tick/100)*(bottom-top);ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();ctx.fillText(String(tick),1,y+3);}
    const end=this.data.at??Date.now(),start=end-Number(this.range)*3600000;const rows=(this.data?.history||[]).filter(x=>Date.parse(x.time)>=start&&Date.parse(x.time)<=end);
    this.shadowRoot.getElementById("chartStart").textContent=stamp(start);this.shadowRoot.getElementById("chartEnd").textContent=stamp(end);
    if(!rows.some(x=>Number.isFinite(x.score))){ctx.fillText(tr("Noch keine gemessenen Health-Werte","No measured health scores yet"),left+10,h/2);return;}
    const accent=ctx.createLinearGradient(0,top,0,bottom);
    for(const [offset,score] of [[0,100],[.1,90],[.1,89],[.3,70],[.3,69],[1,0]])
      accent.addColorStop(offset,palette.getPropertyValue("--"+scoreTone(score)).trim());
    ctx.strokeStyle=accent;ctx.fillStyle=accent;ctx.lineWidth=2;let last=null;for(const row of rows){if(!Number.isFinite(row.score)){last=null;continue;}const t=Date.parse(row.time),x=left+(t-start)/(end-start)*(right-left),y=bottom-Math.max(0,Math.min(100,row.score))/100*(bottom-top);if(last&&t-last.t<20*60000){ctx.beginPath();ctx.moveTo(last.x,last.y);ctx.lineTo(x,y);ctx.stroke();}ctx.beginPath();ctx.fillStyle=palette.getPropertyValue("--"+scoreTone(row.score)).trim();ctx.arc(x,y,1.7,0,Math.PI*2);ctx.fill();last={x,y,t};}}
  render(incremental=false){if(this.dragDevice)return;if(!incremental)this.hideDeviceHover();const d=this.data;const root=this.shadowRoot;
    const detailState=new Map([...root.querySelectorAll("details[data-key]")].map(x=>[x.dataset.key,x.open]));
    const scrolls=[...root.querySelectorAll(".table-wrap")].map(x=>[x.scrollLeft,x.scrollTop]);
    this.warnings=(d?.health?.findings||[]).filter(f=>f.level!=="info").length+(this.advice||[]).filter(f=>f.level!=="info").length;
    const tabs=[["mesh","Mesh"],["thread","Thread"],["events",tr("Ereignisse","Events")],["stats",tr("Statistik","Statistics")]];
    const meshScroll=root.querySelector(".mesh-scroll");
    const meshPosition=meshScroll?[meshScroll.scrollLeft,meshScroll.scrollTop]:null;
    cancelAnimationFrame(this.meshFrame);
    const mode = this.visual.wall?"dark pulse-wall":(this.darkMode ?? themeQuery?.matches) ? "dark" : "light";
    const navigation = tr('<nav aria-label="Diagnosebereiche">','<nav aria-label="Diagnostic sections">')+tabs.map(([k,label])=>'<button data-tab="'+k+'" class="'+(this.tab===k?"active":"")+'" aria-pressed="'+(this.tab===k)+'" aria-label="'+label+'" title="'+label+'">'+('<ha-icon aria-hidden="true" icon="mdi:'+navIcons[k]+'"></ha-icon><span>'+label+'</span>'+(k==="mesh"&&this.warnings?'<b class="nav-count">'+this.warnings+'</b>':''))+'</button>').join("")+'</nav>';
    const markup='<style>'+styles+diagnosticStyles+visualStyles+'</style><main'+(' class="engelsoft '+mode+(this.tab==="mesh"?"":" table-view")+'"')+'>'+'<div class="shell">'+navigation+'<div class="workspace">'+'<header><div class="brand">'+'<div>' +'<p class="subtitle">Matter &amp; Thread</p><h1>Engelsoft ThreadWatch</h1>'+tr('</div></div><div class="actions"><span class="meta">Stand: ','</div></div><div class="actions"><span class="meta">Updated: ')+esc(stamp(d?.updated_at))+'</span><span class="scan-status" id="scan-status" role="status"></span><button class="button" id="export" '+(!d?"disabled":"")+tr(' aria-label="JSON exportieren"><svg class="action-icon" aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>JSON exportieren</button><button class="button primary" id="refresh" aria-label="Aktualisieren"><svg class="action-icon" aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 5v6h-6M20 11a8 8 0 1 0-1.6 6"/></svg>Aktualisieren</button></div></header>',' aria-label="Export JSON"><svg class="action-icon" aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>Export JSON</button><button class="button primary" id="refresh" aria-label="Refresh"><svg class="action-icon" aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 5v6h-6M20 11a8 8 0 1 0-1.6 6"/></svg>Refresh</button></div></header>')+
    (this.error?'<div class="notice error" role="alert">'+esc(this.error)+(d?tr(" · Letzter bekannter Stand bleibt sichtbar."," · Last known snapshot remains visible."):"")+'</div>':'')+
    (!d?empty(tr("Diagnosedaten werden geladen …","Loading diagnostics …")):this.tab==="mesh"?this.mesh():this.tab==="thread"?this.thread():this.tab==="stats"?this.diag.stats():this.history())+
    '<p class="footer">ThreadWatch '+esc(d?.version??"0.1.0")+tr(' · Lokale Diagnose. Die Reserve ändert nur die Überwachung. Daten können private Netzwerkadressen und Gerätenamen enthalten.</p>',' · Local diagnostics. Reserve only affects monitoring. Data may contain private network addresses and device names.</p>')+'</div></div><aside class="mesh-hover" id="mesh-hover" role="tooltip" hidden></aside><aside class="mesh-hover link-hover" id="link-hover" role="tooltip" hidden></aside></main>';

    if(incremental&&root.firstChild){
      const template=document.createElement("template");
      template.innerHTML=markup;
      patchChildren(root,template.content);
    }else root.innerHTML=markup;
    this.updateScanStatus();
    const reserveTile=root.querySelector("#reserve-tile");
    if(reserveTile){
      reserveTile.onclick=()=>{this.hideDeviceHover();this.setReservePopover(!this.reserveOpen,true);};
      root.querySelector(".close-reserve").onclick=()=>this.setReservePopover(false,true);
    }
    const main=root.querySelector("main");
    main.onclick=event=>{
      if(this.partitionColumn!=null&&!event.target.closest(".part-actions")){
        this.partitionColumn=null;
        if(this.tab==="thread")this.render(true);
      }
      if(this.reserveOpen&&!event.composedPath().some(el=>el.id==="reserve-tile"||el.id==="reserve-popover"))
        this.setReservePopover(false);
    };
    main.onkeydown=event=>{
      if(event.key==="Escape"&&this.partitionColumn!=null){
        const i=this.partitionColumn;
        this.partitionColumn=null;this.render(true);
        root.querySelector('[data-col="'+i+'"]')?.focus();return;
      }
      if(event.key==="Escape"&&(this.diag.selected||this.diag.link)){this.diag.action("close");return;}
      if(event.key==="Escape"){this.classList.remove("expanded");this.hideDeviceHover();if(this.reserveOpen){event.preventDefault();this.setReservePopover(false,true);}}
    };
    root.querySelectorAll("[data-reserve-id]").forEach(button=>button.onclick=()=>{
      this.changeReserve(button.dataset.reserveId,false);
    });
    root.querySelectorAll("[data-drag-device]").forEach(card=>{
      card.ondragstart=event=>{
        if(this.reserveBusy||!event.dataTransfer||!this.data?.devices?.some(d=>d.id===card.dataset.dragDevice&&!d.reserve)){
          event.preventDefault();return;
        }
        this.hideDeviceHover();
        this.dragDevice=card.dataset.dragDevice;
        this.setReservePopover(false);
        reserveTile?.classList.add("drop-ready");
        event.dataTransfer.effectAllowed="move";
        event.dataTransfer.setData("text/plain",this.dragDevice);
      };
      card.ondragend=()=>{if(this.dragDevice){this.clearReserveDrag();this.render(true);}};
    });
    if(reserveTile){
      const valid=()=>!this.reserveBusy&&this.dragDevice&&this.data?.devices?.some(d=>d.id===this.dragDevice&&!d.reserve);
      reserveTile.ondragover=event=>{if(valid()){event.preventDefault();event.dataTransfer.dropEffect="move";reserveTile.classList.add("drop-over");}};
      reserveTile.ondragleave=event=>{if(!reserveTile.contains(event.relatedTarget))reserveTile.classList.remove("drop-over");};
      reserveTile.ondrop=event=>{
        if(!valid())return;
        event.preventDefault();
        event.stopPropagation();
        const id=this.dragDevice;
        this.clearReserveDrag();
        this.changeReserve(id,true);
      };
    }
    root.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{this.reserveOpen=false;if(this.frames)this.exitTimeline();if(this.demo)this.visual.action("demo");this.tab=b.dataset.tab;this.diag.link=this.diag.selected=null;this.diag.eventId=null;this.render();if(this.tab==="stats")this.diag.load();});
    root.querySelectorAll("[data-mesh-node]").forEach(button=>{
      const key=button.dataset.meshNode;
      button.onpointerenter=event=>{
        if(event.pointerType!=="touch"&&!this.dragDevice&&!this.reserveOpen)this.highlightLinks(key);
      };
      button.onfocus=()=>{if(button.matches(":focus-visible"))this.highlightLinks(key);};
      button.onpointerleave=button.onblur=()=>{if(this.hoverKey===key)this.highlightLinks(null);};
      button.onclick=event=>{
        if(event.shiftKey||this.diag.selected||this.diag.link){this.diag.selected=key;this.diag.link=null;this.render();return;}
        const opening=this.meshSelected!==key;
        if(this.reserveOpen)this.setReservePopover(false);
        this.hideDeviceHover();
        if(opening){
          this.meshSelected=key;
          button.setAttribute("aria-pressed","true");
          this.showDeviceHover();
          const id=this.meshGraph.nodes.get(key)?.device?.id;
          if(id&&!this.demo&&!this.replay)this.detailRequest?.(id);
        }
        this.highlightLinks(button.matches(":hover")?key:null);
      };
      button.ondblclick=()=>{
        const id=this.meshGraph.nodes.get(key)?.device?.id;
        if(this.demo||this.replay||!id)return;
        this.hideDeviceHover();
        window.open("/config/devices/device/"+encodeURIComponent(id),"_blank","noopener");
      };
    });
    root.querySelectorAll("[data-filter-mesh]:not(#reserve-tile)").forEach(button=>button.onclick=()=>{
      const key=button.dataset.filterMesh;
      if(key==="issues"||key==="score")this.panel=this.panel===key?null:key;
      else{
        this.panel=null;
        this.diag.group="";
        this.status=this.status===key?"all":key;
        if(key==="all"){this.filter="";this.diag.group="";this.diag.mode="network";this.diag.failed=null;}
      }
      this.meshSelected=null;
      this.render();
      root.querySelector(".mesh-scroll")?.scrollTo(0,0);
      root.querySelector('[data-filter-mesh="'+key+'"]')?.focus({preventScroll:true});
    });
    this.meshResize?.disconnect();
    root.querySelectorAll(".scope-chip").forEach(chip=>chip.onclick=()=>{
      this.filter=this.filter===chip.dataset.scope?"":chip.dataset.scope;
      this.status="all";this.panel=null;this.meshSelected=null;
      this.hideDeviceHover();this.render(true);
    });
    this.bindTools(root);
    this.bindPartitions(root);
    const viewport=root.querySelector(".mesh-scroll");
    if(viewport){
      this.meshResize=new ResizeObserver(()=>{
        const width=Math.max(1200,viewport.clientWidth);
        if(viewport.isConnected&&width!==this.meshGraph.baseWidth){this.meshWidth=width;this.render();}
      });
      this.meshResize.observe(viewport);
    }
    const meshCanvas=root.querySelector(".mesh-stage canvas");
    if(meshCanvas){
      this.bindLinkHover(meshCanvas,viewport);
      meshCanvas.onclick=event=>{
        if(this.diag.panned&&event.pointerType!=="touch"){this.diag.panned=false;return;}
        const edge=linkAt(this.meshGraph,event.offsetX,event.offsetY);
        if(!edge&&!this.diag.link&&!this.diag.selected&&!this.meshSelected)return;
        this.diag.link=edge?.key;
        this.diag.selected=null;
        this.render();
      };
    }
    this.diag.bind(root);
    this.visual.bind(root);
    if(meshPosition&&!this.visual.wall)root.querySelector(".mesh-scroll")?.scrollTo(...meshPosition);
    root.getElementById("refresh").onclick=()=>this.dispatchEvent(new CustomEvent("refresh"));
    root.getElementById("export").onclick=()=>{if(!this.data)return;const u=URL.createObjectURL(new Blob([JSON.stringify(this.data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download="threadwatch-"+new Date().toISOString().slice(0,10)+".json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
    const filter=root.getElementById("filter"),status=root.getElementById("status");
    this.searchHint();
    if(filter)filter.oninput=()=>{
      const pos=filter.selectionStart;
      this.filter=filter.value;this.meshSelected=null;this.render();
      if(this.filter)this.shadowRoot.querySelector(".pulse-search")?.scrollIntoView({block:"nearest",inline:"center"});
      const next=root.getElementById("filter");next.focus({preventScroll:true});next.setSelectionRange(pos,pos);
    };
    if(status)status.onchange=()=>{
      this.diag.group=status.value.startsWith("group:")?status.value.slice(6):"";
      this.status=this.diag.group?"all":status.value;
      this.panel=null;this.meshSelected=null;
      this.render();
    };
    const range=root.getElementById("range");if(range)range.onchange=()=>{this.range=range.value;this.render();};
    root.querySelectorAll("details[data-key]").forEach(x=>{if(detailState.has(x.dataset.key))x.open=detailState.get(x.dataset.key);});
    root.querySelectorAll(".table-wrap").forEach((x,i)=>{if(scrolls[i]){x.scrollLeft=scrolls[i][0];x.scrollTop=scrolls[i][1];}});
    requestAnimationFrame(()=>this.draw());
    if(this.tab==="mesh")this.meshFrame=requestAnimationFrame(()=>this.drawMesh());
    if(this.meshSelected)this.showDeviceHover();
  }
}
if(!customElements.get("threadwatch-dashboard"))customElements.define("threadwatch-dashboard",ThreadWatchDashboard);
