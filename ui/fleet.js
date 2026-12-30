// The timetable remains read-only. Live plans use the companion database.
function initFleet(data){
 const live=typeof window.startLiveSchedule==='function';
 const key='fleet:'+JSON.stringify([location.pathname,data.carrier,data.tailPrefix]);
 const status=$('fleetStatus'),save=$('fleetSave'),undo=$('fleetUndo'),filter=$('fleetFilter');
 const conflict=tr('数据已更新。请复制修改后刷新。','Data changed. Copy your edits before reloading.');
 const valid=value=>/^\d{1,6}$/.test(value);
 const visible=()=>rows.filter(row=>!row.tr.hidden);
 const signed=n=>n>0?'+'+n:String(n);
 let doc,rows=[],dirty=false,busy=false,stale=false,timer;
 function summary(message=''){
  let total=0,planned=0,invalid=false;
  dirty=false;
  for(const {ac,tr,input,delta} of rows){
   const n=Number(input.value),ok=valid(input.value),diff=n-doc.active[ac];
   const changed=!ok||n!==doc.targets[ac];
   input.classList.toggle('changed',changed);
   input.setAttribute('aria-invalid',String(!ok));
   delta.textContent=ok?signed(diff):'—';
   delta.className=!ok?'':diff>0?'gain':diff<0?'loss':'';
   if(!tr.hidden){total+=doc.active[ac];planned+=ok?n:NaN}
   dirty||=changed;invalid||=!ok;
  }
  undo.disabled=busy||!dirty;
  save.disabled=busy||stale||invalid||!doc||(!dirty&&doc.saved);
  const sum=Number.isFinite(planned)?total+' → '+planned+' ('+signed(planned-total)+')':'—';
  $('fleetTotals').textContent=visible().length?tr('合计 ','Total ')+sum:tr('未找到机型','No matching types');
  status.textContent=stale?conflict:invalid?tr('请输入 0 至 999999 的整数','Enter whole numbers from 0 to 999999'):
   message||(dirty?tr('未保存','Unsaved changes'):doc?.saved?tr('已保存','Saved'):tr('尚无规划','No saved plan'));
 }
 function search(){
  const term=filter.value.trim().toLowerCase();
  for(const {ac,tr} of rows)tr.hidden=!(model(ac)+' '+ac).toLowerCase().includes(term);
  summary()
 }
 function makeRow(ac){
  const tr=document.createElement('tr'),label=tr.insertCell(),code=document.createElement('small');
  label.textContent=model(ac);code.textContent=ac;
  if(model(ac)!==ac)label.append(code);
  tr.insertCell().textContent=doc.active[ac];
  const input=document.createElement('input');
  tr.insertCell().append(input);
  input.value=doc.targets[ac];input.inputMode='numeric';input.dataset.ac=ac;
  input.setAttribute('aria-label',ac+' '+(english?'Target':'规划架数'));
  input.onfocus=()=>input.select();
  input.oninput=()=>summary();
  input.onkeydown=e=>{
   if(e.isComposing)return;
   if(e.key==='Escape'){input.value=doc.targets[ac];input.select();summary();return}
   if(!['Enter','ArrowUp','ArrowDown'].includes(e.key))return;
   e.preventDefault();
   const list=visible(),i=list.findIndex(r=>r.ac===ac);
   list[i+(e.key==='ArrowUp'||e.key==='Enter'&&e.shiftKey?-1:1)]?.input.focus()
  };
  input.onpaste=e=>{
   e.preventDefault();
   const values=e.clipboardData.getData('text/plain').replace(/\r/g,'').replace(/\n$/,'').split('\n').map(s=>s.trim());
   const list=visible(),start=list.findIndex(r=>r.ac===ac);
   if(!values.every(valid)||start+values.length>list.length){
    status.textContent=english?'Paste one column of whole counts within the visible rows.':'请粘贴一列非负整数，勿超过剩余可见行。';return
   }
   values.forEach((v,i)=>list[start+i].input.value=v);
   list[start+values.length-1].input.focus();summary()
  };
  return {ac,tr,input,delta:tr.insertCell()}
 }
 function install(next){
  const focus=document.activeElement.dataset.ac,top=$('fleetGrid').scrollTop;
  doc=next;stale=false;
  rows=Object.keys(doc.active).sort().map(makeRow);
  $('fleetRows').replaceChildren(...rows.map(r=>r.tr));
  search();$('fleetGrid').scrollTop=top;
  rows.find(r=>r.ac===focus)?.input.focus({preventScroll:true})
 }
 function offline(targets){
  const active={};
  for(const [,ac] of data.calendar.airframes)active[ac]=(active[ac]||0)+1;
  let revision=localStorage.getItem(key);
  if(targets){
   if(revision!==doc.revision){stale=true;throw Error()}
   revision=JSON.stringify(targets);localStorage.setItem(key,revision)
  }
  return {active,targets:{...active,...JSON.parse(revision)},revision,saved:!!revision}
 }
 async function sync(write=false){
  if(busy)return;
  clearTimeout(timer);busy=true;
  const targets=write?Object.fromEntries(rows.map(r=>[r.ac,Number(r.input.value)])):null;
  if(write)for(const r of rows)r.input.disabled=true;
  if(!doc||write)summary(tr('同步中…','Syncing…'));
  let message='';
  try{
   let next;
   if(live){
    const res=await fetch('/api/fleet/plan',write?{method:'POST',
     headers:{'Content-Type':'application/json','X-Plan-Token':doc.token},
     body:JSON.stringify({targets,revision:doc.revision})}:{cache:'no-store'});
    if(res.status===409)stale=true;
    if(!res.ok)throw Error();
    next=await res.json()
   }else next=offline(targets);
   if(!doc||write||!dirty&&next.revision!==doc.revision)install(next);
   else if(next.revision!==doc.revision)stale=true;
   else doc.token=next.token
  }catch{
   message=live?tr('同步失败，将自动重试读取','Sync failed. Will retry reading.'):
    tr('无法保存，请检查浏览器存储权限','Check browser storage permissions');
   if(!doc&&!live){
    const active={};
    for(const [,ac] of data.calendar.airframes)active[ac]=(active[ac]||0)+1;
    install({active,targets:active})
   }
  }finally{
   busy=false;
   for(const r of rows)r.input.disabled=false;
   summary(message);
   if(live)timer=setTimeout(refresh,(doc?.refresh||5)*1000)
  }
 }
 function refresh(){
  if(!$('fleetPage').hidden&&!document.hidden)sync()
 }
 save.onclick=()=>sync(true);
 undo.onclick=()=>{
  if(!confirm(tr('撤销所有未保存的修改？','Discard all unsaved edits?')))return;
  install(doc);refresh()
 };
 filter.oninput=search;
 $('fleetCopy').onclick=async()=>{
  const list=visible();
  if(!list.length||list.some(r=>!valid(r.input.value)))return;
  try{
   await navigator.clipboard.writeText([tr('机型\t代码\t时刻表\t规划\t差额','Type\tCode\tCurrent\tTarget\tChange'),
    ...list.map(({ac,input})=>[model(ac),ac,doc.active[ac],input.value,Number(input.value)-doc.active[ac]].join('\t'))].join('\n'));
   status.textContent=tr('已复制','Copied')
  }catch{status.textContent=tr('请允许访问剪贴板','Allow clipboard access')}
 };
 new MutationObserver(refresh).observe($('fleetPage'),{attributes:true,attributeFilter:['hidden']});
 document.addEventListener('visibilitychange',refresh);
 window.addEventListener('storage',e=>{if(e.key===key)refresh()});
 window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}});
 return ()=>dirty
}
