import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateState} from '../app/lib.js';
import {
  publicationUrl, questionThread, sourceRowsForForm, synthesisChecks,
  synthesisFromForm, synthesisMarkdown, synthesisView,
} from '../app/synthesis.js';

const seed=JSON.parse(fs.readFileSync(new URL('./fixtures/sample-state.json',import.meta.url),'utf8'));
const state=structuredClone(seed);
state.papers=[
  {id:'fixture-paper-a',title:'Fixture publication A',authors:'Example Author A',year:'2020',venue:'Fixture journal',url:'https://example.org/a',verification:'verified',status:'read',rq:'RQ1',citationKey:'example2020'},
  {id:'fixture-paper-b',title:'Fixture publication B',authors:'Example Author B',year:'2021',venue:'Fixture conference',doi:'10.1000/example-b',verification:'verified',status:'reading',rq:'RQ1'},
];
state.experiments=[
  {id:'fixture-run',title:'Fixture run',rq:'RQ1',status:'complete',result:'Recorded fixture observation.',artifact:'/tmp/fixture-run.csv',version:'fixture-version',environment:'simulation',seed:2},
  {id:'fixture-failure',title:'Fixture failed run',rq:'RQ1',status:'failed',result:'Recorded fixture failure.',artifact:'/tmp/fixture-failure.csv'},
  {id:'fixture-planned',title:'Fixture planned run',rq:'RQ1',status:'planned',result:'',artifact:''},
];
state.tasks=[];
state.syntheses=[];
const note={
  id:'fixture-synthesis',title:'Fixture comparison',rq:'RQ1',chapterId:'chapter-related',
  status:'draft',claim:'An author-written fixture claim.',
  comparison:'These fixture sources use different methods.',
  implication:'A fixture design question to investigate.',
  limitations:'The fixture argument has a limited scope.',
  nextAction:'Resolve the fixture comparison.',
  paperSources:[
    {paperId:'fixture-paper-a',role:'supports',locator:'Section 2, figure 1',summary:'Fixture evidence from source A.'},
    {paperId:'fixture-paper-b',role:'challenges',locator:'Section 4',summary:'Fixture qualification from source B.'},
  ],
  experimentIds:[],updated:'2026-11-16',
};

assert.equal(publicationUrl({doi:'https://doi.org/10.1000/example'}),'https://doi.org/10.1000/example');
assert.equal(publicationUrl({url:'https://example.org/source'}),'https://example.org/source');
assert.equal(publicationUrl({url:'file:///private/note.md'}),'');
assert.equal(publicationUrl({url:'zotero://select/items/example'}),'');
assert.equal(publicationUrl({url:'javascript:alert(1)'}),'');

const checks=synthesisChecks(state,note);
assert.equal(checks.ready,true);
assert.equal(checks.issues.length,0);
assert.ok(checks.advisories.some(message=>message.includes('not yet recorded as read')),
  'Reading progress must remain distinct from bibliography and claim evidence.');
const unchecked=structuredClone(state);
unchecked.papers[0].verification='unverified';
assert.equal(synthesisChecks(unchecked,note).ready,false,'Unchecked bibliography must block a ready argument.');
const incompletePublication=structuredClone(state);
incompletePublication.papers[0].venue='';
assert.equal(synthesisChecks(incompletePublication,note).ready,false,'A checked flag cannot replace missing publication metadata.');
incompletePublication.papers[0].venue='Fixture journal';
incompletePublication.papers[0].title='';
assert.equal(synthesisChecks(incompletePublication,note).ready,false);
const noLocator=structuredClone(note);
noLocator.paperSources[0].locator='';
state.papers[0].locator='A generic paper-level locator';
assert.equal(synthesisChecks(state,noLocator).ready,false,'Each claim must retain its own exact locator.');
const noContribution=structuredClone(note);
noContribution.paperSources[0].summary='';
assert.equal(synthesisChecks(state,noContribution).ready,false,'A bare source link is not extracted evidence.');
assert.equal(synthesisChecks(state,{...note,comparison:''}).ready,false);
assert.equal(synthesisChecks(state,{...note,limitations:''}).ready,false);
assert.equal(synthesisChecks(state,{...note,nextAction:''}).ready,false);
assert.equal(synthesisChecks(state,{...note,chapterId:'missing-chapter'}).ready,false);
assert.equal(synthesisChecks(state,{...note,rq:'missing-question'}).ready,false);

assert.equal(synthesisChecks(state,{...note,paperSources:[],experimentIds:['fixture-run']}).ready,true);
assert.equal(synthesisChecks(state,{...note,paperSources:[],experimentIds:['fixture-failure']}).ready,true,
  'Recorded negative outcomes can provide evidence.');
assert.equal(synthesisChecks(state,{...note,paperSources:[],experimentIds:['fixture-planned']}).ready,false,
  'Planned experiments are not observed outcomes.');
const missing=structuredClone(note);
missing.paperSources.push({paperId:'removed-paper',role:'context',locator:'Original section',summary:'Retained interpretation.'});
const original=structuredClone(missing);
assert.equal(synthesisChecks(state,missing).ready,false);
assert.deepEqual(missing,original,'Checking missing links must not erase evidence or alter the note.');
assert.ok(synthesisView({...state,syntheses:[missing]},{synthesisRq:'',synthesisId:missing.id}).includes('Missing paper'));

state.syntheses=[note,{...structuredClone(note),id:'fixture-rq2',rq:'RQ2'}];
state.tasks=[{id:'fixture-task',title:'Fixture next action',status:'next',rq:'',synthesisId:'fixture-rq2'}];
const thread=questionThread(state,'RQ2');
assert.equal(thread.papers.length,2,'The same publications can support several questions without duplication.');
assert.equal(state.papers.length,2);
assert.equal(thread.unfinished.length,1,'An action can advance a synthesis even before its question field is set.');
assert.equal(thread.ready.length,0,'A draft is not marked ready from the completeness of its fields.');
state.syntheses[1].status='ready';
assert.equal(questionThread(state,'RQ2').ready.length,1);

const previous={...structuredClone(note),customField:'keep this',paperSources:[
  {...note.paperSources[0],externalAnnotation:'annotation-A'},
  {...note.paperSources[0],locator:'A different exact locator',externalAnnotation:'annotation-B'},
]};
const form=new FormData();
for(const [key,value] of Object.entries(note))if(typeof value==='string')form.set(key,value);
for(const [index,source] of previous.paperSources.entries()) {
  const key=`saved-${index}`;
  form.append('sourceRows',key);
  form.set(`source-paper:${key}`,source.paperId);
  form.set(`source-role:${key}`,source.role);
  form.set(`source-locator:${key}`,source.locator);
  form.set(`source-summary:${key}`,source.summary);
}
form.append('experimentIds','fixture-run');
form.append('experimentIds','fixture-run');
const fromForm=synthesisFromForm(form,previous);
assert.equal(fromForm.paperSources.length,2,'Existing multiple locators for a source must survive editing.');
assert.equal(fromForm.paperSources[0].externalAnnotation,'annotation-A');
assert.equal(fromForm.paperSources[1].externalAnnotation,'annotation-B');
assert.deepEqual(fromForm.experimentIds,['fixture-run']);
assert.equal({...previous,...fromForm}.customField,'keep this');
const choices=sourceRowsForForm(state,previous);
assert.equal(choices.filter(row=>row.selected).length,2);
assert.equal(choices.filter(row=>row.paper?.id==='fixture-paper-a').length,2);

const legacy=structuredClone(seed);
delete legacy.syntheses;
assert.equal(validateState(legacy),legacy);
assert.deepEqual(legacy.syntheses,[],'Older plans open with an empty collection, not generated findings.');
assert.throws(()=>validateState({...seed,syntheses:{}}),/must be a list/);
assert.throws(()=>validateState({...seed,syntheses:[{id:'dup',status:'draft'},{id:'dup',status:'draft'}]}),/duplicate ID/);
assert.throws(()=>validateState({...seed,syntheses:[{id:'x'}]}),/writing stage/);
assert.throws(()=>validateState({...seed,syntheses:[{id:'x',status:'draft',paperSources:[{paperId:'a',locator:{}}]}]}),/must be text/);
assert.throws(()=>validateState({...seed,syntheses:[{id:'x',status:'draft',experimentIds:['a','a']}]}),/unique/);

const markdown=synthesisMarkdown(state,[{...note,experimentIds:['fixture-run']}]);
assert.ok(markdown.includes('https://example.org/a'));
assert.ok(markdown.includes('https://doi.org/10.1000/example-b'));
assert.ok(markdown.includes('Section 2, figure 1'));
assert.ok(markdown.includes('citation key: example2020'));
assert.ok(markdown.includes('### Own experimental records'));
assert.ok(markdown.includes('/tmp/fixture-run.csv'),'An experiment artifact stays in working records, separate from publication references.');
assert.ok(!markdown.includes(seed.notes[0].title),'Private working notes are not generated bibliography entries.');
const malicious={...note,title:'<img src=x onerror=alert(1)>',claim:'<script>alert(1)</script>'};
const rendered=synthesisView({...state,syntheses:[malicious]},{synthesisRq:'',synthesisId:malicious.id});
assert.ok(rendered.includes('&lt;img'));
assert.ok(!rendered.includes('<script>'));

console.log('Synthesis evidence gates, source roles/locators, legacy plans, reusable papers, recorded outcomes, preserved fields and safe exports passed.');
