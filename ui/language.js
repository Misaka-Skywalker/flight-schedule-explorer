// Static labels use {{Chinese|English}}. Dynamic strings use tr(zh, en).
// Translate the template only, before inserting any timetable or user text.
const langKey='flight-schedule:language';
const stateKey=typeof location==='undefined'?'':langKey+':switch:'+location.pathname;
const english=(()=>{
 if(typeof location==='undefined')return false;
 const requested=new URLSearchParams(location.search).get('lang');
 if(requested==='en'||requested==='zh')return requested==='en';
 try{return localStorage.getItem(langKey)==='en'}catch(_){return false}
})();
const tr=(zh,en)=>english?en:zh;
const languageState=(()=>{
 try{
  const stored=sessionStorage.getItem(stateKey);
  sessionStorage.removeItem(stateKey);
  const previous=JSON.parse(stored);
  if(previous?.lang===tr('zh','en')&&Date.now()-previous.time<60000)return previous;
 }catch(_){/* Storage may be blocked for local files. */}
 return null;
})();
function translateMarkup(){
 document.documentElement.lang=tr('zh-CN','en');
 const label=value=>value.replace(/\{\{([^{}|]*)\|([^{}]*)\}\}/g,(_,zh,en)=>tr(zh,en));
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 for(let node=walker.nextNode();node;node=walker.nextNode()){
  if(!/^(SCRIPT|STYLE|NOSCRIPT)$/.test(node.parentElement.tagName)&&node.data.includes('{{'))node.data=label(node.data);
 }
 for(const element of document.querySelectorAll('[title],[aria-label],[placeholder],[alt]')){
  for(const key of ['title','aria-label','placeholder','alt']){
   const value=element.getAttribute(key);
   if(value?.includes('{{'))element.setAttribute(key,label(value));
  }
 }
 document.documentElement.classList.remove('translating');
}
function switchLanguage(state,sim){
 const url=new URL(location.href);
 const lang=tr('en','zh');
 url.searchParams.set('lang',lang);
 try{localStorage.setItem(langKey,lang)}catch(_){}
 try{sessionStorage.setItem(stateKey,JSON.stringify({time:Date.now(),lang,state,sim}))}catch(_){}
 location.replace(url.href);
}
const shortMonths=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const statusLabel=status=>english?({'正常运营':'Scheduled','春运临客':'Seasonal','补班':'Additional service','调机':'Ferry','临时接送':'Transfer','彩蛋串飞':'Special circuit'}[status]||status):status;
const dayPrefix=tr('周','');
const listSeparator=tr('、',', ');
