/**
 * RDF of the dataset: the dataset, its sources (manuscripts) and its chants as linked data, written as Turtle and as JSON-LD from one list of triples.
 *
 * What it is for: the dataset pages and CSV files serve people and spreadsheets; the RDF files serve linked-data tools (SPARQL stores, graph
 * viewers) and let a chant be joined with other data by its address. Who it is for: whoever loads `rdf/dataset.ttl` or `rdf/dataset.jsonld`.
 * Where to start: `buildRdf` below; `README.md` of the dataset has a short description of the vocabulary.
 *
 * Design decisions (state 2026-12-15):
 * - **No persistent-identifier service.** The identifiers are relative IRIs that resolve against the location of the file (the files are in
 *   `rdf/`, so `<../sources/Ex_1/>` is the folder of a source in the dataset). Nothing is minted at w3id.org or another redirect service, and the JSON-LD
 *   carries its context inline (no remote context file is loaded).
 * - **Common vocabularies first:** schema.org (`Dataset`, `Manuscript`, `MusicComposition`, `MediaObject`), Dublin Core terms (`identifier`,
 *   `isPartOf`, `license`) and DCAT (`Dataset`, `distribution`). Terms that no common vocabulary has (Volpiano melody, folio, siglum) use the
 *   prefix `ds:` (see `DATASET_VOCABULARY`; `rdf/dataset.ttl` defines them with a label and a comment).
 * - One triple list, two writers: Turtle for reading and loading, JSON-LD for web tools. Both describe exactly the same statements.
 */

/**
 * Namespace of the terms that no common vocabulary has (`ds:siglum`, `ds:volpiano` …). It must be absolute: a relative namespace does not work in JSON-LD.
 * Decision (2026-12-15, project owner): the default stays under monodi.app, the address of Monodi-Zero; the export dialog lets a person choose another one (`normalizeVocabulary`, `EditionOptions.vocabulary`). No page is served there, so the terms are
 * defined inside `rdf/dataset.ttl`. The constant is only the default.
 */
export const DATASET_VOCABULARY = 'https://monodi.app/ns/dataset#';

const FIXED_PREFIXES: Record<string, string> = {
  schema: 'https://schema.org/', dcterms: 'http://purl.org/dc/terms/', dcat: 'http://www.w3.org/ns/dcat#', rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#', xsd: 'http://www.w3.org/2001/XMLSchema#',
};

/** All prefixes of a file; `ds:` is the namespace chosen for the dataset terms (default `DATASET_VOCABULARY`). */
export function prefixesOf(vocabulary: string = DATASET_VOCABULARY): Record<string, string> { return { ...FIXED_PREFIXES, ds: vocabulary }; }

/**
 * Checks a namespace typed by a person: an absolute http(s) address without spaces or characters that are not allowed in an IRI. An address that ends in
 * neither `#` nor `/` gets a `#` (so `https://example.org/ns/dataset` gives `https://example.org/ns/dataset#`). Empty input gives the default.
 * Throws an `Error` whose message says what is wrong.
 */
export function normalizeVocabulary(input: string | null | undefined): string {
  const v = (input ?? '').trim();
  if (!v) return DATASET_VOCABULARY;
  if (!/^https?:\/\/[^\s<>"{}|^`\\]+$/i.test(v)) throw new Error('The namespace must be an absolute address that starts with http:// or https:// and has no spaces or characters like < > " { } | ^ ` \\.');
  if (/^https?:\/\/[^/#]*$/i.test(v) && !v.endsWith('/')) return v + '/';
  return /[#/]$/.test(v) ? v : v + '#';
}

export type Term = { iri: string } | { lit: string; lang?: string; dt?: string };
export interface Triple { s: string; p: string; o: Term }

/** A list of triples with helpers; the subject and predicate are relative IRIs, absolute IRIs in angle form, or `prefix:name`. */
export class Graph {
  readonly triples: Triple[] = [];
  add(s: string, p: string, o: Term): this { this.triples.push({ s, p, o }); return this; }
  type(s: string, ...types: string[]): this { for (const t of types) this.add(s, 'rdf:type', { iri: t }); return this; }
  lit(s: string, p: string, value: unknown, lang?: string): this {
    const v = String(value ?? '').trim();
    if (v) this.add(s, p, lang ? { lit: v, lang } : { lit: v });
    return this;
  }
  int(s: string, p: string, n: number): this { return this.add(s, p, { lit: String(n), dt: 'xsd:integer' }); }
  iri(s: string, p: string, target: string): this { if (target) this.add(s, p, { iri: target }); return this; }
}

/** Relative IRI of a path in the dataset, percent-encoded (`Mü_5539` is `M%C3%BC_5539`); the folder of a source ends with `/`. */
export function iriOf(path: string): string {
  return path.split('/').map(seg => encodeURIComponent(seg).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())).join('/');
}

const absolute = (s: string) => /^[a-z][a-z0-9+.-]*:/i.test(s) && !isCurie(s);
function isCurie(s: string): boolean { const i = s.indexOf(':'); return i > 0 && Object.prototype.hasOwnProperty.call(FIXED_PREFIXES, s.slice(0, i)) || s.startsWith('ds:'); }

/** An IRI of the graph is a curie (`ds:folio`), an absolute IRI, or a path from the dataset root; the last gets the way up from the file (`../`). */
const ROOT = '@root';
function resolveIri(s: string, up: string): string { return s === ROOT ? up : isCurie(s) || absolute(s) ? s : up + s; }

function ttlIri(s: string): string { return isCurie(s) ? s : `<${s.replace(/[<>"{}|^`\\\s]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))}>`; }

function ttlLiteral(t: { lit: string; lang?: string; dt?: string }): string {
  const body = t.lit.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
  if (t.dt === 'xsd:integer') return t.lit;
  return `"${body}"` + (t.lang ? `@${t.lang}` : t.dt ? `^^${t.dt}` : '');
}

/** Turtle: one block per subject, predicates in the order they were added, `a` for `rdf:type`. `up`: the way from the file to the dataset root. */
export function toTurtle(g: Graph, up = '../', vocabulary: string = DATASET_VOCABULARY): string {
  const out: string[] = [...Object.entries(prefixesOf(vocabulary)).map(([k, v]) => `@prefix ${k}: <${v}> .`), ''];
  const bySubject = new Map<string, Triple[]>();
  for (const t of g.triples) { const l = bySubject.get(t.s); if (l) l.push(t); else bySubject.set(t.s, [t]); }
  for (const [s, ts] of bySubject) {
    const byPredicate = new Map<string, Term[]>();
    for (const t of ts) { const l = byPredicate.get(t.p); if (l) l.push(t.o); else byPredicate.set(t.p, [t.o]); }
    const lines = [...byPredicate].map(([p, os]) => `    ${p === 'rdf:type' ? 'a' : ttlIri(p)} ` + os.map(o => 'iri' in o ? ttlIri(resolveIri(o.iri, up)) : ttlLiteral(o)).join(', '));
    out.push(`${ttlIri(resolveIri(s, up))}\n${lines.join(' ;\n')} .\n`);
  }
  return out.join('\n');
}

/** JSON-LD in the expanded-by-prefix form: an inline context (no remote context), `@graph` with one node per subject. */
export function toJsonLd(g: Graph, up = '../', vocabulary: string = DATASET_VOCABULARY): string {
  const expand = (p: string) => p === 'rdf:type' ? '@type' : p;
  const bySubject = new Map<string, Record<string, unknown>>();
  for (const t of g.triples) {
    let node = bySubject.get(t.s);
    if (!node) { node = { '@id': resolveIri(t.s, up) }; bySubject.set(t.s, node); }
    const key = expand(t.p);
    const value = key === '@type' ? (t.o as { iri: string }).iri
      : 'iri' in t.o ? { '@id': resolveIri(t.o.iri, up) }
        : t.o.lang ? { '@value': t.o.lit, '@language': t.o.lang } : t.o.dt === 'xsd:integer' ? Number(t.o.lit) : t.o.lit;
    const had = node[key];
    node[key] = had === undefined ? value : Array.isArray(had) ? [...had, value] : [had, value];
  }
  const context = prefixesOf(vocabulary);
  return JSON.stringify({ '@context': context, '@graph': [...bySubject.values()] }, null, 2) + '\n';
}

export { absolute as isAbsoluteIri };

// --------------------------------------------------------------------------- the graph of a dataset

/** The Wikidata URI for a stored value (URI, page address or item id); `''` for anything else. */
export function wikidataAuthority(value: string): string {
  const id = /^(?:https?:\/\/www\.wikidata\.org\/(?:entity|wiki)\/)?(Q\d+)$/.exec(value.trim())?.[1];
  return id ? `http://www.wikidata.org/entity/${id}` : '';
}

export interface RdfSource {
  /** Folder of the source in the dataset, `sources/Ex_1` */
  folder: string; siglum: string; library: string; place: string; shelfmark: string; dating: string; origin: string; type: string; manifests: string[];
  /** Wikidata URI of the place of origin, when the source holds one */
  originAuthority?: string;
  /** Files of the source that the dataset has, relative to the dataset root, with their media type */
  files: { path: string; type: string }[];
}

export interface RdfChant {
  /** Folder of the chant in the dataset, `sources/Ex_1/documents/Ex_1_001` */
  folder: string; sourceFolder: string; id: string; incipit: string; genre: string; genre2: string; feast: string; celebration: string;
  folio: string; line: string; cantusId: string; volpiano: string; pitches: string; text: string; files: { path: string; type: string }[];
}

export interface RdfDataset {
  name: string; version: string; date: string; licenseUri: string; publisher: string; textLanguage: string;
  sources: RdfSource[]; chants: RdfChant[];
}

const VOCABULARY: [term: string, label: string, comment: string][] = [
  ['siglum', 'siglum', 'The short name of a source (manuscript), for example "Ex 1". The key shared by a source and its chants.'],
  ['library', 'library', 'The library or archive that holds the source.'], ['libraryPlace', 'place of the library', 'The town of the library.'],
  ['shelfmark', 'shelfmark', 'The shelfmark of the source in its library.'], ['dating', 'dating', 'The dating of the source as written in the data.'],
  ['originPlace', 'place of origin', 'The place where the source was written.'],
  ['originPlaceAuthority', 'place of origin, identifier', 'The Wikidata URI of the place where the source was written.'], ['sourceType', 'source type', 'The kind of book, for example Gradual or Antiphonary.'],
  ['iiifManifest', 'IIIF manifest', 'The address of the IIIF manifest with the digital images of the source.'],
  ['folio', 'folio', 'The folio (leaf) of the source on which the chant begins.'], ['line', 'line', 'The line on the folio on which the chant begins.'],
  ['genre', 'genre', 'The genre of the chant, as written in the data (German terms).'], ['genreDetail', 'genre, detail', 'The second genre term of the chant.'],
  ['feast', 'feast', 'The feast day of the chant.'], ['celebration', 'celebration', 'The celebration of the chant.'],
  ['incipit', 'incipit', 'The first words of the chant.'], ['cantusId', 'Cantus ID', 'The identifier of the chant in the Cantus Database.'],
  ['volpiano', 'Volpiano', 'The melody in Volpiano, the letter notation of the Cantus Database.'],
  ['pitches', 'pitches', 'The pitch letters of the Volpiano melody alone, without separators, so that a melodic pattern can be searched as plain text.'],
  ['sungText', 'sung text', 'The sung text by syllables.'], ['sourceOf', 'chant of the source', 'Links a source to a chant that it transmits.'],
];

/** The graph of the dataset: one node for the dataset, one per source, one per chant, and the files as media objects. */
export function buildRdf(d: RdfDataset): Graph {
  const g = new Graph();
  const root = ROOT;
  g.type(root, 'schema:Dataset', 'dcat:Dataset')
    .lit(root, 'schema:name', d.name).lit(root, 'schema:version', d.version).lit(root, 'schema:datePublished', d.date)
    .iri(root, 'dcterms:license', d.licenseUri).lit(root, 'schema:publisher', d.publisher).lit(root, 'schema:inLanguage', d.textLanguage)
    .int(root, 'schema:numberOfItems', d.chants.length);
  for (const s of d.sources) g.iri(root, 'dcterms:hasPart', iriOf(s.folder) + '/');
  const fileNode = (parent: string, f: { path: string; type: string }) => {
    const id = iriOf(f.path);
    g.type(id, 'schema:MediaObject').lit(id, 'schema:encodingFormat', f.type).iri(parent, 'dcat:distribution', id);
  };
  for (const s of d.sources) {
    const id = iriOf(s.folder) + '/';
    g.type(id, 'schema:Manuscript').lit(id, 'dcterms:identifier', s.siglum).lit(id, 'schema:name', s.siglum).lit(id, 'ds:siglum', s.siglum)
      .lit(id, 'ds:library', s.library).lit(id, 'ds:libraryPlace', s.place).lit(id, 'ds:shelfmark', s.shelfmark).lit(id, 'ds:dating', s.dating)
      .lit(id, 'ds:originPlace', s.origin).iri(id, 'ds:originPlaceAuthority', s.originAuthority ?? '').lit(id, 'ds:sourceType', s.type).iri(id, 'dcterms:isPartOf', root);
    for (const m of s.manifests) g.iri(id, 'ds:iiifManifest', m);
    s.files.forEach(f => fileNode(id, f));
  }
  for (const c of d.chants) {
    const id = iriOf(c.folder) + '/', src = iriOf(c.sourceFolder) + '/';
    g.type(id, 'schema:MusicComposition').lit(id, 'dcterms:identifier', c.id).lit(id, 'schema:name', c.incipit || c.id).lit(id, 'ds:incipit', c.incipit, d.textLanguage || undefined)
      .iri(id, 'dcterms:isPartOf', src).iri(src, 'ds:sourceOf', id)
      .lit(id, 'ds:genre', c.genre, 'de').lit(id, 'ds:genreDetail', c.genre2, 'de').lit(id, 'ds:feast', c.feast, 'de').lit(id, 'ds:celebration', c.celebration, 'de')
      .lit(id, 'ds:folio', c.folio).lit(id, 'ds:line', c.line).lit(id, 'ds:cantusId', c.cantusId)
      .lit(id, 'ds:volpiano', c.volpiano).lit(id, 'ds:pitches', c.pitches).lit(id, 'ds:sungText', c.text, d.textLanguage || undefined);
    c.files.forEach(f => fileNode(id, f));
  }
  // The terms of the prefix `ds:` are defined at the end, so that the file explains itself.
  for (const [term, label, comment] of VOCABULARY) {
    g.type(`ds:${term}`, 'rdf:Property').lit(`ds:${term}`, 'rdfs:label', label, 'en').lit(`ds:${term}`, 'rdfs:comment', comment, 'en');
  }
  return g;
}
