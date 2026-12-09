import assert from 'node:assert/strict';
import {flowSummary} from '../app/lib.js';

const tasks=[
  {id:'active',title:'Active research',status:'doing',started:'2026-11-09'},
  {id:'deferred',title:'Deferred research',status:'next',started:'2026-11-01'},
  {id:'blocked',title:'Blocked setup',status:'blocked'},
  {id:'new',title:'Unstarted work',status:'backlog'},
  {id:'recent',status:'done',started:'2026-11-04',completed:'2026-11-10'},
  {id:'old',status:'done',started:'2026-10-01',completed:'2026-10-15'},
  {id:'no-start',status:'done',completed:'2026-11-11'},
  {id:'future',status:'done',started:'2026-11-12',completed:'2026-11-15'},
  {id:'future-start',status:'next',started:'2026-11-15'},
];
const flow=flowSummary(tasks,'2026-11-11');
assert.equal(flow.wip,3,'Deferred started work must remain visible.');
assert.equal(flow.active,2);
assert.equal(flow.deferred,1);
assert.equal(flow.throughput,2,'The window is seven calendar days and excludes future completions.');
assert.deepEqual(flow.oldest,{id:'deferred',title:'Deferred research',days:10});
assert.equal(flow.undatedOpen,1,'An active item with no start date has no invented age.');
assert.equal(flow.medianCycle,10);
assert.equal(flow.measuredCycles,2);
assert.equal(flow.excludedCycles,2,'Incomplete or future timestamps are not measured cycles.');
assert.equal(flowSummary([],'2026-11-11').medianCycle,null);
assert.equal(flowSummary([{id:'bad',status:'doing',started:'2026-02-30'}],'2026-11-11').oldest,null);
console.log('Started/deferred work, calendar throughput, missing dates, and measured cycle times passed.');
