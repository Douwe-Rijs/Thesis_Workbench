import {cleanDOI,uid,today} from './lib.js';

// Import search results (long-list.csv from scripts/run_search.py, or a Scopus / IEEE CSV export)
// as candidate papers, and keep where each paper was found and with which query.
// Provenance is stored on the paper: foundHow (a short kind) and foundVia (a list of
// {source, queryId, date, note}).

export const foundHowOptions=[['','Not recorded'],['database','Database search'],['backward','Backward citation (reference list)'],['forward','Forward citation (cited by)'],['recommendation','Recommendation (supervisor, colleague)'],['proposal','Proposal reference'],['memory','From memory, needs checking'],['other','Other']];

// RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes, optional BOM.
export function parseCSV(text) {
  const rows=[];let row=[],field='',quoted=false;
  const input=String(text||'').replace(/^﻿/,'');
  for(let i=0;i<input.length;i++) {
    const c=input[i];
    if(quoted) {
      if(c==='"'){if(input[i+1]==='"'){field+='"';i++;}else quoted=false;}
      else field+=c;
    } else if(c==='"')quoted=true;
    else if(c===','){row.push(field);field='';}
    else if(c==='\n'||c==='\r'){
      if(c==='\r'&&input[i+1]==='\n')i++;
      row.push(field);field='';
      if(row.some(v=>v!==''))rows.push(row);
      row=[];
    } else field+=c;
  }
  row.push(field);
  if(row.some(v=>v!==''))rows.push(row);
  if(!rows.length)return [];
  const header=rows[0].map(h=>h.trim().toLowerCase());
  return rows.slice(1).map(r=>Object.fromEntries(header.map((h,i)=>[h,(r[i]||'').trim()])));
}

export const normTitle=title=>String(title||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const arxivIdFrom=text=>(String(text||'').match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}|[a-z-]+\/[0-9]{7})/i)||[])[1]||'';

// "T2.1:arxiv T2.1:scopus" -> [{queryId:'T2.1',source:'arxiv'}, ...]
export function parseFoundBy(text,date) {
  return String(text||'').split(/\s+/).filter(Boolean).map(token=>{
    const at=token.indexOf(':');
    return at<0?{source:token,queryId:'',date,note:''}:{queryId:token.slice(0,at),source:token.slice(at+1),date,note:''};
  });
}
// One line per entry: "source | query ID | date | note". Blank lines are ignored.
export function foundViaToText(list) {
  return (list||[]).map(e=>[e.source||'',e.queryId||'',e.date||'',e.note||''].join(' | ').replace(/( \| )+$/,'')).join('\n');
}
export function textToFoundVia(text) {
  return String(text||'').split('\n').map(l=>l.trim()).filter(Boolean).map(line=>{
    const [source='',queryId='',date='',...note]=line.split('|').map(s=>s.trim());
    if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error(`The date “${date}” must use YYYY-MM-DD. Format: source | query ID | date | note.`);
    return {source,queryId,date,note:note.join(' | ')};
  });
}
function mergeVia(target,entries) {
  const have=new Set((target||[]).map(e=>`${e.source}|${e.queryId}|${e.date}`));
  const out=[...(target||[])];
  for(const e of entries)if(!have.has(`${e.source}|${e.queryId}|${e.date}`)){out.push(e);have.add(`${e.source}|${e.queryId}|${e.date}`);}
  return out;
}

// Turn CSV rows into candidate records. Column names are matched loosely, so the long list
// and Scopus exports (Title, Authors, Year, Source title, DOI, Cited by, Link) both work.
export function candidatesFromRows(rows,{source='',queryId='',date=today(),skipExcluded=true,only=null}={}) {
  const out=[];
  for(const r of rows) {
    const title=r.title||r['document title']||r['article title']||'';
    if(!title)continue;
    const decision=(r.decision||'').toLowerCase();
    if(skipExcluded&&decision==='exclude')continue;
    if(only&&!only.includes(decision))continue;
    const link=r.url||r.link||r['pdf link']||'';
    const doi=cleanDOI(r.doi).toLowerCase();
    const arxiv=String(r.arxiv||'').replace(/^arxiv:\s*/i,'')||arxivIdFrom(link);
    const via=r.found_by?parseFoundBy(r.found_by,date):(source||queryId)?[{source,queryId,date,note:''}]:[];
    out.push({title:title.replace(/\s+/g,' '),authors:(r.authors||'').replace(/,\s*/g,'; ').replace(/;\s*;/g,';'),year:r.year||r['publication year']||'',
      venue:r.venue||r['source title']||r['publication title']||'',doi,arxiv,
      url:link||(doi?`https://doi.org/${doi}`:arxiv?`https://arxiv.org/abs/${arxiv}`:''),
      citedBy:r.cited_by||r['cited by']||'',decision,reason:r.reason||'',via});
  }
  return out;
}

const matches=(paper,c)=>{
  const doi=cleanDOI(paper.doi).toLowerCase();
  return (c.doi&&doi===c.doi)||(c.arxiv&&arxivIdFrom(paper.url)===c.arxiv)||normTitle(paper.title)===normTitle(c.title);
};
const blank={status:'inbox',verification:'unverified',pubType:'',reliability:'',topic:'',rq:'',focus:'',approach:'',cost:'',platform:'',validation:'',limitations:'',locator:'',claim:'',attachment:null,verifiedAt:'',verificationUrl:'',citationKey:'',bibtex:''};

// Add new candidates to S.papers. Known papers only gain provenance. Returns counts.
export function importCandidates(S,candidates,{date=today(),label='Search import'}={}) {
  let added=0,known=0;
  for(const c of candidates) {
    const existing=S.papers.find(p=>matches(p,c));
    if(existing) {
      existing.foundVia=mergeVia(existing.foundVia,c.via);
      if(!existing.foundHow&&c.via.length)existing.foundHow='database';
      known++;continue;
    }
    S.papers.push({...blank,id:uid('paper'),status:c.decision==='include'?'inbox':'candidate',title:c.title,authors:c.authors,year:c.year,venue:c.venue,doi:c.doi,url:c.url,
      pubType:c.venue==='arXiv'?'preprint':'',notes:`${label}. Verify against the original publication.${c.reason?` Screening reason: ${c.reason}.`:''}${c.decision?` Screening decision: ${c.decision}.`:''}`,
      foundHow:'database',foundVia:c.via,citedBy:c.citedBy,origin:`${label} on ${date}`});
    added++;
  }
  return {added,known};
}

// Tidy the library: give untagged papers the topic of the first query that found them, and mark arXiv papers as
// preprints. Never overwrites a topic or type you set. Returns counts.
export function tidyLibrary(S,configTopics) {
  const names=Object.fromEntries((configTopics||[]).map(t=>[t.id,t.name]));
  let tagged=0,typed=0;
  for(const p of S.papers) {
    if(!p.topic) {
      const via=(p.foundVia||[]).map(v=>String(v.queryId||'').split('.')[0]).find(id=>names[id]);
      if(via){p.topic=names[via];tagged++;}
    }
    if(!p.pubType&&(p.venue==='arXiv'||/^arxiv/i.test(p.venue||''))){p.pubType='preprint';typed++;}
  }
  return {tagged,typed};
}

// Bring the library in line with your screening. `decisions` maps a record key ("title:...") to include, maybe or exclude
// (merged over every run; include wins over maybe, maybe over exclude). The screening list is the only source of truth for
// what is in the library: every paper follows it, except one you have worked on (reading, read, cited, a file, a claim or a
// verified record). Included becomes To read; excluded stays Excluded; everything else becomes a hidden search candidate.
// Included records that have no library entry yet are added by the caller (see `missingIncluded`). Returns counts.
export function syncWithScreening(S,decisions) {
  const out={included:0,candidates:0,excluded:0,kept:0};
  const key=p=>`title:${normTitle(p.title)}`;
  for(const p of S.papers) {
    const worked=['reading','read','cited'].includes(p.status)||p.attachment||(p.claim||'').trim()||p.verification==='verified';
    if(worked){out.kept++;continue;}
    const decision=decisions[key(p)]||'';
    const status=decision==='include'?'inbox':decision==='exclude'?'excluded':'candidate';
    if(p.status!==status)p.status=status;
    out[decision==='include'?'included':decision==='exclude'?'excluded':'candidates']++;
  }
  return out;
}

// Included records of the screening list that have no paper in the library yet.
export function missingIncluded(S,records) {
  const have=new Set(S.papers.map(p=>`title:${normTitle(p.title)}`));
  return records.filter(r=>r.decision==='include'&&!have.has(r.key));
}
