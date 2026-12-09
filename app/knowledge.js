import {esc, icon, chip, empty, external, options, textMarkup, paperStates, stateName, today} from './lib.js';
import {publicationUrl, synthesisStates, sourceRoles, synthesisChecks} from './synthesis.js';
import {buildKnowledgeGraph, filterKnowledgeGraph} from './knowledge-model.js';

const kinds = {
  question: {label:'Research question', plural:'Questions', icon:'target', color:'#1767ba'},
  paper: {label:'Publication', plural:'Papers', icon:'book', color:'#7860a5'},
  synthesis: {label:'Argument', plural:'Arguments', icon:'link', color:'#183b65'},
  experiment: {label:'Experiment', plural:'Experiments', icon:'flask', color:'#237965'},
  chapter: {label:'Chapter', plural:'Chapters', icon:'note', color:'#367e96'},
  note: {label:'Working note', plural:'Notes', icon:'note', color:'#697c93'},
  task: {label:'Work action', plural:'Actions', icon:'board', color:'#92611e'},
};
const collections = {paper:'papers', synthesis:'syntheses', experiment:'experiments', chapter:'chapters', note:'notes', task:'tasks'};
const lanes = [
  {key:'questions', label:'Research questions', types:['question'], x:26},
  {key:'evidence', label:'Publication & run evidence', types:['paper','experiment'], x:292},
  {key:'arguments', label:'Your arguments', types:['synthesis'], x:558},
  {key:'writing', label:'Thesis chapters', types:['chapter'], x:824},
  {key:'notes', label:'Working notes', types:['note'], x:26, secondary:true},
  {key:'actions', label:'Next actions', types:['task'], x:558, secondary:true},
];
const button = (label, action, id='', cls='btn compact', extra='') =>
  `<button class="${cls}" data-action="${action}" ${id?`data-id="${esc(id)}"`:''} ${extra}>${esc(label)}</button>`;
const recordFor = (state, node) => node.type==='question'
  ? state.project.rq.find(q=>q.id===node.id)
  : (state[collections[node.type]]||[]).find(r=>r.id===node.id);
const snip = (value, max=240) => {
  const text=String(value??'').trim();
  return text.length>max?`${text.slice(0,max-1).trimEnd()}…`:text;
};
const titleLines = (value, width=25, limit=3) => {
  const words=String(value||'Untitled').replace(/\s+/g,' ').trim().split(' ');
  const lines=[];let line='';
  for(let word of words) {
    while(word.length>width) {
      if(line){lines.push(line);line='';}
      lines.push(word.slice(0,width));word=word.slice(width);
    }
    if(line&&`${line} ${word}`.length>width){lines.push(line);line=word;}
    else line=line?`${line} ${word}`:word;
  }
  if(line)lines.push(line);
  if(lines.length>limit){lines.length=limit;lines[limit-1]=lines[limit-1].slice(0,width-1).trimEnd()+'…';}
  return lines;
};

export function visibleKnowledge(state, ui) {
  const graph=buildKnowledgeGraph(state);
  let visible=filterKnowledgeGraph(graph,{
    rqId:ui.knowledgeRq||'', query:ui.knowledgeQuery||'',
    nodeTypes:ui.knowledgeTypes, gapsOnly:Boolean(ui.knowledgeGapsOnly),
  });
  if(ui.knowledgeFocus&&ui.knowledgeSelection) {
    const keys=new Set([ui.knowledgeSelection]);
    for(const edge of visible.edges)if(edge.source===ui.knowledgeSelection||edge.target===ui.knowledgeSelection) {
      keys.add(edge.source);keys.add(edge.target);
    }
    visible={...visible,nodes:visible.nodes.filter(n=>keys.has(n.key)),
      edges:visible.edges.filter(e=>keys.has(e.source)&&keys.has(e.target)),
      gaps:visible.gaps.filter(g=>keys.has(g.nodeKey))};
  }
  return {graph,visible};
}

function layoutGraph(graph, ui) {
  const positions=new Map(),groups=[];
  const expanded=new Set(ui.knowledgeExpanded||[]);
  let primaryBottom=160;
  for(const lane of lanes.filter(l=>!l.secondary)) {
    const members=graph.nodes.filter(n=>lane.types.includes(n.type));
    const sorted=[...members].sort((a,b)=>
      graph.edges.filter(e=>e.source===b.key||e.target===b.key).length-
      graph.edges.filter(e=>e.source===a.key||e.target===a.key).length||
      a.title.localeCompare(b.title));
    const shown=expanded.has(lane.key)?sorted:sorted.slice(0,6);
    const selected=sorted.find(node=>node.key===ui.knowledgeSelection);
    if(selected&&!shown.includes(selected))shown[shown.length-1]=selected;
    shown.forEach((node,i)=>positions.set(node.key,{x:lane.x,y:68+i*108,w:218,h:96,node}));
    const bottom=68+shown.length*108;
    groups.push({...lane,members:shown,total:members.length,more:members.length-shown.length,bottom});
    primaryBottom=Math.max(primaryBottom,bottom+58);
  }
  for(const lane of lanes.filter(l=>l.secondary)) {
    const members=graph.nodes.filter(n=>lane.types.includes(n.type));
    if(!members.length)continue;
    const sorted=[...members].sort((a,b)=>a.title.localeCompare(b.title));
    const shown=expanded.has(lane.key)?sorted:sorted.slice(0,4);
    const selected=sorted.find(node=>node.key===ui.knowledgeSelection);
    if(selected&&!shown.includes(selected))shown[shown.length-1]=selected;
    shown.forEach((node,i)=>positions.set(node.key,{x:lane.x,y:primaryBottom+60+i*108,w:218,h:96,node}));
    groups.push({...lane,members:shown,total:members.length,more:members.length-shown.length,
      headingY:primaryBottom+32,bottom:primaryBottom+60+shown.length*108});
  }
  return {positions,groups,width:1068,height:Math.max(primaryBottom,...groups.map(g=>g.bottom+58))};
}

const relationClass = relation => ['supports','challenges','context','experimental-record'].includes(relation)?relation:'structural';

function graphSvg(graph, ui) {
  if(!graph.nodes.length)return empty('No records match these filters','Change the question or search, or show more record types.',
    button('Reset filters','knowledge-reset','','btn'));
  const layout=layoutGraph(graph,ui),{positions,groups}=layout;
  const shownEdges=graph.edges.filter(e=>positions.has(e.source)&&positions.has(e.target));
  const neighbors=new Set([ui.knowledgeSelection]);
  for(const e of shownEdges)if(e.source===ui.knowledgeSelection||e.target===ui.knowledgeSelection) {
    neighbors.add(e.source);neighbors.add(e.target);
  }
  const edgeSvg=shownEdges.map(edge=>{
    const from=positions.get(edge.source),to=positions.get(edge.target),forward=to.x>=from.x;
    const x1=from.x+(forward?from.w:0),x2=to.x+(forward?0:to.w);
    const y1=from.y+from.h/2,y2=to.y+to.h/2,turn=Math.max(48,Math.abs(x2-x1)*.42);
    const d=`M${x1},${y1} C${x1+(forward?turn:-turn)},${y1} ${x2+(forward?-turn:turn)},${y2} ${x2},${y2}`;
    const selected=edge.id===ui.knowledgeEdge,connected=edge.source===ui.knowledgeSelection||edge.target===ui.knowledgeSelection;
    const cls=relationClass(edge.relation),label={
      supports:'Supports',challenges:'Challenges',context:'Context','experimental-record':'Run record',
    }[edge.relation]||snip(edge.label||edge.relation,18);
    const isEvidence=cls!=='structural';
    return `<g class="kg-edge ${cls} ${selected?'selected':''} ${connected?'connected':''} ${ui.knowledgeSelection&&!connected&&!selected?'quiet':''}" data-action="knowledge-edge" data-id="${esc(edge.id)}" role="button" tabindex="0" aria-label="${esc(`${label}: ${from.node.title} to ${to.node.title}`)}">
      <title>${esc(`${from.node.title} — ${label} — ${to.node.title}${edge.locator?`; ${edge.locator}`:''}`)}</title>
      <path class="kg-edge-hit" d="${d}"/><path class="kg-edge-line" d="${d}" marker-end="url(#kg-arrow-${cls})"/>
      ${isEvidence?`<text class="kg-edge-label ${connected||selected?'visible':''}" x="${(x1+x2)/2}" y="${(y1+y2)/2-8}" text-anchor="middle">${esc(label)}</text>`:''}
    </g>`;
  }).join('');
  const nodeSvg=[...positions.values()].map(({x,y,w,h,node},i)=>{
    const kind=kinds[node.type],selected=node.key===ui.knowledgeSelection,lines=titleLines(node.title);
    const hasIssues=Boolean(node.issues?.length);
    return `<g class="kg-node ${node.type} ${selected?'selected':''} ${node.missing?'missing':''} ${ui.knowledgeSelection&&!neighbors.has(node.key)?'quiet':''}"
      transform="translate(${x},${y})" data-action="knowledge-select" data-id="${esc(node.key)}" data-node-key="${esc(node.key)}" id="kg-node-${i}" role="button" tabindex="0" aria-pressed="${selected}" aria-label="${esc(`${kind.label}: ${node.title}${hasIssues?', needs attention':''}`)}">
      <title>${esc(`${node.title}. ${node.subtitle||''}${hasIssues?'. '+node.issues.join(' '):''}`)}</title>
      <rect class="kg-node-frame" width="${w}" height="${h}" rx="7"/>
      <rect class="kg-node-color" width="4" height="${h-20}" x="0" y="10" rx="2" fill="${kind.color}"/>
      <text class="kg-node-kind" x="14" y="21">${esc(node.type==='question'?node.id:kind.label)}</text>
      ${hasIssues?'<circle class="kg-node-gap" cx="202" cy="16" r="4"/>':''}
      <text class="kg-node-title" x="14" y="42">${lines.map((line,j)=>`<tspan x="14" dy="${j?17:0}">${esc(line)}</tspan>`).join('')}</text>
      <text class="kg-node-subtitle" x="14" y="88">${esc(snip(node.subtitle||node.status||'',30))}</text>
    </g>`;
  }).join('');
  const laneSvg=groups.map(group=>`<g class="kg-lane">
    <text class="kg-lane-title" x="${group.x}" y="${group.headingY||29}">${esc(group.label)}</text>
    <text class="kg-lane-count" x="${group.x}" y="${(group.headingY||29)+18}">${group.total} ${group.total===1?'record':'records'}</text>
    ${group.more?`<g class="kg-more" transform="translate(${group.x},${group.bottom})" data-action="knowledge-expand" data-id="${group.key}" role="button" tabindex="0" aria-label="Show ${group.more} more records in ${esc(group.label)}"><rect width="218" height="38" rx="6"/><text x="109" y="24" text-anchor="middle">Show ${group.more} more</text></g>`:''}
    ${!group.total&&group.key==='arguments'?`<g class="kg-first-argument" transform="translate(${group.x},80)"><rect width="218" height="163" rx="8"/><text x="17" y="31">Start with a claim</text><text class="kg-empty-copy" x="17" y="60"><tspan x="17">Connect a question to the</tspan><tspan x="17" dy="20">evidence you have read</tspan><tspan x="17" dy="20">or recorded.</tspan></text><g class="kg-more" transform="translate(17,115)" data-action="knowledge-new-synthesis" role="button" tabindex="0" aria-label="Add your first argument"><rect width="184" height="32" rx="5"/><text x="92" y="21" text-anchor="middle">Add an argument</text></g></g>`:''}
  </g>`).join('');
  const arrows=['supports','challenges','context','experimental-record','structural'].map(cls=>
    `<marker id="kg-arrow-${cls}" class="kg-marker ${cls}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M1,1 L7,4 L1,7"/></marker>`).join('');
  return `<div class="knowledge-canvas" id="knowledge-canvas">
    <svg id="knowledge-svg" viewBox="0 0 ${layout.width} 760" data-layout-width="${layout.width}" data-layout-height="${layout.height}" aria-label="Evidence map. Select a record or relationship to inspect it." role="group">
      <defs>${arrows}</defs><g id="knowledge-camera">${laneSvg}${edgeSvg}${nodeSvg}</g>
    </svg>
    <div class="knowledge-canvas-tools"><span>Scroll or drag to pan. Ctrl + scroll zooms.</span><div>
      <button class="icon-btn" data-action="knowledge-zoom" data-id="out" aria-label="Zoom out">${icon('minus')}</button>
      <button class="btn compact" data-action="knowledge-fit" aria-label="Fit evidence map">${Math.round((ui.knowledgeZoom||1)*100)}%</button>
      <button class="icon-btn" data-action="knowledge-zoom" data-id="in" aria-label="Zoom in">${icon('plus')}</button>
    </div></div>
  </div>`;
}

function graphList(graph, ui) {
  if(!graph.nodes.length)return empty('No records match these filters','Change the question or search, or show more record types.',button('Reset filters','knowledge-reset'));
  return `<div class="knowledge-record-list">${Object.entries(kinds).filter(([type])=>graph.nodes.some(n=>n.type===type)).map(([type,kind])=>
    `<section><h2>${icon(kind.icon)}${kind.plural}<span>${graph.nodes.filter(n=>n.type===type).length}</span></h2>
    ${graph.nodes.filter(n=>n.type===type).map(node=>`<button class="knowledge-list-record ${node.key===ui.knowledgeSelection?'selected':''}" data-action="knowledge-select" data-id="${esc(node.key)}" aria-pressed="${node.key===ui.knowledgeSelection}">
      <span><strong>${esc(node.title)}</strong><small>${esc(node.subtitle||node.status||'')}</small></span>
      ${node.issues?.length?`<span class="knowledge-list-gap">${node.issues.length} ${node.issues.length===1?'check':'checks'}</span>`:icon('chevron')}</button>`).join('')}</section>`).join('')}</div>`;
}

function inspectRecord(state, node, graph, ui) {
  if(!node)return `<aside class="knowledge-inspector" aria-label="Record details"><div class="knowledge-inspector-intro">${icon('link')}<h2>Follow an evidence trail</h2><p>Select a record to see its connections, exact evidence and next checks.</p>${button('Add an argument','knowledge-new-synthesis','','btn primary')}</div></aside>`;
  const kind=kinds[node.type],record=recordFor(state,node),edges=graph.edges.filter(e=>e.source===node.key||e.target===node.key);
  const editing=node.type==='question'?'Edit question':`Edit ${node.type==='synthesis'?'argument':node.type==='task'?'action':node.type}`;
  let body='';
  if(record) {
    if(node.type==='question')body=`<p class="knowledge-inspector-copy">${esc(record.question||'Write the question you want to answer.')}</p>${button('Develop an argument','knowledge-new-synthesis',node.id,'btn compact primary')}`;
    if(node.type==='paper')body=`<div class="knowledge-record-meta"><p>${esc(record.authors||'Authors need checking')} (${esc(record.year||'Year needs checking')})</p><p>${esc(record.venue||'Publication needs checking')}</p><div>${chip(record.verification==='verified'?'Bibliography checked':'Needs verification',record.verification)}${chip(paperStates.find(([id])=>id===record.status)?.[1]||'Reading stage not set')}</div></div>
      <div class="head-actions">${external(publicationUrl(record),'Original publication','btn compact')}${record.attachment?`<a class="btn compact" href="/attachments/${encodeURIComponent(record.attachment.id)}" target="_blank" rel="noopener">${icon('note')}Working copy</a>`:''}</div>
      ${record.claim?`<h3>Reading extraction</h3><p class="knowledge-inspector-copy">${esc(record.claim)}</p>`:''}
      ${record.locator?`<p class="small"><strong>Exact evidence:</strong> ${esc(record.locator)}</p>`:''}
      ${button('Use in a new argument','knowledge-new-synthesis',node.key,'btn compact')}`;
    if(node.type==='synthesis')body=`${chip(synthesisStates.find(([id])=>id===record.status)?.[1]||'Working draft','violet')}
      <h3>Claim in your own words</h3><p class="knowledge-inspector-copy">${esc(record.claim||'Write the claim this evidence may support.')}</p>
      ${record.limitations?`<details><summary>Limits and counterevidence</summary>${textMarkup(record.limitations)}</details>`:''}
      ${record.nextAction?`<h3>Next action</h3><p class="knowledge-inspector-copy">${esc(record.nextAction)}</p>`:''}
      <div class="head-actions">${button('Link evidence','knowledge-link',node.id,'btn compact primary')}${button('Create action','synthesis-task',node.id)}${button('Open synthesis','show-synthesis',node.id)}</div>`;
    if(node.type==='experiment')body=`<div class="knowledge-record-meta">${chip(record.status)}${chip(record.environment||'Environment not recorded')}</div>
      <p class="small">${esc(record.condition||'Condition not set')} · ${esc(record.config||'Configuration not recorded')} · Seed ${esc(record.seed??'not recorded')}</p>
      <h3>Recorded outcome</h3><p class="knowledge-inspector-copy">${esc(record.result||'No outcome recorded. This run remains a plan.')}</p>
      ${record.artifact?`<p class="knowledge-artifact"><strong>Artifact:</strong> ${esc(record.artifact)}</p>`:''}
      <p class="small muted">Your experimental record is kept separate from publication evidence.</p>${button('Link to an argument','knowledge-link',node.key)}`;
    if(node.type==='chapter')body=`${chip(record.status)}<h3>Intended chapter argument</h3><p class="knowledge-inspector-copy">${esc(record.target||'Describe the argument this chapter will develop.')}</p><div class="head-actions">${button('Add a chapter argument','knowledge-new-synthesis',node.key,'btn compact primary')}${button('Open writing','synthesis-writing',node.id)}</div>`;
    if(node.type==='note')body=`${chip(record.kind||'Working note')}<div class="knowledge-inspector-copy">${textMarkup(snip(record.body,850)||'No note text recorded.')}</div>`;
    if(node.type==='task')body=`${chip(stateName(record.status),record.status)}<p class="knowledge-inspector-copy">${esc(record.definition||'Add a completion criterion.')}</p>${record.due?`<p class="small muted">Due ${esc(record.due)}</p>`:''}`;
  } else body='<p class="knowledge-inspector-copy">This linked record is missing. Review its connection below; the recorded contribution stays available.</p>';
  const issueText=[...new Set(node.issues||[])];
  return `<aside class="knowledge-inspector" aria-label="Record details" data-inspector-key="${esc(node.key)}">
    <div class="knowledge-inspector-head"><span class="knowledge-kind-label">${icon(kind.icon)}${kind.label}</span><button class="icon-btn" data-action="knowledge-clear" aria-label="Clear selected record">${icon('close')}</button></div>
    <h2>${esc(node.title)}</h2><div class="knowledge-inspector-actions">${record?button(editing,'knowledge-edit',node.key):''}${button(ui.knowledgeFocus?'Show full map':'Focus on connections','knowledge-focus','','btn compact')}</div>
    <div class="knowledge-inspector-body">${body}</div>
    ${issueText.length?`<section class="knowledge-issues"><h3>${icon('warning')}Needs attention</h3><ul>${issueText.map(issue=>`<li>${esc(issue)}</li>`).join('')}</ul></section>`:''}
    <section class="knowledge-connections"><h3>Connections <span>${edges.length}</span></h3>${edges.map(edge=>{
      const otherKey=edge.source===node.key?edge.target:edge.source,other=graph.nodes.find(n=>n.key===otherKey);
      if(!other)return '';
      const editable=Boolean(edge.synthesisId)&&(Number.isInteger(edge.sourceIndex)||edge.relation==='experimental-record');
      return `<article class="knowledge-connection ${edge.id===ui.knowledgeEdge?'selected':''}">
        <span class="knowledge-relation ${relationClass(edge.relation)}">${esc(edge.label||edge.relation)}</span>
        ${button(other.title,'knowledge-select',other.key,'text-btn')}
        ${edge.locator?`<p class="knowledge-locator"><strong>Exact evidence:</strong> ${esc(edge.locator)}</p>`:''}
        ${edge.detail?`<p>${esc(edge.detail)}</p>`:''}
        ${editable?`<div class="knowledge-link-actions">${button('Edit link','knowledge-edit-link',edge.id,'text-btn')}${button('Remove link','knowledge-remove-link',edge.id,'text-btn')}</div>`:''}
      </article>`;
    }).join('')||'<p class="subtle">No connections recorded yet.</p>'}</section>
  </aside>`;
}

function evidenceMap(state, ui) {
  const {graph,visible}=visibleKnowledge(state,ui);
  const selected=visible.nodes.find(n=>n.key===ui.knowledgeSelection)||(
    ui.knowledgeSelection===null||ui.knowledgeSelection===undefined
      ?visible.nodes.find(n=>n.type==='synthesis')||visible.nodes.find(n=>n.type==='question'):null);
  const drawUi={...ui,knowledgeSelection:selected?.key||''};
  const gapNodes=new Set(visible.gaps.map(g=>g.nodeKey));
  return `<div class="knowledge-toolbar">
    <div class="knowledge-question-control"><label for="knowledge-question">Research question</label><select id="knowledge-question">${options(state.project.rq.map(q=>[q.id,`${q.id}: ${q.title}`]),ui.knowledgeRq,'All questions')}</select></div>
    <div class="knowledge-search-control">${icon('search')}<label class="screen-reader" for="knowledge-search">Find a record in the evidence map</label><input id="knowledge-search" type="search" placeholder="Find a paper, claim or chapter…" value="${esc(ui.knowledgeQuery||'')}"></div>
    <label class="knowledge-check-toggle"><input type="checkbox" id="knowledge-gaps" ${ui.knowledgeGapsOnly?'checked':''}>Only gaps</label>
    <div class="segmented knowledge-display" aria-label="Evidence display">${button('Map','knowledge-mode','map',`btn compact ${ui.knowledgeMode!=='list'?'active':''}`,'aria-pressed="'+(ui.knowledgeMode!=='list')+'"')}${button('List','knowledge-mode','list',`btn compact ${ui.knowledgeMode==='list'?'active':''}`,'aria-pressed="'+(ui.knowledgeMode==='list')+'"')}</div>
  </div>
  <div class="knowledge-type-filters" aria-label="Record types">${Object.entries(kinds).map(([type,kind])=>button(`${kind.plural} ${graph.nodes.filter(n=>n.type===type&&!n.missing).length}`,'knowledge-type',type,`knowledge-type ${ui.knowledgeTypes.includes(type)?'selected':''}`,
    `aria-pressed="${ui.knowledgeTypes.includes(type)}" style="--kind-color:${kind.color}"`)).join('')}
    <button class="text-btn" data-action="knowledge-edit" data-id="question:">Add question</button>
  </div>
  <div class="knowledge-map-summary"><span>${visible.nodes.length} records · ${visible.edges.length} connections${ui.knowledgeFocus?' · Focused on one record':''}</span><span>${gapNodes.size} records with open checks</span></div>
  <div class="knowledge-layout"><section class="knowledge-map-panel" aria-label="Evidence connections">
    ${ui.knowledgeMode==='list'?graphList(visible,drawUi):graphSvg(visible,drawUi)}
    <div class="knowledge-legend" aria-label="Evidence relationship legend"><span class="supports">Supports</span><span class="challenges">Challenges</span><span class="context">Context</span><span class="experimental-record">Experimental record</span><span class="structural">Question & writing links</span></div>
  </section>${inspectRecord(state,selected,graph,drawUi)}</div>
  ${visible.gaps.length?`<details class="knowledge-gap-queue" ${ui.knowledgeGapsOnly?'open':''}><summary>Review ${visible.gaps.length} open evidence checks</summary><div>${visible.gaps.map(gap=>`<button data-action="knowledge-select" data-id="${esc(gap.nodeKey)}"><span>${esc(graph.nodes.find(n=>n.key===gap.nodeKey)?.title||gap.title)}</span><small>${esc(gap.title)}: ${esc(gap.message)}</small>${icon('chevron')}</button>`).join('')}</div></details>`:''}
  <div class="knowledge-footer"><p>Connections reflect your recorded interpretation. Open checks cover record fields and links.</p>${button('Export graph JSON','knowledge-export-graph','','text-btn')}</div>`;
}

function vaultView(state, ui) {
  const preview=ui.vaultPreview;
  const counts=preview?.counts||{};
  const entries=preview?.entries||[];
  const folders=[['question','Questions'],['paper','Papers'],['synthesis','Arguments'],['experiment','Experiments'],['chapter','Chapters'],['note','Notes'],['task','Actions']];
  const entry=entries.find(e=>e.path===ui.vaultPreviewPath)||entries.find(e=>e.path===preview?.sample?.path)||entries[0];
  const sample=ui.vaultSample?.path===entry?.path?ui.vaultSample:preview?.sample?.path===entry?.path?preview.sample:null;
  const bytesLabel=bytes=>bytes>=1048576?`${(bytes/1048576).toFixed(1)} MB`:bytes>=1024?`${Math.ceil(bytes/1024)} KB`:`${bytes} B`;
  return `<div class="vault-layout"><section class="vault-controls">
    <div class="vault-title-mark">${icon('folder')}</div><h2>A linked vault for your thesis</h2><p>Carry your questions, publications, arguments and experiment records into Obsidian as connected Markdown notes.</p>
    <fieldset><legend>Include in the export</legend><label class="vault-option"><input type="checkbox" id="vault-tasks" ${ui.vaultIncludeTasks?'checked':''}><span><strong>Work actions</strong><small>Include the Work records and their connections.</small></span></label>
      <label class="vault-option"><input type="checkbox" id="vault-attachments" ${ui.vaultIncludeAttachments?'checked':''}><span><strong>Uploaded working copies</strong><small>Add attached files for offline reading. Original publications stay the citation sources.</small></span></label></fieldset>
    <div class="vault-export-summary" aria-live="polite">${ui.vaultLoading?'<span>Preparing the preview…</span>':preview?`<strong>${preview.noteCount} linked notes</strong><span>${preview.attachmentCount||0} working ${preview.attachmentCount===1?'copy':'copies'}${preview.attachmentBytes?` · ${bytesLabel(preview.attachmentBytes)}`:''}</span>`:'<span>Load a preview to see what will be exported.</span>'}</div>
    ${ui.vaultError?`<p class="vault-error" role="alert">${esc(ui.vaultError)}</p>${button('Retry preview','vault-refresh')}`:''}
    <button class="btn primary vault-download" data-action="vault-download" ${!preview||ui.vaultLoading||ui.vaultExporting?'disabled':''}>${icon('download')}${ui.vaultExporting?'Building your vault…':'Download Obsidian vault'}</button>
    <p class="vault-one-way">Export runs from the desk to Obsidian. Edits in generated notes do not write back to the desk.</p>
    <details class="vault-steps" open><summary>Open it in Obsidian</summary><ol><li>Extract the downloaded ZIP to a folder.</li><li>In Obsidian, choose <strong>Open folder as vault</strong> and select that folder.</li><li>Keep your own writing in a <strong>Personal</strong> folder. Link to the generated notes as you write.</li></ol><p>For updates, remove or rename the old <strong>Generated</strong> folder, then copy in the new one. Preserve Personal and your Obsidian settings.</p></details>
    ${external('https://help.obsidian.md/Files+and+folders/Manage+vaults','Obsidian vault guide','text-btn vault-help')}
  </section><section class="vault-preview-panel" aria-label="Obsidian export preview">
    <div class="vault-preview-head"><div><h2>Inside your vault</h2><p>Stable record names, readable aliases and links back to the original publications.</p></div>${button('Refresh preview','vault-refresh','','btn compact',ui.vaultLoading?'disabled':'')}</div>
    ${ui.vaultLoading&&!preview?'<div class="vault-loading" role="status">Preparing your notes and connections…</div>':preview?`
    <div class="vault-file-browser"><nav class="vault-folders" aria-label="Exported notes"><div class="vault-folder-root">${icon('folder')}Generated</div>${folders.filter(([type])=>counts[type]).map(([type,label])=>
      `<details ${entry?.kind===type?'open':''}><summary>${icon(kinds[type].icon)}${label}<span>${counts[type]}</span></summary>${entries.filter(e=>e.kind===type).map(e=>`<button class="${entry?.path===e.path?'selected':''}" data-action="vault-select-note" data-id="${esc(e.path)}">${esc(e.title||e.id)}</button>`).join('')}</details>`).join('')}
      ${preview.attachmentCount?`<div class="vault-folder-attachments">${icon('note')}Attachments <span>${preview.attachmentCount}</span></div>`:''}
    </nav><article class="vault-note-preview" data-vault-path="${esc(entry?.path||'Generated/Start here.md')}"><header><span>${entry?kinds[entry.kind]?.label||'Generated note':'Generated note'}</span><h3>${esc(entry?.title||'Start here')}</h3><p>${esc(entry?.path||'Generated/Start here.md')}</p></header>
      ${ui.vaultSampleLoading?'<p class="vault-loading">Loading this note…</p>':sample?`<pre tabindex="0" aria-label="Generated Markdown preview"><code>${esc(sample.content)}</code></pre>`:'<p class="vault-loading">Select a note to inspect its Markdown and links.</p>'}
    </article></div>
    ${preview.warnings?.length?`<details class="vault-warnings"><summary>${preview.warnings.length} export ${preview.warnings.length===1?'notice':'notices'}</summary><ul>${preview.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></details>`:''}
    <div class="vault-preview-foot">${icon('link')}Evidence roles and exact locators stay with each argument. Experiment outcomes remain your own research records.</div>`:
      '<div class="vault-loading">The preview will list your generated notes here.</div>'}
  </section></div>`;
}

export function knowledgeView(state, ui) {
  return `<div class="page-head knowledge-page-head"><div><h1>Connect the evidence</h1><p>Follow a question through publications and experiments to the argument you will write.</p></div><div class="head-actions">${button('Link evidence','knowledge-link','','btn',!(state.syntheses||[]).length?'disabled title="Add an argument before linking evidence."':'')}${button('Add argument','knowledge-new-synthesis','','btn primary')}</div></div>
    <div class="knowledge-tabs" role="tablist" aria-label="Knowledge workspace">
      <button id="knowledge-map-tab" role="tab" aria-controls="knowledge-map-tabpanel" aria-selected="${ui.knowledgeTab!=='obsidian'}" data-action="knowledge-tab" data-id="map" class="${ui.knowledgeTab!=='obsidian'?'active':''}">${icon('link')}Evidence map</button>
      <button id="knowledge-vault-tab" role="tab" aria-controls="knowledge-vault-tabpanel" aria-selected="${ui.knowledgeTab==='obsidian'}" data-action="knowledge-tab" data-id="obsidian" class="${ui.knowledgeTab==='obsidian'?'active':''}">${icon('folder')}Obsidian vault</button>
    </div><div id="${ui.knowledgeTab==='obsidian'?'knowledge-vault-tabpanel':'knowledge-map-tabpanel'}" role="tabpanel" aria-labelledby="${ui.knowledgeTab==='obsidian'?'knowledge-vault-tab':'knowledge-map-tab'}">${ui.knowledgeTab==='obsidian'?vaultView(state,ui):evidenceMap(state,ui)}</div>`;
}

function editor(title, kind, id, body, submitLabel='Save changes') {
  return `<form id="record-form" data-kind="${kind}" data-id="${esc(id||'')}" data-return-view="knowledge"><div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-btn" type="button" data-action="close-dialog" aria-label="Close editor">${icon('close')}</button></div><div class="dialog-body">${body}<div class="form-error hidden" id="form-error" role="alert"></div></div><div class="dialog-foot"><span></span><div class="dialog-foot-actions"><button class="btn" type="button" data-action="close-dialog">Cancel</button><button class="btn primary" type="submit">${submitLabel}</button></div></div></form>`;
}

export function questionForm(state, question={}) {
  const next=Array.from({length:state.project.rq.length+1},(_,i)=>`RQ${i+1}`).find(id=>!state.project.rq.some(q=>q.id===id));
  return editor(question.id?'Edit research question':'Add research question','question',question.id,`
    <div class="form-grid">${question.id?`<p class="full subtle">Question ID: ${esc(question.id)}. Existing links retain this ID.</p>`:`<label class="field">Question ID<input name="questionId" aria-label="Question ID" value="${esc(next||'')}" required maxlength="80"></label>`}
      <label class="field full">Short title<input name="title" aria-label="Short title" value="${esc(question.title||'')}" required maxlength="240"></label>
      <label class="field full">Research question<textarea name="question" aria-label="Research question" required>${esc(question.question||'')}</textarea></label></div>`);
}

export function evidenceLinkForm(state, defaults={}) {
  const synthesis=(state.syntheses||[]).find(s=>s.id===defaults.synthesisId);
  const source=Number.isInteger(defaults.sourceIndex)?synthesis?.paperSources?.[defaults.sourceIndex]:null;
  const originalType=source?'paper':defaults.originalType||'';
  const originalId=source?.paperId||defaults.originalId||'';
  const chosen=defaults.evidenceKey||(originalType?`${originalType}:${originalId}`:'');
  const paper=chosen.startsWith('paper:');
  return editor(originalId?'Edit evidence link':'Link evidence to an argument','evidence-link','',`
    <p>Choose an existing record. Publication roles are your interpretation of the exact evidence; experimental links retain the run's recorded status and outcome.</p>
    <input type="hidden" name="originalType" value="${esc(originalType)}"><input type="hidden" name="originalId" value="${esc(originalId)}"><input type="hidden" name="sourceIndex" value="${defaults.sourceIndex??''}"><input type="hidden" name="originalSynthesisId" value="${esc(synthesis?.id||'')}">
    <div class="form-grid"><label class="field full">Argument<select name="synthesisId" aria-label="Argument" required ${originalId?'disabled':''}>${options((state.syntheses||[]).map(s=>[s.id,s.title]),synthesis?.id,'Choose an argument')}</select>${originalId?`<input type="hidden" name="synthesisId" value="${esc(synthesis?.id||'')}">`:''}</label>
      <label class="field full">Evidence record<select name="evidenceKey" id="knowledge-evidence-record" aria-label="Evidence record" required><option value="">Choose a publication or experiment</option>
        <optgroup label="Original publications">${(state.papers||[]).map(p=>`<option value="${esc('paper:'+p.id)}" ${chosen==='paper:'+p.id?'selected':''}>${esc(p.title)}</option>`).join('')}</optgroup>
        <optgroup label="Your experiment records">${(state.experiments||[]).map(run=>`<option value="${esc('experiment:'+run.id)}" ${chosen==='experiment:'+run.id?'selected':''}>${esc(run.title)} — ${esc(run.status)}</option>`).join('')}</optgroup>
      </select></label></div>
    <div id="knowledge-publication-fields" class="form-grid ${paper?'':'hidden'}">
      <label class="field full">Evidence role<select name="role" aria-label="Evidence role">${options(sourceRoles,source?.role||'context')}</select></label>
      <label class="field full">Exact section, page or figure<input name="locator" aria-label="Exact section, page or figure" value="${esc(source?.locator||'')}"><span class="field-hint">An exact locator is needed before the argument can be marked ready.</span></label>
      <label class="field full">What this evidence contributes<textarea name="summary" aria-label="What this evidence contributes">${esc(source?.summary||'')}</textarea></label>
    </div><p id="knowledge-experiment-hint" class="subtle ${chosen.startsWith('experiment:')?'':'hidden'}">A planned run can be linked now. Its outcome and artifact must be recorded before the argument is ready to write.</p>`,
    'Save evidence link');
}

export function updateEvidenceForm(form) {
  const key=form.elements.evidenceKey?.value||'';
  form.querySelector('#knowledge-publication-fields')?.classList.toggle('hidden',!key.startsWith('paper:'));
  form.querySelector('#knowledge-experiment-hint')?.classList.toggle('hidden',!key.startsWith('experiment:'));
}

export function prepareEvidenceLink(state, values) {
  const note=(state.syntheses||[]).find(s=>s.id===values.synthesisId);
  if(!note)throw new Error('Choose an argument that is still in this workspace.');
  const split=String(values.evidenceKey||'').indexOf(':');
  const type=String(values.evidenceKey||'').slice(0,split),id=String(values.evidenceKey||'').slice(split+1);
  const target=(state[type==='paper'?'papers':type==='experiment'?'experiments':'']||[]).find(r=>r.id===id);
  if(!target)throw new Error('Choose a publication or experiment that is still in this workspace.');
  const candidate={...note,paperSources:(note.paperSources||[]).map(s=>({...s})),experimentIds:[...(note.experimentIds||[])],updated:today()};
  let previousSource=null,replaceIndex=null;
  if(values.originalId) {
    if(values.originalSynthesisId!==note.id)throw new Error('The original argument changed. Open the link editor again.');
    if(values.originalType==='paper') {
      const index=Number(values.sourceIndex);
      if(values.sourceIndex===''||!Number.isInteger(index)||candidate.paperSources[index]?.paperId!==values.originalId)
        throw new Error('That source link changed. Open the link editor again.');
      previousSource=candidate.paperSources[index];
      if(type==='paper'&&id===values.originalId)replaceIndex=index;
      else candidate.paperSources.splice(index,1);
    } else if(values.originalType==='experiment') {
      if(!candidate.experimentIds.includes(values.originalId))throw new Error('That experiment link changed. Open the link editor again.');
      candidate.experimentIds=candidate.experimentIds.filter(value=>value!==values.originalId);
    } else throw new Error('The original link type is missing. Open the link editor again.');
  }
  if(type==='paper') {
    if(!sourceRoles.some(([role])=>role===values.role))throw new Error('Choose the role this publication has in your argument.');
    const source={...(replaceIndex!==null?previousSource:{}),paperId:id,role:values.role,
      locator:String(values.locator||'').trim(),summary:String(values.summary||'').trim()};
    if(candidate.paperSources.some((other,index)=>index!==replaceIndex&&other.paperId===id&&other.role===source.role&&other.locator===source.locator))
      throw new Error('That evidence link already exists. Edit the existing link or use a different exact locator.');
    if(replaceIndex!==null)candidate.paperSources[replaceIndex]=source;else candidate.paperSources.push(source);
  } else {
    if(candidate.experimentIds.includes(id))throw new Error('That experiment is already linked to this argument.');
    candidate.experimentIds.push(id);
  }
  const checks=synthesisChecks(state,candidate);
  if(['ready','used'].includes(candidate.status)&&!checks.ready)
    throw new Error(`This argument is marked ready or used. Complete the evidence fields, or change its stage to Working draft first. ${checks.issues.join(' ')}`);
  return candidate;
}

export function prepareEvidenceUnlink(state, edge) {
  const note=(state.syntheses||[]).find(s=>s.id===edge.synthesisId);
  if(!note)throw new Error('The linked argument is no longer available.');
  const candidate={...note,paperSources:[...(note.paperSources||[])],experimentIds:[...(note.experimentIds||[])],updated:today()};
  if(Number.isInteger(edge.sourceIndex)) {
    const id=edge.source.slice('paper:'.length);
    if(!edge.source.startsWith('paper:')||candidate.paperSources[edge.sourceIndex]?.paperId!==id)
      throw new Error('That evidence link changed. Open it again before removing it.');
    candidate.paperSources.splice(edge.sourceIndex,1);
  } else if(edge.relation==='experimental-record') {
    const id=edge.source.slice('experiment:'.length);
    if(!edge.source.startsWith('experiment:')||!candidate.experimentIds.includes(id))
      throw new Error('That experiment link changed. Open it again before removing it.');
    candidate.experimentIds=candidate.experimentIds.filter(value=>value!==id);
  } else throw new Error('Choose a publication or experiment connection to remove.');
  if(['ready','used'].includes(candidate.status)&&!synthesisChecks(state,candidate).ready)candidate.status='draft';
  return candidate;
}

export function unlinkForm(edge, otherTitle) {
  return `<div class="dialog-head"><h2 id="dialog-title">Remove this evidence link?</h2><button class="icon-btn" data-action="close-dialog" aria-label="Close">${icon('close')}</button></div><div class="dialog-body"><p>Remove the connection to “${esc(otherTitle)}”? Its record stays in your library. If this leaves the argument's evidence incomplete, its writing stage will return to Working draft.</p></div><div class="dialog-foot"><span></span><div class="dialog-foot-actions"><button class="btn" data-action="close-dialog">Cancel</button><button class="btn danger" data-action="knowledge-confirm-remove" data-id="${esc(edge.id)}">Remove link</button></div></div>`;
}

export function mountKnowledge(root, ui) {
  const svg=root.querySelector('#knowledge-svg'),camera=root.querySelector('#knowledge-camera');
  if(!svg||!camera)return ()=>{};
  const width=Number(svg.dataset.layoutWidth)||1068,contentHeight=Number(svg.dataset.layoutHeight)||760;
  const dragThreshold=5,wheelLineHeight=18;
  let height=760,drag=null,suppressClick=false,clickTimer=0;
  const clamp=(value,min,max)=>Math.min(Math.max(value,min),max);
  const apply=()=>{
    const box=svg.getBoundingClientRect();
    if(box.width)height=width*box.height/box.width;
    svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
    const zoom=ui.knowledgeZoom||1;
    const centered=(width-width*zoom)/2;
    const originX=clamp(centered+(ui.knowledgePanX||0),Math.min(0,width-width*zoom),0);
    ui.knowledgePanX=originX-centered;
    ui.knowledgePanY=clamp(ui.knowledgePanY||0,Math.min(0,height-contentHeight*zoom),0);
    camera.setAttribute('transform',`translate(${originX},${ui.knowledgePanY}) scale(${zoom})`);
    const zoomButton=root.querySelector('[data-action="knowledge-fit"]');
    if(zoomButton)zoomButton.textContent=`${Math.round(zoom*100)}%`;
  };
  apply();
  const resize=new ResizeObserver(apply);resize.observe(svg);
  const down=event=>{
    if(event.button!==0||root.inert)return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,panX:ui.knowledgePanX||0,panY:ui.knowledgePanY||0,moved:false};
  };
  const move=event=>{
    if(!drag||drag.id!==event.pointerId)return;
    if(!drag.moved&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<dragThreshold)return;
    if(!drag.moved){drag.moved=true;svg.setPointerCapture(event.pointerId);svg.classList.add('panning');}
    const ratio=width/svg.getBoundingClientRect().width;
    ui.knowledgePanX=drag.panX+(event.clientX-drag.x)*ratio;
    ui.knowledgePanY=drag.panY+(event.clientY-drag.y)*ratio;
    apply();
  };
  const up=event=>{
    if(!drag||drag.id!==event.pointerId)return;
    if(svg.hasPointerCapture(event.pointerId))svg.releasePointerCapture(event.pointerId);
    if(drag.moved){suppressClick=true;clearTimeout(clickTimer);clickTimer=setTimeout(()=>{suppressClick=false;},250);}
    drag=null;svg.classList.remove('panning');
  };
  const click=event=>{
    if(!suppressClick)return;
    suppressClick=false;event.preventDefault();event.stopImmediatePropagation();
  };
  const wheel=event=>{
    if(root.inert)return;
    const box=svg.getBoundingClientRect(),ratio=width/box.width;
    const unit=event.deltaMode===1?wheelLineHeight:event.deltaMode===2?box.height:1;
    const oldX=ui.knowledgePanX||0,oldY=ui.knowledgePanY||0;
    if(event.ctrlKey||event.metaKey) {
      const oldZoom=ui.knowledgeZoom||1,newZoom=clamp(oldZoom*Math.exp(-event.deltaY*unit*.002),.5,2.5);
      const pointX=(event.clientX-box.left)*ratio,pointY=(event.clientY-box.top)*ratio;
      const oldOriginX=(width-width*oldZoom)/2+oldX;
      ui.knowledgeZoom=newZoom;
      ui.knowledgePanX=pointX-(pointX-oldOriginX)/oldZoom*newZoom-(width-width*newZoom)/2;
      ui.knowledgePanY=pointY-(pointY-oldY)/oldZoom*newZoom;
      event.preventDefault();apply();return;
    }
    ui.knowledgePanX=oldX-(event.deltaX||(event.shiftKey?event.deltaY:0))*unit*ratio;
    ui.knowledgePanY=oldY-(event.shiftKey?0:event.deltaY)*unit*ratio;
    apply();
    // At a map boundary, let scrolling continue through the surrounding page.
    if(Math.abs(ui.knowledgePanX-oldX)>.1||Math.abs(ui.knowledgePanY-oldY)>.1)event.preventDefault();
  };
  const keys=event=>{
    const node=event.target.closest('[data-action]');
    if(!node)return;
    if(['Enter',' '].includes(event.key)){event.preventDefault();node.dispatchEvent(new MouseEvent('click',{bubbles:true}));}
    if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const elements=[...svg.querySelectorAll('[data-node-key]')],index=elements.indexOf(node);
      const delta=['ArrowLeft','ArrowUp'].includes(event.key)?-1:1;
      elements[(index+delta+elements.length)%elements.length]?.focus({preventScroll:true});
    }
  };
  svg.addEventListener('pointerdown',down);svg.addEventListener('pointermove',move);
  svg.addEventListener('pointerup',up);svg.addEventListener('pointercancel',up);svg.addEventListener('keydown',keys);
  svg.addEventListener('wheel',wheel,{passive:false});svg.addEventListener('click',click,true);
  return ()=>{
    resize.disconnect();svg.removeEventListener('pointerdown',down);svg.removeEventListener('pointermove',move);
    svg.removeEventListener('pointerup',up);svg.removeEventListener('pointercancel',up);svg.removeEventListener('keydown',keys);
    svg.removeEventListener('wheel',wheel);svg.removeEventListener('click',click,true);clearTimeout(clickTimer);
  };
}

export {buildKnowledgeGraph, kinds};
