import assert from 'node:assert/strict';
import {tidyLibrary,importCandidates} from '../app/search-import.js';
import {seedsLine,abstractText,screenView} from '../app/search-screen.js';
import {snowPanel,stringsForGroups,searchRunView,defaultSearchUi} from '../app/search-run.js';
import {pubTypes} from '../app/lib.js';

// Tidy the library: topic from the first query that found a paper, arXiv papers marked as preprints.
const topics=[{id:'T1',name:'Passive adaptation'},{id:'T2',name:'Active identification'}];
const S={papers:[
  {id:'a',title:'A',topic:'',venue:'arXiv',pubType:'',foundVia:[{queryId:'T2.3'},{queryId:'T1.1'}]},
  {id:'b',title:'B',topic:'Mine',venue:'Journal',pubType:'peer-reviewed',foundVia:[{queryId:'T1.1'}]},
  {id:'c',title:'C',topic:'',venue:'Journal',pubType:'',foundVia:[{queryId:'SB.b'}]},
  {id:'d',title:'D',topic:'',venue:'',pubType:'',foundVia:[]}]};
assert.deepEqual(tidyLibrary(S,topics),{tagged:1,typed:1});
assert.equal(S.papers[0].topic,'Active identification');assert.equal(S.papers[0].pubType,'preprint');
assert.equal(S.papers[1].topic,'Mine','an existing topic is never overwritten');
assert.equal(S.papers[2].topic,'','snowball ids carry no topic');
assert.deepEqual(tidyLibrary(S,topics),{tagged:0,typed:0},'a second pass changes nothing');

// Imported arXiv records start as preprints, others unset.
const T={papers:[]};
importCandidates(T,[{title:'X',authors:'',year:'2026',venue:'arXiv',doi:'',url:'',via:[]},{title:'Y',authors:'',year:'2025',venue:'IEEE T-RO',doi:'',url:'',via:[]}]);
assert.deepEqual(T.papers.map(p=>p.pubType),['preprint','']);
assert.ok(pubTypes.some(([v])=>v==='preprint'));

// Screening rows: snowball line and abstract box.
assert.equal(seedsLine({seeds:'3',found_by:'SB.b:openalex'}),'Snowball: is referenced by 3 of your included papers');
assert.equal(seedsLine({seeds:'2',found_by:'SB.f:openalex'}),'Snowball: cites 2 of your included papers');
assert.equal(seedsLine({seeds:'4',found_by:'SB.b:openalex SB.f:openalex'}),'Snowball: is referenced by and cites 4 of your included papers');
assert.equal(seedsLine({seeds:'',found_by:'T1.1:arxiv'}),'Found by T1.1:arxiv');
assert.match(abstractText({loading:true}),/Loading/);
assert.match(abstractText({text:'<b>x</b>'}),/&lt;b&gt;/,'abstracts are escaped');
assert.match(abstractText({text:''}),/No abstract is available/);
const rec=(n,extra={})=>({key:`title:p${n}`,title:`Paper ${n}`,authors:'A',year:'2025',venue:'V',url:'',cited_by:'',found_by:'T1.1:arxiv',decision:'',reason:'',seeds:'',...extra});
const config={topics:[{id:'T1',name:'One',queries:[{id:'T1.1',groups:[['a']]}]}]};
const runs=[{id:'2026-12-01_090000',uniqueRecords:2}];
const view=screenView({screenFilter:'all',screenOpenAbs:['title:p1']},{config,runs,relevance:{queries:{}},abstracts:{'title:p1':{text:'The abstract text.'}},screen:{records:[rec(1),rec(2,{seeds:'2',found_by:'SB.b:openalex'})]}});
assert.match(view,/The abstract text\./);assert.match(view,/Hide abstract/);assert.match(view,/data-action="screen-abstract" data-id="1"[^>]*><span>Abstract/);
assert.match(view,/Snowball: is referenced by 2 of your included papers/);
assert.equal((view.match(/class="abstract-box"/g)||[]).length,1,'only the opened record shows its abstract');

// Run tab: snowball panel, since date, Dimensions and Lens strings.
assert.equal(stringsForGroups([['a','b'],['c']]).dimensions,'("a" OR "b") AND "c"');
assert.match(stringsForGroups([['a']]).lens,/^\(title:\("a"\) OR abstract:\("a"\)\)$/);
assert.match(snowPanel(defaultSearchUi,{included:[]},false),/Mark some records include/);
assert.match(snowPanel(defaultSearchUi,{included:[{key:'k'}]},false),/1 paper marked include/);
assert.ok(!/disabled/.test(snowPanel(defaultSearchUi,{included:[{key:'k'}]},false).split('snowball-run')[0].split('<button').pop()),'the button is enabled with seeds');
assert.match(snowPanel(defaultSearchUi,{included:[{key:'k'}]},true),/id="snow-direction" disabled/);
const full={config:{topics:[{id:'T1',name:'One',purpose:'p',rq:'RQ1',queries:[{id:'T1.1',groups:[['a']],strings:{scopus:'S',scholar:'G',dimensions:'D',lens:'L'}}]}],sources:[{id:'arxiv',label:'arXiv'},{id:'openalex',label:'OpenAlex'}],maxLimit:200,openalexKey:true},
  status:{state:'idle'},runs:[{id:'2026-12-01_090000',startedUtc:'2026-12-01T09:00:00+00:00',kind:'snowball',direction:'both',seeds:5,queries:12,expected:12,uniqueRecords:30,sources:['openalex'],topics:['SB']}],included:[{key:'k'}]};
const run=searchRunView({searches:[]},{...defaultSearchUi,searchSince:'2026-11-30',searchTopics:['T1']},full);
assert.match(run,/id="search-since" type="date" value="2026-11-30"/);assert.match(run,/like a search alert/);
assert.match(run,/Copy Dimensions/);assert.match(run,/Copy Lens/);
assert.match(run,/Snowball \(both\) from 5 papers/);assert.ok(!/Log these searches/.test(run),'snowball runs are not logged as searches');
// Scopus as a source: disabled with a hint until a key is set, selectable once it is.
const withScopus=available=>({...full,config:{...full.config,scopusKey:available,sources:[...full.config.sources,{id:'scopus',label:'Scopus',available}]}});
const noKey=searchRunView({searches:[]},{...defaultSearchUi,searchSources:['arxiv','scopus'],searchTopics:['T1']},withScopus(false));
assert.match(noKey,/data-id="scopus"[^>]*disabled/);assert.ok(!/data-id="scopus"[^>]*checked/.test(noKey),'an unavailable source is not shown as selected');
assert.match(noKey,/add SCOPUS_API_KEY to \.env to use it/);
const withKey=searchRunView({searches:[]},{...defaultSearchUi,searchSources:['arxiv','scopus'],searchTopics:['T1']},withScopus(true));
assert.match(withKey,/data-id="scopus" checked/);assert.match(withKey,/Abstracts are not included/);
// Seeds filter and the include-only import dialog.
import {scopeRecords as scope,importForm} from '../app/search-screen.js';
const seeded=[rec(1,{seeds:'5'}),rec(2,{seeds:'2'}),rec(3,{seeds:'1'}),rec(4,{seeds:''})];
assert.deepEqual(scope(seeded,{minSeeds:3}).map(x=>x.index),[0]);
assert.deepEqual(scope(seeded,{minSeeds:2}).map(x=>x.index),[0,1]);
assert.deepEqual(scope(seeded,{minSeeds:0}).map(x=>x.index),[0,1,2,3]);
const seedView=screenView({screenFilter:'all',screenMinSeeds:2},{config,runs,relevance:{queries:{}},screen:{records:seeded}});
assert.match(seedView,/id="screen-seeds"/);assert.match(seedView,/<option value="2" selected>/);assert.ok(!/Paper 3</.test(seedView.split('Screen records')[1]),'records with one seed are filtered out');
assert.ok(!/id="screen-seeds"/.test(screenView({screenFilter:'all'},{config,runs,relevance:{queries:{}},screen:{records:[rec(1),rec(2)]}})),'no seeds filter for an ordinary run');
const dialog=importForm({include:29,maybe:4});
assert.match(dialog,/<strong>29<\/strong> records marked include and <strong>4<\/strong> marked maybe/);
assert.match(dialog,/data-id="include"[^>]*>Add 29 included/);
assert.match(dialog,/data-id="maybe">Add included and 4 maybe/);
assert.match(importForm({include:0,maybe:0}),/data-id="include"\s+disabled/);
const ieeeView=avail=>searchRunView({searches:[]},{...defaultSearchUi,searchSources:['arxiv'],searchTopics:['T1']},{...full,config:{...full.config,sources:[...full.config.sources,{id:'ieee',label:'IEEE Xplore',available:avail}]}});
assert.match(ieeeView(false),/add IEEE_API_KEY to \.env to use it/);assert.match(ieeeView(false),/data-id="ieee"[^>]*disabled/);
assert.match(ieeeView(true),/key found in \.env/);
// One screening list: no run chooser, a button to add included papers to the library, and a CSV of the list.
const one=screenView({screenFilter:'all'},{config,relevance:{queries:{}},screen:{records:[rec(1,{decision:'include'}),rec(2)]}});
assert.ok(!/id="screen-run"/.test(one),'no choosing between runs');assert.ok(!/screen-carry/.test(one)&&!/Copy screening from earlier runs/.test(one));
assert.match(one,/data-action="screen-add-library"/);assert.match(one,/href="\/api\/search\/pool\.csv"/);assert.match(one,/One list for everything you have searched/);
const rel2={minScreened:5,queries:{'T1.1':{found:9,screened:8,include:2,maybe:1,exclude:5,relevant:3,percent:38,signal:'adjust'}}};
const table=screenView({screenFilter:'all'},{config,relevance:rel2,screen:{records:[rec(1)]}});
assert.ok(!/<th>Run<\/th>/.test(table),'the relevance table has no run column');assert.match(table,/38%/);
const hist=searchRunView({searches:[]},{...defaultSearchUi,searchTopics:['T1']},{...full,runs:[{id:'2026-12-01_090000',startedUtc:'2026-12-01T09:00:00+00:00',sources:['arxiv'],topics:['T1'],queries:2,expected:2,uniqueRecords:20,merged:{added:12}}]});
assert.match(hist,/Search history/);assert.match(hist,/20 unique records, 12 new in the screening list/);assert.ok(!/search-import-run/.test(hist),'importing is done from the screening list');
console.log('literature tools OK');
