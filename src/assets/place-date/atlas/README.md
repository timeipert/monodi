# Outlines of medieval dioceses, ecclesiastical provinces and secular territories

State: 2026-12-15. Three packs: church boundaries from the Stanford atlas (`provinces.geojson`, `dioceses.geojson`) and secular
territories from OpenHistoricalMap (`territories.geojson`, section at the end).

## What these files are

`provinces.geojson` and `dioceses.geojson` are packs of region outlines for the place-and-date lab
(`apps/monodi/src/app/place-date/`, explanation in `apps/monodi/documentation/PLACE-DATE-LAB.md`). The lab loads a pack on
demand when it is switched on in the region library. A diocese is the territory of a bishop; an ecclesiastical province
is the group of dioceses under an archbishop. These are church boundaries, not secular ones (a duchy or county is not
covered).

Each file is a GeoJSON `FeatureCollection` of `Polygon` features, one per jurisdiction and century map. Properties: `id`
(`stanford:<atlas id>:<map>`), `name` (`Diocese of Liège`), `aliases` (bare place names; the app adds the words for diocese
and province and the other names known for the place), `from` and `to` (years in which the outline holds), `note`, `source`.

| File | Outlines | Size |
|---|---|---|
| `provinces.geojson` | 238 (about 80 provinces, maps for 1250, 1350, 1450) | 553 KB |
| `dioceses.geojson` | 2,062 (about 700 dioceses, same three maps) | 2.2 MB |
| `territories.geojson` | 846 (kingdoms, duchies, counties, free cities, 9th to 15th century) | 1.6 MB |

## Provenance and licence

Source: Rowan Dorin, Clara Romani, Claire Womack, Lauren Schlansky, *Digital Atlas of Dioceses and Ecclesiastical Provinces
in Late Medieval Europe (1200-1500)*, Stanford Digital Repository, 2021, <https://purl.stanford.edu/ds112yt9877>; data
supplement <https://doi.org/10.25740/rh195hm5975> (file `GeoJSONs-Feb2021.zip`, 2021-02). Created in the Corpus Synodalium
project (Stanford). Licence: Creative Commons Attribution 3.0 Unported (CC BY 3.0,
<https://creativecommons.org/licenses/by/3.0/>). The Stanford files here are changed: outlines simplified, only the largest part of
a multi-part outline kept, names reduced to bare names, validity years cut to the century of the map. The authors describe
the maps as "illustrative rather than definitive".

The atlas maps are named by year (`1250`, `1350`, `1450`) but show the whole century (13th, 14th, 15th); where boundaries changed
within a century, the longest-lasting ones are shown. The files here therefore hold from 1200 to 1299, 1300 to 1399 and
1400 to 1500, cut to the founding and suppression years of each jurisdiction.

## How they were made

```bash
node scripts/build-place-atlas.mjs --in <folder with the unzipped GeoJSON files of the atlas> \
  [--provinces-km 2.5] [--dioceses-km 2]
```

Run in `apps/monodi`. The script is documented in its header. The tolerances above are the defaults used for the files
in this folder. Dropped parts of multi-part outlines (islands, exclaves) are named, with their share of the area, in the `note`
of each feature.

## Secular territories (`territories.geojson`)

Source: OpenHistoricalMap contributors, <https://www.openhistoricalmap.org>, data in the public domain under CC0
(<https://wiki.openstreetmap.org/wiki/OpenHistoricalMap/License>); an acknowledgement is requested and given in the library
panel of the lab. Fetched on 2026-12-15 from the Overpass API of OHM (`overpass-api.openhistoricalmap.org`) with the query in the
header of `scripts/build-place-ohm.mjs` (administrative relations of levels 2 to 5 that began between 800 and 1499 and have an
end date, in Europe; 905 relations, 340 MB of JSON, not kept in the repository).

Each feature is one relation with the years it holds (`from`, `to`; many territories have several relations for successive
periods) and its names in several languages in `aliases` (the app adds the bare region name where that is safe, see
`expandTerritoryAliases` in `src/app/place-date/region-library.ts`). Changes against the source: ways joined into rings, only
the largest part kept, outlines simplified (3 km) and rounded; the `note` of a feature names what was left out. Skipped, with
counts printed by the script (2026-12-15): 12 relations defined only through sub-areas, 9 whose ways do not close, 2 fragments,
36 scattered ones (Genoa, Venice and other maritime powers whose largest part is under half of the area) and no relation
without a name or dates. Coverage of OHM is uneven: some territories have entries for every period, others none, and
the outlines were drawn by volunteers from varying sources.

```bash
node --max-old-space-size=6144 scripts/build-place-ohm.mjs --in <ohm-medieval-europe.json> [--tolerance-km 3] [--verbose true]
```
