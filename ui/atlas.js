// Group only identical stop sequences (including their exact reverse).
function routeNetwork(rows){
 const nodes=new Map(),routes=new Map();
 for(const r of rows){
  const key=(r.from<r.to?r.path:[...r.path].reverse()).join('-');
  if(!routes.has(key)){
   const route={key,path:r.path,flights:[],departures:new Map(),arrivals:new Map()};
   routes.set(key,route);
   for(const code of r.path){
    if(!nodes.has(code))nodes.set(code,{code,links:new Map(),outbound:0,inbound:0});
    nodes.get(code).links.set(key,route);
   }
  }
  const route=routes.get(key);
  route.flights.push(r);
  for(let i=1;i<r.path.length;i++){
   const from=r.path[i-1],to=r.path[i];
   nodes.get(from).outbound+=r.runCount;
   nodes.get(to).inbound+=r.runCount;
   route.departures.set(from,(route.departures.get(from)||0)+r.runCount);
   route.arrivals.set(to,(route.arrivals.get(to)||0)+r.runCount);
  }
 }
 return {nodes,routes};
}

// Draw shared arcs once. Only visible routes contribute to the clicked segment.
function routeSegments(routes){
 const edges=new Map();
 for(const route of routes)for(const r of route.flights)for(let i=1;i<r.path.length;i++){
  const from=r.path[i-1],to=r.path[i],[a,b]=from<to?[from,to]:[to,from];
  const key=a+'-'+b;
  if(!edges.has(key))edges.set(key,{key,a,b,legs:[],routes:new Map(),types:new Set()});
  const e=edges.get(key);
  e.routes.set(route.key,route);
  e.types.add(r.scope);
  e.legs.push({from,to,r,seq:i-1});
 }
 return edges;
}

const atlasGeometry=(()=>{
 const deg=Math.PI/180;
 const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
 // Compress polar latitudes while retaining continuity for high Arctic routes.
 const north=lat=>-Math.asinh(Math.tan(lat*.67*deg))/(.67*deg);
 const wrap=(lon,center)=>lon-360*Math.round((lon-center)/360);
 const project=([lon,lat])=>[lon,north(lat)];
 function vector([x,y]){
  const c=Math.cos(y*deg);
  return [c*Math.cos(x*deg),c*Math.sin(x*deg),Math.sin(y*deg)];
 }
 function arc(a,b){
  const u=vector(a),v=vector(b);
  const theta=Math.acos(clamp(u.reduce((s,x,i)=>s+x*v[i],0),-1,1));
  const n=Math.max(2,Math.ceil(theta/deg/1.8));
  let x=a[0];
  const points=[project(a)];
  for(let i=1;i<n;i++){
   const t=i/n,sa=Math.sin((1-t)*theta),sb=Math.sin(t*theta);
   const [xx,yy,zz]=u.map((p,j)=>sa*p+sb*v[j]);
   x=wrap(Math.atan2(yy,xx)/deg,x);
   points.push([x,north(Math.atan2(zz,Math.hypot(xx,yy))/deg)]);
  }
  points.push([wrap(b[0],x),north(b[1])]);
  return points;
 }
 function outline(land){
  const path=new Path2D();
  for(const ring of land){
   path.moveTo(...project(ring[0]));
   for(let i=1;i<ring.length;i++)path.lineTo(...project(ring[i]));
   path.closePath();
  }
  return path;
 }
 function bounds(points){
  // Cut the map in the largest unserved span. Pacific routes stay continuous.
  const xs=points.map(p=>(p[0]+720)%360).sort((a,b)=>a-b);
  let gap=xs[0]+360-xs.at(-1),left=xs[0];
  for(let i=1;i<xs.length;i++)if(xs[i]-xs[i-1]>gap){left=xs[i];gap=xs[i]-xs[i-1]}
  let top=Infinity,bottom=-Infinity;
  for(const [,y] of points){top=Math.min(top,y);bottom=Math.max(bottom,y)}
  const width=360-gap;
  return {x:wrap(left+width/2,115),y:(top+bottom)/2,width,height:bottom-top};
 }
 function distance2(x,y,[a,b],[c,d]){
  const u=c-a,v=d-b,t=clamp(((x-a)*u+(y-b)*v)/(u*u+v*v||1),0,1);
  return (x-a-u*t)**2+(y-b-v*t)**2;
 }
 return {clamp,north,project,wrap,arc,outline,bounds,distance2};
})();

function mapCount(n,unit,noun,bold=false){
 const number=bold?'<b>'+n+'</b>':n;
 return number+' '+tr(unit,noun+(n===1?'':'s'));
}

function mapPainter(geo,station,choose){
 const {clamp,north,project,wrap,arc,outline,bounds,distance2}=atlasGeometry;
 const canvas=$('routeCanvas'),surface=$('mapSurface'),ctx=canvas.getContext('2d');
 const controls=surface.querySelector('.mapControls'),key=surface.querySelector('.mapKey'),source=surface.querySelector('.mapSource');
 const land=outline(geo.land),bases=new Set(geo.bases);
 const colors={international:'#054597',domestic:'#00877f'};
 let manualView=false;
 let w=0,h=0,x=110,y=-30,k=3,home=null,focus='',over='',queued=false;
 let nodes=[],edges=[],dots=[],lines=[],labelBoxes=[],reserved=[],anchor=null,nearby=[];
 const near=(lon,lat)=>[(wrap(lon,x)-x)*k+w/2,(lat-y)*k+h/2];
 const priority=geo.bases;
 function set(graph,centres,selected){
  edges=graph.edges.map(edge=>({...edge,arc:arc(centres[edge.a],centres[edge.b])}));
  nodes=graph.nodes.map(node=>{
   const code=node.code,rank=priority.indexOf(code);
   return {code,n:node.links.size,pt:project(centres[code]),base:bases.has(code),
    score:(rank===-1?0:1000-rank)+(bases.has(code)?65:0)+Math.min(node.links.size,50)};
  }).sort((a,b)=>a.score-b.score);
  const visible=new Set(nodes.map(n=>n.code));
  nearby=Object.entries(centres).filter(([code])=>!visible.has(code)).map(([code,loc])=>[code,...project(loc)]);
  focus=selected;over='';$('mapTip').hidden=true;
  manualView=false;
  home=bounds(edges.flatMap(e=>e.arc));
  fit();
 }
 function requestDraw(){
  if(queued)return;
  queued=true;
  requestAnimationFrame(()=>{queued=false;if(w&&h&&home)paint()});
 }
 function fit(resizing=false){
  const keepView=resizing===true&&w&&h&&w===surface.clientWidth&&manualView;
  if(!home)return;
  w=surface.clientWidth;h=surface.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(2,devicePixelRatio||1);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
   canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);
  // Keep endpoints and labels clear of the controls, including the horizontal toolbar on short screens.
  reserved=[controls,key,source].filter(el=>el.offsetWidth).map(el=>
   [el.offsetLeft,el.offsetTop,el.offsetLeft+el.offsetWidth,el.offsetTop+el.offsetHeight]);
  if(keepView){paint();return}
  manualView=false;
  const horizontal=controls.offsetWidth>controls.offsetHeight;
  const top=horizontal?controls.offsetTop+controls.offsetHeight+16:36;
  const bottom=key.offsetWidth?h-key.offsetTop+12:28;
  const left=38,right=horizontal?38:w-controls.offsetLeft+12;
  k=Math.min(65,Math.max(w/365,Math.min((w-left-right)/Math.max(home.width,0.8),(h-top-bottom)/Math.max(home.height,0.6))));
  x=home.x+(right-left)/(2*k);y=home.y+(bottom-top)/(2*k);
  // Resizing clears the bitmap. Finish drawing before the browser composites it.
  paint();
 }
 function background(){
  ctx.clearRect(0,0,w,h);
  ctx.save();
  ctx.translate(w/2-x*k,h/2-y*k);
  ctx.scale(k,k);
  ctx.lineWidth=.8/k;ctx.strokeStyle='#bfd2d7';ctx.fillStyle='#fbfcf8';
  for(let i=Math.floor((x-w/2/k+180)/360);i<=Math.floor((x+w/2/k+180)/360);i++){
   ctx.save();ctx.translate(i*360,0);ctx.fill(land);ctx.stroke(land);ctx.restore();
  }
  ctx.restore();
  const spacing=k>45?1:k>12?5:k>5?10:30;
  ctx.beginPath();
  for(let s=-180;s<180;s+=spacing){
   const xx=near(s,0)[0];ctx.moveTo(xx,0);ctx.lineTo(xx,h);
  }
  for(let s=-Math.floor(85/spacing)*spacing;s<=85;s+=spacing){
   const yy=near(0,north(s))[1];ctx.moveTo(0,yy);ctx.lineTo(w,yy);
  }
  ctx.lineWidth=.65;ctx.strokeStyle='#537e8c21';ctx.stroke();
 }
 function litLine(e){return over===e.key||over===e.a||over===e.b||e.routes.has(over)}
 function linkLine(item){
  const {e,points}=item;
  const lit=litLine(e);
  const primary=lit||edges.length<6;
  const dense=edges.length>320;
  ctx.lineCap='round';ctx.lineJoin='round';
  ctx.beginPath();ctx.moveTo(...points[0]);
  for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
  for(const kind of e.types){
   const dashed=e.types.size>1&&kind==='international';
   const minor=kind==='domestic'&&dense;
   ctx.setLineDash(dashed?[5,3]:[]);
   ctx.lineWidth=primary?2.4:dense?(minor ? .8:1.1):edges.length>65?1.3:1.65;
   ctx.strokeStyle=colors[kind];
   ctx.globalAlpha=lit?1:over ? .12:primary ? .94:minor?(k>9 ? .30:.12):dense ? .47:.7;
   ctx.stroke();
  }
  ctx.globalAlpha=1;ctx.setLineDash([]);
  if(primary){
   const forward=e.legs.some(s=>s.from===e.a),back=e.legs.some(s=>s.from===e.b);
   const [start,end]=[points[0],points.at(-1)];
   if(Math.hypot(end[0]-start[0],end[1]-start[1])<62)return;
   for(const sign of [1,-1]){
    if(sign>0?!forward:!back)continue;
    const pos=(points.length-1)*(forward&&back?(sign>0 ? .61:.39):.5);
    const index=Math.floor(pos),fraction=pos-index,a=points[index],b=points[index+1];
    const dx=b[0]-a[0],dy=b[1]-a[1];
    ctx.save();ctx.translate(a[0]+fraction*dx,a[1]+fraction*dy);
    ctx.rotate(Math.atan2(sign*dy,sign*dx));ctx.fillStyle=ctx.strokeStyle;
    ctx.strokeStyle='white';ctx.lineWidth=1.2;ctx.beginPath();
    ctx.moveTo(6,0);ctx.lineTo(-5,-5);ctx.lineTo(-3,0);ctx.lineTo(-5,5);ctx.closePath();
    ctx.stroke();ctx.fill();ctx.restore();
   }
  }
 }
 function marker(item,lit){
  const {node,px,py}=item;
  const active=node.code===focus||lit;
  const busy=edges.length>280;
  const radius=active?5.5:node.base?(busy?3.5:4.7):busy?(k<6?1.9:2.4):3.4;
  if(active){
   ctx.beginPath();ctx.arc(px,py,10,0,Math.PI*2);ctx.fillStyle='#00877f2b';ctx.fill();
  }
  ctx.beginPath();ctx.arc(px,py,radius,0,Math.PI*2);
  ctx.fillStyle=active?'#006f70':node.base?'#fff':'#193e54';
  ctx.strokeStyle=node.base&&!active?'#006f70':'#fff';
  ctx.lineWidth=node.base?1.8:busy?.75:1.2;ctx.fill();ctx.stroke();
 }
 function label({node,px,py}){
  const important=focus===node.code||over===node.code||edges.length<5;
  if(!important&&edges.length>320&&node.score<50&&k<6&&Math.abs(px-w/2)<95)return;
  const title=station(node.code)+(important?' '+node.code:'');
  const size=important?13:12;
  ctx.font=(important?'650 ':'500 ')+size+'px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const width=ctx.measureText(title).width;
  const margin=edges.length>300&&k<6?22:9;
  // During a pan keep each label on the same side of its airport.
  const positions=[[px+8,py-4],[px-8-width,py-4],[px-width/2,py+16],[px-width/2,py-16]];
  const pinned=anchor?.moved&&node.labelSide!=null;
  for(const side of pinned?[node.labelSide]:positions.keys()){
   const [ax,ay]=positions[side];
   if(ax<3||ax+width>w-4||ay<10||ay>h-14)continue;
   if(labelBoxes.some(([l,t,r,b])=>ax+width+margin>l&&ax-margin<r&&ay+14>t&&ay-14<b))continue;
   node.labelSide=side;
   ctx.lineWidth=3.5;ctx.lineJoin='round';ctx.textBaseline='middle';ctx.strokeStyle='#fffffff5';
   ctx.strokeText(title,ax,ay);ctx.fillStyle=important?'#004963':'#263e50';ctx.fillText(title,ax,ay);
   labelBoxes.push([ax,ay-8,ax+width,ay+8]);return;
  }
 }
 function paint(){
  background();dots=[];lines=[];
  const top=[];
  for(const e of edges){
   const mid=(e.arc[0][0]+e.arc.at(-1)[0])/2;
   const offset=wrap(mid,x)-mid;
   const base=e.arc.map(([a,b])=>[(a+offset-x)*k+w/2,(b-y)*k+h/2]);
   for(const shift of [0,-360*k,360*k]){
    if(base.every(([a])=>a+shift<0)||base.every(([a])=>a+shift>w)||
       base.every(([,b])=>b<0)||base.every(([,b])=>b>h))continue;
    const item={e,points:shift?base.map(([a,b])=>[a+shift,b]):base};
    lines.push(item);
    if(over&&litLine(e))top.push(item);else linkLine(item);
   }
  }
  for(const item of top)linkLine(item);
  for(const node of nodes){
   const [px,py]=near(...node.pt);
   if(px<0||px>w||py<0||py>h)continue;
   const item={node,px,py};dots.push(item);marker(item,false);
  }
  const watched=dots.filter(t=>over===t.node.code||focus===t.node.code);
  for(const item of watched)marker(item,true);
  labelBoxes=reserved.slice();
  for(const item of [...watched,...dots.slice().reverse().filter(t=>!watched.includes(t))])label(item);
  // Nearby city names give short inland sectors context. They are not active airport pins.
  if(edges.length<12&&k>22){
   ctx.font='12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';ctx.fillStyle='#728697';
   const drawn=new Set(nodes.map(n=>station(n.code)));
   for(const [code,lon,lat] of nearby){
    const [a,b]=near(lon,lat),title=station(code);
    if(drawn.has(title)||a<20||b<20||a>w-40||b>h-28)continue;
    const width=ctx.measureText(title).width;
    if(labelBoxes.some(([l,t,r,s])=>a+width+25>l&&a-25<r&&b+19>t&&b-19<s))continue;
    if(lines.some(({points})=>points.some((p,i)=>i&&distance2(a+width/2,b,points[i-1],p)<(width/2+15)**2)))continue;
    ctx.fillText(title,a,b);labelBoxes.push([a,b-9,a+width,b+9]);drawn.add(title);
   }
  }
  $('mapZoomOut').disabled=k<=w/365+.001;
  $('mapZoomIn').disabled=k>=170;
 }
 function target(px,py,radius){
  let best=radius*radius,o=null;
  for(const d of dots){
   const score=(px-d.px)**2+(py-d.py)**2;
   if(score<=best){o=d.node;best=score}
  }
  if(o)return o;
  best=(radius*.55)**2;
  for(const {points,e} of lines)for(let i=1;i<points.length;i++){
   const d=distance2(px,py,points[i-1],points[i]);
   if(d<=best){best=d;o=e}
  }
  return o;
 }
 function highlight(id){
  if(id!==over){over=id;requestDraw()}
 }
 function hover(o,px,py){
  const tip=$('mapTip');
  canvas.style.cursor=o?'pointer':'grab';
  highlight(o?.code||o?.key||'');
  tip.hidden=!o;
  if(!o)return;
  tip.innerHTML=o.code?'<b>'+esc(station(o.code))+' · '+o.code+'</b><small>'+mapCount(o.n,'条航线','route')+'</small>':
    '<b>'+esc(station(o.legs[0].from))+(o.legs.some(l=>l.from!==o.legs[0].from)?' ↔ ':' → ')+esc(station(o.legs[0].to))+'</b><small>'+mapCount(o.legs.length,'个班号','flight number')+' · '+tr('点击查看此段','Click to view leg')+'</small>';
  tip.style.left=clamp(px+12,6,w-tip.offsetWidth-6)+'px';
  tip.style.top=clamp(py-tip.offsetHeight-10,5,h-tip.offsetHeight-5)+'px';
 }
 function move(dx,dy){manualView=true;x=wrap(x-dx/k,115);y=clamp(y-dy/k,-163,150);requestDraw()}
 function zoom(r,px=w/2,py=h/2){
  const next=clamp(k*r,w/365,170);
  x+=(px-w/2)*(1/k-1/next);y+=(py-h/2)*(1/k-1/next);k=next;move(0,0);
 }
 const pointers=new Map();
 const coords=e=>{const b=canvas.getBoundingClientRect();return [e.clientX-b.left,e.clientY-b.top]};
 function gesture(){
  const [p,q]=pointers.values();
  return q?[(p[0]+q[0])/2,(p[1]+q[1])/2,Math.hypot(p[0]-q[0],p[1]-q[1])]:[...p,0];
 }
 canvas.onpointerdown=e=>{
  if(e.button!==0)return;
  canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,coords(e));
  anchor={start:coords(e),last:gesture(),moved:pointers.size>1};hover(null);canvas.style.cursor='grabbing';
 };
 canvas.onpointermove=e=>{
  const p=coords(e);
  if(!pointers.has(e.pointerId)){if(!anchor&&e.pointerType!=='touch')hover(target(...p,9),...p);return}
  pointers.set(e.pointerId,p);
  const [a,b,len]=gesture(),[l,t,dist]=anchor.last;
  if(Math.hypot(a-anchor.start[0],b-anchor.start[1])>4)anchor.moved=true;
  if(anchor.moved){move(a-l,b-t);if(dist&&len)zoom(len/dist,a,b)}
  anchor.last=[a,b,len];
 };
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
  if(!pointers.delete(e.pointerId))return;
  if(pointers.size){anchor.moved=true;anchor.last=gesture();return}
  const tap=!anchor.moved&&e.type==='pointerup';anchor=null;hover(null);if(!tap)requestDraw();
  if(tap){const hit=target(...coords(e),e.pointerType==='touch'?15:9);if(hit)choose(hit.code||hit.key,false,!hit.code)}
 };
 canvas.onpointerleave=()=>{if(!anchor)hover(null)};
 canvas.addEventListener('wheel',e=>{
  e.preventDefault();hover(null);zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-160,160)*.0038),...coords(e));
 },{passive:false});
 canvas.onkeydown=e=>{
  const commands={ArrowLeft:()=>move(60,0),ArrowRight:()=>move(-60,0),ArrowUp:()=>move(0,60),ArrowDown:()=>move(0,-60),
   '+':()=>zoom(1.5),'=':()=>zoom(1.5),'-':()=>zoom(1/1.5),'0':fit};
  if(Object.hasOwn(commands,e.key)){e.preventDefault();commands[e.key]()}
 };
 $('mapZoomIn').onclick=()=>zoom(1.55);$('mapZoomOut').onclick=()=>zoom(1/1.55);$('mapFit').onclick=fit;
 new ResizeObserver(()=>{if(surface.clientWidth&&(surface.clientWidth!==w||surface.clientHeight!==h))fit(true)}).observe(surface);
 return {set,highlight,fit};
}

// The side panel is also a fully keyboard-accessible alternative to pointer selection.
function createRouteMap({geo,calendar,state,station,citySearch,airportName,iso,sector,timesFor,openFlight,closePop}){
 const root=$('atlas'),heading=$('mapHeading'),list=$('mapRows'),search=$('mapSearch');
 const baseSet=new Set(geo.bases);
 const lookup=$('mapLookup'),clear=$('mapClear');
 const savedSearch=new Map();
 const searchLevel=()=>airport+'|'+other;
 let active=location.hash==='#map',painter,filtered=[],graph,centres,shown=60;
 let airport='',other='',routeId='',segment='',visibleRoutes,lines,filterKey='',lastDrawn=null;
 function points(){
  const locations={...geo.coordinates};
  for(const [a,coords] of Object.entries(geo.sites)){
   const since=calendar.sites.filter(([code])=>code===a).map(s=>s[1]).sort()[1];
   const modern=state.date!==null&&iso(state.date)>=since;
   locations[a]=coords.slice(modern?2:0,modern?4:2);
  }
  return locations;
 }
 const name=c=>airportName(c,state.date);
 const label=c=>'<span class="mapPlace">'+esc(station(c))+' <span class="mapCode">'+c+'</span></span>';
 const viaText=stops=>tr('经停 ','Via ')+stops.map(label).join(tr('、',', '));
 const firstFlight=route=>route.flights.find(r=>r.from===airport)||route.flights[0];
 const arrow=flights=>flights.some(r=>r.from!==flights[0].from)?' ↔ ':' → ';
 function drawPanel(){
  const route=graph.routes.get(routeId),edge=lines.get(segment),node=graph.nodes.get(airport);
  const parent=edge&&route?tr('全程','full route'):route&&other?tr('匹配航线','matching routes'):
   (route||edge||other)&&airport?esc(station(airport)):tr('全部机场','all airports');
  const back=edge||route||airport?'<button class="mapBack" id="mapBack">'+icon('prev')+tr('返回','Back to ')+parent+'</button>':'';
  const clock=state.zone==='local'?tr('当地时间','Local time'):tr('北京时间','Beijing time');
  let title,sub,buttons='';
  if(edge){
   const first=edge.legs.find(l=>l.from===airport)||edge.legs[0];
   title=label(first.from)+arrow(edge.legs)+label(first.to);
   sub=tr('所选航段','Selected leg')+' · '+mapCount(edge.legs.length,'个班号','flight number')+' · '+clock;
  }else if(route){
   const first=firstFlight(route);
   title=label(first.from)+arrow(route.flights)+label(first.to);
   sub=(first.stops.length?viaText(first.stops)+'<br>':'')+mapCount(route.flights.length,'个班号','flight number')+' · '+clock;
   if(first.stops.length){
    buttons='<div class="mapSegments">'+first.path.slice(1).map((to,i)=>{
     const from=first.path[i],key=[from,to].sort().join('-');
     return '<button data-leg="'+key+'">'+from+arrow(route.flights)+to+'</button>';
    }).join('')+'</div>';
   }
  }else if(node){
   title=label(airport);
   const detail=other?tr('途经或到达 ','To or via ')+label(other):name(airport)!==station(airport)?esc(name(airport)):'';
   sub=(detail?detail+' · ':'')+mapCount(visibleRoutes.size,'条航线','route',true);
  }else{
   title=tr('航线网络','Route network');
   sub=mapCount(graph.nodes.size,'个机场','airport',true)+' · '+mapCount(graph.routes.size,'条航线','route',true)+
    tr('（往返合并）',' (two-way)');
  }
  heading.innerHTML=back+'<h3>'+title+'</h3><p>'+sub+'</p>'+buttons;
  lookup.hidden=!!(edge||route);
  const stopsLabel=tr('搜索通航机场或经停站','Find destinations or stops');
  search.placeholder=node?stopsLabel:tr('搜索机场、三字码或四字码','Airport name or code');
  search.setAttribute('aria-label',node?stopsLabel:tr('搜索图中机场','Search airports on the map'));
  $('mapPeriod').textContent=countPeriod(state)+tr('出发班次 ↓',' departures ↓');
  const saved=!lookup.hidden&&savedSearch.get(searchLevel());
  search.value=saved?.query||'';shown=saved?.shown||60;
  drawItems();list.scrollTop=saved?.top||0;
 }
 function flightButton({r,seq}){
  const view=segment?sector(r,seq):r;
  const variant=segment?view.variants[r.variants.indexOf(r.variant)]:r.variant;
  const times=timesFor(variant,state.zone);
  const via=view.stops.map((c,i)=>'<small>'+esc(station(c))+' '+fmtTime(times[2*i+1])+tr(' 到达 · ',' arr · ')+fmtTime(times[2*i+2])+tr(' 起飞',' dep')+'</small>'+clockRef(variant,state.zone,2*i+1,2*i+2,true)).join('');
  const days=view.weekdays;
  const period=state.date==null?(days.length===7?tr('每日','Daily'):tr('周','')+days.map(w=>dayNames[w]).join(tr('、',', '))):iso(state.date+r.variant[3]-variant[3]);
  return '<button data-map-flight="'+esc(r.flight)+'" data-map-segment="'+(r.segment??'')+'"><span class="mapFlight"><span><b>'+esc(r.flight)+'</b>'+
    '<strong>'+fmtTime(times[0])+' – '+fmtTime(times.at(-1))+'</strong></span>'+clockRef(variant,state.zone,0,-1)+
    '<small>'+view.path.join(' → ')+' · '+esc(model(r.ac))+'</small>'+via+
    '<small>'+period+' · '+scopeLabel(r)+(segment?tr(' · 查看全程',' · View full route'):'')+'</small></span>'+icon('next')+'</button>';
 }
 function routeItem(route){
  const first=firstFlight(route),mid=first.stops.includes(airport);
  const code=first.from===airport?first.to:first.from;
  const title=mid?label(first.from)+arrow(route.flights)+label(first.to):label(code);
  const via=first.stops.length?'<small>'+viaText(first.stops)+'</small>':'';
  return {id:route.key,code,title:title+via,count:route.departures.get(airport)||0,incoming:route.arrivals.get(airport)||0};
 }
 function drawItems(){
  const route=graph.routes.get(routeId),edge=lines.get(segment);
  if(edge||route){
   const rows=edge?[...edge.legs]:route.flights.map(r=>({r,from:r.from,to:r.to,seq:0}));
   list.innerHTML=rows.sort((a,b)=>Number(b.from===airport)-Number(a.from===airport)||a.from.localeCompare(b.from)||a.r.times[a.seq*2].localeCompare(b.r.times[b.seq*2])).map(flightButton).join('');
   return;
  }
  const q=terms(search.value);
  const items=airport?[...visibleRoutes.values()].filter(r=>allows(q,clean(r.path.filter(c=>c!==airport).map(citySearch).join(' ')))).map(routeItem):
   [...graph.nodes.values()].filter(n=>allows(q,clean(citySearch(n.code)))).map(n=>({id:n.code,code:n.code,title:label(n.code),count:n.outbound,incoming:n.inbound}));
  // An exact airport code should win over a partial match on a longer alias.
  const exact=q.length===1?q[0].toUpperCase():'';
  const priority=item=>!airport&&exact&&(item.code===exact||calendar.icao?.[item.code]===exact)?1:0;
  items.sort((a,b)=>priority(b)-priority(a)||b.count-a.count||b.incoming-a.incoming||a.code.localeCompare(b.code));
  clear.hidden=!search.value;
  $('mapMatches').textContent=q.length?tr('匹配 ','')+(airport?mapCount(items.length,'条航线','route'):mapCount(items.length,'个机场','airport')):
   airport?tr('通航机场','Destinations'):tr('全部机场','All airports');
  list.innerHTML=items.slice(0,shown).map(({code,id,title,count,incoming})=>
   '<button data-map-key="'+id+'"><span class="mapDot '+(baseSet.has(code)?'base':'')+'"></span>'+
   '<span class="mapRoute">'+title+'</span><span class="mapMetric">'+
   (!count&&incoming?mapCount(incoming,'班到达','arrival',true):mapCount(count,'班出发','departure',true))+'</span>'+icon('next')+'</button>'
  ).join('')+(items.length>shown?'<button class="mapMore">'+tr('展开更多（剩余 ','Show more (')+(items.length-shown)+tr(' 项）',' remaining)')+'</button>':'')||
    '<p>'+tr('未找到匹配的'+(airport?'航线':'机场')+'，请核对名称或机场代码，或清空搜索查看全部。',
     'No matching '+(airport?'routes':'airports')+'. Check the name or code, or clear the search.')+'</p>';
 }
 function display(keyboard=false){
  visibleRoutes=airport?graph.nodes.get(airport).links:graph.routes;
  if(other){
   const matches=new Map([...visibleRoutes].filter(([,r])=>r.path.includes(other)));
   if(matches.size)visibleRoutes=matches;else other='';
  }
  if(!visibleRoutes.has(routeId))routeId='';
  lines=routeSegments(routeId?[visibleRoutes.get(routeId)]:visibleRoutes.values());
  if(!lines.has(segment))segment='';
  const edges=segment?[lines.get(segment)]:[...lines.values()];
  const codes=new Set(edges.flatMap(e=>[e.a,e.b]));
  drawPanel();
  if(!painter)painter=mapPainter(geo,station,choose);
  painter.set({nodes:[...codes].map(c=>graph.nodes.get(c)),edges},centres,airport);
  if(keyboard)(lookup.hidden?$('mapBack'):search).focus({preventScroll:true});
 }
 function choose(id,keyboard=false,isLine=false){
  if(!lookup.hidden)savedSearch.set(searchLevel(),{query:search.value,top:list.scrollTop,shown});
  if(isLine){
   segment=id;
  }else if(graph.nodes.has(id)){
   if(airport&&airport!==id&&!routeId&&!segment){
    const matches=[...visibleRoutes.values()].filter(r=>r.path.includes(id));
    if(matches.length===1)routeId=matches[0].key;else other=id;
   }else{airport=id;other=routeId=segment=''}
  }else if(graph.routes.has(id)){routeId=id;segment=''}
  display(keyboard);
 }
 function back(keyboard=false){
  if(!lookup.hidden)savedSearch.delete(searchLevel());
  if(segment)segment='';
  else if(routeId)routeId='';
  else if(other)other='';
  else airport='';
  display(keyboard);
 }
 function expanded(value){
  root.classList.toggle('expanded',value);
  const b=$('mapExpand');
  b.title=value?tr('退出全屏','Exit full screen'):tr('全屏查看','Full screen');
  b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',value);
  b.innerHTML=icon(value?'close':'expand');
 }
 function update(rows){
  filtered=rows;
  $('mapMode').setAttribute('aria-pressed',active);
  $('listMode').setAttribute('aria-pressed',!active);
  $('flightList').hidden=active;
  $('mobileSort').hidden=active;
  $('pager').hidden=active||rows.length<=25;
  root.hidden=!active||!rows.length;
  if(root.hidden){if(root.classList.contains('expanded'))expanded(false);return}
  if(lastDrawn===rows)return;
  lastDrawn=rows;
  const key=[state.from,state.to,state.query,state.base,state.scope].join('|');
  if(filterKey!==key){airport=other=routeId=segment='';savedSearch.clear()}
  filterKey=key;
  graph=routeNetwork(rows);centres=points();
  if(!graph.nodes.has(airport))airport=other='';
  if(graph.routes.size===1&&!airport&&!segment)routeId=graph.routes.keys().next().value;
  display();
 }
 function toggle(value,changeHash=true){
  closePop();active=value;
  if(changeHash){
   try{history.replaceState(null,'',value?'#map':location.href.split('#')[0])}catch(_){}
  }
  update(filtered);
  if(active&&painter)requestAnimationFrame(()=>painter.fit());
 }
 $('listMode').onclick=()=>toggle(false);
 $('mapMode').onclick=()=>toggle(true);
 window.addEventListener('hashchange',()=>toggle(location.hash==='#map',false));
 $('mapExpand').onclick=()=>expanded(!root.classList.contains('expanded'));
 function filterPanel(){
  savedSearch.set(searchLevel(),{query:search.value});
  shown=60;drawItems();list.scrollTop=0;painter.highlight('');
 }
 function clearSearch(){search.value='';filterPanel();search.focus({preventScroll:true})}
 clear.onclick=clearSearch;
 search.oninput=filterPanel;
 root.addEventListener('keydown',e=>{
  if(!root.classList.contains('expanded')||e.isComposing)return;
  if(e.key==='/'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.target!==search){
   e.preventDefault();e.stopPropagation();
   if(!lookup.hidden){search.focus();search.select()}
  }
  if(e.key!=='Tab')return;
  const first=$('routeCanvas');
  const last=list.querySelector('button:last-child')||clear;
  if(e.shiftKey&&e.target===first){e.preventDefault();last.focus()}
  if(!e.shiftKey&&e.target===last){e.preventDefault();first.focus()}
 });
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||root.hidden||$('drawer').open||e.defaultPrevented||e.isComposing)return;
  if(search.value&&$('airportsPanel').contains(e.target)){e.preventDefault();clearSearch();return}
  if(root.classList.contains('expanded')){expanded(false);$('mapExpand').focus({preventScroll:true});return}
  if(root.contains(e.target)&&(airport||routeId||segment))back(true);
 });
 search.onkeydown=e=>{
  if(e.isComposing)return;
  const first=list.querySelector('button');
  if(e.key==='Enter'&&first){e.preventDefault();first.click()}
  if(e.key==='ArrowDown'&&first){e.preventDefault();first.focus()}
 };
 list.onkeydown=e=>{
  const item=e.target.closest('button');
  if(!item||!['ArrowUp','ArrowDown'].includes(e.key))return;
  const next=e.key==='ArrowDown'?item.nextElementSibling:item.previousElementSibling||(!lookup.hidden?search:$('mapBack'));
  if(next){e.preventDefault();next.focus()}
 };
 heading.onclick=e=>{
  const leg=e.target.closest('[data-leg]');
  if(leg)choose(leg.dataset.leg,e.detail===0,true);
  else if(e.target.closest('#mapBack'))back(e.detail===0);
 };
 list.onclick=e=>{
  const el=e.target.closest('button');
  if(!el)return;
  if(el.classList.contains('mapMore')){
   const n=shown;shown+=60;drawItems();list.children[n]?.focus({preventScroll:true});
  }else if(el.dataset.mapFlight){
   openFlight(filtered.find(r=>r.flight===el.dataset.mapFlight&&String(r.segment??'')===el.dataset.mapSegment));
  }else choose(el.dataset.mapKey,e.detail===0);
 };
 for(const type of ['pointerover','focusin'])list.addEventListener(type,e=>{
  const el=e.target.closest('[data-map-key]');painter.highlight(el?.dataset.mapKey||'');
 });
 list.onpointerleave=list.onfocusout=()=>painter?.highlight('');
 return {update,reset(){
  if(root.classList.contains('expanded'))expanded(false);
  airport=other=routeId=segment='';savedSearch.clear();lastDrawn=null;
 }};
}
