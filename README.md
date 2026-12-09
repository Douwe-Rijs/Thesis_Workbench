# Thesis Workbench

A local desk for planning and running a thesis. It connects your calendar, tasks, papers, reading notes, literature searches, experiments, writing progress and weekly reviews in one place on your own computer. No account, no cloud, no npm install.

It was built for a master's thesis, but nothing in it is specific to one field or university. On first run it asks for your dates and research questions and builds a starter plan that you edit from there.

## Quick start

You need Python 3.10 or newer and a web browser. The app has no other runtime dependency.

```bash
git clone https://github.com/Douwe-Rijs/Thesis_Workbench.git
cd thesis-workbench
./start.sh
```

Open **http://127.0.0.1:8768**. On Windows, double-click `Start Thesis Desk.cmd` instead (it uses the `py` launcher, or WSL).

The first time, the desk shows a short setup page:

1. Your working title and, in a sentence or two, what you want to find out.
2. Three dates: when the literature phase starts, when the thesis starts, and the defence. Optionally a planned break.
3. Hours per normal week, and one to three research questions.

The desk then builds ten stages, nine checkpoints, about two dozen tasks, a proposal outline, a note template set and a literature search workspace, all scaled to your dates. Everything is a proposal. Nothing is marked done or decided for you. If your programme has no separate literature phase, start it a few weeks before the thesis.

Keep the terminal window open while you work. Closing it stops the server. Your work stays on disk.

## Where your data lives

Everything personal is in the `data/` folder, which git ignores:

| Path | What |
|---|---|
| `data/state.json` | Your plan, papers, notes, runs and the proposal text |
| `data/attachments/` | PDFs and files you attach |
| `data/backups/` | The ten latest snapshots, plus pre-restore backups |
| `data/research/` | Your search queries, search protocol and dated search runs |
| `.env` | Optional API keys (git ignores it) |

Because personal files never enter the repository, you can `git pull` to get new versions without conflicts, and you cannot publish your thesis notes by accident. **Do not commit `data/` or `.env`.** To move to another computer, use **Guide and settings, Full backup** and restore it there.

Each person uses their own clone. Do not share one data folder between people.

## What is in it

| View | Use it to |
|---|---|
| **Thesis desk** | See the next actions, the next checkpoint, the week and your research questions |
| **Proposal** | Keep an editable working copy of your proposal, with marks for original, revised and new sections |
| **Run search** | Run literature queries, screen results and measure how relevant each query is (see below) |
| **Timeline** | See stages and checkpoints, shift the plan when dates change |
| **Work** | A board, list and week plan with a limit on active work |
| **Papers** | A library with a comparison table, a search log and imports from Zotero, Scopus and the Run search tab |
| **Synthesis** | Bring several papers together around a claim, with exact locators and roles |
| **Knowledge** | A map of how questions, papers, arguments, runs and chapters connect, with gaps listed |
| **Experiments** | Record configurations, seeds, thresholds and actual outcomes |
| **Notes and writing** | Notes, chapter outline and decisions to resolve |
| **Weekly review** | Throughput, work age, planned versus actual time |

A guided tour (the **Tour** button) walks through three workflows: running a search, building a traceable argument, and planning a week.

## Running the literature search

Open **Run search**.

- **Run** runs your queries on arXiv and OpenAlex from the desk, shows progress, and keeps each run in its own dated folder under `data/research/search-runs/`.
- **Screen and relevance** shows one list and lets you mark each record include, maybe or exclude (with a reason code for exclusions). You can screen one query at a time, filter by title words (a leading minus leaves a word out), year, or records found by two or more queries, sort by citations or year, and exclude all undecided records in the current view after a confirmation. For every query it shows the share of screened records that were relevant, with advice: under 50% means adjust the terms, about 80% is a proper search, and 100% means check that the query is not too narrow.
- **Edit queries** is an editor for your query set: one line per group, alternatives separated by `|`, with a live preview of the Scopus string. Every save keeps a numbered copy of the old file and adds a change log entry.
- For finished runs you can log the counts (one Search log entry per query and database), import the long list as candidate papers with their query as provenance, or download a CSV.
- **Abstract** on a record opens its abstract, from the saved response or asked from OpenAlex once. Screen on titles first, then abstracts.
- **Screening carries over.** After each run, queries whose search string did not change keep the decisions you made in the earlier run. Records an earlier run found but this one did not are kept, and new records stay undecided. **Copy screening from earlier runs** repeats it. The relevance table uses the latest full run of each query, never a mix.
- **One screening list.** Every search, alert and snowball merges into a single list in the Screen tab, so you screen once, not once per run. A decision is kept per paper (in `research/screening-ledger.json` too), applies wherever the paper is found again, and a paper you include stays included. When a query changes, the records only its old version found (and that you did not include) drop out of the list. The Run tab's *Search history* is the dated record of what was run.
- **IEEE Xplore** runs from the desk with `IEEE_API_KEY=...` in `.env` (a key from developer.ieee.org). It returns abstracts. The date limit works by year only.
- **The library holds the papers you include.** **Add included papers to the library** on a run adds only the records you marked include (maybe ones can come in hidden). Search candidates and excluded papers stay stored with their provenance but are hidden unless you pick their stage in Papers. **Sync with screening** makes the library match the screening list, which is the single source of truth, and adds included papers that are missing. It only leaves alone papers you have started on (reading, read, in the draft, or with a file, claim or verified record).
- **Snowball** takes the records you marked include, follows their references and the papers that cite them (OpenAlex), and ranks the candidates by how many of your papers they are linked to. The result is a new run to screen, with a filter for how many of your papers each record is linked to.
- **Since the last run** repeats your queries for records published since a date and leaves out records you have already seen, like a search alert you run by hand.
- **Scopus** can be run from the desk too: put `SCOPUS_API_KEY=...` in the `.env` file (a free key from dev.elsevier.com, used from your university network or VPN). It returns titles, first authors, venue, DOI and citation counts, but no abstracts. Run all three databases together, so screening carries over for the other two. Dimensions, Lens, Google Scholar and IEEE Xplore have no API here. The tab lists their query strings. Run them yourself, export a CSV, and use **Papers, Import search results**.
- In **Papers**, each paper has a **publication type** (preprint, peer reviewed, thesis and so on) and a **reliability check**. **Tidy tags** gives untagged papers the topic of the first query that found them and marks arXiv papers as preprints.

Your queries and protocol start from the templates in `templates/`. Replace the placeholder terms before you run anything. The same code runs from the command line:

```bash
python3 scripts/run_search.py --print-strings       # strings for manual databases
python3 scripts/run_search.py --topics T1 --limit 20
python3 scripts/run_search.py --merge-manual data/research/search-runs/<run folder>
```

**Scopus key (optional).** Create a key at dev.elsevier.com, add `SCOPUS_API_KEY=...` to `.env` (in the project folder or next to your data) and restart the server. The Run search tab then lists Scopus as a database. The key stays on the server and goes in a request header, never into a URL or a run folder.

**OpenAlex key (optional).** Without a key the free daily budget is small and shared. Create a free key in your own OpenAlex account, copy `.env.example` to `.env`, put `OPENALEX_API_KEY=...` in it, and restart the server. The key stays on the server and never reaches the browser or a run folder.

**Opening the long list in a spreadsheet.** The files are CSV, not Excel. They are UTF-8 with a byte-order mark, every field is quoted, and arXiv ids carry an `arXiv:` prefix, so a spreadsheet does not split the author list into extra columns or turn `2411.09020` into a number. If LibreOffice shows `â€“` for a dash, choose **Unicode (UTF-8)** in its import dialog. Screen in the desk, where decisions are saved into the run, rather than editing a downloaded copy.

## Files, citations and portability

- **Zotero:** import exported `.bib` files. The app keeps the original BibTeX and skips DOI and title duplicates. Imports stay unverified until you check them.
- **Overleaf:** export checked references as `.bib`.
- **Notes:** export working notes, synthesis notes, chapter outlines and the proposal as Markdown.
- **Obsidian:** in **Knowledge, Obsidian vault**, preview notes and download a vault ZIP with stable names, aliases and links. It is a one-way export that needs no plugin. Keep your own writing in a `Personal` folder and replace only the `Generated` folder when you refresh.
- **Tables:** export literature and experiment CSVs.
- **Backup:** **Full backup** downloads a ZIP with the plan, notes and attachments. **Restore backup** validates it, asks for confirmation and keeps the previous workspace as a backup. JSON export carries plan records and notes but not PDF bytes.

Uploads are limited to 32 MB per file, 512 MB in total and 1,000 files. The server listens on the loopback interface only and has no sign-in, so do not expose its port to a network.

## Making it fit your field

- **Comparison fields** in the paper form and the literature matrix are named in `app/lib.js` (`extractionLabels`). Rename them for your field. The stored keys stay the same.
- **The starter plan** (stages, checkpoints, tasks, chapters, notes) is generated by `template_builder.py`. Change the shares and task lists there, then run `python3 scripts/make_fixture.py` and the tests.
- **The proposal outline** is `app/proposal-skeleton.json`.
- **Search templates** are `templates/search-queries.json` and `templates/search-protocol.md`. They are copied into `data/research/` the first time the search workspace is used.
- Method notes behind the workflow (Zotero, Obsidian, Kanban, implementation intentions) are in `docs/research/`. They support design choices. They are not evidence that this app improves thesis outcomes.

## For contributors

Layout:

```
app/                 browser interface (plain JavaScript modules, no build step)
server.py            local HTTP API and storage (Python standard library)
template_builder.py  builds the starter plan from the setup answers
search_service.py    background search runs, screening, relevance, query editing
scripts/             run_search.py (CLI search), make_fixture.py, launchers, UI checks
templates/           search query and protocol templates
tests/               unit tests and a neutral sample workspace (tests/fixtures/)
docs/research/       notes on the workflow methods
```

Checks:

```bash
npm run check                 # syntax check of every browser module
python3 -m unittest discover -s tests -v
for t in tests/test_*.mjs; do node $t; done
```

The browser interface checks in `scripts/verify-*.cjs` need Playwright (`npm i playwright`, then set `THESIS_PLAYWRIGHT` and `THESIS_CHROME` if your install is elsewhere) and use the neutral sample workspace. They were adapted when the app became general and have not been run since, so expect to fix selectors. Run them only against a disposable server on port 8771 with a temporary data folder:

```bash
python3 server.py --port 8771 --data-dir /tmp/thesis-workbench-check-data
node scripts/verify-ui.cjs
```

See `BUILD_CONTRACT.md` for the storage API and state shape, and `DESIGN.md` for interface notes.

## Limits

- One person per clone, one editing browser tab at a time. A stale tab cannot overwrite newer edits and can export its unsaved plan.
- The planner suggests dates and estimates. They are not your programme's official milestones.
- Open checks on the evidence map cover metadata and links. They do not judge whether a claim is scientifically correct.
- Search tools were checked against documentation and small runs. Hit counts differ between databases and change daily.

## License

MIT. See `LICENSE`. The bundled Open Sans fonts keep their own license in `app/fonts/LICENSE.txt`.
