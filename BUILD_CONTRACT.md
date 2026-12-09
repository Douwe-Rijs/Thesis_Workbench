# Thesis Workbench build contract

Local thesis workspace that any student can clone and use. Personal records live in the git-ignored
`data/` folder, never in the repository. Planned dates and choices stay visibly proposed or OPEN until the
person confirms them. A supplied assignment or proposal is context, never a bibliography source.

## File ownership

- Interface: `app/`, `package.json`, launchers, README, UI check scripts.
- Storage and API: `server.py`, `template_builder.py`, `search_service.py`.
- Search CLI: `scripts/run_search.py`. Templates: `templates/`.
- Tests: `tests/` (unit tests plus the neutral sample workspace in `tests/fixtures/`).
- Method notes: `docs/research/`.

## Storage API

Use a Python standard-library HTTP service on `127.0.0.1:8768`. The app is served
from `app/`. Runtime data is in `data/`, excluded from version control.

- `GET /api/state`: `{state: <object>, revision: <integer>}`.
  If no saved state exists, return `template_builder.default_state()` (project `setupComplete: false`), revision 0.
- `POST /api/setup`: JSON `{config}` with the setup answers. Builds the starter plan with
  `template_builder.build_state`, saves it as revision 1 and returns `{state, revision}`. Refused with 409 once the
  workspace is set up, and with 400 and a readable message for bad answers.
- `/api/search/*`: search config, runs, screening, relevance and query editing (see `search_service.py`).
- `PUT /api/state`: accepts `{state: <object>, revision: <integer>}` and returns
  `{state: <object>, revision: <integer>}`. Reject stale revision with 409.
  Save atomically and retain rolling snapshots.
- `POST /api/attachments`: raw file body, `X-File-Name` holds an
  `encodeURIComponent`-encoded original filename; response
  `{id, name, size, url, contentType}`.
- `GET /attachments/<id>`: serve the original file, protect paths. PDFs and
  safe image/text formats can display; other formats download.
- `GET /api/backup`: ZIP of saved/current state and all attachments, for a
  portable backup. Download response filename `thesis-workbench-backup.zip`.
- `POST /api/restore`: restore an exported ZIP after validating all entries,
  paths, size limits and state shape; back up existing state before changes.
  Respond `{state, revision}`.
- `GET /api/health`: `{ok: true, version: "1.0", features: [...]}`.
  The launcher checks the Obsidian capability before reusing a service.
- `GET /api/obsidian/preview`: generated-vault manifest and sample Markdown.
- `GET /api/obsidian/export`: portable generated-vault ZIP. These read-only
  endpoints accept `tasks=0|1`, `attachments=0|1` and optional `revision`.
  A supplied revision must match the saved plan or return 409. Preview also
  accepts `note=<exported entity path>`; it selects only from generated
  entries, never arbitrary local paths.

Client saves the complete state with debouncing and explicit saving/saved/error
indicators. A revision conflict preserves client edits and asks the user to
download them before reloading. No silent overwrite.

## State shape

`schemaVersion: 1`, `project: object`, `phases: array`, `milestones: array`,
`tasks: array`, `papers: array`, `notes: array`, `experiments: array`,
`reviews: array`, `sessions: array`, `searches: array`, `decisions: array`,
`chapters: array`. `syntheses: array` is an additive optional collection:
older version-1 exports without it remain valid. IDs are strings. Planning
dates use `YYYY-MM-DD`; the dashboard writes synthesis `updated` in the same
format.

Each synthesis links a claim in the author's words to a research question and
chapter. It may contain `paperSources` with a paper ID, source role
(`supports`, `challenges`, or `context`), exact locator and contribution
summary, plus `experimentIds`. Dangling source IDs remain valid at storage
level so the interface can show a missing-link warning rather than silently
discarding the author's evidence trail. The server preserves unrecognised
fields in synthesis/source records across save and backup/restore.

## Knowledge workspace

The knowledge graph is derived from existing records; it adds no required
state collection. Keys namespace a stable record ID by entity type.
Relationships come from explicit fields and retain publication roles,
locators and contribution summaries. Experiment edges indicate a recorded
connection, not an inferred finding. Missing entities become visible
placeholder nodes. Unclassified source roles keep the connection and its
saved evidence fields.

Quick source edits prepare a complete replacement synthesis before assigning
it to client state. They retain unknown record/source fields and validate
the current source identity. Ready/used arguments retain the existing
evidence-completeness gate; removal returns an incomplete argument to draft.
Question editing preserves existing IDs; creation rejects duplicate IDs.

`obsidian_export.build_vault` returns generated paths, file bytes and a
manifest without writing to disk. The API reads a consistent saved revision
under the existing storage lock. Preview does not read attachment bytes.
Every generated filename is title-independent and safe on Windows; entity
folders and an ID digest prevent ambiguous names. Complete entity records
travel in a separate JSON working snapshot so Obsidian properties remain
flat. User writing and `.obsidian` settings are never export entries.

## Guided tours and scrolling

Tours change client navigation and filter state while open; they do not add
records or change the version-1 plan. The controller is outside the `#app`
render root, so view rerenders preserve its dialog. Starting a tour captures
the current view, UI filters and scroll positions; closing restores them.
The modal traps keyboard focus, supports Escape, and highlights visible
targets with fallbacks for empty source collections. Progress is a small
browser-local preference; blocked storage still allows the current tour.

Known scroll regions get stable, view-scoped keys and keyboard access only
while they overflow. Record inspectors and previews include the selected
record in their key so a different record opens at the top. Long narrative
notes remain in normal page flow. Graph wheel panning is bounded to its
content, allowing page scrolling to continue at the edge. The modal editor
keeps its header and actions visible while the body and source picker scroll.

## Research output

Sources JSON is an array of records with `id`, `title`, `authors`, `year`,
`url`, `doi` where available, `kind`, `verifiedAt`, `summary`, `supports`,
`limits`. Use original publications or authoritative documentation; distinguish
empirical evidence from practical guidance. Compare Zotero, Obsidian, Trello and
Notion fairly using official documentation and explain useful interoperability.
Use Browser MCP for the requested public-source research and verification.
