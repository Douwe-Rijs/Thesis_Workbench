import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildKnowledgeGraph, filterKnowledgeGraph} from '../app/knowledge-model.js';
import {synthesisChecks} from '../app/synthesis.js';

const seed = JSON.parse(fs.readFileSync(new URL('./fixtures/sample-state.json', import.meta.url), 'utf8'));
const seedBefore = JSON.stringify(seed);
const seedGraph = buildKnowledgeGraph(seed);
assert.equal(JSON.stringify(seed), seedBefore, 'Building a graph must not mutate the saved state.');
assert.equal(seedGraph.nodes.filter(node => node.type === 'question').length, 3);
assert.equal(seedGraph.nodes.filter(node => node.type === 'synthesis').length, 0);
assert.equal(seedGraph.gaps.filter(gap => gap.type === 'question-without-synthesis').length, 3);
assert.equal(seedGraph.gaps.filter(gap => gap.type === 'chapter-without-argument').length, seed.chapters.length);
assert.ok(seedGraph.gaps.some(gap => gap.type === 'paper-not-linked'),
  'Unlinked candidate papers should have actionable wording.');
assert.ok(seedGraph.gaps.some(gap => gap.type === 'paper-metadata'),
  'Unverified/incomplete publication metadata should be surfaced separately.');

const state = structuredClone(seed);
state.papers = [
  {id: 'shared-evidence', title: 'Shared source', authors: 'Example Author', year: '2024',
    venue: 'Example Proceedings', url: 'https://example.org/paper', verification: 'verified', status: 'read', rq: 'RQ1'},
  {id: 'qualifying-evidence', title: 'Qualifying source', authors: 'Second Author', year: '2025',
    venue: 'Example Journal', doi: '10.1000/example', verification: 'verified', status: 'unread', rq: 'RQ1'},
  {id: 'unverified-paper', title: 'Unchecked candidate', authors: '', year: '', venue: '',
    url: '', verification: 'unverified', status: 'read', rq: 'RQ3'},
];
state.experiments = [
  {id: 'observed-run', title: 'Recorded run', rq: 'RQ1', status: 'complete',
    result: 'Observed outcome recorded by the author.', artifact: 'results/run.csv', seed: 7},
  {id: 'pending-run', title: 'Pending run', rq: 'RQ1', status: 'planned', result: '', artifact: ''},
];
state.notes = [{
  id: 'reading-note', title: 'A reading note', kind: 'reading', rq: '',
  paperId: 'shared-evidence', chapterId: 'chapter-related', body: 'Raw note content.',
}];
state.tasks = [{
  id: 'write-action', title: 'Write the comparison', status: 'next', rq: '',
  paperId: 'qualifying-evidence', synthesisId: 'rq2-claim',
}, {
  id: 'read-action', title: 'Read shared source', status: 'next', rq: '',
  paperId: 'shared-evidence', synthesisId: '',
}];
const completeSynthesis = {
  id: 'rq2-claim', title: 'A bounded claim', rq: 'RQ2', chapterId: 'chapter-related',
  status: 'ready', claim: 'The recorded claim stays within its evidence.',
  comparison: 'The sources differ in their reported settings.',
  implication: 'This affects the proposed comparison.',
  limitations: 'Transfer beyond these settings remains open.',
  nextAction: 'Check the comparison against the full papers.',
  paperSources: [
    {paperId: 'shared-evidence', role: 'supports', locator: 'Section 2, Figure 1', summary: 'Reported result in the stated setting.'},
    {paperId: 'qualifying-evidence', role: 'challenges', locator: 'Section 4.2', summary: 'A boundary condition for the claim.'},
    {paperId: 'shared-evidence', role: 'context', locator: 'Table 3', summary: 'Context for the shared method.'},
  ],
  experimentIds: ['observed-run'],
};
const secondSynthesis = {
  id: 'rq1-claim', title: 'A separate question claim', rq: 'RQ1', chapterId: 'chapter-methods',
  status: 'draft', claim: 'A separate author-written claim.',
  comparison: 'The comparison has been recorded.',
  limitations: 'The scope is limited.',
  nextAction: 'Review the method.',
  paperSources: [{paperId: 'shared-evidence', role: 'context', locator: 'Introduction', summary: 'Background only.'}],
  experimentIds: [],
};
state.syntheses = [completeSynthesis, secondSynthesis];
state.tasks[0].synthesisId = 'rq2-claim';

const stateBefore = JSON.stringify(state);
const graph = buildKnowledgeGraph(state);
assert.equal(JSON.stringify(state), stateBefore, 'Building the graph must leave nested evidence records untouched.');
assert.equal(synthesisChecks(state, completeSynthesis).ready, true);
assert.ok(!graph.gaps.some(gap => gap.nodeKey === 'synthesis:rq2-claim' && gap.type === 'synthesis-check'));

const supportEdges = graph.edges.filter(edge => edge.synthesisId === 'rq2-claim'
  && ['supports', 'challenges', 'context'].includes(edge.relation));
assert.deepEqual(supportEdges.map(edge => edge.relation), ['supports', 'challenges', 'context']);
assert.deepEqual(supportEdges.map(edge => edge.locator), ['Section 2, Figure 1', 'Section 4.2', 'Table 3']);
assert.deepEqual(supportEdges.map(edge => edge.detail), [
  'Reported result in the stated setting.',
  'A boundary condition for the claim.',
  'Context for the shared method.',
]);
assert.deepEqual(supportEdges.map(edge => edge.sourceIndex), [0, 1, 2]);
assert.equal(new Set(supportEdges.map(edge => edge.id)).size, 3,
  'Repeated rows for one paper must retain distinct stable edge identities.');
assert.ok(graph.edges.some(edge => edge.relation === 'experimental-record'
  && edge.source === 'experiment:observed-run' && edge.target === 'synthesis:rq2-claim'));
assert.ok(!graph.edges.some(edge => /proves|supports|tests/.test(edge.relation)
  && edge.source.startsWith('experiment:')), 'An experiment link must not imply a conclusion.');
assert.equal(graph.nodes.find(node => node.key === 'paper:shared-evidence').rqIds.includes('RQ1'), true);
assert.equal(graph.nodes.find(node => node.key === 'paper:shared-evidence').rqIds.includes('RQ2'), true,
  'Shared evidence inherits only the directly linked syntheses’ questions.');
assert.equal(graph.nodes.find(node => node.key === 'experiment:observed-run').rqIds.includes('RQ2'), true);
assert.equal(graph.nodes.find(node => node.key === 'chapter:chapter-related').rqIds.includes('RQ2'), true);
assert.equal(graph.nodes.find(node => node.key === 'task:write-action').rqIds.includes('RQ2'), true);
assert.deepEqual(graph.nodes.find(node => node.key === 'note:reading-note').rqIds.sort(), ['RQ1', 'RQ2']);
assert.deepEqual(graph.nodes.find(node => node.key === 'task:read-action').rqIds.sort(), ['RQ1', 'RQ2']);
assert.ok(graph.gaps.some(gap => gap.nodeKey === 'paper:unverified-paper' && gap.type === 'paper-metadata'));
assert.ok(!graph.gaps.some(gap => gap.nodeKey === 'paper:qualifying-evidence' && /read|unread/.test(gap.message)),
  'Reading progress must not be turned into an evidence-quality gap.');

const dangling = {
  id: 'dangling-claim', title: 'Dangling links', rq: 'RQ2', chapterId: 'removed-chapter',
  status: 'draft', claim: 'An unfinished claim.',
  paperSources: [{paperId: 'removed-paper', role: 'context', locator: 'Saved page 8', summary: 'Saved contribution.'}],
  experimentIds: ['removed-run'],
};
const danglingState = {...state, syntheses: [dangling]};
const danglingGraph = buildKnowledgeGraph(danglingState);
for (const key of ['paper:removed-paper', 'experiment:removed-run', 'chapter:removed-chapter']) {
  const placeholder = danglingGraph.nodes.find(node => node.key === key);
  assert.equal(placeholder?.missing, true, `${key} should remain an explicit missing endpoint.`);
  assert.ok(placeholder.issues.length);
  assert.ok(danglingGraph.gaps.some(gap => gap.nodeKey === key && gap.type === 'missing-reference'));
}
assert.ok(danglingGraph.nodes.find(node => node.key === 'question:RQ2'));
assert.ok(danglingGraph.edges.some(edge => edge.source === 'paper:removed-paper'
  && edge.target === 'synthesis:dangling-claim' && edge.locator === 'Saved page 8'
  && edge.detail === 'Saved contribution.'));
assert.ok(danglingGraph.nodes.find(node => node.key === 'synthesis:dangling-claim').issues.length);
assert.ok(danglingGraph.gaps.some(gap => gap.type === 'experiment-outcome'
  && gap.nodeKey === 'experiment:removed-run'));

const pendingState = {...state, syntheses: [{...completeSynthesis, id: 'pending-claim',
  rq: 'RQ3', paperSources: [], chapterId: 'chapter-results', experimentIds: ['pending-run']}]};
const pendingGraph = buildKnowledgeGraph(pendingState);
assert.ok(pendingGraph.gaps.some(gap => gap.type === 'experiment-outcome'
  && gap.nodeKey === 'experiment:pending-run'
  && /actual run status/.test(gap.message) && /observed outcome/.test(gap.message) && /artifact path/.test(gap.message)));

const rq2 = filterKnowledgeGraph(graph, {rqId: 'RQ2'});
assert.ok(rq2.nodes.every(node => node.rqIds.includes('RQ2')));
assert.ok(rq2.nodes.some(node => node.key === 'paper:shared-evidence'));
assert.ok(!rq2.nodes.some(node => node.key === 'paper:unverified-paper'));
const query = filterKnowledgeGraph(graph, {query: 'A bounded claim'});
assert.ok(query.nodes.some(node => node.key === 'synthesis:rq2-claim'));
for (const key of ['paper:shared-evidence', 'paper:qualifying-evidence', 'experiment:observed-run',
  'chapter:chapter-related', 'question:RQ2', 'task:write-action'])
  assert.ok(query.nodes.some(node => node.key === key), `Query context should include immediate neighbor ${key}.`);
assert.ok(!query.nodes.some(node => node.key === 'paper:unverified-paper'));
assert.ok(!query.nodes.some(node => node.key === 'note:reading-note'),
  'Query context stops after one edge even when another linked record has the same question.');
const gapsOnly = filterKnowledgeGraph(graph, {gapsOnly: true});
assert.ok(gapsOnly.nodes.some(node => node.issues.length));
assert.ok(gapsOnly.nodes.some(node => node.key === 'question:RQ3'));
assert.ok(gapsOnly.edges.every(edge => gapsOnly.nodes.some(node => node.key === edge.source)
  && gapsOnly.nodes.some(node => node.key === edge.target)));
const byType = filterKnowledgeGraph(graph, {nodeTypes: ['synthesis']});
assert.ok(byType.nodes.every(node => node.type === 'synthesis'));
assert.ok(byType.edges.every(edge => edge.source.startsWith('synthesis:')
  && edge.target.startsWith('synthesis:')));
const none = filterKnowledgeGraph(graph, {nodeTypes: []});
assert.deepEqual(none, {nodes: [], edges: [], gaps: []});
const filteredBefore = JSON.stringify(graph);
filterKnowledgeGraph(graph, {rqId: 'RQ2', query: 'claim', gapsOnly: true});
assert.equal(JSON.stringify(graph), filteredBefore, 'Filtering must not mutate its input graph.');

const collisionState = {
  project: {rq: [{id: 'RQ1', title: 'Question'}]},
  papers: [{id: 'same', title: 'Paper ID'}],
  tasks: [{id: 'same', title: 'Task ID', rq: 'RQ1'}],
};
const collisionGraph = buildKnowledgeGraph(collisionState);
assert.notEqual(collisionGraph.nodes.find(node => node.type === 'paper').key,
  collisionGraph.nodes.find(node => node.type === 'task').key);

const hostile = '<img src=x onerror=alert(1)>';
const hostileState = {
  project: {rq: [{id: 'RQ1', title: hostile}]},
  notes: [{id: 'hostile-note', title: hostile, body: hostile, rq: 'RQ1'}],
};
const hostileGraph = buildKnowledgeGraph(hostileState);
assert.equal(hostileGraph.nodes.find(node => node.type === 'question').title, hostile);
assert.equal(hostileGraph.nodes.find(node => node.type === 'note').record.body, hostile,
  'The pure model retains raw text and leaves presentation escaping to the UI.');
assert.ok(!hostileGraph.nodes.find(node => node.type === 'note').title.includes('&lt;'));

console.log('Knowledge graph model checks passed.');
