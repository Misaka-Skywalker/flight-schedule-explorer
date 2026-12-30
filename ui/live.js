// Only the HTTP server includes this script. Keep the current page usable during outages.
window.startLiveSchedule=async function(boot,fail){
 const notice=document.createElement('div'),message=document.createElement('span'),button=document.createElement('button');
 notice.id='liveStatus';
 notice.setAttribute('role','status');
 notice.style.cssText='visibility:visible;display:flex;align-items:center;justify-content:center;gap:10px;padding:8px 12px;background:var(--mint);color:var(--ink);font-size:13px;top:0;z-index:5';
 button.id='liveAction';
 button.type='button';
 button.style.cssText='flex:none;padding:6px 12px;border-radius:6px;background:var(--teal);color:white;font-weight:550';
 notice.append(message,button);
 const drawer=$('drawer'),atlas=$('atlas');
 function place(){
  // A modal makes the rest of the page inert. Keep the action in the active view.
  if(drawer.open)$('content').before(notice);
  else if(atlas.classList.contains('expanded'))$('airportsPanel').prepend(notice);
  else document.querySelector('header').before(notice);
  notice.style.position=notice.parentNode===document.body?'sticky':'static';
 }
 const observer=new MutationObserver(place);
 observer.observe(drawer,{attributes:true,attributeFilter:['open']});
 observer.observe(atlas,{attributes:true,attributeFilter:['class']});
 place();
 function show(text,label='',action){
  notice.hidden=false;
  if(message.textContent!==text)message.textContent=text;
  button.hidden=!action;
  if(button.textContent!==label)button.textContent=label;
  button.onclick=action||null;
 }
 let app,shown,latest,timer,busy=false,leaving=false,delay=30000;
 function reload(manual){
  try{
   const snapshot={time:Date.now(),lang:tr('zh','en'),state:app.state,sim:app.saveSim(),epoch:app.epoch};
   sessionStorage.setItem(stateKey,JSON.stringify(snapshot));
  }catch(_){if(!manual)return false}
  leaving=true;
  clearTimeout(timer);
  location.reload();
  return true;
 }
 function idle(){
  return !app.fleetDirty()&&!document.hidden&&!drawer.open&&!$('queryPage').hidden&&atlas.hidden&&
   !document.activeElement.matches('input,select,textarea,[contenteditable]')&&
   !document.querySelector('.search .pop:not([hidden])');
 }
 async function poll(){
  if(busy||leaving)return;
  clearTimeout(timer);
  busy=true;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),30000);
  try{
   const headers=latest?{'If-None-Match':latest}:{};
   const response=await fetch('/api/schedule',{headers,cache:'no-store',signal:controller.signal});
   const seconds=Number(response.headers.get('X-Refresh-Seconds'));
   if(seconds>=1&&seconds<=86400)delay=seconds*1000;
   if(response.status!==304||!latest){
    const tag=response.headers.get('X-Schedule-Version')||response.headers.get('ETag');
    if(!response.ok||!tag)throw new Error('Schedule unavailable');
    const data=await response.json();
    // If boot failed, retry on a clean page once a different snapshot arrives.
    if(!app&&latest){
     if(tag!==latest){leaving=true;location.reload()}
     return;
    }
    if(!app){
     $('payload').textContent=JSON.stringify(data);
     notice.hidden=true;
     try{app=boot()}catch(error){
      latest=tag;
      fail(error);
      show(tr('无法显示时刻表，正在等待新数据。','Waiting for a valid schedule.'),tr('重试','Retry'),()=>location.reload());
      return;
     }
     shown=tag;
    }
    const pending=latest&&latest!==shown;
    latest=tag;
    if(latest!==shown&&!pending&&idle()&&reload(false))return;
   }
   if(latest===shown)notice.hidden=true;
   else if(app)show(tr('时刻表已更新。','A new schedule is available.'),tr('刷新','Refresh'),()=>reload(true));
  }catch(_){
   const text=app?tr('连接中断，暂时显示上次的时刻表。','Connection lost. Showing the last schedule.'):
    tr('暂时无法加载时刻表，将自动重试。','Schedule unavailable. Retrying automatically.');
   show(text,tr('重试','Retry'),poll);
  }finally{
   clearTimeout(timeout);
   busy=false;
   if(!leaving&&!document.hidden)timer=setTimeout(poll,delay);
  }
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTimeout(timer);
  else poll();
 });
 show(tr('正在加载时刻表…','Loading schedule…'));
 await poll();
};
