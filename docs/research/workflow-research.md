# Research workflow and tool fit

Updated 16 November 2026. This focused scan draws on three peer-reviewed articles (a meta-analysis, a research review, and a perspective article) plus official writing, workflow, and product documentation. Source pages and the archived paper text were inspected directly; search-result snippets were not used as evidence. The source register records original publication details, evidence locations, limits, and available capture provenance in [workflow-sources.json](workflow-sources.json).

The [Browser MCP follow-up](browser-recheck.md) records eight original public
pages checked in the user's Chrome, including Zotero annotation documentation
and two Notion thesis-template listings. The current-turn source captures were
also inspected locally for this update. These materials inform workflow design
rationale; their presence does not establish implementation, use, or efficacy.

The note was first written for one student's thesis proposal. That proposal was used only as assignment context for tailoring the workflow. It is not a bibliographic source. A thesis plan has room for a gated research plan, linked research questions, controlled experiments, run records, scope decisions, and manuscript work; the recommendations below are designed around those needs.

This is a focused workflow scan, not a systematic review of thesis-planning research or products. Do not call the thesis literature review systematic unless its search, eligibility, screening, and synthesis methods are designed and reported as such.

## What the evidence supports

Aeon, Faber, and Panaccio’s meta-analysis included 158 studies and 53,957 participants. It found moderate relationships between time management and academic achievement, job performance, and well-being. The authors describe time management in terms of structuring, protecting, and adapting time. That supports trying a visible schedule, protected work periods, and regular plan adjustment as reasonable working practices. It does not show that a particular application, time-block length, or weekly review causes MSc theses to finish on time; the included studies and measures varied. Treat any productivity benefit from this workbench as something to observe, not promise. [S1]

Gollwitzer’s review describes implementation intentions as plans that connect an anticipated cue to a chosen response, often written in an “if situation X, then action Y” form. The paper reviews evidence that pre-deciding when, where, and how to act can help with starting and protecting goal pursuit. A thesis application can turn a calendar entry into a more actionable prompt, such as: “When the Tuesday reading block starts, open the extraction queue and record one result with its page reference.” This is a practical transfer from the reviewed research, not a thesis-specific efficacy claim. [S2]

The May 2025 Kanban Guide gives a concrete way to manage work as a flow: make workflow and policies visible, control work in progress (WIP), actively manage items, and improve the workflow. It defines WIP as work started but not finished, and identifies WIP, throughput, work-item age, and cycle time as minimum flow measures. For a thesis, that suggests tracking a small active set and reviewing stale or blocked work, rather than treating every task in a large backlog as equally urgent. The guide does not prescribe a thesis WIP number or a weekly meeting cadence. A starting cap of one or two substantial active tasks could be tried as a local setting `{ASSUMPTION}` and adjusted after observing actual flow. [S3]

The UNC Writing Center guide distinguishes source-by-source summary from synthesis: a review should organize and combine ideas, themes, and debates. That supports recording comparable evidence for each paper and linking it to a research question or thesis claim, so the eventual chapter can be organized around an argument instead of becoming a stack of abstracts. The guide does not mandate a particular matrix or extraction schema; the fields proposed below are tailored choices. [S4]

## Dashboard implication: connect reading to synthesis

The UNC guide recommends organizing a literature review around themes and ideas, synthesizing across sources, and making comparisons and debates visible; Zotero supports one canonical item in multiple collections, and its PDF reader can carry citation and page links from annotations into notes. Wilson et al. recommend consistent project organization, documented work, change tracking, and manuscript practices that leave an audit trail. Together, these sources support a dashboard design in which a research-question-led synthesis note can link several original papers, record exact page/section/table/figure locators, compare methods and findings, preserve disagreements and limitations, and point to its intended chapter and next research or writing action. [S4] [S5] [S10] [S13]

Keep three kinds of progress separate: bibliographic metadata verification describes whether the publication record is identified and checked; reading status describes the user's reading progress; synthesis status describes whether a question-level comparison is absent, being drafted, or ready for chapter use. These are distinct work records: a verified citation does not mean the paper was read, and a read paper does not by itself constitute a synthesis. Exact locators and explicit links preserve provenance between the original paper, the synthesis, and later drafting. The specific fields and status labels are design recommendations, not schemas prescribed by these sources.

UNC and Zotero pages are practical guidance and product documentation, while the Kanban Guide is practical workflow guidance; none is an empirical test of this dashboard or of thesis outcomes. Wilson et al. present good-practice recommendations in a perspective article rather than evaluating this application. Treat these sources as bounded design rationale, not effectiveness evidence. [S3] [S4] [S5] [S10] [S13]

## A workflow for a gated research thesis

### 1. Build a backward milestone map with decision gates

Start from confirmed submission and defence dates, then plan back through committee reading, a complete draft, analysis, experiment completion, and early feasibility decisions. Put review and correction time on the calendar as real milestones, not as leftover space. Keep dates marked `PROPOSED` or `OPEN` until confirmed, as required by the workbench contract.

Each milestone should have:

- a deliverable, an owner, a target date, and a status;
- an observable “done” condition and links to its prerequisite work;
- a gate decision where the next stage depends on evidence, including the evidence needed to pass, the fallback if it fails, and the decision date;
- a scope-cut or recovery option so a delay changes a recorded plan rather than silently moving every later date.

Represent feasibility and resource checks as gates before expensive work. Keep the main scientific results, supporting demonstrations, writing, and defence preparation as distinct deliverable groups. This keeps the project’s claim boundary visible when one strand is reduced or delayed.

### 2. Track deliverables, not vague intentions

Break milestones into tasks small enough to finish and review. A task such as “read papers” is too broad; “extract the comparator and reported outcome from paper X and attach the page reference” has a checkable result. Suggested task fields are:

| Field | Use |
|---|---|
| `milestone_id`, `phase_id`, `depends_on` | Show where work belongs and what is blocking it |
| `research_question_ids`, `chapter_id` | Connect work to the claim or chapter it serves |
| `status`, `blocked_reason`, `priority` | Make current work and impediments visible |
| `estimate`, `started_at`, `completed_at` | Compare planned and observed flow |
| `definition_of_done`, `evidence_links` | Make completion inspectable |

Use a simple workflow such as `Backlog → Ready → Active → Blocked / Review → Done`; define what “Active,” “Blocked,” and “Done” mean. Limit active substantive work, but keep a separate queue for short administration so email and setup tasks do not obscure research progress. Review WIP and aged tasks at a regular weekly planning session; the weekly cadence is a practical recommendation, not a rule in the Kanban Guide. [S3]

### 3. Make reading produce synthesis

Keep Zotero as the canonical bibliographic library. A single paper can sit in multiple collections and carry tags for question, method, evidence type, or reading status without creating duplicate items. [S5] In the workbench, store only the reference key or DOI plus the extraction and project links needed for planning.

Use one structured extraction record per source, linked to one or more research questions:

| Extraction field | Why it helps |
|---|---|
| Citation key / DOI / Zotero item | Resolve the canonical reference |
| Source type and verification status | Distinguish original result, review, preprint, or official guidance |
| Question or claim addressed | Tie reading to the thesis argument |
| Task, population, method, and comparator | Compare what studies actually tested |
| Result or claim, with page/table/figure locator | Preserve inspectable evidence |
| Limitations and transfer boundary | Prevent a result from being generalized beyond its setting |
| Thesis use and follow-up question | Turn reading into a synthesis or a research action |

Group the resulting notes by question, evidence theme, method, or disagreement. Do not automatically treat every source as equal evidence: an original experiment, a review article, a product help page, and a project assumption serve different purposes. The extraction schema is a workbench design choice based on the UNC guide’s summary-versus-synthesis distinction, not a template prescribed by UNC. [S4]

### 4. Separate planned experiments from performed runs

For each planned experiment, maintain a dated internal pre-run plan: research question, hypothesis, conditions, primary outcomes, planned comparisons, seed/configuration, exclusions, decision thresholds, and stop/continue criteria. Record the plan before the run begins, then log actual configuration, software or model version, seed, artifacts, results, deviations, and analysis status in separate run records. Link both records to the relevant gate and research question.

Call this an internal pre-registration or pre-run analysis plan only if it is timestamped before data collection. Do not imply that it is a public registry entry or registered report unless it has actually been submitted to one. Store deviations and scope decisions as dated decision records; keep observed results distinct from expected results.

### 5. Put specific cues on the calendar

Schedule recurring reading, implementation, analysis, writing, and review sessions. For each session, name the first task and a visible output. Add an if–then cue for predictable friction—for example, “If the planned experiment cannot start because the environment is unavailable, record the blocker and complete the queued analysis check.” These plans apply Gollwitzer’s cue-response idea to this thesis workflow; they should be revised if the cue or fallback proves unrealistic. [S2]

At the weekly review, capture what finished, what is still active, what is blocked, the oldest active items, and the next few ready tasks. Check dates and dependencies against the actual observed pace. Preserve a short written decision when the scope, threshold, baseline, or schedule changes. The aim is a credible, revisable plan, not a perfect forecast. This combines time management’s “adapt” dimension with Kanban flow review; it is an operational recommendation, not a protocol shown to improve academic outcomes. [S1] [S3]

## Tool comparison

This is a feature and fit comparison from each vendor’s or university’s own documentation. It is not an independent usability, privacy, security, price, or thesis-outcome evaluation.

| Tool | What the reviewed documentation directly supports | Best fit here | Boundary or trade-off |
|---|---|---|---|
| **Zotero** | Hierarchical collections, multi-collection membership without duplicated records, and tags for topics, methods, status, or workflow. [S5] | Canonical papers, metadata, PDFs, citations, and source classification. | The cited page does not provide milestone, experiment, or gate tracking. Use an identifier in the workbench instead of rebuilding a second bibliography. |
| **Obsidian** | Notes are Markdown plain-text files in a local folder; other editors and file managers can work with them. Optional sync services are documented. [S6] | Optional linked, freeform notes when local text files fit an existing habit. | Its storage guide does not provide a thesis-specific planning or source-extraction workflow. A second note system can duplicate decisions unless it has a clear role. |
| **Trello** | Boards contain lists and cards; cards move between lists and lists can be rearranged. Its guide also covers projects, integrations, views, and automation. [S7] | A prebuilt visual task flow when a general board is enough. | The pages reviewed do not establish a thesis evidence matrix, experiment log, or a required WIP limit. Those would be conventions to add. |
| **Notion** | Database items are pages with customizable properties, multiple views, and links to other databases. [S8] | A configurable all-in-one workspace for related tasks, sources, and notes. | The feature guide does not measure setup or maintenance effort, or show that the structure improves thesis outcomes. A user must design and maintain the research schema. |
| **Overleaf** | Its bibliography guide documents `.bib` files and importing from Zotero into an Overleaf project. [S9] | Manuscript drafting, LaTeX, and citation rendering. | The reviewed guide addresses bibliography workflow, not timelines, synthesis, gates, or experiments. |

### Recommended division of work

Use **Zotero for references and citation metadata**, **Overleaf for the manuscript**, and the local Thesis Workbench for the coordination that is specific to this proposal: backward milestones and gates, task dependencies and done criteria, a research-question-linked evidence matrix, prospective experiment plans, run logs, and dated scope decisions. The Zotero and Overleaf documentation establishes that these roles can connect through Zotero records and `.bib` import; neither product page claims to manage the complete research workflow. [S5] [S9]

Obsidian remains optional for personal linked notes. Trello and Notion are credible general-purpose alternatives for task boards or related databases, but adopting one would still require project-specific structures for evidence, gates, and run provenance. Building a small local planner is justified if it keeps those structures preconfigured and uses Zotero keys/DOIs and Overleaf `.bib` workflow instead of competing with them. That is a product-fit judgment, not a finding that a custom application is more effective than those tools.

## Source verification and limits

The register now contains thirteen records, including three peer-reviewed articles and public university, standards-style workflow, and product documentation, as well as template listings. For this update, the current-turn retrieval manifest records successful original-source retrievals for the UNC Writing Center, Zotero PDF Reader, Zotero Collections and Tags, the Kanban Guide, and the PLOS publisher page for Wilson et al. Their downloaded file sizes and SHA-256 values were checked against the manifest. S13 records the publisher capture's retrieval date and hash. The original DOI or official URL is the bibliographic reference; local capture files are evidence copies, not bibliography entries.

The original direct-retrieval pass had access limits: the APA PsycNet pages for Locke and Latham and for Gollwitzer returned HTTP 403; Gollwitzer’s text was obtained from the University of Konstanz repository and is cited by its original DOI, while Locke and Latham were not used because substantive text could not be verified. The candidate University of Minnesota matrix PDF also returned HTTP 403, so the UNC Writing Center’s full-text guidance was used instead. Obsidian’s help page returned a client-rendered shell, and its linked official Markdown content was fetched and captured. An older Overleaf Zotero page returned 404; the current official BibTeX guide directly discusses Zotero import. Browser MCP reads and their scope are recorded separately in the follow-up.

An assignment or proposal is context, and the author's implementation, observations, and private project records belong in methods/results or controlled project evidence. Do not turn private records, local files, or this research note into bibliography entries. Practical writing and product guides are not empirical tests of this dashboard. None of the reviewed sources validates the proposed dashboard workflow or establishes its effect on thesis outcomes. Dates and project decisions not confirmed by the student should remain `PROPOSED` or `OPEN`.

## Bibliography

1. Aeon, B., Faber, A., & Panaccio, A. (2021). “Does time management work? A meta-analysis.” *PLOS ONE, 16*(1), e0245066. [https://doi.org/10.1371/journal.pone.0245066](https://doi.org/10.1371/journal.pone.0245066)
2. Gollwitzer, P. M. (1999). “Implementation intentions: Strong effects of simple plans.” *American Psychologist, 54*(7), 493–503. [https://doi.org/10.1037/0003-066X.54.7.493](https://doi.org/10.1037/0003-066X.54.7.493)
3. Coleman, J., Vacanti, D., Johnson, C., Singh, P., Wester, J., Neverdal, C., Firlit, M., Gilb, T., & Tendon, S. (contributors). (2025). *The Kanban Guide*, v2025.5. [https://kanbanguides.org/the-kanban-guide/](https://kanbanguides.org/the-kanban-guide/)
4. UNC Writing Center. “Literature Reviews.” The Writing Center, University of North Carolina at Chapel Hill. [https://writingcenter.unc.edu/tips-and-tools/literature-reviews/](https://writingcenter.unc.edu/tips-and-tools/literature-reviews/)
5. Zotero Documentation. “Collections and Tags.” [https://www.zotero.org/support/collections_and_tags](https://www.zotero.org/support/collections_and_tags)
6. Obsidian Help. “How Obsidian stores data.” [https://help.obsidian.md/Files+and+folders/How+Obsidian+stores+data](https://help.obsidian.md/Files+and+folders/How+Obsidian+stores+data)
7. Atlassian Support. “Create a board.” Trello documentation. [https://support.atlassian.com/trello/docs/creating-a-new-board/](https://support.atlassian.com/trello/docs/creating-a-new-board/)
8. Notion Help. “Intro to databases in Notion.” [https://www.notion.com/help/intro-to-databases](https://www.notion.com/help/intro-to-databases)
9. Overleaf Documentation. “Bibliography management with bibtex.” [https://www.overleaf.com/learn/latex/Bibliography_management_with_bibtex](https://www.overleaf.com/learn/latex/Bibliography_management_with_bibtex)
10. Zotero Documentation. “Zotero PDF Reader and Note Editor.” [https://www.zotero.org/support/pdf_reader](https://www.zotero.org/support/pdf_reader)
11. Wilson, G., Bryan, J., Cranston, K., Kitzes, J., Nederbragt, L., & Teal, T. K. (2017). “Good enough practices in scientific computing.” *PLOS Computational Biology, 13*(6), e1005510. [https://doi.org/10.1371/journal.pcbi.1005510](https://doi.org/10.1371/journal.pcbi.1005510)
