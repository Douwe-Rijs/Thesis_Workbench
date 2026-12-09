# Literature search protocol

Write this before you run any search, so the log shows a plan and not what you happened to find. Replace every line in square brackets. Record changes in the change log at the end, with the reason.

Your queries are in `search-queries.json` in this folder. Edit them in the desk: **Run search, Edit queries**.

## 1. Purpose and review question

**Purpose.** [Why are you doing this review? What decision does it support?]

**Review question.** [One question the review answers. Agree it with your supervisor.]

**Objectives.** [Three to four things the review must achieve, for example: map the approaches, compare them on the same facts, test whether the gap is real, describe the relevance of the problem from several perspectives.]

## 2. What your assessment asks

[Copy the criteria from your programme's rubric or guidelines here, and note where this protocol answers each one. Typical points: a documented and repeatable search, sources of different kinds (papers, book chapters, theses, patents, standards), a critical synthesis, relevance from several perspectives, and time kept inside the budget.]

## 3. Eligibility

**Include** a work if: [rules about topic, type and language].

**Exclude** with one reason code:
- X1 Duplicate of a work already screened.
- X2 Off topic: the keywords appear but the work is not about the topic.
- X3 Mentions the topic in passing only.
- X4 No full text after trying library access, the author page and the preprint server.
- X5 Not in a language you can read.
- X6 Superseded by a later version by the same authors.

**Dates.** [Say whether you limit by year, and why. Classic works can enter through citation searching.]

## 4. Information sources

| Source | How | Notes |
|---|---|---|
| arXiv | Run search tab (API) | Newest work first appears here. Preprints are flagged. |
| OpenAlex | Run search tab (API) | Wide coverage. A free key gives a larger daily budget (put it in `.env`). |
| [A multidisciplinary database your library gives you, for example Scopus or Dimensions] | By hand | The first manual step. Use the strings from the Run search tab. Export a CSV and import it. |
| Lens.org | By hand | Free. Also covers patents and citing literature. Strings are on the Run search tab. |
| Google Scholar | By hand | Also the main tool for forward citations. |
| [A subject database for your field] | By hand | |
| [Your university's thesis repository] | By hand | Earlier theses on your topic. |
| [Patent and standards sources, if relevant] | By hand | Decide explicitly and write the decision here, including when you decide they are out of scope. |
| Contents of key venues | By hand | Databases lag behind publication by up to about six months. List your key journals and conferences here and scan the latest issues or proceedings. |
| Supervisors, colleagues, experts | Ask | Record who you asked and what they suggested. |

If you use an AI search tool, use it only to widen the search. Log the exact prompt, date and tool, and screen its results like any other.

**Using AI for screening.** If an AI tool helps screen records, say so here: the tool and date, what it was asked, what it screened (titles only, or abstracts), what it was told to do with doubtful cases, and how you checked its decisions (for example, reading every exclusion). Do not use AI to summarise papers for you. Write your own summaries.

## 5. Search strategy

**Method.** Concept search plus citation searching. Take each concept in your question and list its synonyms and related terms. Combine the synonyms of one concept with OR, and the concepts with AND. [List your concepts here.]

**Citation searching.** Start from a seed set of key papers. Backward: read their reference lists. Forward: look at the papers that cite them. The desk does this from the **Snowball** panel on the Run search tab: it takes every record you marked include, follows references and citing papers in OpenAlex, and ranks the candidates by how many of your papers they are linked to. The result is a new run that you screen like any other. Repeat on new inclusions until a round adds nothing, and record each round.

**Gap stress tests.** Very narrow strings often return zero hits, and zero is not evidence of a gap. Relax one group at a time and log the relaxed query.

## 6. Screening and records

1. **Title, then abstract.** Use the desk's **Screen and relevance** tab. Screen on titles first and exclude only what is clearly in another field. Then open the abstract (the **Abstract** button on each record) for what is left. Mark include, maybe or exclude, with a reason code for exclusions. Excluded papers stay in the library with the status Excluded, so the record is kept. Treat a query with under 50% relevant records as a reason to rewrite its terms, and about 80% as a proper search. Record each rewrite in the change log.
2. **Full text** for include and maybe. Off campus, get it through your library's access (for example a browser extension for subscribed content).
3. **Extraction** for every included work, in the Papers comparison fields. Add the exact section, page or figure. Set the **publication type** and fill the **reliability check** (currency, relevance, authority, accuracy, purpose). A preprint has not been peer reviewed: say whether a published version exists.
4. **Duplicates.** The import step merges by DOI, arXiv id and title. Check near-duplicates such as a preprint and its published version.
5. State if there is only one screener, and re-screen a sample after a week.

## 7. Reporting checklist

PRISMA-S (Rethlefsen and colleagues, Systematic Reviews 2021) lists 16 items for reporting a search: databases, multi-database searching, registries, online resources, citation searching, contacts, other methods, full search strategies, limits, filters, prior strategies, updates, dates, peer review of the strategy, total records and de-duplication. Map each item to a place in your report.

## 8. Time budget, stop rules and quality control

| Day | Work | Hours |
|---|---|---|
| [ ] | [ ] | [ ] |

**Stop rules.** Stop adding queries when two consecutive queries for a topic add no new included work. Stop citation searching when a round adds none. Before you call the search done, run a recall check: take papers you know are relevant, and check how many the search returned. A search that misses known papers is not finished.

**Keeping up to date.** Run **Since the last run** on the Run search tab every one to two weeks. It repeats your queries for records published since that date and leaves out everything already seen, which works like a search alert. Check the contents of your key venues when a conference publishes its proceedings. Also look at who cites your key papers (forward snowballing) from time to time.

**Time split.** A common rule of thumb is about a third of the time on searching, a third on reading and a third on writing. Compare it with your plan.

**Backups.** Keep a copy of your data folder away from your laptop, and record where it is.

**Peer review of the strategy.** Send this protocol to your supervisor before you search. Many university libraries give feedback on a search plan. Record the feedback and what you changed.

**Updates.** Rerun the same queries shortly before you write the report, and report the new records.

## 9. Known limits

[For example: one screener, one language, databases that change daily, and tools that were checked against documentation but not independently validated.]

## 10. Change log

| Date | Change | Reason |
|---|---|---|
| [date] | Version 1 written. | Start of the review. |

## Sources used to design this template

- Rethlefsen, M. L., et al. (2021). PRISMA-S: an extension to the PRISMA Statement for reporting literature searches in systematic reviews. *Systematic Reviews* 10:39.
- Wohlin, C. (2014). Guidelines for snowballing in systematic literature studies and a replication in software engineering. *EASE 2014.*
- Your university library's guide to making a search plan.
