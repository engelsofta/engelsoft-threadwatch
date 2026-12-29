// Real browser test of the local dashboard against a synthetic HA WebSocket.
// Run with Playwright installed and optionally CHROMIUM_EXECUTABLE configured.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const frontend = path.resolve(__dirname, "../custom_components/engelsoft_threadwatch/frontend");
const html = `<!doctype html><meta charset="utf-8"><engelsoft-threadwatch-panel></engelsoft-threadwatch-panel>
<script type="module">
import "/panel.js";
const data={source:"integration",version:"0.1.55",devices:[
  {id:"a",name:"Test Spare",area:"Storage",status:"offline",entities:[]},
  {id:"b",name:"Test Active",area:"Kitchen",status:"online",entities:[]}
],discovery:{status:"ready",services:[]},health:{score:88,findings:[]},events:[],history:[],
  cached_at:"2026-12-20T12:00:00Z",scan:{running:true,last_success:"2026-12-20T12:00:00Z"}};
window.mockData=data;
window.requests=[];
window.commands=[];
window.autoReturn=id=>{
  Object.assign(data.devices.find(d=>d.id===id),{reserve_returned:true,status:"online"});
  data.health.score=88;
};
window.showTopology=()=>{
  const read_at=new Date().toISOString();
  const identity={network_id:"testnet",router_radios:{1:"a1",2:"a2",3:"a3",4:"a4"}};
  const link=(quality,lqi,rssi)=>({quality,lqi,rssi});
  const route=(ids,q,lqi,rssi)=>({routers:ids,target_router:ids.at(-1),target:"Border "+ids.at(-1),complete:true,hops:ids.map(i=>i<3?"Plug "+i:"Border "+i),links:ids.slice(1).map((_,i)=>i?link("good",3,-67):link(q,lqi,rssi))});
  const plug=(id,paths)=>({id:"plug"+id,name:"Plug "+id,area:"Room "+id,status:"online",entities:[],
    thread:{...identity,scope:"home",router:id,role:5,role_confirmed:true,read_at,links:paths.map(p=>({router:p.routers[1],name:p.hops[1],established:true,...p.links[0]})),paths}});
  const end=(id,parent,q,lqi,rssi)=>({id:"sensor"+id,name:"Sensor "+id,area:"Room "+id,status:"online",entities:[],
    thread:{...identity,scope:"home",parent_router:parent,parent:"Parent "+parent,read_at,links:[{parent:true,router:parent,...link(q,lqi,rssi)}],paths:[]}});
  data.devices=[end(1,3,"good",3,-65),end(2,3,"weak",1,-94),end(3,1,"good",3,-70),end(4,2,"medium",2,-86),
    plug(1,[route([1,2,4],"weak",1,-92),route([1,3],"good",3,-68)]),plug(2,[route([2,4],"good",3,-67)])];
  const standby=end(5,1,"weak",1,-98);
  standby.name="Standby plug";
  standby.router_capable=true;
  Object.assign(standby.thread,{role:4,end_role_confirmed:true});
  data.devices.push(standby);
  Object.assign(data.devices[0],{battery:14,radio_interval:3600,radio_valid_for:3720,
    last_attempt:Date.now()/1000,next_attempt:Date.now()/1000+3600,online_since:new Date(Date.now()-3600000).toISOString()});
  data.history=[-94,-87,-65].map((rssi,i)=>{
    const time=new Date(Date.now()-(3-i)*5*60000).toISOString();
    return {time,score:88,devices:{sensor1:["online",rssi,{time,peers:{"testnet:a3":rssi}}],
      plug1:["online",null,{time,peers:{"testnet:a3":-68+i,"testnet:a2":-92}}]}};
  });
};
window.finishScan=()=>{
  delete data.cached_at;
  data.scan={running:false,last_finished:"2026-12-21T12:00:00Z",last_success:"2026-12-21T12:00:00Z"};
  data.devices[1].name="Test Active Updated";
};
function snapshot(){return structuredClone(data)}
const panel=document.querySelector("engelsoft-threadwatch-panel");
panel.hass={themes:{darkMode:true},connection:{subscribeMessage:async (send,message)=>{
  window.commands.push(message.type);
  window.sendActivity=activity=>send({activity});
  let seq=1;
  send({seq,full:snapshot()});
  window.pushUpdate=()=>{
    const {devices,history,events,...set}=snapshot();
    send({seq:++seq,set,remove:["cached_at"],devices:{order:devices.map(x=>x.id),changed:devices}});
  };
  window.resetStream=()=>{seq=1;send({seq,full:snapshot()});};
  window.pushHistory=()=>send({seq:++seq,set:{},remove:[],history:{keep:1,append:[{time:"sample"}]}});
  return ()=>{window.cancelled=true;};
}},callWS:async message=>{
  window.commands.push(message.type);
  if(message.type.endsWith("/statistics"))return {[Math.floor(Date.now()/3600000)]:{
    start:Date.now()/1000,end:Date.now()/1000,devices:{sensor1:{online:2,samples:2,count:1,sum:-65,square:4225}},
    samples:2,borders:{},radio:{wifi:[6],thread:[15],zigbee:[]}}};
  if(message.type.endsWith("/timeline")){
    if(!message.time)return [2,1].map((n,i)=>({time:new Date(Date.now()-n*60000).toISOString(),kind:i?"offline":"sample"}));
    const frame=snapshot();frame.updated_at=message.time;frame.devices[0].name="Past sensor";return frame;
  }
  if(message.type.endsWith("/refresh"))data.scan.running=true;
  if(message.type.endsWith("/reserve")){
    window.requests.push(message);
    if(window.rejectReserve){window.rejectReserve=false;throw new Error("Reserve test failure");}
    data.devices.find(d=>d.id===message.device_id).reserve=message.reserve;
    data.health.score=data.devices.some(d=>d.status==="offline"&&!d.reserve)?88:100;
  }
  if(message.ack){window.pushUpdate();return null;}
  return snapshot();
}};
</script>`;
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];
    page.on("pageerror",err=>errors.push(err.message));
    await page.route("http://threadwatch.test/**",route=>{
      const name=new URL(route.request().url()).pathname;
      if(name==="/")return route.fulfill({contentType:"text/html",body:html});
      if(["/locales.js","/cards.js","/visual.js","/diagnostics.js","/insights.js","/panel.js","/dashboard.js","/mesh.js","/i18n.js","/device-hover.js"].includes(name))
        return route.fulfill({contentType:"application/javascript",body:fs.readFileSync(path.join(frontend,name.slice(1)))});
      if(["/room-interior.png","/room-background.png"].includes(name))
        return route.fulfill({contentType:"image/png",body:fs.readFileSync(path.join(frontend,name.slice(1)))});
      return route.abort();
    });
    page.setDefaultTimeout(6500);
    await page.goto("http://threadwatch.test/");
    const reserve=page.locator("#reserve-tile");
    const popover=page.locator("#reserve-popover");
    const active=page.locator(".mesh-node[data-drag-device=a]");
    await active.waitFor();
    const matterTile=page.locator("[data-filter-mesh=all]");
    assert.equal(await matterTile.getAttribute("aria-pressed"),"true");
    await page.waitForFunction(()=>getComputedStyle(document.querySelector("engelsoft-threadwatch-panel").dashboard.shadowRoot.querySelector("[data-filter-mesh=all] b")).color==="rgb(197, 208, 223)");
    assert.match(await matterTile.evaluate(e=>getComputedStyle(e,"::after").backgroundImage),/radial-gradient/);
    assert.equal(await matterTile.evaluate(e=>getComputedStyle(e,"::after").borderWidth),"0px");
    assert.match(await matterTile.locator(".tile-note").textContent(),/Thread-Router/);
    if(process.env.THREADWATCH_SCREENSHOT_DIR)await page.locator(".mesh-tiles").screenshot({path:path.join(process.env.THREADWATCH_SCREENSHOT_DIR,"strip-dark.png")});
    assert.equal(await reserve.getAttribute("aria-expanded"),"false");
    assert.equal(await page.locator(".reserve-bench").count(),0);
    assert.equal(await page.locator("[data-reserve-drop]").count(),1);
    assert.equal(await page.locator(".mesh-tiles .mesh-tile").count(),7);
    await page.waitForFunction(()=>{
      const tile=document.querySelector("engelsoft-threadwatch-panel").dashboard.shadowRoot.querySelector("#reserve-tile");
      return tile&&getComputedStyle(tile).borderTopWidth==="0px";
    });
    assert.equal(await reserve.evaluate(e=>getComputedStyle(e,"::before").width),"1px");
    assert.ok((await reserve.boundingBox()).height>=70);
    assert.match(await page.locator("main.engelsoft").evaluate(e=>getComputedStyle(e).backgroundImage),/room-interior\.png/);
    if(process.env.THREADWATCH_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.THREADWATCH_SCREENSHOT_DIR,"threadwatch-dark.png")});
    assert.equal(await page.locator("#scan-status").getAttribute("data-running"),"true");
    assert.match(await page.locator("#scan-status").textContent(),/gespeicherter Stand/);
    assert.deepEqual(await page.evaluate(()=>window.commands),["engelsoft_threadwatch/stream"]);
    await page.evaluate(()=>{
      const panel=document.querySelector("engelsoft-threadwatch-panel");
      window.originalNode=panel.dashboard.shadowRoot.querySelector('[data-drag-device="a"]');
      window.originalCanvas=panel.dashboard.shadowRoot.querySelector(".mesh-stage canvas");
      window.finishScan();window.pushUpdate();
    });
    await page.getByText("Test Active Updated",{exact:true}).waitFor();
    assert.equal(await page.locator("#scan-status").getAttribute("data-running"),"false");
    assert.equal(await page.evaluate(()=>{
      const root=document.querySelector("engelsoft-threadwatch-panel").dashboard.shadowRoot;
      return root.querySelector('[data-drag-device="a"]')===window.originalNode &&
        root.querySelector(".mesh-stage canvas")===window.originalCanvas;
    }),true);
    assert.ok((await page.evaluate(()=>window.commands)).every(type=>type.endsWith("/stream")));
    await page.getByRole("button",{name:"Aktualisieren",exact:true}).click();
    await page.waitForFunction(()=>window.commands.some(type=>type.endsWith("/refresh")));
    assert.equal(await page.locator("#scan-status").getAttribute("data-running"),"true");
    assert.equal(await active.count(),1);
    await page.evaluate(()=>{window.finishScan();window.pushUpdate();});
    await page.waitForFunction(()=>document.querySelector("engelsoft-threadwatch-panel").dashboard.shadowRoot.getElementById("scan-status").dataset.running==="false");
    // A canceled drag lights the target immediately and cleans up without a write.
    const transfer=await page.evaluateHandle(()=>new DataTransfer());
    await active.dispatchEvent("dragstart",{dataTransfer:transfer});
    assert.ok(await reserve.evaluate(e=>e.classList.contains("drop-ready")));
    assert.equal(await reserve.locator(".drop-label").isVisible(),true);
    assert.equal(await reserve.evaluate(e=>getComputedStyle(e,"::after").animationName),"reserve-pulse");
    await reserve.dispatchEvent("dragover",{dataTransfer:transfer});
    assert.ok(await reserve.evaluate(e=>e.classList.contains("drop-over")));
    await active.dispatchEvent("dragend",{dataTransfer:transfer});
    assert.equal(await reserve.evaluate(e=>e.classList.contains("drop-ready")),false);
    assert.deepEqual(await page.evaluate(()=>window.requests),[]);

    // A failed persistence request does not play the success animation.
    await page.evaluate(()=>{window.rejectReserve=true;});
    await active.dragTo(reserve);
    await page.getByText("Reserve test failure",{exact:false}).waitFor();
    assert.equal(await reserve.locator("b").textContent(),"0");
    assert.equal(await reserve.evaluate(e=>e.classList.contains("drop-confirmed")),false);
    await page.evaluate(()=>window.requests.length=0);

    // Desktop drag-and-drop only targets the status strip.
    await active.dragTo(reserve);
    await page.waitForFunction(()=>document.querySelector("engelsoft-threadwatch-panel").dashboard.shadowRoot.querySelector("#reserve-tile b").textContent==="1");
    assert.equal(await active.count(),0);
    assert.ok(await reserve.evaluate(e=>e.classList.contains("drop-confirmed")));
    assert.equal(await reserve.getAttribute("aria-expanded"),"false");
    assert.equal(await page.locator("[data-filter-mesh=score] b").textContent(),"100");
    await reserve.click();
    await popover.getByText("Test Spare",{exact:true}).waitFor();
    assert.equal(await page.locator(".mesh-node[data-drag-device=b]").count(),1);
    await page.keyboard.press("Escape");
    assert.equal(await popover.isVisible(),false);
    await reserve.click();
    await page.locator(".mesh-legend").click();
    assert.equal(await popover.isVisible(),false);
    await reserve.click();
    await popover.getByRole("button",{name:"Einwechseln",exact:true}).click();
    await active.waitFor();
    assert.equal(await popover.getByText("Test Spare",{exact:true}).count(),0);

    // Reentry works across theme changes.
    const activeRow=active;
    await page.keyboard.press("Escape");

    await activeRow.waitFor();
    await activeRow.dragTo(reserve);
    await page.waitForFunction(()=>document.querySelector("engelsoft-threadwatch-panel").dashboard.shadowRoot.querySelector("#reserve-tile b").textContent==="1");
    assert.equal(await activeRow.count(),0);
    await reserve.click();
    await popover.getByText("Test Spare",{exact:true}).waitFor();
    await page.evaluate(()=>{
      const panel=document.querySelector("engelsoft-threadwatch-panel");
      panel.hass={...panel._hass,themes:{darkMode:false}};
    });
    await popover.getByText("Test Spare",{exact:true}).waitFor();
    assert.equal(await page.locator("main.engelsoft.light").count(),1);
    assert.equal(await matterTile.locator("b").evaluate(e=>getComputedStyle(e).color),"rgb(82, 107, 133)");
    assert.equal(await matterTile.evaluate(e=>getComputedStyle(e,"::after").backgroundColor),"rgba(0, 0, 0, 0)");
    assert.match(await page.locator("main.engelsoft.light").evaluate(e=>getComputedStyle(e).backgroundImage),/room-background\.png/);
    if(process.env.THREADWATCH_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.THREADWATCH_SCREENSHOT_DIR,"threadwatch-light.png")});
    await popover.getByRole("button",{name:"Einwechseln",exact:true}).click();
    await activeRow.waitFor();
    assert.equal(await reserve.locator("b").textContent(),"0");

    await page.keyboard.press("Escape");
    // A new server snapshot after a reserved device returns updates an open popover.
    await activeRow.dragTo(reserve);
    await page.waitForFunction(()=>document.querySelector("engelsoft-threadwatch-panel").dashboard.shadowRoot.querySelector("#reserve-tile b").textContent==="1");
    await reserve.click();
    await popover.getByText("Test Spare",{exact:true}).waitFor();
    await page.evaluate(()=>{window.autoReturn("a");window.pushUpdate();});
    const ready=popover.getByText("Wieder erreichbar",{exact:true});
    await ready.waitFor();
    assert.equal(await ready.evaluate(e=>getComputedStyle(e,"::after").animationName),"ready-ring");
    await page.emulateMedia({reducedMotion:"reduce"});
    assert.equal(await ready.evaluate(e=>getComputedStyle(e,"::after").animationName),"none");
    await page.emulateMedia({reducedMotion:"no-preference"});
    assert.equal(await activeRow.count(),0);
    assert.equal(await reserve.locator("b").textContent(),"1");
    await popover.getByRole("button",{name:"Einwechseln",exact:true}).click();
    await activeRow.waitFor();
    assert.equal(await popover.getByText("Keine Reservegeräte.",{exact:true}).isVisible(),true);
    assert.equal(await reserve.locator("b").textContent(),"0");

    assert.deepEqual(await page.locator("nav button").evaluateAll(nodes=>nodes.map(n=>n.dataset.tab)),["mesh","thread","events","stats"]);
    await page.evaluate(()=>{
      const dash=document.querySelector("engelsoft-threadwatch-panel").dashboard;
      dash.data=window.mockData;
      dash.data.devices[0].thread={mesh_scope:"test/abcd",network_id:"test"};
      dash.data.devices[1].thread={mesh_scope:"home/1234",network_id:"home"};
      dash.data.events=Array.from({length:100},(_,i)=>({time:new Date().toISOString(),level:"info",subject:"Test",detail:"Event "+i}));
    });
    for(const width of [1440,320,390,467]){
      const height=width===1440?1000:844;
      await page.setViewportSize({width,height});
      for(const tab of ["thread","events"]){
        await page.locator("[data-tab="+tab+"]").click();
        assert.equal(await page.locator("[data-network],.switches").count(),0);
        const box=await page.locator(".table-wrap").evaluate(el=>el.getBoundingClientRect().toJSON());
        assert.ok(Math.abs(height-box.y-box.height)<35,JSON.stringify(box));
        assert.ok(await page.locator("main.engelsoft").evaluate(el=>el.scrollWidth<=el.clientWidth));
        if(tab==="thread"){
          for(const column of [0,1,2,3]){
            const sort=page.locator("[data-sort='"+column+"']");
            const first=page.locator("tbody tr").first().locator("td").nth(column);
            await sort.click();
            assert.equal(await first.textContent(),["Test Active Updated","Kitchen","home","1234"][column]);
            await sort.click();
            assert.equal(await first.textContent(),["Test Spare","Storage","test","abcd"][column]);
          }
          const search=page.locator("#part-query");
          await search.fill("TEST AbCd");
          assert.equal(await page.locator("tbody tr").count(),1);
          await search.fill("");
          await page.locator("[data-col='1']").click();
          const boxes=page.locator(".part-choice input");
          await boxes.first().check();
          assert.equal(await page.locator("tbody tr").count(),1);
          await boxes.last().check();
          assert.equal(await page.locator("tbody tr").count(),2);
          await page.locator("[data-col='2']").click();
          await boxes.first().check();
          assert.equal(await page.locator("tbody tr").count(),1);
          await page.keyboard.press("Escape");
          await page.locator("[data-remove='2']").click();
          assert.equal(await page.locator("tbody tr").count(),2);
          await search.fill("missing");
          assert.equal(await page.locator("tbody tr").count(),0);
          await page.locator(".part-clear").click();
          assert.equal(await page.locator("tbody tr").count(),2);
        }
        if(tab==="events")assert.ok(await page.locator(".table-wrap").evaluate(el=>el.scrollHeight>el.clientHeight));
      }
    }
    await page.evaluate(()=>{
      const dash=document.querySelector("engelsoft-threadwatch-panel").dashboard;
      dash.data=window.mockData;
      delete dash.data.devices[0].thread;delete dash.data.devices[1].thread;
      dash.data.events=[];
    });
    await page.getByRole("button",{name:"Mesh",exact:true}).click();

    // On a narrow viewport the popover and reserve tile stay inside the strip.
    await page.setViewportSize({width:390,height:844});
    await page.locator(".mesh-card").waitFor();
    await page.waitForFunction(()=>document.querySelector("engelsoft-threadwatch-panel").dashboard.shadowRoot.querySelector(".mesh-card")?.getBoundingClientRect().y<450);
    if(process.env.THREADWATCH_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.THREADWATCH_SCREENSHOT_DIR,"mesh-phone.png")});
    if(await popover.isVisible())await reserve.click();
    await page.locator("#layers").click();
    const menuBox=await page.locator("#map-options").boundingBox();
    assert.ok(menuBox.x>=0&&menuBox.x+menuBox.width<=390&&menuBox.y>=0&&menuBox.y+menuBox.height<=844);
    await page.keyboard.press("Escape");
    await page.locator("#map-options").waitFor({state:"hidden"});
    await reserve.click();
    const stripBox=await page.locator(".status-region").boundingBox(),popBox=await popover.boundingBox();
    assert.ok(popBox.x>=stripBox.x-1&&popBox.x+popBox.width<=stripBox.x+stripBox.width+1);
    assert.equal(await popover.getByText("Keine Reservegeräte.",{exact:true}).isVisible(),true);
    assert.deepEqual(await page.evaluate(()=>window.requests.map(r=>[r.device_id,r.reserve])),
      [["a",true],["a",false],["a",true],["a",false],["a",true],["a",false]]);
    await page.setViewportSize({width:1440,height:1000});
    assert.equal(await page.locator("[data-view],#mesh-neighbors,#chart").count(),0);
    await page.locator("[data-filter-mesh=score]").click();
    await page.locator("#chart").waitFor();
    await page.locator('[data-action=coverage]').click();
    assert.equal(await page.locator("#status").inputValue(),"group:missing");
    assert.equal(await page.locator(".mesh-card > .diag-tools").count(),0);
    await page.locator("#status").selectOption("all");
    await page.locator("[data-filter-mesh=score]").click();
    await page.locator("#range").selectOption("6");
    await page.locator("[data-filter-mesh=score]").click();
    await page.evaluate(()=>{window.showTopology();window.resetStream();});
    await page.locator('.mesh-node.dual[data-column="1"]').first().waitFor();
    assert.equal(await page.locator(".mesh-node.dual").count(),3);
    await page.locator("#layers").click();
    await page.locator("#arrange").selectOption("area");
    assert.ok(await page.locator(".diag-section").count()>1);
    await page.locator("#layers").click();
    await page.locator("#arrange").selectOption("");
    await page.locator("#layers").click();
    await page.locator('[data-action=edit]').click();
    const card=page.locator('[data-drag-device=sensor1]');
    const box=await card.boundingBox();
    await page.mouse.move(box.x+50,box.y+30);
    await page.mouse.down();
    await page.mouse.move(box.x+90,box.y+30,{steps:4});
    await page.mouse.up();
    assert.ok(Math.abs((await card.boundingBox()).x-box.x-40)<2);
    await page.locator("#layers").click();
    await page.locator('[data-action=reset]').click();
    await page.locator("#layers").click();
    await page.locator('[data-action=edit]').click();
    const hit=await page.evaluate(()=>{
      const dash=document.querySelector("engelsoft-threadwatch-panel").dashboard;
      const canvas=dash.shadowRoot.querySelector(".mesh-stage canvas");
      const rect=canvas.getBoundingClientRect();
      return dash.meshGraph.lines.map(({badge:b})=>({x:rect.x+b.x,y:rect.y+b.y})).find(p=>dash.shadowRoot.elementFromPoint(p.x,p.y)===canvas);
    });
    await page.mouse.move(hit.x,hit.y);
    await page.locator("#link-hover").waitFor();
    await page.mouse.click(hit.x,hit.y);
    await page.locator(".drawer").waitFor();
    await page.locator(".drawer [data-action=close]").click();
    await page.locator("#layers").click();
    await page.locator('[data-action=mode][data-value=dependencies]').click();
    await page.locator('.mesh-node[data-column="1"]').first().click({button:"right"});
    await page.locator('[data-action=stop]').click();
    await page.locator("#layers").click();
    await page.locator('[data-action=mode][data-value=network]').click();
    await page.locator('[data-drag-device=sensor1]').click({modifiers:["Shift"]});
    assert.match(await page.locator(".drawer").innerText(),/Letzte Abfrage.*\nLetzte Messung.*\nNächste Abfrage/);
    await page.evaluate(()=>window.sendActivity({id:"sensor1",out:false,ms:82,at:Date.now()/1000}));
    assert.match(await page.locator("#pulse-live").innerText(),/82 ms/);
    await page.locator('.drawer [data-action=favorite]').click();
    await page.locator('.drawer [data-action=close]').click();
    await page.locator('[data-tab=stats]').click();
    await page.locator('[data-action=range][data-value="720"]').click();
    await page.getByText("-65.0",{exact:true}).waitFor();
    await page.locator('[data-tab=mesh]').click();
    const standby=page.locator(".mesh-node.dual[data-column='0']");
    assert.match(await standby.innerText(),/Standby/);
    assert.match(await standby.innerText(),/Aktuell Endgerät/);
    assert.match(await page.locator("[data-drag-device=plug1] .radio").innerText(),/Aktiv/);
    if(await popover.isVisible())await reserve.click();
    const geometry=()=>page.locator(".mesh-stage").evaluate(el=>{
      const node=el.querySelector(".mesh-node");
      const graph=el.getRootNode().host.meshGraph;
      return [el.offsetWidth,node.getBoundingClientRect().width,node.getBoundingClientRect().height,
        getComputedStyle(node).fontSize,graph.lines[0].badge.width,graph.pitch];
    });
    const normal=await geometry();
    await page.locator("#zoom-in").click();
    assert.ok((await geometry())[0]>normal[0]);
    await page.locator(".mesh-scroll").dispatchEvent("wheel",{ctrlKey:true,deltaY:-100});
    assert.equal(await page.locator("#zoom-reset").innerText(),"120%");
    for(let i=0;i<8;i++)await page.locator("#zoom-in").click();
    const enlarged=await geometry();
    assert.equal(enlarged[0],normal[0]*2);
    assert.deepEqual(enlarged.slice(1,5),normal.slice(1,5));
    assert.equal(enlarged[5],normal[5]*2);
    await page.locator("#zoom-reset").click();
    assert.deepEqual(await geometry(),normal);
    await page.locator("#fullscreen").click();
    await page.waitForFunction(()=>!!document.fullscreenElement);
    await page.locator("#fullscreen").click();
    await page.waitForFunction(()=>!document.fullscreenElement);
    await page.locator("#time-toggle").click();
    await page.locator("[data-action=compare]").click();
    await page.getByText("Keine Unterschiede",{exact:false}).first().waitFor();
    await page.locator("#play").click();
    await page.getByText("Past sensor",{exact:true}).waitFor();
    assert.equal(await reserve.count(),0);
    assert.ok(await page.locator("#refresh").isDisabled());
    await page.waitForFunction(()=>document.querySelector("engelsoft-threadwatch-panel").dashboard.position===1);
    await page.locator("#live").click();
    await page.getByText("Sensor 1",{exact:true}).waitFor();
    assert.equal(await reserve.count(),1);
    await page.evaluate(()=>{window.open=url=>{window.openedDevice=url;};});
    await page.locator("[data-drag-device=sensor1]").dblclick();
    assert.equal(await page.evaluate(()=>window.openedDevice),"/config/devices/device/sensor1");
    assert.equal(await page.locator(".low-battery").count(),1);
    assert.equal(await page.locator("#mesh-hover").isVisible(),false);
    await page.mouse.move(20,20);
    const hover=page.locator("#mesh-hover");
    const sensor=page.locator("[data-drag-device=sensor1]");
    await sensor.hover();
    await page.waitForTimeout(450);
    assert.equal(await hover.isVisible(),false);
    assert.ok(await page.evaluate(()=>document.querySelector("engelsoft-threadwatch-panel").dashboard.meshGraph.focus.edges.size>0));
    assert.equal(await page.locator(".mesh-detail").count(),0);
    await sensor.click();
    await hover.waitFor();
    assert.match(await hover.innerText(),/Sensor 1/);
    assert.equal(await hover.locator(".hover-head .phone-battery").textContent(),"14 %");
    assert.equal(await hover.locator(".phone-battery i span").evaluate(el=>el.style.width),"14%");
    assert.doesNotMatch(await hover.locator(".hover-facts").innerText(),/Batterie/);
    assert.match(await hover.innerText(),/1 h 0 min/);
    assert.match(await hover.innerText(),/-65/);
    assert.equal(await hover.locator(".rssi-points circle").count(),3);
    assert.equal(await sensor.getAttribute("title"),null);
    assert.equal(await hover.locator(".hover-summary b").count(),3);
    assert.equal(await hover.locator(".hover-chart").evaluate(e=>getComputedStyle(e).color),await hover.locator(".hover-readings strong").first().evaluate(e=>getComputedStyle(e).color));
    assert.equal(await hover.locator(".signal-key span").count(),3);
    assert.deepEqual(await hover.locator(".rssi-points circle").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("fill"))),["var(--bad)","var(--warn)","var(--good)"]);
    assert.match(await hover.locator(".rssi-path").evaluate(e=>getComputedStyle(e).stroke),/signal-bands/);
    const hoverBox=await hover.boundingBox();
    assert.ok(hoverBox.x>=12 && hoverBox.x+hoverBox.width<=1440-11 && hoverBox.y>=12 && hoverBox.y+hoverBox.height<=1000-11);
    await page.mouse.move(20,20);
    assert.ok(await hover.isVisible());
    await sensor.click();
    await hover.waitFor({state:"hidden"});
    await page.locator("[data-drag-device=sensor2]").click();
    await hover.waitFor();
    assert.match(await hover.innerText(),/Noch keine bestätigten Verlaufsmessungen/);
    assert.equal(await hover.locator("svg").count(),0);
    await page.mouse.move(20,20);
    await page.locator("[data-drag-device=plug1]").click();
    await hover.waitFor();
    assert.equal(await hover.locator(".rssi-points circle").count(),3);
    assert.match(await hover.innerText(),/Border 3/);
    await page.keyboard.press("Escape");
    await hover.waitFor({state:"hidden"});
    await page.mouse.move(20,20);
    await hover.waitFor({state:"hidden"});
    const border=page.locator('.mesh-node[data-column="2"]').first();
    await border.click();
    await hover.waitFor();
    assert.match(await hover.innerText(),/IP-Adressen/);
    assert.equal(await hover.locator(".rssi-points circle").count(),0);
    await border.click();
    await hover.waitFor({state:"hidden"});
    // Dragging a node closes its tooltip and leaves the reserve target functional.
    await sensor.click();
    await hover.waitFor();
    const dragTransfer=await page.evaluateHandle(()=>new DataTransfer());
    await sensor.dispatchEvent("dragstart",{dataTransfer:dragTransfer});
    await hover.waitFor({state:"hidden"});
    assert.equal(await reserve.evaluate(e=>e.classList.contains("drop-ready")),true);
    await sensor.dispatchEvent("dragend",{dataTransfer:dragTransfer});
    await page.mouse.move(20,20);
    for(const darkMode of [false,true]){
      await page.evaluate(darkMode=>{
        const panel=document.querySelector("engelsoft-threadwatch-panel");
        panel.hass={...panel._hass,themes:{darkMode}};
      },darkMode);
      await page.locator("main.engelsoft."+(darkMode?"dark":"light")).waitFor();
      const meshStyle=await page.locator(".mesh-scroll").evaluate(e=>{
        const c=getComputedStyle(e);
        return {background:c.backgroundColor,image:c.backgroundImage,border:c.borderTopWidth,overflow:c.overflow};
      });
      assert.deepEqual(meshStyle,{background:"rgba(0, 0, 0, 0)",image:"none",border:"0px",overflow:"auto"});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const mesh=await page.evaluate(()=>{
        const dash=document.querySelector("engelsoft-threadwatch-panel").dashboard;
        const graph=dash.meshGraph, canvas=dash.shadowRoot.querySelector("canvas");
        const pixel=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
        return {links:graph.lines.length,weak:graph.lines.some(l=>l.quality==="weak"&&l.onWeakPath),
          redundant:graph.lines.some(l=>l.quality==="weak"&&l.redundant&&l.dash.length),
          badge:graph.lines.every(l=>l.badge.width>=84&&l.badge.width<=126),
          painted:pixel.some((v,i)=>i%4===3&&v>0)};
      });
      assert.ok(mesh.links>=7 && mesh.weak && mesh.redundant && mesh.badge && mesh.painted);
      await sensor.click();
      await hover.waitFor();
      assert.equal(await hover.locator(".rssi-points circle").count(),3);
      for(const selector of [".hover-readings>div+div",".hover-summary span+span"]){
        assert.equal(await hover.locator(selector).first().evaluate(e=>getComputedStyle(e,"::before").width),"1px");
      }
      if(process.env.THREADWATCH_SCREENSHOT_DIR)await hover.screenshot({path:path.join(process.env.THREADWATCH_SCREENSHOT_DIR,"threadwatch-hover-"+(darkMode?"dark":"light")+".png")});
      await sensor.click();
      await hover.waitFor({state:"hidden"});
    }
    await page.evaluate(()=>{
      const panel=document.querySelector("engelsoft-threadwatch-panel");
      panel.hass={...panel._hass,language:"en"};
    });
    await page.getByRole("button",{name:"Refresh",exact:true}).waitFor();
    assert.match(await page.locator(".mesh-legend").innerText(),/Redundant route/);
    await sensor.click();
    await hover.waitFor();
    assert.match(await hover.innerText(),/RSSI history/);
    await page.mouse.move(20,20);
    assert.doesNotMatch(await page.locator('.mesh-node.dual[data-column="1"]').first().innerText(),/Available/);
    await page.locator('.mesh-node.dual[data-column="1"]').first().click();
    await hover.waitFor();
    assert.match(await hover.innerText(),/Available/);
    assert.equal(await hover.locator(".hover-head ha-icon").count(),0);
    await page.locator('.mesh-node.dual[data-column="1"]').first().click();
    await hover.waitFor({state:"hidden"});
    assert.equal(await page.locator(".mesh-detail").count(),0);
    await page.evaluate(()=>{
      window.mockData.discovery.services=[{id:"gw",name:"Test gateway",kind:"border_router",
        addresses:["192.0.2.1"],host:"test.local",activity:{state:"exchange",tx:3,rx:2,
          replies:2,other:1,last:1700000000,via:"Other gateway"}}];
      window.resetStream();
    });
    const gateway=page.locator(".mesh-node").filter({hasText:"Test gateway"});
    await gateway.locator(".br-activity").waitFor();
    await gateway.click();
    await hover.waitFor();
    assert.match(await hover.innerText(),/Return traffic observed/);
    assert.match(await hover.innerText(),/Other gateway/);
    await gateway.click();
    await page.evaluate(()=>{
      window.mockData.devices.find(d=>d.id==="plug1").thread.role=6;
      window.resetStream();
    });
    const crown=page.locator("[data-drag-device=plug1] .part-leader");
    await crown.waitFor({timeout:3000});
    assert.match(await crown.getAttribute("style"),/muted/);
    await page.evaluate(()=>{
      window.mockData.devices.find(d=>d.id==="plug1").thread.role=5;
      window.resetStream();
    });
    await crown.waitFor({state:"detached",timeout:3000});
    await page.evaluate(()=>{
      window.mockData.devices.find(d=>d.id==="plug1").thread.role=6;
      window.mockData.partitions=[{network:"TEST",state:"persistent",scans:3,groups:[
        {id:"00000001",members:[{id:"sensor1",leader:false}]},
        {id:"00000002",members:[{id:"plug1",leader:true,tone:"bad",best:-95,changes:3}]}]}];
      window.resetStream();
    });
    await page.getByText(/Persistent split/).waitFor();
    assert.match(await page.locator(".scope-chip").last().getAttribute("title"),/Persistently weak router link.*-95 dBm/);
    assert.match(await crown.getAttribute("style"),/bad/);
    const chip=page.locator(".scope-chip").first();
    await chip.click();
    assert.equal(await chip.getAttribute("aria-pressed"),"true");
    await chip.click();
    await page.getByRole("button",{name:"Thread",exact:true}).click();
    await page.getByText("Reported partitions",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Events",exact:true}).click();
    await page.getByText("Event log",{exact:true}).waitFor();
    await page.locator("[data-tab=mesh]").click();
    const layer=async key=>{
      await page.locator("#layers").click();
      await page.locator('#map-options [data-visual="'+key+'"]').click();
    };
    await layer("demo");
    assert.equal(await page.locator(".mesh-node").count(),7);
    await layer("heat");
    await layer("latency");
    await layer("fit");
    await layer("fit");
    const png=page.waitForEvent("download");
    await layer("png");
    assert.equal(fs.readFileSync(await (await png).path()).subarray(1,4).toString(),"PNG");
    await layer("wall");
    await page.locator("#exit-wall").click();
    const download=page.waitForEvent("download");
    await layer("report");
    const report=fs.readFileSync(await (await download).path(),"utf8");
    assert.doesNotMatch(report,/Flurlicht|Steckdose|Studio|0x/);
    await page.keyboard.press("Escape");
    await page.locator(".mesh-card [data-visual=demo]").click();
    await page.evaluate(async()=>{
      await import("/cards.js");
      const card=document.createElement("threadwatch-device");
      card.setConfig({device_id:"sample"});
      card.hass={language:"fr",callWS:async()=>({device:{id:"sample",name:"Test card",status:"online"},hours:{}})};
      document.body.append(card);
    });
    await page.locator("threadwatch-device strong").waitFor();
    await page.evaluate(()=>document.querySelector("threadwatch-device").remove());
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>{
      const panel=document.querySelector("engelsoft-threadwatch-panel");
      window.pushHistory();
      const last=panel.dashboard.live.history.at(-1).time;
      panel.remove();
      return last==="sample"&&window.cancelled;
    }),true);
    console.log("Cache-first startup, WebSocket deltas, incremental nodes/canvas, manual scan status, status strip, drag highlight, drop confirmation, reserve popover, light/dark and narrow layout passed.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
