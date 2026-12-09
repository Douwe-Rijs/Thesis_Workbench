/* Browser checks use only a disposable server on port 8771. */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {chromium}=require(process.env.THESIS_PLAYWRIGHT||'playwright');
let tourTracks;
const project=path.resolve(__dirname,'..');
const url=process.env.THESIS_TEST_URL||'http://127.0.0.1:8771';
const output=process.env.THESIS_TOUR_OUTPUT||path.join(project,'verification');
const captures=path.join(output,'screenshots');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const errors=[],checks=[],overflows=[];
let browser;

async function recordState(context){
  const response=await context.request.get(url+'/api/state');
  assert.equal(response.status(),200);
  return response.json();
}
async function saved(page){
  await page.getByRole('button',{name:'Saved locally',exact:true}).waitFor();
}
async function paint(page){
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
}
async function shot(page,name){
  await paint(page);
  await page.screenshot({path:path.join(captures,name),fullPage:true});
  const size=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));
  if(size.scroll>size.width+1)overflows.push({name,...size});
}
async function view(page,label){
  if(await page.locator('.mobile-menu').isVisible()&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))
    await page.getByRole('button',{name:'Toggle navigation'}).click();
  await page.locator('.sidebar').getByRole('button',{name:label,exact:true}).click();
}
async function stepReady(page,track,index){
  const step=track.steps[index];
  const card=page.locator(`.tour-card[data-tour-track="${track.id}"][data-tour-step="${step.id}"][aria-busy="false"][data-placement]`);
  await card.waitFor();
  assert.equal(await card.locator('#tour-title').innerText(),step.title);
  assert.equal(await card.locator('.tour-progress button').count(),track.steps.length);
  assert.equal(await card.locator('.tour-progress [aria-current="step"]').count(),1);
  assert.ok((await card.locator('.tour-reason p').innerText()).length>12);
  assert.ok((await card.locator('.tour-try p').innerText()).length>12);
  await page.waitForTimeout(205);
  const geometry=await card.evaluate(element=>{
    const rect=element.getBoundingClientRect(),visual=window.visualViewport;
    const bounds={left:visual?.offsetLeft||0,top:visual?.offsetTop||0,
      right:(visual?.offsetLeft||0)+(visual?.width||innerWidth),
      bottom:(visual?.offsetTop||0)+(visual?.height||innerHeight)};
    const control=element.querySelector('[data-tour-action="next"],[data-tour-action="finish"]')?.getBoundingClientRect();
    return {bounds,card:{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom},control:control?{left:control.left,top:control.top,right:control.right,bottom:control.bottom}:null,
      bodyScrollable:element.querySelector('.tour-card-body').scrollHeight>element.querySelector('.tour-card-body').clientHeight+1,
      placement:element.dataset.placement,view:document.querySelector('#main-content h1')?.textContent||''};
  });
  for(const rect of [geometry.card,geometry.control]){
    assert.ok(rect,'Tour step needs visible navigation controls');
    assert.ok(rect.left>=geometry.bounds.left-2&&rect.top>=geometry.bounds.top-2,JSON.stringify(geometry));
    assert.ok(rect.right<=geometry.bounds.right+2&&rect.bottom<=geometry.bounds.bottom+2,JSON.stringify(geometry));
  }
  return geometry;
}
async function startFromChooser(page,trackId){
  await page.locator('#take-tour').click();
  await page.locator(`.tour-choice[data-id="${trackId}"]`).click();
}
async function completeTrack(page,track,{start=0,capture=null}={}){
  for(let index=start;index<track.steps.length;index++){
    await stepReady(page,track,index);
    if(index===start&&capture)await shot(page,capture);
    await page.locator(`.tour-card [data-tour-action="${index===track.steps.length-1?'finish':'next'}"]`).click();
  }
  await page.locator('#tour-root').waitFor({state:'hidden'});
}
function makeLongFixture(seed){
  const state=structuredClone(seed),paper=state.papers[0],task=state.tasks[0],note=state.notes[0];
  const prose='UI fixture text for scroll review. '.repeat(28);
  state.papers.push(...Array.from({length:48},(_,index)=>({
    ...paper,id:`ui-scroll-paper-${index}`,title:`UI scroll fixture paper ${index+1}`,
    authors:'UI Fixture',year:'2026',venue:'Interface fixture only',
    doi:'',url:'https://example.org/ui-scroll-fixture',status:'inbox',verification:'unverified',
    verifiedAt:'',verificationUrl:'',bibtex:'',citationKey:'',attachment:null,
    notes:prose,focus:prose,cost:prose,validation:prose,limitations:prose,locator:'',
  })));
  state.tasks.push(...Array.from({length:56},(_,index)=>({
    ...task,id:`ui-scroll-task-${index}`,title:`UI scroll fixture action ${index+1}`,
    definition:'UI fixture only: inspect scrolling, no work marked complete.',
    status:'backlog',scheduled:'',completed:'',started:'',dependencies:[],
    created:'2026-11-17',
  })));
  state.notes.push(...Array.from({length:30},(_,index)=>({
    ...note,id:`ui-scroll-note-${index}`,title:`UI scroll fixture note ${index+1}`,
    kind:'working',body:prose.repeat(2),updated:'2026-11-17',
  })));
  state.syntheses=Array.from({length:30},(_,index)=>({
    id:`ui-scroll-argument-${index}`,title:`UI scroll fixture argument ${index+1}`,
    rq:'RQ1',chapterId:'chapter-related',status:'draft',
    claim:'UI fixture only; this is not a thesis finding. '+prose,
    comparison:'UI fixture comparison only.',implication:'',limitations:'UI fixture limitations.',
    nextAction:'Review source details.',updated:'2026-11-17',
    paperSources:[{paperId:'paper-alpha',role:'context',locator:'UI fixture: section 1',summary:'UI fixture context only.'}],
    experimentIds:[],
  }));
  return state;
}
function coverageReport(entries){
  const grouped=new Map();
  for(const entry of entries){
    if(!/\/(?:tour|tour-layout|tour-content|scroll)\.js(?:\?|$)/.test(entry.url))continue;
    const name=path.basename(new URL(entry.url).pathname);
    const source=entry.source||fs.readFileSync(path.join(project,'app',name),'utf8');
    const ranges=(entry.functions||[]).flatMap(fn=>fn.ranges||[]);
    const boundaries=[...new Set([0,source.length,...ranges.flatMap(range=>[range.startOffset,range.endOffset])])].sort((a,b)=>a-b);
    const covered=[];
    // Inner V8 blocks override their enclosing function. A zero-count
    // branch must stay uncovered even when the containing function ran.
    for(let index=0;index<boundaries.length-1;index++){
      const start=boundaries[index],end=boundaries[index+1];
      const enclosing=ranges.filter(range=>range.startOffset<=start&&range.endOffset>=end)
        .sort((a,b)=>(a.endOffset-a.startOffset)-(b.endOffset-b.startOffset)||a.count-b.count);
      if(enclosing[0]?.count>0)covered.push({start,end});
    }
    const key=entry.url+'|'+hash(source);
    if(!grouped.has(key))grouped.set(key,{name,length:source.length,ranges:[]});
    grouped.get(key).ranges.push(...covered);
  }
  return [...grouped.values()].map(item=>{
    const ranges=item.ranges.sort((a,b)=>a.start-b.start),merged=[];
    for(const range of ranges){
      const last=merged.at(-1);
      if(last&&range.start<=last.end)last.end=Math.max(last.end,range.end);
      else merged.push({...range});
    }
    const covered=merged.reduce((sum,range)=>sum+range.end-range.start,0);
    return {module:item.name,coveredSource:covered,totalSource:item.length,percent:Number((covered/item.length*100).toFixed(1))};
  });
}

(async()=>{
  ({tourTracks}=await import('../app/tour-content.js'));
  assert.equal(new URL(url).port,'8771','This check only runs against a disposable test server.');
  fs.mkdirSync(captures,{recursive:true});
  const personalFile=path.join(project,'data/state.json');
  const personalBefore=fs.existsSync(personalFile)?hash(fs.readFileSync(personalFile)):null;
  browser=await chromium.launch({headless:true,executablePath:process.env.THESIS_CHROME||undefined});
  const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
  const initial=await recordState(context);
  const seed=JSON.parse(fs.readFileSync(path.join(project,'tests/fixtures/sample-state.json'),'utf8'));
  const reset=await context.request.put(url+'/api/state',{data:{state:seed,revision:initial.revision}});
  assert.equal(reset.status(),200);
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.coverage.startJSCoverage({resetOnNavigation:false});
  const coverageEntries=[];
  await page.goto(url);
  await page.getByRole('heading',{name:'Your thesis desk',exact:true}).waitFor();
  await saved(page);await paint(page);
  const pristine=await recordState(context);
  const [argument,knowledge,week]=tourTracks;
  await page.locator('#take-tour').click();
  await page.locator('.tour-card.tour-chooser[data-placement]').waitFor();
  assert.equal(await page.locator('.tour-choice').count(),3);
  await shot(page,'tour-chooser-desktop.png');
  await page.locator(`.tour-choice[data-id="${argument.id}"]`).click();
  await stepReady(page,argument,0);
  await shot(page,'tour-argument-desktop.png');
  await page.locator('.tour-card [data-tour-action="next"]').click();
  await stepReady(page,argument,1);
  await page.locator('.tour-card [data-tour-action="next"]').click();
  await stepReady(page,argument,2);
  await page.locator('.tour-card [data-tour-action="back"]').click();
  await stepReady(page,argument,1);
  await page.locator('.tour-card [data-tour-action="next"]').click();
  await stepReady(page,argument,2);
  await page.locator('.tour-progress [data-index="4"]').click();
  await stepReady(page,argument,4);
  await page.locator('.tour-progress [data-index="2"]').click();
  await stepReady(page,argument,2);
  for(let count=0;count<22;count++){
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.querySelector('#tour-root').contains(document.activeElement)),true);
  }
  for(let count=0;count<22;count++){
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(()=>document.querySelector('#tour-root').contains(document.activeElement)),true);
  }
  await page.locator('.tour-card #tour-title').focus();
  await page.keyboard.press('ArrowRight');
  await stepReady(page,argument,3);
  await page.locator('.tour-card #tour-title').focus();
  await page.keyboard.press('ArrowLeft');
  await stepReady(page,argument,2);
  await page.keyboard.press('Escape');
  await page.locator('#tour-root').waitFor({state:'hidden'});
  assert.equal(await page.locator('#main-content h1').innerText(),'Your thesis desk');
  assert.equal(await page.locator('#take-tour').evaluate(el=>document.activeElement===el),true);
  await startFromChooser(page,'argument');
  await stepReady(page,argument,2);
  await completeTrack(page,argument,{start:2});
  assert.deepEqual((await recordState(context)).state,pristine.state);
  checks.push('Argument route, focus trap, Back/jump/arrows, Escape, progress resume and unchanged saved plan');

  await startFromChooser(page,'knowledge');
  await completeTrack(page,knowledge,{capture:'tour-knowledge-desktop.png'});
  await startFromChooser(page,'week');
  await completeTrack(page,week,{capture:'tour-week-desktop.png'});
  assert.deepEqual((await recordState(context)).state,pristine.state);
  checks.push('All 28 tour steps navigate without creating reading, claims, runs or task completions');

  await view(page,'Guide & settings');
  assert.equal(await page.locator('.tour-guide-route').count(),3);
  await page.locator('.tour-guide-route[data-id="week"]').click();
  await stepReady(page,week,0);
  await page.locator('.tour-card [data-tour-action="choose"]').click();
  await page.locator('.tour-card.tour-chooser[data-placement]').waitFor();
  assert.equal(await page.locator('.tour-choice').count(),3);
  await page.locator('.tour-card [data-tour-action="close"]').last().click();
  await page.locator('#tour-root').waitFor({state:'hidden'});
  checks.push('Guide route links, all-tours navigation and close return to the original view');

  await view(page,'Knowledge');
  await page.locator('#knowledge-question').selectOption('RQ1');
  await page.locator('#knowledge-search').fill('alpha');
  await page.locator('[data-node-key="paper:paper-alpha"]').click();
  await page.locator('#knowledge-search').fill('alpha');
  const selectionBefore=await page.locator('.knowledge-inspector').getAttribute('data-inspector-key');
  assert.equal(selectionBefore,'paper:paper-alpha');
  await startFromChooser(page,'knowledge');
  await stepReady(page,knowledge,0);
  await page.locator('.tour-card [data-tour-action="close"]').last().click();
  await page.locator('#tour-root').waitFor({state:'hidden'});
  assert.equal(await page.locator('#knowledge-search').inputValue(),'alpha');
  assert.equal(await page.locator('#knowledge-question').inputValue(),'RQ1');
  assert.equal(await page.locator('.knowledge-inspector').getAttribute('data-inspector-key'),selectionBefore);
  checks.push('Tour restores question scope, search and selected evidence record');

  await page.evaluate(()=>localStorage.setItem('thesis-desk-tour-v1','invalid JSON'));
  coverageEntries.push(...await page.coverage.stopJSCoverage());
  await page.coverage.startJSCoverage();
  await page.reload();await page.getByRole('heading',{name:'Your thesis desk',exact:true}).waitFor();
  await startFromChooser(page,'week');
  await stepReady(page,week,0);
  await page.locator('.tour-card [data-tour-action="close"]').last().click();
  await page.locator('#tour-root').waitFor({state:'hidden'});
  checks.push('Malformed local tour progress falls back to a fresh guide');

  const fixture=makeLongFixture(seed),prior=await recordState(context);
  const setup=await context.request.put(url+'/api/state',{data:{state:fixture,revision:prior.revision}});
  assert.equal(setup.status(),200);
  coverageEntries.push(...await page.coverage.stopJSCoverage());
  await page.coverage.startJSCoverage();
  await page.reload();await page.getByRole('heading',{name:'Your thesis desk',exact:true}).waitFor();
  await view(page,'Papers');
  await page.getByRole('button',{name:'Compare',exact:true}).click();
  await page.locator('.table-wrap').first().evaluate(el=>{el.scrollTop=230;el.scrollLeft=180;});
  await page.locator('#paper-filter').fill('UI scroll fixture');
  const paperScroll=await page.locator('.table-wrap').first().evaluate(el=>({
    top:el.scrollTop,left:el.scrollLeft,maxTop:el.scrollHeight-el.clientHeight,maxLeft:el.scrollWidth-el.clientWidth,
    headerTop:el.querySelector('thead th').getBoundingClientRect().top,boxTop:el.getBoundingClientRect().top,
  }));
  assert.ok(paperScroll.maxTop>250&&paperScroll.maxLeft>200,JSON.stringify(paperScroll));
  assert.ok(paperScroll.top>=220&&paperScroll.left>=170,JSON.stringify(paperScroll));
  assert.ok(Math.abs(paperScroll.headerTop-paperScroll.boxTop)<8,JSON.stringify(paperScroll));
  await shot(page,'tour-scroll-matrix-desktop.png');
  checks.push('Long, wide literature matrix keeps both scroll axes and its column headings');

  await view(page,'Knowledge');
  await page.locator('[data-node-key="synthesis:ui-scroll-argument-0"]').click();
  const inspector=page.locator('.knowledge-inspector');
  await inspector.evaluate(el=>{el.scrollTop=145;});
  await page.getByRole('button',{name:'List',exact:true}).click();
  assert.ok((await inspector.evaluate(el=>el.scrollTop))>=120);
  await page.locator('[data-action="knowledge-select"][data-id="synthesis:ui-scroll-argument-1"]').first().click();
  assert.equal(await page.locator('.knowledge-inspector').evaluate(el=>el.scrollTop),0);
  checks.push('Same-record inspector scroll survives redraw; another record starts at its heading');

  await page.getByRole('button',{name:'Map',exact:true}).click();
  const map=page.locator('#knowledge-svg');
  const beforePan=await page.locator('#knowledge-camera').getAttribute('transform');
  const mapBox=await map.boundingBox();
  await page.mouse.move(mapBox.x+mapBox.width/2,mapBox.y+mapBox.height/2);
  await page.mouse.wheel(0,210);
  const afterPan=await page.locator('#knowledge-camera').getAttribute('transform');
  assert.notEqual(afterPan,beforePan);
  await page.mouse.wheel(0,-2000);
  const atTop=await page.locator('#knowledge-camera').getAttribute('transform');
  await page.mouse.wheel(0,-210);
  assert.equal(await page.locator('#knowledge-camera').getAttribute('transform'),atTop);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0,-100);
  await page.keyboard.up('Control');
  assert.ok((await page.locator('[data-action="knowledge-fit"]').innerText()).includes('%'));
  await shot(page,'tour-scroll-map-desktop.png');
  checks.push('Evidence map supports wheel panning, a bounded edge and zoom');

  await page.getByRole('tab',{name:'Obsidian vault',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('[data-action="vault-download"]').disabled);
  const preview=page.locator('.vault-note-preview pre');
  await preview.evaluate(el=>{el.scrollTop=160;});
  await page.getByRole('button',{name:'Refresh preview',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('[data-action="vault-download"]').disabled);
  assert.ok((await preview.evaluate(el=>el.scrollTop))>=120);
  checks.push('Vault preview keeps its reading position after refresh');

  await view(page,'Synthesis');
  await page.getByRole('button',{name:'Add synthesis',exact:true}).click();
  await page.locator('.synthesis-source-picker').evaluate(el=>{el.scrollTop=180;});
  const dialog=page.locator('#editor');
  const dialogGeometry=await dialog.evaluate(el=>{
    const area=el.querySelector('.dialog-body'),footer=el.querySelector('.dialog-foot'),box=el.getBoundingClientRect(),foot=footer.getBoundingClientRect();
    return {bodyScroll:area.scrollHeight-area.clientHeight,sourceTop:el.querySelector('.synthesis-source-picker').scrollTop,
      footBottom:foot.bottom,dialogBottom:box.bottom,height:innerHeight};
  });
  assert.ok(dialogGeometry.bodyScroll>40&&dialogGeometry.sourceTop>=170,JSON.stringify(dialogGeometry));
  assert.ok(dialogGeometry.footBottom<=dialogGeometry.height+2,JSON.stringify(dialogGeometry));
  assert.ok(dialogGeometry.dialogBottom<=dialogGeometry.height+2,JSON.stringify(dialogGeometry));
  await shot(page,'tour-scroll-editor-desktop.png');
  await dialog.getByRole('button',{name:'Close editor',exact:true}).click();
  checks.push('Long synthesis editor and source picker scroll with save/cancel controls in view');

  const short=await context.newPage();short.on('pageerror',error=>errors.push(error.message));
  await short.setViewportSize({width:1024,height:600});await short.goto(url);
  await short.getByRole('heading',{name:'Your thesis desk',exact:true}).waitFor();
  await short.locator('.sidebar').evaluate(el=>{el.scrollTop=170;});
  await short.locator('#global-search').fill('UI scroll fixture');
  assert.ok((await short.locator('.sidebar').evaluate(el=>el.scrollTop))>=150);
  await short.locator('#take-tour').click();
  await short.locator('.tour-choice[data-id="week"]').click();
  await stepReady(short,week,0);
  await shot(short,'tour-week-short-desktop.png');
  await short.locator('.tour-card [data-tour-action="close"]').last().click();
  await short.locator('#tour-root').waitFor({state:'hidden'});
  checks.push('Sidebar and tour controls remain scrollable at 1024 × 600');

  const mobile=await context.newPage();mobile.on('pageerror',error=>errors.push(error.message));
  await mobile.setViewportSize({width:390,height:844});await mobile.goto(url);
  await mobile.getByRole('heading',{name:'Your thesis desk',exact:true}).waitFor();
  await mobile.locator('#take-tour').click();
  await shot(mobile,'tour-chooser-mobile.png');
  await mobile.locator('.tour-choice[data-id="knowledge"]').click();
  await completeTrack(mobile,knowledge,{capture:'tour-knowledge-mobile.png'});
  await mobile.setViewportSize({width:320,height:480});
  await mobile.locator('#take-tour').click();
  await mobile.locator('.tour-choice[data-id="argument"]').click();
  const phoneStep=await stepReady(mobile,argument,0);
  assert.equal(phoneStep.bodyScrollable,true,'Short-screen instructions should scroll inside the tour card');
  await shot(mobile,'tour-short-mobile.png');
  await mobile.locator('.tour-card [data-tour-action="close"]').last().click();
  await mobile.locator('#tour-root').waitFor({state:'hidden'});
  checks.push('390px and 320px tours fit visually, keep their controls visible and allow instruction scrolling');

  assert.deepEqual(errors,[]);
  assert.deepEqual(overflows,[]);
  const personalAfter=fs.existsSync(personalFile)?hash(fs.readFileSync(personalFile)):null;
  assert.equal(personalAfter,personalBefore,'Personal thesis records changed during disposable browser verification');
  const coverage=coverageReport([...coverageEntries,...await page.coverage.stopJSCoverage()]);
  const report={checkedAt:new Date().toISOString(),url,fixtureOnly:true,checks,pageErrors:errors,overflow:overflows,coverage,
    personalStateUnchanged:personalBefore===personalAfter,routeSteps:Object.fromEntries(tourTracks.map(track=>[track.id,track.steps.length]))};
  fs.writeFileSync(path.join(output,'tour-workflow-verification.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();});
