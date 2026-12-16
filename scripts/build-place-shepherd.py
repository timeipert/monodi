#!/usr/bin/env python3
"""
Builds `src/assets/place-date/atlas/provinces-shepherd.geojson` (the map layer "church provinces, Shepherd's atlas" of
the place-and-date lab) from an Adobe Illustrator file in which the ecclesiastical provinces are traced over the map
"Ecclesiastical Map of Western Europe in the Middle Ages" (William R. Shepherd, Historical Atlas, 1911, pp. 94-95).

An ecclesiastical province is the group of dioceses under an archbishop. The Illustrator file (not part of the
repository) is a PDF-compatible `.ai` with the layers `Erzdiozesen` (one filled shape per province), `Diozesennamen`
(the labels) and `Ebene 1` (the scanned atlas page).

Run in `apps/monodi` (needs the Python packages pypdf, numpy and scipy):

    python3 scripts/build-place-shepherd.py <Karte.ai> [--out <file.geojson>]

Georeferencing. The traced shapes are in page coordinates of the Illustrator file. The atlas map is drawn in a conic
projection, so an equidistant conic projection is fitted to 15 cathedral cities whose dots were read from the scan
(`CITIES`). The script prints the distance between each city and its computed position (state 2026-12-16: median
10 km, maximum 23 km).

Which shape is which province is fixed in `PROVINCES`, keyed by the name of the shape in the file (`/Fm1` ...). A file
with other shapes needs a new table; the script stops when the number of shapes differs.
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from pypdf import PdfReader
from pypdf.generic import ContentStream
from scipy.optimize import least_squares

# name, x, y (page points of the Illustrator file, y from the top), latitude, longitude
CITIES = [
    ('Santiago de Compostela', 198, 920, 42.8806, -8.5449), ('Lisbon', 100.25, 1209.5, 38.7139, -9.1334),
    ('Toledo', 431, 1166.75, 39.8567, -4.0244), ('Barcelona', 812.25, 1078.5, 41.3839, 2.1763),
    ('Bordeaux', 663, 823.75, 44.8378, -0.5773), ('Canterbury', 777, 353.5, 51.2798, 1.0830),
    ('Sens', 889, 583.5, 48.1973, 3.2831), ('Cologne', 1053.75, 380.5, 50.9413, 6.9580),
    ('Magdeburg', 1279.5, 280.5, 52.1247, 11.6348), ('Gniezno', 1575.25, 231.75, 52.5376, 17.5958),
    ('Cracow', 1722.25, 385.5, 50.0547, 19.9354), ('Salzburg', 1386.25, 596.75, 47.7981, 13.0465),
    ('Milan', 1183, 780, 45.4642, 9.1900), ('Rome', 1395, 1027, 41.9022, 12.4539),
    ('Palermo', 1469.5, 1302.5, 38.1143, 13.3561),
]

# shape -> short name, other names, and an optional note (English, German)
PROVINCES = {
    '/Fm1': ('Dublin', ['Armagh'], 'One shape for the Irish part shown on the map (Armagh and Dublin), cut at the edge of the map.',
             'Eine Fläche für den auf der Karte gezeigten Teil Irlands (Armagh und Dublin), am Kartenrand abgeschnitten.'),
    '/Fm2': ('Burgos', []),
    '/Fm3': ('Auch', []),
    '/Fm4': ('Bordeaux', []),
    '/Fm5': ('Tours', []),
    '/Fm6': ('Rouen', []),
    '/Fm7': ('Canterbury', []),
    '/Fm8': ('York', [], 'Cut at the northern edge of the map.', 'Am nördlichen Kartenrand abgeschnitten.'),
    '/Fm9': ('Sens', []),
    '/Fm10': ('Bourges', []),
    '/Fm11': ('Narbonne', []),
    '/Fm12': ('Lyon', []),
    '/Fm13': ('Besançon', ['Besancon']),
    '/Fm14': ('Vienne', []),
    '/Fm15': ('Reims', ['Rheims']),
    '/Fm16': ('Trier', ['Treves', 'Trèves']),
    '/Fm17': ('Cologne', ['Köln']),
    '/Fm18': ('Arles', []),
    '/Fm19': ('Aix', ['Aix-en-Provence']),
    '/Fm20': ('Embrun', []),
    '/Fm21': ('Milan', ['Milano', 'Mailand']),
    '/Fm22': ('Tarentaise', []),
    '/Fm23': ('Mainz', ['Mayence']),
    '/Fm24': ('Prague', ['Prag'], 'Part of the province of Mainz until 1344, a province of its own (Prague) from 1344.',
              'Bis 1344 Teil der Kirchenprovinz Mainz, ab 1344 eigene Kirchenprovinz (Prag).'),
    '/Fm25': ('Gran', ['Esztergom']),
    '/Fm26': ('Magdeburg', []),
    '/Fm27': ('Gniezno', ['Gnesen']),
    '/Fm28': ('Riga', []),
    '/Fm29': ('Cammin', ['Kammin', 'Bishopric of the Pomeranians'],
              'A single bishopric (Cammin, "Bishopric of the Pomeranians" on the map) that belonged to no province.',
              'Ein einzelnes Bistum (Cammin, auf der Karte „Bishopric of the Pomeranians“), das zu keiner Provinz gehörte.'),
    '/Fm30': ('Bremen', ['Hamburg-Bremen']),
    '/Fm31': ('Kalocsa', []),
    '/Fm32': ('Aquileia', []),
    '/Fm33': ('Split', ['Spalato']),
    '/Fm34': ('Ragusa', ['Dubrovnik']),
    '/Fm35': ('Zadar', ['Zara']),
    '/Fm36': ('Salzburg', []),
}

SOURCE = ('Traced from William R. Shepherd, Historical Atlas, New York 1911, pp. 94-95, "Ecclesiastical Map of Western '
          'Europe in the Middle Ages" by Tim Eipert; georeferenced with scripts/build-place-shepherd.py')


def forward(p, lat, lon):
    x0, y0, n, lon0, r0, k = p
    t = n * np.radians(lon - lon0)
    rho = r0 - k * lat
    return x0 + rho * np.sin(t), y0 + rho * np.cos(t)


def inverse(p, x, y):
    x0, y0, n, lon0, r0, k = p
    t = np.arctan2(x - x0, y - y0)
    rho = np.hypot(x - x0, y - y0)
    return (r0 - rho) / k, lon0 + np.degrees(t / n)


def fit_projection():
    x, y, lat, lon = (np.array([c[i] for c in CITIES]) for i in (1, 2, 3, 4))

    def residuals(p):
        px, py = forward(p, lat, lon)
        return np.concatenate([px - x, py - y])

    p = least_squares(residuals, [1000, -2000, 0.75, 8, 4400, 45], loss='soft_l1', f_scale=5,
                      x_scale=[100, 500, 0.05, 2, 500, 3]).x
    la, lo = inverse(p, x, y)
    km = 111.2 * np.hypot(la - lat, (lo - lon) * np.cos(np.radians(lat)))
    for city, d in zip(CITIES, km):
        print(f'  {city[0]:24s} {d:5.1f} km')
    print(f'  median {np.median(km):.1f} km, maximum {km.max():.1f} km')
    return p


def matrix(a):
    a = [float(v) for v in a]
    return np.array([[a[0], a[1], 0], [a[2], a[3], 0], [a[4], a[5], 1]])


def first_ring(reader, form, height):
    """The first painted outline of a Form XObject as page points (y from the top); Bezier curves are sampled."""
    ctm = matrix(form.get('/Matrix', [1, 0, 0, 1, 0, 0]))
    stack, ring = [], []

    def pt(x, y):
        q = np.array([float(x), float(y), 1]) @ ctm
        return np.array([q[0], height - q[1]])

    for args, op in ContentStream(form, reader).operations:
        o = op.decode()
        if o == 'q':
            stack.append(ctm.copy())
        elif o == 'Q':
            ctm = stack.pop()
        elif o == 'cm':
            ctm = matrix(args) @ ctm
        elif o == 'm':
            ring = [pt(args[0], args[1])]
        elif o == 'l':
            ring.append(pt(args[0], args[1]))
        elif o in ('c', 'v', 'y'):
            p0, a = ring[-1], [float(v) for v in args]
            if o == 'c':
                p1, p2, p3 = pt(a[0], a[1]), pt(a[2], a[3]), pt(a[4], a[5])
            elif o == 'v':
                p1, p2, p3 = p0, pt(a[0], a[1]), pt(a[2], a[3])
            else:
                p1, p3 = pt(a[0], a[1]), pt(a[2], a[3])
                p2 = p3
            for t in np.linspace(0, 1, 9)[1:]:
                ring.append((1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3)
        elif o in ('f', 'F', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*') and len(ring) > 2:
            return ring
    raise SystemExit('a shape without a painted outline')


def province_forms(reader):
    """The names of the Form XObjects drawn on the layer `Erzdiozesen`, in drawing order."""
    page = reader.pages[0]
    layers = {k: str(v.get_object().get('/Name')) for k, v in page['/Resources'].get('/Properties', {}).items()}
    open_layers, names = [], []
    for args, op in ContentStream(page.get_contents(), reader).operations:
        if op in (b'BDC', b'BMC'):
            open_layers.append(layers.get(str(args[1])) if op == b'BDC' and str(args[0]) == '/OC' else None)
        elif op == b'EMC':
            open_layers.pop()
        elif op == b'Do' and 'Erzdiozesen' in open_layers:
            names.append(str(args[0]))
    return names


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('ai', help='the Illustrator file with the traced provinces')
    ap.add_argument('--out', default=str(Path(__file__).parent / '../src/assets/place-date/atlas/provinces-shepherd.geojson'))
    args = ap.parse_args()

    reader = PdfReader(args.ai)
    page = reader.pages[0]
    height = float(page.mediabox.height)
    forms = province_forms(reader)
    if sorted(forms) != sorted(PROVINCES):
        sys.exit(f'{len(forms)} shapes on the layer Erzdiozesen, {len(PROVINCES)} in the table PROVINCES')
    p = fit_projection()

    features = []
    for name in sorted(forms, key=lambda n: PROVINCES[n][0]):
        ring = first_ring(reader, page['/Resources']['/XObject'][name].get_object(), height)
        if name == '/Fm1':
            # the traced outline runs east along the upper map edge and back again: cut that spur off
            ring = [q for q in ring if not (q[1] < 90 and q[0] > 500)]
        coords = []
        for q in ring:
            lat, lon = inverse(p, q[0], q[1])
            c = [round(float(lon), 3), round(float(lat), 3)]
            if not coords or c != coords[-1]:
                coords.append(c)
        if coords[0] != coords[-1]:
            coords.append(coords[0])
        short, aliases, *note = PROVINCES[name]
        title = f'Bishopric of {short}' if short == 'Cammin' else f'Province of {short}'
        props = {'id': f'shepherd:{short.lower()}', 'name': title, 'label': short, 'aliases': [short, *aliases], 'source': SOURCE}
        if note:
            props['note'], props['note_de'] = note
        features.append({'type': 'Feature', 'properties': props, 'geometry': {'type': 'Polygon', 'coordinates': [coords]}})

    out = Path(args.out)
    out.write_text(json.dumps({'type': 'FeatureCollection', 'features': features}, ensure_ascii=False, separators=(',', ':')) + '\n',
                   encoding='utf-8')
    print(f'{len(features)} outlines, {sum(len(f["geometry"]["coordinates"][0]) for f in features)} points -> {out}')


if __name__ == '__main__':
    main()
