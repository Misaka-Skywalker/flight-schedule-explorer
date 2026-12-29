// All numeric times here are absolute Beijing minutes from calendar.epoch.
// The full flight's local departure day remains the key for opening details.
function createSimFlights(engine){
 const {flights,dayDate,frame,citySearch,mainland}=engine;
 const epoch=dayDate(0).getTime();
 const now=(date=new Date())=>Math.ceil((date.getTime()-epoch)/60000)+480;
 const clock=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5))+1440*Number(s.slice(5));
 const templates=[],airports=new Set();
 let firstDay=Infinity,lastDay=-Infinity;

 // Index the small number of timetable variants, not half a million dated
 // rows. Each through stop can depart on a different Beijing day.
 for(const f of flights){
  for(const code of f.path)airports.add(code);
  for(const variant of f.variants){
   const [,days,bj]=variant;
   for(let i=0;i<f.path.length-1;i++){
    const start=clock(bj[2*i]),minutes=clock(bj[2*i+1])-start;
    const shift=Math.floor(start/1440),at=start-shift*1440;
    const from=f.path[i],to=f.path[i+1];
    const internationalDomestic=f.scope==='international'&&mainland.has(from)&&mainland.has(to);
    firstDay=Math.min(firstDay,days[0]+shift);
    lastDay=Math.max(lastDay,days.at(-1)+shift);
    templates.push({f,variant,seq:i+1,from,to,internationalDomestic,shift,at,minutes});
   }
  }
 }
 templates.sort((a,b)=>a.at-b.at);

 function airportTest(value){
  const keys=terms(value);
  if(!keys.length)return null;
  const code=keys[0].toUpperCase();
  if(keys.length===1&&airports.has(code))return c=>c===code;
  return c=>allows(keys,citySearch(c));
 }
 function predicate(criteria={}){
  const {scope,aircraft,min,max,after,before}=criteria;
  const origin=airportTest(criteria.from),destination=airportTest(criteria.to);
  const within=(n,a,b)=>(a==null||a===''||n>=a)&&(b==null||b===''||n<=b);
  return leg=>(!scope||scope==='all'||scope===leg.scope||scope==='domestic'&&leg.internationalDomestic)&&
   (!aircraft||matchesAssigned(leg.ac,aircraft))&&
   within(leg.minutes,min,max)&&within(leg.dep,after,before)&&
   (!origin||origin(leg.from))&&(!destination||destination(leg.to));
 }
 const matches=(leg,criteria)=>predicate(criteria)(leg);
 function legs(day,criteria){
  if(!Number.isInteger(day)||day<firstDay||day>lastDay)return [];
  const keep=predicate(criteria),found=[];
  for(const {f,variant,seq,from,to,internationalDomestic,shift,at,minutes} of templates){
   const localDay=day-shift,baseDay=localDay+variant[3];
   const assigned=frame(f,baseDay);
   // A positioning duty only flies one direction, and the same assignment
   // can have several seasonal clocks. The variant calendar resolves both.
   if(!assigned||!variant[1].includes(localDay))continue;
   const dep=day*1440+at;
   const leg={flight:f.flight,from,to,seq,parts:f.path.length-1,day,localDay,baseDay,
    dep,arr:dep+minutes,minutes,ac:assigned[1],tail:assigned[0],scope:f.scope,base:f.base,
    internationalDomestic,variant};
   if(keep(leg))found.push(leg);
  }
  return found;
 }

 // Prefer a new flight number. When all choices are the same through
 // service, allow a different leg or departure of that service.
 function pick(candidates,previous,random=Math.random){
  if(!candidates.length)return null;
  let pool=candidates;
  if(previous&&pool.length>1){
   const flight=typeof previous==='string'?previous:previous.flight;
   const others=pool.filter(leg=>leg.flight!==flight);
   const alternatives=others.length?others:pool.filter(leg=>leg.dep!==previous.dep||leg.seq!==previous.seq);
   if(alternatives.length)pool=alternatives;
  }
  return pool[Math.floor(random()*pool.length)];
 }
 return {legs,matches,now,pick,firstDay,lastDay};
}
