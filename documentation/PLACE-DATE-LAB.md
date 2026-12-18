# Place-and-date lab (experimental)

State: 2026-12-16. Status: experimental prototype, not in a release. On `main`: the lab (pull request #110), the territory pack and the smaller map dots (#112), and with #114 the simpler editor, saint names, place and date in the list, the Wikidata places, search and URI, and further date forms; after #114, the URI in the MEI header and the dataset RDF (#115), then the block on the source page, the two fields of the Analysis page and the lighter circles (#116). The sign
snippets on map and time axis (section "Signs") followed with #117. The map layers (section "Map layers") are on a branch after #117. (#113 held the first three of these but was merged into the branch of #112 after that branch had been merged, so its content came with #114.) The tab *Map & time* carries no badge; the view shows a small grey note "experimental".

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

Open the page **Sources**, then the tab **Map & time** (address `#/sources?view=lab`). It works on the sources of the
workspace; nothing is written before *Save*. The list (tab *List*) uses the same reading, see "List, filter and search".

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
(`12./13. Jh.`), the turn of a century; two statements joined to one span (`spätes 13./frühes 14. Jh.`, `Ende 11. oder
Anfang 12.`, `1360er Jahre bis Anfang 15.`); the Cantus form `14 - beginning`; a lone year; `um`, `ca.`, `c.`, `?` make a date "circa" (±10 years). Parts of a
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
- **Editor** (select a source): one text field for the place and one for the date, each with the reading underneath; the
  reading is applied when Enter is pressed or the field is left. Everything else (coordinates, name, radii, certainty,
  saving an area to the library, century and part, years, blur, open ends, the Geo URI, EDTF and TEI result) is under
  *Details* of each field. The view is black, white and grey with square corners (state 2026-12-16): dots and handles are
  round because they mark points, a selected place is a ring, a stored value is bold black and a reading that is not
  stored is grey. Colour is left for errors and for the outline of a looked-at sign on its picture.

## Sizes

State 2026-12-16. Every area of *Map & time* can be sized to the task:

- **Panes.** Three buttons beside *Places and dates | Signs*: map and source list, map only, list only.
- **Handles.** Between map and list (width of the list), below them (their height) and below the time axis (its
  height; it scrolls when it holds more). In *Signs*: below the map and below the side-by-side table. A handle is
  dragged, or focused and moved with the arrow keys; a double click resets it.
- **Pictures.** In *Signs* a slider sets the size of the sign pictures (on the map they are a little smaller).

The sizes are remembered in the browser (`localStorage`, key `monodi_lab_layout`); nothing is stored in the workspace.
Code: `place-date/lab-layout.ts`, `place-date/size-handle.component.ts`. Checked by `npm run test:signs`.

## List, filter and search

The place and the date of a source, read as above, are also used in the list of sources (tab *List*, code
`place-date/list-reading.ts`; the stored value wins, else the parser reads the text, the region library of the lab is not
loaded in the list):

- **Columns** *Place (read)* and *Date (read)* (hidden at first, switched on under *Columns*). They show the name of the
  place and the likely years ("1176–1200", "before 1350").
- **Filter under a heading** (also under *Origin* and *Dating*): the typed text is compared by words as before, and in
  addition it is read. A place ("Sankt Gallen") matches every source whose place is at or around it; a region
  ("Aquitanien") matches the sources inside or touching it; a date ("1150-1250", "12. Jh.") matches every source whose
  date can fall into it, outer limits included.
- **Search field**: words are compared with the row as before; a year ("1190", "1150-1250") also matches by the date's
  limits; a short phrase that is a place finds sources by their place even if the text spells it otherwise ("Ratisbona"
  finds Regensburg); a phrase with a century word ("11. Jh.", "s. XII") matches by date.

## Elsewhere in the app

Since 2026-12-16 the reading is also used outside the views of the page *Sources*:

- **Source page**, panel *Edit metadata* (`place-date/source-place-date.component.ts`). Under the typed place and date
  stands how they are read, with a small map (`place-mini-map.component.ts`). *Store* writes the reading as the
  structured fields of the source (see "What is stored"; only stored values reach the exports), *Remove* deletes them,
  *Correct on the map* opens the map and time view with this source selected (`#/sources?view=lab&source=<id>`). When
  the text is changed after a reading was stored from it, the block shows the newer reading and offers *Update*.
- **Analysis** page: two more fields to group chants by and to leave chants out by, *Century (read from dating)* and
  *Place (read)* (`analysis/corpus-loader.ts`). "12. Jh.", "s. XII" and "Ende 12. Jh." are one group, so are "St.
  Gallen" and "Sankt Gallen"; a span across two centuries is its own group ("12th–13th century"). A stored analysis
  result is marked as changed when a stored value of a source is edited; a change of the reading rules alone marks
  nothing (`packages/core/src/analysis/fingerprint.ts`).

**Circles on the map.** A vague region is a light fill that is fainter the larger it is, with a hollow dot at its
centre (an exact place has a full dot); the outline shows for the mark under the pointer and the selected one. Marks at
the same spot share one fill. Open, state 2026-12-16, not built: a facet for century and region in the results of the
page *Search*. Owner: project owner.

## Map layers

State 2026-12-16: on a branch, not merged. The maps show the land with its coastline only. The borders of today's
countries are a switch (*Modern borders*, dashed, off at first) in the same panel as the historical layers: the two do not
match and are confusing when both are always there. The button *Layers* in the upper right corner of each map draws the outlines of the ecclesiastical
provinces (the groups of dioceses under an archbishop) as thin lines over the land, on the map of the places and on the
map of the signs. A layer is for orientation only: it does not filter, and it does not change how a place text is read (that
is the region library). One layer is shown at a time; a slider in the same panel sets how strongly it is drawn. Both
choices are kept in the browser with the sizes. A press beside the panel or Escape closes it.

**Places** (2026-12-16). Three switches in the same panel show seats of bishops and archbishops, larger towns and
monasteries as small marks (square, ring, cross) under the dots of the sources, with a strength slider of their own. Pointing at a mark names it and says
where it is from and how far to trust it; much is from Wikidata, which anyone can edit, and no editor has checked the
entries. Where marks would cover each other only the more important is drawn, and zooming in brings out the rest. Towns
and monasteries follow the year like the layer *By year*, from 700 on. Data, sources and limits:
`assets/place-date/SITES.md`; code: `place-date/sites.ts`.

Seats from which no source of the list comes are drawn fainter (a source counts as from a seat when its place is a point
within 12 km).

**Colours of the manuscripts** (2026-12-16). The dots are black unless a category is chosen in the panel: century (one hue,
light to dark, six steps), church province, order or source type (nine combinations of three hues and three shapes, further
values grey). A legend stands in the upper left corner of the map; the time axis takes the colour too. A group of several
manuscripts on the map of the signs is coloured only when all share the category. Provinces are read from the Stanford
atlas at the source's year, for sources before 1200 at the state of 1200. Code: `place-date/source-colours.ts`.

| Layer | What it holds | File in `assets/place-date/atlas/` |
|---|---|---|
| Shepherd's atlas (1911) | 36 outlines for the Middle Ages as a whole, without years; most of Italy and of the Iberian peninsula is missing | `provinces-shepherd.geojson` |
| By year, 1200–1500 (Stanford atlas) | all provinces of Latin Christendom in the chosen year | `provinces.geojson` (the pack of the region library) |

Outlines traced from an atlas run near the modern coast, not on it. When a layer is read, every stretch of an outline
within 25 km of the coast (or in the sea) is replaced by the coastline itself (`place-date/coast.ts`, `fitToCoast`), for
all layers. An outline stays as it is where the coast cannot be followed (over several islands) or where the result would
have a very different size (a narrow strip along the sea). The files keep the outlines of their source. A place whose area was taken from
the atlas or an area library is drawn the same way (the stored outline is not changed; a selected area shows it as
stored, with its handles).

Names are not written all the time: the area under the pointer is drawn a little more strongly and named, and so are the
areas that border it (`neighboursOf`: borders closer than roughly 10 to 20 km, because the outlines are drawn one by one).
The credit of the source stands in the
lower left corner of the map. Code: `place-date/layer-control.component.ts` (button and panel), `place-date/map-layers.ts` (a further layer is an entry of `MAP_LAYERS` that names a
GeoJSON file), drawing in `place-date/map-draw.ts`. Sources, limits and accuracy of the outlines:
`assets/place-date/atlas/README.md`.

**The year** (decided by the project owner, 2026-12-16: the provinces follow the time from 1200 to 1500 only, without a
reconstruction for earlier centuries). The layer *By year* stands at the year of the selected source (middle of its date),
else at the middle of the time filter, else at the year of its slider (1250 at first); moving the slider overrides until
another source or time is chosen. The year is named in the map's lower left corner. Before 1200 and after 1510 nothing is
drawn and the corner says so; up to 1510 the state of 1500 is shown. The data are three century maps with dated changes,
not a survey of every year: where the atlas has no outline between two of the same province, the earlier one is kept, and
an outline of the 15th century holds until 1500 (`featuresOfYear` in `place-date/map-layers.ts`). For sources dated before
1200 the layer *Shepherd atlas* (no years) remains.

## Signs

State 2026-12-16: experimental. In the tab *Map & time* the switch *Places and dates | Signs*
shows the sources through the snippets of their notation documentations (the sign pictures of the tab *Notation* of a
source): how the signs of one pattern look from place to place and from century to century. Signs are named by their
pattern code (`*`, `[*u]`), not by neume names.

- **Nodes.** *By place* draws a map, *By time* a time axis. A node is a place, or a stretch of the axis, and shows the
  chosen patterns (up to four, the same at every node) of one of its manuscripts. Manuscripts that stand close together
  share a node: arrows switch between them, and the number (`2/5`) lays all of them side by side in a table. A dashed
  frame means that the manuscript documents no sign of that pattern. Zooming in splits nodes.
- **Which patterns.** By default the four that the most manuscripts document; the chips above the map change them.
- **Which picture.** The first snippet of the pattern in the manuscript (without variant letter before lettered ones,
  then in book order) whose page can be found; a snippet whose page is not in the page list is passed over for the
  next one. A snippet of a line made from a screenshot shows that picture whole (the pictures are kept on this
  computer, `notation-strip-images.ts`; no page list is needed). A hatched tile with a question mark means that
  the pattern is documented but none of its pages is in the page list; the heading names the manuscripts whose
  page list could not be loaded at all. A click opens the sign among its neighbours with folio and line, steps through the other
  occurrences and links to the notation documentation of the source.
- **Time.** A manuscript stands at the middle of its likely span; the lines under the axis are the likely spans.
  Dragging along the axis puts every manuscript whose span touches the period side by side.
- **Room.** Where a map node has no room for its card, it is a small button with the siglum or the number of
  manuscripts; the button opens the table.
- **Filters.** The circle and the years of *Places and dates* also narrow the signs.

Which page a line is on is read by `regionCanvasIndex` (`notationsdokumentation/region-page.ts`): canvas id, image
address, `canvasLabel` (the label of the scan the Neume Viewer drew the line on), folio label, legacy index; a canvas label
that names both leaves of an opening (`017v-017r`) or a folio in brackets (`29 [15r]`) counts for each of them.
Pictures are asked from the image server of the source's IIIF manifest (IIIF: International Image Interoperability
Framework), or cut from the whole page image if there is no image service. Nothing is stored. Code: `src/app/place-date/signs/`
(`signs-data.ts` holds the data and layout functions, `signs-view.component.*` the view).

Open questions (state 2026-12-16; role that decides: project lead):

- **S1. Export.** A self-contained HTML page (and print to PDF) of a comparison, for teaching. Options: the page loads
  the pictures from the libraries' image servers and names them (no copy of their images is passed on, but the page needs
  a connection), or it embeds them (works offline; the image rights of every library then apply).
- **S2. The representative snippet.** The first one can be an untypical sign. Options: leave it, or let an editor pick
  one per pattern and manuscript and store the choice with the source.
- **S3. Crowded maps.** Around Paris and in southern Germany several nodes remain buttons at the scale of Europe.
  Options: smaller cards, fewer patterns at small scales, or a card only for the node under the pointer.
- **S4. Lines exported without their scan.** 225 of the 783 lines of the Neume Viewer files of 2026-12-18 name only a
  folio ("357"), not the scan; they are placed by the folio label, which is right where the page list is numbered like the
  manuscript and wrong where it is not (Tri 2254 after folio 323). Options: export those manuscripts again from the
  Neume Viewer (it then writes the scan), or let an editor set an offset per manuscript. Role that decides: project lead.

## Places from Wikidata

`gazetteer.ts` holds about 200 places entered by hand. `gazetteer-wikidata.ts` adds the places that the source list of the
Corpus Monodicum (a spreadsheet of 464 sources, checked on 2026-12-16) names and that list lacked: 80 entries with
coordinates and names from Wikidata (CC0) and the item id. The header of the file names the entries that an editor has to
confirm. Further names are prepared with `node scripts/build-place-wikidata.mjs --names names.txt --out candidates.json`
(candidates only; nothing is added without a look at them; Wikidata limits how often it can be asked).

**The Wikidata URI is stored with the source.** Saving a place that has an item writes the custom field
`herkunft_wikidata` with the Linked Data form of the identifier, for example `http://www.wikidata.org/entity/Q365`
(Cologne). It is part of the source record and travels with a workspace backup. The items come from
`gazetteer-wikidata.ts`, from `gazetteer-ids.ts` (226 of the 238 hand-written places and regions, matched by name and
coordinates) and from the search of the editor. No URI is stored for a part of a region ("Nordfrankreich"), for "near X",
for drawn areas, and for a place moved more than 10 km from its item.

**The URI in the exports** (2026-12-16):

- **MEI header**, levels 2 (Standard) and 3 (Extended), written by `packages/core/src/mei/header-mapped.ts`. Beside the
  place as written (`herkunftsort`) stands a second, normalised name with the item:
  `<geogName role="origin" type="normalized" auth="Wikidata" auth.uri="http://www.wikidata.org/entity/" codedval="Q365">Cologne</geogName>`
  (its text is `herkunft_geo_label`). The URI is not put on the written name, because that text may name several places
  or a region. Level 1, the default of the export button, writes neither name; the dataset export uses level 2 unless
  another level is chosen. The header validates against the bundled MEI 5.0 schema.
- **Dataset RDF** (`rdf/dataset.ttl`, `dataset.jsonld`): the source has `ds:originPlaceAuthority` with the URI as a
  link, beside the text `ds:originPlace`.
- **Not written:** TEI (the browser generator has no TEI writer; the TEI files are built in the repository CM-hub) and
  the CSV index of a dataset. The second MEI name is coded in `header-mapped.ts` and is not an entry of the shared
  mapping (`config/metadata-mapping.yml` in CM-hub); see open point 4.

**Search Wikidata** (button under the place field of the editor, code `wikidata.ts`): lists up to five places of that name
with their description; a click sets the place as a point with its item. Only this button
sends text out of the browser: the place name (without hedges, brackets and what follows a comma), and with it the IP
address as with every web request. Nothing is sent while typing or while catalogue texts are parsed. Decision of
2026-12-16 (role: project owner): on request only, never automatically.

## Measure on the source list (2026-12-16)

The spreadsheet is not part of the repository. Of its filled cells the parsers read: place `Herkunftsort` 414 of 416,
`Herkunftsort raw` 334 of 337, date `Datierung` 406 of 407, `Datierung raw` 368 of 369; the rest are not statements
("unbekannt", a note to move metadata). The place numbers describe this list only: the missing names were added from it.
Read does not mean right; wrong readings known: "Santiago de Ulés" is read as Santiago de Compostela, "Engelberg
(Sankt Blasien)" as two alternatives.

## Saint names

Catalogues write "St. Lambrecht", "Sankt Lambrecht", "S. Lambrecht", "Saint-Gall", "Sint-Truiden", "San Gimignano".
`gazetteer.ts` (`key()`) writes every such saint word (`st`, `sankt`, `sant`, `saint`, `sainte`, `sint`, `san`, `santo`,
`santa`, `sao`, `s`) as `st` in the index and in the text that is looked up, so one alias covers all spellings. Latin
genitives ("sancti galli") are names of their own and stay as aliases. A bare "s" counts as a saint word only to
find an alias; a text without a following known name is not changed.

## How it is checked

- Unit specs: `place-date/*.spec.ts` (date and place parsing, saint names, geo maths including polygons, region library,
  storage round trip, filter logic, `list-reading.spec.ts` for the list), run by `npm run test:ci`.
- End-to-end script: `npm run test:place-date` (headless Chrome against a running dev server, `--url http://localhost:<port>`):
  reads, accepts and saves places and dates, filters by circle and years, sets a place by hand, turns the built-in circle
  of Aquitaine into an editable area, saves it to the library, checks that a second spelling resolves to it, and draws an
  area by clicking corners; searches the list by a Latin name, a year and a century; switches on the diocese atlas, finds Liège by its German name and reads "Bistum Lüttich" as an area.
- Map layers and places: `place-date/sites.spec.ts`, `place-date/map-layers.spec.ts`, `place-date/coast.spec.ts` (coast and borders, fitting an outline), and one step of `npm run test:place-date` (chooses layers with
  the button on both maps, moves the pointer over an area, changes the strength, reloads).
- Pictures of the signs: `notationsdokumentation/region-page.spec.ts` (scan label, openings, brackets, `f.47`) and `npm run test:signs-pictures`
  (a snippet on an unfindable page next to a findable one, a tile that is marked, a kept screenshot, a page list that
  cannot be read; same conditions as the script above). Checked on 2026-12-18 against the real page lists of the 69 Neume
  Viewer exports: of 288 lines that name their scan, 288 land on the scan of the file (before the change: 127 right,
  43 on another page, 118 not found), and the crops of 74 sampled snippets were looked at: the outline sits on the sign, except for two lines of Tri 2254 (folios 356 and 357, exported without their scan): the page list of that manuscript is two leaves off from the folio numbers there, so the folio label finds a neighbouring page (open point S4).
- Signs: `place-date/signs/signs-data.spec.ts`, and `npm run test:signs` (same conditions as the script above): map
  nodes, switching and side by side, the detail of a sign, the pattern chips and the time axis, on drawn test pictures.
  Tried by hand on 2026-12-16 with the snippets of 22 CM notation documentations (852 signs), which are not part of
  this repository.
- By hand: Sources, tab *Map & time*; read the table, draw a filter circle, drag over the axis, select a source and move
  its handles. Tab *List*: type "Sankt Gallen" or "1190" into the search field.

## Open points (state 2026-12-15)

1. **Gazetteer size and authority.** About 200 hand-entered places and 80 from Wikidata. Planned: import of GeoNames, Wikidata or Pleiades
   (an ancient and medieval gazetteer) for places and the GND for institutions, with ids kept in the stored fields. The
   Wikidata search of the editor is such a look-up on request; automatic look-ups stay excluded.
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
4. **Export** (state 2026-12-16). Only the Wikidata URI of the place is exported (see "Places from Wikidata"). The
   coordinates, areas and certainty of places and the structured date (`datierung_edtf*`) are in no export. Open: entries
   for these fields and for the normalised place name in the shared mapping (`config/metadata-mapping.yml` in CM-hub,
   entries `src.origin_place` and dating), and the TEI side. Owner: CM-hub maintainer.
5. **Documents.** Only sources have place and date. Documents with their own date (a dated addition) are not covered.
6. **Language.** The parsers know German, English, French, Latin and some Italian; Dutch, Spanish and Czech forms are missing.
7. **Interface.** No keyboard operation of the drawing tools, no touch gestures beyond pointer events, no print of the
   map, no save of a filter as a named view.
