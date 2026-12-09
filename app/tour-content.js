export const tourTracks = [
  {
    id: 'search',
    title: 'Run and record a literature search',
    description: 'Run the protocol\'s queries, log the counts, import the results as candidate papers, and keep each paper tied to the query that found it.',
    benefit: 'Make the search replicable: every query, date and count is recorded, and every paper can be traced back to how it was found.',
    steps: [
      {
        id: 'search-plan',
        title: 'One route from query to library',
        view: 'searchrun',
        ui: {},
        targets: ['.search-plan', '.page-head'],
        body: 'The route has four parts: run the protocol\'s queries, log the counts, import the long list as candidate papers, and run the manual databases yourself. Each run is dated and keeps its own folder, so you can show exactly what was searched and when.',
        why: 'A review is graded partly on whether the search can be repeated.',
        tryThis: 'Read the four steps, then open the protocol note to see the review question.'
      },
      {
        id: 'search-topics',
        title: 'Choose the topics to search',
        view: 'searchrun',
        ui: {},
        targets: ['.search-topics', '.page-head'],
        body: 'Each topic has at least five phrasings of the same question. Core topics cover your research questions. Others add human lifting, classical identification and context from several perspectives, which the rubric asks for. Start with one topic to see how it behaves.',
        why: 'Several phrasings reduce the chance that one wording hides a relevant paper.',
        tryThis: 'Select only the gap stress tests and read their wording before running anything else.'
      },
      {
        id: 'search-databases',
        title: 'Pick databases and a size',
        view: 'searchrun',
        ui: {},
        targets: ['.search-sources', '.page-head'],
        body: 'arXiv and OpenAlex are searched from here. The limit caps how many records are kept for screening, not the hit count, which is always recorded as the database reports it. An OpenAlex key stays on the server in the .env file and never reaches this page.',
        why: 'The recorded hit count and the screened list are different things and both belong in the report.',
        tryThis: 'Check the estimated time, then run a small topic first.'
      },
      {
        id: 'search-progress',
        title: 'Follow a run and stop it if needed',
        view: 'searchrun',
        ui: {},
        targets: ['.search-progress', '.page-head'],
        body: 'The server runs one search at a time and reports each query as it finishes. You can leave this tab and come back. If you stop a run, the results so far are kept and the run is marked as stopped early.',
        why: 'A failed or partial run still needs an honest record.',
        tryThis: 'Watch the hit counts. A very small count may mean the string is too narrow, not that nothing exists.'
      },
      {
        id: 'search-runs',
        title: 'Log the counts and import the long list',
        view: 'searchrun',
        ui: {},
        targets: ['.search-runs', '.page-head'],
        body: 'Log these searches adds one Search log entry per query and database, with the exact string and the hit count. Import long list adds the de-duplicated records to Papers as unverified candidates. Download the CSV first if you want to mark decisions before importing.',
        why: 'The log and the library stay connected to the same dated run.',
        tryThis: 'Log a finished run, then open the Search log to see the entries.'
      },
      {
        id: 'search-manual',
        title: 'Run Scopus, Scholar and IEEE by hand',
        view: 'searchrun',
        ui: {},
        targets: ['.search-manual', '.page-head'],
        body: 'These databases have no free API, so copy the same strings and run them yourself. Use Log Scopus count to record the hits, export a CSV, and bring it in with Import search results in Papers. The same duplicate check applies.',
        why: 'The same strings in every database make the sources comparable.',
        tryThis: 'Copy one Scopus string, run it, and log its count.'
      },
      {
        id: 'search-screen',
        title: 'Screen the results and read each query\'s relevance',
        view: 'searchrun',
        ui: { searchTab: 'screen' },
        targets: ['.search-relevance', '.page-head'],
        body: 'Mark each record include, maybe or exclude, with a reason code for exclusions. Decisions save into the run\'s long list. For every query the tab shows the share of screened records that were relevant. TU Delft advises adjusting the terms when fewer than half are relevant, and aiming for about 80%.',
        why: 'A query\'s precision tells you which wording to fix, instead of guessing.',
        tryThis: 'Screen at least five records of one query, then see whether its percentage asks for a rewrite.'
      },
      {
        id: 'search-edit',
        title: 'Adjust the queries as you learn',
        view: 'searchrun',
        ui: { searchTab: 'edit' },
        targets: ['.search-edit', '.page-head'],
        body: 'Edit queries lets you add, change or remove queries and topics. Each line is one group, alternatives are separated by a bar, and lines are combined with AND. The preview shows the exact Scopus string. Saving keeps a numbered copy of the old file and adds a line to the change log.',
        why: 'A review that explains why its queries changed is easier to defend than one that silently changed.',
        tryThis: 'Add a phrasing to one topic, check the preview, and save it. Query IDs that already ran stay in your logs, so add a new ID instead of rewriting an old one.'
      },
      {
        id: 'search-provenance',
        title: 'Every paper remembers how it was found',
        view: 'papers',
        ui: { paperMode: 'cards', paperTopic: '', paperStatus: '', paperQuery: '' },
        targets: ['.found-via', '.paper-grid', '.page-head'],
        body: 'Cards show the database and query that found a paper. Open a paper to edit how it was found, for example a citation chase from another paper, a recommendation, or from memory. Papers added from memory stay marked until you have checked them.',
        why: 'A paper without a known route into the review is hard to defend.',
        tryThis: 'Open one seed paper and add the first place you actually find it.'
      },
      {
        id: 'search-log-check',
        title: 'Complete the log after screening',
        view: 'papers',
        ui: { paperMode: 'searches', paperTopic: '', paperStatus: '', paperQuery: '' },
        targets: ['.search-log', '.page-head'],
        body: 'Logged entries start with screened and retained at zero. After screening, edit each entry with the real counts and your exclusion reasons. These numbers feed the flow of records in the report.',
        why: 'Screening counts turn a list of searches into a documented review.',
        tryThis: 'Update the counts for one query you have finished screening.'
      }
    ]
  },
  {
    id: 'argument',
    title: 'Build a traceable thesis argument',
    description: 'Follow a research question from a reproducible search through source comparison to chapter writing.',
    benefit: 'Keep every claim connected to the publications, exact evidence, limits, and next action that shaped it.',
    steps: [
      {
        id: 'question',
        title: 'Start with one research question',
        view: 'synthesis',
        ui: { synthesisRq: '', synthesisId: '' },
        targets: ['.synthesis-questions', '.synthesis-thread-list', '.page-head'],
        body: 'Use the question row to keep a comparison focused. The counts below it show linked papers, arguments, recorded experiment outcomes, and open actions, so you can see which part of the thread needs attention before choosing what to work on next.',
        why: 'A question gives the literature work a clear scope.',
        tryThis: 'Choose the question your next reading session will serve.'
      },
      {
        id: 'search-log',
        title: 'Keep the search reproducible',
        view: 'papers',
        ui: { paperMode: 'searches', paperTopic: '', paperStatus: '', paperQuery: '' },
        targets: ['.search-log', '.filters', '.page-head'],
        body: 'Search log entries hold the database, actual query, date, screening counts, and exclusions. Record the query and screening decisions as you search, so you can explain how each candidate entered your review and repeat the search later.',
        why: 'A search record lets you retrace how candidate papers were found.',
        tryThis: 'After your next database search, note its exact query and date.'
      },
      {
        id: 'screen-metadata',
        title: 'Check a paper before relying on it',
        view: 'papers',
        ui: { paperMode: 'cards', paperTopic: '', paperStatus: '', paperQuery: '' },
        targets: ['.paper-grid', '.filters', '.page-head'],
        body: 'The library separates bibliographic verification from reading progress. Check the authors, year, venue and publication link against the original source. Then update the reading stage as you screen or read the paper, keeping citation checks and scientific evaluation clearly recorded.',
        why: 'A correct citation does not show that you have read or evaluated the paper.',
        tryThis: 'Open one candidate and compare its listed details with the publisher or proceedings page.'
      },
      {
        id: 'extract',
        title: 'Extract facts you can compare',
        view: 'papers',
        ui: { paperMode: 'matrix', paperTopic: '', paperStatus: '', paperQuery: '' },
        targets: ['.matrix-table', '.table-wrap', '.filters', '.page-head'],
        body: 'The comparison matrix puts the same questions beside each paper: what each paper studies, its approach, cost or trade-offs, setting, validation, and limits. Fill rows from the publication and retain a section, page, or figure locator.',
        why: 'Comparable fields make agreements and differences easier to inspect.',
        tryThis: 'Add one located fact from a paper you have read.'
      },
      {
        id: 'open-synthesis',
        title: 'Turn reading into a working claim',
        view: 'synthesis',
        ui: { synthesisRq: '', synthesisId: '' },
        targets: ['.synthesis-thread-list', '.synthesis-layout', '.page-head'],
        body: 'The synthesis view keeps a draft under its research question. Start one when you can state a claim worth testing against evidence. An empty list is ready for your first comparison; the claim, sources and limitations can develop together as you read.',
        why: 'The argument can develop alongside reading instead of waiting for a finished chapter.',
        tryThis: 'Write a provisional claim in your own words before adding supporting sources.'
      },
      {
        id: 'source-roles',
        title: 'Give each source its own role',
        view: 'synthesis',
        ui: { synthesisRq: '', synthesisId: '' },
        targets: ['.synthesis-detail', '.synthesis-layout', '.page-head'],
        body: 'Link each original publication as supporting, challenging, or context. For every link, record the exact passage, page, section, or figure and explain what that source contributes to this particular claim. Add separate links when several sources inform it.',
        why: 'Separate roles and locators preserve the reasoning behind a multi-source argument.',
        tryThis: 'For one source, note its role and a locator you can reopen.'
      },
      {
        id: 'compare-limits',
        title: 'Compare evidence and limits',
        view: 'synthesis',
        ui: { synthesisRq: '', synthesisId: '' },
        targets: ['.synthesis-claim', '.synthesis-section', '.synthesis-detail', '.page-head'],
        body: 'Describe where sources agree, differ, or rely on different assumptions. Separate what a publication reports from your interpretation, state what the evidence cannot support, and name counterevidence or further reading that could change your view.',
        why: 'A synthesis explains relationships between sources instead of listing them one at a time.',
        tryThis: 'Write one point of agreement and one unresolved difference from sources you have read.'
      },
      {
        id: 'planned-and-actual',
        title: 'Keep planned runs separate from outcomes',
        view: 'lab',
        ui: {},
        targets: ['.table-wrap', '.filters', '.page-head'],
        body: 'The experiment notebook can contain planned, running, completed, or failed records. Link a run to an argument when it is relevant, and use its recorded configuration and outcome; a planned run has no result to report.',
        why: 'This keeps your own experimental evidence distinct from published evidence and proposed work.',
        tryThis: 'Review a run record and check whether its status matches what has actually happened.'
      },
      {
        id: 'evidence-checks',
        title: 'Review the evidence trail for omissions',
        view: 'knowledge',
        ui: { knowledgeTab: 'map', knowledgeSelection: null, knowledgeRq: '', knowledgeQuery: '', knowledgeGapsOnly: true, knowledgeFocus: false },
        targets: ['.knowledge-gap-queue', '.knowledge-inspector', '.knowledge-toolbar', '.page-head'],
        body: 'The map connects your question, publications, arguments, runs and chapters. Open checks point to missing metadata, locators, contributions or links. Use these prompts to choose the next record update, then review the scientific reasoning yourself before using a claim in your thesis.',
        why: 'The evidence trail shows which missing link or field is holding up an argument.',
        tryThis: 'Open one check and turn the missing reading, comparison or experiment into a bounded action.'
      },
      {
        id: 'chapter',
        title: 'Place the argument in a chapter',
        view: 'notes',
        ui: { noteMode: 'chapters' },
        targets: ['.chapter-list', '.page-head'],
        body: 'The writing view connects chapter outlines to synthesis notes and their linked evidence. Treat the outline as editable planning material, then shape each section around the argument and evidence you intend to explain; revise it as your argument develops.',
        why: 'Chapter links show where an argument belongs without copying the source trail.',
        tryThis: 'Choose the chapter where one current synthesis would help answer its intended question.'
      },
      {
        id: 'next-action',
        title: 'Give the argument a next action',
        view: 'synthesis',
        ui: { synthesisRq: '', synthesisId: '' },
        targets: ['.synthesis-next', '.synthesis-detail', '.synthesis-layout', '.page-head'],
        body: 'Name the next reading, comparison, analysis, or writing output in the synthesis. When useful, turn it into a Work action with a finish criterion, planned date, and link back to the argument; keep the output small enough to recognize when it is done.',
        why: 'A concrete next step makes an open question workable.',
        tryThis: 'Write one action that would reduce uncertainty in a draft.'
      },
      {
        id: 'writing-vault',
        title: 'Use the vault as a writing reference',
        view: 'knowledge',
        ui: { knowledgeTab: 'obsidian' },
        targets: ['.vault-preview-panel', '.vault-note-preview', '.vault-controls', '.page-head'],
        body: 'Preview the linked Markdown notes before exporting them to Obsidian. Use generated pages to follow questions, publications, arguments, and runs; keep your own prose in Personal and cite the original publications. Changes to generated notes do not update the desk.',
        why: 'The generated pages carry evidence links into a separate writing workspace.',
        tryThis: 'Inspect an argument preview and follow one link back to its source.'
      }
    ]
  },
  {
    id: 'knowledge',
    title: 'Follow and maintain the evidence map',
    description: 'Use the map to inspect recorded links, find incomplete records, and carry connected notes into Obsidian.',
    benefit: 'Trace how questions, publications, arguments, experiments, and chapters relate in your own records.',
    steps: [
      {
        id: 'filter-map',
        title: 'Narrow the map to useful records',
        view: 'knowledge',
        ui: {
          knowledgeTab: 'map',
          knowledgeRq: '',
          knowledgeQuery: '',
          knowledgeSelection: null,
          knowledgeTypes: ['question', 'paper', 'synthesis', 'experiment', 'chapter'],
          knowledgeGapsOnly: false,
          knowledgeFocus: false
        },
        targets: ['.knowledge-toolbar', '#knowledge-question', '.knowledge-type-filters', '.page-head'],
        body: 'Choose a research question, search by title or phrase, and toggle record types to reduce clutter. The map is derived from saved records, so an empty area may simply mean those links have not been recorded yet.',
        why: 'Filtering helps you follow one evidence trail at a time.',
        tryThis: 'Search for a paper title or switch off a record type you do not need.'
      },
      {
        id: 'inspect-record',
        title: 'Inspect a record before following its links',
        view: 'knowledge',
        ui: {
          knowledgeTab: 'map',
          knowledgeRq: '',
          knowledgeQuery: '',
          knowledgeSelection: null,
          knowledgeTypes: ['question', 'paper', 'synthesis', 'experiment', 'chapter'],
          knowledgeGapsOnly: false,
          knowledgeFocus: false
        },
        targets: ['.knowledge-inspector', '.knowledge-layout', '.page-head'],
        body: 'Select a question, paper, argument, experiment, or chapter to see its saved details and connections. The inspector can show exact locators, source roles, contribution notes, and open checks when those fields exist; it also explains what to do when nothing is selected.',
        why: 'The record detail gives context that a line between map nodes cannot show.',
        tryThis: 'Select a record and inspect one connection or open check.'
      },
      {
        id: 'source-relations',
        title: 'Read each connection in context',
        view: 'knowledge',
        ui: {
          knowledgeTab: 'map',
          knowledgeRq: '',
          knowledgeQuery: '',
          knowledgeSelection: null,
          knowledgeTypes: ['question', 'paper', 'synthesis', 'experiment', 'chapter'],
          knowledgeGapsOnly: false,
          knowledgeFocus: false
        },
        targets: ['.knowledge-connections', '.knowledge-connection', '.knowledge-inspector', '.knowledge-layout', '.page-head'],
        body: 'A publication link retains its recorded role, locator, and contribution; an experiment link points to your run record. Select the linked record to inspect it, and keep the saved interpretation attached to its source. A connection records your interpretation rather than an inferred finding.',
        why: 'Connections are most useful when you can inspect what each one means.',
        tryThis: 'Follow one publication link and compare its locator with the library entry.'
      },
      {
        id: 'open-gaps',
        title: 'Use open checks to find omissions',
        view: 'knowledge',
        ui: {
          knowledgeTab: 'map',
          knowledgeRq: '',
          knowledgeQuery: '',
          knowledgeSelection: null,
          knowledgeGapsOnly: true,
          knowledgeFocus: false
        },
        targets: ['.knowledge-gap-queue', '.knowledge-toolbar', '.page-head'],
        body: 'Only gaps filters for incomplete records and links. These prompts help locate missing metadata or evidence fields; they do not evaluate scientific validity. If no checks are open, use the map filters to inspect another part of the trail.',
        why: 'A short gap list can guide the next record review.',
        tryThis: 'Open a listed check and decide whether the source record needs an update.'
      },
      {
        id: 'edit-library-record',
        title: 'Edit the existing source record',
        view: 'knowledge',
        ui: {
          knowledgeTab: 'map',
          knowledgeRq: '',
          knowledgeQuery: '',
          knowledgeSelection: null,
          knowledgeTypes: ['question', 'paper', 'synthesis', 'experiment', 'chapter'],
          knowledgeGapsOnly: false,
          knowledgeFocus: false
        },
        targets: ['.knowledge-inspector', '.knowledge-inspector-body', '.knowledge-layout', '.page-head'],
        body: 'When a paper or run needs correction, open its existing library record from the inspector and update it there. The map reflects that shared record, so edits do not create a separate copy for each connection or argument.',
        why: 'One maintained record keeps details consistent wherever it is linked.',
        tryThis: 'Open a paper record and locate its existing edit control.'
      },
      {
        id: 'planned-run-links',
        title: 'Preserve a run’s real status',
        view: 'lab',
        ui: {},
        targets: ['.table-wrap', '.filters', '.page-head'],
        body: 'A planned run can be linked as planned work. Its status, configuration, and outcome remain on the experiment record; update them only when you have performed the run and recorded what happened. Do not describe a planned connection as evidence of an outcome.',
        why: 'The map can show a research connection without presenting a plan as a result.',
        tryThis: 'Check one linked run’s status and outcome against your lab record.'
      },
      {
        id: 'vault-preview',
        title: 'Preview what Obsidian will receive',
        view: 'knowledge',
        ui: { knowledgeTab: 'obsidian' },
        targets: ['.vault-controls', '.vault-preview-panel', '.vault-note-preview', '.page-head'],
        body: 'The vault preview shows generated notes and their links before export. Choose whether to include Work actions or uploaded working copies based on what you need offline, then review notices and inspect a sample note before downloading.',
        why: 'Previewing helps you choose a useful export without changing desk records.',
        tryThis: 'Inspect a generated paper or argument note and its linked pages.'
      },
      {
        id: 'personal-generated',
        title: 'Keep personal writing safe when refreshing',
        view: 'knowledge',
        ui: { knowledgeTab: 'obsidian' },
        targets: ['.vault-steps', '.vault-controls', '.page-head'],
        body: 'The export flows one way from the desk to Obsidian. Keep your own writing in Personal and preserve the vault’s .obsidian settings. For a refresh, remove or rename the whole old Generated folder, then copy in the new one to remove obsolete exported records.',
        why: 'Personal content stays separate from files regenerated by the desk.',
        tryThis: 'Before a refresh, check that your own prose is outside Generated.'
      }
    ]
  },
  {
    id: 'week',
    title: 'Plan a useful week and review what happened',
    description: 'Set a realistic capacity, choose bounded actions, schedule them, and revise the plan from recorded work.',
    benefit: 'Keep the proposed calendar adjustable while separating intended work from completed work and actual time.',
    steps: [
      {
        id: 'capacity',
        title: 'Set capacity to fit your real week',
        view: 'guide',
        ui: {},
        targets: ['#settings-form', '.settings-panel', '.page-head'],
        body: 'Weekly capacity, active-work limit, and focus duration are editable defaults. Choose values that fit your commitments, then revisit them when the week changes; planned task hours estimate future work and remain separate from actual time logs.',
        why: 'A plan is easier to use when it reflects the time you can give it.',
        tryThis: 'Review the capacity and active limit shown in settings.'
      },
      {
        id: 'proposed-calendar',
        title: 'Treat calendar dates as a plan',
        view: 'timeline',
        ui: {},
        targets: ['.gantt-wrap', '.milestone-list', '.page-head'],
        body: 'The timeline connects stages and checkpoints across your thesis. Dates and gates remain proposed until you confirm them; use Edit dates to adjust the plan and keep evidence requirements visible at each checkpoint as priorities change.',
        why: 'Seeing dependencies and gates together helps you choose work that advances the next deliverable.',
        tryThis: 'Review the next checkpoint and identify what evidence it asks for.'
      },
      {
        id: 'bounded-work',
        title: 'Choose bounded actions and limit active work',
        view: 'work',
        ui: { workMode: 'board' },
        targets: ['.board', '.page-head'],
        body: 'Keep each action small enough to describe a finish condition. Doing and Blocked share the active-work limit; deliberately deferred work can return to Next or Backlog while staying visible in unfinished-work review, so defer it explicitly.',
        why: 'A clear finish condition makes progress easier to judge than a broad task title.',
        tryThis: 'Open one action and check whether its completion criterion names an observable output.'
      },
      {
        id: 'schedule-work',
        title: 'Schedule actions against the week',
        view: 'work',
        ui: { workMode: 'week' },
        targets: ['.week-grid', '.capacity', '.page-head'],
        body: 'Use the Week view to place actions on days and compare planned hours with capacity. Move dates when priorities change; the calendar records intention, while completion and time logs record what happened after the work.',
        why: 'A dated plan makes overload and unscheduled work easier to notice.',
        tryThis: 'Review one day and decide whether its planned load fits your availability.'
      },
      {
        id: 'focus-and-log',
        title: 'Focus on one output and log actual time',
        view: 'desk',
        ui: {},
        targets: ['.focus-panel', '.week-grid', '.page-head'],
        body: 'Choose one unfinished action for a focus block. The timer is optional; log the actual duration and output when the work is done, and keep that record separate from the task’s planned hours and estimates.',
        why: 'Actual sessions help you revise future plans from your own record.',
        tryThis: 'Choose a task and name the output you want from the next work block.'
      },
      {
        id: 'review-records',
        title: 'Review output, blockers, and work age',
        view: 'reviews',
        ui: {},
        targets: ['.review-layout', '.review-guide', '.page-head'],
        body: 'Weekly review brings together completed actions, logged sessions, unfinished work, recent throughput, and measured cycle times. Use the numbers as descriptions of your records, then write what changed, what blocked progress, and what you will do next.',
        why: 'A review turns the week’s record into an updated plan.',
        tryThis: 'Identify the oldest started item and decide whether to unblock or defer it.'
      },
      {
        id: 'gate-review',
        title: 'Check the next gate before scheduling',
        view: 'reviews',
        ui: {},
        targets: ['.review-guide', '.review-layout', '.page-head'],
        body: 'Before choosing next week’s outputs, check the next timeline gate and its evidence criteria. Keep a scheduled experiment, review, or deliverable marked as planned until you have recorded the actual work and supporting evidence for it.',
        why: 'The next action should prepare a gate without implying that it has passed.',
        tryThis: 'Compare one planned action with the next checkpoint’s stated evidence.'
      },
      {
        id: 'backup',
        title: 'Keep a portable backup of your workspace',
        view: 'guide',
        ui: {},
        targets: ['.backup-panel', '.settings-panel', '.page-head'],
        body: 'The full backup includes the plan, notes, and uploaded files. Make one before moving the workspace or restoring another copy, and keep it somewhere separate from the working project so both copies are available if you need to recover your records.',
        why: 'A portable copy protects the records and attachments together.',
        tryThis: 'Locate the Full backup control and choose a place for a backup when you are ready.'
      }
    ]
  }
];

export function getTourTrack(id) {
  return tourTracks.find(track => track.id === id);
}
