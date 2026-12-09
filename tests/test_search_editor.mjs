import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {groupsToText,textToGroups,stringsForGroups,draftFromConfig,editState,nextQueryId,searchEditBar,LIMITS} from '../app/search-run.js';

const doc=JSON.parse(readFileSync(new URL('../templates/search-queries.json',import.meta.url),'utf8'));

// Text <-> groups: one group per line, alternatives separated by |.
assert.deepEqual(textToGroups('alpha | alpha-two\n\nbeta  gamma | delta\n'),{groups:[['alpha','alpha-two'],['beta gamma','delta']],error:''});
assert.equal(groupsToText([['a','b'],['c']]),'a | b\nc');
assert.deepEqual(textToGroups(groupsToText(doc.topics[1].queries[0].groups)).groups,doc.topics[1].queries[0].groups);
assert.deepEqual(textToGroups('a | a | b').groups,[['a','b']],'duplicate alternatives are dropped');
for(const [text,pattern] of [['',/at least one term/],['  \n | \n',/at least one term/],['say "hi"',/quotation/],['x'.repeat(LIMITS.termLength+1),/longer/],
  [Array.from({length:LIMITS.groups+1},(_,i)=>`t${i}`).join('\n'),/at most/],[Array.from({length:LIMITS.terms+1},(_,i)=>`t${i}`).join(' | '),/alternatives/]])
  assert.match(textToGroups(text).error,pattern,text.slice(0,30));

// The preview must equal what the Python runner builds, for every real query.
const python=`
import json,sys
sys.path.insert(0,'scripts')
import run_search as r
doc=json.load(open('templates/search-queries.json'))
print(json.dumps({q['id']:r.strings_for(q) for t in doc['topics'] for q in t['queries']}))`;
const expected=JSON.parse(execFileSync('python3',['-c',python],{cwd:new URL('..',import.meta.url).pathname}).toString());
let compared=0;
for(const t of doc.topics)for(const q of t.queries){
  const mine=stringsForGroups(q.groups),theirs=expected[q.id];
  for(const key of ['openalex','arxiv','scholar','scopus'])assert.equal(mine[key],theirs[key],`${q.id} ${key}`);
  compared++;
}
assert.ok(compared>=5);

// Draft state: unchanged is clean, edits are dirty, bad text is invalid, ids continue.
const config={topics:doc.topics,revision:0,used:{}};
const draft=draftFromConfig(config);
let state=editState(draft,config);
assert.equal(state.dirty,false);assert.equal(state.valid,true);
draft.topics[0].queries[0].text+='\nextra';
state=editState(draft,config);assert.equal(state.dirty,true);assert.equal(state.valid,true);
assert.deepEqual(state.topics[0].queries[0].groups.at(-1),['extra']);
draft.topics[0].queries[1].text='';
state=editState(draft,config);assert.equal(state.valid,false);assert.ok(state.problems[draft.topics[0].queries[1].id]);
const t=draft.topics[0];
assert.equal(nextQueryId(t),`${t.id}.${t.queries.length+1}`);
assert.equal(nextQueryId({id:'T9',queries:[{id:'T9.2'},{id:'T9.7'}]}),'T9.8','ids never reuse a gap');
const empty=draftFromConfig(config);empty.topics[1].queries=[];
assert.ok(editState(empty,config).problems[empty.topics[1].id]);

// The save bar enables Save only for valid, changed drafts, and never while a search runs.
const bar=(s,r)=>searchEditBar(s,r).split('<button').find(b=>b.includes('search-edit-save'));
assert.ok(!/disabled/.test(bar({dirty:true,valid:true,problems:{}},false)));
assert.ok(/disabled/.test(bar({dirty:false,valid:true,problems:{}},false)));
assert.ok(/disabled/.test(bar({dirty:true,valid:false,problems:{a:'x'}},false)));
assert.ok(/disabled/.test(bar({dirty:true,valid:true,problems:{}},true)));
console.log('Query editor: text parsing, Python-identical strings for all queries, draft state, ids and save gating passed.');
