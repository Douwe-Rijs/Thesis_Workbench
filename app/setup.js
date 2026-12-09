import {esc,icon} from './lib.js';

// First-run setup. A new workspace shows this page; the server builds the starter plan from the answers.
const field=(label,name,value='',type='text',extra='',hint='')=>`<label class="field ${extra.includes('data-full')?'full':''}">${esc(label)}<input type="${type}" name="${name}" value="${esc(value)}" ${extra}>${hint?`<span class="field-hint">${esc(hint)}</span>`:''}</label>`;

export function setupView(defaults) {
  const d=defaults||{};
  const rqs=[...(d.rq||[]).map(q=>q.question||''),'','',''].slice(0,3);
  return `<div class="setup-page"><form id="setup-form" class="panel setup-card" novalidate>
    <div class="setup-head"><div class="brand-mark">P</div><div><h1>Set up your thesis desk</h1><p>Answer a few questions and the desk builds a starter plan: stages, checkpoints, tasks, a proposal outline and a literature search workspace. Everything is a proposal you can change later, and your answers stay on this computer.</p></div></div>
    <div class="form-grid">
      ${field('Thesis title (a working title is fine)','title',d.title==='My thesis'?'':d.title||'','text','required maxlength="200" data-full autofocus')}
      ${field('Programme and university (optional)','programme',d.programme||'','text','maxlength="200" data-full','Used in a few notes about your official milestones.')}
      <label class="field full">In one or two sentences, what do you want to find out?<textarea name="subtitle" maxlength="400">${esc(d.subtitle||'')}</textarea></label>
    </div>
    <h2>Your calendar</h2>
    <p class="subtle">These dates drive the whole plan. If your programme has no separate literature phase, start it a few weeks before the thesis. If the official dates are not known yet, use your best guess and edit them later.</p>
    <div class="form-grid">
      ${field('Literature phase starts','reviewStart',d.reviewStart,'date','required')}
      ${field('Thesis starts','thesisStart',d.thesisStart,'date','required')}
      ${field('Defence','defence',d.defence,'date','required')}
      ${field('Planned break starts (optional)','breakStart',d.breakStart&&d.breakStart>d.defence?'':d.breakStart||'','date','','Leave both break dates empty for no break.')}
      ${field('Planned break ends (optional)','breakEnd',d.breakEnd&&d.breakEnd>d.defence?'':d.breakEnd||'','date')}
      ${field('Hours you can work in a normal week','weeklyHours',d.weeklyHours||40,'number','min="1" max="100" step="1" required')}
    </div>
    <h2>Research questions</h2>
    <p class="subtle">One is enough. You can add and refine them as you read.</p>
    <div class="form-grid">${rqs.map((q,i)=>`<label class="field full">Question ${i+1}${i?' (optional)':''}<textarea name="rq${i+1}" maxlength="600">${esc(q)}</textarea></label>`).join('')}</div>
    <div class="form-error hidden" id="setup-error" role="alert"></div>
    <div class="setup-foot"><span class="subtle">Your work is stored in this project's data folder. Nothing is sent anywhere.</span><button class="btn primary" type="submit">${icon('check')}<span>Create my desk</span></button></div>
  </form></div>`;
}

export function setupConfig(form) {
  const fd=new FormData(form),get=n=>String(fd.get(n)||'').trim();
  const rq=[1,2,3].map(i=>({question:get(`rq${i}`)})).filter(q=>q.question);
  return {title:get('title'),programme:get('programme'),subtitle:get('subtitle'),reviewStart:get('reviewStart'),thesisStart:get('thesisStart'),
    defence:get('defence'),breakStart:get('breakStart'),breakEnd:get('breakEnd'),weeklyHours:Number(get('weeklyHours')),rq};
}
