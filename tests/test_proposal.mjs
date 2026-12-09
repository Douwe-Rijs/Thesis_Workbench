import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderMarkdown,proposalMarkdown,applyStarter} from '../app/proposal.js';
import {validateState} from '../app/lib.js';

const skeleton=JSON.parse(readFileSync(new URL('../app/proposal-skeleton.json',import.meta.url),'utf8'));
const sample=JSON.parse(readFileSync(new URL('./fixtures/sample-state.json',import.meta.url),'utf8'));

// Markdown subset renders escaped, with tables, lists and bold.
const html=renderMarkdown('### Head\n\nA **bold** <b>x</b> `code`\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- one\n- two');
assert.match(html,/<h3>Head<\/h3>/);
assert.match(html,/<strong>bold<\/strong>/);
assert.ok(!html.includes('<b>x</b>'),'raw HTML must be escaped');
assert.match(html,/<th>A<\/th>/);
assert.match(html,/<td>2<\/td>/);
assert.match(html,/<li>two<\/li>/);

// The outline is valid and ships in every new workspace.
assert.ok(skeleton.length>=8);
for(const s of skeleton){assert.ok(s.id&&s.title&&s.body&&['original','revised','new'].includes(s.mark),s.id);}
assert.deepEqual(sample.proposalSections.map(s=>s.id),skeleton.map(s=>s.id));
validateState(structuredClone(sample));

// Inserting an outline works only into an empty proposal and never overwrites edits.
const empty=structuredClone(sample);empty.proposalSections=[];
assert.equal(applyStarter(empty,{sections:skeleton}),true);
assert.equal(empty.proposalSections.length,skeleton.length);
empty.proposalSections[1].body='Edited.\n';
assert.equal(applyStarter(empty,{sections:skeleton}),false,'must not overwrite sections');
assert.equal(empty.proposalSections[1].body,'Edited.\n');
assert.equal(applyStarter(empty,null),false);

// Plans without the collection still open; bad sections are rejected.
const legacy=structuredClone(sample);delete legacy.proposalSections;
assert.equal(validateState(legacy).proposalSections,undefined);
const bad=structuredClone(sample);bad.proposalSections=[{id:'a',title:'x',body:'y'},{id:'a',title:'x',body:'y'}];
assert.throws(()=>validateState(bad),/duplicate ID/);
assert.match(proposalMarkdown(sample),/## 1\. Summary/);
console.log('Working proposal: rendering, outline insertion, preserved edits, validation and export passed.');
