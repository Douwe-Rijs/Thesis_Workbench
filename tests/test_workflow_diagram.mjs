import assert from 'node:assert/strict';
import {workflowDiagram,workflowPanel} from '../app/workflow-diagram.js';

const svg=workflowDiagram();
assert.match(svg,/^<svg class="workflow-svg"[^>]*role="img"/);
assert.equal((svg.match(/<svg/g)||[]).length,1);
for(const word of ['Write queries','Run search','Filter 1: hit count','Screen records','Check relevance','Refine and rerun','Read and write','OpenAlex','Scopus','arXiv','IEEE Xplore'])assert.ok(svg.includes(word),word);
for(const n of [1,2,3,4,5,6])assert.ok(new RegExp(`dominant-baseline="central">${n}</text>`).test(svg),`step ${n}`);
assert.doesNotMatch(svg,/pending|per 3 s|request per/i,'no fine print');
assert.match(workflowPanel(),/The workflow/);
