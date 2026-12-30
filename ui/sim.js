// Both simulator views use Beijing minutes. The regular timetable stays in
// the user's selected time zone and opens by the flight's local departure day.
function initSimulator(engine,details,closePop){
 const {station,place,iso,dayDate,indexOfDate,dateLabel}=engine;
 const sim=createSimFlights(engine),crew=createSimCrew(sim,engine.highAirports,engine.relayCrew||[],iso);
 const floorDay=t=>Math.floor(t/1440);
 const hm=t=>{
  const m=t-1440*floorDay(t);
  return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
 };
 const readDay=id=>indexOfDate($(id).valueAsNumber);
 const readMinutes=id=>$(id).valueAsNumber/60000;
 const stamp=t=>iso(floorDay(t)).slice(5).replace('-','/')+' '+hm(t);
 const legCount=n=>tr(n+' 段',n+(n===1?' leg':' legs'));
 const inputs={
  random:{form:$('randomForm'),date:'drawDate',title:tr('随机选飞','Random flight'),button:'drawButton',action:tr('随机抽选','Pick a flight'),again:tr('换一班','Pick another')},
  crew:{form:$('crewForm'),date:'crewDate',title:tr('机组排班','Crew roster'),button:'crewButton',action:tr('生成排班','Build roster'),again:tr('换一组','Build another')}
 };
 const panel=$('simResult');
 const done=new Set();
 const progress=n=>tr('已完成 '+done.size+' / '+n+' 段',done.size+' / '+n+' complete');
 let view='search',anchor=null,live=true,started=false;
 const current=()=>inputs[view];
 const today=()=>floorDay(sim.now(new Date(Math.floor(Date.now()/60000)*60000)));
 const aircraft=$('aircraft').innerHTML;
 const scopes=option('all',tr('全网','All'))+option('domestic',tr('国内','Domestic'))+option('international',tr('国际及地区','International'));
 for(const prefix of ['draw','crew']){
  $(prefix+'Aircraft').innerHTML=aircraft;
  $(prefix+'Scope').innerHTML=scopes;
  $(prefix+'Date').min=iso(sim.firstDay);
  $(prefix+'Date').max=iso(sim.lastDay);
 }
 const airports=[...new Set(engine.flights.flatMap(f=>f.path))];
 $('simAirports').innerHTML=airports.sort((a,b)=>byText.compare(station(a),station(b))).map(c=>option(c,station(c))).join('');
 // A touch browser owns the picker. Draw its value separately so iOS
 // cannot expand the grid track or align the native date text at the top.
 const clockFields=['drawDate','drawTime','crewDate','crewStart','crewStop'].map(id=>{
  const input=$(id),box=document.createElement('span'),value=document.createElement('span');
  box.className='simClock';value.className='simClockValue';value.setAttribute('aria-hidden','true');
  input.before(box);box.append(input,value);
  const sync=()=>{
   const v=input.value;
   value.textContent=!v?'—':input.type==='date'?tr(v.replace(/^(\d+)-(\d+)-(\d+)$/,'$1年$2月$3日'),v):v;
  };
  input.addEventListener('change',sync);
  input.addEventListener('input',sync);
  sync();return sync;
 });
 function syncClocks(){for(const sync of clockFields)sync()}
 window.addEventListener('pageshow',syncClocks);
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
  if(!Number.isInteger(after))return {error:tr('请选择最早起飞时间。','Select an earliest departure time.')};
  if(length==='custom'&&(!$('drawMin').validity.valid||!$('drawMax').validity.valid))return {error:tr('自定义时长请输入非负整数（分钟）。','Enter whole minutes (0 or greater).')};
  if(max&&Number(min)>Number(max))return {error:tr('最短时长不能大于最长时长。','Minimum duration cannot exceed maximum duration.')};
  const criteria={after,before,from:$('drawFrom').value,to:$('drawTo').value,scope:$('drawScope').value,aircraft:$('drawAircraft').value,min,max};
  const choices=sim.legs(day,criteria);
  if(floorDay(before)>day)choices.push(...sim.legs(day+1,criteria));
  const range=stamp(after)+' – '+(floorDay(before)===day?hm(before):stamp(before));
  return {choices,caption:range+' · '+tr(choices.length+' 个可选航段',legCount(choices.length)+' available')};
 }
 function crewOptions(day){
  const earliest=readMinutes('crewStart'),latest=readMinutes('crewStop');
  if(!Number.isInteger(earliest)||!Number.isInteger(latest)||earliest>=latest)return {error:tr('最晚签退时间需晚于最早报到时间。','Latest release must be after earliest report.')};
  if(document.querySelector('#crewHistory input:invalid'))return {error:tr('请检查既往值勤与休息项：时长须为非负数，天数须为非负整数。','Check duty and rest entries: use non-negative hours and whole days.')};
  if($('crewRest').valueAsNumber<10)return {error:tr('报到前连续休息不足 10 小时，暂不可排班。','At least 10 hours of continuous rest before report is required.')};
  if(!$('crewBreak').checked)return {error:tr('报到前 144 小时内缺少连续 48 小时休息，暂不可排班。','At least 48 hours of continuous rest within the prior 144 hours is required.')};
  if($('crewDays').valueAsNumber>=4)return {error:tr('此前已连续执勤满 4 天（含主备份），本日须安排休息。','Four consecutive duty days (including primary reserve) completed; rest is required today.')};
  if(!$('crewZone').checked)return {error:tr('尚未满足跨时区返基地补休要求，暂不可排班。','Cross-timezone return-to-base recovery rest is required before the next duty.')};
  const history={};
  for(const key of ['weekDuty','monthDuty','monthFlight','yearFlight']){
   history[key]=Math.ceil($(key).valueAsNumber*60-1e-8);
  }
  if(history.weekDuty>=3600||history.monthDuty>=12600||history.monthFlight>=6000||history.yearFlight>=54000)
   return {error:tr('飞行时间或飞行值勤期累计已达上限，暂不可排班。','Cumulative flight time or flight duty limit reached.')};
  const count=Number($('crewCount').value),from=$('crewFrom').value.trim();
  const high=crew.highAirports;
  if(high.has(from.toUpperCase())||[...high].some(c=>station(c)===from)||anchor&&(high.has(anchor.from)||high.has(anchor.to)))
   return {error:tr('该机场属高高原机场，不适用双驾驶排班，可在随机选飞中抽选相关航段。','Very high-altitude airport — excluded from two-pilot rosters. Its flights remain available in Random flight.')};
  if(anchor&&anchor.minutes>540)return {error:tr('所选航段超出双驾驶机组单日飞行时间上限，请改选较短航段。','This leg exceeds the two-pilot daily flight time limit. Choose a shorter leg.')};
  if(anchor&&(anchor.dep-day*1440<60||anchor.arr-day*1440+30>=1440))
   return {error:tr('所选航段的报到或签退跨日，单日排班仅支持当日内完成的任务。','Report or release crosses midnight; single-day rosters must finish within one day.')};
  const options={from,earliest,latest,history,count,roundTrip:$('crewReturn').checked,
   aircraft:$('crewAircraft').value,scope:$('crewScope').value};
  const includesAnchor=p=>p.legs.some(l=>l.tail===anchor.tail&&l.dep===anchor.dep&&l.flight===anchor.flight);
  const available=crew.plans(day,options);
  const choices=anchor?available.filter(includesAnchor):available;
  if(!choices.length&&anchor){
   const possible=n=>crew.plans(day,{...options,roundTrip:false,count:n}).some(includesAnchor);
   const alternative=options.roundTrip&&possible(count)?'multi':!count&&possible(1)?'single':'';
   return {error:alternative?tr('所选航段在当前条件下无法当日返场或衔接后续航班。','No same-day return or connecting leg matches the current filters.'):tr('无法将所选航段编入本日班表，请调整时段、航段数或累计限制，或取消锁定航段。','This leg cannot be scheduled under current settings. Adjust the duty window, leg count, or prior hours, or unpin the leg.'),alternative};
  }
  if(!choices.length&&Object.values(history).some(Boolean)&&crew.plans(day,{...options,history:{}}).length)
   return {error:tr('加入本次任务后将超出累计上限，请缩减航段或调整排班日期。','Adding this duty would exceed a cumulative limit. Try fewer legs or another date.')};
  return {choices,history,caption:dateLabel(day)+' · '+tr(choices.length+' 组可选班表',choices.length+(choices.length===1?' roster':' rosters'))};
 }
 function candidates(){
  const day=readDay(current().date);
  if(!Number.isInteger(day))return {error:tr('请选择日期。','Select a date.')};
  if(day<sim.firstDay||day>sim.lastDay)return {
   error:tr('所选日期不在本航季排班范围内（北京时间 '+iso(sim.firstDay)+' 至 '+iso(sim.lastDay)+'）。',
    'Selected date is outside the schedule range ('+iso(sim.firstDay)+' to '+iso(sim.lastDay)+', Beijing time).'),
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
  const reason=out.error||(count?tr('点击「'+current().action+'」即可生成结果。','Click “'+current().action+'” to generate a result.'):
   random?tr('可扩大起飞时间窗口，或放宽出发地、时长与机型条件。','Widen the departure window or relax origin, duration, or aircraft filters.'):
   tr('可放宽报到与签退时段、调整航段数，或取消「当日返回始发机场」。','Widen the duty window, change leg count, or allow a one-way release.'));
  return '<div class="simEmpty">'+icon(random?'dice':'crew')+'<h3>'+
   esc(out.error?(random?tr('当前条件无法抽选','Cannot pick a flight'):tr('当前条件无法生成排班','Cannot build roster')):count?out.caption:random?tr('未找到匹配的航段','No matching legs'):tr('未找到符合条件的班表','No matching rosters'))+'</h3><p>'+esc(reason)+'</p>'+
   (out.alternative?simAction('oneWay',out.alternative==='single'?tr('仅排此航段','Schedule this leg only'):tr('允许异地签退','Allow one-way release'),'crew'):
    out.fallback?simAction('sampleDay',tr('跳转航季示例日','Jump to sample date'),'calendar'):!out.error&&!count&&random?simAction('wholeDay',tr('放宽至当日全天','Search full day'),'clock'):'')+'</div>';
 }
 function localClock(leg,index){
  const i=(leg.seq-1)*2+index;
  const local=leg.variant[0][i],bj=leg.variant[2][i];
  if(local===bj)return '';
  const d=leg.localDay+Number(local.slice(5));
  const day=d===leg.day?'':iso(d).slice(5).replace('-','/')+' ';
  return '<small>'+tr('当地 ','Local ')+day+esc(local.slice(0,5))+'</small>';
 }
 const legName=l=>l.flight+(l.parts>1?tr(' · 第 '+l.seq+'/'+l.parts+' 段',' · Leg '+l.seq+' of '+l.parts):'');
 function drawResult(leg,record){
  const end=(code,t,i)=>'<div class="simEndpoint"><strong>'+esc(code)+'</strong><span>'+esc(station(code))+'</span><b>'+
   hm(t)+(floorDay(t)>leg.day?'<sup>+'+(floorDay(t)-leg.day)+'</sup>':'')+'</b>'+localClock(leg,i)+'</div>';
  return '<div class="simHead"><h3>'+tr('抽选结果','Selected flight')+'</h3><span>'+esc(record.caption)+'</span></div>'+
   '<div class="drawTicket"><div class="simHead"><b>'+esc(legName(leg))+'</b><span>'+iso(leg.day)+' · '+(leg.internationalDomestic?tr('国际境内段','Domestic leg (intl. flight)'):leg.scope==='domestic'?tr('国内','Domestic'):tr('国际及地区','International'))+'</span></div>'+
   '<div class="drawRoute">'+end(leg.from,leg.dep,0)+'<div class="drawPath"><span>'+duration(leg.minutes)+'</span><div class="path">'+icon('plane')+'</div></div>'+
   end(leg.to,leg.arr,1)+'</div><div class="drawEquipment"><b>'+esc(model(leg.ac))+'</b><span>'+esc(leg.ac)+' · '+esc(leg.tail)+'</span></div></div>'+
   '<div class="simActions"><button data-sim-leg="0" class="textBtn">'+(leg.parts>1?tr('查看同号全程','View all legs'):tr('查看航班详情','Flight details'))+icon('next')+'</button>'+
   simAction('addToCrew',tr('加入机组排班','Add to roster'),'crew')+simAction('simCalendar',tr('导出日程','Export calendar'),'download')+'</div>'+
   '<p class="simNote">'+tr('按单段航程抽取，经停航班分段计入；起降时刻以北京时间展示，跨时区航段附列当地时间。',
    'Drawn by individual leg (multi-stop flights split by sector). Shown in Beijing time, with local times where different.')+'</p>';
 }
 function meter(name,amount,max){
  return '<div class="simMeter"><div><span>'+name+'</span><b>'+duration(amount)+'</b> / '+duration(max)+'</div>'+
   '<meter value="'+amount+'" max="'+max+'" aria-label="'+name+'"></meter></div>';
 }
 function crewResult(plan,record){
  const {legs,report,end,release,flight,duty,limits}=plan;
  const first=legs[0],last=legs.at(-1),h=record.history;
  const event=(time,label)=>'<div class="crewEvent">'+icon('clock')+hm(time)+tr('　','  ')+esc(label)+'</div>';
  const rows=legs.map((leg,i)=>{
   const wait=i?'<div class="crewTurn">'+esc(leg.from)+tr(' 过站 ',' turnaround · ')+duration(leg.dep-legs[i-1].arr)+'</div>':'';
   const point=(code,time,index)=>'<span class="crewPoint"><b>'+hm(time)+'</b> '+esc(place(code))+localClock(leg,index)+'</span>';
   return wait+'<div class="crewLeg"><input type="checkbox" data-done="'+i+'" aria-label="'+esc(leg.flight)+tr(' 第'+(i+1)+'段已完成',' leg '+(i+1)+' complete')+'"'+(done.has(i)?' checked':'')+'>'+
    '<button data-sim-leg="'+i+'"><span class="crewNumber">'+esc(leg.flight)+'<small>'+duration(leg.minutes)+'</small></span>'+
    point(leg.from,leg.dep,0)+icon('arrow')+point(leg.to,leg.arr,1)+icon('next')+'</button></div>';
  }).join('');
  const total=tr('飞行时间累计　本月 ','Flight time · Month ')+duration(h.monthFlight+flight)+
   tr(' / 100小时　本年 ',' / 100h · Year ')+duration(h.yearFlight+flight)+tr(' / 900小时',' / 900h');
  const fdp=tr('飞行值勤累计　7 日 ','Flight duty · 7 days ')+duration(h.weekDuty+duty)+
   tr(' / 60小时　本月 ',' / 60h · Month ')+duration(h.monthDuty+duty)+tr(' / 210小时',' / 210h');
  return '<div class="simHead"><h3>'+iso(first.day)+' · '+legCount(legs.length)+'</h3><span>'+esc(model(first.ac))+' · '+esc(first.tail)+'</span></div>'+
   (plan.pilots===3?'<p class="simTotals">'+tr('三人制 · 模拟任务，须核对替换资格、机上休息设施及着陆前休息。','Three pilots · simulated duty, subject to relief qualifications and on-board rest checks.')+'</p>':'')+
   '<div class="simMeters">'+meter(tr('计划飞行','Flight time'),flight,limits.flight)+meter(tr('飞行值勤期','Flight duty'),duty,limits.duty)+'</div>'+
   '<div class="crewTrack">'+event(report,station(first.from)+tr('报到 · 航前准备 60 分钟',' · Report (60 min preflight)'))+rows+
   event(release,station(last.to)+tr('签退 · '+hm(end)+' 关车，航后讲评 30 分钟',' · Release ('+hm(end)+' shutdown · 30 min debrief)'))+'</div>'+
   '<div class="simActions"><span id="simProgress" role="status">'+progress(legs.length)+'</span>'+
   simAction('simCalendar',tr('导出日程','Export calendar'),'download')+'</div>'+
   '<details class="simTotals"><summary>'+tr('累计时限核对 · ','Cumulative totals · ')+(Object.values(h).some(Boolean)?tr('含既往记录','with prior hours'):tr('按零起算','from zero'))+'</summary><p>'+total+'</p><p>'+fdp+'</p></details>';
 }

 function saveCalendar(){
  // Store absolute UTC instants so a simulator outside China sees the same
  // departures. No events are added to the user's calendar by the page.
  const row=current().selected;
  const legs=view==='crew'?row.legs:[row];
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Flight Schedule Explorer//Simulator//'+tr('CN','EN')];
  const stamp=d=>d.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  const utc=m=>stamp(new Date(dayDate(0).getTime()+(m-480)*60000));
  const created=stamp(new Date());
  function event(start,stop,id,title){
   lines.push('BEGIN:VEVENT','UID:'+id+'-'+utc(start)+'@schedule.example','DTSTAMP:'+created,
    'DTSTART:'+utc(start),'DTEND:'+utc(stop),'SUMMARY:'+tr('模拟飞行 ','Flight sim ')+(row.pilots===3?tr('三人制 · ','Three pilots · '):'')+title,'END:VEVENT');
  }
  if(view==='crew')event(row.report,legs[0].dep,'brief-'+legs[0].flight,legs[0].from+tr(' 航前报到',' · Report for duty'));
  for(const leg of legs)event(leg.dep,leg.arr,leg.flight+'-'+leg.seq,leg.flight+' '+leg.from+' → '+leg.to+' '+leg.tail);
  if(view==='crew')event(row.end,row.release,'end-'+legs.at(-1).flight,legs.at(-1).to+tr(' 航后讲评',' · Debrief'));
  lines.push('END:VCALENDAR','');
  const url=URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;a.download='flight-'+iso(legs[0].day)+'-'+legs[0].flight+'.ics';
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
 }
 function render(record){
  syncClocks();
  const selected=record.selected;
  $(record.button).querySelector('span').textContent=selected?record.again:record.action;
  panel.innerHTML=selected?(view==='random'?drawResult(selected,record):crewResult(selected,record)):empty(record);
  $('simMessage').textContent=selected?(view==='random'?tr('抽中 ','Selected ')+legName(selected)+' '+place(selected.from)+tr(' 至 ',' to ')+place(selected.to):
   tr('排班已生成，共 '+selected.legs.length+' 段，'+hm(selected.report)+' 报到','Roster ready, '+legCount(selected.legs.length)+', report at '+hm(selected.report))):panel.innerText;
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
   Object.assign(inputs.crew,{ready:true,error:result.error||tr('原保存班表与当前时刻或派机计划不一致，请重新生成。','Saved roster no longer matches the current schedule or aircraft assignment. Build a new one.')});
   return;
  }
  selected.legs.forEach((_,i)=>{if(saved.done.includes(i))done.add(i)});
  Object.assign(inputs.crew,{ready:true,selected,history:result.history});
 }
 // On a language change, rebuild the candidate list with the original
 // window. A fresh draw can use the live clock again.
 const savedDraw=languageState?.sim;
 const drawControls=Array.from($('randomForm').querySelectorAll('input[id],select[id]'));
 function saveDraw(){
  if(!inputs.random.ready)return savedDraw||null;
  const fields=Object.fromEntries(drawControls.map(el=>[el.id,el.value]));
  const selected=inputs.random.selected;
  return {fields,live,id:selected?legId(selected):null};
 }
 function restoreDraw(){
  for(const el of drawControls){
   const value=savedDraw.fields[el.id];
   if(typeof value==='string')el.value=value;
  }
  $('drawRange').hidden=$('drawLength').value!=='custom';
  live=savedDraw.live===true;
  $('liveTime').setAttribute('aria-pressed',live);
  run(false,savedDraw);
 }
 function run(generate,restore=null){
  const record=current();
  if(view==='random'&&live&&!restore)setLive(true);
  const result=candidates();
  const pool=result.choices||[];
  if(restore?.id)record.selected=pool.find(leg=>legId(leg)===restore.id)||null;
  else record.selected=generate?(view==='random'?sim:crew).pick(pool,record.selected):null;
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
  if(leg)$('crewAnchor').textContent=tr('已锁定航段：','Pinned: ')+legName(leg)+tr('　',' · ')+leg.from+' → '+leg.to+tr('　×',' ×');
 }
 function openView(next){
  closePop();
  view=next;
  for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',b.dataset.view===next);
  const search=next==='search';
  $('queryPage').hidden=!search;
  document.querySelector('form.search').hidden=!search;
  document.querySelector('header').classList.toggle('simActive',!search);
  $('fleetPage').hidden=next!=='fleet';
  $('simPage').hidden=search||next==='fleet';
  if(next==='fleet'){document.querySelector('.skip').href='#fleetGrid';return}
  document.querySelector('.skip').href=search?'#results':'#simResult';
  if(search){window.dispatchEvent(new Event('resize'));return}
  if(!started){setLive(true);$('crewDate').value=iso(today());restoreCrew();started=true}
  const record=current();
  $('simTitle').textContent=record.title;
  $('randomForm').hidden=next!=='random';
  $('crewForm').hidden=$('simRules').hidden=next!=='crew';
  if(record.ready)render(record);
  else if(next==='random'&&savedDraw?.fields)restoreDraw();
  else run(true);
 }
 function switchTo(next){
  const hash=next==='search'?($('mapMode').getAttribute('aria-pressed')==='true'?'#map':''):'#'+next;
  try{history.replaceState(null,'',location.href.split('#')[0]+hash)}catch(_){}
  openView(next);
 }
 function route(){
  const hash=location.hash.slice(1);
  if(hash==='simResult')return;
  openView(['random','crew','fleet'].includes(hash)?hash:'search');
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
  $('simProgress').textContent=progress(current().selected.legs.length);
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
 return saveDraw;
}
