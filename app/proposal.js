import {esc,icon,chip,empty,fmtDate,today} from './lib.js';

// The working proposal is a list of Markdown sections stored in the saved plan
// (`proposalSections`).

const button=(label,action,id='',cls='btn',ic='')=>`<button class="${cls}" aria-label="${esc(label)}" data-action="${action}" ${id?`data-id="${esc(id)}"`:''}>${ic?icon(ic):''}<span>${esc(label)}</span></button>`;
const markNames={original:['Original',''],revised:['Revised','amber'],new:['New','green']};
const markChip=mark=>chip(...(markNames[mark]||markNames.original));

function inline(text) {
  return esc(text).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
}
const cells=line=>line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(c=>c.trim());

// A small Markdown subset: ### headings, - lists, | tables |, **bold**, `code`, paragraphs.
export function renderMarkdown(text) {
  const lines=String(text||'').replace(/\r/g,'').split('\n'),out=[];
  let i=0;
  while(i<lines.length) {
    const line=lines[i];
    if(!line.trim()){i++;continue;}
    const heading=line.match(/^(#{3,4})\s+(.*)$/);
    if(heading){out.push(`<h3>${inline(heading[2])}</h3>`);i++;continue;}
    if(line.trim().startsWith('|')&&/^\s*\|[\s:|-]+\|\s*$/.test(lines[i+1]||'')) {
      const head=cells(line);i+=2;const rows=[];
      while(i<lines.length&&lines[i].trim().startsWith('|')){rows.push(cells(lines[i]));i++;}
      out.push(`<div class="table-wrap prop-table"><table><thead><tr>${head.map(c=>`<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if(/^\s*[-*]\s+/.test(line)) {
      const items=[];
      while(i<lines.length&&/^\s*[-*]\s+/.test(lines[i])){items.push(lines[i].replace(/^\s*[-*]\s+/,''));i++;}
      out.push(`<ul>${items.map(t=>`<li>${inline(t)}</li>`).join('')}</ul>`);
      continue;
    }
    const para=[];
    while(i<lines.length&&lines[i].trim()&&!/^(#{3,4})\s/.test(lines[i])&&!/^\s*[-*]\s+/.test(lines[i])&&!lines[i].trim().startsWith('|')){para.push(lines[i]);i++;}
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}

export function proposalMarkdown(S) {
  const sections=S.proposalSections||[];
  return `# ${S.project.title}: working proposal\n\nExported ${today()} from the thesis desk.\n\n${sections.map(s=>`## ${s.title}\n\n${s.body.trim()}\n`).join('\n')}`;
}

export function proposalView(S,ui) {
  const sections=S.proposalSections||[];
  const selected=sections.find(s=>s.id===ui.proposalId)||sections[0];
  const revised=sections.filter(s=>s.mark!=='original').length;
  const actions=`${button('Export Markdown','proposal-export','','btn','download')}${button('Add section','add-proposal','','btn primary','plus')}`;
  const intro=`<div class="page-head"><div><h1>Working proposal</h1><p>Edit it as your thinking changes. </p></div><div class="head-actions">${actions}</div></div>`;
  if(!sections.length)return `${intro}${empty('No working proposal yet','Insert a standard proposal outline with prompts for each section. You can then edit every section.')}<p><button class="btn primary" data-action="proposal-load">Insert a standard outline</button></p>`;
  const index=sections.indexOf(selected);
  return `${intro}<div class="notice blue">${icon('info')}<span>${sections.length} sections, ${revised} revised or new. Edits save with your plan, and the ten latest snapshots are kept.</span></div>
  <div class="notes-layout"><div class="panel note-list">${sections.map(s=>`<button class="note-list-item ${s.id===selected.id?'active':''}" data-action="proposal-select" data-id="${esc(s.id)}"><h3>${esc(s.title)}</h3><p>${markChip(s.mark)} · ${fmtDate(s.updated)}</p></button>`).join('')}</div>
  <article class="note-detail prop-detail" data-proposal-id="${esc(selected.id)}"><div class="note-detail-head"><div><h2>${esc(selected.title)}</h2><p>${markChip(selected.mark)} · Updated ${fmtDate(selected.updated,{year:'numeric'})}</p></div><div class="head-actions">${button('Edit','edit-proposal',selected.id,'btn compact','edit')}${index>0?button('Move up','proposal-up',selected.id,'btn compact ghost'):''}${index<sections.length-1?button('Move down','proposal-down',selected.id,'btn compact ghost'):''}</div></div><div class="note-body prop-body">${renderMarkdown(selected.body)}</div></article></div>`;
}

// Insert a standard outline into an empty proposal. Never overwrites existing sections.
export function applyStarter(S,starter) {
  if(!starter||!Array.isArray(starter.sections))return false;
  if(Array.isArray(S.proposalSections)&&S.proposalSections.length)return false;
  S.proposalSections=starter.sections.map(s=>({...s}));
  return true;
}
