import {esc,icon,options,streams,states,paperStates,pubTypes,verifyStates,extractionLabels,external,chip,today,monday,fmtDate,rangeLabel} from './lib.js';
import {sourceRoles,sourceRowsForForm,synthesisStates} from './synthesis.js';
import {foundHowOptions,foundViaToText} from './search-import.js';

const field=(label,name,value='',type='text',extra='')=>`<label class="field ${extra.includes('data-full')?'full':''}">${esc(label)}<input type="${type}" name="${name}" aria-label="${esc(label)}" value="${esc(value)}" ${extra}></label>`;
const area=(label,name,value='',hint='',cls='full')=>`<label class="field ${cls}">${esc(label)}<textarea name="${name}" aria-label="${esc(label)}">${esc(value)}</textarea>${hint?`<span class="field-hint">${esc(hint)}</span>`:''}</label>`;
const select=(label,name,values,value='',empty='',extra='')=>`<label class="field">${esc(label)}<select name="${name}" aria-label="${esc(label)}" ${extra}>${options(values,value,empty)}</select></label>`;
const rq=(S,current)=>select('Research question','rq',S.project.rq.map(q=>[q.id,`${q.id} — ${q.title}`]),current,'Not linked');
const linked=(S,key,label,name,current,none)=>select(label,name,S[key].map(p=>[p.id,p.title]),current,none||'Not linked');
const hint=(text)=>`<p>${esc(text)}</p>`;
function wrap(title,kind,id,body,footer='Save changes',allowDelete=true) {
  return `<form id="record-form" data-kind="${kind}" data-id="${esc(id||'')}"><div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-btn" type="button" data-action="close-dialog" aria-label="Close editor">${icon('close')}</button></div><div class="dialog-body">${body}<div class="form-error hidden" id="form-error" role="alert"></div></div><div class="dialog-foot">${id&&allowDelete?`<button type="button" class="btn compact danger ghost" data-action="delete-record" data-kind="${kind}" data-id="${esc(id)}">${icon('trash')}Delete</button>`:'<span></span>'}<div class="dialog-foot-actions"><button class="btn" type="button" data-action="close-dialog">Cancel</button><button class="btn primary" type="submit">${esc(footer)}</button></div></div></form>`;
}
export function taskForm(S,t={}) {
  return wrap(t.id?'Edit work':'Add a clear next action','task',t.id,`<div class="form-grid">
    ${field('Action','title',t.title,'text','required maxlength="240" data-full')}
    ${select('Workstream','stream',streams,t.stream||'setup')}
    ${select('Status','status',states,t.status||'backlog')}
    ${field('Due date','due',t.due||'','date')}
    ${field('Planned work date','scheduled',t.scheduled||'','date')}
    ${field('Estimated hours for this action','hours',t.hours??1,'number','min=".25" max="200" step=".25" required')}
    ${select('Priority','priority',[['high','High'],['medium','Medium'],['low','Low']],t.priority||'medium')}
    ${rq(S,t.rq)}
    ${linked(S,'milestones','Milestone this advances','milestoneId',t.milestoneId)}
    ${linked(S,'papers','Linked paper','paperId',t.paperId)}
    ${linked(S,'syntheses','Synthesis this advances','synthesisId',t.synthesisId)}
    <label class="field">Prerequisite actions<select name="dependencies" multiple size="3">${S.tasks.filter(other=>other.id!==t.id).map(other=>`<option value="${esc(other.id)}" ${(t.dependencies||[]).includes(other.id)?'selected':''}>${esc(other.title)}</option>`).join('')}</select><span class="field-hint">Optional. Ctrl/Cmd-click to select several.</span></label>
    ${area('What will be true when this is done?','definition',t.definition,'Name a concrete output or acceptance check.')}
    ${area('Notes and next step','notes',t.notes)}
  </div>${hint('Estimates are planning inputs {ASSUMPTION}. Logged time is recorded separately. The February break is protected from scheduled work.')}`);
}
export function paperForm(S,p={}) {
  return wrap(p.id?'Paper, evidence, and notes':'Add a paper','paper',p.id,`
    <div class="form-links">${p.url?external(p.url,'Open original source','btn compact'):''}${p.id?`<button class="btn compact" type="button" data-action="paper-note" data-id="${esc(p.id)}">${icon('note')}Create linked note</button><button class="btn compact" type="button" data-action="paper-synthesis" data-id="${esc(p.id)}">${icon('link')}Use in synthesis</button><button class="btn compact" type="button" data-action="paper-task" data-id="${esc(p.id)}">${icon('plus')}Create reading action</button>`:''}</div>
    <div class="form-grid">${field('Title','title',p.title,'text','required maxlength="500" data-full')}${field('Authors (separate with semicolons)','authors',p.authors,'text','data-full')}
      ${field('Year','year',p.year,'text','maxlength="8"')}
      ${field('Venue or publication','venue',p.venue)}
      ${field('DOI','doi',p.doi)}<label class="field">Look up bibliographic metadata<button class="btn" type="button" data-action="lookup-doi">${icon('search')}Look up DOI</button><span class="field-hint">Uses public Crossref metadata. Review the result.</span></label>
      ${field('Original-publication URL','url',p.url,'url','data-full')}
      ${field('Topic','topic',p.topic,'text','list="topic-list"')}<datalist id="topic-list">${[...new Set(S.papers.map(p=>p.topic))].map(t=>`<option value="${esc(t)}">`).join('')}</datalist>
      ${rq(S,p.rq)}
      ${select('Reading progress','status',paperStates,p.status||'inbox')}
      ${select('Publication type','pubType',pubTypes,p.pubType||'')}
      ${select('Bibliographic verification','verification',verifyStates,p.verification||'unverified')}
      ${field('Date checked against the original','verifiedAt',p.verifiedAt||'','date')}
      ${field('Verification source URL','verificationUrl',p.verificationUrl,'url')}
      ${area('Reliability check (currency, relevance, authority, accuracy, purpose)','reliability',p.reliability||'','One line each. Say if it is a preprint that has not been peer reviewed, and whether a published version exists.')}
      ${area('Reading notes','notes',p.notes,'Summarize in your own words. Metadata verification does not mean the full paper has been read.')}
    </div>
    <div class="form-section"><h3>Where and how it was found</h3><div class="form-grid">
      ${select('How it was found','foundHow',foundHowOptions,p.foundHow||'')}
      ${area('Found via, one line each','foundViaText',foundViaToText(p.foundVia),'Format: source | query ID | date | note. For example: scopus | T2.1 | 2026-12-01 | page 1. For a citation chase, write the paper you started from in the note.')}
    </div></div>
    <div class="form-section"><h3>Extraction for the comparison table</h3><div class="form-grid">
      ${area('Claim relevant to your question','claim',p.claim,'State only what the evidence supports.')}
      ${field(extractionLabels.focus,'focus',p.focus)}
      ${field(extractionLabels.approach,'approach',p.approach)}
      ${field(extractionLabels.cost,'cost',p.cost)}
      ${field(extractionLabels.platform,'platform',p.platform)}
      ${area(extractionLabels.validation,'validation',p.validation)}
      ${area('Limits and counterexamples','limitations',p.limitations)}
      ${field('Exact section, page, or figure','locator',p.locator,'text','data-full')}
    </div></div>
    <div class="form-section"><h3>Keep the working material with the record</h3>
      ${p.attachment?`<div class="attachment-line"><a href="/attachments/${encodeURIComponent(p.attachment.id)}" target="_blank" rel="noopener">${icon('note')} ${esc(p.attachment.name)}</a><small>${(p.attachment.size/1048576).toFixed(1)} MB</small></div>`:''}
      <label class="file-drop" id="attachment-drop">${icon('upload')}<span id="attachment-label">${p.attachment?'Choose a replacement PDF or document':'Drop a PDF or document, or choose a file'}</span><input type="file" name="attachmentFile"></label>
      ${hint('An uploaded copy is working material. Cite the original publication and DOI/URL. Files are saved locally; maximum 32 MB per file.')}
      <div class="form-grid">${field('Citation key (optional)','citationKey',p.citationKey)}
      ${area('Original BibTeX (optional)','bibtex',p.bibtex,'Imported records preserve their BibTeX for export. Update it if you edit bibliographic metadata.')}</div>
    </div>`);
}
export function synthesisForm(S,n={}) {
  const sourceRows=sourceRowsForForm(S,n);
  const missingRuns=(n.experimentIds||[]).filter(id=>!S.experiments.some(run=>run.id===id));
  return wrap(n.id?'Edit synthesis note':'Compare sources for an argument','synthesis',n.id,`
    <p class="subtle">Bring original publications together around a question. Record the claim, exact evidence, differences and the limits of your interpretation.</p>
    <div class="form-grid">
      ${field('Synthesis title','title',n.title||'','text','required maxlength="240" data-full')}
      ${rq(S,n.rq)}
      ${linked(S,'chapters','Chapter this argument supports','chapterId',n.chapterId)}
      ${select('Writing stage','status',synthesisStates,n.status||'draft')}
      ${area('Claim in your own words','claim',n.claim,'Write your interpretation, not a copied abstract.')}
      ${area('How do the sources compare?','comparison',n.comparison,'Where do methods, results or assumptions agree or conflict?')}
      ${area('Implication for your thesis','implication',n.implication,'What design choice, test or chapter argument follows?')}
      ${area('Limits and counterevidence','limitations',n.limitations,'Record what remains uncertain or where the claim may not apply.')}
      ${area('Next action','nextAction',n.nextAction,'Name a bounded reading, analysis or writing output.')}
    </div>
    <div class="form-section"><h3>Original publications and exact evidence</h3>
      <p class="subtle">Choose sources from your existing paper library. A paper can support several arguments without creating a duplicate entry.</p>
      <div class="synthesis-source-picker">${sourceRows.map(({key,source,selected,paper})=>`
        <div class="synthesis-source-choice" data-paper-id="${esc(source.paperId)}">
          <input type="hidden" name="source-paper:${esc(key)}" value="${esc(source.paperId)}">
          <label class="synthesis-source-toggle"><input type="checkbox" name="sourceRows" value="${esc(key)}" ${selected?'checked':''}>
            <span><strong>${esc(paper?.title||'Paper no longer in the library')}</strong><small>${esc(paper?.authors||'')} ${paper?.year?`(${esc(paper.year)})`:''}</small></span>
            ${paper?chip(paper.verification==='verified'?'Bibliography checked':'Needs verification',paper.verification):chip('Missing paper','red')}
          </label>
          <div class="synthesis-source-fields">
            ${select('How this source relates to the claim',`source-role:${key}`,sourceRoles,source.role||'context')}
            ${field('Exact section, page or figure',`source-locator:${key}`,source.locator||'','text','data-full')}
            ${area('What this source contributes',`source-summary:${key}`,source.summary||'','State the evidence or challenge in your own words.')}
          </div>
        </div>`).join('')}</div>
      ${!S.papers.length?`<p class="subtle">Add a paper in Papers, then return to this note to link its evidence.</p>`:''}
    </div>
    <div class="form-section"><h3>Your recorded experiments</h3>
      <p class="subtle">Link actual runs when they bear on this claim. Planned runs remain plans until outcomes and artifacts are recorded.</p>
      <div class="multi-check">${S.experiments.map(run=>`<label class="check-option"><input type="checkbox" name="experimentIds" value="${esc(run.id)}" ${(n.experimentIds||[]).includes(run.id)?'checked':''}>${esc(run.title)} · ${esc(run.status)}</label>`).join('')}${missingRuns.map(id=>`<label class="check-option"><input type="checkbox" name="experimentIds" value="${esc(id)}" checked>Missing experiment record — review this link</label>`).join('')}${!S.experiments.length&&!missingRuns.length?'<p class="subtle">No experiment records yet.</p>':''}</div>
    </div>
    <p class="page-footnote">Bibliographic verification, reading, and synthesis are separate steps. These notes are working material; cite original publications in the thesis.</p>
  `);
}
export function noteForm(S,n={}) {
  return wrap(n.id?'Edit note':'Add working note','note',n.id,`<div class="form-grid">
    ${field('Title','title',n.title,'text','required data-full')}
    ${select('Kind of note','kind',[['reading','Reading'],['experiment','Experiment'],['meeting','Meeting'],['idea','Idea'],['evidence','Evidence'],['summary','Summary'],['quote','Quote'],['paraphrase','Paraphrase'],['glossary','Glossary'],['template','Template']],n.kind||'reading')}
    ${rq(S,n.rq)}
    ${linked(S,'papers','Linked paper','paperId',n.paperId)}
    ${linked(S,'chapters','Chapter this supports','chapterId',n.chapterId)}
    ${field('Tags, separated by commas','tags',n.tags,'text','data-full')}
    <label class="field full">Note<textarea name="body" class="note-editor" required>${esc(n.body)}</textarea><span class="field-hint">Record the claim, evidence locator, interpretation, and next action. Local notes are not bibliography sources.</span></label>
  </div>`);
}
export function proposalForm(S,s={}) {
  return wrap(s.id?'Edit proposal section':'Add a proposal section','proposal',s.id,`<div class="form-grid">
    ${field('Section title','title',s.title,'text','required maxlength="200" data-full')}
    ${select('Mark','mark',[['original','Original text'],['revised','Revised'],['new','New']],s.mark||'new')}
    <label class="field full">Text<textarea name="body" class="note-editor prop-editor" required>${esc(s.body||'')}</textarea><span class="field-hint">Markdown subset: ### subheading, - list, | table | rows with a |---| line, **bold**, \`code\`. Write {OPEN} or {ASSUMPTION} where something is not decided. An edited Original section is marked Revised when you save.</span></label>
  </div>`);
}
export function milestoneForm(S,m={}) {
  return wrap(m.id?'Checkpoint and gate evidence':'Add checkpoint','milestone',m.id,`<div class="form-grid">
    ${field('Checkpoint','title',m.title,'text','required data-full')}
    ${field('Proposed or confirmed date','date',m.date||today(),'date','required')}
    ${select('Type','type',[['milestone','Milestone'],['deliverable','Deliverable'],['gate','Go/no-go gate']],m.type||'milestone')}
    ${linked(S,'phases','Stage','phaseId',m.phaseId)}
    ${select('Decision status','status',[['planned','Proposed / not yet decided'],['confirmed','Date confirmed'],['passed','Gate passed'],['failed','Gate failed'],['complete','Deliverable complete']],m.status||'planned')}
    ${area('Completion or gate criteria','criteria',m.criteria,'What evidence must be present before committing to the next stage?')}
    ${area('Evidence and decision','evidence',m.evidence,'Required when marking a gate passed or failed. Include an artifact, observation, or dated decision.')}
    ${area('Fallback if this cannot be met','fallback',m.fallback)}
  </div>${hint(m.proposalRef||'New checkpoint; source or decision context can be recorded in the evidence field.')}`);
}
export function phaseForm(S,p={}) {
  return wrap('Edit stage','phase',p.id,`<div class="form-grid">
    ${field('Stage','title',p.title,'text','required data-full')}
    ${field('Start','start',p.start,'date','required')}${field('End','end',p.end,'date','required')}
    ${select('Workstream','stream',streams,p.stream||'research')}
    ${select('Status','status',[['proposed','Proposed'],['active','Active'],['complete','Complete']],p.status||'proposed')}
    ${area('Expected output','output',p.output)}
  </div>${hint(p.proposalRef||'Dates are planning inputs until confirmed.')}`,'Save stage',false);
}
export function decisionForm(S,d={}) {
  return wrap(d.id?'Record a decision':'Add an open decision','decision',d.id,`<div class="form-grid">
    ${field('Decision needed','title',d.title,'text','required data-full')}
    ${field('Decide by','due',d.due||'','date')}
    ${select('Status','status',[['open','Open'],['decided','Decided'],['deferred','Deferred']],d.status||'open')}
    ${rq(S,d.rq)}
    ${area('Context and alternatives','notes',d.notes)}
    ${area('Actual decision and reasoning','outcome',d.outcome,'Record the agreed decision; do not invent supervisor feedback.')}
    ${field('Evidence, source, or meeting date','evidence',d.evidence,'text','data-full')}
  </div>`);
}
export function chapterForm(S,c={}) {
  return wrap('Writing progress','chapter',c.id,`<div class="form-grid">
    ${field('Chapter title','title',c.title,'text','required data-full')}
    ${select('Writing stage','status',[['outline','Outline'],['drafting','Drafting'],['review','In review'],['revising','Revising'],['complete','Complete']],c.status||'outline')}
    ${area('Argument this chapter develops','target',c.target)}
    ${area('Writing notes and feedback','notes',c.notes)}
  </div>`,'Save writing progress',false);
}
export function searchForm(S,s={}) {
  return wrap(s.id?'Edit search log':'Log a literature search','search',s.id,`<div class="form-grid">
    ${field('Database or search service','database',s.database||'','text','required')}
    ${field('Date searched','date',s.date||today(),'date','required')}
    ${field('Topic','topic',s.topic||'')}${field('Filters or scope','scope',s.scope||'')}
    ${area('Exact query','query',s.query,'Preserve the search syntax and phrasing.')}
    ${field('Total hits','hits',s.hits??0,'number','min="0" step="1" required')}
    ${field('Screened','screened',s.screened??0,'number','min="0" step="1" required')}
    ${field('Retained','retained',s.retained??0,'number','min="0" step="1" required')}
    ${area('Screening criteria, exclusions, and notes','notes',s.notes)}
  </div>`);
}
export function experimentForm(S,e={}) {
  return wrap(e.id?'Run design and actual outcome':'Add an experiment run','experiment',e.id,`<div class="form-grid">
    ${field('Run title','title',e.title,'text','required data-full')}
    ${field('Condition or method','condition',e.condition||'','text',`list="condition-list" required`)}<datalist id="condition-list">${[...new Set(S.experiments.map(x=>x.condition).filter(Boolean))].map(c=>`<option value="${esc(c)}">`).join('')}</datalist>
    ${rq(S,e.rq)}
    ${field('Setting','environment',e.environment||'','text','list="setting-list" placeholder="Simulation, lab, field…"')}<datalist id="setting-list">${['Simulation','Lab','Field','Hardware','Survey','Analysis'].map(c=>`<option value="${c}">`).join('')}</datalist>
    ${select('Run status','status',[['planned','Planned'],['running','Running'],['complete','Complete'],['failed','Failed'],['cancelled','Cancelled']],e.status||'planned')}
    ${field('Seed or trial number','seed',e.seed??1,'number','min="0" step="1" required')}
    ${field('Configuration','config',e.config||'')}
    ${field('Parameters or range','parameters',e.parameters||'')}
    ${field('Code version or commit','version',e.version||'')}
    ${field('Started','date',e.date||'','date')}
    ${field('Training or run time (hours)','hours',e.hours||'','number','min="0" step=".1"')}
    ${area('Protocol and thresholds fixed before the run','protocol',e.protocol,'Include the setup, the budget, what is paired or controlled, and the dated thresholds.')}
    ${area('Actual outcome','result',e.result,'Record per-seed or raw trial observations; leave blank until measured.')}
    ${field('Artifact path or public link','artifact',e.artifact,'text','data-full')}
    ${area('Limitations and next action','notes',e.notes)}
  </div>`);
}
export function reviewForm(S,r={}) {
  return wrap(r.id?'Edit weekly review':'Review and plan the next week','review',r.id,`<div class="form-grid">
    ${field('Week beginning (Monday)','week',r.week||monday(today()),'date','required')}
    ${field('Review date','date',r.date||today(),'date','required')}
    ${area('What finished, and where is the evidence?','wins',r.wins,'Name actual outputs; completing a task is different from validating a research claim.')}
    ${area('What blocked progress or changed the plan?','blockers',r.blockers)}
    ${area('What did you learn, and what scope decision follows?','learning',r.learning,'Keep observations and personal reflection distinct. Record actual feedback, if any.')}
    ${area('One to three outputs for next week','next',r.next,'Include an if–then action for a predictable obstacle and schedule within your capacity.')}
  </div>`);
}
export function sessionForm(S,s={}) {
  return wrap(s.id?'Edit logged work':'Log actual work time','session',s.id,`<div class="form-grid">
    ${linked(S,'tasks','Action worked on','taskId',s.taskId,'General work')}
    ${field('Date','date',s.date||today(),'date','required')}
    ${field('Actual hours','hours',s.hours??'','number','min=".01" max="24" step=".01" required')}
    ${area('Output or observation','output',s.output,'What did this session produce? Logging time does not mark the task complete.')}
  </div>`);
}
export function calendarForm(S) {
  return wrap('Edit your calendar','calendar','',`${hint('Shift dated thesis stages, checkpoints, tasks, and decisions together, preserving their relative spacing. The literature review shifts separately. You can also edit individual stages afterwards. Dates remain proposed until confirmed.')}
    <div class="form-grid">${field('Literature review begins','reviewStart',S.project.reviewStart,'date','required')}${field('Thesis begins','thesisStart',S.project.thesisStart,'date','required')}
    ${field('Proposed defence','defence',S.project.defence,'date','required')}
    ${field('Break begins','breakStart',S.project.breakStart,'date','required')}${field('Break ends','breakEnd',S.project.breakEnd,'date','required')}
    <label class="field">Shift linked records?<select name="shiftRecords"><option value="yes">Shift all linked planned dates</option><option value="no">Change headline dates only</option></select></label></div>`,'Save calendar',false);
}
export function sweepForm(S) {
  return wrap('Generate a planned run queue','sweep','',`${hint('This adds planned runs, not results. It skips duplicates with the same condition, configuration and seed. Settle your protocol and compute budget before you treat the queue as fixed.')}
    <div class="form-grid">
    ${field('Conditions or methods, separated by commas','conditions','Baseline, Method','text','required data-full')}
    ${field('Configurations, separated by commas','configs','Central','text','required data-full')}
    ${field('Seeds or repeats per configuration','seeds',3,'number','min="1" max="50" step="1" required')}
    ${field('Seeds or repeats for the first configuration','centralSeeds',3,'number','min="1" max="50" step="1" required')}
    ${field('Parameters or range (design input)','parameters','')}
    ${rq(S,'')}
    </div>${hint('The first configuration is treated as the central one. Add a condition later if it needs its own protocol.')}`,'Add planned runs',false);
}
export function bibForm() {
  return wrap('Import from Zotero or another reference manager','bib','',`${hint('Upload a .bib file or paste BibTeX. Imported papers enter To read and Needs verification. Existing DOI/title duplicates are skipped. Nested braced fields and the original BibTeX are preserved.')}
    <label class="file-drop">${icon('upload')}Choose a .bib file<input type="file" name="bibFile" accept=".bib,.txt"></label>
    <div class="form-grid">${area('BibTeX','bibtext','','Paste exported BibTeX here if you prefer.')}</div>`,'Import papers',false);
}
export function searchImportForm() {
  return wrap('Import search results','search-import','',`${hint('Choose long-list.csv from scripts/run_search.py, or a CSV exported from Scopus or IEEE Xplore. New works become search candidates: stored with their provenance but hidden from the library until you include them. To screen them first, merge the export into a run with run_search.py --merge-manual. Works already in the library only gain their search provenance. Duplicates are found by DOI, arXiv id or title.')}
    <label class="file-drop">${icon('upload')}Choose a CSV file<input type="file" name="resultsFile" accept=".csv,text/csv" required></label>
    <div class="form-grid">
      ${field('Database, if the file has no found_by column','source','','text','placeholder="scopus"')}
      ${field('Query ID, if the file comes from one query','queryId','','text','placeholder="T2.1"')}
      ${field('Date searched','date',today(),'date','required')}
      <label class="field full"><span><input type="checkbox" name="skipExcluded" checked> Skip rows whose decision is “exclude”</span><span class="field-hint">The long list keeps your decision column. Rows with no decision are imported.</span></label>
    </div>`,'Import papers',false);
}
export function searchTopicForm(t={}) {
  return wrap(t.id?'Edit topic':'Add a topic','search-topic',t.id,`<div class="form-grid">
    ${t.id?`<label class="field">Topic ID<input value="${esc(t.id)}" disabled aria-label="Topic ID"><span class="field-hint">The ID is part of every query ID, so it cannot change.</span></label>`:field('Topic ID','topicId','','text','required maxlength="10" pattern="[A-Za-z][A-Za-z0-9]*" placeholder="T11"')}
    ${field('Name','name',t.name||'','text','required maxlength="120" data-full')}
    ${area('What this topic is for','purpose',t.purpose||'')}
    ${field('Research question or section it serves','rq',t.rq||'','text','placeholder="RQ1"')}
  </div>${hint(t.id?'Changes apply when you save the query set.':'A new topic starts with one empty query. Write its terms, then save the query set.')}`,t.id?'Save topic':'Add topic',false);
}
export function restoreForm(kind='zip') {
  const zip=kind==='zip';
  return wrap(zip?'Restore a portable backup':'Import a plan JSON','restore','',`${hint(zip?'Restore a ZIP exported by this app, including attachments. The current workspace will be replaced and a pre-restore backup kept.':'Import a version 1 plan JSON. This replaces plan records and notes; PDF files are only portable with a ZIP backup. Download the current plan first if you need to keep it.')}
    <label class="file-drop">${icon('upload')}Choose ${zip?'a backup ZIP':'a plan JSON'}<input type="file" name="restoreFile" accept="${zip?'.zip':'.json'}" required></label><input type="hidden" name="restoreType" value="${zip?'zip':'json'}">
    <label class="check-option" style="margin-top:18px"><input type="checkbox" name="confirmed" required>I understand this replaces the current workspace.</label>`,'Restore workspace',false);
}
export function confirmForm(title,message,action,id,kind='') {
  return `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-btn" data-action="close-dialog" aria-label="Close">${icon('close')}</button></div><div class="dialog-body"><p>${esc(message)}</p></div><div class="dialog-foot"><span></span><div class="dialog-foot-actions"><button class="btn" data-action="close-dialog">Cancel</button><button class="btn danger" data-action="${action}" data-id="${esc(id)}" data-kind="${esc(kind)}">Delete record</button></div></div>`;
}
