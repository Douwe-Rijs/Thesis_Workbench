import assert from 'node:assert/strict';
import {intersectRects,placeTourCard,spotlightPath} from '../app/tour-layout.js';

const rect={left:20,top:100,right:240,bottom:190,width:220,height:90};
for(const viewport of [
  {left:0,top:0,width:1440,height:1000},
  {left:0,top:0,width:1024,height:600},
  {left:0,top:0,width:390,height:844},
  {left:0,top:0,width:320,height:480},
  {left:15,top:35,width:360,height:240},
]){
  const placement=placeTourCard(rect,viewport,{width:360,height:460});
  assert.ok(placement.left>=viewport.left);
  assert.ok(placement.top>=viewport.top);
  assert.ok(placement.left+placement.width<=viewport.left+viewport.width);
  assert.ok(placement.top+placement.height<=viewport.top+viewport.height);
}
const desktop=placeTourCard(rect,{width:1440,height:1000},{width:360,height:300});
assert.equal(desktop.side,'right');
assert.ok(desktop.left>rect.right,'An available side should leave the highlighted control visible');
const intersection=intersectRects(rect,{left:50,top:120,right:170,bottom:170,width:120,height:50});
assert.deepEqual(intersection,{left:50,top:120,right:170,bottom:170,width:120,height:50});
assert.equal(intersectRects(rect,{left:0,top:0,right:10,bottom:10}),null);
assert.ok(!spotlightPath({width:390,height:844},{left:-40,top:-10,right:100,bottom:80}).includes('NaN'));
assert.equal(spotlightPath({width:390,height:844},null),'M0 0H390V844H0Z');
console.log('Tour positioning: desktop, mobile, short visual viewports and clipped targets passed.');
