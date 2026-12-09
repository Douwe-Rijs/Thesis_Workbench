import {esc,icon,chip,empty,fmtDate,today,uid} from './lib.js';
import {relevanceBadge,screenView} from './search-screen.js';
import {workflowPanel} from './workflow-diagram.js';

// The Search tab: run the protocol's queries on arXiv and OpenAlex from the desk, follow progress,
// log the counts, import the long list, and copy the strings for manual databases (Scopus, Scholar, IEEE).
// The server does the work (search_service.py); the OpenAlex key never reaches the browser.

const button=(label,action,id='',cls='btn',ic='',extra='')=>`<button class="${cls}" ${extra} aria-label="${esc(label)}" data-action="${action}" ${id?`data-id="${esc(id)}"`:''}>${ic?icon(ic):''}<span>${esc(label)}</span></button>`;
const ARXIV_SECONDS=3.2;

export const defaultSearchUi={searchTopics:null,searchSources:['arxiv','openalex'],searchLimit:50,searchManualTopic:'',searchRunOpen:'',searchTab:'run',searchEditTopic:'',screenFilter:'undecided',screenPage:0,screenQuery:'',screenText:'',screenYearFrom:'',screenMinQueries:false,screenSort:'list',screenMinSeeds:0,searchSince:'',snowDirection:'both',snowPerSeed:100,snowTopN:150};

export function selectedTopics(config,ui) {
  const ids=ui.searchTopics||config.topics.map(t=>t.id);
  return config.topics.filter(t=>ids.includes(t.id));
}
export function planSize(config,ui) {
  const queries=selectedTopics(config,ui).reduce((n,t)=>n+t.queries.length,0);
  const requests=queries*ui.searchSources.length;
  const seconds=Math.round(queries*(ui.searchSources.includes('arxiv')?ARXIV_SECONDS:0)+requests*0.8);
  return {queries,requests,seconds};
}
export const duration=seconds=>seconds<90?`${seconds} s`:`${Math.round(seconds/60)} min`;

// One Search log entry per query and database from a finished run. Entries that exist already are skipped.
export function logEntriesFromRun(S,meta,configTopics) {
  const names=Object.fromEntries((configTopics||[]).map(t=>[t.id,t.name]));
  const labels={arxiv:'arXiv',openalex:'OpenAlex',scopus:'Scopus',ieee:'IEEE Xplore'};
  const have=new Set(S.searches.map(s=>`${s.runId}|${s.queryId}|${s.database}`));
  const out=[];
  for(const row of meta.rows||[]) {
    const database=labels[row.source]||row.source;
    if(have.has(`${meta.id}|${row.queryId}|${database}`)||row.status!=='ok')continue;
    out.push({id:uid('search'),database,date:(row.retrievedAtUtc||'').slice(0,10)||today(),topic:`${row.topic} ${names[row.topic]||''}`.trim(),
      scope:`API run ${meta.id}; ${row.kept} records kept for screening`,query:row.query,hits:Number(row.total)||0,screened:0,retained:0,
      notes:`Query ${row.queryId}. Logged automatically from run ${meta.id}. Fill in screened and retained after screening.`,runId:meta.id,queryId:row.queryId});
  }
  return out;
}


// ---- query editing ---------------------------------------------------------
// A draft query is {id, text}. Text has one group per line; terms in a line are alternatives, separated by |.
// Lines are combined with AND. The server validates again with the same limits.
export const LIMITS={groups:8,terms:12,termLength:120,topics:40,queries:60,text:600};
export const groupsToText=groups=>(groups||[]).map(g=>g.join(' | ')).join('\n');
export function textToGroups(text) {
  const groups=[];
  for(const raw of String(text||'').split('\n')) {
    if(!raw.trim())continue;
    const terms=[];
    for(const piece of raw.split('|')) {
      const term=piece.trim().replace(/\s+/g,' ');
      if(!term)continue;
      if(term.includes('"'))return {groups:[],error:'Leave out quotation marks. They are added for you.'};
      if(term.length>LIMITS.termLength)return {groups:[],error:`A term is longer than ${LIMITS.termLength} characters.`};
      if(!terms.includes(term))terms.push(term);
    }
    if(terms.length>LIMITS.terms)return {groups:[],error:`A line has more than ${LIMITS.terms} alternatives.`};
    if(terms.length)groups.push(terms);
  }
  if(!groups.length)return {groups:[],error:'Write at least one term.'};
  if(groups.length>LIMITS.groups)return {groups:[],error:`Use at most ${LIMITS.groups} lines.`};
  return {groups,error:''};
}
// The same strings as scripts/run_search.py, so the preview matches what is run.
export function stringsForGroups(groups) {
  const build=wrap=>groups.map(g=>{const t=g.map(wrap);return t.length===1?t[0]:`(${t.join(' OR ')})`;}).join(' AND ');
  const plain=build(t=>`"${t}"`);
  return {openalex:plain,arxiv:build(t=>`all:"${t}"`),scholar:plain,scopus:`TITLE-ABS-KEY(${plain})`,dimensions:plain,lens:`(title:(${plain}) OR abstract:(${plain}))`};
}
export const draftFromConfig=config=>({topics:config.topics.map(t=>({id:t.id,name:t.name,purpose:t.purpose,rq:t.rq,queries:t.queries.map(q=>({id:q.id,text:groupsToText(q.groups)}))}))});
export function nextQueryId(topic) {
  const used=topic.queries.map(q=>Number(q.id.split('.')[1])||0);
  return `${topic.id}.${Math.max(0,...used)+1}`;
}
// Turn a draft into the payload, and say what is wrong and whether anything changed.
export function editState(draft,config) {
  const problems={},topics=[];
  for(const t of draft.topics) {
    const queries=[];
    for(const q of t.queries) {
      const {groups,error}=textToGroups(q.text);
      if(error)problems[q.id]=error;
      queries.push({id:q.id,groups});
    }
    if(!t.queries.length)problems[t.id]=`Topic ${t.id} needs at least one query.`;
    topics.push({id:t.id,name:t.name,purpose:t.purpose,rq:t.rq,queries});
  }
  const original=JSON.stringify(config.topics.map(t=>({id:t.id,name:t.name,purpose:t.purpose,rq:t.rq,queries:t.queries.map(q=>({id:q.id,groups:q.groups}))})));
  const dirty=JSON.stringify(topics)!==original;
  return {topics,problems,dirty,valid:!Object.keys(problems).length};
}
export function searchEditBar(state,running) {
  const count=Object.keys(state.problems).length;
  return `<div class="edit-bar ${state.dirty?'dirty':''}"><span>${running?'A search is running. Wait for it to finish before saving.':count?`${count} problem${count>1?'s':''} to fix before saving.`:state.dirty?'You have unsaved changes to the query set.':'No changes.'}</span><div class="head-actions">${button('Discard changes','search-edit-discard','','btn compact ghost','',state.dirty?'':'disabled')}${button('Save changes','search-edit-save','','btn compact primary','review',state.dirty&&state.valid&&!running?'':'disabled')}</div></div>`;
}
function queryCard(q,config,state,rel) {
  const parsed=textToGroups(q.text),used=(config.used||{})[q.id]||[];
  return `<article class="query-card" data-query="${esc(q.id)}"><div class="search-entry-top"><span><strong>${esc(q.id)}</strong> ${used.length?chip(`ran in ${used.length} run${used.length>1?'s':''}`,'blue'):chip('not run yet','')}</span>${button('Delete','search-query-delete',q.id,'btn compact ghost danger','trash')}</div>
    <textarea class="query-groups" data-qid="${esc(q.id)}" rows="${Math.max(3,q.text.split('\n').length+1)}" aria-label="Terms for query ${esc(q.id)}" placeholder="one line per group; alternatives separated by |">${esc(q.text)}</textarea>
    <p class="field-hint query-error" data-qerr="${esc(q.id)}">${esc(state.problems[q.id]||'')}</p>
    <pre class="query-string" data-preview="${esc(q.id)}">${esc(parsed.error?'':stringsForGroups(parsed.groups).scopus)}</pre>
    ${relevanceBadge(rel)}
    ${used.length?`<p class="small muted">This ID is in your logs and paper provenance (${esc(used.slice(0,3).join(', '))}${used.length>3?', …':''}). If you change what it searches, the old records no longer match. Consider adding a new ID instead.</p>`:''}</article>`;
}
export function searchEditView(ui,data) {
  const config=data.config,edit=data.edit,relevance=data.relevance?.queries||{};
  if(!edit?.draft)return '<p class="subtle">Loading…</p>';
  const state=editState(edit.draft,config);
  const topic=edit.draft.topics.find(t=>t.id===ui.searchEditTopic)||edit.draft.topics[0];
  const running=config.running||data.status?.state==='running';
  return `<div class="search-edit">
    <div class="notice blue">${icon('info')}<span>Each line is one group. Alternatives inside a line are separated by <strong>|</strong> and mean OR. Lines are combined with AND. Quotation marks and database syntax are added for you, and the preview shows the Scopus form. Query IDs are your provenance: papers and Search log entries remember them. Saving keeps a numbered copy of the old file and adds a line to the change log.</span></div>
    <div id="search-edit-bar">${searchEditBar(state,running)}</div>
    <div class="panel"><div class="panel-title"><h2>Topic</h2><div class="head-actions">${button('Edit topic','search-topic-edit',topic.id,'btn compact','edit')}${button('Add topic','search-topic-add','','btn compact','plus')}${button('Delete topic','search-topic-delete',topic.id,'btn compact ghost danger','trash')}</div></div><div class="panel-body">
      <label class="field">Choose a topic<select id="search-edit-topic">${edit.draft.topics.map(t=>`<option value="${esc(t.id)}" ${t.id===topic.id?'selected':''}>${esc(t.id)} ${esc(t.name)} (${t.queries.length})</option>`).join('')}</select></label>
      <p class="subtle"><strong>${esc(topic.name)}.</strong> ${esc(topic.purpose)} <span class="muted">Question: ${esc(topic.rq||'none')}</span></p>
      ${state.problems[topic.id]?`<p class="field-hint query-error">${esc(state.problems[topic.id])}</p>`:''}</div></div>
    ${topic.queries.map(q=>queryCard(q,config,state,relevance[q.id])).join('')}
    <p>${button(`Add a query to ${topic.id}`,'search-query-add',topic.id,'btn','plus')}</p>
    <div class="panel"><div class="panel-title"><h2>Change log</h2></div><div class="panel-body">${(config.changeLog||[]).length?[...config.changeLog].reverse().map(c=>`<p class="small"><strong>r${c.revision}</strong> ${esc(c.date)} · ${esc(c.summary)}</p>`).join(''):'<p class="subtle">No edits yet. Revision 0 is the file you started with.</p>'}</div></div>
  </div>`;
}

function progressPanel(job) {
  if(!job||job.state==='idle')return `<div class="panel search-progress"><div class="panel-title"><h2>Progress</h2></div><div class="panel-body"><p class="subtle">No search has run in this session. Start one above. Each run keeps its own dated folder under research/search-runs/.</p></div></div>`;
  const pct=job.total?Math.min(100,Math.round(job.done/job.total*100)):0;
  const label={running:job.cancelRequested?'Stopping…':'Running',done:'Finished',cancelled:'Stopped early',error:'Failed'}[job.state]||job.state;
  const tone={running:'blue',done:'green',cancelled:'amber',error:'amber'}[job.state]||'';
  const rows=(job.rows||[]).slice(-12).reverse();
  return `<div class="panel search-progress"><div class="panel-title"><h2>Progress</h2>${chip(label,tone)}</div><div class="panel-body">
    <div class="capacity-meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
    <p class="subtle">${job.done} of ${job.total} requests · run ${esc(job.runId)}${job.uniqueRecords!==undefined?` · ${job.uniqueRecords} unique records in the long list`:''}</p>
    ${job.error?`<div class="notice">${icon('info')}<span>${esc(job.error)}</span></div>`:''}
    ${rows.length?`<div class="table-wrap"><table class="search-table"><thead><tr><th>Query</th><th>Database</th><th>Hits</th><th>Kept</th><th>Status</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.queryId)}</td><td>${esc(r.source)}</td><td>${r.total??''}</td><td>${r.kept}</td><td>${esc(r.status)}</td></tr>`).join('')}</tbody></table></div>`:''}
  </div></div>`;
}

// Snowballing: start from the papers you included, follow their references (backward) and the papers that cite
// them (forward), and rank the candidates by how many of your papers they are linked to.
export function snowPanel(ui,data,running) {
  const n=(data.included||[]).length;
  return `<div class="panel search-snowball"><div class="panel-title"><h2>Snowball from included papers</h2></div><div class="panel-body">
    <p class="subtle">${n?`${n} paper${n>1?'s':''} marked include in your runs.`:'Mark some records include in Screen & relevance first.'} References that many of them share are likely foundational. Papers that cite several of them are the newest related work. The result is a new run that you screen like any other.</p>
    <label class="field">Direction<select id="snow-direction" ${running?'disabled':''}>${[['both','Both: references and citing papers'],['backward','Backward: their references'],['forward','Forward: papers that cite them']].map(([v,l])=>`<option value="${v}" ${ui.snowDirection===v?'selected':''}>${l}</option>`).join('')}</select></label>
    <label class="field">Citing papers kept per seed<input id="snow-per-seed" type="number" min="1" max="200" value="${esc(ui.snowPerSeed)}" ${running?'disabled':''}></label>
    <label class="field">References kept (top by how many seeds share them)<input id="snow-top" type="number" min="1" max="500" value="${esc(ui.snowTopN)}" ${running?'disabled':''}></label>
    <div class="head-actions">${button('Run snowball','snowball-run','','btn primary','play',n&&!running?'':'disabled')}</div>
    <p class="small muted">Uses OpenAlex. Records you have already seen in earlier runs are left out.</p></div></div>`;
}

export function searchRunView(S,ui,data) {
  const head=`<div class="page-head"><div><h1>Run the literature search</h1><p>Run the protocol's queries from here, then log, import and screen. Every run is dated and kept.</p></div><div class="head-actions">${button('Protocol note','go','notes','btn','note')}</div></div>`;
  if(data.error)return `${head}<div class="notice">${icon('info')}<span>${esc(data.error)}</span></div><p>${button('Try again','search-reload','','btn primary')}</p>`;
  const config=data.config;
  if(!config)return `${head}<p class="subtle">Loading the query set…</p>`;
  const tabs=`<div class="filters"><div class="segments">${[['run','Run'],['screen','Screen & relevance'],['edit','Edit queries']].map(([v,l])=>`<button data-action="search-tab" data-id="${v}" class="${ui.searchTab===v?'active':''}">${l}</button>`).join('')}</div><span class="subtle">${config.topics.length} topics · ${config.topics.reduce((n,t)=>n+t.queries.length,0)} queries · revision ${config.revision}</span></div>`;
  if(ui.searchTab==='edit')return `${head}${tabs}${searchEditView(ui,data)}`;
  if(ui.searchTab==='screen')return `${head}${tabs}${screenView(ui,data)}`;
  const job=data.status||{state:'idle'},running=job.state==='running';
  const chosen=selectedTopics(config,ui),size=planSize(config,ui);
  const manualTopic=config.topics.find(t=>t.id===ui.searchManualTopic)||config.topics[0];
  const plan=`<div class="panel search-plan"><div class="panel-title"><h2>How it works</h2></div><div class="panel-body"><ol class="plain-steps">
    <li><strong>Run.</strong> arXiv, OpenAlex, Scopus and IEEE Xplore (the last two with a key) are searched from here with the protocol's strings.</li>
    <li><strong>Log.</strong> One Search log entry per query and database, with the exact string and the database's hit count.</li>
    <li><strong>Import.</strong> The de-duplicated long list becomes candidate papers, each with its query as provenance.</li>
    <li><strong>Manual databases.</strong> Scopus, Dimensions, Lens, Google Scholar and IEEE Xplore have no free API here. Copy their strings below, run them yourself, and import the CSV you export.</li></ol></div></div>`;
  const topics=`<div class="panel search-topics"><div class="panel-title"><h2>Topics</h2><div class="head-actions">${button('All','search-topics-all','','btn compact ghost')}${button('None','search-topics-none','','btn compact ghost')}</div></div><div class="panel-body"><div class="topic-checks">${config.topics.map(t=>`<label class="topic-check"><input type="checkbox" data-action="search-topic" data-id="${esc(t.id)}" ${chosen.some(c=>c.id===t.id)?'checked':''} ${running?'disabled':''}><span><strong>${esc(t.id)}</strong> ${esc(t.name)} <small class="muted">${t.queries.length} queries · ${esc(t.rq)}</small></span></label>`).join('')}</div></div></div>`;
  const sources=`<div class="panel search-sources"><div class="panel-title"><h2>Databases and size</h2></div><div class="panel-body">
    ${config.sources.map(s=>`<label class="topic-check"><input type="checkbox" data-action="search-source" data-id="${esc(s.id)}" ${ui.searchSources.includes(s.id)&&s.available!==false?'checked':''} ${running||s.available===false?'disabled':''}><span>${esc(s.label)}${s.id==='openalex'?` <small class="muted">${config.openalexKey?'key found in .env':'no key: small shared daily budget'}</small>`:''}${s.id==='arxiv'&&config.arxivCooldown?` <small class="muted">arXiv refused requests (HTTP ${esc(config.arxivCooldown.code)}) at ${esc(String(config.arxivCooldown.at).replace('T',' '))}, so it is skipped until ${esc(new Date(config.arxivCooldown.until*1000).toLocaleString([], {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))}. </small><button class="text-btn" data-action="search-arxiv-reset" type="button">Try again now</button>`:''}${s.id==='scopus'?` <small class="muted">${s.available===false?'add SCOPUS_API_KEY to .env to use it':'key found in .env. Abstracts are not included'}</small>`:''}${s.id==='ieee'?` <small class="muted">${s.available===false?'add IEEE_API_KEY to .env to use it':'key found in .env'}</small>`:''}</span></label>`).join('')}
    <label class="field">Records kept per query and database<input id="search-limit" type="number" min="1" max="${config.maxLimit}" value="${esc(ui.searchLimit)}" ${running?'disabled':''}></label>
    <p class="subtle">${size.queries} queries, ${size.requests} requests, about ${duration(size.seconds)}. The database's own hit count is always recorded; the limit only caps what is kept for screening.</p>
    <label class="field">Only records published since (optional)<input id="search-since" type="date" value="${esc(ui.searchSince||'')}" ${running?'disabled':''}></label>
    <div class="head-actions">${button('Since the last run','search-since-last','','btn compact ghost','','')}${ui.searchSince?button('Clear date','search-since-clear','','btn compact ghost'):''}</div>
    <p class="small muted">${ui.searchSince?`This works like a search alert: only records published since ${esc(ui.searchSince)}, and records you have already seen in earlier runs are left out.`:'Use this to check for new papers without starting over. Run it every week or two.'}</p>
    ${!config.openalexKey?`<p class="small muted">To use your OpenAlex key, put OPENALEX_API_KEY=… in the .env file in the project folder and restart the server. The key never reaches this page.</p>`:''}
    <div class="head-actions">${running?button('Stop after this query','search-cancel','','btn danger'):button('Run the search','search-run','','btn primary','play',size.requests&&ui.searchSources.length?'':'disabled')}</div></div></div>`;
  const runs=`<div class="panel search-runs"><div class="panel-title"><h2>Search history</h2></div><div class="panel-body">${data.runs.length?data.runs.map(r=>{
    const logged=S.searches.filter(s=>s.runId===r.id).length;
    return `<article class="search-entry"><div class="search-entry-top"><span>${esc(r.id)}</span><span class="muted small">${r.kind==='snowball'?`Snowball (${esc(r.direction||'')}) from ${r.seeds} papers`:`${esc((r.sources||[]).join(' + '))} · ${(r.topics||[]).length} topics${r.since?` · since ${esc(r.since)}`:''}`} · ${r.queries}/${r.expected} requests${r.cancelled?' · stopped early':''}</span></div>
      <p class="subtle">${r.uniqueRecords} unique records${r.merged?.added!==undefined?`, ${r.merged.added} new in the screening list`:''}. ${logged?`${logged} Search log entries from this run.`:'Not logged yet.'}</p>
      <div class="head-actions">${r.kind==='snowball'?'':button('Log these searches','search-log-run',r.id,'btn compact','review')}<a class="btn compact" href="/api/search/runs/${encodeURIComponent(r.id)}/long-list.csv" download="long-list-${esc(r.id)}.csv">${icon('download')}<span>Download CSV</span></a></div></article>`;
  }).join(''):'<p class="subtle">No searches yet. Each one is kept here as a dated record, and its records are merged into the screening list.</p>'}</div></div>`;
  const manual=`<div class="panel search-manual"><div class="panel-title"><h2>Strings for manual databases</h2></div><div class="panel-body">
    <p class="subtle">Paste into Scopus Advanced search, Dimensions, Lens, Google Scholar or IEEE Xplore. Record the hit count with “Log count”. Export a CSV and use Import search results in Papers.</p>
    <label class="field">Topic<select id="search-manual-topic">${config.topics.map(t=>`<option value="${esc(t.id)}" ${t.id===manualTopic.id?'selected':''}>${esc(t.id)} ${esc(t.name)}</option>`).join('')}</select></label>
    ${manualTopic.queries.map(q=>`<article class="search-entry"><div class="search-entry-top"><span>${esc(q.id)}</span></div>
      <pre class="query-string">${esc(q.strings.scopus)}</pre>
      <div class="head-actions">${button('Copy Scopus','search-copy',`${q.id}|scopus`,'btn compact','note')}${button('Copy Dimensions','search-copy',`${q.id}|dimensions`,'btn compact','note')}${button('Copy Lens','search-copy',`${q.id}|lens`,'btn compact','note')}${button('Copy Scholar / IEEE','search-copy',`${q.id}|scholar`,'btn compact','note')}${button('Log Scopus count','search-log-manual',`${q.id}|scopus`,'btn compact','plus')}</div></article>`).join('')}</div></div>`;
  return `${head}${tabs}${workflowPanel()}<div class="search-layout"><div class="stack">${plan}${topics}${sources}${snowPanel(ui,data,running)}</div><div class="stack">${progressPanel(job)}${runs}${manual}</div></div>`;
}
