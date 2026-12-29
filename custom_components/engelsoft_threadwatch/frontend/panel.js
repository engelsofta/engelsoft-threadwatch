import {tr} from "./i18n.js?v=0.1.55";
import "./dashboard.js?v=0.1.55";
class ThreadWatchPanel extends HTMLElement {
  constructor(){super();this.attachShadow({mode:"open"});this._loading=false;}
  connectedCallback(){
    this.shadowRoot.innerHTML='<style>:host{position:relative;display:flex;flex-direction:column;height:100%;overflow:auto}threadwatch-dashboard{flex:1;min-height:0}ha-menu-button{display:none;flex:none;position:absolute;top:10px;left:8px;z-index:2;width:44px;height:44px}@media(max-width:850px){ha-menu-button{display:block}}</style><ha-menu-button></ha-menu-button><threadwatch-dashboard></threadwatch-dashboard>';
    this.dashboard=this.shadowRoot.querySelector("threadwatch-dashboard");
    this.dashboard.detailRequest=device_id=>{
      if(this.streamActive&&!document.hidden)
        this._hass.callWS({type:"engelsoft_threadwatch/detail",device_id}).catch(()=>{});
    };
    this.dashboard.statisticsRequest=()=>this._hass.callWS({type:"engelsoft_threadwatch/statistics"});
    this.dashboard.channelSources=()=>Object.values(this._hass.states||{}).flatMap(state=>{
      const attrs=state.attributes||{};
      const channel=Number(attrs.wifi_channel??attrs.wlan_channel??(/(?:wifi|wlan).*channel/.test(state.entity_id)?state.state:null));
      if(!Number.isInteger(channel)||channel<1||channel>13)return [];
      return [{name:attrs.friendly_name||state.entity_id,channel,width:parseInt(attrs.channel_width,10)}];
    });
    this.dashboard.ha=()=>this._hass;
    this.dashboard.timelineRequest=time=>this._hass.callWS({type:"engelsoft_threadwatch/timeline",...(time?{time}:{})});
    this.dashboard.language=this._hass?.language;
    this.dashboard.theme=this._hass?.themes?.darkMode;
    this.dashboard.addEventListener("refresh",()=>this.load(true));
    this.dashboard.addEventListener("reserve-change",event=>this.setReserve(event.detail));
    this.onVisible=()=>{
      if(document.hidden){
        this.stopStream();
        this.dashboard.stopPlayback();
        cancelAnimationFrame(this.dashboard.meshFrame);
      }else{
        this.startStream();
        this.dashboard.draw();
      }
    };
    this.startStream();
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
    this.stopStream();
    document.removeEventListener("visibilitychange",this.onVisible);
    this.resize?.disconnect();
    window.removeEventListener("resize",this.resizePanel);
  }
  set hass(hass){
    const first=!this._hass||this._hass.connection!==hass.connection;
    this._hass=hass;
    const menu=this.shadowRoot.querySelector("ha-menu-button");
    if(menu)menu.hass=hass;
    if(this.dashboard){this.dashboard.language=hass?.language;this.dashboard.theme=hass?.themes?.darkMode;}
    if(first&&this.dashboard)this.startStream();
  }
  stopStream(){
    this.generation=(this.generation||0)+1;
    clearTimeout(this.timer);
    this.streamActive=false;
    const cancel=this.unsubscribe;
    this.unsubscribe=null;
    if(cancel)Promise.resolve(cancel()).catch(()=>{});
  }
  async startStream(){
    this.stopStream();
    if(!this.isConnected||!this._hass||document.hidden)return;
    const generation=this.generation;
    const connection=this._hass.connection;
    if(!connection?.subscribeMessage){
      this.load();
      this.timer=setTimeout(()=>this.startStream(),30000);
      return;
    }
    let snapshot,seq=0;
    const retry=()=>{
      if(this.generation!==generation)return;
      this.stopStream();
      this.timer=setTimeout(()=>this.startStream(),3000);
    };
    try{
      const cancel=await connection.subscribeMessage(packet=>{
        if(this.generation!==generation)return;
        if(packet.activity){this.dashboard.visual.receive(packet.activity);return;}
        if(packet.full)snapshot=packet.full;
        else{
          if(packet.reset||!snapshot||packet.seq!==seq+1){retry();return;}
          snapshot={...snapshot,...packet.set};
          for(const key of packet.remove)delete snapshot[key];
          for(const key of ["history","events"]){
            const part=packet[key];
            if(part)snapshot[key]=snapshot[key].slice(-part.keep).concat(part.append);
          }
          if(packet.devices){
            const byId=new Map(snapshot.devices.map(d=>[d.id,d]));
            for(const device of packet.devices.changed)byId.set(device.id,device);
            snapshot.devices=packet.devices.order.map(id=>byId.get(id));
            if(snapshot.devices.some(d=>!d)){retry();return;}
          }
        }
        seq=packet.seq;
        this.streamActive=true;
        this.dashboard.snapshot=snapshot;
        const id=new URLSearchParams(location.search).get("device");
        if(id&&!this.openedDevice){
          const node=[...this.dashboard.meshGraph?.nodes.values()||[]].find(n=>n.device?.id===id);
          if(node){this.openedDevice=true;this.dashboard.visual.action("node:"+node.key);}
        }
      },{type:"engelsoft_threadwatch/stream"});
      if(generation!==this.generation)await cancel();
      else this.unsubscribe=cancel;
    }catch(err){
      if(this.generation!==generation)return;
      await this.load();
      if(this.generation===generation)this.timer=setTimeout(()=>this.startStream(),30000);
    }
  }
  async load(refresh=false){
    if(!this._hass||!this.dashboard||this._reserveBusy||(!refresh&&document.hidden))return;
    const revision=this._reserveRevision||0;
    if(this._loading){if(refresh)this._pending=true;return;}
    this._loading=true;
    if(refresh){this.dashboard.busy=true;this.dashboard.updateScanStatus();}
    try{const data=await this._hass.callWS({type:"engelsoft_threadwatch/"+(refresh?"refresh":"snapshot"),...(refresh&&this.streamActive?{ack:true}:{})});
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
      const data=await this._hass.callWS({type:"engelsoft_threadwatch/reserve",device_id,reserve,...(this.streamActive?{ack:true}:{})});
      if(data)this.dashboard.snapshot=data;
      if(reserve&&(data||this.dashboard.live)?.devices?.some(d=>d.id===device_id&&d.reserve))this.dashboard.confirmReserveDrop();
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
