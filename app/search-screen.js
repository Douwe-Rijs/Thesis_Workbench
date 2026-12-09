import {esc,icon,chip} from './lib.js';

// Screening a run's long list and the relevance of each query.
// Relevant = include or maybe, among the records you screened. The thresholds follow the TU Delft
// "Making a search plan" page: under 50% relevant, adjust the terms; about 80% is a proper search;
// everything relevant, check that you are not missing literature.

export const PAGE_SIZE=20;
export const exclusionReasons=[['X1','X1 duplicate'],['X2','X2 off topic'],['X3','X3 passing mention only'],['X4','X4 no full text'],['X5','X5 not English'],['X6','X6 superseded']];
export const signalInfo={
  few:{label:'Too few screened',tone:'',advice:'Screen at least 5 records for this query before judging it.'},
  adjust:{label:'Adjust the terms',tone:'amber',advice:'Under 50% relevant. Rewrite the terms, then rerun the query.'},
  ok:{label:'Acceptable',tone:'blue',advice:'50 to 79% relevant. Read the excluded titles for words to drop or add.'},
  good:{label:'Good',tone:'green',advice:'About 80% or more relevant, which TU Delft calls a proper search.'},
  broaden:{label:'Everything relevant',tone:'amber',advice:'All screened records are relevant. Check that the query is not too narrow and missing literature.'}
};
const button=(label,action,id='',cls='btn',extra='')=>`<button class="${cls}" ${extra} aria-label="${esc(label)}" data-action="${action}" ${id!==''?`data-id="${esc(id)}"`:''}><span>${esc(label)}</span></button>`;

// Where a record came from. Snowball records say how many of your included papers they are linked to.
export function seedsLine(r) {
  const n=Number(r.seeds)||0;
  if(n) {
    const back=/SB\.b/.test(r.found_by||''),fwd=/SB\.f/.test(r.found_by||'');
    const how=back&&fwd?'is referenced by and cites':back?'is referenced by':'cites';
    return `Snowball: ${how} ${n} of your included papers`;
  }
  return `Found by ${esc(r.found_by)}`;
}
export function abstractText(entry) {
  if(!entry||entry.loading)return '<span class="muted">Loading the abstract…</span>';
  if(entry.error)return `<span class="muted">${esc(entry.error)}</span>`;
  return entry.text?esc(entry.text):'<span class="muted">No abstract is available for this record. Open the link to read it at the source.</span>';
}
export function relevanceBadge(rel) {
  if(!rel)return '';
  const info=signalInfo[rel.signal]||signalInfo.few;
  return `<span class="relevance-badge">${chip(`${rel.percent}% relevant · ${rel.relevant} of ${rel.screened} screened`,info.tone)}<span class="small muted">${esc(info.label)}. ${esc(info.advice)}</span></span>`;
}

export const defaultScreenFilters={screenQuery:'',screenText:'',screenYearFrom:'',screenMinQueries:false,screenSort:'list',screenMinSeeds:0};
export const sortOptions=[['list','As listed'],['cited','Most cited first'],['year','Newest first'],['hits','Found by most queries']];

// found_by looks like "T1.4:arxiv T1.4:openalex T2.7:arxiv"; the query is the part before the colon.
export function queryIds(r) {
  return [...new Set(String(r.found_by||'').split(/\s+/).filter(Boolean).map(t=>t.split(':')[0]))];
}
// Words must all appear in title, authors or venue. A word with a leading minus must not appear.
function scopeMatcher(opts={}) {
  const words=String(opts.text||'').toLowerCase().split(/\s+/).filter(Boolean);
  const wanted=words.filter(w=>!w.startsWith('-')),unwanted=words.filter(w=>w.startsWith('-')&&w.length>1).map(w=>w.slice(1));
  const from=parseInt(opts.yearFrom,10)||0;
  return r=>{
    const ids=queryIds(r);
    if(opts.query&&!ids.includes(opts.query))return false;
    if(opts.minQueries&&ids.length<2)return false;
    if(opts.minSeeds&&!(Number(r.seeds)>=opts.minSeeds))return false;
    if(from&&!(parseInt(r.year,10)>=from))return false;
    if(wanted.length||unwanted.length) {
      const hay=`${r.title} ${r.authors} ${r.venue}`.toLowerCase();
      if(!wanted.every(w=>hay.includes(w))||unwanted.some(w=>hay.includes(w)))return false;
    }
    return true;
  };
}
export function scopeRecords(records,opts={}) {
  const keep=scopeMatcher(opts);
  return records.map((r,index)=>({r,index})).filter(({r})=>keep(r));
}
export function sortItems(items,sort) {
  const key={cited:({r})=>-(Number(r.cited_by)||0),year:({r})=>-(parseInt(r.year,10)||0),hits:({r})=>-queryIds(r).length}[sort];
  return key?[...items].sort((a,b)=>key(a)-key(b)||a.index-b.index):items;
}
export function filterRecords(records,filter,opts={}) {
  const keep={undecided:r=>!r.decision,all:()=>true,include:r=>r.decision==='include',maybe:r=>r.decision==='maybe',exclude:r=>r.decision==='exclude'}[filter]||(()=>true);
  return sortItems(scopeRecords(records,opts).filter(({r})=>keep(r)),opts.sort);
}
export function queryProgress(records) {
  const out={};
  for(const r of records)for(const id of queryIds(r)) {
    const e=out[id]||(out[id]={total:0,screened:0});
    e.total++;if(r.decision)e.screened++;
  }
  return out;
}
// Adding records to the library: only the ones you included (optionally the maybe ones too, kept as hidden candidates).
export function importForm(counts) {
  const {include=0,maybe=0}=counts||{};
  return `<div class="dialog-head"><h2 id="dialog-title">Add included papers to the library?</h2><button class="icon-btn" data-action="close-dialog" aria-label="Close">${icon('close')}</button></div><div class="dialog-body"><p><strong>${include}</strong> records marked include and <strong>${maybe}</strong> marked maybe. Included records enter the library as To read, unverified, each with its query as provenance. Records you have not included stay in the screening list, where they remain traceable. Works already in the library only gain provenance.</p></div><div class="dialog-foot"><span></span><div class="dialog-foot-actions"><button class="btn" data-action="close-dialog">Cancel</button>${maybe?`<button class="btn" data-action="perform-import-run" data-id="maybe">Add included and ${maybe} maybe (hidden)</button>`:''}<button class="btn primary" data-action="perform-import-run" data-id="include" ${include?'':'disabled'}>Add ${include} included</button></div></div>`;
}
export function bulkForm(count,reason) {
  const label=exclusionReasons.find(([v])=>v===reason)?.[1]||reason;
  return `<div class="dialog-head"><h2 id="dialog-title">Exclude ${count} records?</h2><button class="icon-btn" data-action="close-dialog" aria-label="Close">${icon('close')}</button></div><div class="dialog-body"><p>This marks the ${count} undecided records in the current view as <strong>exclude</strong> with the reason <strong>${esc(label)}</strong>. Records you already decided are not touched. You can change any of them afterwards.</p></div><div class="dialog-foot"><span></span><div class="dialog-foot-actions"><button class="btn" data-action="close-dialog">Cancel</button><button class="btn primary" data-action="perform-screen-bulk" data-id="${esc(reason)}">Exclude ${count}</button></div></div>`;
}

export function countDecisions(records) {
  const out={all:records.length,undecided:0,include:0,maybe:0,exclude:0};
  for(const r of records)out[r.decision||'undecided']++;
  return out;
}

function relevanceTable(config,relevance) {
  const rows=[];
  for(const topic of config.topics)for(const q of topic.queries) {
    const rel=relevance?.queries?.[q.id];
    if(rel)rows.push({q,topic,rel});
  }
  if(!rows.length)return `<div class="notice blue">${icon('info')}<span>No query has screened records yet. Mark records below as include, maybe or exclude. The percentage per query appears here once a query has at least ${relevance?.minScreened??5} screened records.</span></div>`;
  const attention=rows.filter(({rel})=>rel.signal==='adjust'||rel.signal==='broaden');
  return `${attention.length?`<div class="notice">${icon('info')}<span>${attention.length} ${attention.length>1?'queries need':'query needs'} a second look: ${attention.map(({q,rel})=>`<strong>${esc(q.id)}</strong> (${rel.percent}%)`).join(', ')}. Edit them in <em>Edit queries</em>.</span></div>`:''}
  <div class="table-wrap"><table class="search-table"><thead><tr><th>Query</th><th>Found</th><th>Screened</th><th>Include</th><th>Maybe</th><th>Exclude</th><th>Relevant</th><th>Signal</th><th></th></tr></thead><tbody>${rows.map(({q,rel})=>{
    const info=signalInfo[rel.signal];
    return `<tr><td><strong>${esc(q.id)}</strong></td><td>${rel.found}</td><td>${rel.screened}</td><td>${rel.include}</td><td>${rel.maybe}</td><td>${rel.exclude}</td><td>${rel.percent}%</td><td>${chip(info.label,info.tone)}</td><td>${button('Screen','screen-query',q.id,'btn compact')}</td></tr>`;}).join('')}</tbody></table></div>`;
}

export function screenView(ui,data) {
  const config=data.config,screen=data.screen||null;
  const records=screen?.records||[];
  if(screen&&!records.length)return `<div class="notice blue">${icon('info')}<span>Nothing to screen yet. Run a search on the Run tab: every record it finds, and every paper you include, appears here as one list.</span></div>`;
  const opts={query:ui.screenQuery||'',text:ui.screenText||'',yearFrom:ui.screenYearFrom||'',minQueries:!!ui.screenMinQueries,minSeeds:Number(ui.screenMinSeeds)||0,sort:ui.screenSort||'list'};
  const scoped=scopeRecords(records,opts);
  const counts=countDecisions(scoped.map(x=>x.r));
  const filtered=filterRecords(records,ui.screenFilter,opts);
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)),page=Math.min(ui.screenPage||0,pages-1);
  const shown=filtered.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  const filters=[['undecided',`Undecided ${counts.undecided}`],['include',`Include ${counts.include}`],['maybe',`Maybe ${counts.maybe}`],['exclude',`Exclude ${counts.exclude}`],['all',`All ${counts.all}`]];
  const progress=queryProgress(records);
  const openAbs=new Set(ui.screenOpenAbs||[]);
  const queryOptions=config.topics.flatMap(t=>t.queries).filter(q=>progress[q.id]);
  const scopeActive=!!(opts.query||opts.text.trim()||opts.yearFrom||opts.minQueries||opts.minSeeds);
  const hasSeeds=records.some(r=>Number(r.seeds)>0);
  const bulkCount=scopeActive?filtered.filter(({r})=>!r.decision).length:0;
  const picked=opts.query?progress[opts.query]:null,pickedRel=opts.query?data.relevance?.queries?.[opts.query]:null;
  return `<div class="screen-view">
    <div class="notice blue">${icon('info')}<span><strong>Relevant</strong> means include or maybe, among the records you screened. It measures the kept records of each query, ranked by the database, so a low percentage means the query's wording pulls in the wrong papers. Your decisions are saved in the screening list and in a ledger, so they are never lost.</span></div>
    <div class="panel search-relevance"><div class="panel-title"><h2>Relevance per query</h2></div><div class="panel-body">${relevanceTable(config,data.relevance)}</div></div>
    <div class="panel search-screening"><div class="panel-title"><h2>Screen records</h2></div><div class="panel-body">
      <p class="small muted">One list for everything you have searched. Every search, alert and snowball adds to it, a decision you made once is kept, and a paper you include stays here for good, even if you change the query that found it.</p>
      <div class="head-actions">${button('Add included papers to the library','screen-add-library','','btn compact primary','plus')}<a class="btn compact" href="/api/search/pool.csv" download="screening-list.csv">${icon('download')}<span>Download CSV</span></a></div>
      <div class="screen-filters">
        <label class="field">Query<select id="screen-query"><option value="">All queries (${records.length} records)</option>${queryOptions.map(q=>{const e=progress[q.id];return `<option value="${esc(q.id)}" ${opts.query===q.id?'selected':''}>${esc(q.id)} · ${e.screened} of ${e.total} screened</option>`;}).join('')}</select></label>
        <label class="field">Title or author contains<input id="screen-text" type="search" placeholder="mass payload -quadruped" value="${esc(ui.screenText||'')}"></label>
        <label class="field">Year from<input id="screen-year" type="number" min="1900" max="2100" placeholder="2020" value="${esc(ui.screenYearFrom||'')}"></label>
        <label class="field">Sort<select id="screen-sort">${sortOptions.map(([v,l])=>`<option value="${v}" ${opts.sort===v?'selected':''}>${esc(l)}</option>`).join('')}</select></label>
        ${hasSeeds?`<label class="field">Linked to your included papers<select id="screen-seeds">${[[0,'Any number of seeds'],[2,'2 or more'],[3,'3 or more'],[4,'4 or more']].map(([v,l])=>`<option value="${v}" ${opts.minSeeds===v?'selected':''}>${l}</option>`).join('')}</select></label>`:''}
        <label class="check-option"><input id="screen-multi" type="checkbox" ${opts.minQueries?'checked':''}> Found by 2 or more queries</label>
        ${scopeActive?button('Clear filters','screen-clear-filters','','btn compact ghost'):''}
      </div>
      ${picked?`<p class="small muted"><strong>${esc(opts.query)}</strong>: ${picked.screened} of ${picked.total} screened.${pickedRel?'':' The relevance percentage appears once enough records are screened.'}</p>${pickedRel?relevanceBadge(pickedRel):''}`:''}
      <p class="small muted">A word with a leading minus is left out. Filters change what you see here, not what is saved.</p>
      <div class="filters"><div class="segments">${filters.map(([v,l])=>`<button data-action="screen-filter" data-id="${v}" class="${ui.screenFilter===v?'active':''}">${l}</button>`).join('')}</div></div>
      ${!screen?'<p class="subtle">Loading records…</p>':shown.length?shown.map(({r,index})=>`<article class="screen-row ${r.decision?'decided '+r.decision:''}">
        <div class="screen-main"><h3>${r.url?`<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a>`:esc(r.title)}</h3>
          <p class="small muted">${esc(r.authors.split(';').slice(0,3).join(';'))}${r.authors.split(';').length>3?' et al.':''} · ${esc(r.year)} · ${esc(r.venue||'venue unknown')}${r.cited_by?` · cited ${esc(r.cited_by)}`:''}</p>
          <p class="small muted">${seedsLine(r)}</p>
          ${openAbs.has(r.key)?`<div class="abstract-box">${abstractText(data.abstracts?.[r.key])}</div>`:''}</div>
        <div class="screen-actions">${button(openAbs.has(r.key)?'Hide abstract':'Abstract','screen-abstract',index,'btn compact ghost')}${['include','maybe','exclude'].map(d=>button(d[0].toUpperCase()+d.slice(1),`screen-${d}`,index,`btn compact ${r.decision===d?'primary':''}`)).join('')}${r.decision?button('Clear','screen-clear',index,'btn compact ghost'):''}
          ${r.decision==='exclude'?`<select id="screen-reason-${index}" aria-label="Exclusion reason"><option value="">Reason…</option>${exclusionReasons.map(([v,l])=>`<option value="${v}" ${r.reason===v?'selected':''}>${esc(l)}</option>`).join('')}</select>`:''}</div></article>`).join(''):`<p class="subtle">${counts.all?'Nothing in this view.':'This run kept no records.'}</p>`}
      ${bulkCount?`<div class="filters"><span class="subtle">${bulkCount} undecided in this view.</span>${button(`Exclude all ${bulkCount}…`,'screen-bulk-ask','','btn compact')}<select id="screen-bulk-reason" aria-label="Reason for bulk exclusion">${exclusionReasons.map(([v,l])=>`<option value="${v}" ${v==='X2'?'selected':''}>${esc(l)}</option>`).join('')}</select></div>`:''}
      ${filtered.length>PAGE_SIZE?`<div class="filters"><span class="subtle">${page*PAGE_SIZE+1} to ${Math.min(filtered.length,(page+1)*PAGE_SIZE)} of ${filtered.length}</span><div class="head-actions">${button('Previous','screen-page','-1','btn compact',page?'':'disabled')}${button('Next','screen-page','1','btn compact',page<pages-1?'':'disabled')}</div></div>`:''}
    </div></div></div>`;
}
