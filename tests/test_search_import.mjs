import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseCSV,parseFoundBy,foundViaToText,textToFoundVia,candidatesFromRows,importCandidates} from '../app/search-import.js';
import {validateState} from '../app/lib.js';

const seed=JSON.parse(readFileSync(new URL('./fixtures/sample-state.json',import.meta.url),'utf8'));

// CSV with quotes, commas, doubled quotes, a BOM and CRLF line ends.
const rows=parseCSV('﻿key,title,authors,year,venue,doi,arxiv,url,cited_by,found_by,decision,reason\r\n'
  +'k1,Example paper alpha,"A; B",2025,arXiv,,2509.00178,http://arxiv.org/abs/2509.00178v2,,T2.1:arxiv T2.1:openalex,include,core\r\n'
  +'k2,Example estimation paper,"Doe, J.",2020,Example Conference,10.1/Y,,,7,T6.1:openalex,exclude,X2\r\n'
  +'k3,"No decision, yet: a ""quoted"" title",,2019,X,,,,,T3.2:arxiv,,\r\n');
assert.equal(rows.length,3);
assert.equal(rows[2].title,'No decision, yet: a "quoted" title');
assert.equal(rows[2].decision,'');

// found_by parsing and the editable text form round-trip.
const via=parseFoundBy('T2.1:arxiv T2.1:scopus','2026-12-01');
assert.deepEqual(via[1],{queryId:'T2.1',source:'scopus',date:'2026-12-01',note:''});
assert.deepEqual(textToFoundVia(foundViaToText(via)),via);
assert.throws(()=>textToFoundVia('scopus | T2.1 | 1 Dec'),/YYYY-MM-DD/);
assert.deepEqual(textToFoundVia('\nscholar | | | cited by Example paper alpha\n'),[{source:'scholar',queryId:'',date:'',note:'cited by Example paper alpha'}]);

// Candidates: excluded rows skipped by default, ids and links filled in.
const cands=candidatesFromRows(rows,{date:'2026-12-01'});
assert.deepEqual(cands.map(c=>c.title),['Example paper alpha','No decision, yet: a "quoted" title']);
assert.equal(cands[0].url,'http://arxiv.org/abs/2509.00178v2');
assert.equal(candidatesFromRows(rows,{skipExcluded:false}).length,3);

// Import: new papers added unverified with provenance; known papers only gain provenance.
const S=structuredClone(seed);
const before=S.papers.length;
const poke=S.papers.find(p=>p.id==='paper-alpha');
const first=importCandidates(S,cands,{date:'2026-12-01'});
assert.equal(first.added+first.known,2);
assert.ok(S.papers.length>=before);
const known=S.papers.find(p=>p.id==='paper-alpha');
assert.ok(known.foundVia.some(e=>e.queryId==='T2.1'&&e.source==='arxiv'),'known paper gains provenance');
assert.equal(known.verification,poke.verification,'verification untouched');
const fresh=S.papers.find(p=>p.title.startsWith('No decision, yet'));
assert.equal(fresh.verification,'unverified');assert.equal(fresh.status,'candidate','an undecided record is a hidden search candidate');assert.equal(fresh.foundHow,'database');
assert.deepEqual(fresh.foundVia,[{queryId:'T3.2',source:'arxiv',date:'2026-12-01',note:''}]);
const again=importCandidates(S,cands,{date:'2026-12-01'});
assert.equal(again.added,0,'second import adds nothing');
assert.equal(known.foundVia.filter(e=>e.queryId==='T2.1'&&e.source==='arxiv').length,1,'provenance not duplicated');

// Spreadsheet-safe files: a byte-order mark and an arXiv: prefix on ids are read back correctly.
const safe=parseCSV('\uFEFFkey,title,authors,year,venue,doi,arxiv,url,cited_by,found_by,decision,reason\r\nk,Size\u2013weight,A,2001,V,,arXiv:2411.09020,,,T1.1:arxiv,,\r\n');
assert.equal(safe[0].key,'k','BOM must not end up in the first column name');
const safeCand=candidatesFromRows(safe,{date:'2026-12-01'});
assert.equal(safeCand[0].arxiv,'2411.09020');assert.equal(safeCand[0].url,'https://arxiv.org/abs/2411.09020');

// A Scopus export without found_by uses the source and query typed in the dialog; DOI case is normalised.
const scopus=parseCSV('"Authors","Title","Year","Source title","Cited by","DOI","Link"\n"Doe J.","Example estimation paper",2020,"IEEE Example Conference",7,"10.1/Y","https://x"\n');
const sc=candidatesFromRows(scopus,{source:'scopus',queryId:'T6.1',date:'2026-12-01'});
assert.equal(sc[0].doi,'10.1/y');assert.equal(sc[0].via[0].source,'scopus');
importCandidates(S,sc,{date:'2026-12-01'});
assert.ok(S.papers.some(p=>p.title==='Example estimation paper'&&p.citedBy==='7'));

validateState(S);
console.log('Search import: CSV parsing, provenance, duplicates and Scopus columns passed.');

// Library follows the screening: only included records are imported as To read; maybe ones come in hidden.
import {candidatesFromRows as cfr,importCandidates as ic,syncWithScreening,missingIncluded,normTitle as nt} from '../app/search-import.js';
const screened=[
  {title:'Included One',decision:'include',found_by:'T1.1:arxiv'},{title:'Maybe One',decision:'maybe',found_by:'T1.1:arxiv'},
  {title:'Excluded One',decision:'exclude',found_by:'T1.1:arxiv'},{title:'Undecided One',decision:'',found_by:'T1.1:arxiv'}];
assert.deepEqual(cfr(screened,{only:['include']}).map(c=>c.title),['Included One']);
assert.deepEqual(cfr(screened,{only:['include','maybe']}).map(c=>c.title),['Included One','Maybe One']);
const L={papers:[]};ic(L,cfr(screened,{only:['include','maybe']}),{date:'2026-12-02',label:'Search run X'});
assert.deepEqual(L.papers.map(p=>[p.title,p.status]),[['Included One','inbox'],['Maybe One','candidate']]);

const lib={papers:[
  {id:'1',title:'Included One',status:'candidate',origin:'Search run A on 2026-12-01',foundVia:[]},
  {id:'2',title:'Excluded One',status:'inbox',origin:'Search run A on 2026-12-01',foundVia:[]},
  {id:'3',title:'Undecided One',status:'inbox',origin:'Search run A on 2026-12-01',foundVia:[]},
  {id:'4',title:'Mine from the proposal',status:'inbox',origin:'Proposal draft v3',foundVia:[]},
  {id:'5',title:'Included One Being Read',status:'reading',origin:'Search run A on 2026-12-01',foundVia:[]},
  {id:'6',title:'Has A Claim',status:'inbox',origin:'Search run A on 2026-12-01',claim:'My claim',foundVia:[]},
  {id:'7',title:'Maybe One',status:'inbox',origin:'Search run A on 2026-12-01',foundVia:[]},
  {id:'8',title:'Old Import Undecided',status:'inbox',origin:'Search import (long-list.csv) on 2026-11-30',foundVia:[]},
  {id:'9',title:'Candidate Bibliography Entry',status:'inbox',origin:'Candidate bibliography',foundVia:[]}]};
const result=syncWithScreening(lib,{[`title:${nt('Included One')}`]:'include',[`title:${nt('Excluded One')}`]:'exclude',[`title:${nt('Maybe One')}`]:'maybe',[`title:${nt('Has A Claim')}`]:'exclude'});
assert.deepEqual(lib.papers.map(p=>p.status),['inbox','excluded','candidate','candidate','reading','inbox','candidate','candidate','candidate']);
assert.deepEqual(result,{included:1,candidates:5,excluded:1,kept:2},'the screening list is the only source of truth: every paper follows it, whatever its origin, except papers being read or worked on');
assert.deepEqual(syncWithScreening(lib,{}),{included:0,candidates:7,excluded:0,kept:2},'with no decisions every paper you have not worked on becomes a hidden candidate');
assert.deepEqual(missingIncluded({papers:[{title:'Included One'}]},[{key:`title:${nt('Included One')}`,decision:'include'},{key:'title:new one',decision:'include'},{key:'title:maybe',decision:'maybe'}]).map(r=>r.key),['title:new one'],'included records with no library paper are the ones to add');
