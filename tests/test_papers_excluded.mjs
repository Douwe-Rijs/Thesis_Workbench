import assert from 'node:assert/strict';
import {visiblePapers,isExcluded,isHidden,paperStates} from '../app/lib.js';
import {papers} from '../app/views.js';

const mk=(id,status,extra={})=>({id,title:`Paper ${id}`,authors:'A',year:'2025',status,verification:'unverified',topic:'',rq:'',notes:'',foundVia:[],...extra});
const list=[mk('a','inbox'),mk('b','reading'),mk('c','excluded'),mk('d','excluded'),mk('e','candidate'),mk('f','candidate'),mk('g','candidate')];

assert.deepEqual(visiblePapers(list).map(p=>p.id),['a','b'],'the library hides excluded papers and search candidates');
assert.deepEqual(visiblePapers(list,'excluded').map(p=>p.id),['c','d'],'the Excluded stage shows them');
assert.deepEqual(visiblePapers(list,'candidate').map(p=>p.id),['e','f','g'],'the candidate stage shows the rest');
assert.deepEqual(visiblePapers(list,'reading').map(p=>p.id),['b']);
assert.ok(isExcluded(list[2])&&!isExcluded(list[0])&&isHidden(list[4])&&isHidden(list[2])&&!isHidden(list[1]));
assert.equal(paperStates.find(([v])=>v==='inbox')[1],'To read');assert.ok(paperStates.some(([v])=>v==='candidate'));

const S={papers:list,project:{},tasks:[],decisions:[],notes:[],syntheses:[],chapters:[],experiments:[],milestones:[],phases:[],searches:[]};
const base={paperMode:'cards',paperTopic:'',paperStatus:'',paperQuery:''};
const html=papers(S,base);
assert.ok(html.includes('Paper a')&&html.includes('Paper b'));
for(const hidden of 'cdefg')assert.ok(!html.includes(`Paper ${hidden}`),`Paper ${hidden} is hidden in the default view`);
assert.match(html,/2 papers in the library \(3 search candidates and 2 excluded are hidden; choose their stage to review them\)/);
assert.match(html,/data-action="sync-screening"/);
const shown=papers(S,{...base,paperStatus:'excluded'});
assert.ok(shown.includes('Paper c')&&shown.includes('Paper d')&&!shown.includes('Paper a'),'the Excluded stage lists only excluded papers');
const none=papers({...S,papers:[mk('a','inbox')]},base);
assert.ok(!/hidden;/.test(none),'no note when nothing is hidden');
console.log('the library shows included papers; candidates and excluded stay traceable under their stage');
