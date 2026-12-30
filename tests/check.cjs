// Test the JS embedded in a freshly built demo, without a browser.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(process.argv[2] || 'dist/index.html', 'utf8');
const data = JSON.parse(html.match(/<script id="payload" type="application\/json">(.+?)<\/script>/)[1]);
const code = html.match(/<script>([\s\S]+?)<\/script>/)[1];
new vm.Script(code);
const {engine, defaults, sim, makeCrew} = vm.runInNewContext(code.split('function boot(){')[0]+
  '\nconst engine = indexFlights(data); ({engine, defaults, sim:createSimFlights(engine), makeCrew:createSimCrew})', {data});
const search = args => engine.selected({...defaults(), ...args});
const day = engine.sampleStart;
assert.equal(search({}).length, 60);
for(let d=0;d<35;d++){
 const row=search({query:'DM401',date:d})[0];
 const rot=engine.rotationRows(row,d)[0];
 assert.ok(rot.split && rot.slot!==rot.partner);
 const next=engine.flightNeighbor(row,rot,'next');
 assert.equal(next.f.flight,'DM404');
 assert.equal(next.gap,95);
 assert.equal(rot.station[0],'QBB');
 assert.equal(sim.legs(d).find(l=>l.flight==='DM404').tail,rot.slot);
 assert.equal(sim.legs(d).find(l=>l.flight==='DM402').tail,rot.partner);
}
for (const query of ['DM101', 'dm 101', '101']) {
  const row = search({query, date:day});
  assert.equal(row.length, 1);
  const flight = row[0];
  const rotation = engine.rotationRows(flight, day)[0];
  assert.equal(rotation.slot, 'DM-A01');
  const next = engine.flightNeighbor(flight, rotation, 'next');
  assert.equal(next.f.flight, 'DM102');
  assert.equal(next.gap, 60);
}
assert.equal(search({query:'DM-A01', date:day}).length, 6);
assert.equal(search({from:'云湾', to:'QBB'}).length, search({from:'QAA', to:'松港'}).length);
assert.equal(search({query:'DM306', date:day}).length, 0);
assert.equal(search({query:'DM306', date:day+1}).length, 1);
const sectors = sim.legs(day).filter(leg=>leg.flight==='DM301');
assert.equal(sectors.length, 2);
assert.equal(sectors[1].dep - sectors[0].arr, 60);
assert.equal(sectors[1].minutes, 125);
const now = new Date(engine.iso(day)+'T23:30:00+08:00');
assert.equal(sim.now(now)+60, (day+1)*1440+30);
const opts = {from:'云湾', aircraft:'32N', count:6};
const crew = makeCrew(sim);
const [plan] = crew.plans(day, opts);
assert.equal(plan.flight, 360);
assert.equal(plan.duty, 720);
assert.equal(plan.report%1440, 310);
assert.equal(plan.release%1440, 1060);
assert.equal(crew.plans(day,{...opts,history:{weekDuty:2881}}).length,0);
assert.equal(makeCrew(sim,['QBB']).plans(day,opts).length,0);
for (let d=day;d<day+7;d++) {
  const legs = sim.legs(d).concat(sim.legs(d+1));
  for (let m=d*1440;m<(d+1)*1440;m++) {
    assert(legs.some(leg=>leg.dep>=m+60 && leg.dep<m+120));
  }
  for (const p of crew.plans(d)) {
    assert(p.duty<=p.limits.duty && p.flight<=p.limits.flight);
    assert.equal(p.legs[0].from,p.legs.at(-1).to);
    for (const [i,leg] of p.legs.entries()) {
      assert.equal(leg.tail,p.legs[0].tail);
      if(i) assert.equal(leg.from,p.legs[i-1].to);
    }
  }
}
console.log('Search, rotations, draws and crew rules passed');

// An optional four-leg crew can be drawn only on its own date and aircraft.
{
 const airports=['AAA','BBB','CCC','BBB','AAA'];
 let start=440;
 const four=[180,100,100,180].map((minutes,i)=>{
   const dep=start;start+=minutes+60;
   return {from:airports[i],to:airports[i+1],minutes,dep,arr:dep+minutes,
     tail:'DM-01',flight:'DM'+(i+1),ac:'X',scope:'domestic'};
 });
 const mock={legs:()=>four,matches:(l,o)=>!o.from||o.from===l.from};
 const rec=[['2030-01-02','DM-01','AAA–BBB–CCC–BBB–AAA',3,'DM1 DM2 DM3 DM4']];
 const ext=makeCrew(mock,[],rec,()=>rec[0][0]);
 assert.equal(makeCrew(mock).plans(0,{count:4}).length,0);
 assert.equal(ext.plans(0,{count:4})[0].pilots,3);
 assert.equal(ext.plans(0,{}).some(r=>r.pilots===3),true);
 assert.equal(ext.plans(0,{count:4,from:'BBB'}).length,0);
 assert.equal(ext.plans(0,{count:4,latest:1120}).length,0);
 assert.equal(ext.plans(0,{count:4,history:{monthFlight:5600}}).length,0);
 assert.equal(makeCrew(mock,[],rec,()=> '2030-01-03').plans(0,{count:4}).length,0);
 assert.equal(makeCrew(mock,['CCC'],rec,()=>rec[0][0]).plans(0,{count:4}).length,0);
}
