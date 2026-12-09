import {esc, icon, chip, empty, external, textMarkup, today, cleanDOI, paperStates, stateName} from './lib.js';

export const synthesisStates = [['draft','Working draft'],['ready','Ready to write'],['used','Used in the draft']];
export const sourceRoles = [['supports','Supports the claim'],['challenges','Challenges or qualifies it'],['context','Provides context']];
const text = value => typeof value === 'string' ? value.trim() : '';
const rows = (state, key) => Array.isArray(state[key]) ? state[key] : [];
const find = (state, key, id) => rows(state,key).find(record=>record.id===id);
const button = (label, action, id='', cls='btn compact', extra='') =>
  `<button class="${cls}" data-action="${action}" ${id?`data-id="${esc(id)}"`:''} ${extra}>${esc(label)}</button>`;

export function publicationUrl(paper={}) {
  const doi=cleanDOI(paper.doi);
  if(/^10\.\d{4,9}\/\S+$/i.test(doi))return `https://doi.org/${doi}`;
  try {
    const url=new URL(paper.url);
    return ['http:','https:'].includes(url.protocol)?url.href:'';
  } catch { return ''; }
}

export function synthesisChecks(state, note={}) {
  const issues=[],advisories=[];
  if(!text(note.claim))issues.push('Write the claim in your own words.');
  if(!state.project.rq.some(q=>q.id===note.rq))issues.push('Link the claim to a research question.');
  if(!find(state,'chapters',note.chapterId))issues.push('Choose the chapter this argument supports.');
  if(!text(note.comparison))issues.push('Explain how the sources agree, differ or qualify each other.');
  if(!text(note.limitations))issues.push('Record the limits or counterevidence.');
  if(!text(note.nextAction))issues.push('Choose the next action.');
  const sources=Array.isArray(note.paperSources)?note.paperSources:[];
  const experimentIds=Array.isArray(note.experimentIds)?note.experimentIds:[];
  if(!sources.length&&!experimentIds.length)issues.push('Link original publications or a recorded experiment.');
  for(const source of sources) {
    const paper=find(state,'papers',source.paperId);
    if(!paper){issues.push('A linked paper was removed or is missing from this workspace.');continue;}
    const label=paper.title||'Linked paper';
    if(paper.verification!=='verified'||!text(paper.title)||!text(paper.authors)||!text(paper.year)||!text(paper.venue)||!publicationUrl(paper))
      issues.push(`Check the original publication details for “${label}”.`);
    if(!text(source.locator))issues.push(`Add an exact section, page or figure for “${label}”.`);
    if(!text(source.summary))issues.push(`Explain what “${label}” contributes to this claim.`);
    if(!sourceRoles.some(([role])=>role===source.role))issues.push(`Choose the evidence role for “${label}”.`);
    if(!['read','cited'].includes(paper.status))advisories.push(`“${label}” is not yet recorded as read.`);
    if(paper.status==='excluded')advisories.push(`“${label}” is currently excluded from the review.`);
  }
  for(const id of experimentIds) {
    const run=find(state,'experiments',id);
    if(!run){issues.push('A linked experiment was removed or is missing from this workspace.');continue;}
    if(!['complete','failed'].includes(run.status)||!text(run.result)||!text(run.artifact))
      issues.push(`Record the actual outcome and artifact for “${run.title||'Linked experiment'}”.`);
  }
  if(sources.length===1&&!experimentIds.length)advisories.push('Only one publication is linked. Compare it with other relevant work when available.');
  return {issues:[...new Set(issues)],advisories:[...new Set(advisories)],ready:issues.length===0};
}

export function questionThread(state, questionId) {
  const syntheses=rows(state,'syntheses').filter(s=>s.rq===questionId);
  const paperIds=new Set(syntheses.flatMap(s=>(s.paperSources||[]).map(source=>source.paperId)));
  const papers=rows(state,'papers').filter(p=>p.rq===questionId||paperIds.has(p.id));
  const tasks=rows(state,'tasks').filter(t=>t.rq===questionId||syntheses.some(s=>s.id===t.synthesisId));
  return {
    syntheses,papers,tasks,
    ready:syntheses.filter(s=>['ready','used'].includes(s.status)&&synthesisChecks(state,s).ready),
    unfinished:tasks.filter(t=>t.status!=='done'),
    runs:rows(state,'experiments').filter(e=>e.rq===questionId),
  };
}

export function sourceRowsForForm(state, note={}) {
  const saved=Array.isArray(note.paperSources)?note.paperSources:[];
  return [
    ...saved.map((source,index)=>({key:`saved-${index}`,source,selected:true,paper:find(state,'papers',source.paperId)})),
    ...rows(state,'papers').filter(p=>!saved.some(source=>source.paperId===p.id))
      .map((paper,index)=>({key:`new-${index}`,source:{paperId:paper.id,role:'context',locator:'',summary:''},selected:false,paper})),
  ];
}

export function synthesisFromForm(formData, previous={}) {
  const data={};
  for(const field of ['title','rq','chapterId','status','claim','comparison','implication','limitations','nextAction'])
    data[field]=String(formData.get(field)||'').trim();
  data.paperSources=formData.getAll('sourceRows').map(key=>{
    const paperId=String(formData.get(`source-paper:${key}`)||'');
    const saved=/^saved-(\d+)$/.exec(String(key));
    const original=saved?(previous.paperSources||[])[Number(saved[1])]:null;
    return {
      ...(original?.paperId===paperId?original:{}),
      paperId,
      role:String(formData.get(`source-role:${key}`)||'context'),
      locator:String(formData.get(`source-locator:${key}`)||'').trim(),
      summary:String(formData.get(`source-summary:${key}`)||'').trim(),
    };
  });
  data.experimentIds=[...new Set(formData.getAll('experimentIds').map(String))];
  return data;
}

function referenceText(paper) {
  return `${paper.authors||'Authors not checked'} (${paper.year||'Year not checked'}). ${paper.title||'Title not checked'}. ${paper.venue||''}`.trim();
}

export function synthesisMarkdown(state, notes=rows(state,'syntheses')) {
  let result=`# ${state.project.title} — synthesis working notes\n\nExported ${today()}. These notes record the author's reasoning. Original publications are cited as sources; own experiments are recorded separately.\n\n`;
  for(const note of notes) {
    const question=state.project.rq.find(q=>q.id===note.rq),chapter=find(state,'chapters',note.chapterId);
    const checks=synthesisChecks(state,note);
    result+=`## ${note.title||'Untitled synthesis'}\n\nQuestion: ${question?`${question.id} — ${question.title}`:'Not linked'}\nChapter: ${chapter?.title||'Not linked'}\nStage: ${synthesisStates.find(([id])=>id===note.status)?.[1]||'Working draft'}\nUpdated: ${note.updated||'Not recorded'}\n\n`;
    for(const [label,field] of [['Claim','claim'],['Comparison across sources','comparison'],['Implication for the thesis','implication'],['Limits and counterevidence','limitations']])
      result+=`### ${label}\n\n${text(note[field])||'Not recorded.'}\n\n`;
    result+='### Original publications and exact evidence\n\n';
    for(const source of note.paperSources||[]) {
      const paper=find(state,'papers',source.paperId);
      if(!paper){result+='- Missing publication record. Restore or review the source link.\n';continue;}
      const url=publicationUrl(paper);
      result+=`- ${referenceText(paper)}${url?` ${url}`:''}\n  Bibliographic check: ${paper.verification||'unverified'}; citation key: ${paper.citationKey||'not assigned'}.\n  Role: ${source.role||'not recorded'}. Locator: ${source.locator||'not recorded'}.\n  Contribution: ${source.summary||'not recorded'}\n`;
    }
    if(!(note.paperSources||[]).length)result+='No original publications linked.\n';
    if((note.experimentIds||[]).length) {
      result+='\n### Own experimental records\n\n';
      for(const id of note.experimentIds) {
        const run=find(state,'experiments',id);
        if(!run){result+='- Missing experiment record. Review the link.\n';continue;}
        result+=`- ${run.title}. Status: ${run.status}; environment: ${run.environment||'not recorded'}; version: ${run.version||'not recorded'}; configuration: ${run.config||'not recorded'}; seed: ${run.seed??'not recorded'}.\n  Outcome: ${run.result||'Not recorded.'}\n  Artifact: ${run.artifact||'Not recorded.'}\n`;
      }
    }
    if(checks.issues.length)result+=`\n### Open evidence checks\n\n${checks.issues.map(issue=>`- ${issue}`).join('\n')}\n`;
    result+=`\n### Next action\n\n${note.nextAction||'Not recorded.'}\n\n`;
    const tasks=rows(state,'tasks').filter(t=>t.synthesisId===note.id);
    if(tasks.length)result+=tasks.map(t=>`- ${t.title} — ${stateName(t.status)}${t.due?`, due ${t.due}`:''}`).join('\n')+'\n\n';
  }
  return result;
}

function sourceView(state, source) {
  const paper=find(state,'papers',source.paperId);
  if(!paper)return `<div class="synthesis-source missing"><strong>Missing paper</strong><p>Review or remove this source link. Its locator and contribution remain in the note.</p></div>`;
  return `<div class="synthesis-source">
    <div class="synthesis-source-top">${button(paper.title,'edit-paper',paper.id,'text-btn')}${chip(sourceRoles.find(([id])=>id===source.role)?.[1]||'Role not set','violet')}</div>
    <p class="small muted">${esc(paper.authors)} (${esc(paper.year)})${paper.venue?` · ${esc(paper.venue)}`:''} ${external(publicationUrl(paper),'Original publication')}</p>
    <p>${esc(source.summary||'Contribution not recorded.')}</p>
    <div class="synthesis-source-meta"><span><strong>Exact evidence:</strong> ${esc(source.locator||'Locator needed')}</span>${chip(paper.verification==='verified'?'Bibliography checked':'Needs bibliographic check',paper.verification)}${chip(paperStates.find(([id])=>id===paper.status)?.[1]||'Reading stage not set')}</div>
  </div>`;
}

function detail(state, note) {
  const checks=synthesisChecks(state,note),chapter=find(state,'chapters',note.chapterId);
  const tasks=rows(state,'tasks').filter(t=>t.synthesisId===note.id);
  return `<article class="synthesis-detail" data-synthesis-id="${esc(note.id)}">
    <div class="synthesis-detail-head"><div><div class="filter-group">${chip(note.rq||'Question not linked','blue')}${chip(synthesisStates.find(([id])=>id===note.status)?.[1]||'Working draft',note.status==='draft'?'outline':'writing')}</div><h2>${esc(note.title)}</h2><p>${esc(chapter?.title||'Choose a chapter')} · Updated ${esc(note.updated||'not recorded')}</p></div>${button('Edit synthesis','edit-synthesis',note.id)}</div>
    <section class="synthesis-claim"><h3>Claim in your own words</h3>${textMarkup(note.claim||'Write the claim this comparison can support.')}</section>
    <section class="synthesis-section"><h3>What each source contributes</h3>${(note.paperSources||[]).map(source=>sourceView(state,source)).join('')||'<p class="subtle">Link original publications and record exact evidence for this claim.</p>'}</section>
    <section class="synthesis-section"><h3>Comparison across sources</h3>${textMarkup(note.comparison||'Record agreements, differences, assumptions or competing explanations.')}</section>
    ${note.implication?`<section class="synthesis-section"><h3>Implication for your thesis</h3>${textMarkup(note.implication)}</section>`:''}
    <section class="synthesis-section"><h3>Limits and counterevidence</h3>${textMarkup(note.limitations||'State where this argument may not apply or needs further evidence.')}</section>
    ${(note.experimentIds||[]).length?`<section class="synthesis-section"><h3>Your experimental evidence</h3>${note.experimentIds.map(id=>{
      const run=find(state,'experiments',id);
      return run?`<div class="synthesis-run">${button(run.title,'edit-experiment',id,'text-btn')}${chip(run.status)}<p>${esc(run.result||'Outcome not recorded.')}</p><span class="small muted">${esc(run.environment)} · ${esc(run.version||'Version not recorded')}</span></div>`:'<p class="subtle">A linked experiment is missing. Review its link.</p>';
    }).join('')}</section>`:''}
    <details class="synthesis-checks" ${checks.issues.length?'open':''}><summary>${checks.ready?'Evidence links are complete':`${checks.issues.length} evidence checks to resolve`}</summary>
      ${checks.issues.length?`<ul>${checks.issues.map(issue=>`<li>${esc(issue)}</li>`).join('')}</ul>`:''}
      ${checks.advisories.length?`<p class="small muted">${checks.advisories.map(esc).join(' ')}</p>`:''}
      <p class="small muted">These checks assess the recorded links and fields. Review the reasoning yourself before using it in the thesis.</p>
    </details>
    <div class="synthesis-next"><h3>Next action</h3><p>${esc(note.nextAction||'Choose the next reading, comparison, analysis or writing output.')}</p>
      <div class="head-actions">${button('Create linked action','synthesis-task',note.id,'btn compact primary')}${chapter?button('Open writing','synthesis-writing',chapter.id):''}${button('Evidence map','open-knowledge',`synthesis:${note.id}`)}${button('Export this note','export-synthesis',note.id)}</div>
      ${tasks.length?`<div class="synthesis-linked-tasks">${tasks.map(t=>`<div>${button(t.title,'edit-task',t.id,'text-btn')}${chip(stateName(t.status),t.status)}</div>`).join('')}</div>`:''}
    </div>
  </article>`;
}

export function synthesisView(state, ui) {
  const list=rows(state,'syntheses').filter(s=>!ui.synthesisRq||s.rq===ui.synthesisRq);
  const selected=list.find(s=>s.id===ui.synthesisId)||list[0];
  return `<div class="page-head"><div><h1>Build the argument</h1><p>Compare sources, connect evidence to a question and chapter, then choose the next action.</p></div><div class="head-actions">${button('Export synthesis','export-synthesis','','btn')}${button('Add synthesis','new-synthesis','','btn primary')}</div></div>
    <div class="synthesis-questions" aria-label="Research question filter">${button('All questions','synthesis-question','',`btn compact ${!ui.synthesisRq?'primary':''}`,'aria-pressed="'+(!ui.synthesisRq)+'"')}${state.project.rq.map(q=>button(`${q.id}: ${q.title}`,'synthesis-question',q.id,`btn compact ${ui.synthesisRq===q.id?'primary':''}`,'aria-pressed="'+(ui.synthesisRq===q.id)+'"')).join('')}</div>
    <div class="synthesis-thread-list">${state.project.rq.filter(q=>!ui.synthesisRq||q.id===ui.synthesisRq).map(q=>{
      const thread=questionThread(state,q.id),completed=thread.runs.filter(e=>['complete','failed'].includes(e.status)&&e.result&&e.artifact).length;
      return `<div class="synthesis-thread"><div><h2>${esc(q.id)} · ${esc(q.title)}</h2><p>${esc(q.question)}</p></div><div class="synthesis-thread-state"><span>${thread.papers.length} linked ${thread.papers.length===1?'paper':'papers'}</span><span>${thread.ready.length} ${thread.ready.length===1?'argument':'arguments'} ready to write</span><span>${completed} recorded experiment ${completed===1?'outcome':'outcomes'}</span><span>${thread.unfinished.length} open ${thread.unfinished.length===1?'action':'actions'}</span>${button('Start a synthesis','new-synthesis',q.id,'text-btn')}</div></div>`;
    }).join('')}</div>
    <div class="synthesis-layout"><aside class="synthesis-index" aria-label="Synthesis notes"><h2>Your synthesis notes</h2>${list.length?list.map(note=>{
      const check=synthesisChecks(state,note);
      return `<button class="synthesis-index-item ${selected?.id===note.id?'active':''}" data-action="select-synthesis" data-id="${esc(note.id)}"><strong>${esc(note.title)}</strong><span>${esc(note.rq||'Not linked')} · ${esc(synthesisStates.find(([id])=>id===note.status)?.[1]||'Working draft')}</span><small>${check.ready?'Evidence links complete':`${check.issues.length} open evidence checks`}</small></button>`;
    }).join(''):'<p class="subtle">Your comparisons and chapter arguments will appear here.</p>'}</aside>
    ${selected?detail(state,selected):empty('Turn reading into a thesis argument','Choose a question, compare the relevant sources, and record the claim, exact evidence and limitations. The same paper can support several notes without another library entry.',button('Create your first synthesis','new-synthesis',ui.synthesisRq,'btn primary'))}</div>`;
}
