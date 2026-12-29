// Simulated unaugmented flight crew. All clocks are absolute Beijing minutes.
// CCAR-121 (2024), §§121.481, 121.483 table A, 121.485 table B, 121.487.
// https://xxgk.mot.gov.cn/gz/202404/t20240416_4128400.html
function createSimCrew(sim,excluded=[]){
 const dayMinutes=1440;
 // Airports requiring additional flight crew must be supplied by the data provider.
 const highAirports=new Set(excluded);
 // Simulator settings, not regulatory minima. Keep all ground time in FDP.
 const briefing=60,debrief=30,maxTurn=180;

 function limits(report,count){
  const at=((report%dayMinutes)+dayMinutes)%dayMinutes;
  const flight=at>=300&&at<1200?9:8;
  const base=at<300?12:at<720?14:13;
  const reduction=Math.min(3,Math.max(0,count-4));
  return {flight:flight*60,duty:(base-reduction)*60};
 }

 function plans(day,options={}){
  const {from,aircraft,scope,roundTrip=true,history={}}=options;
  const {weekDuty=0,monthDuty=0,monthFlight=0,yearFlight=0}=history;
  const {count=0,earliest=0,latest=1439}=options;
  if(!Number.isInteger(day)||!Number.isInteger(count)||count<0||count>6||
     !Number.isInteger(earliest)||!Number.isInteger(latest)||earliest<0||latest<earliest||
     ![weekDuty,monthDuty,monthFlight,yearFlight].every(x=>Number.isFinite(x)&&x>=0))return [];
  const remainingFlight=Math.min(100*60-monthFlight,900*60-yearFlight);
  const remainingDuty=Math.min(60*60-weekDuty,210*60-monthDuty);
  const start=day*dayMinutes,until=start+Math.min(latest,1439);
  const byTail=new Map(),results=[];
  // Filter only *after* assembling complete daily rotations. Even a flight
  // excluded by the scope selector breaks adjacency for this crew.
  for(const leg of sim.legs(day)){
   if(!leg.tail)continue;
   if(!byTail.has(leg.tail))byTail.set(leg.tail,[]);
   byTail.get(leg.tail).push(leg);
  }
  const allLegs={aircraft,scope};
  for(const row of byTail.values()){
   for(let i=0;i<row.length;i++){
    const first=row[i],report=first.dep-briefing;
    if(report<start+earliest||report>until||!sim.matches(first,{from}))continue;
    let flight=0;
    for(let j=i;j<row.length&&j<i+(count||6);j++){
     const leg=row[j],end=leg.arr,release=end+debrief,n=j-i+1;
     if(highAirports.has(leg.from)||highAirports.has(leg.to))break;
     if(release>until||leg.ac!==first.ac||!sim.matches(leg,allLegs))break;
     if(j>i){
      const previous=row[j-1],turn=leg.dep-previous.arr;
      if(previous.to!==leg.from||turn<0||turn>maxTurn)break;
     }
     // Use planned block minutes, with final arrival as the shutdown proxy.
     flight+=leg.minutes;
     const duty=end-report,cap=limits(report,n);
     if(flight>cap.flight||flight>remainingFlight||duty>cap.duty||duty>remainingDuty)break;
     if(n<(count||2)||(roundTrip&&leg.to!==first.from))continue;
     results.push({legs:row.slice(i,j+1),report,end,release,flight,duty,limits:cap});
    }
   }
  }
  return results;
 }

 // Give longer days more weight up to seven block hours without always
 // picking the longest legal duty. Recognise a reroll after recomputation.
 function pick(candidates,previous,random=Math.random){
  if(!candidates.length)return null;
  const pool=previous&&candidates.length>1?candidates.filter(p=>
   p.report!==previous.report||p.end!==previous.end||p.legs[0].tail!==previous.legs[0].tail):candidates;
  const weight=p=>1+9*Math.min(1,p.flight/420)**2;
  let target=random()*pool.reduce((sum,p)=>sum+weight(p),0);
  for(const p of pool){
   target-=weight(p);
   if(target<0)return p;
  }
  return pool.at(-1)||candidates[0];
 }
 return {limits,plans,pick,highAirports};
}
