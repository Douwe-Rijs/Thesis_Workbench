# Interface design

The primary view is a working thesis desk. It opens on the next useful planning
week with research work and reading side by side. The distinctive element is
the calendar: a continuous path from literature search to defence, with gates,
parallel hardware work and the planned February break visible.

Palette: Delft blue `#1767ba`, ink blue `#183b65`, paper `#ffffff`, cool canvas
`#f2f5f9`, evidence violet `#7860a5`, success green `#237965`. Orange is reserved
for unresolved decisions and capacity warnings. There are no ornamental
gradients or stock imagery.

Typography: bundled Open Sans for clear long-form reading and controls.
Headings use the same family with deliberate weight and spacing. Numeric
planning data uses tabular figures. Body text stays below 80 characters where
possible.

Layout: a quiet dark navigation rail, a persistent search and save indicator,
and left-aligned work surfaces. Tables support literature comparison; boards
support workflow state; a weekly calendar supports actual allocation. These
representations share records.

The design review removed generic dashboard KPI cards. Counts appear beside
the work they describe; the desk foregrounds the next action, next gate and
reading queue. Progress is calculated from actual checked tasks, with no
invented completed work.

Keyboard-visible focus, labelled forms, status messages, mobile navigation,
reduced-motion support and editable planning defaults are part of the build.

## Knowledge workspace

The evidence map is the distinctive working surface in this addition.
It uses fixed lanes so records keep their place while the user follows
a relationship. Research questions, publication/run evidence, arguments
and chapters remain on one canvas; optional notes and actions sit below.
A quiet inspector carries the longer text, exact locators and editing
controls.

```text
Questions   Publication/run evidence   Arguments   Chapters   | Inspector
                                      Next actions            | Evidence
Working notes                                                 | Editing
```

The base palette and bundled Open Sans stay consistent with the desk.
Relationship colors have meaning: green `#237965` for support, brick
`#ac5542` for challenge, violet `#7860a5` for context and teal `#267c8c`
for experimental records. Muted ink-blue links describe question and
writing associations. Challenge and context also have distinct dash
patterns, and the inspector names every relationship.

The design review favored stable lanes and readable rectangular records
over a continuously moving force layout. Counts sit beside filters and
lanes; there are no separate KPI cards. Only the selected record's links
are emphasized. Dense lanes fold additional records behind Show more,
while the list gives a complete accessible alternative.

The Obsidian tab uses a file browser beside an actual Markdown preview.
Titles and aliases are readable; names stay tied to stable record IDs.
Export choices sit beside the download action, followed by the concrete
opening and refresh steps. Personal writing stays separate from generated
pages. Mobile puts the record inspector and file preview below their
respective browsers.

## Guided tour and reading flow

The tour highlights the actual controls while the card tells a short
research story: what to do, when it helps and one action to try afterwards.
Three paths cover argument building, evidence-map/Obsidian work and weekly
planning. The dotted progress row encodes the step sequence. One brief card
movement follows user navigation; reduced-motion settings remove it.

The overlay and focused card use ink blue and white from the existing desk.
Cards stay within the visible screen, and their instructions scroll at
shorter heights while controls remain available. The tour leaves the user's
data and prior viewing context in place. Long tables, side lists and editor
bodies have their own purposeful scroll areas; chapter prose and working
notes retain normal page flow.
