import "./panel.js?v=0.1.55";
import {chart,trends,recorderBattery} from "./visual.js?v=0.1.55";
import {setLanguage,tr} from "./i18n.js?v=0.1.55";

const hourlyRefresh=3600000;

class MeshCard extends HTMLElement {
  setConfig(config){
    this.config=config;
    if(this.isConnected)this.mount();
  }
  set hass(value){
    this._hass=value;
    if(this.panel)this.panel.hass=value;
  }
  connectedCallback(){this.mount();}
  mount(){
    if(!this.config)return;
    const container=document.createElement("ha-card");
    container.style.height=Math.max(360,Number(this.config.height)||680)+"px";
    container.style.overflow="hidden";
    this.panel=document.createElement("engelsoft-threadwatch-panel");
    container.append(this.panel);
    this.replaceChildren(container);
    if(this._hass)this.panel.hass=this._hass;
  }
  getCardSize(){return 10;}
}

class DeviceCard extends HTMLElement {
  constructor(){super();this.attachShadow({mode:"open"});this.generation=0;}
  setConfig(config){
    this.idKey=config.device_id;
    this.load();
  }
  static getStubConfig(){return {device_id:""};}
  static getConfigElement(){return document.createElement("threadwatch-device-editor");}
  set hass(value){
    const changed=this._hass?.connection!==value.connection||this._hass?.language!==value.language;
    this._hass=value;
    if(changed)this.load();
  }
  connectedCallback(){this.load();}
  disconnectedCallback(){clearTimeout(this.timer);this.generation++;}
  getCardSize(){return 4;}
  async load(){
    clearTimeout(this.timer);
    const generation=++this.generation;
    if(!this.isConnected||!this._hass)return;
    setLanguage(this._hass.language);
    const root=this.shadowRoot;
    if(!this.idKey){root.textContent=tr("Gerät auswählen","Select a device");return;}
    try{
      const data=await this._hass.callWS({type:"engelsoft_threadwatch/card",device_id:this.idKey});
      if(generation!==this.generation)return;
      const d=data.device,t=d.thread;
      const parent=t?.links?.find(l=>l.parent);
      if(this.lastId!==d.id||!this.loadedAt||Date.now()-this.loadedAt>hourlyRefresh){
        const readings=await recorderBattery(this._hass,d);
        if(generation!==this.generation)return;
        this.readings=readings;this.lastId=d.id;this.loadedAt=Date.now();
      }
      const history=trends(data.hours,d.id,this.readings);
      root.innerHTML='<style>ha-card{display:block;padding:18px}a{display:block;color:var(--primary-text-color);text-decoration:none}strong{font-size:17px}p,.pulse-row{display:flex;justify-content:space-between;font-size:12px;color:var(--secondary-text-color);margin:9px 0}b{color:var(--primary-color)}</style><ha-card><a><strong></strong><p></p><section></section><footer></footer></a></ha-card>';
      root.querySelector("strong").textContent=d.name;
      root.querySelector("p").textContent=[t?.parent,d.status,(parent?.last_rssi??parent?.rssi)!=null?(parent.last_rssi??parent.rssi)+" dBm":null,d.battery!=null?d.battery+"%":null].filter(Boolean).join(" · ");
      root.querySelector("section").innerHTML=chart(history.signal,"RSSI · dBm",-110,-30)+chart(history.battery,tr("Batterie · %","Battery · %"),0,100);
      if(history.days!=null)root.querySelector("footer").textContent="≈ "+history.days+" d";
      root.querySelector("a").href="/engelsoft-threadwatch?device="+encodeURIComponent(d.id);
    }catch(error){if(generation===this.generation)root.textContent=error.message||"ThreadWatch";}
    finally{if(generation===this.generation)this.timer=setTimeout(()=>this.load(),60000);}
  }
}

class DeviceEditor extends HTMLElement {
  setConfig(config){this.config=config;this.render();}
  set hass(value){this._hass=value;if(this.picker)this.picker.hass=value;else this.render();}
  render(){
    if(!this._hass||!this.config)return;
    const picker=document.createElement("ha-selector");
    picker.hass=this._hass;picker.selector={device:{integration:"matter"}};
    picker.value=this.config.device_id;
    picker.addEventListener("value-changed",event=>this.dispatchEvent(new CustomEvent("config-changed",{
      bubbles:true,composed:true,detail:{config:{...this.config,device_id:event.detail.value}}
    })));
    this.picker=picker;this.replaceChildren(picker);
  }
}
window.customCards??=[];
if(!customElements.get("threadwatch-device-editor"))customElements.define("threadwatch-device-editor",DeviceEditor);
for(const [type,component,name] of [["threadwatch-device",DeviceCard,"ThreadWatch · Device"],["threadwatch-mesh",MeshCard,"ThreadWatch · Mesh"]]){
  if(!customElements.get(type)){
    customElements.define(type,component);
    window.customCards.push({type,name,preview:false});
  }
}
