import * as L from './lib.js';
import * as V from './views.js';
import * as F from './forms.js';
import * as Y from './synthesis.js';
import * as K from './knowledge.js';
import * as P from './proposal.js';
import * as SI from './search-import.js';
import * as SR from './search-run.js';
import * as SS from './search-screen.js';
import * as SU from './setup.js';
import * as Scroll from './scroll.js';
import {createTour} from './tour.js';

const $=selector=>document.querySelector(selector);
const root=$('#app'),dialog=$('#editor');
const nav=[['desk','desk','Thesis desk'],['proposal','edit','Proposal'],['timeline','calendar','Timeline'],['work','board','Work'],['papers','book','Papers'],['searchrun','search','Run search'],['synthesis','link','Synthesis'],['knowledge','graph','Knowledge'],['lab','flask','Experiments'],['notes','note','Notes & writing'],['reviews','review','Weekly review']];
const collection={proposal:'proposalSections',task:'tasks',paper:'papers',note:'notes',synthesis:'syntheses',phase:'phases',milestone:'milestones',decision:'decisions',chapter:'chapters',experiment:'experiments',review:'reviews',search:'searches',session:'sessions'};
const formBuilders={proposal:F.proposalForm,task:F.taskForm,paper:F.paperForm,note:F.noteForm,synthesis:F.synthesisForm,phase:F.phaseForm,milestone:F.milestoneForm,decision:F.decisionForm,chapter:F.chapterForm,experiment:F.experimentForm,review:F.reviewForm,search:F.searchForm,session:F.sessionForm};
let searchData={config:null,status:null,runs:[],error:'',edit:{draft:null},relevance:null,screen:null,included:[],abstracts:{}},searchPoll=null;
let S,revision=0,sources=[],version=0,savedVersion=0,saveTimer,savePromise=null,saveError='',conflict=false,toastTimer;
let timerStart=0,timerElapsed=0,timerInterval=null,timerLogged=0,focusTaskAtStart='';
let knowledgeCleanup=null,vaultRequest=0,vaultSampleRequest=0,pendingUnlink=null;
let scrollCleanup=null,dialogScrollCleanup=null,tourController=null;
const ui={...SR.defaultSearchUi,view:'desk',week:'',workMode:'board',stream:'',rq:'',taskQuery:'',paperMode:'cards',paperTopic:'',paperStatus:'',paperQuery:'',synthesisRq:'',synthesisId:'',noteMode:'notes',noteId:'',proposalId:'',focusTask:'',timerRunning:false,timerText:'',computeHours:'',computeSlots:1,search:'',mobileOpen:false,
  knowledgeTab:'map',knowledgeMode:matchMedia('(max-width:760px)').matches?'list':'map',knowledgeRq:'',knowledgeQuery:'',knowledgeSelection:null,knowledgeEdge:'',knowledgeTypes:['question','paper','synthesis','experiment','chapter'],knowledgeGapsOnly:false,knowledgeFocus:false,knowledgeExpanded:[],knowledgeZoom:1,knowledgePanX:0,knowledgePanY:0,
  vaultIncludeTasks:true,vaultIncludeAttachments:false,vaultPreview:null,vaultSample:null,vaultPreviewPath:'',vaultLoading:false,vaultSampleLoading:false,vaultExporting:false,vaultError:''};

function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),5000);}
function saveStatus() {
  const el=$('#save-indicator');if(!el)return;
  const text=conflict?'Edits need recovery':saveError?'Save failed':savePromise?'Saving…':version>savedVersion?'Unsaved changes':'Saved locally';
  el.classList.toggle('error',Boolean(saveError||conflict));
  el.innerHTML=`${L.icon(saveError||conflict?'warning':version>savedVersion?'clock':'check')}<span>${text}</span>`;
  el.setAttribute('title',conflict?'Download your edits before reloading another tab’s version.':saveError?'Click to retry saving.':'Your work is stored in this project’s data folder.');
}
function changed(message='',rerender=true) {
  version++;saveError='';clearTimeout(saveTimer);saveTimer=setTimeout(()=>flushSave(),350);
  ui.vaultPreview=null;ui.vaultSample=null;ui.vaultLoading=false;ui.vaultSampleLoading=false;vaultRequest++;vaultSampleRequest++;
  if(rerender)render();else saveStatus();
  if(message)toast(message);
  if(ui.view==='knowledge'&&ui.knowledgeTab==='obsidian')queueMicrotask(()=>loadVaultPreview());
}
async function request(url,options={}) {
  const response=await fetch(url,options);
  if(!response.ok) {
    let detail;try{detail=await response.json();}catch{detail={};}
    const error=new Error(detail.error||detail.message||`Request failed (${response.status}).`);error.status=response.status;throw error;
  }
  return response;
}
async function flushSave() {
  clearTimeout(saveTimer);
  if(conflict)throw new Error('Another tab changed this workspace. Download your edits before reloading.');
  if(savePromise)return savePromise;
  if(version===savedVersion)return;
  savePromise=(async()=>{
    while(version>savedVersion&&!conflict) {
      const currentVersion=version,payload=structuredClone(S);
      try {
        const response=await request('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:payload,revision})});
        const result=await response.json();revision=result.revision;savedVersion=currentVersion;saveError='';
      } catch(error) {
        saveError=error.message;if(error.status===409)conflict=true;
        toast(conflict?'Another tab saved changes. Your edits are preserved here; use the save indicator to recover them.':`Could not save: ${error.message}`);
        throw error;
      }
    }
  })();
  saveStatus();
  try {await savePromise;}finally{savePromise=null;saveStatus();}
}
// Debounced saves report failures in the persistent indicator; they must not be unhandled promises.
window.addEventListener('unhandledrejection',event=>{
  if(saveError){event.preventDefault();saveStatus();}
});
function render() {
  const scrollPositions=Scroll.captureScrollPositions(root);
  scrollCleanup?.();scrollCleanup=null;
  knowledgeCleanup?.();knowledgeCleanup=null;
  const focused=document.activeElement;
  const focusId=focused?.id,selection=typeof focused?.selectionStart==='number'?[focused.selectionStart,focused.selectionEnd]:null;
  const navigation=nav.map(([id,ic,label])=>`<button class="nav-item ${ui.view===id?'active':''}" data-action="go" data-id="${id}" ${ui.view===id?'aria-current="page"':''}>${L.icon(ic)}<span>${label}</span>${id==='papers'?`<span class="nav-count" aria-hidden="true">${S.papers.filter(p=>!L.isHidden(p)).length}</span>`:''}</button>`).join('');
  const views={desk:()=>V.desk(S,ui),searchrun:()=>SR.searchRunView(S,ui,searchData),proposal:()=>P.proposalView(S,ui),timeline:()=>V.timeline(S,ui),work:()=>V.work(S,ui),papers:()=>V.papers(S,ui),synthesis:()=>V.synthesis(S,ui),knowledge:()=>K.knowledgeView(S,ui),lab:()=>V.lab(S,ui),notes:()=>V.notes(S,ui),reviews:()=>V.reviews(S,ui),guide:()=>V.guide(S,ui,sources),search:()=>V.searchResults(S,ui)};
  root.innerHTML=`<div class="shell"><aside class="sidebar ${ui.mobileOpen?'open':''}" aria-label="Workspace navigation"><div class="brand"><div class="brand-mark">P</div><div><strong>Thesis desk</strong><small>A place for the work</small></div></div><div class="project-switch"><span>Your research project</span><strong>${L.esc(S.project.title)}</strong></div><nav class="nav-list">${navigation}</nav><div class="nav-bottom"><button class="nav-item ${ui.view==='guide'?'active':''}" data-action="go" data-id="guide">${L.icon('settings')}<span>Guide & settings</span></button></div><div class="sidebar-foot"><span class="dot"></span>Local workspace<br>Your files, your research.</div></aside>
    <div class="main-wrap"><header class="topbar"><button class="icon-btn mobile-menu" data-action="mobile-menu" aria-label="Toggle navigation" aria-expanded="${ui.mobileOpen}">${L.icon('menu')}</button><div class="search-wrap">${L.icon('search')}<label class="screen-reader" for="global-search">Search work, papers, notes, and experiments</label><input id="global-search" placeholder="Search work, papers, notes…" value="${L.esc(ui.search)}"><kbd>/</kbd></div><div class="topbar-right"><button class="save-status text-btn" id="save-indicator" data-action="save-status" aria-live="polite"></button><button class="btn compact" id="take-tour" aria-label="Take a tour" aria-haspopup="dialog" data-action="take-tour">${L.icon('play')}<span>Tour</span></button><button class="btn compact" aria-label="Backup" data-action="backup">${L.icon('download')}<span>Backup</span></button><div class="user-badge" title="MSc Robotics">MSc</div></div></header><main class="content" id="main-content">${(views[ui.view]||views.desk)()}</main></div></div>`;
  saveStatus();tickTimer();
  if(ui.view==='knowledge')knowledgeCleanup=K.mountKnowledge(root,ui);
  scrollCleanup=Scroll.decorateScrollRegions(root,ui.view);
  Scroll.restoreScrollPositions(root,scrollPositions);
  if(focusId && $(`#${CSS.escape(focusId)}`)) {
    const el=$(`#${CSS.escape(focusId)}`);el.focus({preventScroll:true});if(selection)try{el.setSelectionRange(...selection);}catch{}
  }
  document.title=`${ui.view==='desk'?'Thesis desk':nav.find(n=>n[0]===ui.view)?.[2]||'Thesis desk'} — ${S.project.title}`;
  tourController?.afterRender();
}
function go(view) {
  ui.view=view;ui.mobileOpen=false;
  if(view!=='search')ui.search='';
  render();window.scrollTo({top:0,behavior:'instant'});
  if(view==='knowledge'&&ui.knowledgeTab==='obsidian'&&!ui.vaultPreview)loadVaultPreview();
  if(view==='searchrun')loadSearchData();
}
function open(html) {
  dialogScrollCleanup?.();dialogScrollCleanup=null;
  dialog.innerHTML=html;
  if(!dialog.open)dialog.showModal();
  const form=dialog.querySelector('form');
  dialogScrollCleanup=Scroll.decorateScrollRegions(dialog,`editor-${form?.dataset.kind||'confirm'}-${form?.dataset.id||''}`);
  dialog.querySelector('input:not([type=hidden]),textarea,select')?.focus();
}
function close(){dialogScrollCleanup?.();dialogScrollCleanup=null;dialog.close();dialog.innerHTML='';}
dialog.addEventListener('close',()=>{dialogScrollCleanup?.();dialogScrollCleanup=null;});
function edit(kind,id,defaults={}) {
  const item=id?S[collection[kind]].find(x=>x.id===id):{};
  if(id&&!item){toast('That record is no longer available.');return;}
  open(formBuilders[kind](S,{...item,...defaults}));
  if(ui.view==='knowledge')dialog.querySelector('form').dataset.returnView='knowledge';
}
function formError(message) {
  const el=$('#form-error');if(el){el.textContent=message;el.classList.remove('hidden');el.scrollIntoView({block:'nearest'});}
  else toast(message);
}
function canSetStatus(task,status) {
  const active=['doing','blocked'];
  if(active.includes(status)&&!active.includes(task.status)&&S.tasks.filter(t=>active.includes(t.status)).length>=Number(S.project.wipLimit))return `Doing and Blocked share a ${S.project.wipLimit}-item limit. Finish or defer an active item, or edit the limit in Guide & settings.`;
  if(status==='done'&&task.dependencies?.some(id=>S.tasks.find(t=>t.id===id)?.status!=='done'))return 'A prerequisite action is still open. Complete it or edit this action’s prerequisites first.';
  return '';
}
function moveTask(id,status) {
  const task=S.tasks.find(t=>t.id===id);if(!task)return;
  const error=canSetStatus(task,status);if(error){toast(error);return;}
  task.status=status;task.completed=status==='done'?L.today():'';
  if(['doing','blocked'].includes(status)&&!task.started)task.started=L.today();
  changed(`Moved to ${L.stateName(status)}.`);
}
function recalculateActualHours(){for(const t of S.tasks)t.actualHours=L.sum(S.sessions.filter(s=>s.taskId===t.id),'hours');}
function hasCycle(id,dependencies) {
  const visit=(node,path)=>{
    if(node===id)return true;
    if(path.has(node))return false;
    const next=new Set(path);next.add(node);
    return (S.tasks.find(t=>t.id===node)?.dependencies||[]).some(n=>visit(n,next));
  };
  return dependencies.some(dep=>visit(dep,new Set()));
}
async function submitRecord(event) {
  event.preventDefault();
  const form=event.target,kind=form.dataset.kind,id=form.dataset.id,fd=new FormData(form);
  const data=Object.fromEntries(fd.entries());
  const submit=form.querySelector('button[type=submit]');
  submit.disabled=true;
  try {
    if(kind==='bib'){await importBib(fd);return;}
    if(kind==='search-import'){await importSearchResults(fd);return;}
    if(kind==='search-topic') {
      const draft=searchData.edit.draft,tid=id||String(fd.get('topicId')||'').trim(),name=String(fd.get('name')||'').trim();
      if(!/^[A-Za-z][A-Za-z0-9]{0,9}$/.test(tid))throw new Error('A topic ID is 1 to 10 letters or digits and starts with a letter, for example T11.');
      if(!name)throw new Error('Give the topic a name.');
      if(!id&&draft.topics.some(t=>t.id===tid))throw new Error('That topic ID is already used.');
      if(!id&&draft.topics.length>=SR.LIMITS.topics)throw new Error(`The query set holds at most ${SR.LIMITS.topics} topics.`);
      const fields={name,purpose:String(fd.get('purpose')||'').trim(),rq:String(fd.get('rq')||'').trim()};
      if(id)Object.assign(draft.topics.find(t=>t.id===id),fields);
      else draft.topics.push({id:tid,...fields,queries:[{id:`${tid}.1`,text:''}]});
      ui.searchEditTopic=tid;close();render();return;
    }
    if(kind==='sweep'){generateSweep(fd);return;}
    if(kind==='calendar'){updateCalendar(data);return;}
    if(kind==='restore'){await restoreWorkspace(fd);return;}
    if(kind==='question'){
      const questionId=id||String(fd.get('questionId')||'').trim();
      const title=String(fd.get('title')||'').trim(),question=String(fd.get('question')||'').trim();
      if(!questionId||!title||!question)throw new Error('Give the question an ID, short title and question text.');
      if(!id&&S.project.rq.some(q=>q.id===questionId))throw new Error('That question ID already exists. Choose another ID.');
      const old=S.project.rq.find(q=>q.id===id);
      if(id&&!old)throw new Error('That question is no longer available.');
      const record={...old,id:questionId,title,question};
      if(id)S.project.rq[S.project.rq.findIndex(q=>q.id===id)]=record;else S.project.rq.push(record);
      ui.knowledgeSelection=`question:${questionId}`;close();changed('Research question saved.');return;
    }
    if(kind==='evidence-link'){saveEvidenceLink(fd);close();changed('Evidence link saved.');return;}
    if(kind==='proposal') {
      S.proposalSections=S.proposalSections||[];
      const list=S.proposalSections,old=id?list.find(x=>x.id===id):{};
      if(id&&!old)throw new Error('That section is no longer available.');
      const title=String(data.title||'').trim(),body=String(data.body||'').replace(/\r/g,'').trim()+'\n';
      if(!title)throw new Error('Give the section a title.');
      let mark=data.mark||'new';
      if(old?.mark==='original'&&mark==='original'&&(body!==old.body||title!==old.title))mark='revised';
      const record={...old,id:id||L.uid('proposal'),title,body,mark,updated:L.today()};
      if(id)list[list.findIndex(x=>x.id===id)]=record;
      else{const at=list.findIndex(x=>x.id===ui.proposalId);list.splice(at<0?list.length:at+1,0,record);}
      ui.proposalId=record.id;close();changed('Proposal section saved.');return;
    }
    const list=S[collection[kind]],old=id?list.find(x=>x.id===id):{};
    for(const [key,value] of Object.entries(data))if(typeof value==='string')data[key]=value.trim();
    delete data.attachmentFile;
    if('title' in data&&!data.title)throw new Error('Give this record a title.');
    if(kind==='task') {
      data.hours=Number(data.hours);data.dependencies=fd.getAll('dependencies');
      if(!Number.isFinite(data.hours)||data.hours<=0)throw new Error('Enter a positive hour estimate.');
      const error=canSetStatus({...old,dependencies:data.dependencies},data.status);if(error)throw new Error(error);
      if(data.scheduled&&data.scheduled>=S.project.breakStart&&data.scheduled<=S.project.breakEnd)throw new Error('That day is in your protected break. Choose another planned date.');
      if(hasCycle(id||'new-task',data.dependencies))throw new Error('Those prerequisites would create a circular dependency.');
      data.completed=data.status==='done'?old.completed||L.today():'';
      if(['doing','blocked'].includes(data.status))data.started=old.started||L.today();
      data.created=old.created||L.today();data.estimateStatus=old.estimateStatus||'Personal planning estimate';
    }
    if(kind==='paper') {
      data.foundVia=SI.textToFoundVia(data.foundViaText);delete data.foundViaText;
      data.doi=L.cleanDOI(data.doi);
      if(data.verification==='verified'&&(!data.verifiedAt||!L.safeUrl(data.verificationUrl||data.url)))throw new Error('To mark the bibliography checked, record its check date and original-publication URL.');
      if(data.verification==='verified'&&!data.verificationUrl)data.verificationUrl=data.url;
      const file=fd.get('attachmentFile');
      if(file instanceof File&&file.size) {
        if(file.size>32*1048576)throw new Error('The file is larger than 32 MB. Use a smaller copy or keep its external link.');
        submit.textContent='Saving file…';
        const response=await request('/api/attachments',{method:'POST',headers:{'X-File-Name':encodeURIComponent(file.name),'Content-Type':'application/octet-stream'},body:file});
        data.attachment=await response.json();
      }
      const canonical=['title','authors','year','venue','doi','url'];
      if(old.bibtex&&data.bibtex===old.bibtex&&canonical.some(k=>data[k]!==old[k])) {
        data.originalBibtex=old.originalBibtex||old.bibtex;data.bibtex='';
      }
    }
    if(kind==='note')data.updated=L.today();
    if(kind==='synthesis') {
      for(const key of Object.keys(data))delete data[key];
      Object.assign(data,Y.synthesisFromForm(fd,old),{updated:L.today()});
      const checks=Y.synthesisChecks(S,{...old,...data});
      if(['ready','used'].includes(data.status)&&!checks.ready)
        throw new Error(`Resolve the evidence checks before marking this argument ready: ${checks.issues.join(' ')}`);
    }
    if(kind==='phase'&&data.end<data.start)throw new Error('The stage end must be on or after its start.');
    if(kind==='milestone'&&data.type==='gate'&&['passed','failed'].includes(data.status)&&!data.evidence)throw new Error('Record the evidence and decision before marking this gate passed or failed.');
    if(kind==='decision'&&data.status==='decided'&&!data.outcome)throw new Error('Record the actual decision and reasoning.');
    if(kind==='experiment') {
      data.seed=Number(data.seed);data.hours=Number(data.hours)||0;
      if(data.status==='complete'&&(!data.result||!data.artifact))throw new Error('A completed run needs its actual outcome and an artifact path or link.');
      data.created=old.created||L.today();
    }
    if(kind==='search') {
      for(const key of ['hits','screened','retained'])data[key]=Number(data[key]);
      if(!data.query)throw new Error('Record the exact database query.');
      if(data.retained>data.screened||data.screened>data.hits)throw new Error('Retained must not exceed screened, and screened must not exceed total hits.');
    }
    if(kind==='session')data.hours=Number(data.hours);
    if(kind==='review')data.week=L.monday(data.week);
    const record={...old,...data,id:id||L.uid(kind)};
    if(id)list[list.findIndex(x=>x.id===id)]=record;else list.push(record);
    if(kind==='note'){ui.noteId=record.id;ui.noteMode='notes';}
    if(kind==='synthesis'){ui.synthesisId=record.id;ui.synthesisRq=record.rq||'';ui.view=form.dataset.returnView==='knowledge'?'knowledge':'synthesis';}
    if(form.dataset.returnView==='knowledge'){
      ui.knowledgeSelection=`${kind}:${record.id}`;
      if(!ui.knowledgeTypes.includes(kind))ui.knowledgeTypes.push(kind);
    }
    if(kind==='session'){recalculateActualHours();if(timerElapsed>timerLogged)timerLogged=timerElapsed;}
    close();changed(`${kind==='task'?'Work':kind[0].toUpperCase()+kind.slice(1)} saved.`);
  } catch(error){formError(error.message);}
  finally{if(dialog.contains(submit)){submit.disabled=false;if(kind==='paper')submit.textContent='Save changes';}}
}
async function importSearchResults(fd) {
  const file=fd.get('resultsFile');
  if(!(file instanceof File)||!file.size)throw new Error('Choose a CSV file first.');
  const date=String(fd.get('date')||L.today());
  const rows=SI.parseCSV(await file.text());
  if(!rows.length)throw new Error('The file has no rows. Use long-list.csv from scripts/run_search.py, or a CSV export from Scopus or IEEE Xplore.');
  const candidates=SI.candidatesFromRows(rows,{source:String(fd.get('source')||'').trim(),queryId:String(fd.get('queryId')||'').trim(),date,skipExcluded:fd.get('skipExcluded')==='on'});
  if(!candidates.length)throw new Error('No usable rows. The file needs a Title column.');
  const {added,known}=SI.importCandidates(S,candidates,{date,label:`Search import (${file.name})`});
  close();ui.view='papers';ui.paperMode='cards';changed(`Imported ${added} new candidate papers. ${known} were already in the library and gained their search provenance. All stay unverified.`);
}
async function importBib(fd) {
  let text=String(fd.get('bibtext')||'');
  const file=fd.get('bibFile');if(file instanceof File&&file.size)text=await file.text();
  const records=L.parseBibTeX(text);if(!records.length)throw new Error('No supported BibTeX entries with a title were found.');
  let count=0,duplicates=0;
  for(const record of records) {
    const dup=S.papers.some(p=>(record.doi&&L.cleanDOI(p.doi).toLowerCase()===record.doi.toLowerCase())||p.title.trim().toLowerCase()===record.title.trim().toLowerCase());
    if(dup){duplicates++;continue;}
    S.papers.push({...record,id:L.uid('paper'),status:'inbox',verification:'unverified',topic:'',rq:'',notes:'Imported bibliography; verify against the original publication.',focus:'',approach:'',cost:'',platform:'',validation:'',limitations:'',locator:'',claim:'',attachment:null,verifiedAt:'',verificationUrl:'',origin:`BibTeX import on ${L.today()}`});count++;
  }
  close();ui.view='papers';changed(`Imported ${count} papers; skipped ${duplicates} duplicates.`);
}
function generateSweep(fd) {
  const list=name=>String(fd.get(name)||'').split(',').map(x=>x.trim()).filter(Boolean);
  const conditions=[...new Set(list('conditions'))],configs=[...new Set(list('configs'))];
  const seeds=Number(fd.get('seeds')),central=Number(fd.get('centralSeeds'));
  if(!conditions.length)throw new Error('Name at least one condition or method.');
  if(!configs.length)throw new Error('Name at least one configuration.');
  if(!(seeds>=1)||!(central>=1))throw new Error('Seeds must be at least 1.');
  if(conditions.length*configs.length*Math.max(seeds,central)>500)throw new Error('That would add more than 500 runs. Narrow it first.');
  let count=0;
  for(const condition of conditions)for(const config of configs)for(let seed=1;seed<=(config===configs[0]?central:seeds);seed++){
    if(S.experiments.some(e=>e.condition===condition&&e.config===config&&Number(e.seed)===seed))continue;
    S.experiments.push({id:L.uid('run'),title:`${condition} / ${config} / seed ${seed}`,condition,config,seed,rq:String(fd.get('rq')||''),parameters:String(fd.get('parameters')||''),environment:'',status:'planned',version:'',protocol:'Planned queue. Record the setup, budget, controls and dated thresholds before running.',result:'',artifact:'',notes:'',date:'',hours:0,created:L.today()});count++;
  }
  close();changed(`Added ${count} planned runs. No outcomes have been filled.`);
}
function updateCalendar(data) {
  if(data.reviewStart>=data.thesisStart)throw new Error('The literature review should begin before the thesis.');
  if(data.defence<=data.thesisStart)throw new Error('The defence should be after the thesis start.');
  if(data.breakEnd<data.breakStart)throw new Error('The break end must be on or after its start.');
  const original=structuredClone(S.project),thesisShift=L.diffDays(data.thesisStart,original.thesisStart),reviewShift=L.diffDays(data.reviewStart,original.reviewStart);
  if(data.shiftRecords==='yes') {
    const reviewEnd=S.phases.find(p=>p.id==='review-writing')?.end;
    if(reviewEnd&&L.addDays(reviewEnd,reviewShift)>=data.thesisStart)throw new Error('This shift puts the literature report after the thesis begins. Adjust the thesis start, or choose headline dates only and edit individual stages.');
    const shift=date=>!date?date:L.addDays(date,date<original.thesisStart?reviewShift:thesisShift);
    for(const p of S.phases){p.start=shift(p.start);p.end=shift(p.end);}
    for(const m of S.milestones)if(!['passed','complete'].includes(m.status))m.date=shift(m.date);
    for(const t of S.tasks)if(t.status!=='done'){t.due=shift(t.due);t.scheduled=shift(t.scheduled);}
    for(const d of S.decisions)if(d.status==='open')d.due=shift(d.due);
  }
  for(const key of ['reviewStart','thesisStart','defence','breakStart','breakEnd'])S.project[key]=data[key];
  S.project.calendarStatus='proposed';
  const defence=S.milestones.find(m=>m.id==='defence-date');if(defence&&!['complete','passed'].includes(defence.status))defence.date=data.defence;
  const defencePhase=S.phases.find(p=>p.id==='defence');if(defencePhase){defencePhase.start=L.monday(data.defence);defencePhase.end=data.defence;}
  // A changed break removes newly conflicting allocations instead of silently planning work.
  let removed=0;for(const t of S.tasks)if(t.status!=='done'&&t.scheduled>=data.breakStart&&t.scheduled<=data.breakEnd){t.scheduled='';removed++;}
  ui.week=L.monday(S.project.reviewStart);close();changed(`Calendar updated.${removed?` ${removed} tasks unscheduled to protect the break.`:''}`);
}
async function restoreWorkspace(fd) {
  const file=fd.get('restoreFile');if(!(file instanceof File)||!file.size)throw new Error('Choose a backup file.');
  if(!fd.get('confirmed'))throw new Error('Confirm that the current workspace will be replaced.');
  await flushSave();
  if(fd.get('restoreType')==='zip') {
    const response=await request('/api/restore',{method:'POST',headers:{'Content-Type':'application/zip'},body:file});
    const result=await response.json();S=L.validateState(result.state);revision=result.revision;version=0;savedVersion=0;
  } else {
    const incoming=L.validateState(JSON.parse(await file.text()));
    const incomingFiles=incoming.papers.filter(p=>p.attachment);
    for(const p of incomingFiles) {
      let found=false;
      try{const response=await fetch(`/attachments/${encodeURIComponent(p.attachment.id)}`,{method:'HEAD'});found=response.ok;}catch{}
      if(!found){p.notes=(p.notes||'')+`\nOriginal attachment not included in JSON: ${p.attachment.name}. Reattach it or restore a ZIP backup.`;p.attachment=null;}
    }
    const response=await request('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:incoming,revision})});
    const result=await response.json();S=L.validateState(result.state);revision=result.revision;version=0;savedVersion=0;
  }
  stopTimer();timerElapsed=0;timerLogged=0;ui.timerText='';ui.week=L.monday(S.project.reviewStart);ui.focusTask=S.tasks.find(t=>t.status!=='done')?.id||'';close();go('desk');toast('Workspace restored. Previous data was backed up by the server.');
}
function exportNotes() {
  let text=`# ${S.project.title} — working notes\n\nExported ${L.today()}. Notes are working material, not bibliography entries.\n\n`;
  for(const n of S.notes){text+=`## ${n.title}\n\nType: ${n.kind}. Question: ${n.rq||'Not linked'}. Updated: ${n.updated}.\n\n${n.body}\n\n`;if(n.paperId){const p=S.papers.find(p=>p.id===n.paperId);if(p)text+=`Original publication: ${p.title}. ${p.doi?'https://doi.org/'+p.doi:p.url||'Original URL needs verification'}\n\n`;}}
  for(const c of S.chapters)text+=`## ${c.title}\n\nWriting status: ${c.status}\n\n${c.target}\n\n${c.notes||''}\n\n`;
  if(S.syntheses.length)text+='\n'+Y.synthesisMarkdown(S).replace(/^# [^\n]+\n/,'## Synthesis reasoning\n');
  L.download(`thesis-notes-${L.today()}.md`,text,'text/markdown');
}
function exportMatrix() {
  const rows=[['Paper','Authors','Year','Original URL','DOI','Bibliographic check','Question',L.extractionLabels.focus,L.extractionLabels.approach,L.extractionLabels.cost,L.extractionLabels.platform,L.extractionLabels.validation,'Limitations','Exact locator','Claim','Found how','Found via (source / query / date)'],...S.papers.map(p=>[p.title,p.authors,p.year,p.url,p.doi,p.verification,p.rq,p.focus,p.approach,p.cost,p.platform,p.validation,p.limitations,p.locator,p.claim,p.foundHow||'',SI.foundViaToText(p.foundVia).replace(/\n/g,' ; ')])];
  L.download(`literature-matrix-${L.today()}.csv`,L.csv(rows),'text/csv');
}
function exportRuns() {
  const keys=['title','condition','rq','environment','config','parameters','seed','status','version','date','hours','protocol','result','artifact','notes'];
  L.download(`experiment-log-${L.today()}.csv`,L.csv([keys,...S.experiments.map(e=>keys.map(k=>e[k]))]),'text/csv');
}
function exportBib() {
  const records=S.papers.filter(p=>p.verification==='verified');
  if(!records.length){toast('Verify a bibliographic record before exporting it.');return;}
  L.download(`thesis-checked-references.bib`,records.map(L.toBibTeX).join('\n\n')+'\n','text/plain');toast(`Exported ${records.length} checked references. Review citation formatting in your manuscript.`);
}
async function backup() {
  await flushSave();const response=await request('/api/backup');const blob=await response.blob();L.download(`thesis-workbench-${L.today()}.zip`,blob);toast('Portable backup downloaded, including uploaded files.');
}
function resetKnowledgeCamera() {
  ui.knowledgeZoom=1;ui.knowledgePanX=0;ui.knowledgePanY=0;
}
const tourUiFields=[
  'view','week','workMode','stream','rq','taskQuery','paperMode','paperTopic','paperStatus','paperQuery',
  'synthesisRq','synthesisId','noteMode','noteId','search','mobileOpen',
  'knowledgeTab','knowledgeMode','knowledgeRq','knowledgeQuery','knowledgeSelection','knowledgeEdge',
  'knowledgeTypes','knowledgeGapsOnly','knowledgeFocus','knowledgeExpanded','knowledgeZoom','knowledgePanX','knowledgePanY',
  'vaultIncludeTasks','vaultIncludeAttachments','vaultPreview','vaultSample','vaultPreviewPath','vaultError',
  'searchTopics','searchSources','searchLimit','searchManualTopic','searchTab','searchEditTopic','screenFilter','screenPage','screenQuery','screenText','screenYearFrom','screenMinQueries','screenSort','screenMinSeeds','screenOpenAbs','searchSince','snowDirection','snowPerSeed','snowTopN',
];
function captureTourWorkspace() {
  return {
    ui:structuredClone(Object.fromEntries(tourUiFields.map(key=>[key,ui[key]]))),
    scroll:Scroll.captureScrollPositions(root),
    window:{left:window.scrollX,top:window.scrollY},
  };
}
function restoreTourWorkspace(snapshot) {
  if(!snapshot)return;
  // Late preview requests from a tour must not replace the restored preview.
  vaultRequest++;vaultSampleRequest++;
  Object.assign(ui,snapshot.ui,{vaultLoading:false,vaultSampleLoading:false});
  render();Scroll.restoreScrollPositions(root,snapshot.scroll);
  window.scrollTo({...snapshot.window,behavior:'instant'});
  if(ui.view==='knowledge'&&ui.knowledgeTab==='obsidian'&&!ui.vaultPreview)loadVaultPreview();
}
function navigateTour(step) {
  const defaults={search:'',mobileOpen:false};
  if(step.view==='work')Object.assign(defaults,{stream:'',rq:'',taskQuery:''});
  if(step.view==='knowledge'&&step.ui?.knowledgeTab==='map') {
    Object.assign(defaults,{knowledgeEdge:'',knowledgeExpanded:[],knowledgeZoom:1,knowledgePanX:0,knowledgePanY:0});
  }
  const safeChanges=Object.fromEntries(Object.entries({...defaults,...step.ui}).filter(([key])=>tourUiFields.includes(key)));
  Object.assign(ui,structuredClone(safeChanges));
  go(step.view);
}
function launchTour(id='') {
  if(dialog.open){toast('Close the editor to start a tour.');return;}
  if(id)tourController.start(id);else tourController.open();
}
function selectKnowledge(key, edgeId='') {
  const graph=K.buildKnowledgeGraph(S),node=graph.nodes.find(n=>n.key===key);
  if(!node)throw new Error('That record is no longer available.');
  ui.knowledgeSelection=key;ui.knowledgeEdge=edgeId;
  if(!ui.knowledgeTypes.includes(node.type))ui.knowledgeTypes.push(node.type);
  render();
  if(matchMedia('(max-width:1200px)').matches)root.querySelector('.knowledge-inspector')?.scrollIntoView({block:'start',behavior:'instant'});
}
function knowledgeEdge(id) {
  const graph=K.buildKnowledgeGraph(S),edge=graph.edges.find(e=>e.id===id);
  if(!edge)throw new Error('That connection changed. Select its record again.');
  return {graph,edge};
}
function saveEvidenceLink(fd) {
  const candidate=K.prepareEvidenceLink(S,Object.fromEntries(fd.entries()));
  S.syntheses[S.syntheses.findIndex(s=>s.id===candidate.id)]=candidate;
  ui.knowledgeSelection=`synthesis:${candidate.id}`;ui.knowledgeEdge='';
  if(!ui.knowledgeTypes.includes('synthesis'))ui.knowledgeTypes.push('synthesis');
  if(ui.knowledgeRq&&ui.knowledgeRq!==candidate.rq)ui.knowledgeRq=candidate.rq||'';
}
function vaultQuery(extra={}) {
  return new URLSearchParams({tasks:ui.vaultIncludeTasks?'1':'0',attachments:ui.vaultIncludeAttachments?'1':'0',revision:String(revision),...extra});
}
async function loadVaultPreview() {
  const serial=++vaultRequest;
  ui.vaultLoading=true;ui.vaultError='';render();
  try {
    await flushSave();
    const response=await request(`/api/obsidian/preview?${vaultQuery()}`),result=await response.json();
    if(serial!==vaultRequest)return;
    ui.vaultPreview=result;ui.vaultSample=result.sample;ui.vaultPreviewPath=result.sample?.path||'';
  } catch(error) {
    if(serial===vaultRequest)ui.vaultError=error.status===409?'Another tab changed the saved plan. Reload the desk before exporting.':error.message;
  } finally {
    if(serial===vaultRequest){ui.vaultLoading=false;if(ui.view==='knowledge')render();}
  }
}
async function loadVaultSample(path) {
  const serial=++vaultSampleRequest;
  ui.vaultPreviewPath=path;ui.vaultSampleLoading=true;render();
  try {
    const response=await request(`/api/obsidian/preview?${vaultQuery({note:path})}`),result=await response.json();
    if(serial===vaultSampleRequest){ui.vaultSample=result.sample;ui.vaultError='';}
  } catch(error) {
    if(serial===vaultSampleRequest){ui.vaultSample=null;ui.vaultError=error.message;toast(error.message);}
  } finally {
    if(serial===vaultSampleRequest){ui.vaultSampleLoading=false;if(ui.view==='knowledge')render();}
  }
}
async function downloadVault() {
  ui.vaultExporting=true;render();
  try {
    await flushSave();
    const response=await request(`/api/obsidian/export?${vaultQuery()}`);
    const blob=await response.blob(),warnings=Number(response.headers.get('X-Obsidian-Warning-Count')||0);
    L.download(`thesis-obsidian-vault-${L.today()}.zip`,blob);
    toast(warnings?`Obsidian vault downloaded with ${warnings} notices. Review Generated/export-manifest.json.`:'Obsidian vault downloaded. Open the extracted folder as a vault.');
  } finally{ui.vaultExporting=false;render();}
}
function stopTimer() {
  if(ui.timerRunning)timerElapsed+=Date.now()-timerStart;
  ui.timerRunning=false;clearInterval(timerInterval);timerInterval=null;tickTimer();
}
function tickTimer() {
  if(!S)return;
  const elapsed=timerElapsed+(ui.timerRunning?Date.now()-timerStart:0);
  const remaining=Math.max(0,S.project.focusMinutes*60000-elapsed),minutes=Math.floor(remaining/60000),seconds=Math.floor(remaining%60000/1000);
  ui.timerText=`${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
  if($('#timer-display'))$('#timer-display').textContent=ui.timerText;
  if($('#timer-label'))$('#timer-label').textContent=ui.timerRunning?'Focus in progress':elapsed?'Paused; log your time when ready':'Ready when you are';
  if(ui.timerRunning&&remaining===0){stopTimer();toast('Focus block finished. Log the actual time and output when ready.');render();}
}
function focusTask(id) {
  if(ui.timerRunning&&focusTaskAtStart!==id){toast('Pause and log the current focus block before choosing a different action.');return;}
  if(id!==ui.focusTask){timerElapsed=0;timerLogged=0;ui.timerText='';}
  ui.focusTask=id;render();$('#focus-task-select')?.scrollIntoView({block:'center',behavior:'smooth'});toast('Focus action selected. Start the timer when you are ready.');
}
function logSession(id='') {
  stopTimer();
  const hours=timerElapsed>timerLogged?Math.round((timerElapsed-timerLogged)/3600000*100)/100:undefined;
  edit('session','',{taskId:id||focusTaskAtStart||ui.focusTask,hours:hours&&hours>.01?hours:undefined});
}
async function lookupDOI() {
  const form=$('#record-form'),doi=L.cleanDOI(form.elements.doi.value);
  if(!/^10\.\d{4,9}\/\S+$/i.test(doi)){formError('Enter a DOI such as 10.1371/journal.pone.0245066.');return;}
  const btn=dialog.querySelector('[data-action=lookup-doi]');btn.disabled=true;btn.textContent='Looking up…';
  try {
    const response=await request(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    const record=(await response.json()).message;
    const set=(key,value)=>{if(form.elements[key])form.elements[key].value=value||'';};
    set('title',record.title?.[0]);set('authors',(record.author||[]).map(a=>[a.given,a.family].filter(Boolean).join(' ')).join('; '));
    set('year',(record['published-print']||record['published-online']||record.issued)?.['date-parts']?.[0]?.[0]);
    set('venue',record['container-title']?.[0]);set('doi',record.DOI||doi);set('url',`https://doi.org/${record.DOI||doi}`);
    set('verification','unverified');set('verifiedAt','');set('verificationUrl','');set('bibtex','');
    toast('Metadata found. Review it against the original publication before marking it checked.');
  } catch(error){formError(`DOI lookup could not finish. You can add the metadata manually. ${error.message}`);}
  finally{btn.disabled=false;btn.innerHTML=`${L.icon('search')}Look up DOI`;}
}
function confirmDelete(kind,id) {
  const item=S[collection[kind]].find(x=>x.id===id);
  const message=['paper','experiment'].includes(kind)
    ?`Delete “${item?.title||'this record'}”? Synthesis notes will keep a missing-source warning so you can review their arguments. Uploaded files remain in the local backup store.`
    :`Delete “${item?.title||item?.output||'this record'}”? Links to it will be cleared. Uploaded files are retained in the local backup store.`;
  open(F.confirmForm('Delete this record?',message,'perform-delete',id,kind));
}
function deleteRecord(kind,id) {
  const key=collection[kind];S[key]=S[key].filter(x=>x.id!==id);
  for(const task of S.tasks){
    if(kind==='task')task.dependencies=(task.dependencies||[]).filter(v=>v!==id);
    if(kind==='paper'&&task.paperId===id)task.paperId='';
    if(kind==='milestone'&&task.milestoneId===id)task.milestoneId='';
    if(kind==='synthesis'&&task.synthesisId===id)task.synthesisId='';
  }
  if(kind==='paper')for(const n of S.notes)if(n.paperId===id)n.paperId='';
  if(kind==='task')for(const s of S.sessions)if(s.taskId===id)s.taskId='';
  recalculateActualHours();close();changed('Record deleted.');
}
function showRecovery() {
  open(`<div class="dialog-head"><h2 id="dialog-title">Keep your edits before reloading</h2><button class="icon-btn" data-action="close-dialog" aria-label="Close">${L.icon('close')}</button></div><div class="dialog-body"><p>Another tab saved a newer version. Your current edits are still here. Download them as JSON, then reload the saved workspace. You can import or manually combine the downloaded edits afterwards.</p></div><div class="dialog-foot"><button class="btn" data-action="export-json">Download my edits</button><button class="btn primary" data-action="reload-state">Reload saved workspace</button></div>`);
}
async function loadSearchData() {
  try {
    const [config,status,runs,relevance,included]=await Promise.all(['/api/search/config','/api/search/status','/api/search/runs','/api/search/relevance','/api/search/included'].map(u=>request(u).then(r=>r.json())));
    searchData={config,status,runs:runs.runs,relevance,included:included.included,abstracts:searchData.abstracts||{},error:'',edit:searchData.edit||{draft:null},screen:searchData.screen||null};
    if(!searchData.edit.draft&&ui.searchTab==='edit')searchData.edit.draft=SR.draftFromConfig(config);
    if(ui.searchTopics===null)ui.searchTopics=config.topics.map(t=>t.id);
    if(!ui.sourcesInit){ui.sourcesInit=true;ui.searchSources=config.sources.filter(s=>s.available!==false).map(s=>s.id);}
    ui.searchSources=ui.searchSources.filter(id=>config.sources.some(s=>s.id===id&&s.available!==false));
    if(!ui.searchManualTopic)ui.searchManualTopic=config.topics[0]?.id||'';
    if(status.state==='running')startSearchPolling();
  } catch(error) {searchData={config:null,status:null,runs:[],edit:{draft:null},relevance:null,screen:null,error:`The search service could not be reached: ${error.message}. Restart the server to load the new version.`};}
  if(ui.view==='searchrun')render();
}
function startSearchPolling() {
  if(searchPoll)return;
  searchPoll=setInterval(async()=>{
    try {
      searchData.status=await request('/api/search/status').then(r=>r.json());
      if(searchData.status.state!=='running') {
        clearInterval(searchPoll);searchPoll=null;
        searchData.runs=(await request('/api/search/runs').then(r=>r.json())).runs;
        const final=searchData.status.state;
        const m=searchData.status.merged||{};
        searchData.screen=null;await refreshRelevance();
        toast(final==='done'?(m.added!==undefined?`${searchData.status.kind==='snowball'?'The snowball':'The search'} finished: ${m.added} new records in the screening list${m.decided?`, ${m.decided} already had your decision`:''}${m.dropped?`, ${m.dropped} left out by a changed query`:''}. Open Screen & relevance.`:'The search finished.'):final==='cancelled'?'The search stopped early. Its results so far are kept.':'The search failed: '+(searchData.status.error||'unknown error'));
      }
      if(ui.view==='searchrun')render();
    } catch(error) {clearInterval(searchPoll);searchPoll=null;}
  },1500);
}
function searchEditState() {return searchData.config&&searchData.edit?.draft?SR.editState(searchData.edit.draft,searchData.config):{dirty:false,valid:true,problems:{}};}
function searchEditDirty() {return searchEditState().dirty;}
function editTopic() {
  const topics=searchData.edit?.draft?.topics||[];
  return topics.find(t=>t.id===ui.searchEditTopic)||topics[0];
}
async function saveSearchQueries() {
  const state=searchEditState();
  if(!state.dirty||!state.valid)return;
  try {
    const before=new Set(searchData.config.topics.map(t=>t.id));
    const result=await request('/api/search/queries',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({topics:state.topics,baseRevision:searchData.config.revision})}).then(r=>r.json());
    searchData.edit.draft=null;
    await loadSearchData();
    searchData.edit.draft=SR.draftFromConfig(searchData.config);
    const now=new Set(searchData.config.topics.map(t=>t.id));
    ui.searchTopics=[...(ui.searchTopics||[]).filter(id=>now.has(id)),...[...now].filter(id=>!before.has(id))];
    toast(result.changed?`Saved revision ${result.revision}. ${result.summary}`:'Nothing had changed.');
    render();
  } catch(error) {
    toast(error.message);
    if(error.status===409){searchData.edit.draft=null;await loadSearchData();}
  }
}
function updateQueryEditorDom(qid) {
  const q=editTopic()?.queries.find(x=>x.id===qid);if(!q)return;
  const parsed=SR.textToGroups(q.text),state=searchEditState();
  const err=document.querySelector(`[data-qerr="${CSS.escape(qid)}"]`),pre=document.querySelector(`[data-preview="${CSS.escape(qid)}"]`);
  if(err)err.textContent=state.problems[qid]||'';
  if(pre)pre.textContent=parsed.error?'':SR.stringsForGroups(parsed.groups).scopus;
  const bar=document.getElementById('search-edit-bar');
  if(bar)bar.innerHTML=SR.searchEditBar(state,searchData.config.running||searchData.status?.state==='running');
}
async function loadScreen() {
  searchData.screen={records:null};
  try {
    const result=await request('/api/search/pool').then(r=>r.json());
    searchData.screen={records:result.records};
  } catch(error){searchData.screen={records:[]};toast(error.message);}
  if(ui.view==='searchrun')render();
}
async function refreshRelevance() {
  try{searchData.relevance=await request('/api/search/relevance').then(r=>r.json());searchData.included=(await request('/api/search/included').then(r=>r.json())).included;if(ui.view==='searchrun')render();}catch{}
}
function screenScope() {
  const records=searchData.screen?.records||[];
  return SS.filterRecords(records,ui.screenFilter,{query:ui.screenQuery,text:ui.screenText,yearFrom:ui.screenYearFrom,minQueries:ui.screenMinQueries,sort:ui.screenSort});
}
async function bulkExclude(reason) {
  const records=searchData.screen?.records;if(!records)return;
  const targets=screenScope().map(x=>x.r).filter(r=>!r.decision);
  if(!targets.length)return;
  let done=0;
  try {
    for(let i=0;i<targets.length;i+=400) {
      const chunk=targets.slice(i,i+400);
      await request('/api/search/pool/decisions',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({changes:chunk.map(r=>({key:r.key,decision:'exclude',reason}))})});
      for(const r of chunk)Object.assign(r,{decision:'exclude',reason});
      done+=chunk.length;
    }
    toast(`Excluded ${done} records.`);
  } catch(error){toast(`Stopped after ${done} of ${targets.length}: ${error.message}`);}
  await refreshRelevance();render();
}
async function decideRecord(index,decision,reason='') {
  const records=searchData.screen?.records,record=records?.[Number(index)];
  if(!record)return;
  const previous={decision:record.decision,reason:record.reason};
  Object.assign(record,{decision,reason:decision==='exclude'?reason:''});render();
  try {
    await request('/api/search/pool/decisions',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({changes:[{key:record.key,decision:record.decision,reason:record.reason}]})});
    await refreshRelevance();
  } catch(error) {
    Object.assign(record,previous);render();toast(`Could not save the decision: ${error.message}`);
  }
}
async function runSearch() {
  const topics=ui.searchTopics||[],sources=ui.searchSources,limit=Number(ui.searchLimit);
  if(!topics.length||!sources.length){toast('Choose at least one topic and one database.');return;}
  try {
    searchData.status=await request('/api/search/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topics,sources,limit,since:ui.searchSince||undefined})}).then(r=>r.json());
    startSearchPolling();render();
  } catch(error){toast(error.message);}
}
async function runSnowball() {
  try {
    searchData.status=await request('/api/search/snowball',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({direction:ui.snowDirection,perSeedLimit:Number(ui.snowPerSeed),topN:Number(ui.snowTopN)})}).then(r=>r.json());
    startSearchPolling();render();
  } catch(error){toast(error.message);}
}
async function toggleAbstract(index) {
  const record=searchData.screen?.records?.[Number(index)];
  if(!record)return;
  const open=new Set(ui.screenOpenAbs||[]);
  if(open.has(record.key)){open.delete(record.key);ui.screenOpenAbs=[...open];render();return;}
  open.add(record.key);ui.screenOpenAbs=[...open];
  if(!searchData.abstracts[record.key]) {
    searchData.abstracts[record.key]={loading:true};render();
    try {
      const result=await request(`/api/search/abstract?key=${encodeURIComponent(record.key)}`).then(r=>r.json());
      searchData.abstracts[record.key]={text:result.abstract};
    } catch(error){delete searchData.abstracts[record.key];searchData.abstracts[record.key]={error:`Could not load the abstract: ${error.message}`};}
  }
  render();
}
async function syncScreening() {
  try {
    const decisions=(await request('/api/search/decisions').then(r=>r.json())).decisions;
    const result=SI.syncWithScreening(S,decisions);
    if(!searchData.screen?.records)await loadScreen();
    const date=L.today();
    const missing=SI.missingIncluded(S,searchData.screen?.records||[]);
    const added=missing.length?SI.importCandidates(S,SI.candidatesFromRows(missing,{date,skipExcluded:true,only:['include']}),{date,label:'Screening list'}).added:0;
    changed(`Library synced with your screening: ${result.included+added} included, ${result.candidates} hidden as search candidates, ${result.excluded} excluded${added?` (${added} added)`:''}.${result.kept?` ${result.kept} papers you are reading or have worked on were left as they are.`:''}`);
  } catch(error){toast(error.message);}
}
async function tidyPapers() {
  let config=searchData.config;
  if(!config){try{config=await request('/api/search/config').then(r=>r.json());}catch{config=null;}}
  const result=SI.tidyLibrary(S,config?.topics);
  if(!result.tagged&&!result.typed){toast('Nothing to tidy: every paper that can be tagged already is.');return;}
  changed(`Tagged ${result.tagged} papers with a topic and marked ${result.typed} as preprints.`);
}
async function logSearchRun(runId) {
  const meta=await request(`/api/search/runs/${encodeURIComponent(runId)}`).then(r=>r.json());
  const entries=SR.logEntriesFromRun(S,meta,searchData.config?.topics);
  if(!entries.length){toast('Every query of this run is already in the Search log.');return;}
  S.searches.push(...entries);
  changed(`Logged ${entries.length} searches from run ${runId}. Fill in screened and retained after screening.`);
}
async function confirmAddToLibrary() {
  if(!searchData.screen?.records)await loadScreen();
  open(SS.importForm(SS.countDecisions(searchData.screen.records)));
}
async function addToLibrary(mode='include') {
  if(!searchData.screen?.records)await loadScreen();
  const date=L.today();
  const candidates=SI.candidatesFromRows(searchData.screen.records,{date,skipExcluded:true,only:mode==='maybe'?['include','maybe']:['include']});
  const {added,known}=SI.importCandidates(S,candidates,{date,label:'Screening list'});
  close();ui.view='papers';ui.paperMode='cards';changed(`Added ${added} papers to the library. ${known} were already there and gained provenance. All stay unverified.`);
}
function searchStringFor(token) {
  const [queryId,kind]=token.split('|');
  for(const topic of searchData.config?.topics||[])for(const q of topic.queries)if(q.id===queryId)return {text:q.strings[kind],topic,queryId};
  return null;
}
async function action(event) {
  const btn=event.target.closest('[data-action]');if(!btn)return;
  const act=btn.dataset.action,id=btn.dataset.id||'',kind=btn.dataset.kind||'';
  try {
    if(act==='go'){go(id);return;}
    if(act==='take-tour'){launchTour();return;}
    if(act==='start-tour'){launchTour(id);return;}
    if(act==='mobile-menu'){ui.mobileOpen=!ui.mobileOpen;render();return;}
    if(act==='close-dialog'){close();return;}
    if(act==='knowledge-tab'){ui.knowledgeTab=id;render();if(id==='obsidian'&&!ui.vaultPreview)await loadVaultPreview();return;}
    if(act==='open-knowledge'){
      ui.knowledgeTab='map';ui.knowledgeSelection=id;ui.knowledgeEdge='';ui.knowledgeQuery='';ui.knowledgeGapsOnly=false;ui.knowledgeRq='';ui.knowledgeFocus=true;
      const node=K.buildKnowledgeGraph(S).nodes.find(n=>n.key===id);
      if(node&&!ui.knowledgeTypes.includes(node.type))ui.knowledgeTypes.push(node.type);
      resetKnowledgeCamera();go('knowledge');return;
    }
    if(act==='knowledge-mode'){ui.knowledgeMode=id;render();return;}
    if(act==='knowledge-type'){
      ui.knowledgeTypes=ui.knowledgeTypes.includes(id)?ui.knowledgeTypes.filter(type=>type!==id):[...ui.knowledgeTypes,id];
      resetKnowledgeCamera();render();return;
    }
    if(act==='knowledge-select'){
      const keyboardNode=event.target.closest('[data-node-key]');
      selectKnowledge(id);
      if(keyboardNode&&!matchMedia('(max-width:1200px)').matches)[...root.querySelectorAll('[data-node-key]')].find(el=>el.dataset.nodeKey===id)?.focus({preventScroll:true});
      return;
    }
    if(act==='knowledge-edge'){const {edge}=knowledgeEdge(id);selectKnowledge(edge.synthesisId?`synthesis:${edge.synthesisId}`:edge.target,id);return;}
    if(act==='knowledge-clear'){ui.knowledgeSelection='';ui.knowledgeEdge='';ui.knowledgeFocus=false;render();return;}
    if(act==='knowledge-focus'){
      if(!ui.knowledgeSelection){const {visible}=K.visibleKnowledge(S,ui);ui.knowledgeSelection=visible.nodes.find(n=>n.type==='synthesis')?.key||visible.nodes.find(n=>n.type==='question')?.key||'';}
      ui.knowledgeFocus=!ui.knowledgeFocus;resetKnowledgeCamera();render();return;
    }
    if(act==='knowledge-expand'){ui.knowledgeExpanded=[...new Set([...ui.knowledgeExpanded,id])];render();return;}
    if(act==='knowledge-zoom'){ui.knowledgeZoom=Math.max(.5,Math.min(2.5,(ui.knowledgeZoom||1)*(id==='in'?1.2:1/1.2)));render();return;}
    if(act==='knowledge-fit'){resetKnowledgeCamera();ui.knowledgeExpanded=[];render();return;}
    if(act==='knowledge-reset'){
      Object.assign(ui,{knowledgeRq:'',knowledgeQuery:'',knowledgeGapsOnly:false,knowledgeFocus:false,knowledgeExpanded:[],knowledgeTypes:['question','paper','synthesis','experiment','chapter']});
      resetKnowledgeCamera();render();return;
    }
    if(act==='knowledge-edit'){
      const split=id.indexOf(':'),type=id.slice(0,split),recordId=id.slice(split+1);
      if(type==='question'){const question=S.project.rq.find(q=>q.id===recordId);if(recordId&&!question)throw new Error('That question is no longer available.');open(K.questionForm(S,question||{}));}
      else if(formBuilders[type])edit(type,recordId);
      return;
    }
    if(act==='knowledge-new-synthesis'){
      const graph=K.buildKnowledgeGraph(S),node=graph.nodes.find(n=>n.key===(id.includes(':')?id:ui.knowledgeSelection));
      const defaults={rq:S.project.rq.some(q=>q.id===id)?id:node?.type==='question'?node.id:ui.knowledgeRq||node?.rqIds?.[0]||'',status:'draft',paperSources:[],experimentIds:[]};
      if(node?.type==='paper') {
        const paper=S.papers.find(p=>p.id===node.id);defaults.paperSources=[{paperId:node.id,role:'context',locator:paper?.locator||'',summary:paper?.claim||''}];
      }
      if(node?.type==='chapter')defaults.chapterId=node.id;
      if(node?.type==='experiment')defaults.experimentIds=[node.id];
      edit('synthesis','',defaults);return;
    }
    if(act==='knowledge-link'){
      if(!S.syntheses.length){toast('Add an argument, then link the evidence it uses.');return;}
      const selected=K.buildKnowledgeGraph(S).nodes.find(n=>n.key===(id.includes(':')?id:ui.knowledgeSelection));
      const synthesisId=S.syntheses.some(s=>s.id===id)?id:selected?.type==='synthesis'?selected.id:'';
      const evidenceKey=['paper','experiment'].includes(selected?.type)?selected.key:'';
      open(K.evidenceLinkForm(S,{synthesisId,evidenceKey}));return;
    }
    if(act==='knowledge-edit-link'){
      const {edge}=knowledgeEdge(id);
      open(K.evidenceLinkForm(S,{synthesisId:edge.synthesisId,sourceIndex:edge.sourceIndex,
        originalType:edge.relation==='experimental-record'?'experiment':'',originalId:edge.relation==='experimental-record'?edge.source.slice('experiment:'.length):''}));
      return;
    }
    if(act==='knowledge-remove-link'){
      const {graph,edge}=knowledgeEdge(id);pendingUnlink={...edge};
      open(K.unlinkForm(edge,graph.nodes.find(n=>n.key===edge.source)?.title||'this evidence record'));return;
    }
    if(act==='knowledge-confirm-remove'){
      if(!pendingUnlink||pendingUnlink.id!==id)throw new Error('Open the evidence link again before removing it.');
      const candidate=K.prepareEvidenceUnlink(S,pendingUnlink);
      S.syntheses[S.syntheses.findIndex(s=>s.id===candidate.id)]=candidate;
      pendingUnlink=null;ui.knowledgeSelection=`synthesis:${candidate.id}`;ui.knowledgeEdge='';close();changed('Evidence link removed.');return;
    }
    if(act==='knowledge-export-graph'){
      L.download(`thesis-evidence-graph-${L.today()}.json`,JSON.stringify({schemaVersion:1,project:S.project.title,exportedAt:new Date().toISOString(),...K.buildKnowledgeGraph(S)},null,2)+'\n','application/json');return;
    }
    if(act==='vault-refresh'){await loadVaultPreview();return;}
    if(act==='vault-select-note'){await loadVaultSample(id);return;}
    if(act==='vault-download'){await downloadVault();return;}
    if(act.startsWith('edit-')&&formBuilders[act.slice(5)]){edit(act.slice(5),id);return;}
    if(act.startsWith('add-')&&formBuilders[act.slice(4)]){edit(act.slice(4),'');return;}
    if(act==='add-task-status'){edit('task','',{status:id});return;}
    if(act==='toggle-task'){const t=S.tasks.find(t=>t.id===id);moveTask(id,t.status==='done'?'backlog':'done');return;}
    if(act==='week-prev'||act==='week-next'){ui.week=L.addDays(ui.week,act==='week-prev'?-7:7);render();return;}
    if(act==='week-now'){ui.week=L.monday(L.today());render();return;}
    if(act==='work-mode'){ui.workMode=id;render();return;}
    if(act==='paper-mode'){ui.paperMode=id;render();return;}
    if(act==='synthesis-question'){ui.synthesisRq=id;ui.synthesisId='';render();return;}
    if(act==='select-synthesis'){ui.synthesisId=id;render();return;}
    if(act==='show-synthesis'){
      const note=S.syntheses.find(s=>s.id===id);
      if(!note)throw new Error('That synthesis note is no longer available.');
      ui.synthesisRq=note.rq||'';ui.synthesisId=id;go('synthesis');return;
    }
    if(act==='question-synthesis'){ui.synthesisRq=id;ui.synthesisId='';go('synthesis');return;}
    if(act==='new-synthesis'){
      ui.view='synthesis';
      const question=ui.synthesisRq&&S.project.rq.some(q=>q.id===ui.synthesisRq)?ui.synthesisRq:'';
      edit('synthesis','',{rq:id||question,status:'draft',paperSources:[],experimentIds:[]});
      return;
    }
    if(act==='paper-synthesis'){
      const paper=S.papers.find(p=>p.id===id);
      if(!paper)throw new Error('That paper is no longer in the library.');
      ui.view='synthesis';ui.synthesisRq=paper.rq||'';ui.synthesisId='';
      edit('synthesis','',{rq:paper.rq||'',status:'draft',title:`Compare: ${paper.title}`,
        paperSources:[{paperId:paper.id,role:'context',locator:paper.locator||'',summary:paper.claim||''}],experimentIds:[]});
      return;
    }
    if(act==='chapter-synthesis'){
      ui.view='synthesis';ui.synthesisId='';
      edit('synthesis','',{chapterId:id,rq:ui.synthesisRq||'',status:'draft',paperSources:[],experimentIds:[]});
      return;
    }
    if(act==='synthesis-task'){
      const note=S.syntheses.find(s=>s.id===id);
      if(!note)throw new Error('That synthesis note is no longer available.');
      const ready=Y.synthesisChecks(S,note).ready;
      edit('task','',{title:note.nextAction||`Develop evidence for: ${note.title}`,
        stream:ready?'writing':'literature',status:'next',rq:note.rq||'',
        synthesisId:note.id,definition:ready?'Complete the named writing output and check it against the linked publications and experiments.':'Resolve the synthesis evidence checks and record the comparison or missing source.',hours:1});
      return;
    }
    if(act==='synthesis-writing'){
      ui.noteMode='chapters';go('notes');
      const card=[...document.querySelectorAll('[data-chapter-id]')].find(el=>el.dataset.chapterId===id);
      card?.scrollIntoView({block:'center'});
      return;
    }
    if(act==='export-synthesis'){
      const selected=id?S.syntheses.find(s=>s.id===id):null;
      if(id&&!selected)throw new Error('That synthesis note is no longer available.');
      if(!id&&!S.syntheses.length){toast('Add a synthesis note before exporting working notes.');return;}
      L.download(`thesis-synthesis-${L.today()}.md`,Y.synthesisMarkdown(S,selected?[selected]:S.syntheses),'text/markdown');
      return;
    }
    if(act==='proposal-select'){ui.proposalId=id;ui.view='proposal';render();return;}
    if(act==='add-proposal'){edit('proposal','');return;}
    if(act==='edit-proposal'){edit('proposal',id);return;}
    if(act==='proposal-up'||act==='proposal-down'){
      const list=S.proposalSections||[],at=list.findIndex(x=>x.id===id),to=at+(act==='proposal-up'?-1:1);
      if(at<0||to<0||to>=list.length)return;
      [list[at],list[to]]=[list[to],list[at]];ui.proposalId=id;changed('Section moved.');return;
    }
    if(act==='proposal-export'){L.download(`working-proposal-${L.today()}.md`,P.proposalMarkdown(S),'text/markdown');return;}
    if(act==='proposal-load'){
      const starter=await loadProposalStarter();
      if(P.applyStarter(S,starter)){ui.proposalId='';changed('Inserted a standard outline.');}
      else toast(S.proposalSections?.length?'The proposal already has sections.':'The outline could not be loaded.');
      return;
    }
    if(act==='search-tab'){
      ui.searchTab=id;
      if(id==='screen'){await refreshRelevance();await loadScreen();}
      else if(id==='edit')await refreshRelevance();
      if(id==='edit'&&searchData.config&&!searchData.edit.draft){searchData.edit.draft=SR.draftFromConfig(searchData.config);}
      render();return;
    }
    if(act==='screen-filter'){ui.screenFilter=id;ui.screenPage=0;render();return;}
    if(act==='screen-query'){ui.screenQuery=id;ui.screenFilter='undecided';ui.screenPage=0;ui.searchTab='screen';render();window.scrollTo({top:document.querySelector('.search-screening')?.offsetTop-80||0,behavior:'instant'});return;}
    if(act==='screen-clear-filters'){Object.assign(ui,{screenQuery:'',screenText:'',screenYearFrom:'',screenMinQueries:false,screenMinSeeds:0,screenSort:'list',screenPage:0});render();return;}
    if(act==='screen-bulk-ask'){const reason=$('#screen-bulk-reason')?.value||'X2',n=screenScope().filter(({r})=>!r.decision).length;if(n)open(SS.bulkForm(n,reason));return;}
    if(act==='perform-screen-bulk'){close();await bulkExclude(id);return;}
    if(act==='screen-page'){ui.screenPage=Math.max(0,(ui.screenPage||0)+Number(id));render();window.scrollTo({top:document.querySelector('.search-screening')?.offsetTop-80||0,behavior:'instant'});return;}
    if(act==='screen-include'||act==='screen-maybe'||act==='screen-exclude'){await decideRecord(id,act.slice(7));return;}
    if(act==='screen-clear'){await decideRecord(id,'');return;}
    if(act==='search-edit-save'){await saveSearchQueries();return;}
    if(act==='search-edit-discard'){searchData.edit.draft=SR.draftFromConfig(searchData.config);render();toast('Discarded your unsaved changes.');return;}
    if(act==='search-query-add'){
      const topic=editTopic();if(!topic)return;
      if(topic.queries.length>=SR.LIMITS.queries){toast(`A topic holds at most ${SR.LIMITS.queries} queries.`);return;}
      const qid=SR.nextQueryId(topic);topic.queries.push({id:qid,text:''});render();
      document.querySelector(`.query-groups[data-qid="${CSS.escape(qid)}"]`)?.focus();return;
    }
    if(act==='search-query-delete'){
      const runs=(searchData.config.used||{})[id]||[];
      open(F.confirmForm('Delete this query?',runs.length?`${id} ran in ${runs.length} run(s). Its ID stays in your Search log and paper provenance, but you can no longer re-run it. Delete it from the query set anyway?`:`Delete ${id} from the query set? The change applies when you save.`,'perform-query-delete',id,''));return;
    }
    if(act==='perform-query-delete'){const topic=editTopic();if(topic)topic.queries=topic.queries.filter(q=>q.id!==id);close();render();return;}
    if(act==='search-topic-add'){open(F.searchTopicForm());return;}
    if(act==='search-topic-edit'){const t=editTopic();if(t)open(F.searchTopicForm(t));return;}
    if(act==='search-topic-delete'){
      const t=searchData.edit.draft.topics.find(x=>x.id===id);if(!t)return;
      if(searchData.edit.draft.topics.length<=1){toast('The query set needs at least one topic.');return;}
      const ran=t.queries.filter(q=>(searchData.config.used||{})[q.id]).length;
      open(F.confirmForm('Delete this topic?',`Delete topic ${t.id} and its ${t.queries.length} queries${ran?`, ${ran} of which ran before and are in your logs`:''}? The change applies when you save.`,'perform-topic-delete',id,''));return;
    }
    if(act==='perform-topic-delete'){
      searchData.edit.draft.topics=searchData.edit.draft.topics.filter(t=>t.id!==id);ui.searchEditTopic='';close();render();return;
    }
    if(act==='search-reload'){await loadSearchData();return;}
    if(act==='search-topic'){const set=new Set(ui.searchTopics||[]);set.has(id)?set.delete(id):set.add(id);ui.searchTopics=[...set];render();return;}
    if(act==='search-topics-all'){ui.searchTopics=(searchData.config?.topics||[]).map(t=>t.id);render();return;}
    if(act==='search-topics-none'){ui.searchTopics=[];render();return;}
    if(act==='search-source'){const set=new Set(ui.searchSources);set.has(id)?set.delete(id):set.add(id);ui.searchSources=[...set];render();return;}
    if(act==='search-run'){await runSearch();return;}
    if(act==='snowball-run'){await runSnowball();return;}
    if(act==='search-arxiv-reset'){await request('/api/search/arxiv/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});await loadSearchData();toast('arXiv will be tried again on the next search. Its terms allow one request every three seconds. If it refuses again, wait before retrying.');return;}
    if(act==='tidy-papers'){await tidyPapers();return;}
    if(act==='screen-abstract'){await toggleAbstract(id);return;}
    if(act==='screen-add-library'){await confirmAddToLibrary();return;}
    if(act==='perform-import-run'){close();await addToLibrary(id);return;}
    if(act==='sync-screening'){await syncScreening();return;}
    if(act==='search-since-clear'){ui.searchSince='';render();return;}
    if(act==='search-since-last'){const last=searchData.runs.find(r=>r.kind!=='snowball');if(last?.startedUtc){ui.searchSince=last.startedUtc.slice(0,10);render();}else toast('There is no earlier run to start from.');return;}
    if(act==='search-cancel'){try{searchData.status=await request('/api/search/cancel',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.json());render();}catch(error){toast(error.message);}return;}
    if(act==='search-log-run'){await logSearchRun(id);return;}
    if(act==='search-copy'){
      const found=searchStringFor(id);if(!found)return;
      try{await navigator.clipboard.writeText(found.text);toast(`Copied the ${id.split('|')[1]} string for ${found.queryId}.`);}catch{toast('Copy was blocked by the browser. Select the string and copy it by hand.');}
      return;
    }
    if(act==='search-log-manual'){
      const found=searchStringFor(id);if(!found)return;
      edit('search','',{database:'Scopus',topic:`${found.topic.id} ${found.topic.name}`,query:found.text,scope:'',notes:`Query ${found.queryId}, run by hand. Record the total hits, then screening counts.`});
      return;
    }
    if(act==='note-mode'){ui.noteMode=id;render();return;}
    if(act==='select-note'){ui.noteId=id;render();return;}
    if(act==='go-decisions'){ui.noteMode='decisions';go('notes');return;}
    if(act==='focus-task'){focusTask(id);return;}
    if(act==='timer-toggle'){
      if(ui.timerRunning){stopTimer();render();return;}
      if(timerElapsed>=S.project.focusMinutes*60000){timerElapsed=0;timerLogged=0;}
      ui.focusTask=$('#focus-task-select')?.value||ui.focusTask;
      focusTaskAtStart=ui.focusTask;timerStart=Date.now();ui.timerRunning=true;
      timerInterval=setInterval(tickTimer,500);render();return;
    }
    if(act==='log-session'){logSession(id);return;}
    if(act==='duplicate-note'){const n=S.notes.find(n=>n.id===id);ui.noteMode='notes';edit('note','',{...n,id:'',title:`${n.title} — my note`,kind:n.kind==='template'?'reading':n.kind});return;}
    if(act==='paper-note'){const p=S.papers.find(p=>p.id===id);ui.noteMode='notes';ui.view='notes';edit('note','',{title:`Reading: ${p.title}`,kind:'reading',paperId:id,rq:p.rq,body:'Claim in my words:\n\nExact evidence and locator:\n\nLimitations:\n\nHow this informs my thesis:\n\nNext action:'});return;}
    if(act==='paper-task'){const p=S.papers.find(p=>p.id===id);edit('task','',{title:`Read and extract: ${p.title}`,stream:'literature',paperId:id,rq:p.rq,hours:2,status:'next',definition:'Comparison row has a claim, exact locator, validation scope, and limitation.'});return;}
    if(act==='chapter-note'){edit('note','',{kind:'evidence',chapterId:id,title:'Evidence for '+S.chapters.find(c=>c.id===id)?.title});return;}
    if(act==='edit-calendar'){open(F.calendarForm(S));return;}
    if(act==='generate-sweep'){open(F.sweepForm(S));return;}
    if(act==='import-bib'){open(F.bibForm());return;}
    if(act==='import-search'){open(F.searchImportForm());return;}
    if(act==='lookup-doi'){await lookupDOI();return;}
    if(act==='export-matrix'){exportMatrix();return;}
    if(act==='export-runs'){exportRuns();return;}
    if(act==='export-bib'){exportBib();return;}
    if(act==='export-notes'){exportNotes();return;}
    if(act==='export-json'){L.download(`thesis-plan-${L.today()}.json`,JSON.stringify(S,null,2)+'\n','application/json');return;}
    if(act==='backup'){btn.disabled=true;await backup();return;}
    if(act==='restore'||act==='import-json'){open(F.restoreForm(act==='restore'?'zip':'json'));return;}
    if(act==='delete-record'){confirmDelete(kind,id);return;}
    if(act==='perform-delete'){deleteRecord(kind,id);return;}
    if(act==='save-status'){if(conflict)showRecovery();else if(saveError)await flushSave();return;}
    if(act==='reload-state'){if(conflict){close();conflict=false;saveError='';version=savedVersion;await boot(true);}return;}
  } catch(error){toast(error.message);if(dialog.open)formError(error.message);}
  finally{if(btn.isConnected&&act==='backup')btn.disabled=false;}
}
document.addEventListener('click',action);
document.addEventListener('submit',event=>{
  if(event.target.id==='record-form')submitRecord(event);
  if(event.target.id==='settings-form'){
    event.preventDefault();const fd=new FormData(event.target),weekly=Number(fd.get('weeklyHours')),wip=Number(fd.get('wipLimit')),minutes=Number(fd.get('focusMinutes'));
    if(wip<S.tasks.filter(t=>['doing','blocked'].includes(t.status)).length){toast('The new limit is below your current active count. Defer or finish active tasks first.');return;}
    Object.assign(S.project,{weeklyHours:weekly,wipLimit:wip,focusMinutes:minutes,capacityStatus:'Personal capacity selected in settings.'});changed('Settings saved.');
  }
});
document.addEventListener('input',event=>{
  const el=event.target;
  if(el.id==='global-search'){
    ui.search=el.value;ui.view=ui.search.trim()?'search':'desk';render();return;
  }
  if(el.id==='task-filter'){ui.taskQuery=el.value;render();}
  if(el.id==='paper-filter'){ui.paperQuery=el.value;render();}
  if(el.id==='screen-text'){ui.screenText=el.value;ui.screenPage=0;render();return;}
  if(el.id==='screen-year'){ui.screenYearFrom=el.value;ui.screenPage=0;render();return;}
  if(el.classList?.contains('query-groups')){
    const q=editTopic()?.queries.find(x=>x.id===el.dataset.qid);
    if(q){q.text=el.value;updateQueryEditorDom(q.id);}
    return;
  }
  if(el.id==='snow-per-seed'){ui.snowPerSeed=Math.max(1,Math.min(200,Math.round(Number(el.value))||100));}
  if(el.id==='snow-top'){ui.snowTopN=Math.max(1,Math.min(500,Math.round(Number(el.value))||150));}
  if(el.id==='search-limit'){ui.searchLimit=Math.max(1,Math.min(5000,Math.round(Number(el.value))||50));}
  if(el.id==='knowledge-search'){ui.knowledgeQuery=el.value;ui.knowledgeFocus=false;resetKnowledgeCamera();render();}
  if(el.id==='compute-hours'||el.id==='compute-slots'){
    ui.computeHours=$('#compute-hours')?.value||'';ui.computeSlots=$('#compute-slots')?.value||1;
    $('#compute-answer').textContent=V.computeAnswer(S,ui);
  }
});
document.addEventListener('change',event=>{
  const el=event.target,map={'stream-filter':'stream','rq-filter':'rq','paper-topic-filter':'paperTopic','paper-status-filter':'paperStatus'};
  if(el.id==='search-since'){ui.searchSince=el.value;render();return;}
  if(el.id==='snow-direction'){ui.snowDirection=el.value;render();return;}
  if(el.id==='screen-query'){ui.screenQuery=el.value;ui.screenPage=0;render();return;}
  if(el.id==='screen-sort'){ui.screenSort=el.value;ui.screenPage=0;render();return;}
  if(el.id==='screen-seeds'){ui.screenMinSeeds=Number(el.value)||0;ui.screenPage=0;render();return;}
  if(el.id==='screen-multi'){ui.screenMinQueries=el.checked;ui.screenPage=0;render();return;}
  if(el.id?.startsWith('screen-reason-')){const i=el.id.slice('screen-reason-'.length),r=searchData.screen?.records?.[Number(i)];if(r)decideRecord(i,'exclude',el.value);return;}
  if(el.id==='search-edit-topic'){ui.searchEditTopic=el.value;render();return;}
  if(el.id==='search-manual-topic'){ui.searchManualTopic=el.value;render();return;}
  if(el.id==='knowledge-question'){ui.knowledgeRq=el.value;ui.knowledgeSelection=null;ui.knowledgeEdge='';ui.knowledgeFocus=false;resetKnowledgeCamera();render();return;}
  if(el.id==='knowledge-gaps'){ui.knowledgeGapsOnly=el.checked;ui.knowledgeFocus=false;resetKnowledgeCamera();render();return;}
  if(el.id==='knowledge-evidence-record'){K.updateEvidenceForm(el.form);return;}
  if(el.id==='vault-tasks'||el.id==='vault-attachments'){
    ui[el.id==='vault-tasks'?'vaultIncludeTasks':'vaultIncludeAttachments']=el.checked;
    ui.vaultPreview=null;ui.vaultSample=null;vaultSampleRequest++;loadVaultPreview();return;
  }
  if(el.form?.dataset.kind==='calendar') {
    if(['defence','breakStart','breakEnd'].includes(el.name))el.dataset.manualDate='true';
    if(el.name==='thesisStart'&&el.value) {
      const delta=L.diffDays(el.value,S.project.thesisStart);
      for(const name of ['defence','breakStart','breakEnd'])if(!el.form.elements[name].dataset.manualDate)el.form.elements[name].value=L.addDays(S.project[name],delta);
    }
  }
  if(map[el.id]){ui[map[el.id]]=el.value;render();}
  if(el.id==='focus-task-select'){
    if(ui.timerRunning){el.value=ui.focusTask;toast('Pause and log the current block before changing focus.');return;}
    focusTask(el.value);
  }
  if(el.name==='attachmentFile'&&el.files?.[0])$('#attachment-label').textContent=`${el.files[0].name} (${(el.files[0].size/1048576).toFixed(1)} MB)`;
});
document.addEventListener('keydown',event=>{
  if(tourController?.active)return;
  const tab=event.target.closest('.knowledge-tabs [role="tab"]');
  if(tab&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
    event.preventDefault();const tabs=[...root.querySelectorAll('.knowledge-tabs [role="tab"]')],index=tabs.indexOf(tab);
    const next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
    next.click();root.querySelector(`#${next.id}`)?.focus({preventScroll:true});return;
  }
  if(event.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)&&!dialog.open){event.preventDefault();$('#global-search')?.focus();}
  if(event.key==='Escape'&&!dialog.open&&ui.mobileOpen){ui.mobileOpen=false;render();}
});
document.addEventListener('dragstart',event=>{
  const item=event.target.closest('[data-drag-task]');if(!item)return;
  event.dataTransfer.setData('text/thesis-task',item.dataset.dragTask);event.dataTransfer.effectAllowed='move';
});
document.addEventListener('dragover',event=>{
  const target=event.target.closest('.drop-target,#attachment-drop');if(!target)return;
  event.preventDefault();target.classList.add('dragover');
});
document.addEventListener('dragleave',event=>event.target.closest('.drop-target,#attachment-drop')?.classList.remove('dragover'));
document.addEventListener('drop',event=>{
  const target=event.target.closest('.drop-target,#attachment-drop');if(!target)return;
  event.preventDefault();target.classList.remove('dragover');
  if(target.id==='attachment-drop'&&event.dataTransfer.files.length){
    const input=target.querySelector('input');input.files=event.dataTransfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return;
  }
  const id=event.dataTransfer.getData('text/thesis-task'),task=S.tasks.find(t=>t.id===id);if(!task)return;
  if(target.dataset.dropStatus)moveTask(id,target.dataset.dropStatus);
  if(target.dataset.dropDay){
    const day=target.dataset.dropDay;
    if(day>=S.project.breakStart&&day<=S.project.breakEnd){toast('That day is protected for your break. Choose another day.');return;}
    task.scheduled=day;changed(`Planned for ${L.fmtDate(day)}.`);
    const hours=L.sum(S.tasks.filter(t=>L.inWeek(t.scheduled,L.monday(day))),'hours');
    if(hours>S.project.weeklyHours)toast(`This week has ${hours} planned hours, above your ${S.project.weeklyHours}-hour capacity. Adjust the plan.`);
  }
});
window.addEventListener('beforeunload',event=>{if(version>savedVersion||searchEditDirty()||ui.timerRunning||timerElapsed>timerLogged){event.preventDefault();event.returnValue='';}});
async function loadProposalStarter() {
  try{const response=await fetch('/proposal-skeleton.json');return response.ok?{sections:(await response.json()).map(s=>({...s,updated:L.today()}))}:null;}catch{return null;}
}
function showSetup(defaults) {
  root.innerHTML=SU.setupView(defaults);
  document.title='Set up your thesis desk';
}
async function submitSetup(event) {
  event.preventDefault();
  const form=event.target,button=form.querySelector('button[type=submit]'),error=document.getElementById('setup-error');
  error.classList.add('hidden');button.disabled=true;
  try {
    const result=await request('/api/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({config:SU.setupConfig(form)})}).then(r=>r.json());
    S=L.validateState(result.state);revision=result.revision;version=0;savedVersion=0;
    ui.view='desk';ui.week=L.monday(L.today()<S.project.reviewStart?S.project.reviewStart:L.today());
    ui.focusTask=S.tasks.find(t=>t.status==='next')?.id||'';
    render();toast('Your desk is ready. Everything in the plan is a proposal you can change.');
  } catch(err) {
    error.textContent=err.message;error.classList.remove('hidden');error.scrollIntoView({block:'nearest'});button.disabled=false;
  }
}
document.addEventListener('submit',event=>{if(event.target.id==='setup-form')submitSetup(event);});
async function boot(reload=false) {
  try {
    const response=await request('/api/state'),result=await response.json();
    S=L.validateState(result.state);revision=result.revision;
    if(S.project.setupComplete===false){showSetup(S.project);return;}
    if(!sources.length)try{const response=await fetch('/methods.json');if(response.ok)sources=await response.json();}catch{}
    if(!ui.week||reload)ui.week=L.monday(L.today()<S.project.reviewStart?S.project.reviewStart:L.today());
    if(!ui.focusTask||!S.tasks.some(t=>t.id===ui.focusTask))ui.focusTask=S.tasks.find(t=>t.status==='next')?.id||S.tasks.find(t=>t.status!=='done')?.id||'';
    if(reload){ui.view='desk';version=0;savedVersion=0;}
    render();
  } catch(error) {
    root.innerHTML=`<div class="loading"><h1>The thesis desk could not open</h1><p>${L.esc(error.message)} Start the local server (start.sh, or Start Thesis Desk.cmd on Windows), then open http://127.0.0.1:8768.</p><button class="btn primary" id="retry-boot">Try again</button></div>`;
    $('#retry-boot').onclick=()=>boot();
  }
}
tourController=createTour({host:$('#tour-root'),app:root,capture:captureTourWorkspace,restore:restoreTourWorkspace,navigate:navigateTour,notify:toast});
boot();
