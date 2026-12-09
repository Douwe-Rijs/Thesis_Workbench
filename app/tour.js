import {esc, icon} from './lib.js';
import {tourTracks, getTourTrack} from './tour-content.js';
import {intersectRects, placeTourCard, spotlightPath} from './tour-layout.js';

const storageKey='thesis-desk-tour-v1';
const emptyProgress=()=>({routes:{},lastTrack:''});
const visible=element=>{
  if(!element?.isConnected)return false;
  const rect=element.getBoundingClientRect();
  if(rect.width<3||rect.height<3)return false;
  const style=getComputedStyle(element);
  return style.display!=='none'&&style.visibility!=='hidden';
};
const viewport=()=>({
  left:window.visualViewport?.offsetLeft||0,
  top:window.visualViewport?.offsetTop||0,
  width:window.visualViewport?.width||window.innerWidth,
  height:window.visualViewport?.height||window.innerHeight,
});

function readProgress() {
  try {
    const parsed=JSON.parse(localStorage.getItem(storageKey)||'null');
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return emptyProgress();
    const routes={};
    for(const track of tourTracks) {
      const item=parsed.routes?.[track.id];
      if(item&&Number.isInteger(item.index)&&item.index>=0&&item.index<track.steps.length)
        routes[track.id]={index:item.index,complete:item.complete===true};
    }
    const lastTrack=getTourTrack(parsed.lastTrack)?.id||'';
    return {routes,lastTrack};
  } catch{return emptyProgress();}
}
function storeProgress(value) {
  try{localStorage.setItem(storageKey,JSON.stringify(value));}catch{}
}

export function tourGuideView() {
  return `<section class="panel tour-guide" aria-labelledby="tour-guide-title">
    <div><h2 id="tour-guide-title">Take a guided tour</h2><p>See how the desk connects planning, reading, evidence and writing. Choose the workflow you want to learn first.</p></div>
    <div class="tour-guide-routes">${tourTracks.map(track=>`<button class="tour-guide-route" data-action="start-tour" data-id="${esc(track.id)}">
      <strong>${esc(track.title)}</strong><span>${esc(track.benefit)}</span><small>${track.steps.length} steps ${icon('arrow')}</small>
    </button>`).join('')}</div>
  </section>`;
}

/**
 * Read-only tour of current UI records. The host stays outside #app so
 * ordinary app renders and view navigation cannot discard the open tour.
 */
export function createTour({host,app,capture,restore,navigate,notify=()=>{}}) {
  let active=false,mode='chooser',track=null,index=0,busy=false,snapshot=null,returnFocus=null;
  let transition=0,frame=0,cardObserver=null,pendingFocus=false,progress=readProgress();

  const currentStep=()=>track?.steps?.[index]||null;
  const callMeasure=()=>{
    if(frame)cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{frame=0;measure();});
  };
  const chooseTarget=()=>{
    for(const selector of currentStep()?.targets||[]) {
      let elements;
      try{elements=document.querySelectorAll(selector);}catch{continue;}
      const match=[...elements].find(visible);
      if(match)return match;
    }
    return null;
  };
  const visibleTargetRect=target=>{
    if(!target)return null;
    const area=viewport(),bounds={left:area.left,top:area.top,right:area.left+area.width,bottom:area.top+area.height};
    let rectangle=intersectRects(target.getBoundingClientRect(),bounds);
    for(let ancestor=target.parentElement;rectangle&&ancestor;ancestor=ancestor.parentElement) {
      const style=getComputedStyle(ancestor);
      if(/auto|scroll|hidden|clip/.test(`${style.overflowX} ${style.overflowY}`))
        rectangle=intersectRects(rectangle,ancestor.getBoundingClientRect());
    }
    return rectangle;
  };
  const measure=()=>{
    if(!active)return;
    const card=host.querySelector('.tour-card'),shade=host.querySelector('.tour-shade');
    if(!card||!shade)return;
    const area=viewport(),target=mode==='step'?chooseTarget():null;
    const rectangle=visibleTargetRect(target);
    card.style.width=`${Math.max(1,Math.min(mode==='chooser'?520:366,area.width-24))}px`;
    card.style.maxHeight=`${Math.max(1,area.height-24)}px`;
    const size=card.getBoundingClientRect();
    const position=placeTourCard(rectangle,area,{width:size.width,height:size.height});
    card.style.left=`${position.left}px`;card.style.top=`${position.top}px`;
    card.dataset.placement=position.side;
    if(pendingFocus&&!busy){pendingFocus=false;card.querySelector('#tour-title')?.focus({preventScroll:true});}
    let spotlight=rectangle;
    if(spotlight&&position.side==='docked'&&spotlight.top<position.top) {
      const above={left:area.left,top:area.top,right:area.left+area.width,bottom:position.top-10};
      const clipped=intersectRects(spotlight,above);
      if(clipped&&clipped.height>=20)spotlight=clipped;
    }
    shade.setAttribute('viewBox',`0 0 ${window.innerWidth} ${window.innerHeight}`);
    shade.querySelector('path')?.setAttribute(
      'd',spotlightPath({width:window.innerWidth,height:window.innerHeight},spotlight)
    );
  };
  const updateProgress=(complete=false)=>{
    if(!track)return;
    progress={...progress,lastTrack:track.id,routes:{...progress.routes,[track.id]:{index,complete}}};
    storeProgress(progress);
  };
  const chooser=()=>`<div class="tour-card-head">
      <div><span>Thesis desk</span><h2 id="tour-title" tabindex="-1">Choose a guided tour</h2></div>
      <button class="icon-btn" data-tour-action="close" aria-label="Close tour">${icon('close')}</button>
    </div>
    <div class="tour-card-body" tabindex="0" role="region" aria-label="Tour choices">
      <p class="tour-lead" id="tour-description">Explore a workflow using your current desk. When you finish, return to where you were working.</p>
      <div class="tour-choices">${tourTracks.map(item=>{
        const saved=progress.routes[item.id],resume=saved&&!saved.complete&&saved.index>0;
        const status=saved?.complete?'Replay':resume?`Continue at step ${saved.index+1}`:'Start tour';
        return `<button class="tour-choice" data-tour-action="start" data-id="${esc(item.id)}">
          <strong>${esc(item.title)}</strong><span>${esc(item.description)}</span>
          <small>${item.steps.length} steps <span aria-hidden="true">·</span> ${esc(status)} ${icon('arrow')}</small>
        </button>`;
      }).join('')}</div>
    </div>
    <div class="tour-card-foot"><span>Choose one workflow to begin.</span>
      <button class="btn compact" data-tour-action="close">Close</button>
    </div>`;
  const stepMarkup=()=>{
    const step=currentStep(),total=track.steps.length;
    const dots=track.steps.map((item,position)=>`<button class="${position===index?'active':''}" data-tour-action="jump" data-index="${position}" aria-label="Step ${position+1}: ${esc(item.title)}" ${position===index?'aria-current="step"':''}><span></span></button>`).join('');
    return `<div class="tour-card-head"><div class="tour-card-title"><button class="text-btn" data-tour-action="choose">${icon('left')}All tours</button><span>${esc(track.title)}</span></div>
      <button class="icon-btn" data-tour-action="close" aria-label="Close tour">${icon('close')}</button></div>
      <div class="tour-card-body" tabindex="0" role="region" aria-label="Tour instructions">
        <p class="tour-step-count">Step ${index+1} of ${total}</p>
        <h2 id="tour-title" tabindex="-1">${esc(step.title)}</h2>
        <p id="tour-description" class="tour-lead">${esc(step.body)}</p>
        <div class="tour-reason"><h3>When this helps</h3><p>${esc(step.why)}</p></div>
        <div class="tour-try"><h3>Try this afterwards</h3><p>${esc(step.tryThis)}</p></div>
      </div>
      <div class="tour-card-foot tour-card-foot-step"><div class="tour-progress" role="group" aria-label="Tour progress">${dots}</div>
        <div class="tour-card-controls">
          <button class="btn compact" data-tour-action="back" ${index===0||busy?'disabled':''}>Back</button>
          <button class="btn compact primary" data-tour-action="${index===total-1?'finish':'next'}" ${busy?'disabled':''}>${index===total-1?'Finish tour':'Next'}${index===total-1?'':icon('arrow')}</button>
        </div>
      </div>`;
  };
  const renderCard=(direction='')=>{
    if(!active)return;
    host.hidden=false;
    host.innerHTML=`<div class="tour-layer">
      <svg class="tour-shade" aria-hidden="true"><path fill-rule="evenodd"></path></svg>
      <section class="tour-card ${mode==='chooser'?'tour-chooser':''}" role="dialog" aria-modal="true" aria-busy="${busy}"
        data-tour-track="${esc(mode==='step'?track.id:'')}" data-tour-step="${esc(mode==='step'?currentStep().id:'')}"
        aria-labelledby="tour-title" aria-describedby="tour-description" data-direction="${esc(direction)}">
        ${mode==='chooser'?chooser():stepMarkup()}
      </section></div>`;
    cardObserver?.disconnect();cardObserver=null;
    const card=host.querySelector('.tour-card');
    if(typeof ResizeObserver!=='undefined') {
      cardObserver=new ResizeObserver(callMeasure);cardObserver.observe(card);
    }
    pendingFocus=true;
    callMeasure();
  };
  const getFocusSignature=()=>{
    const element=document.activeElement;
    if(!element||!app.contains(element))return null;
    return {id:element.id||'',action:element.dataset?.action||'',recordId:element.dataset?.id||''};
  };
  const restoreFocus=()=>{
    const signature=returnFocus;
    let element=signature?.id?document.getElementById(signature.id):null;
    if(!element&&signature?.action)element=[...app.querySelectorAll('[data-action]')]
      .find(candidate=>candidate.dataset.action===signature.action&&candidate.dataset.id===signature.recordId);
    (element||app.querySelector('[data-action="take-tour"]'))?.focus({preventScroll:true});
  };
  const open=()=>{
    if(active){mode='chooser';busy=false;transition++;renderCard();return;}
    snapshot=capture();returnFocus=getFocusSignature();
    active=true;mode='chooser';track=null;index=0;busy=false;
    app.inert=true;
    renderCard();
  };
  const showStep=async(next,direction='next')=>{
    if(!active||!track||busy)return;
    index=Math.max(0,Math.min(track.steps.length-1,next));
    updateProgress(false);
    const ticket=++transition;
    busy=true;renderCard();
    try{
      await navigate(currentStep());
      if(!active||ticket!==transition)return;
      const target=chooseTarget();
      target?.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'});
      busy=false;renderCard(direction);
    } catch(error) {
      if(!active||ticket!==transition)return;
      busy=false;renderCard();
      notify(`The tour could not open this view: ${error.message}`);
    }
  };
  const start=(trackId,{restart=false}={})=>{
    const chosen=getTourTrack(trackId);
    if(!chosen)return;
    if(!active)open();
    track=chosen;mode='step';busy=false;
    const previous=progress.routes[trackId];
    showStep(restart||previous?.complete?0:previous?.index||0);
  };
  const close=(complete=false)=>{
    if(!active)return;
    if(complete)updateProgress(true);
    transition++;active=false;busy=false;
    if(frame)cancelAnimationFrame(frame);frame=0;
    cardObserver?.disconnect();cardObserver=null;
    host.hidden=true;host.innerHTML='';app.inert=false;
    try{restore(snapshot);}finally{restoreFocus();snapshot=null;returnFocus=null;}
    if(complete)notify('Tour finished. Choose one action to try in your desk.');
  };
  const onClick=event=>{
    const button=event.target.closest('[data-tour-action]');
    if(!button||!host.contains(button))return;
    const action=button.dataset.tourAction;
    if(action==='close')close();
    else if(action==='choose'){if(!busy){mode='chooser';track=null;renderCard();}}
    else if(action==='start')start(button.dataset.id);
    else if(action==='back')showStep(index-1,'back');
    else if(action==='next')showStep(index+1,'next');
    else if(action==='jump'&&!busy)showStep(Number(button.dataset.index),'next');
    else if(action==='finish')close(true);
  };
  const onKey=event=>{
    if(!active||event.ctrlKey||event.metaKey)return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return;}
    if(event.key==='Tab') {
      const focusables=[...host.querySelectorAll('button:not(:disabled),a[href],[tabindex="0"]')].filter(visible);
      const first=focusables[0],last=focusables.at(-1);
      if(first&&last&&event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(first&&last&&!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      return;
    }
    if(mode!=='step'||busy||['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))return;
    if(event.key==='ArrowLeft'&&index>0){event.preventDefault();showStep(index-1,'back');}
    if(event.key==='ArrowRight'&&index<track.steps.length-1){event.preventDefault();showStep(index+1,'next');}
  };
  host.addEventListener('click',onClick);
  document.addEventListener('keydown',onKey,true);
  window.addEventListener('resize',callMeasure);
  window.addEventListener('scroll',callMeasure,true);
  window.visualViewport?.addEventListener('resize',callMeasure);
  window.visualViewport?.addEventListener('scroll',callMeasure);
  return {
    open,start,
    get active(){return active;},
    afterRender(){if(active&&!busy)callMeasure();},
    close,
    destroy(){
      close();host.removeEventListener('click',onClick);document.removeEventListener('keydown',onKey,true);
      window.removeEventListener('resize',callMeasure);window.removeEventListener('scroll',callMeasure,true);
      window.visualViewport?.removeEventListener('resize',callMeasure);
      window.visualViewport?.removeEventListener('scroll',callMeasure);
    },
  };
}
