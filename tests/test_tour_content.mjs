import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tourTracks, getTourTrack } from '../app/tour-content.js';

const validViews = new Set([
  'desk', 'timeline', 'work', 'papers', 'synthesis',
  'knowledge', 'lab', 'notes', 'reviews', 'guide', 'searchrun'
]);
const validUi = {
  workMode: new Set(['board', 'list', 'week']),
  paperMode: new Set(['cards', 'matrix', 'searches']),
  noteMode: new Set(['notes', 'chapters', 'decisions']),
  knowledgeTab: new Set(['map', 'obsidian']),
  knowledgeRq: null,
  knowledgeQuery: null,
  knowledgeSelection: new Set([null]),
  knowledgeTypes: new Set([JSON.stringify(['question', 'paper', 'synthesis', 'experiment', 'chapter'])]),
  knowledgeGapsOnly: new Set([true, false]),
  knowledgeFocus: new Set([true, false]),
  searchTab: new Set(['run', 'screen', 'edit']),
  paperTopic: null,
  paperStatus: null,
  paperQuery: null,
  synthesisRq: null,
  synthesisId: null
};
const appMarkup = await Promise.all([
  readFile(new URL('../app/views.js', import.meta.url), 'utf8'),
  readFile(new URL('../app/synthesis.js', import.meta.url), 'utf8'),
  readFile(new URL('../app/knowledge.js', import.meta.url), 'utf8'),
  readFile(new URL('../app/search-run.js', import.meta.url), 'utf8'),
  readFile(new URL('../app/search-screen.js', import.meta.url), 'utf8')
]).then(files => files.join('\n'));

assert.deepEqual(tourTracks.map(track => track.id), ['search', 'argument', 'knowledge', 'week']);
assert.equal(getTourTrack('missing'), undefined);

const trackIds = new Set();

for (const track of tourTracks) {
  assert.ok(track.id && track.title && track.description && track.benefit);
  assert.ok(!trackIds.has(track.id), `duplicate track id: ${track.id}`);
  trackIds.add(track.id);
  assert.ok(Array.isArray(track.steps) && track.steps.length >= 6);

  const stepIds = new Set();
  for (const step of track.steps) {
    assert.ok(!stepIds.has(step.id), `duplicate step id in ${track.id}: ${step.id}`);
    stepIds.add(step.id);
    assert.ok(validViews.has(step.view), `unknown view in ${track.id}/${step.id}`);
    assert.ok(step.title && step.body && step.why && step.tryThis);
    assert.ok(Array.isArray(step.targets) && step.targets.length >= 2);
    assert.equal(step.targets.at(-1), '.page-head', `missing view fallback in ${track.id}/${step.id}`);

    for (const selector of step.targets) {
      if (selector.startsWith('.')) {
        const className = selector.slice(1);
        assert.match(appMarkup, new RegExp(`class="[^"]*\\b${className}\\b`), `unknown class target: ${selector}`);
      } else if (selector.startsWith('#')) {
        const id = selector.slice(1);
        assert.match(appMarkup, new RegExp(`id="${id}"`), `unknown id target: ${selector}`);
      } else {
        assert.fail(`unsupported target selector shape: ${selector}`);
      }
    }

    for (const [key, value] of Object.entries(step.ui)) {
      assert.ok(Object.hasOwn(validUi, key), `unknown UI key in ${track.id}/${step.id}: ${key}`);
      const allowed = validUi[key];
      if (allowed instanceof Set) {
        const candidate = Array.isArray(value) ? JSON.stringify(value) : value;
        assert.ok(allowed.has(candidate), `unsupported UI value for ${key} in ${track.id}/${step.id}`);
      } else {
        assert.equal(value, '', `expected cleared ${key} in ${track.id}/${step.id}`);
      }
    }
  }
}
