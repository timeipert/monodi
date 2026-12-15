# Place-and-date lab (experimental)

State: 2026-12-15. Status: experimental prototype. The lab (map, time axis, parsers, region library, church atlas packs) is on `main` since pull request #110; the territory pack and the smaller map dots follow in a second pull request on branch `monodi/feat/place-date-territories`. Not in a release. The tab *Map & time* carries no badge; the view shows a small grey note "experimental".

## What it is for

Catalogues write the origin and the date of a source in many ways: "Limoges (Saint-Martial)", "Nordfrankreich",
"Metz oder Trier", "Ende 12. Jh.", "s. XIII ex.", "1280/90", "vor 1350 (?)". Such text cannot be filtered or shown
on a map. The lab tests three ideas in Monodi-Zero:

1. **Views and filters that are not tables.** The sources are shown on a map and on a time axis. A circle drawn on the
   map and a span of years drawn on the axis filter the list; both can be combined. The idea comes from the map and
   timeline pages of the E-LAUTE viewer (`ELAUTE/ludemet-prototype`, `docs/10-viewer.md`).
2. **Setting place and date with a good interface.** A place is set on the map in one of three ways: an *exact place*
   (a point), a *vague region* drawn as a circle with a soft edge ("blur"), or an *area* with a sharp outline for a
   territory whose extent is known (see "Blur or area"). A date is set on the time axis, by century and part of a
   century, or by dragging the ends of a bar. The result is written in standard forms (see below).
3. **Reading the existing text automatically.** A parser reads the free-text place and date of every source, also
   historical and Latin names and irregular dates, shows its reading next to the text, and writes it only when it is
   accepted.

Audience: editors of the Corpus Monodicum (CM) and developers who decide whether the idea is worth finishing.

## Where to start

Open the page **Sources**, then the tab **Map & time** (address `#/sources?view=lab`). The button **Try with demo data**
replaces the sources by 22 invented ones that show many kinds of text; nothing of the workspace is changed and nothing is
saved in this mode.

## Blur or area

The two region kinds answer different questions.

- **Vague region** (blur): "somewhere around here, nobody knows exactly where". The edge is soft because the knowledge is
  uncertain. Example: "bei Metz", "Nordfrankreich" as a rough indication.
- **Area** (sharp outline): "this territory, with this border". The extent is known and clearly bounded, but it does not
  follow modern borders. Example: Aquitaine, the diocese of Liège, the Holy Roman Empire in 1200. A circle with a soft edge
  would be wrong here: it spills into Brittany and cuts off the Pyrenees side.

An area is drawn once with the tool *Place: area* (click the corners; Enter, a double click or a click on the first corner
closes it), or started from a circle ("Draw the real extent": 32 corners that are then dragged into shape). Saved under a
name in the **region library**, it is used by every source whose place text names it. The built-in list only knows rough
circles for regions; such a reading is marked "rough circle" in the table and offers the button "Draw the real extent".

**No outline is typed in from memory.** Borders of historical territories are a matter of scholarship and change over
time; outlines made up by the developers would look more certain than they are. The own library therefore starts empty.
Outlines come from drawing, from GeoJSON import (for example from OpenHistoricalMap or a project's own file) or from an
**atlas pack** that ships with the app (next paragraph). An entry can carry the years in which it holds (`from`, `to`);
when several entries share a name, the year of the source's date chooses: the entry whose years contain it, else an entry
without years, else the entry closest in time.

**Atlas packs (church boundaries, 13th to 15th century).** Two packs can be switched on in the region library: about 80
ecclesiastical provinces and about 700 dioceses of Latin Christendom, one outline per century (the maps of 1250, 1350 and
1450 of the Stanford atlas of Dorin, Romani, Womack and Schlansky, licence CC BY 3.0, simplified; provenance and
changes in `src/assets/place-date/atlas/README.md`). They are read for texts such as "Bistum Lüttich", "diocèse de Metz",
"Diocese of Utrecht", "Kirchenprovinz Köln", also under the other names that the built-in gazetteer knows for the place
(Lüttich for Liège). The bare place name is deliberately not an alias: "Utrecht" alone stays the city. The outline of the
century of the source's date is chosen. These are church boundaries. The pack files are built with `scripts/build-place-atlas.mjs`.

**Territory pack (secular boundaries, 9th to 15th century).** A third pack holds 846 outlines of kingdoms, duchies, counties,
margraviates and free cities of Europe from OpenHistoricalMap (OHM, a volunteer project, data CC0; provenance and the query
in `src/assets/place-date/atlas/README.md`, built with `scripts/build-place-ohm.mjs`). Each outline holds for the years of its
OHM relation; a territory that changed has several entries and the date of the source chooses ("Aquitanien" in 1180 reads as
the Duchy of Aquitaine, 66,000 km², dated 1137 to 1214 in OHM). Names come in several languages; the bare region name is added
where it is safe: "Schwaben" and "Aquitanien" reach the territory, "Toulouse" stays the city although a county carries
the name, and "Frankreich" stays the built-in country circle although a kingdom of France is in the pack. A source whose date is
more than 150 years from every entry of a name gets none and falls back to the built-in reading. Coverage is uneven and
the outlines are volunteers' work of varying quality: some territories have entries for every period, some none, and a few
polities are only fragments of their real extent (see the `note` of each outline). Checking against a scholarly atlas is open
(point 2).

## Terms

- **Area.** A place with a sharp outline: a polygon (list of corners). Inside it the place is probable, outside it is
  excluded; there is no soft edge. Stored as GeoJSON (RFC 7946, a standard text form for shapes on a map).
- **Region library.** Named areas kept in the browser (key `monodi_place_regions`), exchanged as a GeoJSON
  `FeatureCollection`. Code: `src/app/place-date/region-library.ts`.
- **Fuzzy place.** A centre with two radii. Inside the *likely area* the place is probable; between it and the *soft
  edge* it is possible with falling likelihood; beyond the soft edge it is excluded. An exact place is a fuzzy place with a
  radius of a few kilometres. Code: `src/app/place-date/geo.ts`.
- **Fuzzy date.** A span of *likely years* inside wider *outer limits* (the blur). "Ende 12. Jh." is 1176 to 1200 likely,
  1171 to 1205 possible. An end can be open ("vor 1350"). Code: `src/app/place-date/date-parse.ts`.
- **Gazetteer.** A list of places with coordinates and all names under which they appear. The built-in one has about 200
  entries (cities, abbeys, regions, countries) and works offline. Code: `src/app/place-date/gazetteer.ts`.
- **Geo URI.** Text form of a coordinate, `geo:47.423,9.377;u=6000`; `u` is the uncertainty in metres (RFC 5870).
- **EDTF.** Extended Date/Time Format (ISO 8601-2); an interval of years is `1171/1205`, an open start is `../1350`.
- **TEI.** Text Encoding Initiative, the XML standard for text metadata. A date is written as `<origDate notBefore="1171"
  notAfter="1205" cert="medium">`. MEI (Music Encoding Initiative) uses the same attributes.

## What is stored

The free-text fields (`herkunftsort`, `herkunftsregion`, `datierung`) are never changed. A save writes *custom fields*
of the source; the exports can read them.

| Custom field | Content | Standard |
|---|---|---|
| `herkunft_geo` | centre and soft-edge radius, `geo:47.423,9.377;u=6000` | Geo URI |
| `herkunft_geo_core` | radius of the likely area in metres, `0` for an exact place | – |
| `herkunft_geo_kind` | `point` (exact), `region` (vague circle) or `area` (sharp outline) | – |
| `herkunft_geo_shape` | outline of an `area`, `{"type":"Polygon","coordinates":[[[lon,lat],…]]}`; empty otherwise. `herkunft_geo` then holds the centroid and the distance to the farthest corner | GeoJSON |
| `herkunft_region_id` | id of the library entry the outline came from; empty otherwise | – |
| `herkunft_geo_cert` | `high`, `medium`, `low` | TEI `@cert` values |
| `herkunft_geo_label` | name of the place or region | – |
| `herkunft_geo_by` | `parser` (read from text) or `hand` (set on the map) | – |
| `datierung_edtf` | outer limits, `1171/1205` | EDTF |
| `datierung_edtf_core` | likely span, `1176/1200` | EDTF |
| `datierung_cert` | `high`, `medium`, `low` | TEI `@cert` values |
| `datierung_by` | `parser` or `hand` | – |

The sheet shows a note that these fields are not listed in the settings; that is expected until the fields are registered
(open point 3).

A stored value wins over the parser. If the text changes later, the row shows the stored value; a value written by the
parser (`..._by = parser`) is marked as changed when the parser now reads the text differently, shows the newer reading
beside it and offers *Update*. This is how a rough circle stored earlier is replaced by the library outline once one is saved.

## How the parsers read

Both parsers are pure functions with specs (`*.spec.ts` next to them). The rule names appear in the specs.

**Dates** (`date-parse.ts`), in this order: full dates (`12.03.1250`, `März 1250`); centuries when a part of a century
or no year is named; open ends (`vor`, `nach`, `post`, `ante`, `t.p.q.`); year ranges (`1250-75`, `1280/90`, `zwischen … und …`);
decades (`1250er`); centuries ("13. Jh.", "XIIIe siècle", "13th century", "s. XIII", "saec. XII"), two centuries
(`12./13. Jh.`), the turn of a century; a lone year; `um`, `ca.`, `c.`, `?` make a date "circa" (±10 years). Parts of a
century: beginning, first half, middle, second half, end, thirds and quarters, also `in.`, `med.`, `ex.`, `¹`, `²`.

**Places** (`place-parse.ts`): coordinates first; then names from the region library (they win over the built-in list, and
the outline that holds in the year of the source's date is chosen), then gazetteer names, longest first; a compass word moves and shrinks a
region (`Nordfrankreich`, `southern Germany`, `Oberitalien`); one city beats the region around it; several cities
(`Metz oder Trier`, `Reims, Laon`) become one circle that holds them all with certainty `low`; `bei X` makes a region
around the city; `wohl`, `vermutlich`, `?` lower the certainty by one step.

## Interface

- **Map.** Canvas with modern country outlines (`src/assets/place-date/`, provenance in the README there); no map server is
  contacted. Tools: *Move* (drag, wheel zoom, click a mark to select), *Filter circle*, *Place: point* (click),
  *Place: area* (click corners), *Place: vague* (drag from the centre; the *Blur* slider sets the soft edge as a share of
  the radius). A selected point or vague region shows three handles: centre, likely radius, soft-edge radius. A selected
  area shows a handle on every corner (drag to move, right click to remove, at least three stay), a small handle in the
  middle of every edge (drag to add a corner) and a centre handle that moves the whole outline.
- **Region library** (button *Regions* in the bar). Two check boxes switch the atlas packs on (loaded once, the choice is
  kept in the browser). The search box finds entries of the library and of the packs by any name (also "Lüttich" for
  "Diocese of Liège"); without a search the list shows the saved own areas. *Use for selected* sets an outline as the place of
  the selected source (an atlas outline with certainty medium); import and export as GeoJSON (export holds the own areas
  only). Saving: select an area, fill *Save as* in the editor.
- **Time axis.** Histogram of all sources, one bar per source (thick: likely years, thin: possible years). Dragging across
  the axis filters by years. The selected source has four handles for earliest, likely start, likely end and latest year.
- **Filter.** "Likely only" counts a source when its likely place or span touches the filter; "Include blur" also counts
  the soft edge. Sources that only match through the blur are drawn paler. An area has no soft edge: it counts when the
  filter circle touches its outline, in both modes.
- **Editor** (select a source): text to read, coordinates, radii, certainty, century and part, years, blur, open ends, and
  the EDTF and TEI result shown live.

## How it is checked

- Unit specs: `place-date/*.spec.ts` (date and place parsing, geo maths including polygons, region library, storage round
  trip, filter logic), run by `npm run test:ci`.
- End-to-end script: `npm run test:place-date` (headless Chrome against a running dev server, `--url http://localhost:<port>`):
  reads, accepts and saves places and dates, filters by circle and years, sets a place by hand, turns the built-in circle
  of Aquitaine into an editable area, saves it to the library, checks that a second spelling resolves to it, and draws an
  area by clicking corners; switches on the diocese atlas, finds Liège by its German name and reads "Bistum Lüttich" as an area.
- By hand: Sources, tab *Map & time*, button *Try with demo data*; read the table, draw a filter circle, drag over the axis,
  select a source and move its handles.

## Open points (state 2026-12-15)

1. **Gazetteer size and authority.** About 200 hand-entered places. Planned: import of GeoNames, Wikidata or Pleiades
   (an ancient and medieval gazetteer) for places and the GND for institutions, with ids kept in the stored fields. Online
   lookups send catalogue text to a third party, so they need a decision by the project lead (role: editor in chief).
2. **Review of the outlines.** Areas, the library and three packs exist (state 2026-12-15): church boundaries 1200 to 1500
   (Stanford atlas) and secular territories 800 to 1500 (OpenHistoricalMap). Open: who checks the outlines against a
   scholarly atlas, which territories are missing in OHM (abbey lands, many counties), and whether missing ones are drawn in
   OHM itself, so that the pack improves at the source, or kept in the own library.
   Other candidates found on 2026-12-15 and not used: the GitHub project `aourednik/historical-basemaps` (world
   outlines by year as GeoJSON; a third-party listing names the licence GPL-3.0, to be confirmed in the repository's LICENSE
   file, and GPL data in an app of another licence needs a decision; the year coverage for 1100 to 1400 is not confirmed);
   Euratlas political boundaries of Europe at the turn of each century (access restricted at Stanford, commercial).
   The earlier plan was to find the province data of the Ménestrel site (menestrel.fr, a directory of resources for
   medievalists; the page is gone and its archive copy of 2021 could not be opened on 2026-12-15 because the Internet Archive
   was offline); the Stanford atlas was found instead. Related: a territory that changes over time is one library entry per
   period; there is no interpolation between periods. Decision: source and review (role: project lead). The own library
   lives in one browser; sharing across workstations needs export and import, or a place in the workspace file.
2a. **Multi-part outlines.** An area is one ring. Islands and exclaves of a diocese or territory are dropped from the packs (the
   `note` of an outline says how much of its area); drawn or imported multi-part shapes keep their largest part.
3. **Registering the fields.** The twelve custom fields are not in the settings list of source fields, so the sheet does not
   show them as columns.
4. **Export.** The MEI and TEI header export does not read the new fields yet; the mapping lives in CM-hub
   (`config/metadata-mapping.yml`, entries `src.origin_place`, dating). Owner: CM-hub maintainer.
5. **Documents.** Only sources have place and date. Documents with their own date (a dated addition) are not covered.
6. **Language.** The parsers know German, English, French, Latin and some Italian; Dutch, Spanish and Czech forms are missing.
7. **Interface.** No keyboard operation of the drawing tools, no touch gestures beyond pointer events, no print of the
   map, no save of a filter as a named view.
