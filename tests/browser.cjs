// Optional, run after building the demo. Requires playwright and Chromium.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');

(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined});
 try{
  const file=path.resolve(process.argv[2]||'dist/index.html');
  const page=await browser.newPage({offline:true,timezoneId:'America/Los_Angeles'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  page.setDefaultTimeout(5000);
  await page.goto(pathToFileURL(file).href);
  assert.deepEqual(errors,[]);
  const data=JSON.parse(await page.locator('#payload').textContent());
  const day=data.calendar.standardWeek;
  await page.clock.setFixedTime(new Date(day+'T05:00:00+08:00'));
  const layout=async view=>{
   for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:880});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),view+' '+width);
    if(process.env.UI_OUTPUT)await page.screenshot({fullPage:view==='crew'||view==='random',path:path.join(process.env.UI_OUTPUT,view+width+'.png')});
   }
  };
  await layout('search');
  await page.click('[data-view=fleet]');
  await layout('fleet');
  const cells=page.locator('#fleetRows input');
  await cells.first().fill('0');
  await page.keyboard.press('Enter');
  assert(await cells.nth(1).evaluate(el=>document.activeElement===el));
  await page.keyboard.type('-1');
  assert(await page.isDisabled('#fleetSave'));
  await page.keyboard.press('Escape');
  await cells.first().evaluate(el=>{
   const clipboardData=new DataTransfer();
   clipboardData.setData('text/plain','21\r\n8\r\n');
   el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  });
  await page.click('#fleetSave');
  await page.reload();
  assert.equal(await cells.first().inputValue(),'21');
  assert.equal(await cells.nth(1).inputValue(),'8');
  await page.click('[data-view=search]');
  await page.fill('#query','101');
  await page.press('#query','Enter');
  await page.click('[data-flight="DM101"] button');
  await page.click('#drawer [data-side="next"]');
  assert.equal(await page.innerText('.flightTitle strong'),'DM102');
  await page.click('#detailBack');
  assert.equal(await page.innerText('.flightTitle strong'),'DM101');
  await page.keyboard.press('Escape');
  await page.fill('#query','');
  await page.press('#query','Enter');
  await page.click('#mapMode');
  assert.equal(await page.locator('#mapRows [data-map-key]').count(),6);
  await layout('map');
  await page.click('[data-view="random"]');
  assert.equal(await page.inputValue('#drawDate'),day);
  assert.equal(await page.inputValue('#drawTime'),'06:00');
  await page.fill('#drawFrom','QAA');
  await page.fill('#drawTo','松港');
  await page.click('#drawButton');
  assert.match(await page.innerText('#simResult'),/DM101/);
  await layout('random');
  await page.click('#addToCrew');
  await page.selectOption('#crewCount','6');
  await page.click('#crewButton');
  const legs=page.locator('#simResult [data-sim-leg]');
  assert.equal(await legs.count(),6);
  await layout('crew');
  await page.check('[data-done="0"]');
  await page.reload();
  assert(await page.isChecked('[data-done="0"]'));
  const download=page.waitForEvent('download');
  await page.click('#simCalendar');
  assert.match((await download).suggestedFilename(),/DM101\.ics$/);
  await page.click('#crewHistory summary');
  await page.fill('#crewRest','9');
  await page.click('#crewButton');
  assert.equal(await legs.count(),0);
  assert.deepEqual(errors,[]);
  console.log('Offline browser checks passed');
 } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
