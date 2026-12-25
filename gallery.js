/* Standalone gallery.  All dimensions are in CSS pixels; turns wrap at 1. */
(() => {
'use strict';
const $ = s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v)), mod=(v,n)=>((v%n)+n)%n;
const diff=(a,b,n=1)=>mod(a-b+n/2,n)-n/2, mix=(a,b,t)=>a+(b-a)*t;
const clock=s=>`${String(Math.floor(s/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}`;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const stage=$('#stage'),canvas=$('#wall'),ctx=canvas.getContext('2d'),feature=$('#feature');
const screen=$('#screening'),about=$('#about'),player=$('#player'),frame=$('.player-frame');
const data=window.FILMS.map((f,id)=>{const [w,h]=f.format.split(':').map(Number);return {...f,demo:/^\d{2}$/.test(f.num),num:String(id+1).padStart(2,'0'),id,ratio:w/h,img:new Image(),poster:`covers/${f.cover??f.num}.${f.webp?'webp':'jpg'}`,loop:`loops/${f.num}.mp4`,file:`films/${f.num}.mp4`}});
const N=data.length,site=window.SITE;
const hint=$('#gridHint');
hint.textContent=(site?.gridHint??hint.textContent).trim();
hint.hidden=!N||!hint.textContent;
hint.onclick=()=>{changeView('grid');$('#gridMode').focus({preventScroll:true})};
const credit=$('#ringCredit');
credit.textContent=(site?.ringCredit??credit.textContent).trim();
$('#gallery').classList.toggle('hasCredit',!!credit.textContent);
if(site){
 document.title=site.title;$('.brand span').textContent=site.brand;$('.brand').setAttribute('aria-label',site.brand+' · 返回起始画面');
 $('#about-title').textContent=site.name;$('.occupation').textContent=site.job;$('.intro').textContent=site.intro;
 $$('.brand img,.about-top img').forEach(img=>img.src=site.logo);$('link[rel=icon]').href=site.logo;$('link[rel=icon]').removeAttribute('type');
 if(site.contact){const p=document.createElement('p');p.className='intro';p.textContent=site.contact;$('.intro').after(p)}
}
const demos=data.filter(m=>m.demo).length;
$('.notice').textContent=demos?`含 ${demos} 部 Mixkit 演示素材，非本人作品。`:'';
$('.endCount').textContent=String(N).padStart(2,'0');$('#ruler').setAttribute('aria-valuemax',N);
if(!N){$('#stage').textContent='暂时没有作品';$('#stage').style.cssText='display:grid;place-items:center';$('#deck').hidden=true;$('.modes').hidden=true;$('#aboutBtn').onclick=()=>about.showModal();$('#about .dismiss').onclick=()=>about.close();return}
const rows=Array.from({length:3},(_,i)=>N<3?data.map((m,j)=>i===0?m:{...data[(i+j)%N]}):data.slice(Math.ceil(i*N/3),Math.ceil((i+1)*N/3)));
let W,H,D,F,halfAngle,unit,gap,curve,center,nominal,cy=0,cx=0,zoom=1,view='ring',focus=0,hover=-1;
let tween=null,pieces=[],raf=0,dirty=true,auto=!reduced,nextAuto=performance.now()+12500,focusTile=null;
let gridFilter='全部',gridCols=0,gridVideo=null,hoverUntil=0,gridHover=null,playingId=0,origin=null,closing=false;
let scrolling=false,wheelTimer=0,activeDialog=null;
const pointers=new Map();let gesture=null,dragged=false,trackingRuler=false;
const preview=document.createElement('video');preview.muted=true;preview.defaultMuted=true;preview.loop=true;preview.playsInline=true;preview.setAttribute('playsinline','');preview.preload='none';
let previewId=-1,previewReady=false,previewTimer=0,wanted=-1,lastTime=-1,videoDirty=false;
// Load the central cover first, then just the panels currently on the cylinder.
const saveData=!!navigator.connection?.saveData;
function loadPoster(m,priority){
  if(m.img.src)return;
  m.img.decoding='async';m.img.fetchPriority=priority;
  m.img.onload=m.img.onerror=()=>{
    if(view==='ring'&&pieces.some(p=>p.m===m||p.m.img===m.img))invalidate();
  };
  m.img.src=m.poster;
}
function visiblePosters(near){
  loadPoster(near.m,'high');
  if(tween)loadPoster(data[tween.id],'high');
  const pending=pieces.filter(p=>!p.m.img.src&&p.right>0&&p.left<W);
  if(!pending.length)return;
  const distance=p=>Math.abs(p.x)/W+Math.abs(p.v)*.35;
  pending.sort((a,b)=>distance(a)-distance(b));
  for(const p of pending)loadPoster(p.m,Math.abs(p.v)<.5?'auto':'low');
}
function invalidate(){dirty=true;if(!raf&&view==='ring'&&!document.hidden)raf=requestAnimationFrame(tick)}
function videoFrame(){videoDirty=true;if(!raf&&view==='ring'&&!activeDialog&&!document.hidden)raf=requestAnimationFrame(tick);if(preview.requestVideoFrameCallback)preview.requestVideoFrameCallback(videoFrame)}
if(preview.requestVideoFrameCallback)preview.requestVideoFrameCallback(videoFrame);else preview.addEventListener('timeupdate',videoFrame);
preview.addEventListener('playing',()=>{previewReady=true;invalidate()});
function stopPreview(){clearTimeout(previewTimer);preview.pause();previewId=wanted=-1;previewReady=false}
function wantPreview(id){
  if(reduced||saveData||activeDialog||document.hidden||view!=='ring')id=-1;
  if(wanted===id)return;
  stopPreview();wanted=id;dirty=true;
  if(id<0)return;
  previewTimer=setTimeout(()=>{if(id!==wanted)return;previewId=id;const url=data[id].loop;
    if(preview.getAttribute('src')!==url)preview.src=url;
    preview.play().catch(()=>{});
  },hover>=0?130:mobileTitles?320:220);
}
// Each ring is packed by the true aspect ratios, not by a rectangular grid.
let mobileTitles=false;
function measure(){
  W=stage.clientWidth||innerWidth;H=stage.clientHeight||innerHeight;
  D=Math.min(devicePixelRatio||1,2,Math.sqrt(4600000/(W*H)));
  canvas.width=Math.round(W*D);canvas.height=Math.round(H*D);ctx.setTransform(D,0,0,D,0,0);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='low';
  const aspect=W/H,phone=aspect<.85,wide=aspect>2.02;
  // A longer focal length softens edge stretching only on phone-sized screens.
  const mobilePortrait=phone&&W<=600;
  const mobileLandscape=W>H&&H<=500&&W<=1000&&matchMedia('(pointer: coarse)').matches;
  mobileTitles=mobilePortrait||mobileLandscape;
  const focalRatio=mobilePortrait?1.12:mobileLandscape?.9:phone?.715:wide?.66:.56;
  F=W*focalRatio;halfAngle=Math.atan((W/2+2)/F);
  const css=getComputedStyle(document.documentElement);
  const insetTop=parseFloat(css.getPropertyValue('--safe-t'))||0,insetBottom=parseFloat(css.getPropertyValue('--safe-b'))||0;
  const availableH=H-insetTop-insetBottom;
  center=insetTop+availableH/2;gap=clamp((phone?W:H)*.012,5,14);
  unit=phone?Math.min(availableH*.212,W*.468):availableH*(H<530?.194:wide?.192:.209);
  curve=phone?clamp((.398*W/unit-1)/1.732,-.096,.12):.157;
  nominal=unit*(1+curve*1.732)*zoom;
  for(let r=0;r<3;r++){
    const row=rows[r],total=row.reduce((s,m)=>s+m.ratio,0),phase=(W/H<.7?[0,.048,-.043]:[0,.031,-.027])[r];
    row.total=total;let start=-row[0].ratio/2;
    row.forEach(m=>{m.x=start/total+phase;m.u=m.x+m.ratio/(2*total);m.row=r;start+=m.ratio});
  }
  invalidate();
}
function heightAt(u){return unit*zoom*(u+curve*Math.sin(u*2*Math.PI/3))}
function side(x){return Math.sqrt(1+((x-W/2)/F)**2)}
function proj(x){return W/2+F*Math.tan(x/F)}
function locate(){
  const list=[],ang=F*halfAngle;
  for(let off=Math.ceil(cy-2);off<=Math.floor(cy+2);off++){
    const v=off-cy;if(Math.abs(v)>1.998)continue;
    const row=rows[mod(off,3)],gt=heightAt(v-.5),gb=heightAt(v+.5),gh=gb-gt;
    const g=gap*Math.min(1,zoom),top=gt+g/2,btm=gb-g/2,turn=gh*row.total;
    row.turn=turn;
    const visTop=Math.max(top,-1.5*unit*zoom+g/2),visBot=Math.min(btm,1.5*unit*zoom-g/2);
    if(visBot<=visTop+1)continue;
    for(const m of row){
      const width=gh*m.ratio-g,base=diff(m.u,cx)*turn;
      for(let x=base-Math.floor((base+ang+width/2)/turn)*turn;x-width/2<ang;x+=turn){
        const a=x-width/2,b=x+width/2;
        if(b < -ang || a>ang)continue;
        const left=proj(Math.max(-ang-20,a)),right=proj(Math.min(ang+20,b));
        const mid=proj(clamp(x,-ang,ang));
        list.push({m,x,off,v,width,top,btm,visTop,visBot,mid,left,right,turn,a,b});
      }
    }
  }
  return list;
}
function nearest(list){let best=Infinity,tile;for(const p of list){let d=(p.x/Math.max(1,p.turn))**2+p.v*p.v;if(d<best){best=d;tile=p}}return tile}
function bounds(p){const h=side(p.mid);return {left:p.left,top:center+p.visTop*h,width:p.right-p.left,height:(p.visBot-p.visTop)*h}}
// Rounded clips follow the upper and lower arcs exactly, including at the edges.
function clipPanel(p){
  const {left:l,right:r,visTop:t,visBot:b}=p,rad=Math.min(W<620?3.5:5,(b-t)*.42,(r-l)*.35);
  const y=(x,d)=>center+d*side(x);
  ctx.beginPath();ctx.moveTo(l,y(l,t)+rad);ctx.quadraticCurveTo(l,y(l,t),l+rad,y(l+rad,t));
  for(let z=l+rad+14;z<r-rad;z+=14)ctx.lineTo(z,y(z,t));
  ctx.lineTo(r-rad,y(r-rad,t));ctx.quadraticCurveTo(r,y(r,t),r,y(r,t)+rad);
  ctx.lineTo(r,y(r,b)-rad);ctx.quadraticCurveTo(r,y(r,b),r-rad,y(r-rad,b));
  for(let z=r-rad-14;z>l+rad;z-=14)ctx.lineTo(z,y(z,b));
  ctx.lineTo(l+rad,y(l+rad,b));ctx.quadraticCurveTo(l,y(l,b),l,y(l,b)-rad);ctx.closePath();ctx.clip();
}
// Inverse perspective mapping in thin vertical slices keeps the motion continuous
// across the cylinder.  Canvas also works for videos opened directly from disk.
let mousePoint=null,hoverTile=null;
// Composite the picture and its caption before applying the rounded clip once.
const panel=document.createElement('canvas'),buffer=panel.getContext('2d');
// Render the lower third once in cylinder coordinates, then project it onto the panel.
const titleLayers=Array.from({length:2},()=>({canvas:document.createElement('canvas'),key:'',start:0}));
function paintTitle(p,ctx){
  const active=p===focusTile,layer=titleLayers[active?0:1],label=layer.canvas,ink=label.getContext('2d');
  const l=Math.max(0,p.left),r=Math.min(W,p.right),h=p.visBot-p.visTop;
  if(r-l<24||h<18||!p.m.name.trim())return;
  const arc=x=>F*Math.atan((x-W/2)/F),start=arc(l),w=arc(r)-start;
  const size=mobileTitles?clamp(h*.073,10,12):clamp(h*.096,11,18);
  const pad=Math.min(size*(mobileTitles?.75:.85),w*.09),space=w-2*pad;
  const depth=Math.min(h,mobileTitles?Math.max(size*3.5,h*.26):Math.max(size*4.7,h*.37)),key=[p.m.id,w,h,D,mobileTitles].join(':');
  if(key!==layer.key){
    layer.key=key;layer.start=performance.now();
    label.width=Math.ceil(w*3);label.height=Math.ceil(depth*3);ink.setTransform(label.width/w,0,0,label.height/depth,0,0);
    const shade=ink.createLinearGradient(0,0,0,depth);
    shade.addColorStop(0,'rgba(0,0,0,0)');shade.addColorStop(.48,'rgba(0,0,0,.23)');shade.addColorStop(1,'rgba(0,0,0,.74)');
    ink.fillStyle=shade;ink.fillRect(0,0,w,depth);
    ink.font='500 '+size+'px "Segoe UI", "Microsoft YaHei", sans-serif';ink.fillStyle='#fff';ink.textBaseline='middle';
    const title=p.m.name.trim();
    if(mobileTitles){
      // Fit the actual glyphs, keeping a readable minimum on narrow portrait clips.
      const fitted=clamp(size*space/Math.max(1,ink.measureText(title).width),9,size);
      ink.font='500 '+fitted+'px "Segoe UI", "Microsoft YaHei", sans-serif';
    }
    const chars=Array.from(title),lines=[],limit=!mobileTitles&&h>size*3.5?2:1;
    while(chars.length&&lines.length<limit){
      let line=chars.shift();while(chars.length&&ink.measureText(line+chars[0]).width<=space)line+=chars.shift();
      if(chars.length&&lines.length===limit-1){let a=Array.from(line);while(a.length&&ink.measureText(a.join('')+'…').width>space)a.pop();line=a.join('')+'…'}
      lines.push(line.trim());
    }
    lines.forEach((line,i)=>ink.fillText(line,pad,depth-Math.min(h*.48,size*1.35)-(lines.length-1-i)*size*1.34,space));
  }
  const t=active||reduced?1:clamp((performance.now()-layer.start)/170,0,1);
  ctx.globalAlpha=1-(1-t)**3;
  // Extend beyond the clip on all three edges. Sample the outermost texels
  // instead of letting out-of-range source rectangles cut the mask short.
  for(let i=Math.floor(l*D)-2;i<Math.ceil(r*D)+2;i++){
    const x=i/D,k=side(x+.5/D),u=clamp((arc(x)-start)*label.width/w,0,label.width-1);
    const v=clamp((arc(x+1/D)-start)*label.width/w,u+.01,label.width);
    ctx.drawImage(label,u,0,v-u,label.height,x,center+(p.visBot-depth)*k,1/D,depth*k+2);
  }
  if(t<1)dirty=true;
}
function paint(p){
  ctx.save();clipPanel(p);
  if(p===focusTile||p===hoverTile){
    const x=Math.floor(Math.max(0,p.left)*D)-2,right=Math.ceil(Math.min(W,p.right)*D)+2;
    const k=Math.max(side(p.left),side(p.right));
    const y=Math.floor(Math.max(0,center+Math.min(p.visTop,p.visTop*k))*D)-2;
    const bottom=Math.ceil(Math.min(H,center+Math.max(p.visBot,p.visBot*k))*D)+2;
    const w=right-x,h=bottom-y;
    if(w>0&&h>0){
      if(panel.width<w)panel.width=w;
      if(panel.height<h)panel.height=h;
      buffer.setTransform(1,0,0,1,0,0);buffer.clearRect(0,0,w,h);
      buffer.setTransform(D,0,0,D,-x,-y);buffer.globalAlpha=1;
      paintContent(p,buffer);
      ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(panel,0,0,w,h,x,y,w,h);
    }
  }else paintContent(p,ctx);
  ctx.restore();
}
function paintContent(p,ctx){
  const {left,right,m,top,btm,width,a}=p,active=p===focusTile,over=p===hoverTile;
  const moving=m.id===previewId&&previewReady&&preview.readyState>=2;
  const img=moving?preview:m.img,iw=moving?preview.videoWidth:img.naturalWidth,ih=moving?preview.videoHeight:img.naturalHeight;
  if(iw&&ih){
    const step=pointers.size||tween||scrolling?4:(moving?1.8:1)/D,end=Math.min(W,right+1);
    let x=Math.max(0,left-1),u=(F*Math.atan((x-W/2)/F)-a)/width*iw;
    const seam=.7/D;
    while(x<end){
      const x2=Math.min(x+step,end),s=side((x+x2)/2),v=(F*Math.atan((x2-W/2)/F)-a)/width*iw;
      const pad=(v-u)*seam/(x2-x);
      ctx.drawImage(img,Math.max(0,u-pad),0,Math.min(iw,v+pad)-Math.max(0,u-pad),ih,x-seam,center+top*s-1,x2-x+2*seam,(btm-top)*s+2);
      x=x2;u=v;
    }
  }else{ctx.fillStyle='#222224';ctx.fillRect(left,0,right-left,H)}
  const dim=over||active?0:.06+.085*Math.min(1,Math.abs(p.v));
  if(dim){ctx.fillStyle=`rgba(3,4,7,${dim})`;ctx.fillRect(left,0,right-left,H)}
  if(over||active)paintTitle(p,ctx);
  if(!over){const edge=ctx.createLinearGradient(0,0,W,0);edge.addColorStop(0,'#03040655');edge.addColorStop(.15,'#03040610');edge.addColorStop(.33,'#03040600');edge.addColorStop(.67,'#03040600');edge.addColorStop(.85,'#03040610');edge.addColorStop(1,'#03040655');ctx.fillStyle=edge;ctx.fillRect(left,0,right-left,H)}
}
const ticks=data.map(m=>$('#ruler').appendChild(document.createElement('i')));
function setCount(id){
  if(ticks[id].classList.contains('on'))return;
  ticks.forEach((el,i)=>el.classList.toggle('on',i===id));$('#count').textContent=data[id].num;
  $('#ruler').setAttribute('aria-valuenow',id+1);$('#ruler').setAttribute('aria-valuetext',`${id+1}，${data[id].name}`);
}
function draw(){
  dirty=false;stage.style.setProperty("--shade",clamp((zoom-.99)*4.5,0,1));pieces=locate();const near=nearest(pieces);if(!near)return;
  visiblePosters(near);
  const isRest=!tween&&!scrolling&&(!gesture||!dragged);
  focus=near.m.id;focusTile=isRest?near:null;setCount(tween?.id??focus);
  hoverTile=isRest&&mousePoint&&hover>=0?at(mousePoint.x,mousePoint.y):null;
  if(hoverTile)hover=hoverTile.m.id;
  wantPreview(isRest?(hover>=0?hover:focus):-1);
  if(!hoverTile||hoverTile===focusTile)titleLayers[1].key='';
  ctx.clearRect(0,0,W,H);pieces.forEach(paint);
  if(focusTile)feature.setAttribute('aria-label','播放 '+focusTile.m.name);
  $('#scale').textContent=`${Math.round(zoom*100)}%`;$('#smaller').disabled=zoom<=.701;$('#bigger').disabled=zoom>=1.499;
}
function tick(now){
  raf=0;if(view!=='ring'||document.hidden||activeDialog)return;
  if(tween){const a=tween,t=clamp((now-a.time)/a.ms,0,1),k=a.slow?t*t*(3-2*t):1-(1-t)**3.65;
    cx=mix(a.x,a.toX,k);cy=mix(a.y,a.toY,k);zoom=mix(a.z,a.toZ,k);dirty=true;
    if(t>=1){cx=mod(a.toX,1);cy=mod(a.toY,3);zoom=a.toZ;tween=null}
  }
  if(dirty)draw();else if(videoDirty&&previewReady&&lastTime!==preview.currentTime){for(const p of pieces)if(p.m.id===previewId)paint(p);lastTime=preview.currentTime}
  videoDirty=false;
  if(tween||dirty)raf=requestAnimationFrame(tick);
}
function moveTo(id,duration=600,toZ=zoom,slow=false){
  const m=data[mod(id,N)];hover=-1;stage.classList.remove('aim');scrolling=false;clearTimeout(wheelTimer);
  tween={x:cx,y:cy,z:zoom,toX:cx+diff(m.u,cx),toY:cy+diff(m.row,cy,3),toZ,time:performance.now(),ms:reduced?1:duration,slow,id:m.id};
  invalidate();
}
function go(delta){pauseAuto();moveTo((tween?.id??focus)+delta)}
function chooseNear(x=cx,y=cy,ms=460){const r=mod(Math.round(y),3),item=rows[r].reduce((a,b)=>Math.abs(diff(a.u,x))<Math.abs(diff(b.u,x))?a:b);moveTo(item.id,ms)}
function autoState(val){
  auto=val;const el=$('#drift');el.setAttribute('aria-pressed',val);el.title=val?'暂停自动旋转':'开启自动旋转';el.querySelector('use').setAttribute('href',val?'#pause':'#play');
  nextAuto=performance.now()+8500;
}
function pauseAuto(){if(auto)autoState(false)}
$('#drift').onclick=()=>{autoState(!auto);if(auto){moveTo(focus+1,1900,zoom,true);nextAuto=performance.now()+9000}else if(tween?.slow)chooseNear()};
setInterval(()=>{if(auto&&!activeDialog&&!document.hidden&&!tween&&view==='ring'&&!pointers.size&&!trackingRuler&&(hover<0||!hoverTile&&performance.now()>hoverUntil)&&performance.now()>=nextAuto){moveTo(focus+1,2200,zoom,true);nextAuto=performance.now()+9900}},250);
function reset(){changeView('ring');pauseAuto();moveTo(0,700,1)}
$('.brand').onclick=reset;
function zoomTo(z){pauseAuto();moveTo(tween?.id??focus,310,clamp(Math.round(z*100)/100,.7,1.5))}
$('#bigger').onclick=()=>zoomTo((tween?.toZ??zoom)+.1);$('#smaller').onclick=()=>zoomTo((tween?.toZ??zoom)-.1);$('#scale').onclick=()=>zoomTo(1);
function at(x,y){const yy=(y-center)/side(x);return pieces.find(p=>x>=p.left&&x<=p.right&&yy>=p.visTop&&yy<=p.visBot)}
function travel(){return Math.max(1,rows[mod(Math.round(cy),3)].turn||nominal*13)}
function distance(){const [a,b]=pointers.values();return Math.max(10,Math.hypot(a.x-b.x,a.y-b.y))}
function startSingle(p){gesture={sx:p.x,sy:p.y,lx:p.x,ly:p.y,prev:performance.now(),vx:0,vy:0,x:cx,y:cy,turn:travel()}}
stage.addEventListener('pointerdown',e=>{
  if(e.button!==0||activeDialog)return;
  const p={x:e.clientX,y:e.clientY};pointers.set(e.pointerId,p);stage.setPointerCapture(e.pointerId);
  if(pointers.size===1){dragged=false;startSingle(p);if(tween){gesture.frozen=tween.id;tween=null;invalidate()}}
  else if(pointers.size===2){tween=null;dragged=true;gesture={pinch:true,length:distance(),z:zoom};pauseAuto()}
});
stage.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId)){
    if(e.pointerType!=='mouse'||tween)return;
    mousePoint={x:e.clientX,y:e.clientY};const tile=at(mousePoint.x,mousePoint.y),id=tile?.m.id??-1;hoverUntil=performance.now()+7000;if(hover!==id||tile!==hoverTile){hover=id;stage.classList.toggle('aim',id>=0);invalidate()}return;
  }
  const g=gesture;if(!g)return;
  const x=e.clientX,y=e.clientY,now=performance.now();pointers.set(e.pointerId,{x,y});
  if(g.pinch){zoom=clamp(g.z*distance()/g.length,.7,1.5);invalidate();return}
  if(!dragged&&Math.hypot(x-g.sx,y-g.sy)<6)return;
  dragged=true;tween=null;pauseAuto();hover=-1;stage.classList.add('grabbing');
  const dt=Math.max(5,now-g.prev);g.vx=mix(g.vx,(x-g.lx)/dt,.52);g.vy=mix(g.vy,(y-g.ly)/dt,.52);g.prev=now;g.lx=x;g.ly=y;
  cx=g.x-(x-g.sx)/g.turn;cy=g.y-(y-g.sy)/(unit*zoom);invalidate();
});
function release(e){
  if(!pointers.delete(e.pointerId))return;
  if(pointers.size===1){startSingle([...pointers.values()][0]);dragged=true;return}if(pointers.size)return;
  const g=gesture;gesture=null;stage.classList.remove('grabbing');
  if(!dragged&&e.type==='pointerup'){
    const tile=at(e.clientX,e.clientY);if(tile){if(g?.frozen!=null)chooseNear();openFilm(tile.m.id,bounds(tile));return}
  }
  const keep=g&&!g.pinch&&performance.now()-g.prev<95?1:0;
  const dist=clamp((g?.vx||0)*keep*164,-W*.74,W*.74),vertical=clamp((g?.vy||0)*keep*115/(unit*zoom),-.9,.9);
  chooseNear(cx-dist/travel(),cy-vertical,420+Math.min(470,Math.abs(dist)*.65));
}
for(const evt of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(evt,release);
stage.addEventListener('pointerleave',()=>{hover=-1;stage.classList.remove('aim');invalidate()});
stage.addEventListener('wheel',e=>{
  e.preventDefault();if(activeDialog)return;
  pauseAuto();hover=-1;const mul=e.deltaMode===1?16:1;
  if(Math.abs(e.deltaX)>Math.abs(e.deltaY)||e.shiftKey){cx+=(e.deltaX||e.deltaY)*mul/travel()}
  else{zoom=clamp(zoom*Math.exp(-e.deltaY*mul*(e.ctrlKey?.007:.0014)),.7,1.5)}
  tween=null;scrolling=true;invalidate();clearTimeout(wheelTimer);wheelTimer=setTimeout(()=>{scrolling=false;zoom=Math.round(zoom*100)/100;chooseNear(cx,cy,280)},130);
},{passive:false});
feature.onclick=()=>{const p=hoverTile||focusTile;if(p)openFilm(p.m.id,bounds(p))};
const ruler=$('#ruler');function seek(e){const box=ruler.getBoundingClientRect(),id=clamp(Math.floor((e.clientX-box.left)/box.width*N),0,N-1);if(id!==(tween?.id??focus))moveTo(id,440)}
ruler.onpointerdown=e=>{pauseAuto();trackingRuler=true;ruler.setPointerCapture(e.pointerId);seek(e)};ruler.onpointermove=e=>{if(trackingRuler)seek(e)};ruler.onlostpointercapture=()=>{trackingRuler=false};
// Grid mode keeps the original media aspect ratios and scroll position.
const grid=$('#index'),cards=$('#cards'),used=new Set(data.map(m=>m.category)),categories=['全部',...new Set([...(site?.categories||[]).filter(c=>used.has(c)),...used])];
const filtered=()=>gridFilter==='全部'?data:data.filter(m=>m.category===gridFilter).sort((a,b)=>(a.categoryRank??Infinity)-(b.categoryRank??Infinity));
for(const cat of categories){const b=document.createElement('button');b.textContent=cat;b.onclick=()=>{gridFilter=cat;grid.scrollTop=0;buildGrid()};$('#filters').append(b)}
function columns(){return innerWidth<640?2:innerWidth<1030?3:innerWidth<1650?4:5}
function stopGrid(){gridHover=null;if(gridVideo){gridVideo.pause();gridVideo.removeAttribute('src');gridVideo.load();gridVideo.remove();gridVideo=null}}
function onGridHover(m,el){
  if(reduced||saveData||activeDialog)return;stopGrid();gridHover=el;
  setTimeout(()=>{if(gridHover!==el||activeDialog||view!=='grid')return;
    const v=document.createElement('video');gridVideo=v;v.muted=true;v.loop=true;v.playsInline=true;v.src=m.loop;el.append(v);v.onplaying=()=>v.classList.add('ready');v.play().catch(()=>{});
  },210)
}
const gridImages=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries){
    const img=entry.target;
    if(!entry.isIntersecting||!img.isConnected||view!=='grid')continue;
    gridImages.unobserve(img);img.src=img.dataset.src;
  }
},{root:grid,rootMargin:'240px 0px'}):null;
function buildGrid(){
  gridImages?.disconnect();
  stopGrid();const set=filtered();gridCols=columns();$('#index sup').textContent=String(set.length).padStart(2,'0');
  $$('#filters button').forEach(b=>b.setAttribute('aria-pressed',b.textContent===gridFilter));
  cards.replaceChildren();cards.style.setProperty('--columns',gridCols);const heights=[],cols=[];
  for(let i=0;i<gridCols;i++){cols.push(cards.appendChild(document.createElement('div')));heights.push(0)}
  for(const [order,m] of set.entries()){
    const i=heights.indexOf(Math.min(...heights)),b=document.createElement('button');b.className='card';b.dataset.id=m.id;
    b.innerHTML=`<div class="still" style="aspect-ratio:${m.ratio}"><img alt="" decoding="async" data-src="${m.poster}"><span class="playCircle"><svg><use href="#play"/></svg></span><span class="mono duration">${clock(m.duration)}</span></div><div class="cardline"><span class="mono">${String(order+1).padStart(2,'0')}</span><span class="cardName"></span><small></small></div>`;
    const img=b.querySelector('img');
    if(gridImages)gridImages.observe(img);else{img.loading='lazy';img.src=m.poster}
    b.querySelector('.cardName').textContent=m.name;b.querySelector('small').textContent=m.category;
    const still=b.querySelector('.still');b.setAttribute('aria-label',`播放 ${m.name}，${m.duration}秒`);
    b.onclick=()=>openFilm(m.id,still.getBoundingClientRect());b.onpointerenter=e=>{if(e.pointerType==='mouse')onGridHover(m,still)};b.onpointerleave=()=>{if(gridHover===still)stopGrid()};
    heights[i]+=1/m.ratio+.2;cols[i].append(b);
  }
}
function changeView(v){
  if(view===v)return;view=v;const ring=v==='ring';document.body.classList.toggle('grid',!ring);
  $('#ringMode').setAttribute('aria-pressed',ring);$('#gridMode').setAttribute('aria-pressed',!ring);
  $('#gallery').hidden=!ring;grid.hidden=ring;hover=-1;stage.classList.remove('aim');
  if(ring){stopGrid();measure();nextAuto=performance.now()+13000}
  else{stopPreview();if(gridCols!==columns())buildGrid()}
}
$('#ringMode').onclick=()=>changeView('ring');$('#gridMode').onclick=()=>changeView('grid');
// Dialog state is also written to history so Android back and the browser back
// button close the film rather than leaving the gallery.
let pushed=false;
function enter(dialog){
  if(activeDialog)return;activeDialog=dialog;stopPreview();stopGrid();hover=-1;stage.classList.remove('aim');
  pushed=false;try{history.pushState({galleryDialog:dialog.id},'');pushed=true}catch{}
  dialog.showModal();dialog.querySelector('.dismiss').focus({preventScroll:true});
}
function sizePlayer(){
  const m=data[playingId],land=innerHeight<530&&innerWidth>innerHeight;
  const maxW=Math.min(innerWidth*(innerWidth<=550?.95:.87),1440),maxH=Math.max(110,innerHeight-(land?112:innerWidth<=550?182:202));
  const w=Math.min(maxW,maxH*m.ratio),h=w/m.ratio;
  screen.style.setProperty('--frame-width',w+'px');screen.style.setProperty('--frame-height',h+'px');screen.style.setProperty('--player-width',Math.max(w,Math.min(415,maxW))+'px');
}
function playFilm(id){
  const m=data[id];playingId=id;sizePlayer();$('#filmTitle').textContent=m.name;$('#filmInfo').textContent=`${m.category}    /    ${m.format}    /    ${clock(m.duration)}`;
  const playlist=view==='grid'?filtered():data;
  $('#filmNo').textContent=String(playlist.indexOf(m)+1).padStart(2,'0')+'  /  '+playlist.length;$('#error').hidden=true;
  player.pause();player.poster=m.poster;player.src=m.file;player.play().catch(()=>{});
}
function animateFrame(reverse=false){
  if(reduced||!origin||!frame.animate)return null;
  const b=frame.getBoundingClientRect(),s=origin;
  const x=(s.left+s.width/2)-(b.left+b.width/2),y=(s.top+s.height/2)-(b.top+b.height/2);
  const miniature={transform:`translate(${x}px,${y}px) scale(${Math.min(1.2,s.width/b.width)},${Math.min(1.2,s.height/b.height)})`,opacity:.55};
  const natural={transform:'none',opacity:1};
  return frame.animate(reverse?[natural,miniature]:[miniature,natural],{duration:reverse?240:480,easing:reverse?'ease-in-out':'cubic-bezier(.18,.85,.22,1)',fill:'none'});
}
function openFilm(id,rect){
  if(activeDialog)return;origin=rect;enter(screen);playFilm(id);animateFrame();
}
function stepFilm(dir){
  if(closing)return;const list=view==='grid'?filtered():data,idx=list.findIndex(m=>m.id===playingId);
  playFilm(list[mod(idx+dir,list.length)].id);origin=null;
  if(!reduced)frame.animate([{opacity:.35,transform:`translateX(${dir*22}px)`},{opacity:1,transform:'none'}],{duration:300,easing:'ease-out'})
}
player.onerror=()=>{if(activeDialog===screen&&player.hasAttribute('src'))$('#error').hidden=false};
function dismiss(fromBack=false){
  if(!activeDialog||closing)return;closing=true;const dlg=activeDialog;
  if(pushed&&!fromBack&&history.state?.galleryDialog)history.back();pushed=false;
  const finish=()=>{
    if(dlg===screen){player.pause();player.removeAttribute('src');player.removeAttribute('poster');player.load();origin=null}
    dlg.close();activeDialog=null;closing=false;nextAuto=performance.now()+12500;invalidate();
  };
  if(dlg===screen){player.pause();const a=animateFrame(true);if(a){a.onfinish=a.oncancel=finish;return}}
  finish();
}
window.addEventListener('popstate',e=>{
  if(activeDialog){dismiss(true);return}
  if(e.state?.galleryDialog&&!closing){pushed=true;activeDialog=e.state.galleryDialog==='about'?about:screen;stopGrid();stopPreview();activeDialog.showModal();if(activeDialog===screen)playFilm(playingId)}
});
for(const dlg of [about,screen]){
  dlg.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
  dlg.addEventListener('click',e=>{if(e.target===dlg)dismiss()});
  dlg.querySelector('.dismiss').onclick=()=>dismiss();
}
$('#aboutBtn').onclick=()=>enter(about);
for(const d of [-1,1])for(const b of $$(d<0?'.prev':'.next'))b.onclick=()=>activeDialog===screen?stepFilm(d):go(d);
const full=$('#fullscreen'),doc=document.documentElement;
if(!doc.requestFullscreen&&!doc.webkitRequestFullscreen)$('.optics').classList.add('full-off');
full.onclick=async()=>{try{
  if(document.fullscreenElement||document.webkitFullscreenElement){if(document.exitFullscreen)await document.exitFullscreen();else document.webkitExitFullscreen()}
  else{if(doc.requestFullscreen)await doc.requestFullscreen();else doc.webkitRequestFullscreen()}
}catch{$('.optics').classList.add('full-off')}};
function fullChanged(){const active=!!(document.fullscreenElement||document.webkitFullscreenElement);full.title=active?'退出全屏':'全屏浏览';full.setAttribute('aria-label',full.title);full.querySelector('use').setAttribute('href',active?'#shrink':'#expand')}
for(const evt of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(evt,fullChanged);
document.addEventListener('keydown',e=>{
  if(e.altKey||e.metaKey||e.ctrlKey||activeDialog===about)return;
  if(activeDialog===screen){
    if(document.fullscreenElement===player)return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();stepFilm(e.key==='ArrowLeft'?-1:1)}
    if(e.code==='Space'&&e.target!==player){e.preventDefault();if(player.paused)player.play().catch(()=>{});else player.pause()}
    return;
  }
  if(view!=='ring')return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){go(e.key==='ArrowLeft'?-1:1)}
  else if(e.key==='ArrowUp'||e.key==='ArrowDown'){pauseAuto();chooseNear(tween?.toX??cx,(tween?.toY??cy)+(e.key==='ArrowUp'?-1:1),540)}
  else if(e.key==='+'||e.key==='=')zoomTo(zoom+.1);else if(e.key==='-')zoomTo(zoom-.1);else if(e.key==='0')zoomTo(1);
  else if(e.key==='Home'||e.key==='End'){pauseAuto();moveTo(e.key==='Home'?0:N-1)}
  else if((e.key==='Enter'||e.code==='Space')&&(e.target===document.body||e.target===ruler)){if(focusTile)openFilm(focus,bounds(focusTile))}
  else return;e.preventDefault()
});
window.addEventListener('resize',()=>{if(view==='ring')measure();else if(gridCols!==columns())buildGrid();if(activeDialog===screen)sizePlayer()});
document.addEventListener('visibilitychange',()=>{if(document.hidden){stopPreview();stopGrid();player.pause()}else{nextAuto=performance.now()+12000;invalidate()}});
window.addEventListener('pageshow',invalidate);
measure();if(reduced)autoState(false);
loadPoster(data[0],'high');
})();
