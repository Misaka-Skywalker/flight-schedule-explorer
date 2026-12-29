// Both simulator views use Beijing minutes. The regular timetable stays in
// the user's selected time zone and opens by the flight's local departure day.
function initSimulator(engine,details,closePop){
 const {station,place,iso,dayDate,indexOfDate,dateLabel}=engine;
 const sim=createSimFlights(engine),crew=createSimCrew(sim,engine.highAirports);
 const floorDay=t=>Math.floor(t/1440);
 const hm=t=>{
  const m=t-1440*floorDay(t);
  return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
 };
 const readDay=id=>indexOfDate($(id).valueAsNumber);
 const readMinutes=id=>$(id).valueAsNumber/60000;
 const stamp=t=>iso(floorDay(t)).slice(5).replace('-','/')+' '+hm(t);
 const inputs={
  random:{form:$('randomForm'),date:'drawDate',title:'随机选飞',button:'drawButton',action:'随机抽选',again:'换一班'},
  crew:{form:$('crewForm'),date:'crewDate',title:'机组排班',button:'crewButton',action:'生成排班',again:'换一组'}
 };
 const panel=$('simResult');
 const done=new Set();
 let view='search',anchor=null,live=true,started=false;
 const current=()=>inputs[view];
 const today=()=>floorDay(sim.now(new Date(Math.floor(Date.now()/60000)*60000)));
 const aircraft=$('aircraft').innerHTML;
 const scopes=option('all','全网')+option('domestic','国内')+option('international','国际及地区');
 for(const prefix of ['draw','crew']){
  $(prefix+'Aircraft').innerHTML=aircraft;
  $(prefix+'Scope').innerHTML=scopes;
  $(prefix+'Date').min=iso(sim.firstDay);
  $(prefix+'Date').max=iso(sim.lastDay);
 }
 const airports=[...new Set(engine.flights.flatMap(f=>f.path))];
 $('simAirports').innerHTML=airports.sort((a,b)=>byText.compare(station(a),station(b))).map(c=>option(c,station(c))).join('');
 const setLive=value=>{
  live=value;
  $('liveTime').setAttribute('aria-pressed',value);
  if(value){
   const target=sim.now()+60;
   $('drawDate').value=iso(floorDay(target));
   $('drawTime').value=hm(target);
  }
 };
 function drawOptions(day){
  const after=day*1440+readMinutes('drawTime');
  const span=$('drawWindow').value;
  const before=span==='day'?(day+1)*1440-1:after+Number(span)-1;
  const length=$('drawLength').value;
  const [min,max]=length==='custom'?[$('drawMin').value,$('drawMax').value]:length.split('-');
  if(!Number.isInteger(after))return {error:'请选择最早起飞时间。'};
  if(length==='custom'&&(!$('drawMin').validity.valid||!$('drawMax').validity.valid))return {error:'自定义时长请输入非负整数（分钟）。'};
  if(max&&Number(min)>Number(max))return {error:'最短时长不能大于最长时长。'};
  const criteria={after,before,from:$('drawFrom').value,to:$('drawTo').value,scope:$('drawScope').value,aircraft:$('drawAircraft').value,min,max};
  const choices=sim.legs(day,criteria);
  if(floorDay(before)>day)choices.push(...sim.legs(day+1,criteria));
  const range=stamp(after)+' – '+(floorDay(before)===day?hm(before):stamp(before));
  return {choices,caption:range+' · '+choices.length+' 个可选航段'};
 }
 function crewOptions(day){
  const earliest=readMinutes('crewStart'),latest=readMinutes('crewStop');
  if(!Number.isInteger(earliest)||!Number.isInteger(latest)||earliest>=latest)return {error:'最晚签退时间需晚于最早报到时间。'};
  if(document.querySelector('#crewHistory input:invalid'))return {error:'请检查既往值勤与休息项：时长须为非负数，天数须为非负整数。'};
  if($('crewRest').valueAsNumber<10)return {error:'报到前连续休息不足 10 小时，暂不可排班。'};
  if(!$('crewBreak').checked)return {error:'报到前 144 小时内缺少连续 48 小时休息，暂不可排班。'};
  if($('crewDays').valueAsNumber>=4)return {error:'此前已连续执勤满 4 天（含主备份），本日须安排休息。'};
  if(!$('crewZone').checked)return {error:'尚未满足跨时区返基地补休要求，暂不可排班。'};
  const history={};
  for(const key of ['weekDuty','monthDuty','monthFlight','yearFlight']){
   history[key]=Math.ceil($(key).valueAsNumber*60-1e-8);
  }
  if(history.weekDuty>=3600||history.monthDuty>=12600||history.monthFlight>=6000||history.yearFlight>=54000)
   return {error:'飞行时间或飞行值勤期累计已达上限，暂不可排班。'};
  const count=Number($('crewCount').value),from=$('crewFrom').value.trim();
  const high=crew.highAirports;
  if(high.has(from.toUpperCase())||[...high].some(c=>station(c)===from)||anchor&&(high.has(anchor.from)||high.has(anchor.to)))
   return {error:'该机场属高高原机场，不适用双驾驶排班，可在随机选飞中抽选相关航段。'};
  if(anchor&&anchor.minutes>540)return {error:'所选航段超出双驾驶机组单日飞行时间上限，请改选较短航段。'};
  if(anchor&&(anchor.dep-day*1440<60||anchor.arr-day*1440+30>=1440))
   return {error:'所选航段的报到或签退跨日，单日排班仅支持当日内完成的任务。'};
  const options={from,earliest,latest,history,count,roundTrip:$('crewReturn').checked,
   aircraft:$('crewAircraft').value,scope:$('crewScope').value};
  const includesAnchor=p=>p.legs.some(l=>l.tail===anchor.tail&&l.dep===anchor.dep&&l.flight===anchor.flight);
  const available=crew.plans(day,options);
  const choices=anchor?available.filter(includesAnchor):available;
  if(!choices.length&&anchor){
   const possible=n=>crew.plans(day,{...options,roundTrip:false,count:n}).some(includesAnchor);
   const alternative=options.roundTrip&&possible(count)?'multi':!count&&possible(1)?'single':'';
   return {error:alternative?'所选航段在当前条件下无法当日返场或衔接后续航班。':'无法将所选航段编入本日班表，请调整时段、航段数或累计限制，或取消锁定航段。',alternative};
  }
  if(!choices.length&&Object.values(history).some(Boolean)&&crew.plans(day,{...options,history:{}}).length)
   return {error:'加入本次任务后将超出累计上限，请缩减航段或调整排班日期。'};
  return {choices,history,caption:dateLabel(day)+' · '+choices.length+' 组可选班表'};
 }
 function candidates(){
  const day=readDay(current().date);
  if(!Number.isInteger(day))return {error:'请选择日期。'};
  if(day<sim.firstDay||day>sim.lastDay)return {
   error:'所选日期不在本航季排班范围内（北京时间 '+iso(sim.firstDay)+' 至 '+iso(sim.lastDay)+'）。',
   fallback:true
  };
  return view==='random'?drawOptions(day):crewOptions(day);
 }
 function simAction(id,label,ic){
  return '<button type="button" id="'+id+'" class="outline">'+icon(ic)+label+'</button>';
 }
 function empty(out){
  const random=view==='random';
  const count=out.count;
  const reason=out.error||(count?'点击「'+current().action+'」即可生成结果。':
   random?'可扩大起飞时间窗口，或放宽出发地、时长与机型条件。':
   '可放宽报到与签退时段、调整航段数，或取消「当日返回始发机场」。');
  return '<div class="simEmpty">'+icon(random?'dice':'crew')+'<h3>'+
   esc(out.error?(random?'当前条件无法抽选':'当前条件无法生成排班'):count?out.caption:random?'未找到匹配的航段':'未找到符合条件的班表')+'</h3><p>'+esc(reason)+'</p>'+
   (out.alternative?simAction('oneWay',out.alternative==='single'?'仅排此航段':'允许异地签退','crew'):
    out.fallback?simAction('sampleDay','跳转航季示例日','calendar'):!out.error&&!count&&random?simAction('wholeDay','放宽至当日全天','clock'):'')+'</div>';
 }
 function localClock(leg,index){
  const i=(leg.seq-1)*2+index;
  const local=leg.variant[0][i],bj=leg.variant[2][i];
  if(local===bj)return '';
  const d=leg.localDay+Number(local.slice(5));
  const day=d===leg.day?'':iso(d).slice(5).replace('-','/')+' ';
  return '<small>当地 '+day+esc(local.slice(0,5))+'</small>';
 }
 const legName=l=>l.flight+(l.parts>1?' · 第 '+l.seq+'/'+l.parts+' 段':'');
 function drawResult(leg,record){
  const end=(code,t,i)=>'<div class="simEndpoint"><strong>'+esc(code)+'</strong><span>'+esc(station(code))+'</span><b>'+
   hm(t)+(floorDay(t)>leg.day?'<sup>+'+(floorDay(t)-leg.day)+'</sup>':'')+'</b>'+localClock(leg,i)+'</div>';
  return '<div class="simHead"><h3>抽选结果</h3><span>'+esc(record.caption)+'</span></div>'+
   '<div class="drawTicket"><div class="simHead"><b>'+esc(legName(leg))+'</b><span>'+iso(leg.day)+' · '+(leg.internationalDomestic?'国际境内段':leg.scope==='domestic'?'国内':'国际及地区')+'</span></div>'+
   '<div class="drawRoute">'+end(leg.from,leg.dep,0)+'<div class="drawPath"><span>'+duration(leg.minutes)+'</span><div class="path">'+icon('plane')+'</div></div>'+
   end(leg.to,leg.arr,1)+'</div><div class="drawEquipment"><b>'+esc(model(leg.ac))+'</b><span>'+esc(leg.ac)+' · '+esc(leg.tail)+'</span></div></div>'+
   '<div class="simActions"><button data-sim-leg="0" class="textBtn">'+(leg.parts>1?'查看同号全程':'查看航班详情')+icon('next')+'</button>'+
   simAction('addToCrew','加入机组排班','crew')+simAction('simCalendar','导出日程','download')+'</div>'+
   '<p class="simNote">按单段航程抽取，经停航班分段计入；起降时刻以北京时间展示，跨时区航段附列当地时间。</p>';
 }
 function meter(name,amount,max){
  return '<div class="simMeter"><div><span>'+name+'</span><b>'+duration(amount)+'</b> / '+duration(max)+'</div>'+
   '<meter value="'+amount+'" max="'+max+'" aria-label="'+name+'"></meter></div>';
 }
 function crewResult(plan,record){
  const {legs,report,end,release,flight,duty,limits}=plan;
  const first=legs[0],last=legs.at(-1),h=record.history;
  const event=(time,label)=>'<div class="crewEvent">'+icon('clock')+hm(time)+'　'+esc(label)+'</div>';
  const rows=legs.map((leg,i)=>{
   const wait=i?'<div class="crewTurn">'+esc(leg.from)+' 过站 '+duration(leg.dep-legs[i-1].arr)+'</div>':'';
   const point=(code,time,index)=>'<span class="crewPoint"><b>'+hm(time)+'</b> '+esc(place(code))+localClock(leg,index)+'</span>';
   return wait+'<div class="crewLeg"><input type="checkbox" data-done="'+i+'" aria-label="'+esc(leg.flight)+' 第'+(i+1)+'段已完成"'+(done.has(i)?' checked':'')+'>'+
    '<button data-sim-leg="'+i+'"><span class="crewNumber">'+esc(leg.flight)+'<small>'+duration(leg.minutes)+'</small></span>'+
    point(leg.from,leg.dep,0)+icon('arrow')+point(leg.to,leg.arr,1)+icon('next')+'</button></div>';
  }).join('');
  const total='飞行时间累计　本月 '+duration(h.monthFlight+flight)+' / 100小时　本年 '+duration(h.yearFlight+flight)+' / 900小时';
  const fdp='飞行值勤累计　7 日 '+duration(h.weekDuty+duty)+' / 60小时　本月 '+duration(h.monthDuty+duty)+' / 210小时';
  return '<div class="simHead"><h3>'+iso(first.day)+' · '+legs.length+' 段</h3><span>'+esc(model(first.ac))+' · '+esc(first.tail)+'</span></div>'+
   '<div class="simMeters">'+meter('计划飞行',flight,limits.flight)+meter('飞行值勤期',duty,limits.duty)+'</div>'+
   '<div class="crewTrack">'+event(report,station(first.from)+'报到 · 航前准备 60 分钟')+rows+
   event(release,station(last.to)+'签退 · '+hm(end)+' 关车，航后讲评 30 分钟')+'</div>'+
   '<div class="simActions"><span id="simProgress" role="status">已完成 '+done.size+' / '+legs.length+' 段</span>'+
   simAction('simCalendar','导出日程','download')+'</div>'+
   '<details class="simTotals"><summary>累计时限核对 · '+(Object.values(h).some(Boolean)?'含既往记录':'按零起算')+'</summary><p>'+total+'</p><p>'+fdp+'</p></details>';
 }

 function saveCalendar(){
  // Store absolute UTC instants so a simulator outside China sees the same
  // departures. No events are added to the user's calendar by the page.
  const row=current().selected;
  const legs=view==='crew'?row.legs:[row];
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Flight Schedule Explorer//Simulator//CN'];
  const stamp=d=>d.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  const utc=m=>stamp(new Date(dayDate(0).getTime()+(m-480)*60000));
  const created=stamp(new Date());
  function event(start,stop,id,title){
   lines.push('BEGIN:VEVENT','UID:'+id+'-'+utc(start)+'@schedule.example','DTSTAMP:'+created,
    'DTSTART:'+utc(start),'DTEND:'+utc(stop),'SUMMARY:模拟飞行 '+title,'END:VEVENT');
  }
  if(view==='crew')event(row.report,legs[0].dep,'brief-'+legs[0].flight,legs[0].from+' 航前报到');
  for(const leg of legs)event(leg.dep,leg.arr,leg.flight+'-'+leg.seq,leg.flight+' '+leg.from+' → '+leg.to+' '+leg.tail);
  if(view==='crew')event(row.end,row.release,'end-'+legs.at(-1).flight,legs.at(-1).to+' 航后讲评');
  lines.push('END:VCALENDAR','');
  const url=URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;a.download='flight-'+iso(legs[0].day)+'-'+legs[0].flight+'.ics';
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
 }
 function render(record){
  const selected=record.selected;
  $(record.button).querySelector('span').textContent=selected?record.again:record.action;
  panel.innerHTML=selected?(view==='random'?drawResult(selected,record):crewResult(selected,record)):empty(record);
  $('simMessage').textContent=selected?(view==='random'?'抽中 '+legName(selected)+' '+place(selected.from)+' 至 '+place(selected.to):
   '排班已生成，共 '+selected.legs.length+' 段，'+hm(selected.report)+' 报到'):panel.innerText;
 }
 // Keep the selected duty in this tab only. On reload reconstruct it from
 // current assignments and recheck the limits before showing any saved leg.
 const storageKey='flight-explorer.crew:'+location.pathname+':'+engine.iso(0);
 const controls=Array.from($('crewForm').querySelectorAll('input[id],select[id]'));
 const legId=l=>[l.flight,l.seq,l.tail,l.ac,l.dep,l.arr].join('/');
 const planId=p=>p.legs.map(legId).join('|');
 function rememberCrew(){
  try{
   const plan=inputs.crew.selected;
   if(!plan){sessionStorage.removeItem(storageKey);return}
   const fields=Object.fromEntries(controls.map(el=>[el.id,el.type==='checkbox'?el.checked:el.value]));
   sessionStorage.setItem(storageKey,JSON.stringify({fields,id:planId(plan),anchor:anchor&&legId(anchor),done:[...done]}));
  }catch(_){/* Storage may be unavailable for file URLs. */}
 }
 function restoreCrew(){
  let saved;
  try{saved=JSON.parse(sessionStorage.getItem(storageKey))}catch(_){return}
  if(!saved?.fields||typeof saved.id!=='string'||!Array.isArray(saved.done))return;
  for(const el of controls){
   const value=saved.fields[el.id];
   if(el.type==='checkbox'&&typeof value==='boolean')el.checked=value;
   else if(el.type!=='checkbox'&&typeof value==='string')el.value=value;
  }
  const day=readDay('crewDate');
  if(saved.anchor)markAnchor(sim.legs(day).find(l=>legId(l)===saved.anchor));
  const result=crewOptions(day);
  const selected=result.choices?.find(p=>planId(p)===saved.id);
  if(!selected){
   Object.assign(inputs.crew,{ready:true,error:result.error||'原保存班表与当前时刻或派机计划不一致，请重新生成。'});
   return;
  }
  selected.legs.forEach((_,i)=>{if(saved.done.includes(i))done.add(i)});
  Object.assign(inputs.crew,{ready:true,selected,history:result.history});
 }
 function run(generate){
  const record=current();
  if(view==='random'&&live)setLive(true);
  const result=candidates();
  const pool=result.choices||[];
  record.selected=generate?(view==='random'?sim:crew).pick(pool,record.selected):null;
  record.caption=result.caption;
  record.history=result.history;
  record.error=result.error;
  record.fallback=result.fallback;
  record.alternative=result.alternative;
  record.count=pool.length;
  if(view==='crew'){done.clear();rememberCrew()}
  record.ready=true;
  render(record);
 }
 function markAnchor(leg){
  anchor=leg;
  $('crewAnchor').hidden=!leg;
  if(leg)$('crewAnchor').textContent='已锁定航段：'+legName(leg)+'　'+leg.from+' → '+leg.to+'　×';
 }
 function openView(next){
  closePop();
  view=next;
  for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',b.dataset.view===next);
  const search=next==='search';
  $('queryPage').hidden=!search;
  document.querySelector('form.search').hidden=!search;
  document.querySelector('header').classList.toggle('simActive',!search);
  $('simPage').hidden=search;
  document.querySelector('.skip').href=search?'#results':'#simResult';
  if(search){window.dispatchEvent(new Event('resize'));return}
  if(!started){setLive(true);$('crewDate').value=iso(today());restoreCrew();started=true}
  const record=current();
  $('simTitle').textContent=record.title;
  $('randomForm').hidden=next!=='random';
  $('crewForm').hidden=$('simRules').hidden=next!=='crew';
  if(record.ready)render(record);else run(true);
 }
 function switchTo(next){
  const hash=next==='search'?($('mapMode').getAttribute('aria-pressed')==='true'?'#map':''):'#'+next;
  try{history.replaceState(null,'',location.href.split('#')[0]+hash)}catch(_){}
  openView(next);
 }
 function route(){
  const hash=location.hash.slice(1);
  if(hash==='simResult')return;
  openView(hash==='random'||hash==='crew'?hash:'search');
 }
 for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>switchTo(b.dataset.view);
 window.addEventListener('hashchange',route);
 function focusResult(){
  if(window.matchMedia('(max-width:760px)').matches){
   panel.focus({preventScroll:true});panel.scrollIntoView({block:'start'});
  }
 }
 for(const [key,record] of Object.entries(inputs)){
  record.form.onsubmit=e=>{e.preventDefault();run(true);focusResult()};
  record.form.querySelector('button[type=reset]').onclick=e=>{
   e.preventDefault();
   record.form.reset();
   if(key==='random'){
    setLive(true);$('drawRange').hidden=true;
   }else{
    markAnchor(null);$('crewDate').value=iso(today());
    $('crewHistory').open=false;
   }
   run(true);
  };
  record.form.oninput=e=>{
   const id=e.target.id;
   if(id==='drawTime'||id==='drawDate')setLive(false);
   if(id==='drawLength')$('drawRange').hidden=e.target.value!=='custom';
   if(id==='crewCount'&&Number(e.target.value)%2===1)$('crewReturn').checked=false;
   if(id==='crewDate'&&anchor&&readDay('crewDate')!==anchor.day)markAnchor(null);
   run(false);
  };
 }
 $('liveTime').onclick=()=>{setLive(true);run(true)};
 $('crewAnchor').onclick=()=>{markAnchor(null);run(false)};
 panel.onchange=e=>{
  if(!e.target.matches('[data-done]'))return;
  const i=Number(e.target.dataset.done);
  if(e.target.checked)done.add(i);else done.delete(i);
  rememberCrew();
  $('simProgress').textContent='已完成 '+done.size+' / '+current().selected.legs.length+' 段';
 };
 panel.onclick=e=>{
  const button=e.target.closest('button');
  if(!button)return;
  const record=current();
  if(button.hasAttribute('data-sim-leg')){
   const leg=view==='random'?record.selected:record.selected.legs[Number(button.dataset.simLeg)];
   details(leg.flight,leg.localDay,leg.variant);
  }else if(button.id==='wholeDay'){
   setLive(false);$('drawTime').value='00:00';$('drawWindow').value='day';run(true);
  }else if(button.id==='oneWay'){
   $('crewReturn').checked=false;
   if(record.alternative==='single')$('crewCount').value='1';
   run(true);
  }else if(button.id==='sampleDay'){
   $(record.date).value=iso(engine.sampleStart);
   if(view==='random'){setLive(false);$('drawTime').value='09:00'}
   else markAnchor(null);
   run(true);
  }else if(button.id==='simCalendar')saveCalendar();
  else if(button.id==='addToCrew'){
   const leg=record.selected;
   markAnchor(leg);
   $('crewDate').value=iso(leg.day);
   $('crewFrom').value='';
   $('crewAircraft').value=leg.ac;
   $('crewScope').value='all';
   $('crewStart').value='00:00';$('crewStop').value='23:59';
   $('crewCount').value='0';$('crewReturn').checked=true;
   inputs.crew.ready=false;
   switchTo('crew');
   $('simPage').scrollIntoView({block:'start'});
  }
 };
 route();
}
