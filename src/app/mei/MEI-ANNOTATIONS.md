# MEI annotations and schema catalogs in Monodi-Zero

State: 2026-12-15 (section 3 extended with generic conditions, value templates, actions, the rule builder, "What is written?" and rules with a scope stored in the document, Phases 1 to 5 of the plan to make rules apply to any field of the place being tested; the rest of this document: state 2026-11-05). Baseline: commit `50b6aa1c` of `main` in the monorepo `monodi-platform` and the branch `feat/mei-review-workflow`, app `apps/monodi`; section 3 on the branch `feat/mei-rules-generic-conditions` (phase 1: commit `35423dad`).

**What it is for.** MEI (Music Encoding Initiative, an XML standard for music) has many more attributes than the Monodi data model has fields. This document describes how a person adds MEI attributes to notes, neumes and syllables, either by hand in the editor or automatically by rules, and how those attributes are checked against an MEI schema.

**Who it is for.** People who edit chants and want richer MEI; people who maintain the MEI export; developers who continue the work.

**Where to start.**

| I want to … | Go to |
|---|---|
| set an attribute on one note, neume or syllable | editor: right-click a note → *MEI attributes* (section 2) |
| set an attribute everywhere a condition holds | Settings → MEI Mapping → Annotations → *Rules* (section 3) |
| set an attribute on all notes like this one in a syllable, a line or the document, without leaving the editor | editor: right-click a note → *MEI attributes* → *Apply to* (section 3, "Rules with a scope") |
| check a transcription: which notes carry an attribute or a flag, which lack one | editor: sidebar tab *MEI* → *Overview* (section 2, "Reviewing a whole document") |
| see everything the export writes on a note, neume or syllable, and which setting it comes from | Settings → MEI Mapping → *What is written?* (section 3, "What is written?") |
| make a flag (for example V for virga) write an MEI attribute | Settings → MEI Mapping → Annotations → *Flags* (section 2, "Flags and MEI attributes") |
| choose or load an MEI schema, allow my own attributes | Settings → MEI Mapping → *Schema* (section 4) |
| understand how the pieces fit | section 1 |
| change the code | section 6 |

**The MEI Mapping page.** It has three areas: *Export format* (sections *Structure*, *Levels* (which element each level of the music becomes; state 2026-11-05, see `MEI-EXPORT-STRUCTURE.md`), *Elements*, *Header* with the publication data), *Annotations* (*Flags*, *Patterns*, *Rules*) and *Schema*. The profile (select, "…" menu for new, duplicate, rename, import, export, reset, delete) and the *Result* preview are in the top row; the checks are one line that opens to the list of problems.

**Flat, sharp and natural.** A Monodi note of type Flat, Sharp or Natural is not a note of the melody. The export writes it as `<accid accid="f|s|n" ploc="…" oloc="…"/>` in the syllable, between the neumes, in the default and in the schema-conformant structure (profile option `accidentals`, switch *Flat, sharp and natural as &lt;accid&gt;* in Export format → Structure; the element name and its attributes are set in Export format → Levels → Accidental, state 2026-11-05). Switched off, it is written as a note `<nc>` with pitch, as in Monodi-Zero 0.9.1. Attributes set by hand on the accidental's note are written to its `accid`; the right-click menu, the dialog and the MEI tab of the sidebar then speak of the `accid` (and show no neume), and the tab lists its generated `accid`, `ploc` and `oloc`.

**The start page of the settings (state 2026-12-15).** Settings → MEI Mapping opens a list, not a tab bar. Each row is one section with what it is set to (the real element names, flags, rules), an arrow example when it is empty, and an *Open* button; a click on the row opens it. Rows are grouped as *File structure* (Structure, Element names, Note attributes, File header), *Extra MEI on notes* (Flags, Neume shapes, Rules) and *Checks* (Schema). An open section shows a breadcrumb *← MEI export › Section* with the way back; there are no other tab bars. The line *Preset* switches to the built-in profile of a preset (`MEI_PRESETS`); it overwrites nothing, the profile that was active stays in the profile list. The header shows *N of 5 changed from the default*: a row with a default (Structure, Element names, Note attributes, File header, Schema) is *changed* when its fields differ from the baseline, which is the preset of a built-in profile (`presetId`) and `defaultMeiProfile()` for every other one; a field that is left unset counts as its documented default. *Reset* on a row (two clicks) and *Reset to default* in the open section put only that row's fields back; flags, neume shapes and rules are additions of the project, have no default and are never reset. *Preview a note* opens *What is written?* (below), which is a view and no setting. Logic: `packages/core/src/mei/start-rows.ts` (`startRows`, `rowChanged`, `resetRow`, test `start-rows.test.ts`); screen: `mei/mei-start-panel.component.*`; the sections themselves are unchanged (state 2026-12-15). Checked by the click counts in `scripts/mei-settings-start-e2e.mjs`: open a section and return is 2 clicks, change the header level and see *1 of 5 changed* is 3 clicks (limit 4), reset a row is 2 clicks, switch the preset is 1.

**Templates (state 2026-12-15).** *New rule* opens a short gallery before the builder: (1) set an attribute on every note with a pitch (`pitch G4 → tilt="s"`), (2) set an attribute on a neume shape, (3) write notes of a type under another element name, (4) leave out notes of a type, (5) set a label from the syllable text, and *Empty rule* for the full builder. A template asks for at most three values, each starting with its own example, and makes an ordinary rule (`MeiAnnotationRule`); the export knows nothing about templates, so what is written depends on the rule only. *Neume shapes* lists the common shapes as one-click buttons (Clivis `[*d]`, Podatus `[*u]`, Torculus `[*ud]`, Porrectus `[*du]`, Scandicus `[*uu]`), each a pattern rule with `@type` on the neume; a shape that has a rule is not offered again. *Flags* already offered the standard neume forms of MEI as `+ virga` buttons. The data and the builders are in `packages/core/src/mei/templates.ts` (test `templates.test.ts`); the gallery is in `mei/mei-rules-panel.component.*`, the shape buttons in the mapping editor. Checked by `scripts/mei-settings-start-e2e.mjs`: a rule from a template is 4 clicks and no typing (limit 5 clicks and one typed value), a standard flag 2 clicks (limit 3), a common shape 2 clicks.

## 1. Terms and precedence

| Term | Meaning |
|---|---|
| **annotation** | An MEI attribute on `nc`, `neume` or `syllable` that the entity mapping does not write. |
| **nc** | *Neume component*: one note of a neume (a Monodi `Note`). |
| **entity mapping** | The profile's table "Monodi concept → MEI element and attributes" (Settings → MEI Mapping → *Elements*). Unchanged by this feature. |
| **pattern code** | The short code of a neume's shape: `*` first note, `u` up, `d` down, `e` equal, `[ ]` a ligature (for example `[*ud]`). |
| **schema catalog** | A compact JSON description of which attributes and child elements each MEI element allows, built from a RelaxNG schema (section 4). |

Attributes reach an element in this order; a later source overrides an earlier one for the same attribute name:

1. entity mapping (and `con="g"` after a gap between groups of a neume);
2. note flags (`meiTag`, `mei` of a flag);
3. pattern rules (*Patterns* tab, "transcription equivalents");
4. annotation rules of the profile (*Rules* tab), in list order;
5. annotation rules stored in the document (made in the dialog with a scope, section 3), in list order;
6. attributes set by hand in the editor.

`xml:id` is written by the export and can never be set by an annotation.

## 2. By hand in the editor

Right-click a note → **MEI attributes** → *On this note (nc)*, *On its neume*, or *On its syllable*. The dialog offers the attributes the active schema allows for that element (name search, description, value suggestions) and checks each value. An attribute the schema does not know can still be added: it is a warning, or an error when *Strict* is on (section 4). The syllable context menu has the same entry for the syllable.

**The simple form of the dialog (state 2026-12-15).** The dialog opens with three things only: the *shapes* of a note (tilt, curve, stroke length, connection, angled, hooked, ligated, as drawings), the *flags* of the note, and *Apply to* (buttons *This note*, *In this syllable*, *In this line*, *In this document*, see section 3). Everything else is behind the closed section *More attributes and options*: the schema line, the attribute rows, the attribute picker and favourites, the attributes the export generates, the name of a rule, the rules stored in the document and the attributes set by rules. The section opens by itself when it holds something that is set: an attribute that no shape shows, or a rule stored in the document; and when the simple form would be empty (a neume or a syllable has no shapes and no flags). Opening a note that has only shape attributes keeps it closed. Checked by the click counts in `scripts/mei-document-rules-e2e.mjs`: a shape on one note is 2 clicks after the dialog is open (limit 3); a rule for all notes with this pitch in this line is 4 clicks (limit 5).

Storage: `Note.meiAttrs` (on `nc`), `Note.meiNeumeAttrs` (on the `neume`; held by the neume's first note, because the editor splits and joins ligature groups), `Syllable.meiAttrs` (see `types/model.ts`). The fields are optional; files without them are unchanged. They travel through the Monodi JSON export and import like the other note fields.

**Choosing the attribute.** The dialog and the rules panel share one picker (`mei-attr-picker`): typing searches the attribute names and their descriptions (all words must occur; a name match ranks first), *Browse* lists every attribute the schema allows on the element, and the chips narrow the list to attributes with fixed values, numbers or text. Each entry shows its value type, the first allowed values and the description. A name that is not in the list can be added as a custom attribute.

**MEI tab of the document sidebar.** The sidebar tab *MEI* shows what the export writes, and where each attribute comes from. It has two views, *Note* and *Overview*, and a legend of the four **sources** of an attribute, each with one colour that the tab and the staff share (`MEI_SOURCE_COLOR` in `mei/mei-view-prefs.ts`, CSS variables `--mei-hand`, `--mei-flag`, `--mei-rule`, `--mei-mapping` in `src/styles.css`):

| Source | Colour | Meaning |
|---|---|---|
| *by hand* | blue | set in the editor (dialog, Note view) |
| *flag* | violet | written by a note flag the note carries (`mei` and `meiTag` of the flag) |
| *rule* | teal | written by an annotation rule of the profile (section 3) |
| *from data* | grey | generated by the entity mapping from the Monodi data: `con="g"` after a gap, the stem of an ascending head, … (pitch and octave are not listed) |

**Note view.** With a note selected, the view lists what the export writes on the note (`<nc>`, or `<accid>` for a flat, sharp or natural), on its neume and on its syllable (`mei/mei-selection.ts`). Each row carries a tag with its source (*hand*, *flag V*, *rule*, *data*), a magnifier that highlights every place with the same value in the staff (see "Reviewing a whole document"), and, for a row set by hand, a × that removes it. The flags of the project are buttons above the rows: a click sets or clears the flag on the note, and the rows the flag writes appear or disappear with it. A row set by hand that a flag writes exactly (the flag writes that one attribute and no element name) offers "The flag V (Virga) writes the same. Use the flag instead." The *Edit* button opens the dialog. Every change is one undo step. The lock switch shows or hides the rows from the data; the dot switch shows or hides the marks in the staff.

**Reviewing a whole document.** The *Overview* lists every attribute the export writes in the document, grouped by element (notes, accidentals, neumes, syllables), with every value, how many places carry it and from which sources (`mei/mei-review.ts`, which exports the whole document with the active profile and reads the result, so the Overview never differs from the export). Above the attributes, the *Flags* section lists each flag of the project with what it writes and how many notes carry it. A search field narrows the list (attribute name, value, flag name); chips switch the sources on and off (*from data* is off at first, so that the list starts with the decisions of the editor).

A click on a value, a flag, or the link *without: n* of an attribute (the elements of that kind that lack it) **highlights** those places in the staff: every place light orange, the place stepped to dark orange. The lens bar on top of the tab names what is highlighted, counts the places (`3 / 41`), steps through them with ‹ › or with F3 and Shift+F3 (the editor scrolls to the note and selects it), lists them (each entry jumps to its place), and ✕ ends the highlighting. When the highlighted value is set by hand at some places, the bar offers two **bulk actions**, each one undo step: *Remove* (removes the value set by hand at every highlighted place) and, when a flag writes exactly that value, *Use flag V Virga* (removes the hand-set value and sets the flag instead; the export writes the same, and the note then carries the flag's marker, digit key and rules). A typical check: click `tilt` → `s` to see every virga stem, step through them with F3, and replace the hand-set ones by the flag V in one step.

**Marks in the staff.** The marks show the attributes as drawings on the note head where they change the shape of a neume component (`mei/mei-attribute-glyphs.ts`, state 2026-11-05). The model is Verovio, the engraver of MEI neumes: Verovio swaps its square chant glyph for a few attributes (`src/calcligatureorneumeposfunctor.cpp` in rism-digital/verovio), and the staff adds the same change to Monodi's oval head, which itself stays as it is. `tilt="s"` is a short stem down at the right (Verovio: virga), `tilt="n"` a short stem up at the right (as Monodi's ascending head; Verovio draws a reversed virga), `tilt="se"` a thin lozenge around the head (Verovio: punctum inclinatum), `curve` a small tail at the right that bends down (`c`, auctum descendens) or up (`a`, auctum ascendens), and two `ligated` components in a row, or a component with `con="e"` and the one before it, are joined by an oblique band from head to head (Verovio: oblique ligature) inside one neume. Verovio draws nothing for the other attributes; they get small marks of their own: the other tilts a short tick outside the head in that direction, `rellen` a bar below the head (long or short), `con="g"` two short bars and `con="l"` a small loop at the left, `angled` a small angle above, `hooked` a hook at the right. An attribute the note head shows already gets no drawing (`tilt="n"` on an ascending head, `tilt="s"` on a descending head). Every other attribute (`name`, `lig`, …) has no shape and is marked with a filled dot on the note or on its neume; an open ring on the first note of a syllable marks attributes of the syllable. A note whose attributes all have a shape gets no dot. Drawings and dots take the colour of their source (blue by hand, violet from a flag, teal from a rule); the tooltip names the source. The read-only staff grows downwards when a drawing reaches below the lowest note. The dialog has a *Shape of the note* section: each button shows the drawing on a note head; click it to set the attribute, click it again to remove it. The choices of the tab are kept per browser (`mei/mei-view-prefs.ts`) and never change the export; a view stored as *All annotated* (the list the Overview replaced on 2026-11-05) opens as the Overview.

**Limit.** When the note text is edited, the editor rebuilds the notes from the code and carries the uuid and the annotations over **by position** (`copyUuids`). Inserting a note before an annotated one therefore shifts the annotation by one position. The same holds for comments, which are also anchored by uuid.

**Flags and MEI attributes.** A note flag (for example *Virga*, key V) is the Monodi side of an MEI neume form: the editor shows its marker, and the export writes what the flag stands for. The path from flag to MEI is the same everywhere:

1. **Define** the flag in Settings → MEI Mapping → Annotations → *Flags*. Each flag has an **MEI form**, chosen from the values the schema lists for `@type` of a note (virga, punctum, apostropha, …); the card shows what the export writes (`<nc type="virga"/>`) and the schema check reports an unknown form or attribute. A flag whose name is an MEI form (Virga, Punctum) is connected when it is created, and the *+ virga*, *+ punctum* buttons add the standard forms with the connection made. Further attributes (for example `tilt="s"`) and a different element are under *More MEI attributes and element*; `@type` and the element `virga` differ: MEI has no `<virga>` element, so the element field is meant for elements the schema knows.
2. **Set** it on notes: digit key or right-click menu in the editor, letter in the note's brackets (`g[V]`), the pattern tool, the flag buttons of the Note view, or the flag section of the dialog *MEI attributes*.
3. **See** what it writes: the Note view tags the rows *flag V*, the Overview lists the flag with what it writes and its notes, and the staff draws its attributes in violet.
4. **Replace** values set by hand by the flag where they mean the same: per row in the Note view or in the dialog, or for every place at once from the lens bar (see "Reviewing a whole document").

A value set by hand wins over the flag for the same attribute (section 1); the Note view then shows the hand-set row, and the flag's row no longer appears.

## 3. Rules

A rule has conditions and attributes to set. All conditions that are filled in must hold.

| Condition | Meaning |
|---|---|
| neume pattern, whole or inside | pattern code of the neume, same syntax as the pattern tool (`*u`, `[*ud]`, `*??`, `ud`) |
| notes of the pattern | all, the first, the last, or the n-th note of the match |
| syllable text | JavaScript regular expression, case-insensitive |
| pitch | regular expression tested on letter and octave, for example `^[CD]4$` |
| note type, liquescent, note flag | the note's type (Oriscus, Quilisma, …), liquescent state, or a flag it carries |
| manuscript siglum | the rule applies to that manuscript only (the export is given the siglum) |

**Generic conditions (state 2026-12-15).** Besides the conditions above, a rule can carry any number of conditions of the form *field, operator, value* (`conditions` of `MeiAnnotationRule`; type `FieldCondition` in `packages/core/src/mei/rule-fields.ts`, which is authoritative for the list of fields). They are tested at every note of a neume of a syllable, so a condition can look at the note and at every level above it. All conditions of a rule, the fixed ones and the generic ones, must hold. A rule stored before 2026-12-15 has no generic conditions and writes exactly what it wrote before (checked in `packages/core/src/mei/annotations.test.ts` against a copy of the earlier engine).

| Level | Fields | Meaning |
|---|---|---|
| source | `source.siglum`, `document.type` | manuscript siglum the export is given; document type (for example `Level1`) |
| form part | `formteil.index`, `formteil.uuid`, `formteil.data.<name>` | position in the document (from 1); a data field of the form part, for example `formteil.data.signatur` |
| line | `line.index`, `line.uuid`, `line.voices`, `line.notation` | position in the document (from 1); number of voices; `diastematic` or `adiastematic` |
| syllable | `syllable.text`, `.type`, `.uuid`, `.index`, `.indexInLine`, `.neumes`, `.notes`, `syllable.mei.<name>` | text; type (`Normal`, `WithoutNotes`, …); positions (from 1); counts; an MEI attribute set by hand on the syllable |
| neume | `neume.index`, `.voice`, `.pattern`, `.notes`, `.groups`, `neume.mei.<name>` | position in the syllable over all voices (from 1); voice (1 = main melody); pattern code of the whole neume; counts; an attribute set by hand on the neume |
| note | `note.pitch`, `.letter`, `.pname`, `.oct`, `.type`, `.liquescent`, `.flags`, `.index`, `.group`, `.indexInGroup`, `.uuid`, `note.mei.<name>` | `G4`; `G`; `g`; octave; note type; liquescent; flag keys; positions in the neume and in the group (from 1); an attribute set by hand on the note |

Operators: *is*, *is not*, *is one of* (comma-separated list), *contains* (text, case-insensitive; for a list: has the key), *matches* (JavaScript regular expression, case-insensitive), *is less than*, *is at most*, *is greater than*, *is at least* (numbers), *has a value*, *has no value*. A field of a level that does not apply at the place (a note field in a syllable without notes) has no value: *has no value* holds there, every other operator does not. A condition with an unknown field, an operator that does not suit the field, a missing value or an invalid regular expression makes the rule skipped at export and is shown on the rule with the reason (`ruleProblem`).

A syllable without notes (a lost passage, type `WithoutNotes`) has no neume to test. A rule whose target is the syllable and whose conditions look at no note and no neume (for example `syllable.type is WithoutNotes`) still holds there.

**Value templates (state 2026-12-15).** A value may contain placeholders in braces that read a field at the place of the match: `{syllable.text}`, `{neume.index}`, `{note.pname}{note.oct}`. After the field, functions can follow: `{syllable.text|slug}` (lower case, letters and digits only, other runs become `-`), `lower`, `upper`, `trim`, `pad:N` (zeros up to N digits: `{syllable.index|pad:3}` gives `007`); several can be chained. The older placeholders keep working as aliases: `{pname}` = `{note.pname}`, `{oct}` = `{note.oct}`, `{syllable}` = `{syllable.text}`, `{index}` = `{note.index}`. A placeholder of a level that does not apply gives an empty string. Text in braces that is not a field stays as written; a placeholder that starts with a level name but is not a field (`{syllable.txt}`) or names a function that does not exist is a mistake: the rule is skipped at export and shown with the reason.

**Actions: element name and write mode (state 2026-12-15).** Besides setting attributes (`set`), a rule can carry `actions` (type `RuleAction` in `packages/core/src/mei/mapping.model.ts`) that change how the targeted element itself is written. A rule may have actions and no attributes.

| Action | Meaning | Targets |
|---|---|---|
| `element` (name) | writes the element under another name, for example `<nc>` as `<punctum>`. The name may contain placeholders (`group-{neume.index}`). It must be an XML name without a prefix; a name that a template fills with something else is not applied. It overrides the element name of the entity mapping and of a note flag (`meiTag`). | note (`nc`), neume, syllable |
| `mode` `never` | the element is left out. A neume or syllable that is not written passes its content to the element around it (as the settings *Levels* → neume or syllable *not written* do for the whole document); a note that is not written is missing from the MEI. | note, neume, syllable |
| `mode` `always` | the element is written, also where the body structure (tab *Levels*) says otherwise. | note, neume, syllable |
| `mode` `several` | a neume is written only when it has several notes (a neume of one note is replaced by the note). | neume |

An action that does not suit the target (`several` on a note or syllable, an empty or malformed name) makes the rule skipped at export, with the reason shown in the rule's problem list. A flat, sharp or natural written as `<accid>` is not renamed and not left out by a rule; its attributes are set as before. The element name of a rule is checked against the active schema (an unknown element is a warning, an error under *Strict*) and the attributes of the rule are checked against the renamed element.

**Conflicts.** Rules run in list order. For the same element, a later rule overrides an earlier one per kind of action: the element name of the last rule that sets one, the mode of the last rule that sets one, and per attribute name the last value; a value set by hand still wins for attributes. A rule that sets only an element name does not undo the mode of an earlier rule.

**The rule builder (state 2026-12-15).** Settings → MEI Mapping → Annotations → *Rules* edits a rule as one sentence, for example `For the neume of every note where syllable text matches "^ky" and pitch is "G4": set @tilt = "s"; write it as <punctum>.` (`describeRule` in `mei/mei-rule-builder.ts`). The sentence is shown above the editor and, for a rule that is not open, under its name in the list. The editor has two parts:

1. **Where.** The two fixed conditions that have their own form stay as inputs: the pattern of the neume (with whole or inside, which notes of the pattern, and "compare steps only") and the syllable text. Every other condition is a row *field, operator, value*: the field is chosen from a menu grouped by level (hover for what it holds), the operator list shows only operators that suit the field, and a field with fixed values (note type, syllable type, line notation) offers them as suggestions, as buttons for *is one of*, or, for note flags, the flags of the project. The buttons *+ Pitch*, *+ Note type*, *+ Note flag*, *+ Liquescent*, *+ Syllable type*, *+ Line*, *+ Voice* and *+ Any field…* add a row to complete. Each row shows its problem (an unknown field, a missing value, an invalid regular expression) under it. A rule stored before 2026-12-15 holds its note type, pitch, liquescent and flag conditions as fixed fields; when the rule is opened they move into this list (`withGenericConditions`), and the rule writes exactly what it wrote before (tested). The syllable text stays a fixed field because it also decides whether a syllable without notes can match.
2. **Then.** The receiving element (note, neume or syllable), the attributes to set (with the attribute picker and schema check, as before), the element name (*Write the element as*) and the write mode (*as the export settings say*, *always*, *only when it has several notes*, *never*; only the modes that suit the receiving element are listed). A *Fields and placeholders* section lists every field with what it holds and the functions of a placeholder.

Below, *Matches n places in the preview document* counts the places and lists up to eight examples (syllable text and pitches); the list on the left shows the count of each rule. The preview document is the document the settings page was opened with, or a sample. The places are not highlighted in the staff here: the staff of the editor is not part of the settings page (open, state 2026-12-15; the highlighting of section 2 works for values of the MEI tab, not for rules).

**"What is written?" (state 2026-12-15).** Settings → MEI Mapping → *What is written?* lists, for the note (`nc`), the neume or the syllable, every effect of the profile on that element, in the order the export applies them (logic: `effectsOf` in `packages/core/src/mei/effects.ts`; view: `mei/mei-written-panel.component.*`). Rows are grouped by what they change: the element name, whether the element is written, and each attribute. A row shows its source (colour dot: export settings, note flag, pattern rule, rule), where it comes from (for example `Note (nc) in Elements`, `Flag V (Virga)`, `Rule "tilt of virga"`), what is written (fixed text, a template, or a data field in angle quotes such as `‹pitch name›`) and when it applies. Where several rows write the same attribute, element name or mode, a later row overrides an earlier one: a row that a later row hides at every element is struck through with the name of that row; a row that only conditional later rows may override says "may be overridden by …". A rule that is switched off or cannot run (section 3) stays in the list, marked, and overrides nothing. A click on a row opens where it is edited (the element in Elements, the Levels tab, the flag, the pattern, or the rule, which opens selected). The list is read-only and does not change what the export writes. Not listed: the attributes of the other entities (oriscus, quilisma, strophicus, liquescent in Elements), the attributes written for accidentals, the header, and attributes set by hand, which override every row (a note under the list says so). Open, state 2026-12-15: a view of one chosen note, which would apply the conditions of the rows to it; the Note view of the MEI tab shows that for a selected note.

Rules are evaluated once per document by `buildAnnotationIndex` (`packages/core/src/mei/annotations.ts`) and merged by the emitter. They work in the headless export (`scripts/export-mei-batch.mjs`) because they are part of the profile.

**Rules with a scope, stored in the document (state 2026-12-15).** The dialog *MEI attributes* (section 2) has the choice *Apply to* (four buttons): *This note* (default: the attributes are set by hand, as before) or *In this syllable / this line / this document*, with *that are* (shown next to the buttons while a wider place is chosen) any note, a note with the same pitch, or a note of the same type. A neume offers *any neume* and *a neume with the same pattern*; a syllable offers the line and the document as scope and *any syllable* or *a syllable with the same text*. With a wider scope the shapes and the rows in *More* are the attributes of a new rule (values may use the placeholders above); the dialog shows the rule as a sentence and counts the elements it reaches in the open document; *Apply* stores the rule and leaves the attributes of the note as they are. A name is made from what the rule does (`Set @tilt on a note with pitch G4 in this line`) and can be changed in *More*. No flags are set in this mode, and no rule is offered for an accidental (`accid`).

- **What is stored.** An ordinary annotation rule (`MeiAnnotationRule`) in `RootContainer.meiRules` of the document (type in `types/model.ts` and, as a structural copy, `packages/core/src/document/model.ts`). The place is a condition: `syllable.uuid is <id>` for a syllable, `line.uuid is <id>` for a line, none for the document; "like this one" is a second condition (`note.pitch`, `note.type`, `neume.pattern`, `syllable.text`). The rule travels with the document (Monodi JSON, undo history, autosave) like `meiAttrs`. Rules of one document are not shared with other documents; a rule that should apply everywhere belongs in the profile (Settings → *Rules*).
- **Order.** `rulesOfDocument` (`packages/core/src/mei/annotations.ts`) puts the rules of the profile first and the rules of the document after them, so a rule of the document wins over a rule of the profile; attributes set by hand win over both. `buildAnnotationIndex` does this for every reader: the export button, the headless export (`scripts/export-mei-batch.mjs` reads the whole document JSON and calls the same `emitMei`), the MEI tab of the sidebar, the Overview and the marks in the staff.
- **Managing them.** The dialog lists the rules stored in the document under *Rules stored in this document*; there each can be switched off or deleted (applied with *Apply*). The settings page has no open document, so its tabs *Rules* and *What is written?* list the rules of the profile only. A rule of the document is not checked against the schema by the checks of the settings page; the dialog shows a rule that cannot run (for example a placeholder that names no field) with the reason, and the export skips it.
- **Limits.** The scope is an id: a rule for a syllable or a line stops reaching it when the syllable or the line is deleted, and a split or join of a line gives the parts new ids (open, state 2026-12-15, a rule for "the third syllable of every line" is a rule of the profile with the field `syllable.indexInLine`).
- **Code.** `packages/core/src/mei/scoped-rule.ts` (`scopeSubject`, `scopesOf`, `likeOptions`, `scopedRule`), `mei/mei-annotation-dialog.component.*` (the choice and the list), `notes/notes.component.ts` (`openMeiAttributes` stores the result), `mei/mei-annotation-context.ts` (the open document), `document/document.component.ts` (sets it).

## 4. Schemas

The editor never evaluates a RelaxNG schema at edit time. It reads a **schema catalog** (`packages/core/src/mei/schema-catalog.ts`), produced from a RelaxNG file by `schema/rng-to-catalog.ts`. The parser follows attribute classes (`att.*`), content models (`model.*`) and data types, including unions such as `oct` (an integer 0–9 or the word `unknown`).

| Catalog | Origin |
|---|---|
| `mei-5.0-all` | bundled: `src/assets/mei/mei-5.0-all.catalog.json`, built from `src/app/mei/mei-all.rng` |
| `mei-5.0-neumes-view` | derived at load time: the neume elements, the score structure around them and the editorial elements of `mei-5.0-all`. An approximation of the MEI neume customization, not the customization itself. |
| any other | loaded by a person: a `.rng` file (for example `mei-Neumes.rng` or a later MEI release) or a catalog `.json`; kept in the browser's local storage |

Settings → MEI Mapping → *Schema* also holds:

- **Strict**: an attribute the schema does not allow on its element is an error instead of a warning. Nothing blocks the export either way.
- **Your own attributes**: attributes the schema does not contain (element or `*`, name, optional allowed values). They are offered and checked like schema attributes. This is the way to use an attribute before a schema has it.
- **Favourite attributes**: shown as buttons in the dialog.

The preview in the MEI settings lists schema problems of rules and of annotations in the preview document.

Rebuild the bundled catalog after replacing `mei-all.rng`:

```bash
node scripts/build-mei-catalog.mjs src/app/mei/mei-all.rng src/assets/mei/mei-5.0-all.catalog.json
```

## 5. How it is checked

| Check | Command |
|---|---|
| unit tests: catalog, RelaxNG parser, rules, emitter, carry-over of annotations | `npm run test:ci` (specs `mei/schema/rng-to-catalog.spec.ts`, `mei/mei-annotations.spec.ts`, `mei/mei-annotation-rules.spec.ts`, `mei/mei-annotation-check.spec.ts`, `mei/mei-rule-builder.spec.ts`, `mei/mei-rules-panel.component.spec.ts`, `mei/mei-written-panel.component.spec.ts`) |
| unit tests without a DOM: fields, generic conditions, value templates, equality with the earlier engine for rules without generic conditions | in `packages/core`: `npm test` (`src/mei/rule-fields.test.ts`, `src/mei/annotations.test.ts`, `src/mei/scoped-rule.test.ts`, `src/mei/effects.test.ts`) |
| unit tests: MEI tab (sources, Overview, highlighting, bulk actions, flags in the dialog) | `npm run test:ci` (specs `mei/mei-review.spec.ts`, `mei/mei-selection.spec.ts`, `mei/mei-annotation-dialog.component.spec.ts` (also the scope switch)) |
| end to end: Rules tab, Schema tab, right-click dialog | build, serve, then `node scripts/mei-annotations-e2e.mjs --url http://localhost:4299` |
| end to end: start page, breadcrumb, changed, reset, preset, templates (with click counts) | build, serve, then `node scripts/mei-settings-start-e2e.mjs --url http://localhost:4299` |
| end to end: scope switch of the dialog, rule stored in the document and deleted again | serve, then `node scripts/mei-document-rules-e2e.mjs --url http://localhost:4299` (`--shot <file.png>` saves a picture of the dialog) |

## 6. Files

| File | Role |
|---|---|
| `packages/core/src/mei/schema-catalog.ts` | catalog types, `checkAttribute`, `attributesOf`, `subsetCatalog`, `withExtensions` (authoritative for what "valid" means) |
| `mei/schema/rng-to-catalog.ts` | RelaxNG → catalog (browser, Node and tests) |
| `mei/schema/mei-schema-registry.service.ts` | the available catalogs, loading, persistence |
| `packages/core/src/mei/annotations.ts` | rule engine, merging, helpers for hand-set attributes |
| `packages/core/src/mei/rule-fields.ts` | the fields of a transcription a rule can read, generic conditions, value templates (state 2026-12-15) |
| `packages/core/src/mei/effects.ts` | the effects of a profile on an element with their sources and overrides ("What is written?") |
| `packages/core/src/mei/rule-text.ts` | the wording of a rule as a sentence |
| `mei/mei-written-panel.component.*` | the view "What is written?" |
| `mei/mei-rule-builder.ts` | menus and wording of the rule builder: fields by level, operators per field, `describeRule` (state 2026-12-15) |
| `mei/mei-rules-panel.component.*` | the rule list and the builder |
| `mei/mei-annotation-check.ts` | report of rule and annotation problems against a catalog (attributes, and the element name of an action `element`) |
| `packages/core/src/mei/scoped-rule.ts` | rules made in the dialog with a scope: subject, scopes, "like this one", the rule (state 2026-12-15) |
| `mei/mei-annotation-dialog.component.*` | the right-click dialog (attributes, shapes, flags of the note, scope, rules stored in the document) |
| `mei/mei-selection.ts` | Note view of the MEI tab: what the export writes on the selected note, its neume and its syllable |
| `mei/mei-review.ts` | Overview of the MEI tab: every place with its attributes and their sources, counts, lenses, bulk actions (authoritative for the sources) |
| `mei/mei-view-prefs.ts` | display choices, marks of rules, highlighted notes, colours of the sources |
| `document/document.component.*` | the MEI tab (search for `mei`) |
| `mei/mei-rules-panel.component.*`, `mei/mei-schema-panel.component.*` | the settings sections |
| `packages/core/src/mei/templates.ts` | rule and shape templates (data and builders) |
| `mei/mei-start-panel.component.*`, `packages/core/src/mei/start-rows.ts` | the start page of the settings: rows, *changed*, reset |
| `packages/core/src/mei/emitter.ts` | applies the annotations (search for `annotations`) |
| `packages/core/src/document/flag-patterns.ts` | `compileNeumeQuery`: pattern matching shared with the flag tool |

## 7. Open, state 2026-11-05

| # | Open item | Context and options | Who decides |
|---|---|---|---|
| 1 | Exact neume schema | The *neumes view* is derived from the full schema. The MEI project publishes the real customization `mei-Neumes.rng`; loading it in the *Schema* tab replaces the approximation. Bundling it needs the file to be added to the repository. | maintainer of the MEI export |
| 2 | Removing what the mapping writes | An annotation can override an attribute of the mapping (for example `con`), but an empty value is skipped, so `con="g"` cannot be suppressed on one note. Option: a marker value that removes the attribute. | maintainer of the MEI export |
| 3 | Gap between groups of a neume | `con="g"` still follows from a single space in the pitch string. Option: a per-group connection field with the current behaviour as default. Per note, `meiAttrs.con` can already override it. | maintainer of the MEI export; people who know the notation |
| 4 | Full schema validation in the browser | The checks cover attribute names and values per element, not the nesting of the whole file, and not the Schematron rules. The offline check (`xmllint --relaxng`, CM-hub `meicheck`) remains the full check. | maintainer of the MEI export |
| 5 | Annotations by position | See the limit in section 2. Option: anchor annotations by a marker in the note code. | maintainer of the editor |
| 6 | Body mapping table of CM-hub | `config/mei-body-mapping.yml` in CM-hub does not describe annotations; the dataset check reports extra attributes only through the schema check. | maintainer of CM-hub |
| 7 | Rule marks, state 2026-11-02 | The marks of rules are evaluated every 600 ms while marks are on and rules exist; covered by a unit test of the mark store, not by an e2e test with a rule in the profile (state 2026-11-05). | maintainer of the editor |
| 8 | Cost of the Overview, state 2026-11-05 | The Overview exports the whole document at most every 600 ms while the MEI tab is open and the document changed. Measured on test documents of a few hundred notes only; for very long documents an option is to rebuild on demand (a refresh button). | maintainer of the editor |
| 9 | Bulk actions for rules and flags, state 2026-11-05 | The lens bar removes or replaces values set by hand. Values from a rule or from the mapping are changed in the rule or the profile; a bulk "set this value on every highlighted place" is not offered. Options: add it, or keep the hand-set values as deliberate exceptions. | editors of the edition |
