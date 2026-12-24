import {tr} from "./i18n.js?v=0.1.45";
import "./dashboard.js?v=0.1.45";
class ThreadWatchPanel extends HTMLElement {
  constructor(){super();this.attachShadow({mode:"open"});this._loading=false;}
  connectedCallback(){
    this.shadowRoot.innerHTML='<style>:host{position:relative;display:flex;flex-direction:column;height:100%;overflow:auto}threadwatch-dashboard{flex:1;min-height:0}ha-menu-button{display:none;flex:none;position:absolute;top:10px;left:8px;z-index:2;width:44px;height:44px}@media(max-width:850px){ha-menu-button{display:block}}</style><ha-menu-button></ha-menu-button><threadwatch-dashboard></threadwatch-dashboard>';
    this.dashboard=this.shadowRoot.querySelector("threadwatch-dashboard");
    this.dashboard.timelineRequest=time=>this._hass.callWS({type:"engelsoft_threadwatch/timeline",...(time?{time}:{})});
    this.dashboard.language=this._hass?.language;
    this.dashboard.theme=this._hass?.themes?.darkMode;
    this.dashboard.addEventListener("refresh",()=>this.load(true));
    this.dashboard.addEventListener("reserve-change",event=>this.setReserve(event.detail));
    if(this._hass)this.load();
    this.timer=setInterval(()=>this.load(),3000);
    this.onVisible=()=>{if(!document.hidden)this.load();};
    document.addEventListener("visibilitychange",this.onVisible);
    this.resizePanel=()=>{
      const top=Math.max(0,this.dashboard.getBoundingClientRect().top);
      this.dashboard.style.setProperty("--threadwatch-available-height",`${Math.max(0,window.innerHeight-top)}px`);
      this.dashboard.draw();
    };
    this.resize=new ResizeObserver(this.resizePanel);
    this.resize.observe(this);
    this.resize.observe(this.shadowRoot.querySelector("ha-menu-button"));
    window.addEventListener("resize",this.resizePanel);
    this.resizePanel();
  }
  disconnectedCallback(){
    clearInterval(this.timer);
    document.removeEventListener("visibilitychange",this.onVisible);
    this.resize?.disconnect();
    window.removeEventListener("resize",this.resizePanel);
  }
  set hass(hass){
    const first=!this._hass;
    this._hass=hass;
    const menu=this.shadowRoot.querySelector("ha-menu-button");
    if(menu)menu.hass=hass;
    if(this.dashboard){this.dashboard.language=hass?.language;this.dashboard.theme=hass?.themes?.darkMode;}
    if(first&&this.dashboard)this.load();
  }
  async load(refresh=false){
    if(!this._hass||!this.dashboard||this._reserveBusy||(!refresh&&document.hidden))return;
    const revision=this._reserveRevision||0;
    if(this._loading){if(refresh)this._pending=true;return;}
    this._loading=true;
    if(refresh){this.dashboard.busy=true;this.dashboard.updateScanStatus();}
    try{const data=await this._hass.callWS({type:"engelsoft_threadwatch/"+(refresh?"refresh":"snapshot")});
      if(data&&revision===(this._reserveRevision||0)&&this.isConnected)this.dashboard.snapshot=data;}
    catch(err){this.dashboard.failure=err.message||tr("Home Assistant ist nicht erreichbar.","Home Assistant is unreachable.");}
    finally{this._loading=false;if(refresh){this.dashboard.busy=false;this.dashboard.updateScanStatus();}
      if(this._pending&&this.isConnected){this._pending=false;this.load(true);}}
  }
  async setReserve({device_id,reserve}){
    if(this._reserveBusy||!this._hass)return;
    this._reserveBusy=true;
    this._reserveRevision=(this._reserveRevision||0)+1;
    this.dashboard.reserveBusy=true;
    this.dashboard.render(true);
    try{
      const data=await this._hass.callWS({type:"engelsoft_threadwatch/reserve",device_id,reserve});
      this.dashboard.snapshot=data;
      if(reserve&&data?.devices?.some(d=>d.id===device_id&&d.reserve))this.dashboard.confirmReserveDrop();
    }catch(err){
      this.dashboard.failure=err.message||tr("Reserve-Einstellung konnte nicht gespeichert werden.","Reserve setting could not be saved.");
    }finally{
      this._reserveBusy=false;
      this.dashboard.reserveBusy=false;
      this.dashboard.render(true);
      if(!reserve&&this.dashboard.reserveOpen)this.dashboard.setReservePopover(true,true);
    }
  }
}
if(!customElements.get("engelsoft-threadwatch-panel"))customElements.define("engelsoft-threadwatch-panel",ThreadWatchPanel);
