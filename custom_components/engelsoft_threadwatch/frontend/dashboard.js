/** ThreadWatch shared UI -- local data only, no CDN. */
import {bestPath, connectionChanges, drawTopology, focusPath, linkTitle, reportedConnections, topology} from "./mesh.js?v=0.1.22";
const esc = value => String(value ?? "–").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const stamp = value => value ? new Date(value).toLocaleString("de-DE", {dateStyle:"short", timeStyle:"medium"}) : "–";
const val = value => value === null || value === undefined ? "–" : esc(value);
const signal = ({lqi, rssi}) => [lqi == null ? "" : "LQI " + esc(lqi), rssi == null ? "" : esc(rssi) + " dBm"].filter(Boolean).join(" · ") || "Keine Messwerte";
function pathStatus(thread){
  if(!thread)return null;
  const {quality,alternative}=bestPath(thread);
  const label={good:"Gut",medium:"Mittel",weak:"Schwach",unknown:"Offen"}[quality];
  const tone={good:"good",medium:"warn",weak:"bad",unknown:"neutral"}[quality];
  const description=quality==="unknown"?"Kein aktuell bewertbarer Gesamtpfad":
    "Bester bestätigter Pfad: "+label+(alternative?" · Schwache Alternativstrecke":"");
  return {tone,label,description,alternative};
}
const labels = {online:"Verfügbar",offline:"Nicht verfügbar",partial:"Teilweise verfügbar",unknown:"Unbekannt",ready:"Aktiv",starting:"Startet",error:"Fehler",connected:"Verbunden",disabled:"Nicht konfiguriert",unreachable:"Nicht erreichbar",stale:"Veraltet",unauthorized:"Token ungültig",incompatible:"Inkompatibel",measured:"Gemessen",ok:"Route vorhanden",no_route:"Keine Route",alert:"Störung",warning:"Hinweis",info:"Info"};
const txt = value => esc(labels[value] ?? value);
const tag = value => '<span class="tag '+(['online','connected','ready','ok','measured'].includes(value)?'good':['offline','alert','no_route','error','unreachable','unauthorized'].includes(value)?'bad':['partial','warning','stale'].includes(value)?'warn':'neutral')+'">'+txt(value)+'</span>';
const empty = text => '<div class="empty">'+esc(text)+'</div>';
const table = (heads, rows) => '<div class="table-wrap"><table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(cells=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';

const styles = `
:host{display:block;color:var(--primary-text-color,#e4edf7);font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;--bg:var(--primary-background-color,#101925);--panel:var(--card-background-color,#182433);--border:var(--divider-color,#293b4e);--muted:var(--secondary-text-color,#9baec2);--accent:#37b9ae;--bad:#ed7d83;--warn:#dfa958;--good:#54c9a8}
*{box-sizing:border-box}button,input,select{font:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
main{min-height:100vh;background:var(--bg);padding:clamp(16px,3%,34px);max-width:1800px;margin:auto}header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:24px}
.brand{display:flex;gap:14px;align-items:center}.brandmark{background:#236e72;color:#e4fffa;width:46px;height:46px;display:grid;place-items:center;border-radius:13px;font-weight:800;font-size:23px;border:1px solid #45a8a5}
h1{font-size:clamp(23px,3vw,31px);font-weight:680;letter-spacing:-.7px;margin:0}h2{font-size:17px;font-weight:650;margin:0 0 14px}h3{font-size:14px;margin:0 0 8px}p{margin:0}.subtitle,.meta,small{color:var(--muted);font-size:12px}
.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.button{border:1px solid var(--border);background:var(--panel);color:inherit;padding:9px 13px;border-radius:8px}.button:hover{border-color:var(--accent)}.button.primary{background:#237d76;color:white;border:1px solid #36968d}.button:disabled{opacity:.5;cursor:wait}
nav{display:flex;gap:6px;border-bottom:1px solid var(--border);margin-bottom:20px;overflow-x:auto}nav button{white-space:nowrap;padding:11px 16px;background:none;border:0;border-bottom:2px solid transparent;color:var(--muted)}nav button.active{border-bottom-color:var(--accent);color:var(--primary-text-color,#e4edf7);font-weight:650}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px;margin-bottom:18px}.metric,.card{background:var(--panel);border:1px solid var(--border);border-radius:13px;padding:18px;min-width:0}.metric .label{font-size:12px;color:var(--muted);font-weight:550}.metric .value{font-size:31px;font-weight:660;letter-spacing:-1px;margin:5px 0}.metric .sub{font-size:11px;color:var(--muted)}.good-text{color:var(--good)}.bad-text{color:var(--bad)}.warn-text{color:var(--warn)}
.score-track{height:5px;background:var(--border);border-radius:8px;overflow:hidden;margin-top:8px}.score-track i{height:100%;display:block;background:var(--accent);border-radius:8px}
.grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:16px;margin-bottom:16px}.section{margin-bottom:16px}.cardhead{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}.cardhead h2{margin:0}
.tag{display:inline-flex;font-size:11px;font-weight:600;white-space:nowrap;padding:3px 8px;line-height:1.55;border-radius:6px;border:1px solid var(--border);color:var(--muted)}.tag.good{color:var(--good);background:#47bb9a15;border-color:#47bb9a40}.tag.warn{color:var(--warn);background:#dca95e13;border-color:#dca95e40}.tag.bad{color:var(--bad);background:#ed7d8312;border-color:#ed7d8340}
.finding{border-left:3px solid var(--border);background:var(--bg);padding:12px 13px;margin:8px 0;border-radius:5px;display:grid;gap:4px}.finding.warning{border-left-color:var(--warn)}.finding.alert{border-left-color:var(--bad)}.finding .lead{display:flex;justify-content:space-between;gap:8px}.empty{padding:16px;color:var(--muted);background:var(--bg);border-radius:8px}
.coverage{display:grid;grid-template-columns:1fr 1fr;gap:8px}.coverage div{background:var(--bg);padding:9px 10px;border-radius:7px;display:flex;gap:8px;align-items:center;font-size:12px}.dot{width:7px;height:7px;border-radius:50%;background:var(--muted);display:inline-block;flex:none}.dot.on{background:var(--good)}
.netgroup{padding:14px 0;border-top:1px solid var(--border)}.netgroup:first-of-type{border-top:0;padding-top:0}.nettitle{display:flex;align-items:center;gap:8px;font-weight:650}.nettitle:before{content:"";width:11px;height:11px;background:var(--accent);border-radius:4px}.routerlist{padding:10px 0 0 18px;border-left:1px solid var(--border);margin:7px 0 0 5px;display:grid;gap:6px}.router{padding:9px 11px;background:var(--bg);border:1px solid var(--border);border-radius:7px;overflow-wrap:anywhere}.router b{font-size:13px}
.table-wrap{overflow:auto;max-height:560px;border:1px solid var(--border);border-radius:8px}table{width:100%;border-collapse:collapse;text-align:left;font-size:12px}th{position:sticky;top:0;background:var(--panel);color:var(--muted);font-weight:650;z-index:1;white-space:nowrap}td,th{padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:top}td{overflow-wrap:anywhere;min-width:70px}tr:last-child td{border-bottom:0}td:first-child{font-weight:550}code,.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;overflow-wrap:anywhere}details{margin-top:5px}summary{cursor:pointer;color:var(--muted)}.entity-list{padding:6px 0;max-height:220px;overflow:auto}.entity{padding:4px 0;border-bottom:1px solid var(--border);display:flex;gap:12px;justify-content:space-between}
input,select{border:1px solid var(--border);background:var(--bg);color:inherit;border-radius:8px;padding:9px 11px;max-width:100%}.filters{display:flex;gap:9px;flex-wrap:wrap;margin-bottom:12px}.filters input{flex:1;min-width:180px}.notice{font-size:13px;padding:11px;background:var(--bg);border:1px solid var(--border);border-radius:8px;margin-bottom:16px;color:var(--muted)}.notice.error{border-color:var(--bad);color:var(--bad)}
.chart{width:100%;height:174px;display:block}.chart-label{display:flex;justify-content:space-between;color:var(--muted);font-size:11px;margin-left:10px}.radio-list{display:flex;gap:7px;flex-wrap:wrap;margin:8px 0 14px}.radio-list span{padding:6px 9px;border-radius:6px;background:var(--bg);border:1px solid var(--border)}.range{font-size:12px;color:var(--muted)}.footer{margin-top:18px;color:var(--muted);font-size:11px}.menu{display:none}
@media(max-width:850px){.grid{grid-template-columns:1fr}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.metric{padding:13px}.coverage{grid-template-columns:1fr 1fr}.menu{display:inline-block}main{padding:16px}.card{padding:13px}header{margin-bottom:16px}}
@media(prefers-color-scheme:light){:host{--bg:var(--primary-background-color,#eef3f6);--panel:var(--card-background-color,#fff);--border:var(--divider-color,#cdd8df);--muted:var(--secondary-text-color,#597080);--bad:#b4293a;--warn:#92610d;--good:#17785c;color:var(--primary-text-color,#172f43)}nav button.active{color:var(--primary-text-color,#172f43)}}

.engelsoft {
  --text:#e6e8e1; --muted:#b6bbb1; --accent:#c7a56e; --border:rgba(240,231,211,.18);
  --bg:#242620; --panel:#33352d; --control:rgba(255,255,255,.055);
  --good:#b7d59e; --warn:#e5bc7e; --bad:#f0a9a2;
  --glass:linear-gradient(145deg,rgba(63,65,56,.79),rgba(40,42,36,.82));
  --wallpaper:radial-gradient(ellipse at 87% 0%,#514a39 0%,transparent 53%),linear-gradient(135deg,#242720,#35382d 56%,#252722);
  --shadow:0 10px 24px rgba(0,0,0,.14),inset 0 1px rgba(255,255,255,.06);
  max-width:none; color:var(--text); background:var(--wallpaper);
  font-family:"Segoe UI Variable Text","Segoe UI",sans-serif;
}
.engelsoft.light {
  --text:#343a30; --muted:#606657; --accent:#795e31; --border:rgba(74,80,62,.18);
  --bg:#edf0e8; --panel:#f2f3ed; --control:rgba(255,255,255,.56);
  --good:#3f6631; --warn:#82551d; --bad:#a43339;
  --glass:linear-gradient(135deg,rgba(255,255,252,.82),rgba(245,246,238,.72));
  --wallpaper:radial-gradient(ellipse at 88% 0%,#f3eadd 0%,transparent 55%),linear-gradient(135deg,#f3f2ed,#e8ede1 57%,#eeeee8);
  --shadow:0 8px 26px rgba(54,62,44,.075),inset 0 1px rgba(255,255,255,.9);
}
.engelsoft .shell {max-width:1760px;margin:auto;display:grid;grid-template-columns:58px minmax(0,1fr);gap:18px}
.engelsoft .workspace {min-width:0}
.engelsoft header {padding-bottom:14px;margin-bottom:18px;border-bottom:1px solid color-mix(in srgb,var(--accent) 42%,transparent)}
.engelsoft h1 {font-weight:620;letter-spacing:-.03em}
.engelsoft .card,.engelsoft .metric,.engelsoft nav {background:var(--glass);box-shadow:var(--shadow);border:1px solid var(--border);border-radius:16px}
.engelsoft nav {position:sticky;top:24px;align-self:start;margin:0;padding:7px;flex-direction:column;overflow:visible}
.engelsoft nav button {display:flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:8px;border:1px solid transparent;border-radius:10px}
.engelsoft nav button:hover,.engelsoft .button:hover {background:var(--control);border-color:var(--accent)}
.engelsoft nav button.active,.engelsoft .button.primary {color:var(--accent);background:color-mix(in srgb,var(--accent) 13%,transparent);border:1px solid color-mix(in srgb,var(--accent) 42%,transparent)}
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
.switches,.tools {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.switches {border-radius:11px;padding:4px;background:var(--control);border:1px solid var(--border);width:fit-content}
.switches button {padding:7px 12px;color:var(--muted);background:none;border:1px solid transparent;border-radius:8px;font-size:13px}
.switches button[aria-pressed=true],.switches button:hover {color:var(--accent);border-color:color-mix(in srgb,var(--accent) 45%,transparent);background:var(--panel)}
.tools {margin:12px 0;justify-content:space-between}
.tools .filters {flex:1;min-width:min(100%,360px);margin:0}
.mesh-tiles+.card {margin-top:12px}
.mesh-grid {display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.mesh-tiles {display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:9px}
@media(max-width:1440px){.mesh-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}}
.mesh-tile {display:flex;align-items:center;gap:7px;text-align:left;padding:9px 10px;border:1px solid var(--border);border-radius:12px;background:var(--control);color:var(--text);font-size:13px;transition:background .2s,border-color .2s}
.mesh-tile ha-icon {--mdc-icon-size:18px;color:var(--tone);background:color-mix(in srgb,var(--tone) 12%,transparent);padding:6px;border-radius:8px}
.mesh-tile b {margin-left:auto;font-size:21px;font-weight:600;color:var(--tone);font-variant-numeric:tabular-nums}
.mesh-tile:hover,.mesh-tile[aria-pressed=true] {border-color:var(--tone);background:color-mix(in srgb,var(--tone) 9%,var(--control))}
.mesh-tile[aria-pressed=true] {box-shadow:inset 0 -2px var(--tone)}
@media(max-width:980px){.mesh-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:550px){.mesh-tile{padding:8px;gap:4px;font-size:11px}.mesh-tile ha-icon{display:none}.mesh-tile b{font-size:17px}}
.mesh-card,.mesh-detail {min-width:0}
.mesh-scroll {overflow:auto;max-height:70dvh;border:1px solid var(--border);border-radius:11px;background:
  radial-gradient(circle,var(--border) 1px,transparent 1px) 0 0/19px 19px,var(--bg)}
.mesh-stage {position:relative;margin:0 auto;background:linear-gradient(90deg,transparent 31%,var(--control) 31%,var(--control) 69%,transparent 69%)}
.mesh-stage canvas {position:absolute;inset:0;pointer-events:auto}
.mesh-heading {position:absolute;top:15px;transform:translateX(-50%);white-space:nowrap;color:var(--muted);font-size:11px;font-weight:650;letter-spacing:.045em}
.mesh-node {position:absolute;display:grid;grid-template-columns:30px minmax(0,1fr);align-items:center;text-align:left;
  transform:translate(-50%,-50%);width:244px;height:70px;gap:10px;padding:9px 12px;
  border:1px solid var(--border);border-radius:11px;background:var(--panel);box-shadow:var(--shadow);color:var(--text)}
.mesh-node:hover,.mesh-node[aria-pressed="true"] {border-color:var(--accent)}
.mesh-node[aria-pressed="true"] {box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 25%,transparent)}
.mesh-node.changed {animation:mesh-change 3s ease-out}
.mesh-node.problem {border-color:var(--bad);box-shadow:inset 3px 0 var(--bad),var(--shadow)}
.route-grade {display:block;font-size:11px;line-height:15px;font-weight:600}
.route-grade.neutral-text {color:var(--muted)}
.mesh-node[data-column="0"] {height:64px;padding-block:6px}
.mesh-node[data-column="0"] .route-grade {display:inline;margin-right:5px}
.mesh-node.dual .radio:has(.route-grade) {gap:0}
.mesh-node.dual .route-grade {font-size:10px}
.mesh-node .mesh-icon {display:grid;place-items:center;height:30px;border-radius:8px;background:var(--control);color:var(--accent)}
.mesh-node strong,.mesh-node small {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mesh-node strong {font-size:12px}
.mesh-node[data-column="1"] {--tone:var(--accent)}
.mesh-node[data-column="2"] {--tone:var(--good)}
.mesh-node .mesh-icon {color:var(--tone,#86afce);background:color-mix(in srgb,currentColor 11%,transparent)}
.light .mesh-node[data-column="0"] .mesh-icon {color:#326485}
.mesh-node strong {font-weight:600;font-size:13px;margin-bottom:3px}
.mesh-node small {font-size:11px}
.mesh-node .mesh-host {font:11px/15px ui-monospace,Consolas,monospace;color:var(--accent);margin-top:2px}
.mesh-node:has(.mesh-host) {height:82px}
.mesh-node.dual {width:288px;height:86px;padding:0;gap:0;grid-template-columns:minmax(0,1fr) 120px;overflow:hidden}
.dual .function {display:grid;align-content:center;gap:3px;height:100%;padding:0 12px;min-width:0;background:linear-gradient(125deg,color-mix(in srgb,var(--state) 7%,transparent),transparent 90%)}
.dual .radio {position:relative;background:linear-gradient(110deg,transparent,color-mix(in srgb,var(--state) 12%,transparent))}
.dual .radio:before {content:"";position:absolute;inset:10px auto 10px 0;width:1px;background:linear-gradient(transparent,var(--muted) 24%,var(--muted) 76%,transparent);opacity:.5}
.dual .cap {display:flex;align-items:center;gap:6px;color:var(--accent);font-size:10px;font-weight:650;letter-spacing:.11em;text-transform:uppercase}
.dual .cap ha-icon {--mdc-icon-size:16px;display:inline-flex}
.dual .cap em {margin-left:auto;font-style:normal;color:var(--muted);text-transform:none;letter-spacing:0;font-size:11px;font-weight:450;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mesh-node.dual strong {margin:0;line-height:19px}
.dual .state {display:flex;align-items:center;gap:6px;color:var(--state);font-size:11px;font-weight:550;white-space:nowrap}
.dual .state:before {content:"";width:6px;height:6px;border-radius:50%;background:currentColor;box-shadow:0 0 0 3px color-mix(in srgb,currentColor 12%,transparent)}
.dual .radio small {font-size:11px;line-height:17px}
.dual .radio .state {font-size:12px;line-height:19px}
.mesh-node.dim {opacity:.52}
.mesh-node.dim:hover {opacity:1}
.mesh-node {transition:opacity .2s,border-color .2s}
.mesh-heading {color:var(--text);font-size:12px}
.mesh-heading b {display:inline-block;margin-left:6px;border-radius:6px;padding:1px 6px;background:var(--control);color:var(--accent)}
.mesh-detail h2 {overflow-wrap:anywhere}
.mesh-hop {padding:8px 10px;margin:6px 0;border-left:3px solid var(--muted);background:var(--control);border-radius:5px;overflow-wrap:anywhere;font-size:12px}
.mesh-hop.good {border-color:var(--good)}
.mesh-hop.medium {border-color:var(--warn)}
.mesh-hop.weak {border-color:var(--bad)}
.mesh-node .dot {width:6px;height:6px;margin-right:5px;background:currentColor}
.mesh-legend {display:flex;gap:8px 16px;flex-wrap:wrap;margin:0 0 12px;color:var(--muted);font-size:11px}
.mesh-legend span {display:inline-flex;align-items:center;gap:6px}
.mesh-legend i {width:19px;border-top:2px solid currentColor}
.mesh-legend .sample-route {border-top-style:dashed}
.mesh-legend .sample-neighbor {border-top-style:dotted}
.mesh-options {display:flex;align-items:center;gap:6px;color:var(--muted);font-size:12px}
.mesh-options input {accent-color:var(--accent)}
.mesh-detail .route-options {margin-top:8px}
.mesh-detail .router {margin-top:6px}
.mesh-detail h3 {margin-top:14px}
@keyframes mesh-change {
  0%,35% {border-color:var(--accent);box-shadow:0 0 20px color-mix(in srgb,var(--accent) 30%,transparent)}
  100% {box-shadow:var(--shadow)}
}
@media(prefers-reduced-motion:reduce){.mesh-node.changed {animation:none}}
@media(max-width:1150px){.mesh-grid {grid-template-columns:minmax(0,1fr)}}
.engelsoft .device-card th:nth-child(5),.engelsoft .device-card th:nth-child(6) {min-width:175px}
.engelsoft.devices-view {height:var(--threadwatch-available-height,100dvh);min-height:440px}
.devices-view .shell {height:100%;grid-template-rows:minmax(0,1fr)}
.devices-view .workspace,.devices-view .device-card,.devices-view #device-results {
  display:flex;flex-direction:column;min-height:0;
}
.devices-view .device-card,.devices-view #device-results,.devices-view #device-results > .table-wrap {
  flex:1 1 0;min-height:0;
}
.devices-view .device-card {min-height:min-content}
.devices-view #device-results {min-height:140px}
.devices-view .workspace > :not(.device-card),.devices-view .device-card > :not(#device-results) {flex-shrink:0}
.devices-view #device-results > .table-wrap {max-height:none}
@media(max-width:900px){
  .engelsoft .shell {display:block}
  .engelsoft.devices-view .shell {display:flex;flex-direction:column}
  .devices-view .workspace {flex:1 1 0}
  .devices-view nav {flex:none;align-self:stretch}
  .engelsoft nav {position:static;flex-direction:row;overflow-x:auto;margin-bottom:14px}
  .engelsoft nav button {flex:1;padding:7px}
  .engelsoft nav button span {display:inline}
}
@media(max-width:520px){
  .engelsoft nav button {flex-direction:column;min-width:65px;font-size:11px}
  .engelsoft .actions {width:100%}
  .engelsoft .actions .meta {flex-basis:100%}
}
`;

const themeQuery = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
const navIcons = {overview:"view-dashboard-outline",devices:"devices",mesh:"lan-connect",network:"lan",history:"chart-timeline-variant"};

export class ThreadWatchDashboard extends HTMLElement {
  constructor(){super();this.attachShadow({mode:"open"});this.tab="mesh";this.networkTab="thread";
    try{this.list=localStorage.getItem("threadwatch.view")==="list";}catch{}
    this.filter="";this.status="all";this.range="24";this.data=null;this.error="";this.busy=false;}
  connectedCallback(){
    this.onSystemTheme = () => {if(this.darkMode===undefined)this.render();};
    themeQuery?.addEventListener("change",this.onSystemTheme);
    this.render();
  }
  disconnectedCallback(){this.meshResize?.disconnect();themeQuery?.removeEventListener("change",this.onSystemTheme);cancelAnimationFrame(this.meshFrame);}
  set theme(darkMode){if(this.darkMode!==darkMode){this.darkMode=darkMode;this.render();}}
  set snapshot(data){
    const now=performance.now();
    const connections=reportedConnections(topology(data.devices||[],false));
    const changes=connectionChanges(this.meshConnections,connections,now);
    this.meshChanges=new Map([...(this.meshChanges||[])].filter(([,start])=>now-start<3000));
    for(const [key,start] of changes)this.meshChanges.set(key,start);
    this.meshConnections=connections;
    this.data=data;this.error="";
    const f=this.shadowRoot.activeElement;
    const caret=f?.id==="filter"?[f.selectionStart,f.selectionEnd]:null;
    if(f?.id==="status"||f?.id==="range")return;
    this.render();
    if(caret){
      const input=this.shadowRoot.getElementById("filter");
      input?.focus({preventScroll:true});input?.setSelectionRange(...caret);
    }
  }
  set failure(err){this.error=String(err||"Daten nicht verfügbar");this.render();}
  metric(label,value,sub,cls="",score=false){const pct=Number.isFinite(value)?Math.min(100,Math.max(0,value)):0;return '<article class="metric"><div class="label">'+esc(label)+'</div><div class="value '+cls+'">'+val(value)+'</div><div class="sub">'+esc(sub)+'</div>'+(score?'<div class="score-track"><i style="width:'+pct+'%"></i></div>':'')+'</article>';}
  discoveryGroups(){const d=this.data?.discovery||{};const routers=(d.services||[]).filter(s=>s.kind==="border_router");
    if(!routers.length)return empty(d.status==="ready"?"Keine Border-Agent-Ankündigung gefunden.":"Discovery läuft oder ist nicht verfügbar.");
    const groups=new Map();
    for(const s of routers){const m=s.metadata||{};const key=m.xp||("unknown:"+s.id);if(!groups.has(key))groups.set(key,{name:m.nn||"Thread-Netz (Name unbekannt)",xp:m.xp,routers:[]});groups.get(key).routers.push(s);}
    return Array.from(groups.values()).map(g=>'<div class="netgroup"><div class="nettitle">'+esc(g.name)+'</div><div class="meta mono">'+(g.xp?"Extended PAN ID: "+esc(g.xp):"Extended PAN ID nicht angekündigt")+'</div><div class="routerlist">'+g.routers.map(r=>'<div class="router"><b>'+esc(r.name)+'</b><br><span class="meta mono">'+esc((r.addresses||[]).join(" · ")||r.host||"Keine Adresse aufgelöst")+'</span></div>').join("")+'</div></div>').join("");
  }
  overview(){const d=this.data,c=d.counts||{},h=d.health||{},app=d.source==="addon",findings=h.findings||[],warnings=findings.filter(f=>f.level!=="info").length;
    return '<div class="metrics">'+this.metric("Health Score",h.score,"Heuristik · keine Diagnosegarantie","",true)+(!app?this.metric("Matter-Geräte",c.devices,"Registriert in Home Assistant")+this.metric("Verfügbar",c.online,"HA-Zustand","good-text")+this.metric("Nicht verfügbar",c.offline,"Alle Entitäten unavailable",c.offline?"bad-text":""):'')+this.metric("Border Router",c.border_routers,"Sichtbar per mDNS")+this.metric("Hinweise / Störungen",warnings,"Aktive Befunde",warnings?"warn-text":"")+'</div>'+
    '<div class="grid"><section class="card"><div class="cardhead"><h2>Aktive Befunde</h2>'+tag(warnings?"warning":"info")+'</div>'+ (findings.length?findings.map(f=>'<div class="finding '+esc(f.level)+'"><div class="lead"><b>'+esc(f.title)+'</b>'+tag(f.level)+'</div>'+(f.subject?'<div class="meta">'+esc(f.subject)+'</div>':'')+'<div>'+esc(f.detail)+'</div></div>').join(""):empty("Keine Auffälligkeiten in den verfügbaren Messdaten."))+'</section>'+
    '<section class="card"><div class="cardhead"><h2>Thread-Netze & Border Router</h2>'+tag(d.discovery?.status)+'</div>'+this.discoveryGroups()+'<p class="meta" style="margin-top:12px">Gruppierung nach angekündigter Extended PAN ID. Keine Aussage über Funkpfade oder Parent/Child-Zuordnung.</p></section></div>'+
    '<div class="grid"><section class="card"><div class="cardhead"><h2>Health-Verlauf</h2><span class="meta">Letzte '+esc(this.range)+' h</span></div>'+this.chartMarkup()+'</section>'+
    '<section class="card"><h2>Diagnoseabdeckung</h2><div class="coverage">'+Object.entries({"matter":"HA-Gerätezustände","mdns":"mDNS Discovery","host_routes":"IPv6-Host-Routen","icmp":"ICMPv6-Messung"}).map(([k,label])=>'<div><i class="dot '+(h.coverage?.[k]?"on":"")+'"></i>'+esc(label)+'</div>').join("")+'</div><div class="notice" style="margin-top:14px;margin-bottom:0">Netzwerk-App: '+tag(d.addon_status)+'<br><small>Nicht gemessene Bereiche werden nicht als Störung gewertet.</small></div></section></div>';
  }
  switches(attr,items,current){
    return '<div class="switches">'+items.map(([id,label])=>'<button data-'+attr+'="'+id+'" aria-pressed="'+(current===id)+'">'+label+'</button>').join("")+'</div>';
  }
  devices(rows){
    return '<section class="card device-card"><div class="cardhead"><h2>Matter-Geräte</h2><span class="meta" id="device-count">'+rows.length+' von '+(this.data.devices||[]).length+'</span></div>'+'<div id="device-results">'+this.deviceRows(rows)+'</div></section><p class="footer">„Aktualisieren“ liest die Thread-Diagnose erreichbarer Geräte neu. RSSI von −85 bis −89 dBm gilt als mittel, ab −90 dBm abwärts als schwach. Thread-Pfade folgen den gemeldeten Tabellen je Border Router. Die Auswahl des Border Routers pro Paket bleibt offen.</p>';
  }
  findings(score){
    const h=this.data.health||{};
    const rows=(h.findings||[]).filter(f=>score||f.level!=="info");
    const title=score?"Health Score · "+(h.score??"–")+" / 100":"Aktive Befunde";
    return '<section class="card"><h2>'+title+'</h2>'+(score?'<p class="meta">Startwert 100 · Abzüge nach Befund · Minimum 0. Fehlende Messbereiche zählen nicht als Störung.</p>':'')+
      (rows.length?rows.map(f=>'<div class="finding '+esc(f.level)+'"><div class="lead"><b>'+esc(f.title)+'</b>'+(score?'<b>−'+esc(f.points??0)+'</b>':tag(f.level))+'</div>'+esc([f.subject,f.detail].filter(Boolean).join(" · "))+'</div>').join(""):empty("Keine aktiven Befunde."))+'</section>';
  }
  threadQuality(thread, id){
    if(!thread)return '<span class="meta">Keine Thread-Diagnose</span>';
    const parent=thread.links.find(link=>link.parent);
    const summary=parent?signal({lqi:parent.lqi,rssi:parent.last_rssi??parent.rssi}):thread.links.length?thread.links.length+" gemeldete Nachbarn":"Keine Funkwerte";
    const path=pathStatus(thread);
    const links=thread.links.map(link=>'<div class="entity"><div>'+esc(link.name)+(link.parent?' <b>· Parent</b>':'')+'<br><span class="meta">'+(link.age==null?"":'Letzter Frame vor '+esc(link.age)+' s beim Auslesen')+'</span></div><div class="'+(link.weak?"bad-text":"")+'">'+signal({lqi:link.lqi,rssi:link.last_rssi??link.rssi})+(link.rssi==null||link.last_rssi==null?"":'<br><span class="meta">Ø '+esc(link.rssi)+' dBm</span>')+'</div></div>').join("");
    const source=thread.unconfirmed?"Unbestätigt"+(thread.read_at?" \u00b7 zuletzt "+stamp(thread.read_at):" \u00b7 Matter-Cache"):thread.read_at?"Ausgelesen "+stamp(thread.read_at):"Matter-Cache · Messzeit unbekannt";
    const quality='<span class="tag '+path.tone+'">Pfad: '+path.label+'</span>'+(path.alternative?' <small>Schwache Alternativstrecke</small>':'');
    return summary+(quality?'<br>'+quality:'')+'<br><span class="meta">'+esc(source)+'</span>'+(links?'<details data-key="'+esc(id)+'-radio"><summary>Funknachbarn</summary><div class="entity-list">'+links+'</div></details>':'');
  }
  threadPaths(thread, id){
    if(!thread)return '<span class="meta">—</span>';
    const parent=thread.parent?'<b>Parent:</b> '+esc(thread.parent):'';
    if(!thread.paths.length)return parent+'<div class="meta">Border-Router-Pfad unbekannt</div>';
    const paths=thread.paths.map(path=>{
      const arrow='<span class="route-arrow" aria-hidden="true">→</span>';
      const hops=path.hops.map((hop,index)=>{
        const isParent=Boolean(thread.parent && index===0);
        const isBorder=path.complete && index===path.hops.length-1;
        const icon=isBorder?"router-wireless":isParent?"access-point-network":"circle-small";
        const role=isParent?(isBorder?"Parent und Border Router":"Parent"):isBorder?"Border Router":"";
        return '<span class="route-hop'+(isParent?" parent":isBorder?" destination":"")+'"'+(role?' title="'+role+'"':'')+'><ha-icon aria-hidden="true" icon="mdi:'+icon+'"></ha-icon>'+esc(hop)+'</span>';
      }).join(arrow);
      const start=thread.parent?'<span class="route-hop">Gerät</span>'+arrow:'';
      const gap=path.complete?'':'<span class="route-gap">'+esc(path.reason||"Teilpfad")+'</span><span class="route-hop destination"><ha-icon aria-hidden="true" icon="mdi:router-wireless"></ha-icon>Ziel: '+esc(path.target)+'</span>';
      const links=path.links.map(link=>'<div class="'+(link.weak?"bad-text":"")+'">'+esc(link.from+" → "+link.to)+' · '+signal(link)+'</div>').join("");
      return '<div class="route-card"><div class="route-chain">'+start+hops+gap+'</div>'+(links?'<details class="meta route-meta" data-key="'+esc(id)+'-hops-'+esc(path.target)+'"><summary>Funkwerte der Teilstrecken</summary>'+links+'</details>':'')+'</div>';
    }).join("");
    return thread.paths.length===1?'<div class="route-options">'+paths+'</div>':'<details data-key="'+esc(id)+'-routes" open><summary>'+thread.paths.length+' Border-Router-Ziele</summary><div class="route-options">'+paths+'</div></details>';
  }
  deviceRows(rows){
    return rows.length?table(["Gerät","Raum","Hersteller / Modell","Zustand","Thread-Funkqualität","Thread-Pfad ab Gerät","Entitäten"],rows.map(d=>[
      esc(d.name),esc(d.area || "—"),esc([d.manufacturer,d.model].filter(Boolean).join(" · ")||"-"),tag(d.status),
      this.threadQuality(d.thread,d.id),this.threadPaths(d.thread,d.id),
      '<details data-key="'+esc(d.id)+'-entities"><summary>'+ (d.entities||[]).length+' Entitäten</summary><div class="entity-list">'+(d.entities||[]).map(e=>'<div class="entity"><code>'+esc(e.id)+'</code><span>'+esc(e.state??"Unbekannt")+'</span></div>').join("")+'</div></details>'
    ])):empty("Keine passenden Geräte.");
  }
  mesh(){
    const build=visible=>topology(this.data.devices||[],this.meshNeighbors!==false,this.data.discovery?.services||[],this.meshWidth,visible);
    const full=build();
    const filter=this.status;
    const offline=[...full.nodes.values()].filter(n=>n.device?.status==="offline").map(n=>n.key);
    const groups={offline,weak:[...full.weakPaths.keys()],border:full.columns[2].map(n=>n.key)};
    const score=this.data.health?.score;
    const tiles=[
      ["score","Health Score",score??"–","heart-pulse",score==null?"muted":score>=90?"good":score>=70?"warn":"bad"],
      ["all","Matter-Geräte",(this.data.devices||[]).length,"devices","accent"],
      ["offline","Nicht verfügbar",offline.length,"lan-disconnect","bad"],
      ["weak","Schwacher Pfad",groups.weak.length,"signal-cellular-1","bad"],
      ["border","Border Router",groups.border.length,"router-wireless","good"],
      ["issues","Störungen",this.warnings,"alert-circle-outline",this.warnings?"bad":"good"]
    ].map(([id,label,count,icon,tone])=>'<button type="button" class="mesh-tile" data-filter-mesh="'+id+'" aria-pressed="'+((this.panel||filter)===id)+'" style="--tone:var(--'+tone+')"><ha-icon aria-hidden="true" icon="mdi:'+icon+'"></ha-icon>'+label+'<b>'+count+'</b></button>').join("");
    const filters='<div class="filters"><input id="filter" type="search" placeholder="Gerät, Raum, Modell, Parent oder Entität suchen" aria-label="Geräte suchen" value="'+esc(this.filter)+'"><select id="status" aria-label="Geräte filtern">'+["all","weak","border","online","offline","partial","unknown"].map(v=>'<option value="'+v+'" '+(v===this.status?"selected":"")+'>'+ (v==="all"?"Alle Geräte":v==="weak"?"Schwacher Pfad":v==="border"?"Border Router":txt(v))+'</option>').join("")+'</select></div>';
    const header='<div class="mesh-tiles">'+tiles+'</div>'+(this.panel?this.findings(this.panel==="score"):"")+
      '<div class="tools">'+this.switches("view",[["graph","Mesh-Grafik"],["list","Geräteliste"]],this.list?"list":"graph")+filters+'</div>';
    const query=this.filter.trim().toLowerCase();
    const matches=[...full.nodes.values()].filter(n=>{
      const d=n.device;
      if(groups[filter]?!groups[filter].includes(n.key):filter!=="all"&&d?.status!==filter)return false;
      return [n.label,n.host,n.network,d?.area,d?.manufacturer,d?.model,d?.thread?.parent,...(d?.entities||[]).map(e=>e.id)].join(" ").toLowerCase().includes(query);
    });
    if(this.list){
      if(filter==="border")return header+'<section class="card"><h2>Border Router</h2>'+ (matches.length?table(["Name","Thread-Netz","Quelle"],matches.map(n=>[esc(n.label),esc(n.network||"–"),n.discoveryOnly?"mDNS":"Thread-Diagnose"])):empty("Keine Treffer."))+'</section>';
      const ids=new Set(matches.map(n=>n.device?.id));
      return header+this.devices((this.data.devices||[]).filter(d=>ids.has(d.id)));
    }
    let graph=full;
    if(filter!=="all"||query){
      const visible=new Set(matches.map(n=>n.key));
      if(filter!=="border")for(const {key} of matches){
        for(const peer of focusPath(full,key).nodes)if(full.nodes.get(peer)?.column>0)visible.add(peer);
      }
      graph=build(visible);
    }
    this.meshGraph=graph;
    const selected=graph.nodes.get(this.meshSelected);
    if(!selected)this.meshSelected=null;
    graph.focus=focusPath(graph,selected?.key);
    const adjacent=graph.focus.nodes;
    const recent=[...(this.meshChanges||[])].filter(([,start])=>performance.now()-start<3000);
    const nodes=[...graph.nodes.values()].map(node=>{
      const {device,key,x,y,column,label}=node;
      const status=device?.status;
      const count=[...graph.edges.values()].filter(edge=>edge.to===key&&edge.kind==="parent").length;
      const subtitle=status?txt(status):node.discoveryOnly?"Per mDNS entdeckt":node.network?esc(node.network):column===2?"Border Router":"Thread-Router";
      const details=[device?.area?esc(device.area):"",subtitle,count?count+" direkt":""].filter(Boolean).join(" · ");
      const changed=recent.some(([edge])=>edge.startsWith(key+">")||edge.endsWith(">"+key));
      const model=label+" "+(device?.model||"");
      const icon=column===2?"router-wireless":/plug|grillplats/i.test(model)?"power-socket-eu":column===1?"access-point-network":/motion|myggspray/i.test(model)?"motion-sensor":/door|myggbett/i.test(model)?"door":/water|klippbok/i.test(model)?"water-alert-outline":/bulb|light/i.test(model)?"lightbulb-outline":/taster|button/i.test(model)?"gesture-tap-button":"chip";
      const dim=selected&&!adjacent.has(key)&&!changed;
      const problems=graph.weakPaths.has(key);
      const path=column===2?null:pathStatus(device?.thread);
      const badge=path?'<span class="route-grade '+path.tone+'-text">'+(path.tone==="neutral"?"Pfad offen":path.label)+(path.alternative?' <span class="warn-text">ⓘ</span>':'')+'</span>':"";
      let title=node.host?label+"\nHostname: "+node.host:label;
      let content='<span class="mesh-icon"><ha-icon aria-hidden="true" icon="mdi:'+icon+'"></ha-icon></span><span>'+ '<strong>'+esc(label)+'</strong><small>'+(status?'<i class="dot '+(status==="online"?"good-text":status==="offline"?"bad-text":"warn-text")+'" aria-hidden="true"></i>':'')+badge+details+'</small>'+(node.host?'<small class="mesh-host">'+esc(node.host)+'</small>':'')+'</span>';
      if(node.dual){
        const thread=device.thread;
        const incoming=[...full.edges.values()].filter(e=>e.to===key&&e.kind==="parent");
        const heard=incoming.some(e=>{
          const child=full.nodes.get(e.from)?.device?.thread;
          return child?.read_at&&!child.unconfirmed&&e.age!=null&&e.age>=0&&e.age<=120;
        });
        const active=thread.role_confirmed||heard;
        const known=thread.role===5||thread.role===6||incoming.length||thread.links.length;
        const radio=active?"Aktiv":known?"Unbestätigt":"Unbekannt";
        const reason=thread.role_confirmed?"Routerrolle direkt ausgelesen":heard?"Endgerät meldet aktuellen Funkkontakt zum Parent":known?"Nur zuletzt bekannte Routerdaten":"Keine aktuellen Routerdaten";
        const tone=status==="offline"?"bad":status==="online"?"good":status==="partial"?"warn":"muted";
        const radioTone=active?"good":known?"warn":"muted";
        const children=incoming.length+" direkt gemeldet";
        title=[label,device.area,"Matter: "+(labels[status]||status),"Thread: "+radio,reason,children,path?.description].filter(Boolean).join("\n");
        content='<span class="function" style="--state:var(--'+tone+')"><span class="cap"><ha-icon aria-hidden="true" icon="mdi:'+icon+'"></ha-icon>Matter<em>'+esc(device.area||"")+'</em></span><strong>'+esc(label)+'</strong><span class="state">'+txt(status)+'</span></span>'+
          '<span class="function radio" style="--state:var(--'+radioTone+')"><span class="cap"><ha-icon aria-hidden="true" icon="mdi:access-point-network"></ha-icon>Router</span><span class="state">'+radio+'</span><small>'+incoming.length+' direkt</small>'+badge+'</span>';
      }
      if(path&&!node.dual)title+="\n"+path.description;
      return '<button class="mesh-node'+(node.dual?" dual":"")+(changed?" changed":"")+(dim?" dim":"")+(problems&&!selected?" problem":"")+'" data-column="'+column+'" type="button" data-mesh-node="'+esc(key)+'" aria-pressed="'+(selected===node)+'" title="'+esc(title)+'" style="left:'+x+'px;top:'+y+'px">'+content+'</button>';
    }).join("");
    const legend='<div class="mesh-legend"><span>◷ Zuletzt bekannt, unbestätigt</span><span><i></i>Parent</span><span>→ Gemeldeter Next Hop</span><span><i class="sample-route"></i>Etablierter Direktlink</span><span><i class="sample-neighbor"></i>Funknachbar</span><span class="good-text"><i></i>Gut</span><span class="warn-text"><i></i>Mittel</span><span class="bad-text"><i></i>Schwach</span><span><i></i>Qualität unbekannt</span></div>';
    const headings=["Matter-Geräte","Thread-Router","Border Router"].map((label,index)=>'<span class="mesh-heading" style="left:'+graph.centers[index]+'px">'+label+'<b>'+graph.columns[index].length+'</b></span>').join("");
    const stage=nodes?'<div class="mesh-scroll"><div class="mesh-stage" style="width:'+graph.width+'px;height:'+graph.height+'px"><canvas aria-hidden="true" style="width:'+graph.width+'px;height:'+graph.height+'px"></canvas>'+headings+nodes+'</div></div>':empty(filter==="all"?"Keine Matter-Geräte gefunden.":"Keine Treffer für diesen Filter.");
    const device=selected?.device;
    const connections=selected?graph.lines.filter(edge=>edge.from===selected.key||edge.to===selected.key):[];
    const connectionList=connections.length?'<h3>Sichtbare Verbindungen</h3>'+connections.map(edge=>{
      const peer=graph.nodes.get(edge.from===selected.key?edge.to:edge.from);
      const kind={parent:"Parent-Verbindung",route:"Gemeldeter Next Hop",neighbor:"Funknachbar",established:"Etablierter Direktlink"}[edge.kind];
      return '<div class="router"><b>'+esc(peer?.label)+'</b><br><span class="meta">'+kind+' · '+signal({lqi:edge.lqi,rssi:edge.last_rssi??edge.rssi})+'</span></div>';
    }).join(""):'';
    const hopCard=edge=>{
      const quality={good:"Gut",medium:"Mittel",weak:"Schwach"}[edge.quality]||"Unbekannt";
      return '<div class="mesh-hop '+esc(edge.quality)+'">'+esc(graph.nodes.get(edge.from).label)+' → '+esc(graph.nodes.get(edge.to).label) + '<div class="meta">'+quality+' · '+signal({lqi:edge.lqi,rssi:edge.last_rssi??edge.rssi})+'</div></div>';
    };
    const routes=graph.focus.routes.map(route=>'<h3>'+ (route.complete?"Pfad zu ":"Teilpfad Richtung ")+esc(route.target)+'</h3>'+route.links.map(hopCard).join("")+(route.complete?'':'<small>'+esc(route.reason||"Teilpfad")+'</small>')).join("");
    const fallback=graph.lines.filter(line=>line.directions.some(d=>graph.focus.edges.has(d.key)));
    const pathDetails=routes || (fallback.length?'<h3>Bekannte Verbindungen</h3>'+fallback.map(line=>'<div class="mesh-hop '+esc(line.quality)+'" style="white-space:pre-line">'+esc(line.badge.title)+'</div>').join(""):'<p class="meta">Kein Funkpfad gemeldet</p>');
    const detail=selected?'<div class="cardhead"><h2>'+esc(selected.label)+'</h2></div>'+
      (device?tag(device.status)+' <span class="meta">'+esc(device.area || "")+'</span>':'')+pathDetails+
      (device?.thread?'<h3>Funkqualität</h3>'+this.threadQuality(device.thread,device.id):'')+(routes?connectionList:''):
      "";
    return header+'<div class="mesh-grid"><section class="card mesh-card"><div class="cardhead"><h2>Matter &amp; Thread Mesh</h2><label class="mesh-options"><input type="checkbox" id="mesh-neighbors" '+(this.meshNeighbors!==false?"checked":"")+'> Funknachbarn</label></div>'+legend+stage+'<p class="footer">Die Ansicht verbindet gemeldete Parent- und Next-Hop-Daten. Wo Angaben fehlen, bleibt die Verbindung offen.</p></section>'+(selected?'<section class="card mesh-detail">'+detail+'</section>':'')+'</div>';
  }
  drawMesh(){
    const canvas=this.shadowRoot.querySelector(".mesh-stage canvas");
    if(!canvas||!this.meshGraph)return;
    const reduced=globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if(drawTopology(canvas,this.meshGraph,this.meshSelected,this.meshChanges||new Map(),performance.now(),reduced)){
      this.meshFrame=requestAnimationFrame(()=>this.drawMesh());
    }
  }
  network(){const d=this.data,n=d.network,r=d.radio||{},services=d.discovery?.services||[],appservices=d.addon_discovery?.services||[];
    const h=d.health||{};
    const menu=this.switches("network",[["thread","Thread"],["radio","Funk"],["ipv6","IPv6"],["services","Dienste"],["coverage","Diagnose"]],this.networkTab);
    const top='<div class="tools">'+menu+'</div>';
    if(this.networkTab==="coverage")return top+'<section class="card"><h2>Diagnoseabdeckung</h2><div class="coverage">'+Object.entries({"matter":"HA-Gerätezustände","mdns":"mDNS Discovery","host_routes":"IPv6-Host-Routen","icmp":"ICMPv6-Messung"}).map(([k,label])=>'<div><i class="dot '+(h.coverage?.[k]?"on":"")+'"></i>'+esc(label)+'</div>').join("")+'</div><div class="notice" style="margin-top:14px;margin-bottom:0">Netzwerk-App: '+tag(d.addon_status)+'<br><small>Nicht gemessene Bereiche werden nicht als Störung gewertet.</small></div></section>';
    if(this.networkTab==="thread"){
      const partitions=(d.devices||[]).filter(x=>x.thread?.mesh_scope);
      return top+'<section class="card section"><h2>Thread-Netze &amp; Border Router</h2>'+this.discoveryGroups()+'</section>'+
        '<section class="card"><h2>Gemeldete Partitionen</h2>'+(partitions.length?table(["Gerät","Raum","Netz-ID","Partition (hex)"],partitions.map(x=>[esc(x.name),esc(x.area||"–"),esc(x.thread.network_id),esc(x.thread.mesh_scope.split("/")[1])])):empty("Keine Partitionen gemeldet."))+'</section>';
    }
    if(this.networkTab==="radio")return top+'<section class="card"><h2>Funkkanäle</h2>'+[["WLAN 2,4 GHz","wifi"],["Thread","thread"],["Zigbee","zigbee"]].map(([label,key])=>'<h3>'+label+'</h3><div class="radio-list">'+((r[key]||[]).length?r[key].map(c=>'<span>Kanal '+esc(c)+'</span>').join(""):'<small>Nicht eingetragen</small>')+'</div>').join("")+((r.overlaps||[]).length?table(["Überlappung","Kanal","Abstand"],r.overlaps.map(o=>[esc(o.a),esc(o.b),esc(o.delta_mhz)+" MHz"])):empty("Keine Überlappung aus eingetragenen Kanälen berechnet."))+'<p class="meta" style="margin-top:10px">Manuelle Eingaben · WLAN-Bandbreite 20 MHz angenommen.</p></section>';
    if(this.networkTab==="services")return top+'<section class="card section"><div class="cardhead"><h2>DNS-SD Ankündigungen</h2><span class="meta">'+services.length+' Dienste aus '+(d.source==="addon"?"Host-Netz":"HA")+'</span></div>'+this.serviceTable(services)+(d.addon_discovery?'<details><summary>Zusätzliche Sicht der Netzwerk-App ('+appservices.length+' Dienste)</summary>'+this.serviceTable(appservices)+'</details>':'')+'</section>';
    return top+
    (!n?'<section class="card"><h2>Host-Netzwerk</h2>'+empty("Keine Host-Netzdaten. Die optionale Netzwerk-App stellt IPv6-Routen und ICMPv6 bereit.")+'</section>':
    '<section class="card section"><h2>IPv6-Erreichbarkeit</h2>'+((n.probes||[]).length?table(["Prüfziel","Route","ICMPv6","Paketverlust","Ø RTT"],n.probes.map(p=>['<code>'+esc(p.target)+'</code>',tag(p.route_status),tag(p.status),p.loss_pct==null?"–":esc(p.loss_pct)+" %",p.rtt_ms==null?"–":esc(p.rtt_ms)+" ms"])):empty("Keine gültigen IPv6-Prüfziele. In der Netzwerk-App konfigurieren."))+'<p class="meta" style="margin-top:12px">Messfenster: 3 ICMPv6-Pakete je Ziel. ICMP-Fehler sind kein Matter-Ausfallnachweis.</p></section>'+
    '<section class="card section"><div class="cardhead"><h2>IPv6-Routingtabelle</h2><span class="meta">'+(n.routes?.length??"–")+' Einträge</span></div>'+(n.routes?.length?table(["Präfix","Tabelle","Gateway","Interface","Metrik","Typ"],n.routes.map(row=>['<code>'+esc(row.prefix)+'</code>',esc(row.table),'<code>'+esc(row.gateway||"–")+'</code>',esc(row.interface||"–"),val(row.metric),esc(row.type)])):empty(n.routes===null?"Routenabfrage fehlgeschlagen.":"Keine IPv6-Routen."))+(n.multipath?.length?'<h3 style="margin-top:16px">Mögliche gleichwertige Next Hops</h3>'+table(["Präfix","Next Hops"],n.multipath.map(row=>['<code>'+esc(row.prefix)+'</code>',esc(row.next_hops.map(h=>(h.gateway||"direkt")+" via "+h.interface).join(" · "))])):'')+'</section>'+
    '<section class="card section"><h2>IPv6-Schnittstellen</h2>'+((n.interfaces||[]).length?table(["Interface","Zustand","Adressen"],n.interfaces.map(row=>[esc(row.interface),esc(row.state),'<code>'+esc((row.addresses||[]).map(a=>a.address+"/"+a.prefix_length+" ("+a.scope+")").join(" · ")||"–")+'</code>'])):empty("Keine Schnittstelleninformationen."))+'</section>'+
    '<section class="card"><h2>IPv6-Nachbarn</h2>'+((n.neighbors||[]).length?table(["Adresse","Interface","NUD-Zustand"],n.neighbors.map(row=>['<code>'+esc(row.address)+'</code>',esc(row.interface),esc(Array.isArray(row.state)?row.state.join(", "):row.state)])):empty("Keine Nachbareinträge oder Abfrage nicht verfügbar."))+'</section>');
  }
  serviceTable(services){return services.length?table(["Dienst","Typ","Host","Adressen"],services.map(s=>[esc(s.name),esc({border_router:"Thread Border Agent",matter_operational:"Matter operational",matter_commissionable:"Matter commissionable"}[s.kind]||s.kind),'<code>'+esc(s.host)+(s.port?":"+esc(s.port):"")+'</code>','<code>'+esc((s.addresses||[]).join(" · ")||"–")+'</code>'])):empty("Keine Ankündigungen sichtbar.");}
  chartMarkup(){return '<canvas class="chart" id="chart" aria-label="Health Score Verlauf 0 bis 100"></canvas><div class="chart-label"><span id="chartStart">–</span><span id="chartEnd">–</span></div>';}
  trends(start,events){
    const samples=(this.data.history||[]).filter(s=>Date.parse(s.time)>=start&&s.devices);
    const rows=(this.data.devices||[]).map(d=>{
      const observed=samples.map(s=>s.devices[d.id]).filter(Boolean);
      const known=observed.filter(([state])=>state!=="unknown");
      const online=known.filter(([state])=>state==="online").length;
      const signals=observed.map(x=>x[1]).filter(Number.isFinite);
      const changes=events.filter(e=>e.device_id===d.id);
      const lost=changes.filter(e=>e.kind==="availability"&&e.detail.endsWith("offline")).length;
      const moves=changes.filter(e=>e.kind==="hop_change").length;
      const points=signals.map((v,i)=>[2+116*i/Math.max(1,signals.length-1),2+Math.min(26,Math.max(0,(-v-30)*.35))].join(",")).join(" ");
      const spark=signals.length>1?'<svg width="120" height="30" style="vertical-align:middle;color:var(--accent)" aria-hidden="true"><polyline points="'+points+'" fill="none" stroke="currentColor" stroke-width="1.8"/></svg> ':'';
      return {lost,moves,cells:[esc(d.name)+'<div class="meta">'+esc(d.area||"")+'</div>',known.length?Math.round(100*online/known.length)+' %':'–',lost,moves,signals.length?spark+signals.at(-1)+' dBm':'–']};
    }).sort((a,b)=>b.lost-a.lost||b.moves-a.moves);
    return '<section class="card section"><h2>Geräte im Zeitverlauf</h2><p class="meta">Sortiert nach Offline-Wechseln und Routerwechseln. Verfügbarkeit zeigt den Anteil vollständig verfügbarer Stichproben. Die Linie zeigt bestätigte Parent-Messungen in zeitlicher Reihenfolge.</p>'+
      (samples.length?table(["Gerät","Verfügbarkeit","Offline-Wechsel","Parent / Next Hop","Parent-RSSI · zuletzt"],rows.map(r=>r.cells)):empty("Noch keine Gerätestichproben in diesem Zeitraum."))+'</section>';
  }
  history(){const start=Date.now()-Number(this.range)*3600000;
    const e=(this.data.events||[]).filter(x=>Date.parse(x.time)>=start).reverse();return '<section class="card section"><div class="cardhead"><h2>Health-Verlauf</h2><select id="range" aria-label="Zeitbereich">'+["1","6","24","48"].map(v=>'<option value="'+v+'" '+(this.range===v?"selected":"")+'>'+v+' h</option>').join("")+'</select></div>'+this.chartMarkup()+'</section>'+(this.data.source==="addon"?"":this.trends(start,e))+'<section class="card"><div class="cardhead"><h2>Ereignisprotokoll</h2><span class="meta">'+e.length+' Ereignisse</span></div>'+(e.length?table(["Zeit","Stufe","Objekt","Ereignis"],e.map(x=>[esc(stamp(x.time)),tag(x.level),esc([x.subject,this.data.devices?.find(d=>d.id===x.device_id)?.area].filter(Boolean).join(" · ")),esc(x.detail)])):empty("Noch keine Ereignisse erfasst."))+'</section>';}
  draw(){const canvas=this.shadowRoot.getElementById("chart");if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;
    const rect=canvas.getBoundingClientRect();const w=rect.width,h=rect.height;if(w<10||h<10)return;const ratio=devicePixelRatio||1;canvas.width=w*ratio;canvas.height=h*ratio;ctx.scale(ratio,ratio);
    const palette=getComputedStyle(canvas);
    const color=palette.getPropertyValue("--muted").trim()||"#8ba3b5";const border=palette.getPropertyValue("--border").trim()||"#577";ctx.font="11px system-ui";ctx.fillStyle=color;ctx.strokeStyle=border;
    const left=34,right=w-12,top=10,bottom=h-14;for(const tick of [0,25,50,75,100]){const y=bottom-(tick/100)*(bottom-top);ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();ctx.fillText(String(tick),1,y+3);}
    const end=Date.now(),start=end-Number(this.range)*3600000;const rows=(this.data?.history||[]).filter(x=>Date.parse(x.time)>=start&&Date.parse(x.time)<=end);
    this.shadowRoot.getElementById("chartStart").textContent=stamp(start);this.shadowRoot.getElementById("chartEnd").textContent=stamp(end);
    if(!rows.some(x=>Number.isFinite(x.score))){ctx.fillText("Noch keine gemessenen Health-Werte",left+10,h/2);return;}
    const accent=palette.getPropertyValue("--accent").trim()||"#37b9ae";
    ctx.strokeStyle=accent;ctx.fillStyle=accent;ctx.lineWidth=2;let last=null;for(const row of rows){if(!Number.isFinite(row.score)){last=null;continue;}const t=Date.parse(row.time),x=left+(t-start)/(end-start)*(right-left),y=bottom-Math.max(0,Math.min(100,row.score))/100*(bottom-top);if(last&&t-last.t<20*60000){ctx.beginPath();ctx.moveTo(last.x,last.y);ctx.lineTo(x,y);ctx.stroke();}ctx.beginPath();ctx.arc(x,y,1.7,0,Math.PI*2);ctx.fill();last={x,y,t};}}
  render(){const d=this.data;const root=this.shadowRoot;
    const detailState=new Map([...root.querySelectorAll("details[data-key]")].map(x=>[x.dataset.key,x.open]));
    const scrolls=[...root.querySelectorAll(".table-wrap")].map(x=>[x.scrollLeft,x.scrollTop]);
    const app=d?.source==="addon";if(app&&["devices","mesh"].includes(this.tab))this.tab="overview";
    this.warnings=(d?.health?.findings||[]).filter(f=>f.level!=="info").length;
    const tabs=app?[["overview","Übersicht"],["network","Netzwerk"],["history","Verlauf"]]:[["mesh","Mesh"],["network","Netzwerk"],["history","Analyse"]];
    const meshScroll=root.querySelector(".mesh-scroll");
    const meshPosition=meshScroll?[meshScroll.scrollLeft,meshScroll.scrollTop]:null;
    cancelAnimationFrame(this.meshFrame);
    const mode = (this.darkMode ?? themeQuery?.matches) ? "dark" : "light";
    const navigation = '<nav aria-label="Diagnosebereiche">'+tabs.map(([k,label])=>'<button data-tab="'+k+'" class="'+(this.tab===k?"active":"")+'" aria-pressed="'+(this.tab===k)+'" aria-label="'+label+'" title="'+label+'">'+(app?label:'<ha-icon aria-hidden="true" icon="mdi:'+navIcons[k]+'"></ha-icon><span>'+label+'</span>'+(k==="mesh"&&this.warnings?'<b class="nav-count">'+this.warnings+'</b>':''))+'</button>').join("")+'</nav>';
    root.innerHTML='<style>'+styles+'</style><main'+(app?'':' class="engelsoft '+mode+(this.tab==="mesh"&&this.list&&this.status!=="border"?" devices-view":"")+'"')+'>'+(app?'':'<div class="shell">'+navigation+'<div class="workspace">')+'<header><div class="brand">'+(app?'<div class="brandmark" aria-hidden="true">T</div>':'')+'<div>'+(app?'<h1>Engelsoft ThreadWatch</h1><p class="subtitle">Host-Netzwerkdiagnose</p>':'<p class="subtitle">Matter &amp; Thread</p><h1>Engelsoft ThreadWatch</h1>')+'</div></div><div class="actions"><span class="meta">Stand: '+esc(stamp(d?.updated_at))+'</span><button class="button" id="export" '+(!d?"disabled":"")+'>JSON exportieren</button><button class="button primary" id="refresh" '+(this.busy?"disabled":"")+'>'+(this.busy?"Lädt …":"Aktualisieren")+'</button></div></header>'+(app?navigation:'')+
    (this.error?'<div class="notice error" role="alert">'+esc(this.error)+(d?" · Letzter bekannter Stand bleibt sichtbar.":"")+'</div>':'')+
    (!d?empty("Diagnosedaten werden geladen …"):this.tab==="mesh"?this.mesh():this.tab==="network"?this.network():this.tab==="history"?this.history():this.overview())+
    '<p class="footer">ThreadWatch '+esc(d?.version??"0.1.0")+' · Lokale, rein lesende Diagnose. Daten können private Netzwerkadressen und Gerätenamen enthalten.</p>'+(app?'':'</div></div>')+'</main>';
    root.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{this.tab=b.dataset.tab;this.render();});
    root.querySelectorAll("[data-mesh-node]").forEach(button=>button.onclick=()=>{
      const key=button.getAttribute("data-mesh-node");
      this.meshSelected=this.meshSelected===key?null:key;
      this.render();
      [...root.querySelectorAll("[data-mesh-node]")].find(node=>node.getAttribute("data-mesh-node")===key)?.focus({preventScroll:true});
    });
    root.querySelectorAll("[data-filter-mesh]").forEach(button=>button.onclick=()=>{
      const key=button.dataset.filterMesh;
      if(key==="issues"||key==="score")this.panel=this.panel===key?null:key;
      else{
        this.panel=null;
        this.status=this.status===key?"all":key;
        if(key==="all")this.filter="";
      }
      this.meshSelected=null;
      this.render();
      root.querySelector(".mesh-scroll")?.scrollTo(0,0);
      root.querySelector('[data-filter-mesh="'+key+'"]')?.focus({preventScroll:true});
    });
    this.meshResize?.disconnect();
    const viewport=root.querySelector(".mesh-scroll");
    if(viewport){
      this.meshResize=new ResizeObserver(()=>{
        const width=Math.max(1200,viewport.clientWidth);
        if(viewport.isConnected&&width!==this.meshGraph.width){this.meshWidth=width;this.render();}
      });
      this.meshResize.observe(viewport);
    }
    const meshCanvas=root.querySelector(".mesh-stage canvas");
    if(meshCanvas)meshCanvas.onpointermove=event=>{
      const title=linkTitle(this.meshGraph,event.offsetX,event.offsetY);
      if(meshCanvas.title!==title){
        meshCanvas.title=title;
        meshCanvas.style.cursor=title?"help":"default";
      }
    };
    const neighbors=root.getElementById("mesh-neighbors");
    if(neighbors)neighbors.onchange=()=>{this.meshNeighbors=neighbors.checked;this.render();};
    if(meshPosition)root.querySelector(".mesh-scroll")?.scrollTo(...meshPosition);
    root.getElementById("refresh").onclick=()=>this.dispatchEvent(new CustomEvent("refresh"));
    root.getElementById("export").onclick=()=>{if(!this.data)return;const u=URL.createObjectURL(new Blob([JSON.stringify(this.data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download="threadwatch-"+new Date().toISOString().slice(0,10)+".json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
    const filter=root.getElementById("filter"),status=root.getElementById("status");
    root.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>{
      this.list=b.dataset.view==="list";
      try{localStorage.setItem("threadwatch.view",b.dataset.view);}catch{}
      this.render();
    });
    root.querySelectorAll("[data-network]").forEach(b=>b.onclick=()=>{this.networkTab=b.dataset.network;this.render();});
    if(filter)filter.oninput=()=>{
      const pos=filter.selectionStart;
      this.filter=filter.value;this.meshSelected=null;this.render();
      const next=root.getElementById("filter");next.focus({preventScroll:true});next.setSelectionRange(pos,pos);
    };
    if(status)status.onchange=()=>{this.status=status.value;this.panel=null;this.meshSelected=null;this.render();};
    const range=root.getElementById("range");if(range)range.onchange=()=>{this.range=range.value;this.render();};
    root.querySelectorAll("details[data-key]").forEach(x=>{if(detailState.has(x.dataset.key))x.open=detailState.get(x.dataset.key);});
    root.querySelectorAll(".table-wrap").forEach((x,i)=>{if(scrolls[i]){x.scrollLeft=scrolls[i][0];x.scrollTop=scrolls[i][1];}});
    requestAnimationFrame(()=>this.draw());
    if(this.tab==="mesh")this.meshFrame=requestAnimationFrame(()=>this.drawMesh());
  }
}
if(!customElements.get("threadwatch-dashboard"))customElements.define("threadwatch-dashboard",ThreadWatchDashboard);
