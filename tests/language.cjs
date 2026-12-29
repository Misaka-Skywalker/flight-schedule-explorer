// Offline language-switch regression. Run after building a bilingual timetable.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');

(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined});
 try{
  const file=path.resolve(process.argv[2]||'dist/index.html');
  const url=pathToFileURL(file).href;
  const page=await browser.newPage({offline:true,timezoneId:'America/New_York'});
  const failures=[];
  page.on('pageerror',e=>failures.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))failures.push(r.url())});
  page.setDefaultTimeout(8000);
  const check=async(name,allWidths=true)=>{
   for(const width of allWidths?[1440,1140,1024,820,768,760,580,390,360,320]:[390]){
    await page.setViewportSize({width,height:900});
    const issues=await page.evaluate(async()=>{
     await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
     const bad=[];
     const stray=/[\u3400-\u9fff]|\{\{|\}\}|undefined/;
     const root=document.querySelector('dialog[open]')||document.body;
     const visible=el=>el.getClientRects().length&&el.offsetWidth&&el.offsetHeight;
     for(const el of root.querySelectorAll('*')){
      if(!visible(el)||el.id==='language'||el.matches('style,script,noscript'))continue;
      const copy=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.data)
       .concat(['aria-label','title','placeholder','alt'].map(k=>el.getAttribute(k)||'')).join(' ');
      if(stray.test(copy))bad.push(copy.trim().slice(0,80));
      if(el.matches('.masthead,.workspace,.board,.simOutput,.simGroup,#simResult,dialog,.legRow,.crewLeg,.simHead,#scope,.filters,td,.heading')&&el.scrollWidth>el.clientWidth+3)
       bad.push((el.id||el.className)+' overflow '+(el.scrollWidth-el.clientWidth));
     }
     if(document.documentElement.scrollWidth>innerWidth+1)bad.push('page overflow');
     return [...new Set(bad)].slice(0,5);
    });
    if(issues.length)failures.push([name,width,issues]);
    if(process.env.UI_OUTPUT&&[320,390,768,1440].includes(width)){
     await page.screenshot({path:path.join(process.env.UI_OUTPUT,name+width+'.png'),fullPage:name==='roster'||name==='draw'});
    }
   }
  };
  const toggle=async lang=>{
   await page.click('#language');
   await page.waitForSelector('html[lang="'+lang+'"]:not(.translating) #language');
   assert(!await page.isVisible('#error'));
  };
  await page.goto(url+'?lang=en');
  assert(!await page.isVisible('#error'),JSON.stringify(failures));
  assert.equal(await page.getAttribute('html','lang'),'en');
  await check('search');
  const week=await page.locator('#payload').evaluate(el=>JSON.parse(el.textContent).calendar.standardWeek);
  await page.clock.setFixedTime(new Date(week+'T09:00:00+08:00'));
  const flight=await page.locator('.flightno').first().innerText();
  await page.fill('#query',flight);
  await page.press('#query','Enter');
  await toggle('zh-CN');
  assert.equal(await page.inputValue('#query'),flight);
  await toggle('en');
  assert.equal(await page.inputValue('#query'),flight);
  assert.equal(await page.locator('.flightno').count(),1);
  await page.click('.flightno');
  await page.locator('.opInfo').evaluate(d=>d.open=true);
  await check('detail');
  await page.keyboard.press('Escape');
  const csv=page.waitForEvent('download');
  await page.click('#download');
  const doc=fs.readFileSync(await (await csv).path(),'utf8');
  assert.match(doc,/Previous flight/);
  assert.doesNotMatch(doc,/[\u3400-\u9fff]/);
  await page.click('#reset');
  await page.click('#moreFilters');
  await page.click('#dateBtn');
  await check('calendar',false);
  await page.keyboard.press('Escape');
  await page.click('#mapMode');
  await check('map');
  await page.click('[data-view=random]');
  await page.waitForSelector('#simResult [data-sim-leg]');
  await check('draw');
  const leg=await page.locator('.drawTicket .simHead b').innerText();
  await toggle('zh-CN');
  await toggle('en');
  assert.equal(await page.locator('.drawTicket .simHead b').innerText(),leg);
  await page.click('[data-view=crew]');
  await page.check('[data-done="0"]');
  await toggle('zh-CN');
  await toggle('en');
  assert(await page.isChecked('[data-done="0"]'));
  await page.click('#crewHistory summary');
  await page.click('#simRules summary');
  await check('roster');
  const ics=page.waitForEvent('download');
  await page.click('#simCalendar');
  assert.doesNotMatch(fs.readFileSync(await (await ics).path(),'utf8'),/[\u3400-\u9fff]/);
  await page.fill('#crewRest','7');
  await page.click('#crewButton');
  await check('blocked',false);
  assert.deepEqual(failures,[],JSON.stringify(failures.slice(0,20)));
  console.log('Bilingual UI, transfers, exports and layout passed');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
