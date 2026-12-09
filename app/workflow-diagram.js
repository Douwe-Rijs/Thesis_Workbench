// The literature-review workflow as one picture: plan, a ring of six steps (search half, screening half), then read and write.
const circle=(cx,cy,n)=>`<circle cx="${cx}" cy="${cy}" r="12" fill="#fff" stroke="#c5d4e5" stroke-width=".5"/><text class="wf-h" x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central">${n}</text>`;
const seg=(d,color)=>`<path d="${d}" fill="none" stroke="${color}" stroke-width="44"/>`;
const tri=(points,color)=>`<polygon points="${points}" fill="${color}"/>`;
const col=(x,color,title,lines)=>`<rect x="${x}" y="482" width="28" height="3" fill="${color}"/><text class="wf-h" x="${x}" y="504">${title}</text>${lines.map((l,i)=>`<text class="wf-s" x="${x}" y="${526+i*18}">${l}</text>`).join('')}`;

export function workflowDiagram() {
  return `<svg class="workflow-svg" viewBox="0 0 680 630" role="img" aria-labelledby="wf-title wf-desc"><title id="wf-title">Literature review workflow</title><desc id="wf-desc">A plan arrow enters a ring of six steps: write queries, run search, filter on hit count, screen records, check relevance, refine and rerun. The top half is search, the bottom half is screening. A green arrow leaves to read and write. A panel lists databases, tools and records.</desc>
<line x1="24" y1="250" x2="200" y2="250" stroke="#7F77DD" stroke-width="12"/>${tri('216,250 198,238 198,262','#7F77DD')}
<text class="wf-h" x="24" y="206">Plan</text><text class="wf-s" x="24" y="222">Scope, topics, criteria</text>
<text class="wf-s" x="24" y="282">Rubric and research</text><text class="wf-s" x="24" y="298">questions come first</text>
${seg('M238.2 244.7 A102 102 0 0 1 284.4 164.5','#FAC775')}${seg('M293.7 159.1 A102 102 0 0 1 386.3 159.1','#EF9F27')}${seg('M395.6 164.5 A102 102 0 0 1 441.8 244.7','#BA7517')}
${seg('M441.8 255.3 A102 102 0 0 1 395.6 335.5','#9FE1CB')}${seg('M386.3 340.9 A102 102 0 0 1 293.7 340.9','#5DCAA5')}${seg('M284.4 335.5 A102 102 0 0 1 238.2 255.3','#1D9E75')}
${tri('296.8,157.2 277.7,152.1 291.7,176.3','#BA7517')}${tri('398.8,166.2 393.7,147.1 379.7,171.3','#BA7517')}${tri('442,259 456,245 428,245','#1D9E75')}
${tri('383.2,342.8 402.3,347.9 388.3,323.7','#1D9E75')}${tri('281.2,333.8 286.3,352.9 300.3,328.7','#1D9E75')}${tri('238,241 224,255 252,255','#1D9E75')}
${circle(251.7,199,1)}${circle(340,148,2)}${circle(428.3,199,3)}${circle(428.3,301,4)}${circle(340,352,5)}${circle(251.7,301,6)}
<text class="wf-h" x="340" y="212" text-anchor="middle" style="fill:#BA7517">Search</text><text class="wf-s" x="340" y="228" text-anchor="middle">Filter on hit count</text>
<text class="wf-h" x="340" y="272" text-anchor="middle" style="fill:#1D9E75">Screen</text><text class="wf-s" x="340" y="288" text-anchor="middle">Filter on relevance</text>
<text class="wf-h" x="206" y="172" text-anchor="end">Write queries</text><text class="wf-s" x="206" y="188" text-anchor="end">AND groups, OR terms</text>
<text class="wf-h" x="340" y="94" text-anchor="middle">Run search</text><text class="wf-s" x="340" y="110" text-anchor="middle">No cap, several databases</text>
<text class="wf-h" x="474" y="172">Filter 1: hit count</text><text class="wf-s" x="474" y="188">Tighten until screenable</text>
<text class="wf-h" x="474" y="320">Screen records</text><text class="wf-s" x="474" y="336">Include, maybe, exclude</text>
<text class="wf-h" x="340" y="392" text-anchor="middle">Check relevance</text><text class="wf-s" x="340" y="408" text-anchor="middle">Aim for 80% per query</text>
<text class="wf-h" x="206" y="320" text-anchor="end">Refine and rerun</text><text class="wf-s" x="206" y="336" text-anchor="end">Edit queries, replace list</text>
<line x1="474" y1="250" x2="620" y2="250" stroke="#639922" stroke-width="12"/>${tri('638,250 620,238 620,262','#639922')}
<text class="wf-h" x="474" y="222">Read and write</text><text class="wf-s" x="474" y="238">Library, appraisal</text>
<text class="wf-s" x="474" y="282">Synthesis and report</text><text class="wf-s" x="474" y="298">once saturated</text>
<text class="wf-s" x="340" y="440" text-anchor="middle">Loop until new runs add no relevant papers</text>
<rect x="40" y="466" width="600" height="146" rx="12" fill="none" stroke="#c5d4e5" stroke-width=".5"/>
${col(56,'#EF9F27','Where I look',['OpenAlex','Scopus','arXiv','IEEE Xplore','Scholar, Dimensions, Lens (manual)'])}
${col(290,'#1D9E75','What I use',['Thesis desk: run and screen','Screening ledger','Snowball on OpenAlex','Library and synthesis tabs'])}
${col(466,'#7F77DD','What I record',['Search protocol (PRISMA-S)','Query change log','Run history, backups'])}
</svg>`;
}

export function workflowPanel() {
  return `<div class="panel workflow-panel"><div class="panel-title"><h2>The workflow</h2></div><div class="panel-body">${workflowDiagram()}</div></div>`;
}
