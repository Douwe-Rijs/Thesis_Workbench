export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const uid = prefix => `${prefix}-${crypto.randomUUID()}`;
export const iso = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
export const dateObj = str => new Date(`${str}T12:00:00`);
export const today = () => iso(new Date());
export const addDays = (str, count) => { const d = dateObj(str); d.setDate(d.getDate()+count); return iso(d); };
export const diffDays = (a,b) => Math.round((dateObj(a)-dateObj(b))/86400000);
export const monday = str => { const d=dateObj(str); return addDays(str,-((d.getDay()+6)%7)); };
export const fmtDate = (str, options = {}) => str ? dateObj(str).toLocaleDateString('en-GB',{day:'numeric',month:'short',...options}) : 'No date';
export const rangeLabel = (start,end) => `${fmtDate(start)} – ${fmtDate(end,{year:'numeric'})}`;
export const inWeek = (date, week) => Boolean(date && date >= week && date <= addDays(week,6));
export const sum = (items,key) => items.reduce((total,item)=>total+(Number(item[key])||0),0);
export function flowSummary(tasks, asOf=today()) {
  const validDate=value=>{
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=dateObj(value);
    return !Number.isNaN(date.getTime())&&iso(date)===value;
  };
  const active=tasks.filter(t=>['doing','blocked'].includes(t.status));
  // Deliberately deferred work is still started, unfinished work.
  const unfinished=tasks.filter(t=>t.status!=='done'&&(
    ['doing','blocked'].includes(t.status)||(t.started&&(!validDate(t.started)||t.started<=asOf))
  ));
  const datedOpen=unfinished.filter(t=>validDate(t.started)&&t.started<=asOf)
    .map(t=>({id:t.id,title:t.title,days:diffDays(asOf,t.started)})).sort((a,b)=>b.days-a.days);
  const finished=tasks.filter(t=>t.status==='done');
  const datedFinished=finished.filter(t=>validDate(t.completed)&&t.completed<=asOf);
  const recent=datedFinished.filter(t=>t.completed>=addDays(asOf,-6));
  const cycles=datedFinished.filter(t=>validDate(t.started)&&t.started<=t.completed)
    .map(t=>diffDays(t.completed,t.started)).sort((a,b)=>a-b);
  const middle=Math.floor(cycles.length/2);
  const median=cycles.length?(cycles.length%2?cycles[middle]:(cycles[middle-1]+cycles[middle])/2):null;
  return {
    wip:unfinished.length, active:active.length, deferred:unfinished.length-active.length,
    throughput:recent.length, oldest:datedOpen[0]||null,
    undatedOpen:unfinished.length-datedOpen.length, medianCycle:median, measuredCycles:cycles.length,
    excludedCycles:finished.length-cycles.length,
  };
}
export const safeUrl = value => {
  if (!value) return '';
  try { const url = new URL(value); return ['http:','https:','zotero:'].includes(url.protocol) ? url.href : ''; } catch { return ''; }
};
export const external = (url,label,cls='') => safeUrl(url) ? `<a class="${esc(cls)}" href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : `<span>${esc(label)}</span>`;
export const initials = str => (str||'').split(/\s+/).map(s=>s[0]).slice(0,2).join('').toUpperCase();
export function download(name,text,type='text/plain') {
  const url=URL.createObjectURL(text instanceof Blob ? text : new Blob([text],{type}));
  const a=document.createElement('a'); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export const cleanDOI = value => String(value||'').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i,'').replace(/^doi:\s*/i,'');
const icons = {
  desk:'M3 4h18v12H3z M8 20h8 M12 16v4',
  calendar:'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2 M14 14h2 M8 18h2',
  board:'M3 4h5v16H3z M10 4h5v11h-5z M17 4h4v14h-4z',
  book:'M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3z M12 6v16',
  flask:'M9 3h6 M10 3v7L4 20q-1 1 1 1h14q2 0 1-1l-6-10V3 M8 14h8',
  note:'M5 3h11l4 4v14H5z M16 3v5h4 M8 12h9 M8 16h6',
  review:'M5 4h14v17H5z M9 2h6v4H9z M8 11l2 2 5-5 M8 17h8',
  settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2',
  search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
  plus:'M12 5v14 M5 12h14',
  minus:'M5 12h14',
  graph:'M4 5a2 2 0 1 0 4 0 2 2 0 0 0-4 0 M16 5a2 2 0 1 0 4 0 2 2 0 0 0-4 0 M10 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0 M8 5h8 M7 7l4 9 M17 7l-4 9',
  arrow:'M5 12h14 M14 7l5 5-5 5',
  chevron:'M9 5l7 7-7 7',
  left:'M15 5l-7 7 7 7',
  check:'M5 12l4 4L19 6',
  close:'M6 6l12 12 M18 6 6 18',
  clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',
  link:'M10 8l2-2a4 4 0 0 1 6 6l-2 2 M14 16l-2 2a4 4 0 0 1-6-6l2-2 M9 15l6-6',
  download:'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4',
  upload:'M12 16V4 M7 9l5-5 5 5 M4 17v4h16v-4',
  flag:'M5 22V3 M5 3h14l-3 5 3 5H5',
  pause:'M8 5v14 M16 5v14',
  play:'M7 4l14 8-14 8z',
  dots:'M5 12h.01 M12 12h.01 M19 12h.01',
  mail:'M3 5h18v14H3z M3 5l9 7 9-7',
  info:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 11v6 M12 7h.01',
  warning:'M12 3 2 21h20L12 3z M12 9v5 M12 17h.01',
  menu:'M4 6h16 M4 12h16 M4 18h16',
  folder:'M3 5h7l2 3h9v13H3z',
  target:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  edit:'M4 17l-1 4 4-1L20 7l-3-3L4 17z M14 7l3 3',
  trash:'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
};
export const icon = (name, cls='') => `<svg class="icon ${esc(cls)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.note}"/></svg>`;
export function options(values,current,empty='') {
  return (empty ? `<option value="">${esc(empty)}</option>` : '')+values.map(v=>{
    const [value,label]=Array.isArray(v)?v:[v,v];
    return `<option value="${esc(value)}" ${String(current??'')===String(value)?'selected':''}>${esc(label)}</option>`;
  }).join('');
}
export const streams = [['setup','Setup'],['literature','Literature'],['research','Research and experiments'],['fieldwork','Fieldwork or hardware'],['writing','Writing'],['admin','Admin and graduation']];
export const states = [['backlog','Backlog'],['next','Next'],['doing','Doing'],['blocked','Blocked'],['done','Done']];
export const paperStates = [['inbox','To read'],['reading','Reading'],['read','Read'],['cited','In the draft'],['candidate','Search candidate'],['excluded','Excluded']];
// Excluded papers stay in the library for traceability but are hidden unless you pick the Excluded stage.
export const isExcluded=p=>p.status==='excluded';
// The library shows the papers you chose. Search candidates (found, not included) and excluded papers stay stored for
// traceability, but are hidden unless you pick their stage.
export const isHidden=p=>p.status==='excluded'||p.status==='candidate';
export const visiblePapers=(papers,status='')=>papers.filter(p=>status?p.status===status:!isHidden(p));
// What kind of source it is. Preprints are not peer reviewed, so they need a closer look at reliability.
export const pubTypes = [['','Not set'],['peer-reviewed','Peer-reviewed article or proceedings'],['preprint','Preprint (not peer reviewed)'],['thesis','Thesis'],['report','Report, standard or patent'],['web','Web page or other']];
export const verifyStates = [['unverified','Needs verification'],['verified','Bibliography checked'],['mismatch','Metadata mismatch']];
// Labels for the paper comparison fields. Change them here to fit your field; the stored keys stay the same.
export const extractionLabels = {focus:'What it studies',approach:'Approach or method',cost:'Cost, trade-offs or stopping rule',platform:'Setting or platform',validation:'Validation and scope'};
export const streamName = value => streams.find(s=>s[0]===value)?.[1]||value;
export const stateName = value => states.find(s=>s[0]===value)?.[1]||value;
export const chip = (text,kind='neutral') => `<span class="chip ${esc(kind)}">${esc(text)}</span>`;
export const empty = (title,body,button='') => `<div class="empty-state">${icon('folder')}<h3>${esc(title)}</h3><p>${esc(body)}</p>${button}</div>`;

// Read common .bib exports, including nested braces, quoted values and multiline fields.
// Preserve raw records so unsupported BibTeX constructs are never silently discarded.
export function parseBibTeX(text) {
  const records=[]; let at=0;
  while(at<text.length) {
    const m=/@([a-z]+)\s*([({])/ig; m.lastIndex=at; const match=m.exec(text); if(!match)break;
    let start=m.lastIndex, end=start, depth=1, quoted=false, escaped=false;
    const opener=match[2], closer=opener==='{'?'}':')';
    for(;end<text.length;end++) {
      const c=text[end];
      if(escaped){escaped=false;continue;}
      if(c==='\\'){escaped=true;continue;}
      if(c==='"'){quoted=!quoted;continue;}
      if(!quoted && c===opener)depth++;
      if(!quoted && c===closer && --depth===0)break;
    }
    at=end+1;
    if(depth!==0)throw new Error('A BibTeX entry has an unclosed brace or quote.');
    if(['comment','preamble','string'].includes(match[1].toLowerCase()))continue;
    const body=text.slice(start,end), comma=body.indexOf(',');
    if(comma<0)continue;
    const citationKey=body.slice(0,comma).trim(), fields={}; let p=comma+1;
    while(p<body.length) {
      const f=/\s*,?\s*([a-z][a-z0-9_-]*)\s*=\s*/iy;f.lastIndex=p;
      const fm=f.exec(body); if(!fm)break;p=f.lastIndex;
      let value='', c=body[p];
      if(c==='{' || c==='"') {
        const close=c==='{'?'}':'"';let d=1;p++;const s=p;let slash=false;
        for(;p<body.length;p++){
          if(slash){slash=false;continue;}if(body[p]==='\\'){slash=true;continue;}
          if(c==='{' && body[p]==='{')d++;
          if(body[p]===close && (c==='"' || --d===0))break;
        }
        value=body.slice(s,p);p++;
      } else {
        const s=p;while(p<body.length && body[p]!==',')p++;value=body.slice(s,p).trim();
      }
      fields[fm[1].toLowerCase()]=value.trim();
    }
    const readable=s=>String(s||'').replace(/\\&/g,'&').replace(/[{}]/g,'').replace(/\\(?:textit|textbf|emph)\s*/g,'');
    if(fields.title)records.push({
      title:readable(fields.title), authors:readable(fields.author).replace(/\s+and\s+/g,'; '),
      year:readable(fields.year), venue:readable(fields.journal||fields.booktitle||fields.publisher),
      doi:cleanDOI(fields.doi), url:fields.url||(fields.doi?`https://doi.org/${cleanDOI(fields.doi)}`:''),
      citationKey, bibtex:text.slice(match.index,at), importedFields:fields,
    });
  }
  return records;
}
export function toBibTeX(paper) {
  if(paper.bibtex?.trim()) return paper.bibtex.trim();
  const value=s=>String(s||'').replace(/[{}]/g,'').replace(/\r?\n/g,' ').replace(/(?<!\\)&/g,'\\&');
  const key=paper.citationKey||`${String(paper.authors||'Author').split(/[ ,;]/)[0].replace(/\W/g,'')}${paper.year||''}${paper.id.slice(-5)}`;
  const fields={title:paper.title,author:String(paper.authors||'').replace(/;\s*/g,' and '),year:paper.year,booktitle:paper.venue,doi:paper.doi,url:paper.url};
  return `@misc{${key},\n${Object.entries(fields).filter(([,v])=>v).map(([k,v])=>`  ${k} = {${value(v)}}`).join(',\n')}\n}`;
}
export function csv(rows) {
  return rows.map(row=>row.map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\r\n');
}
export function textMarkup(text) {
  // Notes are plain text. Only lightweight paragraph/list formatting is interpreted.
  return esc(text).split(/\n\n+/).map(p=>`<p>${p.replace(/\n/g,'<br>')}</p>`).join('');
}
export function validateState(value) {
  const lists=['phases','milestones','tasks','papers','notes','experiments','reviews','sessions','searches','decisions','chapters'];
  if(!value || value.schemaVersion!==1 || typeof value.project!=='object' || !value.project) throw new Error('This is not a Thesis Workbench version 1 export.');
  if(typeof value.project.title!=='string'||!value.project.title.trim()||!Array.isArray(value.project.rq)) throw new Error('The project title or research questions are missing.');
  for(const key of ['reviewStart','thesisStart','defence','breakStart','breakEnd'])if(!/^\d{4}-\d{2}-\d{2}$/.test(value.project[key]||''))throw new Error(`The project is missing a valid ${key} date.`);
  for(const key of ['weeklyHours','wipLimit','focusMinutes'])if(!(Number(value.project[key])>0))throw new Error(`The project is missing a positive ${key} setting.`);
  for(const key of lists) {
    if(!Array.isArray(value[key]))throw new Error(`The export is missing ${key}.`);
    const ids=new Set();
    for(const record of value[key]) {
      if(!record||typeof record!=='object'||typeof record.id!=='string'||ids.has(record.id))throw new Error(`Invalid or duplicate record in ${key}.`);
      ids.add(record.id);
    }
  }
  // The synthesis collection is additive so existing version 1 plans and backups still open.
  if(value.syntheses===undefined)value.syntheses=[];
  if(!Array.isArray(value.syntheses))throw new Error('The synthesis records must be a list.');
  const synthesisIds=new Set();
  for(const record of value.syntheses) {
    if(!record||typeof record!=='object'||Array.isArray(record)||typeof record.id!=='string'||!record.id.trim()||synthesisIds.has(record.id))
      throw new Error('A synthesis record has an invalid or duplicate ID.');
    synthesisIds.add(record.id);
    for(const key of ['title','rq','chapterId','status','claim','comparison','implication','limitations','nextAction','updated'])
      if(record[key]!==undefined&&typeof record[key]!=='string')throw new Error(`The synthesis ${key} must be text.`);
    if(!['draft','ready','used'].includes(record.status))throw new Error('The synthesis writing stage is invalid.');
    if(record.paperSources!==undefined) {
      if(!Array.isArray(record.paperSources))throw new Error('Synthesis paper sources must be a list.');
      for(const source of record.paperSources) {
        if(!source||typeof source!=='object'||Array.isArray(source)||typeof source.paperId!=='string'||!source.paperId.trim())
          throw new Error('A synthesis source needs a linked paper ID.');
        if(source.role!==undefined&&!['supports','challenges','context'].includes(source.role))throw new Error('A synthesis source has an invalid evidence role.');
        for(const key of ['locator','summary'])
          if(source[key]!==undefined&&typeof source[key]!=='string')throw new Error(`A synthesis source ${key} must be text.`);
      }
    }
    if(record.experimentIds!==undefined&&(!Array.isArray(record.experimentIds)||record.experimentIds.some(id=>typeof id!=='string'||!id.trim())||new Set(record.experimentIds).size!==record.experimentIds.length))
      throw new Error('Linked experiment IDs must be unique, non-empty text.');
  }
  if(value.proposalSections!==undefined) {
    if(!Array.isArray(value.proposalSections))throw new Error('The proposal sections must be a list.');
    const sectionIds=new Set();
    for(const section of value.proposalSections) {
      if(!section||typeof section!=='object'||Array.isArray(section)||typeof section.id!=='string'||!section.id.trim()||sectionIds.has(section.id))
        throw new Error('A proposal section has an invalid or duplicate ID.');
      sectionIds.add(section.id);
      if(typeof section.title!=='string'||typeof section.body!=='string')throw new Error('A proposal section needs a title and text.');
    }
  }
  return value;
}
