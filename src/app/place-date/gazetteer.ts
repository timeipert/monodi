/**
 * A small built-in gazetteer (list of places with coordinates) for the places that medieval chant sources come from.
 * It works offline: no request leaves the browser, so catalogue data is not sent to a geocoding service.
 *
 * What is in it. Cities, abbeys and cathedral towns with the names that catalogues use: the modern name, German,
 * Latin, French, English and Italian forms ("Moguntia" = Mainz, "Sangallum" = St. Gallen, "Sarum" = Salisbury),
 * and the names of the monasteries ("Saint-Martial" = Limoges). Regions and countries are circles with a radius,
 * because their borders in the Middle Ages are not known to the metre; "Nordfrankreich" is built from "Frankreich"
 * by `place-parse.ts`.
 *
 * Accuracy. City coordinates are the town centres, rounded to three decimals (about 100 m); the radius of a region is
 * a rounded estimate of how far "the region" reaches. This is a starting point for the parser, not an authority file.
 * Entries of the authority files that the project uses (GND, GeoNames, Wikidata, Pleiades) are the planned source
 * for a larger list; see the open points in `documentation/PLACE-DATE-LAB.md`.
 */

import { WIKIDATA_IDS } from './gazetteer-ids';
import { WIKIDATA_PLACES } from './gazetteer-wikidata';

export interface GazetteerEntry {
  /** Stable id, the first alias written in ASCII (`st-gallen`). */
  id: string;
  /** Name as shown. */
  name: string;
  kind: 'point' | 'region';
  lat: number;
  lon: number;
  /** For a region: how far it reaches from the centre, in kilometres. */
  radiusKm: number;
  /** Country or region that contains it (modern), for the label. */
  country: string;
  /** All names, normalised (`normalizeText`). */
  aliases: string[];
  /** Regions that may be prefixed by a compass word ("Nord-", "south"). */
  directional: boolean;
  /** Names that are also ordinary words (`apt`, `worms`, `tours`): a hit is trusted less. */
  weak: boolean;
  /** Outline of an entry that comes from the region library (a sharp area); built-in entries have none. */
  polygon?: [number, number][];
  /** Id of the region library entry, for such an entry. */
  regionId?: string;
  /** The outline comes from an atlas pack, a scholar's reading of the boundaries: certainty medium instead of high. */
  fromPack?: boolean;
  /** Wikidata item of the place (`Q70`), for entries that were taken from Wikidata. */
  wikidata?: string;
}

/** Same rules as `normalizeText` of the date module; repeated here so that both modules stay independent. */
export function norm(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[.,;:()[\]{}"'’“”«»?!]/g, ' ')
    .replace(/[-–—_/|\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Saint words in the many spellings of the catalogues: "St.", "Sankt", "S.", "Saint", "Sainte", "Sint", "San", "Santo".
 * They all stand for one word, so that "Sankt Lambrecht", "St. Lambrecht" and "S. Lambrecht" are one name. The Latin
 * genitives ("sancti galli") are names of their own and stay as they are.
 */
const SAINT_WORDS = new Set(['st', 'sankt', 'sant', 'saint', 'sainte', 'sint', 'san', 'santo', 'santa', 'sao', 's']);

/** `norm` with every saint word written `st`; the key of the alias index and of the tokens that are looked up in it. */
export function key(s: string): string {
  return norm(s).split(' ').map((w) => (SAINT_WORDS.has(w) ? 'st' : w)).join(' ');
}

// name | country | lat | lon | aliases (comma separated; `~` in front marks a weak alias)
const POINTS = `
St. Gallen|CH|47.423|9.377|st gallen,sankt gallen,saint gall,saint gallen,sangallum,sancti galli,s galli
Reichenau|DE|47.700|9.060|reichenau,augia,augia dives,augia maior,augia felix,insel reichenau
Einsiedeln|CH|47.128|8.743|einsiedeln,eremus,monasterium eremitarum,meinradszell
Konstanz|DE|47.660|9.175|konstanz,constantia,costnitz,constance,kostnitz,bistum konstanz
Basel|CH|47.558|7.588|basel,basilea,bale,basle
Zürich|CH|47.376|8.541|zurich,turicum,zuerich
Chur|CH|46.850|9.532|chur,curia,curia rhaetorum,coire
Engelberg|CH|46.821|8.406|engelberg,mons angelorum
Muri|CH|47.272|8.337|~muri,murus
Disentis|CH|46.704|8.853|disentis,desertina,mustér
Sitten|CH|46.231|7.360|sitten,sion,sedunum
Lausanne|CH|46.520|6.633|lausanne,lausonna
Genf|CH|46.204|6.143|genf,geneve,geneva,genava,gebenna
Mainz|DE|50.000|8.271|mainz,moguntia,maguntia,moguntiacum,mayence,mentz,mayntz
Köln|DE|50.938|6.960|koln,koeln,colonia,colonia agrippina,cologne,agrippina,coellen
Trier|DE|49.750|6.637|trier,treveris,treviri,augusta treverorum,treves,treveri,trèves
Aachen|DE|50.776|6.084|aachen,aquisgranum,aquae granum,aix la chapelle,aix-la-chapelle,aken
Echternach|LU|49.812|6.418|echternach,epternacum,efternacum
Prüm|DE|50.208|6.426|prum,pruem,prumia
Metz|FR|49.119|6.176|metz,mettis,divodurum,medioclanum
Toul|FR|48.677|5.892|toul,tullum,tullum leucorum
Verdun|FR|49.160|5.384|verdun,virdunum
Straßburg|FR|48.573|7.752|strassburg,strasbourg,argentoratum,argentina,argentorat,strazburg
Speyer|DE|49.318|8.431|speyer,spira,spire,spires,civitas nemetum
Worms|DE|49.633|8.359|~worms,wormatia,vangionum
Fulda|DE|50.552|9.675|fulda,fulda monasterium
Würzburg|DE|49.794|9.929|wurzburg,wuerzburg,herbipolis,wirceburgum,wirziburg
Bamberg|DE|49.892|10.887|bamberg,bavenberg,bambergensis
Regensburg|DE|49.013|12.101|regensburg,ratisbona,ratispona,st emmeram,sankt emmeram,emmeram,radaspona
Salzburg|AT|47.800|13.045|salzburg,iuvavum,juvavum,st peter salzburg,nonnberg
Passau|DE|48.574|13.463|passau,patavia,batavis
Freising|DE|48.403|11.748|freising,frisinga,frigisinga
München|DE|48.137|11.576|munchen,muenchen,munich,monachium
Augsburg|DE|48.371|10.898|augsburg,augusta vindelicorum,augusta,augsburger,augusta vindelicum
Tegernsee|DE|47.713|11.758|tegernsee,tegernseense
Benediktbeuern|DE|47.712|11.402|benediktbeuern,benediktbeuren,buranum,burana
Hirsau|DE|48.737|8.737|hirsau,hirsaugia
Freiburg|DE|47.999|7.842|~freiburg,friburgum
Magdeburg|DE|52.131|11.640|magdeburg,magdeburgum,partenopolis
Halberstadt|DE|51.896|11.047|halberstadt,halberstadium,halberstat
Hildesheim|DE|52.150|9.951|hildesheim,hildensemense,hildesia
Paderborn|DE|51.719|8.754|paderborn,padrabrunna,paderbrunn
Corvey|DE|51.780|9.400|corvey,corbeia nova,korvei
Münster|DE|51.961|7.626|munster,muenster,monasterium westfalorum
Erfurt|DE|50.978|11.029|erfurt,erfordia
Naumburg|DE|51.151|11.810|naumburg,nuwenburg
Merseburg|DE|51.352|11.993|merseburg,merseburgum
Prag|CZ|50.075|14.438|prag,praha,praga,prague,pragensis
Wien|AT|48.208|16.373|wien,vienna,vindobona,vienne autriche
Klosterneuburg|AT|48.306|16.325|klosterneuburg,claustroneoburgum,neuburg klosterneuburg
Melk|AT|48.228|15.333|melk,medelicum,mellicum
St. Florian|AT|48.204|14.379|st florian,sankt florian,saint florian,sancti floriani
Kremsmünster|AT|48.054|14.131|kremsmunster,kremsmuenster,cremifanum
Admont|AT|47.573|14.460|admont,admuntia
St. Lambrecht|AT|47.067|14.317|st lambrecht,sancti lambrecti,stift st lambrecht
St. Paul im Lavanttal|AT|46.702|14.866|st paul im lavanttal,st paul lavanttal,sancti pauli in valle lavantina,st paul in carinthia
St. Pölten|AT|48.205|15.627|st polten,sancti hippolyti,traiskirchen st hippolyt
St. Blasien|DE|47.760|8.125|st blasien,sancti blasii,blasien
St. Georgen im Schwarzwald|DE|48.126|8.331|st georgen im schwarzwald,st georgen schwarzwald,sancti georgii in nigra silva
Sint-Truiden|BE|50.817|5.187|st truiden,st trond,saint trond,sancti trudonis,truiden
St. Riquier|FR|50.133|1.945|st riquier,centula,sancti richarii,saint riquier
San Gimignano|IT|43.468|11.043|st gimignano,san gimignano
Seckau|AT|47.280|14.780|seckau,seccovia
Göttweig|AT|48.375|15.330|gottweig,goettweig,gottwicum
Zwettl|AT|48.607|15.169|zwettl,zwetl
Heiligenkreuz|AT|48.056|16.131|heiligenkreuz,sacra crux
Lambach|AT|48.097|13.867|lambach,lambacum
Mondsee|AT|47.855|13.369|mondsee,lunaelacus
Trient|IT|46.067|11.121|trient,trento,tridentum,trent
Brixen|IT|46.716|11.656|brixen,bressanone,brixina
Krakau|PL|50.065|19.945|krakau,krakow,cracow,cracovia
Gnesen|PL|52.534|17.598|gnesen,gniezno,gnesna
Breslau|PL|51.108|17.039|breslau,wroclaw,wratislavia,vratislavia
Gran|HU|47.787|18.740|esztergom,gran,strigonium,ostrihom
Zagreb|HR|45.815|15.982|zagreb,agram,zagrabia
Paris|FR|48.857|2.352|paris,parisius,lutetia,lutece,parisiensis,notre dame de paris
Saint-Denis|FR|48.936|2.357|saint denis,st denis,sankt dionys,sancti dionysii,s denis,dionysius
Reims|FR|49.258|4.032|reims,rheims,remis,durocortorum,remensis
Laon|FR|49.564|3.620|laon,laudunum,laudunensis
Soissons|FR|49.382|3.323|soissons,suessio,augusta suessionum
Cambrai|FR|50.176|3.234|cambrai,cameracum,kamerijk,cambray,cameracensis
Arras|FR|50.291|2.778|arras,atrebatum,atrecht,atrebates
Saint-Amand|FR|50.447|3.427|saint amand,st amand,saint amand les eaux,elnone,sancti amandi,s amand
Saint-Omer|FR|50.748|2.260|saint omer,st omer,sint omaars,saint bertin,sithiu
Corbie|FR|49.908|2.511|corbie,corbeia
Amiens|FR|49.894|2.296|amiens,ambianum,samarobriva
Beauvais|FR|49.430|2.081|beauvais,bellovacum
Chartres|FR|48.447|1.488|chartres,chatres,carnotum,autricum
Fleury|FR|47.810|2.311|fleury,saint benoit sur loire,st benoit sur loire,floriacum,fleury saint benoit,s benedicti floriacensis
Orléans|FR|47.903|1.909|orleans,aurelianum,aurelianensis
Sens|FR|48.197|3.283|~sens,senones,agedincum
Auxerre|FR|47.798|3.567|auxerre,autissiodorum,altissiodorum
Dijon|FR|47.322|5.041|dijon,divio,saint benigne,st benigne
Cluny|FR|46.435|4.659|cluny,cluniacum,cluniacensis
Autun|FR|46.951|4.298|autun,augustodunum,eduorum
Nevers|FR|46.989|3.159|nevers,nivernum,noviodunum,nivernensis
Bourges|FR|47.081|2.398|bourges,biturigum,avaricum
Tours|FR|47.394|0.684|~tours,turonis,turones,saint martin de tours,st martin tours,caesarodunum
Angers|FR|47.478|-0.563|angers,andegavum,andegavensis,iuliomagus
Le Mans|FR|48.006|0.200|le mans,cenomanensis,cenomanum,subdinum
Rouen|FR|49.443|1.099|rouen,rotomagus,rothomagus,rotomagensis
Jumièges|FR|49.433|0.822|jumieges,gemeticum,gemmeticum
Mont-Saint-Michel|FR|48.636|-1.511|mont saint michel,mont st michel,mons sancti michaelis,mont michel
Fécamp|FR|49.757|0.373|fecamp,fiscannum
Limoges|FR|45.833|1.261|limoges,lemovicum,lemovices,saint martial,st martial,sancti martialis,s martialis,saint martial de limoges,augustoritum
Poitiers|FR|46.580|0.340|poitiers,pictavis,pictavium,lemonum
Angoulême|FR|45.649|0.156|angouleme,engolisma,iculisma
Bordeaux|FR|44.838|-0.579|bordeaux,burdigala,bordeaux saint seurin
Toulouse|FR|43.605|1.444|toulouse,tolosa,toulouse saint sernin,saint sernin
Moissac|FR|44.105|1.085|moissac,moissiacum
Albi|FR|43.929|2.148|~albi,albiga
Narbonne|FR|43.185|3.003|narbonne,narbo,narbo martius
Montpellier|FR|43.611|3.877|montpellier,monspessulanus,montpellier ecole de medecine,mons pessulanus
Apt|FR|43.877|5.396|~apt,apta iulia,aptensis
Arles|FR|43.677|4.628|arles,arelate,arelatensis
Marseille|FR|43.296|5.370|marseille,massilia,saint victor,marseilles
Lyon|FR|45.764|4.836|lyon,lugdunum,lyons,lugdunensis
Vienne|FR|45.525|4.874|~vienne,vienna allobrogum,viennensis
Le Puy|FR|45.043|3.885|le puy,le puy en velay,anicium,podium
Clermont|FR|45.777|3.087|clermont,clermont ferrand,claromontium,arverni,augustonemetum
La Chaise-Dieu|FR|45.315|3.690|la chaise dieu,casa dei,chaise dieu
Winchester|GB|51.063|-1.308|winchester,wintonia,wintoniensis,old minster,new minster,winchester cathedral
Canterbury|GB|51.279|1.080|canterbury,cantuaria,christ church canterbury,st augustine canterbury,durovernum
London|GB|51.507|-0.128|london,londinium,londres,londonia
Salisbury|GB|51.069|-1.795|salisbury,sarum,old sarum,sarisberia,sarisburia
Exeter|GB|50.726|-3.527|exeter,exonia,exoniensis
Worcester|GB|52.192|-2.220|worcester,wigornia,wigornensis
Oxford|GB|51.752|-1.258|oxford,oxonia,oxoniensis
Cambridge|GB|52.205|0.119|cambridge,cantabrigia,cantabrigiensis
Durham|GB|54.776|-1.575|durham,dunelmum,dunelmensis
York|GB|53.960|-1.082|york,eboracum,eboracensis
Dublin|IE|53.350|-6.260|dublin,dublinia,eblana
Santiago de Compostela|ES|42.881|-8.545|santiago de compostela,compostela,santiago,compostella,sanctus jacobus,s jacobus compostellanus,sant iago
Toledo|ES|39.862|-4.027|toledo,toletum
Silos|ES|41.961|-3.420|silos,santo domingo de silos,sancti dominici silensis
San Millán|ES|42.326|-2.866|san millan de la cogolla,san millan,emilianensis
Barcelona|ES|41.385|2.173|barcelona,barcino,barchinona
Vic|ES|41.930|2.255|~vic,vich,ausona,vicus ausonae
Ripoll|ES|42.200|2.190|ripoll,rivipollensis,ripollensis
Girona|ES|41.979|2.821|girona,gerona,gerunda
Rom|IT|41.903|12.496|rom,roma,rome,romanus,lateran,san giovanni in laterano,sankt peter rom
Montecassino|IT|41.490|13.814|montecassino,monte cassino,cassino,casinum,cassinensis,mons casinus
Benevent|IT|41.130|14.776|benevent,benevento,beneventum,beneventanus,san vincenzo al volturno,benevento sancta sophia
Bari|IT|41.117|16.871|bari,barium
Neapel|IT|40.852|14.268|neapel,napoli,naples,neapolis
Salerno|IT|40.682|14.769|salerno,salernum
Nonantola|IT|44.678|11.043|nonantola,nonantula
Bologna|IT|44.494|11.343|bologna,bononia,bologne
Verona|IT|45.438|10.992|verona,veronensis
Mailand|IT|45.464|9.190|mailand,milano,milan,mediolanum,mediolanensis,ambrosianisch
Pavia|IT|45.185|9.155|pavia,papia,ticinum
Bobbio|IT|44.770|9.384|bobbio,bobium
Padua|IT|45.407|11.877|padua,padova,patavium,padoue
Venedig|IT|45.440|12.316|venedig,venezia,venice,venetiae,venise
Cividale|IT|46.095|13.431|cividale,cividale del friuli,forum iulii,civitas austriae
Aquileia|IT|45.769|13.367|aquileia,aquileja,aquilegia,aglar
Florenz|IT|43.770|11.255|florenz,firenze,florence,florentia
Pisa|IT|43.716|10.402|~pisa,pisae
Lucca|IT|43.844|10.503|lucca,luca
Pistoia|IT|43.933|10.917|pistoia,pistorium
Siena|IT|43.318|11.331|siena,sena iulia
Ravenna|IT|44.418|12.203|ravenna
Ivrea|IT|45.466|7.875|ivrea,eporedia
Vercelli|IT|45.322|8.419|vercelli,vercellae
Turin|IT|45.070|7.687|turin,torino,augusta taurinorum
Lüttich|BE|50.633|5.567|luttich,luettich,liege,leodium,leodiensis,luik
Utrecht|NL|52.091|5.122|utrecht,traiectum,trajectum,ultraiectum
Gent|BE|51.054|3.725|gent,ghent,gand,gandavum
Brügge|BE|51.209|3.225|brugge,brugge,bruges,brugae
Brüssel|BE|50.850|4.352|brussel,bruxelles,brussels,brüssel,brussels,bruxella
Stavelot|BE|50.394|5.931|stavelot,stabulaus,stabulaum
Lund|SE|55.704|13.191|~lund,lundensis,lundia
Uppsala|SE|59.858|17.639|uppsala,upsala,upsalia
Roskilde|DK|55.642|12.080|roskilde,roskildia
Nidaros|NO|63.431|10.395|nidaros,trondheim,trondhjem,nidrosia
`;

// name | kind | lat | lon | radius (km) | directional (1/0) | aliases
const REGIONS = `
Frankreich|FR|46.6|2.5|500|1|frankreich,france,gallia,francia,galliae,franzosisch,franzosische
Deutschland|DE|51.0|10.3|450|1|deutschland,germany,germania,allemagne,deutsches reich
Italien|IT|42.5|12.5|650|1|italien,italy,italia,italie,italienisch
England|GB|52.5|-1.5|330|1|england,anglia,angleterre,englisch,grossbritannien,britannien,britain
Spanien|ES|40.0|-3.5|600|1|spanien,spain,hispania,espagne,iberische halbinsel,iberia,iberian peninsula
Österreich|AT|47.5|14.0|250|1|osterreich,oesterreich,austria,autriche
Polen|PL|52.0|19.5|350|1|polen,poland,polonia,pologne
Ungarn|HU|47.2|19.0|300|0|ungarn,hungary,hungaria,hongrie
Schweiz|CH|46.8|8.2|150|1|schweiz,switzerland,suisse,helvetia,svizzera
Niederlande|NL|52.2|5.3|150|1|niederlande,netherlands,nederland,pays bas,holland
Belgien|BE|50.6|4.6|130|0|belgien,belgium,belgique,belgica
Luxemburg|LU|49.8|6.1|40|0|luxemburg,luxembourg
Böhmen|CZ|49.9|14.7|150|0|bohmen,boehmen,bohemia,boemia,bohême,tschechien
Mähren|CZ|49.5|16.8|90|0|mahren,maehren,moravia,moravie
Schlesien|PL|51.0|16.5|150|0|schlesien,silesia,silésie,slezsko
Irland|IE|53.2|-8.0|250|1|irland,ireland,hibernia,irlande
Schottland|GB|56.8|-4.2|250|1|schottland,scotland,scotia,ecosse
Wales|GB|52.3|-3.7|100|0|wales,cambria,pays de galles
Skandinavien|SE|61.0|12.0|700|1|skandinavien,scandinavia,scandinavie
Dänemark|DK|56.0|10.0|200|0|danemark,daenemark,denmark,dania,danemark
Schweden|SE|60.0|15.0|500|1|schweden,sweden,suecia,suede
Norwegen|NO|61.0|9.0|500|1|norwegen,norway,norvegia,norvege
Portugal|PT|39.6|-8.0|250|1|portugal,portugallia
Aquitanien|FR|44.5|0.5|200|0|aquitanien,aquitaine,aquitania
Burgund|FR|47.0|4.8|150|0|burgund,burgundy,bourgogne,burgundia
Lothringen|FR|48.9|6.2|120|0|lothringen,lorraine,lotharingia,lotharingien,lotringen
Elsass|FR|48.3|7.5|80|0|elsass,alsace,alsatia
Normandie|FR|49.0|0.0|130|0|normandie,normandy,normannia,normandia
Bretagne|FR|48.2|-2.9|120|0|bretagne,brittany,britannia minor
Flandern|BE|51.0|3.3|90|0|flandern,flanders,flandre,flandria
Champagne|FR|48.9|4.2|100|0|champagne,campania francia
Languedoc|FR|43.6|3.2|130|0|languedoc,occitanie,occitania,septimania,septimanien
Provence|FR|43.9|5.8|110|0|provence,provincia
Auvergne|FR|45.5|3.2|100|0|auvergne,arvernia
Rheinland|DE|50.6|7.0|130|0|rheinland,rhineland,rhenania,rheinlande
Westfalen|DE|51.7|8.0|120|0|westfalen,westphalia,westphalie
Sachsen|DE|52.0|10.5|200|0|sachsen,saxony,saxonia,saxe,niedersachsen,lower saxony
Thüringen|DE|51.0|11.0|90|0|thuringen,thueringen,thuringia,thuringe
Franken|DE|49.8|10.0|100|0|franken,franconia,franconie,franconian
Schwaben|DE|48.2|9.3|130|0|schwaben,swabia,suabia,souabe,suevia
Bayern|DE|48.5|12.0|160|0|bayern,bavaria,baviera,baviere
Oberrhein|DE|48.5|8.0|130|0|oberrhein,upper rhine,haut rhin
Mittelrhein|DE|50.2|7.7|70|0|mittelrhein,middle rhine
Niederrhein|DE|51.5|6.5|80|0|niederrhein,lower rhine,bas rhin
Tirol|AT|47.2|11.4|90|0|tirol,tyrol,tirolo
Steiermark|AT|47.2|15.2|100|0|steiermark,styria,styrie
Kärnten|AT|46.8|14.2|80|0|karnten,kaernten,carinthia,carinthie
Lombardei|IT|45.6|9.5|100|0|lombardei,lombardy,lombardia,lombardie
Toskana|IT|43.4|11.1|100|0|toskana,tuscany,toscana,toscane,tuscia
Venetien|IT|45.5|11.8|100|0|venetien,veneto,venetia
Emilia|IT|44.6|10.8|90|0|emilia,emilia romagna,emilien,romagna
Latium|IT|41.9|12.8|80|0|latium,lazio
Zypern|CY|35.000|33.200|110|0|zypern,cyprus,chypre,cipro,cyprus island
Limousin|FR|45.700|1.600|90|0|limousin,lemosin,lemosinum
Sizilien|IT|37.6|14.2|170|0|sizilien,sicily,sicilia,sicile
Apulien|IT|41.0|16.5|120|0|apulien,puglia,apulia,pouilles
Katalonien|ES|41.8|1.7|130|0|katalonien,catalonia,catalunya,catalogne,cataluna
Kastilien|ES|41.0|-4.0|200|0|kastilien,castile,castilla,castille
Aragon|ES|41.8|-0.8|120|0|aragon,aragonien,aragonia
Galizien|ES|42.8|-8.0|100|0|galizien,galicia,galice
Ostengland|GB|52.5|0.8|90|0|east anglia,ostengland
Mitteleuropa|DE|49.0|12.0|700|0|mitteleuropa,central europe,europe centrale
`;

function parsePoint(line: string): GazetteerEntry {
  const [name, country, lat, lon, aliasText] = line.split('|');
  const raw = aliasText.split(',').map((a) => a.trim()).filter(Boolean);
  const weakNames = raw.filter((a) => a.startsWith('~')).map((a) => key(a.slice(1)));
  const aliases = [...new Set([key(name), ...raw.map((a) => key(a.replace(/^~/, '')))])].filter(Boolean);
  // an entry is weak when its own name is an ordinary word (`~apt`); weak aliases of an entry with a safe name do not count
  const weak = weakNames.includes(key(name));
  return { id: slug(name), name, kind: 'point', lat: +lat, lon: +lon, radiusKm: 0, country, aliases, directional: false, weak };
}

function parseRegion(line: string): GazetteerEntry {
  const [name, country, lat, lon, radius, directional, aliasText] = line.split('|');
  const aliases = [...new Set([key(name), ...aliasText.split(',').map((a) => key(a))])].filter(Boolean);
  return { id: slug(name), name, kind: 'region', lat: +lat, lon: +lon, radiusKm: +radius, country, aliases, directional: directional === '1', weak: false };
}

function slug(name: string): string {
  return norm(name).replace(/\s+/g, '-');
}

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

/** A line of `gazetteer-wikidata.ts`: name | latitude | longitude | Wikidata item | names. */
function parseWikidata(line: string): GazetteerEntry {
  const [name, lat, lon, qid, aliasText] = line.split('|');
  const aliases = [...new Set([key(name), ...aliasText.split(',').map((a) => key(a))])].filter(Boolean);
  return { id: slug(name), name, kind: 'point', lat: +lat, lon: +lon, radiusKm: 0, country: '', aliases, directional: false, weak: false, ...(qid ? { wikidata: qid } : {}) };
}

// the hand-written entries come first: where two entries share a name, the first wins
export const GAZETTEER: GazetteerEntry[] = [...lines(POINTS).map(parsePoint), ...lines(REGIONS).map(parseRegion), ...lines(WIKIDATA_PLACES).map(parseWikidata)];

// the Wikidata items of the hand-written entries are kept in a file of their own
const ITEMS = new Map(lines(WIKIDATA_IDS).map((l) => l.split('|') as [string, string]));
for (const e of GAZETTEER) {
  const item = e.wikidata ?? ITEMS.get(e.name);
  if (item) e.wikidata = item;
}

/** Alias (normalised) → entries that carry it. Several entries share an alias only by mistake; the first wins. */
export const ALIAS_INDEX: Map<string, GazetteerEntry> = (() => {
  const m = new Map<string, GazetteerEntry>();
  for (const e of GAZETTEER) for (const a of e.aliases) if (!m.has(a)) m.set(a, e);
  return m;
})();

/** The longest alias in words, so that the parser knows how many words to look at once. */
export const MAX_ALIAS_WORDS = Math.max(...[...ALIAS_INDEX.keys()].map((a) => a.split(' ').length));

export function entryById(id: string): GazetteerEntry | undefined {
  return GAZETTEER.find((e) => e.id === id);
}
