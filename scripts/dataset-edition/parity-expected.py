"""Writes the pages of scripts/dataset-edition/parity-fixture.json with the Python page writer of CM-hub (src/cmhub/site.py) as JSON {name: html}.
Usage: python parity-expected.py <CM-hub folder with src/> <fixture.json> <out.json>"""
import json, re, sys
sys.path.insert(0, sys.argv[1] + "/src")
from cmhub import site
fx = json.load(open(sys.argv[2], encoding="utf-8"))
out = {}
# The TypeScript writer leaves out what is specific to the Corpus Monodicum website: the note about links to corpus-monodicum.de under the description, the
# "Parts of the book" section and the link of a chant to corpus-monodicum.de. The Python pages are compared after the note is removed; parts and link are not passed.
CM_NOTE = re.compile(r'<p class="note">Links lead to the pages of this dataset[^<]*<span aria-hidden="true">[^<]*</span> leads to the same place on corpus-monodicum\.de\.</p>')
for name, html in site.index_pages(fx["title"], fx["intro"], fx["sources"], [tuple(f) for f in fx["files"]]).items():
    out["index:" + name] = html
chants = fx["chants"]
out["source"] = site.source_page("Ex 1", "Exeter, Cathedral Library, MS 3510", [tuple(r) for r in fx["metadata"]], fx["description"], chants,
                                 [tuple(f) for f in fx["files_source"]], fx["dataset"], tuple(fx["extra_order"]), ["Tropar", "11. Jh 2. Hälfte", "3 chants"], "notation/index.html", [])
out["source_plain"] = site.source_page("Abb 7", "", [], "", chants[:1], [], fx["dataset"], tuple(fx["extra_order"]))
out["chant"] = site.chant_page("Ex 1_001", "Ex 1", [(a, b, c, d) for a, b, c, d in fx["metadata"]], fx["svg"], [("Ex_1_001.mei", "MEI", "the chant in MEI")],
                               None, ("../Ex_1_002/index.html", "Ex 1_002 →"), fx["dataset"], ["Kyrie", "Pascha", "f. 12v"], "Kyrie fons",
                               {"text": "Ky-ri-e", "volpiano": "1---ab---"})
out["chant_nosvg"] = site.chant_page("Ex 1_002", "Ex 1", [("identifier", "x", "Chant ID")], None, [], ("../Ex_1_001/index.html", "← Ex 1_001"), None, fx["dataset"])
out["volpiano"] = site.volpiano_page(fx["volpiano_rows"], fx["dataset"], "sources/volpiano.csv")
out["css"] = (site.css(True) + "\n=====\n" + site.css(False)).replace("Static pages of the Corpus Monodicum dataset (src/cmhub/site.py in CM-hub).", "Static pages of the dataset.")
out["source"] = CM_NOTE.sub("", out["source"])
json.dump(out, open(sys.argv[3], "w", encoding="utf-8"), ensure_ascii=False)
