import "./dashboard.js?v=0.1.23";
class ThreadWatchPanel extends HTMLElement {
  constructor(){super();this.attachShadow({mode:"open"});this._loading=false;}
  connectedCallback(){
    this.shadowRoot.innerHTML='<style>:host{display:flex;flex-direction:column;height:100%;overflow:auto}threadwatch-dashboard{flex:1;min-height:0}ha-menu-button{display:none;flex:none;position:sticky;top:10px;z-index:2;margin:8px 0 0 8px}@media(max-width:850px){ha-menu-button{display:block}}</style><ha-menu-button></ha-menu-button><threadwatch-dashboard></threadwatch-dashboard>';
    this.dashboard=this.shadowRoot.querySelector("threadwatch-dashboard");
    this.dashboard.theme=this._hass?.themes?.darkMode;
    this.dashboard.addEventListener("refresh",()=>this.load(true));
    if(this._hass)this.load();
    this.timer=setInterval(()=>this.load(),15000);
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
    this.resize?.disconnect();
    window.removeEventListener("resize",this.resizePanel);
  }
  set hass(hass){
    const first=!this._hass;
    this._hass=hass;
    const menu=this.shadowRoot.querySelector("ha-menu-button");
    if(menu)menu.hass=hass;
    if(this.dashboard)this.dashboard.theme=hass?.themes?.darkMode;
    if(first&&this.dashboard)this.load();
  }
  async load(refresh=false){
    if(!this._hass||!this.dashboard||(!refresh&&document.hidden))return;
    if(this._loading){if(refresh)this._pending=true;return;}
    this._loading=true;
    const automatic=!refresh&&Date.now()>=(this._nextRead||0);
    if(refresh){this.dashboard.busy=true;this.dashboard.render();}
    try{const data=await this._hass.callWS({type:"engelsoft_threadwatch/"+(refresh||automatic?"refresh":"snapshot"),...(automatic?{automatic:true}:{})});this.dashboard.snapshot=data;
      if(refresh||automatic)this._nextRead=Date.now()+120000;}
    catch(err){this.dashboard.failure=err.message||"Home Assistant ist nicht erreichbar.";}
    finally{this._loading=false;if(refresh){this.dashboard.busy=false;this.dashboard.render();}
      if(this._pending&&this.isConnected){this._pending=false;this.load(true);}}
  }
}
if(!customElements.get("engelsoft-threadwatch-panel"))customElements.define("engelsoft-threadwatch-panel",ThreadWatchPanel);
