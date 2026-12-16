# Places shown on the maps (`sites.json`)

State: 2026-12-16. `sites.json` holds the places that the maps of *Map & time* (tab of the source list in Monodi-Zero) can
show for orientation: seats of bishops and archbishops, larger towns and monasteries. It is for readers of the maps and
for developers who rebuild it. The file is built by [`scripts/build-place-sites.mjs`](../../../scripts/build-place-sites.mjs)
and not edited by hand.

**How far to trust it.** The file is an orientation aid, not an authority file. A large part is from Wikidata, a database
that anyone can edit. No editor of this project has checked the entries. A place used in an argument needs to be verified
in a scholarly reference. The app says the source of every mark when the pointer is on it.

## Sources

| Source | Used for | Licence | Reliability |
|---|---|---|---|
| Stanford *Digital Atlas of Dioceses and Ecclesiastical Provinces* (Dorin, Romani, Womack, Schlansky 2021, doi:10.25740/rh195hm5975) | which bishoprics there were (names and areas, 1200-1500); which were archbishoprics (also Shepherd's atlas of 1911) | CC BY 3.0 | scholarly reconstruction; no positions of the seats |
| [Wikidata](https://www.wikidata.org), asked on 2026-12-16 | positions of the seats (mostly the cathedral), sees the atlas lacks, all monasteries with their years | CC0 | community database, not checked |
| Eltjo Buringh, *European urban population, 700-2000*, DANS 2021, doi:10.17026/dans-xzy-u62q, file `European urban population, 700 - 2000.tab` (version 1.1) | towns, their positions and inhabitants per century; the position of some seats | CC0 | scholarly estimates, partly imputed (marked per century) |

## What is in it

| Kind (`k`) | Count | Which |
|---|---|---|
| `arch`, `seat` | 758 | the seat of 683 of the 712 bishoprics of the atlas, and 75 further Catholic sees of Wikidata founded before 1500 |
| `town` | 617 | towns with 5,000 inhabitants or more in one of the centuries from 700 to 1500; a century below that hides the town |
| `abbey` | 4,207 | items of Wikidata that are a kind of monastery, with a founding year before 1500 and a position |

The area is Europe with the parts of Latin Christendom around it (30° to 72° north, 60° west to 45° east).

Fields: `n` name, `at` latitude and longitude, `src` where the position is from (`wikidata`: linked to the bishopric or
the monastery; `wikidata-name`: a town of that name inside the diocese; `buringh`), `q` Wikidata item, `atlas` (the
bishopric is from the Stanford atlas), `from` and `to` (years), `pop` (inhabitants in thousands for the years listed in
`years`) and `imputed` (years whose figure is imputed).

## Limits (open, state 2026-12-16)

1. **29 bishoprics of the atlas have no position**, mostly small sees of southern Italy and territories without a town
   (Orkney, Faroe Islands); the build script lists them. Decision on adding them by hand: project owner.
2. A seat of the atlas is placed by its name inside the area of its diocese. A wrong namesake inside the area is possible,
   above all for `wikidata-name`.
3. Seats of the atlas are shown for every year, also before their founding; seats that moved are shown at one place.
4. Monasteries without a founding year in Wikidata are missing, also well-known ones. The founding year of Wikidata may be
   legendary. The order in the file (number of Wikipedia editions) decides which mark stays when marks would overlap.
5. Town figures are given per century; the maps take the century nearest to the year shown.

## Rebuild

From `apps/monodi`, with a folder outside the repository that holds `buringh.tab` (downloaded by hand from the DOI above):

```
node scripts/build-place-sites.mjs --data <folder> --fetch
```

`--fetch` asks Wikidata for the answers that the folder does not hold yet. The counts above are those the script prints.
The answers change with Wikidata, so a rebuild with new answers gives other counts; the table and the date here are then to
be updated. Checks: `src/app/place-date/sites.spec.ts` (selection and descriptions), `npm run test:place-date` (switches).
