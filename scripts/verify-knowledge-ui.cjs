/* UI fixtures live only in the disposable test server on port 8771. */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {chromium}=require(process.env.THESIS_PLAYWRIGHT||'playwright');
const project=path.resolve(__dirname,'..');
const url=process.env.THESIS_TEST_URL||'http://127.0.0.1:8771';
const output=process.env.THESIS_KNOWLEDGE_OUTPUT||path.join(project,'verification');
const shots=path.join(output,'screenshots');
const checks=[],errors=[],overflow=[];
let browser;
const saved=page=>page.getByRole('button',{name:'Saved locally',exact:true}).waitFor();
async function formSave(page){
  await page.locator('#record-form button[type=submit]').click();
  await page.locator('#editor').waitFor({state:'hidden'});
  await saved(page);
}
async function view(page,name){
  if(await page.locator('.mobile-menu').isVisible()&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))
    await page.getByRole('button',{name:'Toggle navigation'}).click();
  await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();
}
async function paint(page){
  await page.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
}
async function screenshot(page,name){
  await paint(page);await page.screenshot({path:path.join(shots,name),fullPage:true});
  const dims=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));
  if(dims.scroll>dims.width+1)overflow.push({name,...dims});
}
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');

(async()=>{
  assert.equal(new URL(url).port,'8771','Only the disposable test port is allowed.');
  fs.mkdirSync(shots,{recursive:true});
  const personalPath=path.join(project,'data/state.json');
  const personalBefore=fs.existsSync(personalPath)?hash(fs.readFileSync(personalPath)):null;
  browser=await chromium.launch({headless:true,executablePath:process.env.THESIS_CHROME||undefined});
  const context=await browser.newContext({viewport:{width:1512,height:1080},acceptDownloads:true});
  const current=await context.request.get(url+'/api/state').then(r=>r.json());
  const seed=JSON.parse(fs.readFileSync(path.join(project,'tests/fixtures/sample-state.json'),'utf8'));
  const reset=await context.request.put(url+'/api/state',{data:{state:seed,revision:current.revision}});
  assert.equal(reset.status(),200);
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  await page.getByRole('heading',{name:'Your thesis desk',exact:true}).waitFor();
  await view(page,'Knowledge');
  await page.getByRole('heading',{name:'Connect the evidence',exact:true}).waitFor();
  await screenshot(page,'knowledge-map-starter-desktop.png');
  await page.locator('#knowledge-question').selectOption('RQ1');
  assert.equal(await page.locator('.kg-node.question').count(),1);
  await page.locator('#knowledge-search').fill('alpha');
  await page.locator('[data-node-key="paper:paper-alpha"]').click();
  await page.locator('.knowledge-inspector').getByText('Bibliography checked',{exact:true}).waitFor();
  await page.locator('.knowledge-inspector').getByText('To screen',{exact:true}).waitFor();
  checks.push('Question scopes retain the question; metadata and reading status stay distinct');

  await page.getByRole('button',{name:'Use in a new argument',exact:true}).click();
  await page.getByLabel('Synthesis title',{exact:true}).fill('UI fixture: evidence trail');
  await page.getByLabel('Chapter this argument supports',{exact:true}).selectOption('chapter-related');
  await page.getByLabel('Claim in your own words',{exact:true}).fill('Interface fixture only. This is not a thesis claim.');
  await page.getByLabel('How do the sources compare?',{exact:true}).fill('Fixture comparison used to test source links.');
  await page.getByLabel('Limits and counterevidence',{exact:true}).fill('UI verification fixture; no scientific conclusion.');
  await page.getByLabel('Next action',{exact:true}).fill('UI fixture: inspect the evidence link');
  const source=page.locator('.synthesis-source-choice[data-paper-id="paper-alpha"]');
  await source.locator('input[name^="source-locator:"]').fill('UI fixture: section 3');
  await source.locator('textarea[name^="source-summary:"]').fill('Fixture source contribution, not a literature finding.');
  await formSave(page);
  await page.getByRole('heading',{name:'Connect the evidence',exact:true}).waitFor();
  let envelope=await context.request.get(url+'/api/state').then(r=>r.json());
  const argument=envelope.state.syntheses.find(s=>s.title==='UI fixture: evidence trail');
  assert.ok(argument);assert.equal(argument.status,'draft');
  await page.locator('#knowledge-search').fill('');
  await page.locator('.knowledge-inspector').getByRole('button',{name:'Link evidence',exact:true}).click();
  const second=envelope.state.papers.find(p=>p.verification==='verified'&&p.id!=='paper-alpha');
  await page.getByLabel('Evidence record',{exact:true}).selectOption('paper:'+second.id);
  await page.getByLabel('Evidence role',{exact:true}).selectOption('challenges');
  await page.getByLabel('Exact section, page or figure',{exact:true}).fill('UI fixture: Figure 4');
  await page.getByLabel('What this evidence contributes',{exact:true}).fill('Fixture counterevidence for testing, not a scientific claim.');
  await formSave(page);
  assert.equal(await page.locator('.kg-edge.challenges').count(),1);
  const secondConnection=page.locator('.knowledge-connection').filter({has:page.getByRole('button',{name:second.title,exact:true})});
  await secondConnection.getByRole('button',{name:'Edit link',exact:true}).click();
  assert.equal(await page.getByLabel('Exact section, page or figure',{exact:true}).inputValue(),'UI fixture: Figure 4');
  await page.getByLabel('Evidence role',{exact:true}).selectOption('supports');
  await formSave(page);
  assert.equal(await page.locator('.kg-edge.supports').count(),1);
  checks.push('Create an argument from a paper; add and edit typed evidence links without duplicate records');

  await view(page,'Experiments');
  await page.getByRole('button',{name:'Add run',exact:true}).click();
  await page.getByLabel('Run title',{exact:true}).fill('UI fixture: planned run');
  await page.getByLabel('Research question',{exact:true}).selectOption('RQ1');
  await page.getByLabel('Code version or commit',{exact:true}).fill('UI fixture only');
  await formSave(page);
  envelope=await context.request.get(url+'/api/state').then(r=>r.json());
  const run=envelope.state.experiments.find(e=>e.title==='UI fixture: planned run');
  await view(page,'Knowledge');
  await page.locator(`[data-node-key="synthesis:${argument.id}"]`).click();
  await page.locator('.knowledge-inspector').getByRole('button',{name:'Link evidence',exact:true}).click();
  await page.getByLabel('Evidence record',{exact:true}).selectOption('experiment:'+run.id);
  assert.equal(await page.locator('#knowledge-publication-fields').isVisible(),false);
  await formSave(page);
  assert.equal(await page.locator('.kg-edge.experimental-record').count(),1);
  envelope=await context.request.get(url+'/api/state').then(r=>r.json());
  assert.equal(envelope.state.experiments.find(e=>e.id===run.id).result,'');
  await page.locator('.knowledge-inspector').getByRole('button',{name:'Create action',exact:true}).click();
  await formSave(page);
  envelope=await context.request.get(url+'/api/state').then(r=>r.json());
  assert.ok(envelope.state.tasks.some(t=>t.synthesisId===argument.id));
  await page.locator('#knowledge-question').selectOption('');
  await page.locator('#knowledge-search').fill('UI fixture: evidence trail');
  await page.locator(`[data-node-key="synthesis:${argument.id}"]`).click();
  await page.getByRole('button',{name:'Zoom in',exact:true}).click();
  assert.ok((await page.locator('#knowledge-camera').getAttribute('transform')).includes('1.2'));
  await page.getByRole('button',{name:'Fit evidence map',exact:true}).click();
  await screenshot(page,'knowledge-map-fixture-desktop.png');
  checks.push('Planned experiment links preserve blank outcomes; graph actions link back to their argument');

  await page.locator('[data-node-key="paper:paper-alpha"]').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.knowledge-inspector').getAttribute('data-inspector-key'),'paper:paper-alpha');
  await page.locator('.knowledge-inspector').getByRole('button',{name:'Edit paper',exact:true}).click();
  const fixturePdf='/tmp/thesis-knowledge-ui-fixture.pdf';
  fs.writeFileSync(fixturePdf,'%PDF-1.4\n% UI fixture only\n');
  await page.locator('input[name=attachmentFile]').setInputFiles(fixturePdf);
  await formSave(page);
  await page.getByRole('tab',{name:'Obsidian vault',exact:true}).click();
  await page.getByRole('button',{name:'Download Obsidian vault',exact:true}).waitFor({state:'visible'});
  await page.waitForFunction(()=>!document.querySelector('[data-action="vault-download"]').disabled);
  assert.ok((await page.locator('.vault-note-preview pre').innerText()).includes('Own experimental records'));
  await page.locator('#vault-tasks').uncheck();
  await page.locator('#vault-attachments').check();
  await page.waitForFunction(()=>!document.querySelector('[data-action="vault-download"]').disabled);
  await screenshot(page,'knowledge-obsidian-fixture-desktop.png');
  const downloaded=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download Obsidian vault',exact:true}).click();
  const vault=await downloaded,vaultPath='/tmp/thesis-knowledge-ui-vault.zip';
  await vault.saveAs(vaultPath);
  const archive=spawnSync('python3',['-c',[
    'import json,sys,zipfile',
    'with zipfile.ZipFile(sys.argv[1]) as z:',
    ' m=json.loads(z.read("Generated/export-manifest.json"))',
    ' p=m["attachmentPaths"][0]["path"]',
    ' paper=next(e["path"] for e in m["entries"] if e["id"]=="paper-alpha")',
    ' print(json.dumps({"tasks":m["counts"]["task"],"uploads":m["attachmentCount"],"fileCount":len(z.namelist()),"countMatches":m["fileCount"]==len(z.namelist()),"pdfLink":("[["+p+"|") in z.read(paper).decode(),"pdf":z.read(p).decode(),"privateFolders":any(n.startswith(("Personal/",".obsidian/")) for n in z.namelist())}))',
  ].join('\n'),vaultPath],{encoding:'utf8'});
  assert.equal(archive.status,0,archive.stderr);
  const zip=JSON.parse(archive.stdout);
  assert.equal(zip.tasks,0);assert.equal(zip.uploads,1);assert.equal(zip.countMatches,true);
  assert.equal(zip.pdfLink,true);assert.ok(zip.pdf.includes('UI fixture only'));assert.equal(zip.privateFolders,false);
  const paperFolder=page.locator('.vault-folders details').filter({has:page.locator('summary').filter({hasText:'Papers'})});
  await paperFolder.locator('summary').click();
  await paperFolder.getByRole('button',{name:second.title,exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.vault-note-preview pre')?.textContent.includes('Structured reading extraction'));
  assert.ok((await page.locator('.vault-note-preview pre').innerText()).includes('Original publication:'));
  checks.push('Vault preview, note selection, optional actions, offline file links and safe refresh folders');

  await page.getByRole('tab',{name:'Evidence map',exact:true}).click();
  const graphDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export graph JSON',exact:true}).click();
  const graphFile=await graphDownload,graphPath='/tmp/thesis-knowledge-ui-graph.json';
  await graphFile.saveAs(graphPath);
  const graph=JSON.parse(fs.readFileSync(graphPath,'utf8'));
  assert.ok(graph.edges.some(e=>e.relation==='supports'&&e.locator==='UI fixture: Figure 4'));
  assert.ok(graph.edges.some(e=>e.relation==='experimental-record'));
  checks.push('Machine-readable graph export retains edge types, locators and original records');

  await page.locator('#knowledge-search').fill('');
  await page.locator('#knowledge-gaps').check();
  assert.ok(await page.locator('.knowledge-gap-queue[open]').count());
  await page.locator('[data-node-key="paper:paper-alpha"]').click();
  await page.locator('.knowledge-inspector').getByRole('button',{name:'Edit paper',exact:true}).click();
  await page.locator('#record-form').getByRole('button',{name:'Delete',exact:true}).click();
  await page.getByRole('button',{name:'Delete record',exact:true}).click();
  await saved(page);
  assert.equal(await page.locator('[data-node-key="paper:paper-alpha"].missing').count(),1);
  await page.locator('[data-node-key="paper:paper-alpha"]').click();
  await page.locator('.knowledge-inspector').getByText('UI fixture: section 3',{exact:false}).waitFor();
  await page.locator('.knowledge-inspector').getByRole('button',{name:'Remove link',exact:true}).click();
  await page.locator('#editor').getByRole('button',{name:'Remove link',exact:true}).click();
  await saved(page);
  assert.equal(await page.locator('[data-node-key="paper:paper-alpha"]').count(),0);
  checks.push('Missing sources remain visible with exact evidence; remove a link without removing other evidence');

  await page.getByRole('button',{name:'Add question',exact:true}).click();
  await page.getByLabel('Question ID',{exact:true}).fill('RQ1');
  await page.getByLabel('Short title',{exact:true}).fill('UI fixture question');
  await page.locator('#record-form').getByLabel('Research question',{exact:true}).fill('UI fixture only; not an adopted thesis question.');
  await page.locator('#record-form button[type=submit]').click();
  await page.locator('#form-error').getByText('That question ID already exists. Choose another ID.',{exact:true}).waitFor();
  await page.getByLabel('Question ID',{exact:true}).fill('RQ4');
  await formSave(page);
  checks.push('Research questions can be managed with stable, unique IDs');

  const mobile=await context.newPage();await mobile.setViewportSize({width:390,height:844});
  mobile.on('pageerror',error=>errors.push(error.message));
  await mobile.goto(url);await mobile.getByRole('heading',{name:'Your thesis desk',exact:true}).waitFor();
  await view(mobile,'Knowledge');
  assert.equal(await mobile.locator('[data-action="knowledge-mode"][data-id="list"]').getAttribute('aria-pressed'),'true');
  await screenshot(mobile,'knowledge-list-fixture-mobile.png');
  await mobile.getByRole('button',{name:'Map',exact:true}).click();
  await screenshot(mobile,'knowledge-map-fixture-mobile.png');
  await mobile.getByRole('tab',{name:'Obsidian vault',exact:true}).click();
  await mobile.waitForFunction(()=>!document.querySelector('[data-action="vault-download"]').disabled);
  await screenshot(mobile,'knowledge-obsidian-fixture-mobile.png');
  checks.push('Mobile defaults to an accessible record list; map and vault preview fit the viewport');
  assert.deepEqual(errors,[]);assert.deepEqual(overflow,[]);
  const personalAfter=fs.existsSync(personalPath)?hash(fs.readFileSync(personalPath)):null;
  assert.equal(personalAfter,personalBefore,'The personal workspace must remain unchanged');
  const report={checkedAt:new Date().toISOString(),url,fixtureOnly:true,checks,errors,overflow,personalState:{unchanged:personalBefore===personalAfter,sha256:personalAfter}};
  fs.writeFileSync(path.join(output,'knowledge-workflow-verification.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();});
