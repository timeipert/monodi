# Base map of the place-and-date lab

State 2026-12-15. `europe.geojson` holds modern country outlines of Europe, drawn for orientation only (the lab draws
them on a canvas; no map server of a third party is contacted, so no request leaves the browser).

| File | What | Source | Licence |
|---|---|---|---|
| `europe.geojson` | Country outlines of Europe | Copied from `ELAUTE/ludemet-prototype/src/ludemet/web/static/vendor/europe.geojson`, which `scripts/make_basemap.py` there made from `countries-50m.json` of the npm package `world-atlas` 2.0.2 (derived from Natural Earth 1:50m, public domain). Here only the country name is kept and coordinates are rounded to two decimals (about 1 km) | Natural Earth: public domain. The package `world-atlas`: ISC, copyright 2013-2019 Michael Bostock |
