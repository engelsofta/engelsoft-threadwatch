import assert from "node:assert/strict";
import {trends,sample} from "../custom_components/engelsoft_threadwatch/frontend/visual.js";
import {setLanguage,tr} from "../custom_components/engelsoft_threadwatch/frontend/i18n.js";

const end=Math.floor(Date.now()/3600000);
const archive={};
for(let i=0;i<=120;i++){
  archive[end-120+i]={devices:{a:{battery:90-Math.floor(i/12),sum:-80,count:1}}};
}
assert.equal(trends(archive,"a").days,40);
archive[end].devices.a.battery=100;
assert.equal(trends(archive,"a").days,null);
assert.equal(trends(archive,"unknown").signal.length,0);
assert.ok(sample().devices.every(d=>!d.entities.length));
for(const [code,label] of [["fr","Réseau"],["it","Rete"],["nl","Netwerk"],["es","Red"],["en","Network"],["de","Netzwerk"]]){
  setLanguage(code);
  assert.equal(tr("Netzwerk","Network"),label);
}
