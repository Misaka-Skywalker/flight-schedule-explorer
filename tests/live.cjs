// Start a disposable live server and change its synthetic SQLite database in place.
const {chromium}=require('playwright');
const {execFileSync,spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'schedule-ui-'));
 const python=process.env.PYTHON||'python3',db=path.join(tmp,'demo.sqlite');
 let server,browser;
 try{
  execFileSync(python,['-B','schedule_db.py',db]);
  server=spawn(python,['-B','live.py','--db',db,'--port','0','--refresh','5'],{stdio:['ignore','pipe','inherit']});
  const lines=createInterface({input:server.stdout});
  const [url]=await Promise.race([once(lines,'line'),once(server,'exit').then(()=>{throw Error('Server exited')})]);
  const update=name=>execFileSync(python,['-c',
   "import sqlite3, sys; db=sqlite3.connect(sys.argv[1]); db.execute(\"UPDATE airports SET label_en=? WHERE code='QAA'\",(sys.argv[2],)); db.commit()",db,name]);
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined});
  const page=await browser.newPage({viewport:{width:390,height:820}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(16000);
  await page.goto(url+'?lang=en');
  await page.waitForSelector('.flightno');
  await page.fill('#query','DM101');
  await page.press('#query','Enter');
  await page.locator('#query').blur();
  await page.waitForFunction(()=>document.querySelectorAll('.flightno').length===1);
  update('New Bay');
  await page.waitForFunction(()=>document.querySelector('#body')?.innerText.includes('New Bay'));
  assert.equal(await page.inputValue('#query'),'DM101');
  await page.click('.flightno');
  update('Third Bay');
  await page.waitForSelector('#liveAction');
  assert(await page.isVisible('#drawer'));
  assert.match(await page.innerText('#drawer'),/New Bay/);
  await page.click('#liveAction');
  await page.waitForFunction(()=>document.querySelector('#body')?.innerText.includes('Third Bay'));
  fs.renameSync(db,db+'.offline');
  await page.waitForSelector('#liveAction');
  assert.match(await page.innerText('#liveStatus'),/Connection lost/);
  assert.match(await page.innerText('#body'),/Third Bay/);
  fs.renameSync(db+'.offline',db);
  await page.click('#liveAction');
  await page.waitForSelector('#liveStatus',{state:'hidden'});
  await page.click('[data-view=fleet]');
  const cell=page.locator('#fleetRows input').first();
  await cell.fill('17');
  await page.click('#fleetSave');
  await page.waitForFunction(()=>document.querySelector('#fleetStatus').textContent==='Saved');
  const other=await browser.newPage();
  await other.goto(url+'?lang=zh#fleet');
  const second=other.locator('#fleetRows input').first();
  assert.equal(await second.inputValue(),'17');
  await second.fill('23');
  await other.click('#fleetSave');
  await page.waitForFunction(()=>document.querySelector('#fleetRows input').value==='23');
  await cell.fill('5');
  await second.fill('8');
  await other.click('#fleetSave');
  await page.waitForFunction(()=>document.querySelector('#fleetStatus').textContent.includes('Data changed'));
  assert.equal(await cell.inputValue(),'5');
  assert(await page.isDisabled('#fleetSave'));
  assert.deepEqual(errors,[]);
  console.log('Live updates, query restoration, deferred refresh and recovery passed');
 }finally{
  await browser?.close();
  if(server&&server.exitCode===null){const exited=once(server,'exit');server.kill();await exited}
  fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1});
