import assert from 'node:assert/strict';
import {captureScrollPositions, restoreScrollPositions} from '../app/scroll.js';

class ScrollRegion {
  constructor(key, top = 0, left = 0, overflowing = true) {
    this.attributes = new Map([
      ['data-scroll-key', key],
      ...(overflowing ? [['data-scroll-region', 'both']] : []),
    ]);
    this.scrollTop = top;
    this.scrollLeft = left;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
}

class ScrollRoot {
  constructor(regions) {
    this.regions = regions;
  }

  querySelectorAll(selector) {
    assert.equal(selector, '[data-scroll-key]');
    return this.regions.filter(region => region.hasAttribute('data-scroll-key'));
  }
}

const original = new ScrollRoot([
  new ScrollRegion('workspace/sidebar', 128, 0),
  new ScrollRegion('work/work-lane/next', 94, 0),
  new ScrollRegion('knowledge/knowledge-inspector/paper:alpha', 241, 0),
  new ScrollRegion('work/table/0', 0, 460),
  new ScrollRegion('papers/table/hidden', 0, 0, false),
]);
const saved = captureScrollPositions(original);

assert.deepEqual(saved, [
  {key: 'workspace/sidebar', top: 128, left: 0},
  {key: 'work/work-lane/next', top: 94, left: 0},
  {key: 'knowledge/knowledge-inspector/paper:alpha', top: 241, left: 0},
  {key: 'work/table/0', top: 0, left: 460},
]);

const rerendered = new ScrollRoot([
  new ScrollRegion('knowledge/knowledge-inspector/paper:beta'),
  new ScrollRegion('work/table/0'),
  new ScrollRegion('work/work-lane/next'),
  new ScrollRegion('workspace/sidebar'),
]);

assert.equal(restoreScrollPositions(rerendered, saved), 3);
assert.equal(rerendered.regions[0].scrollTop, 0,
  'A different selected record starts at its own top instead of inheriting inspector scroll.');
assert.equal(rerendered.regions[1].scrollLeft, 460,
  'Horizontal position restores along with vertical position.');
assert.equal(rerendered.regions[2].scrollTop, 94,
  'A surviving region restores by its stable key even when its order changes.');
assert.equal(rerendered.regions[3].scrollTop, 128);

const otherView = new ScrollRoot([new ScrollRegion('papers/table/0')]);
assert.equal(restoreScrollPositions(otherView, saved), 0,
  'A similarly placed region in another view does not receive this view position.');
assert.equal(restoreScrollPositions(rerendered, null), 0);

console.log('Scroll position checks passed.');
