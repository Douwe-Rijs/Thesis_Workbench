import assert from 'node:assert/strict';
import {filterRecords,countDecisions,relevanceBadge,screenView,PAGE_SIZE,signalInfo} from '../app/search-screen.js';

const rec=(n,decision='',extra={})=>({key:`title:${n}`,title:`Paper ${n}`,authors:'A; B; C; D',year:'2025',venue:'V',url:'',cited_by:'',found_by:'T1.1:arxiv',decision,reason:'',...extra});
const records=[rec(1,'include'),rec(2,'maybe'),rec(3,'exclude',{reason:'X2'}),rec(4),rec(5)];

assert.deepEqual(countDecisions(records),{all:5,undecided:2,include:1,maybe:1,exclude:1});
assert.deepEqual(filterRecords(records,'undecided').map(x=>x.index),[3,4]);
assert.deepEqual(filterRecords(records,'exclude').map(x=>x.r.title),['Paper 3']);
assert.equal(filterRecords(records,'all').length,5);
assert.equal(filterRecords(records,'nonsense').length,5,'unknown filters show everything');

const config={topics:[{id:'T1',name:'One',queries:[{id:'T1.1',groups:[['a']]},{id:'T1.2',groups:[['b']]}]}]};
const relevance={minScreened:5,queries:{
  'T1.1':{found:9,screened:8,include:2,maybe:1,exclude:5,relevant:3,percent:38,signal:'adjust',run:'2026-12-01_090000'},
  'T1.2':{found:6,screened:6,include:5,maybe:0,exclude:1,relevant:5,percent:83,signal:'good',run:'2026-12-01_090000'}}};
const runs=[{id:'2026-12-01_090000',uniqueRecords:5}];
const base={searchTab:'screen',screenRun:'',screenFilter:'undecided',screenPage:0};
const html=screenView(base,{config,runs,relevance,screen:{records}});
assert.match(html,/1 query needs a second look: <strong>T1\.1<\/strong> \(38%\)/);
assert.match(html,/Good/);
assert.match(html,/Paper 4/);assert.ok(!/Paper 1</.test(html.split('Screen records')[1]),'decided records are hidden under the undecided filter');
assert.match(html,/data-action="screen-include" data-id="3"/,'actions carry the record index in the full list');

// Excluded rows show a reason picker with the saved reason selected.
const excluded=screenView({...base,screenFilter:'exclude'},{config,runs,relevance,screen:{records}});
assert.match(excluded,/<option value="X2" selected>/);

// Titles from databases are escaped, and a link is only built from a url field.
const hostile=screenView({...base,screenFilter:'all'},{config,runs,relevance:{queries:{}},screen:{records:[rec(9,'',{title:'<img src=x onerror=alert(1)>',url:'https://x.test/?a="b"'})]}});
assert.ok(!hostile.includes('<img'));assert.ok(hostile.includes('&lt;img'));assert.ok(!hostile.includes('"b"'));

// Pagination.
const many=Array.from({length:PAGE_SIZE+5},(_,i)=>rec(100+i));
const pageOne=screenView({...base,screenPage:1},{config,runs,relevance,screen:{records:many}});
assert.match(pageOne,/21 to 25 of 25/);assert.match(pageOne,/data-action="screen-page" data-id="1" ><span>Next<\/span>|disabled/);

// Empty states.
assert.match(screenView(base,{config,runs:[],relevance,screen:{records:[]}}),/Nothing to screen yet/);
assert.match(screenView(base,{config,runs,relevance:{queries:{},minScreened:5},screen:{records:[rec(1)]}}),/No query has screened records/);

// Badge for the query editor.
assert.match(relevanceBadge(relevance.queries['T1.1']),/38% relevant · 3 of 8 screened/);
assert.equal(relevanceBadge(undefined),'');
for(const key of ['few','adjust','ok','good','broaden'])assert.ok(signalInfo[key].label&&signalInfo[key].advice);
console.log('Screening view: filters, counts, relevance table, escaping, pagination and badges passed.');

// Filters, sort, per-query view (added 1 Dec 2026).
import {scopeRecords,sortItems,queryIds,queryProgress,bulkForm,defaultScreenFilters} from '../app/search-screen.js';
const mk=(n,extra)=>rec(n,'',extra);
const pool=[
  mk(1,{title:'Estimating payload mass by lifting',year:'2024',cited_by:'10',found_by:'T1.1:arxiv T1.2:openalex'}),
  mk(2,{title:'Quadruped locomotion on slopes',year:'2019',cited_by:'300',found_by:'T1.1:arxiv'}),
  mk(3,{title:'Mass estimation for a quadruped payload',year:'2025',cited_by:'',found_by:'T1.2:arxiv T1.2:openalex'}),
  mk(4,{title:'Active probing of box mass',year:'2022',cited_by:'40',found_by:'T1.2:openalex'},),
];
assert.deepEqual(queryIds(pool[0]),['T1.1','T1.2']);
assert.deepEqual(queryIds(pool[2]),['T1.2'],'two databases for one query count once');
assert.deepEqual(scopeRecords(pool,{query:'T1.2'}).map(x=>x.index),[0,2,3]);
assert.deepEqual(scopeRecords(pool,{minQueries:true}).map(x=>x.index),[0]);
assert.deepEqual(scopeRecords(pool,{yearFrom:'2023'}).map(x=>x.index),[0,2]);
assert.deepEqual(scopeRecords(pool,{text:'mass'}).map(x=>x.index),[0,2,3]);
assert.deepEqual(scopeRecords(pool,{text:'mass -quadruped'}).map(x=>x.index),[0,3],'minus word excludes');
assert.deepEqual(scopeRecords(pool,{text:'MASS payload'}).map(x=>x.index),[0,2],'all words, any case');
assert.deepEqual(scopeRecords(pool,{text:'-'}).map(x=>x.index),[0,1,2,3],'a lone minus is ignored');
assert.deepEqual(sortItems(scopeRecords(pool),'cited').map(x=>x.index),[1,3,0,2],'most cited first, empty last');
assert.deepEqual(sortItems(scopeRecords(pool),'year').map(x=>x.index),[2,0,3,1]);
assert.deepEqual(sortItems(scopeRecords(pool),'hits').map(x=>x.index),[0,1,2,3],'ties keep list order');
assert.deepEqual(filterRecords(pool,'undecided',{query:'T1.2',sort:'cited'}).map(x=>x.index),[3,0,2]);
assert.deepEqual(queryProgress([{...pool[0],decision:'include'},pool[1],pool[2]]),{'T1.1':{total:2,screened:1},'T1.2':{total:2,screened:1}});
assert.equal(defaultScreenFilters.screenSort,'list');

// The view: counts follow the filters, per-query progress, Screen button, bulk exclusion.
const cfg2={topics:[{id:'T1',name:'One',queries:[{id:'T1.1',groups:[['a']]},{id:'T1.2',groups:[['b']]}]}]};
const v=screenView({...base,screenQuery:'T1.2',screenFilter:'undecided'},{config:cfg2,runs,relevance,screen:{records:pool}});
assert.match(v,/Undecided 3/);assert.match(v,/All 3/);
assert.match(v,/<option value="T1\.2" selected>T1\.2 · 0 of 3 screened/);
assert.match(v,/data-action="screen-bulk-ask"[^>]*><span>Exclude all 3…/);
assert.match(v,/data-action="screen-query" data-id="T1\.1"/,'each relevance row has a Screen button');
const plain=screenView(base,{config:cfg2,runs,relevance,screen:{records:pool}});
assert.ok(!/screen-bulk-ask/.test(plain),'no bulk button without a filter');
assert.match(bulkForm(3,'X2'),/Exclude 3 records\?[\s\S]*X2 off topic[\s\S]*data-action="perform-screen-bulk" data-id="X2"/);
const hostileText=screenView({...base,screenText:'"><script>'},{config:cfg2,runs,relevance,screen:{records:pool}});
assert.ok(!hostileText.includes('"><script>'));
console.log('search-screen filters OK');
