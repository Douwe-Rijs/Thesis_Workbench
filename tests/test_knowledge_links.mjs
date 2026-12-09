import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareEvidenceLink, prepareEvidenceUnlink, knowledgeView} from '../app/knowledge.js';
import {buildKnowledgeGraph, filterKnowledgeGraph} from '../app/knowledge-model.js';

const seed=JSON.parse(fs.readFileSync(new URL('./fixtures/sample-state.json',import.meta.url),'utf8'));
const state=structuredClone(seed);
const paper=state.papers[0];
paper.status='read';
state.syntheses=[{
  id:'argument-1',title:'Fixture argument',rq:'RQ1',chapterId:'chapter-related',status:'draft',
  claim:'A test claim, not a thesis result.',comparison:'A recorded comparison.',limitations:'A recorded limit.',
  nextAction:'Read the original source.',paperSources:[],experimentIds:[],custom:{retain:true},
}];
state.experiments=[{id:'run:1',title:'Planned fixture',status:'planned',result:'',artifact:'',rq:'RQ2'}];

const input={synthesisId:'argument-1',evidenceKey:`paper:${paper.id}`,role:'supports',locator:'Section 3, Figure 2',summary:'Recorded source contribution.'};
const before=structuredClone(state);
const added=prepareEvidenceLink(state,input);
assert.equal(added.paperSources[0].role,'supports');
assert.equal(added.paperSources[0].locator,input.locator);
assert.deepEqual(state,before,'Preparing a link must not mutate saved records');
assert.deepEqual(added.custom,{retain:true});
state.syntheses[0]=added;
state.syntheses[0].paperSources[0].customSource={retain:true};
const edited=prepareEvidenceLink(state,{...input,role:'challenges',originalType:'paper',originalId:paper.id,sourceIndex:'0',originalSynthesisId:'argument-1'});
assert.equal(edited.paperSources.length,1);
assert.equal(edited.paperSources[0].role,'challenges');
assert.deepEqual(edited.paperSources[0].customSource,{retain:true},'Source metadata survives quick edits');
assert.equal(state.syntheses[0].paperSources[0].role,'supports');
assert.throws(()=>prepareEvidenceLink(state,{...input,originalType:'paper',originalId:'removed-paper',sourceIndex:'0',originalSynthesisId:'argument-1'}),/changed/);
assert.throws(()=>prepareEvidenceLink(state,input),/already exists/);
assert.throws(()=>prepareEvidenceLink(state,{...input,evidenceKey:'paper:missing'}),/still in this workspace/);

const converted=prepareEvidenceLink(state,{
  ...input,evidenceKey:'experiment:run:1',originalType:'paper',originalId:paper.id,
  sourceIndex:'0',originalSynthesisId:'argument-1',
});
assert.equal(converted.paperSources.length,0);
assert.deepEqual(converted.experimentIds,['run:1']);
assert.equal(state.experiments[0].status,'planned');
assert.equal(state.experiments[0].result,'','Linking a plan must not invent an outcome');
state.syntheses[0]=converted;
const back=prepareEvidenceLink(state,{...input,originalType:'experiment',originalId:'run:1',originalSynthesisId:'argument-1'});
assert.deepEqual(back.experimentIds,[]);
assert.equal(back.paperSources.length,1);

state.syntheses[0]={...back,status:'ready'};
assert.throws(()=>prepareEvidenceLink(state,{synthesisId:'argument-1',evidenceKey:'experiment:run:1'}),/marked ready or used/);
assert.equal(state.syntheses[0].status,'ready');
const edge=buildKnowledgeGraph(state).edges.find(e=>e.relation==='supports');
const removed=prepareEvidenceUnlink(state,edge);
assert.equal(removed.paperSources.length,0);
assert.equal(removed.status,'draft','Removing required evidence makes writing readiness explicit');
assert.equal(removed.claim,state.syntheses[0].claim);
assert.equal(state.syntheses[0].paperSources.length,1);
assert.throws(()=>prepareEvidenceUnlink(state,{...edge,source:'paper:changed'}),/changed/);

const scoped=filterKnowledgeGraph(buildKnowledgeGraph(state),{rqId:'RQ1'});
assert.ok(scoped.nodes.some(n=>n.key==='question:RQ1'),'The scoped question remains in its own evidence map');
assert.ok(scoped.edges.some(e=>e.target==='question:RQ1'));
state.syntheses[0].paperSources[0].role=undefined;
const unclassified=buildKnowledgeGraph(state).edges.find(e=>e.relation==='unclassified');
assert.ok(unclassified,'An incomplete evidence role must retain the source connection');
assert.equal(unclassified.locator,input.locator);
assert.equal(unclassified.detail,input.summary);

state.syntheses[0].title='<img src=x onerror="alert(1)">';
const markup=knowledgeView(state,{
  knowledgeTypes:['question','paper','synthesis','experiment','chapter'],knowledgeMode:'map',
  knowledgeSelection:'synthesis:argument-1',knowledgeExpanded:[],knowledgeTab:'map',
});
assert.ok(!markup.includes('<img src=x'),'Record titles are escaped in SVG and inspector markup');
assert.ok(markup.includes('&lt;img'));
console.log('Knowledge links: atomic edits, evidence status, missing links, scoped questions and escaped UI passed.');
