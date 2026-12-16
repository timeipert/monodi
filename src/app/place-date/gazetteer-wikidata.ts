/**
 * Places that the source list of the Corpus Monodicum names and the hand-written gazetteer (`gazetteer.ts`) does not
 * hold. Coordinates and names come from Wikidata (https://www.wikidata.org, CC0), looked up on 2026-12-16 with
 * `scripts/build-place-wikidata.mjs` and checked by eye; the item id is kept so that an entry can be verified.
 *
 * Line format: name | latitude | longitude | Wikidata item | names that find the place (comma separated).
 *
 * To be confirmed by an editor, because the name fits more than one place: Arnstein (taken: Arnstein Abbey on the
 * Lahn), Petersberg (the monastery near Halle), Tavèrnoles (Sant Serni de Tavèrnoles in Catalonia), Moggio (Moggio
 * Udinese), Stuben (the abbey on the Moselle). "Marienberg bei Helmstedt" has the coordinates of the town.
 */
export const WIKIDATA_PLACES = `
Anagni|41.750|13.150|Q116404|Anagni,Anagnia
Anchin|50.384|3.220|Q1971381|Anchin,Abtei Saint-Sauveur d’Anchin,Anchin Abbey,abbaye Saint-Sauveur d'Anchin
Aosta|45.737|7.321|Q3367|Aosta,Aoste,Augusta Praetoria
Arezzo|43.463|11.878|Q13378|Arezzo,Arretium
Arnstein|50.310|7.852|Q880223|Arnstein,Prämonstratenserstift Arnstein,Arnstein Abbey,abbaye d'Arnstein
Avignon|43.949|4.808|Q6397|Avignon,Avignone,Avennio
Bayeux|49.279|-0.704|Q183910|Bayeux,Baiocae
Bergamo|45.695|9.670|Q628|Bergamo,Bergame,Bergomum
Bern|46.948|7.447|Q70|Bern,Berne,Berna
Besançon|47.242|6.021|Q37776|Besançon,Vesuntio
Bonn|50.735|7.102|Q586|Bonn,Bonna
Borgosesia|45.717|8.276|Q24901|Borgosesia,Burgus Sesius
Braga|41.533|-8.417|Q83247|Braga,Bracara Augusta
Brescia|45.539|10.220|Q6221|Brescia,Brixia
Burgos|42.341|-3.700|Q9580|Burgos,Burgi
Caromb|44.111|5.108|Q677953|Caromb
Catania|37.503|15.087|Q1903|Catania,Catane,Catana
Chichester|50.837|-0.779|Q207639|Chichester,Cicestria
Compiègne|49.414|2.822|Q180871|Compiègne,Compendium
Dießen|47.950|11.100|Q165501|Dießen,Dießen am Ammersee
Egmond|52.616|4.616|Q486490|Egmond
Fonte Avellana|43.471|12.727|Q978549|Fonte Avellana,Monastery of Fonte Avellana,monastère de Fonte Avellana,monastero di Fonte Avellana
Forlimpopoli|44.183|12.133|Q99940|Forlimpopoli,Forum Popilii
Fribourg|46.800|7.150|Q36378|Fribourg,Freiburg im Üechtland,Friburgo,Friburgum
Gloucester|51.865|-2.246|Q170497|Gloucester,Glevum
Györ|47.684|17.634|Q134494|Györ,Győr,Arrabona
Innichen|46.733|12.279|Q474782|Innichen,San Candido,India
Jistebnice|49.486|14.528|Q2702822|Jistebnice,Jistebnitz
Lewes|50.875|0.012|Q246884|Lewes
Lübeck|53.870|10.686|Q2843|Lübeck,Lubecca,Lubeca
Maastricht|50.867|5.683|Q1309|Maastricht,Traiectum Mosae
Malmédy|50.424|6.026|Q159838|Malmédy,Malmünd,Malmedy,Malmundaria
Marienberg bei Helmstedt|52.229|11.010||Marienberg bei Helmstedt,Kloster Marienberg Helmstedt,Marienberg Helmstedt
Meaux|48.959|2.888|Q207620|Meaux,Meldis
Meißen|51.164|13.477|Q8738|Meißen,Meissen,Misnia
Modena|44.646|10.926|Q279|Modena,Modène,Mutina
Moggio|46.410|13.195|Q53284|Moggio,Moggio Udinese,Modium Utinensium
Monza|45.584|9.274|Q6252|Monza,Modicia
Moosburg|48.467|11.933|Q31872|Moosburg,Moosburg an der Isar
Moravská Trebová|49.758|16.664|Q1000078|Moravská Trebová,Moravská Třebová
Neustadt an der Orla|50.733|11.750|Q505196|Neustadt an der Orla,Neostadium ad Orlam
Nossen|51.050|13.300|Q8751|Nossen
Novara|45.450|8.620|Q6046|Novara,Novare,Novaria
Noyon|49.581|2.999|Q49831|Noyon,Noviomum
Nürnberg|49.454|11.078|Q2090|Nürnberg,Nuremberg,Norimberga
Oberalteich|48.918|12.666|Q18629502|Oberalteich
Oosterhout|51.643|4.857|Q9858|Oosterhout
Ootmarsum|52.407|6.899|Q1615365|Ootmarsum
Origny-Sainte-Benoite|49.837|3.489|Q869426|Origny-Sainte-Benoite
Palermo|38.116|13.361|Q2656|Palermo,Palerme,Panormus
Palma de Mallorca|39.567|2.650|Q8826|Palma de Mallorca,Palma,Palma di Maiorca
Parma|44.801|10.328|Q2683|Parma,Parme
Petersberg|51.596|11.954|Q1775791|Petersberg,Augustinerchorherrenstift Petersberg (früher Lauterberg),Kloster Petersberg
Piacenza|45.050|9.700|Q13329|Piacenza,Plaisance,Placentia
Porquerolles|43.000|6.217|Q975080|Porquerolles,île de Porquerolles
Preetz|54.237|10.282|Q500171|Preetz
Quedlinburg|51.792|11.147|Q40623|Quedlinburg,Quedlinbourg,Quedlinburgum
Rheinau|47.642|8.608|Q670448|Rheinau,Benediktinerkloster Rheinau  Schweiz,Rheinau Abbey,abbaye de Rheinau,Abbazia di Rheinau,Monasterium Rinauva
Rupertsberg|49.966|7.889|Q772422|Rupertsberg
Saint-Flour|45.034|3.093|Q210763|Saint-Flour,Sanctus Florus
Saint-Quentin|49.848|3.286|Q182744|Saint-Quentin,San Quintino,Sanctus Quintinus in Viromandia
Saint-Yrieix-la-Perche|45.514|1.203|Q523015|Saint-Yrieix-la-Perche,St. Yrieix
Saint-Évroult|48.791|0.464|Q334237|Saint-Évroult,Abtei Saint-Évroult,Royal Abbey of Saint-Evroul,abbaye Royale de Saint-Évroult,abbazia di Saint-Évroult
Saintes|45.745|-0.634|Q191126|Saintes,Mediolanum Santonum
Schlägl|48.637|13.969|Q693657|Schlägl
Schäftlarn|47.985|11.457|Q506494|Schäftlarn
Sora|41.717|13.617|Q117382|Sora
Sponheim|49.846|7.726|Q693109|Sponheim
St Albans|51.755|-0.336|Q6226|St Albans,St. Albans,Villa Sancti Albani
Stuben|50.104|7.123|Q151467|Stuben,Augustinerchorfrauenstift Stuben,Kloster Stuben,couvent de Stuben
Taisten|46.769|12.114|Q2388837|Taisten,Tesido
Tavèrnoles|42.383|1.458|Q3849438|Tavèrnoles,Sant Serni de Tavèrnoles,monastère Saint-Saturnin de Tabérnolas
Tongeren|50.779|5.463|Q190113|Tongeren,Tongern,Tongres,Atuatuca Tungrorum
Tortosa|40.812|0.521|Q12812|Tortosa,Tortose
Tynemouth|55.017|-1.423|Q1755020|Tynemouth
Volterra|43.400|10.867|Q103305|Volterra,Volaterrae
Vyšší Brod|48.616|14.312|Q1019688|Vyšší Brod,Altum Vadum
Westminster|51.499|-0.133|Q189960|Westminster,Westmonasterium
Wilton|51.078|-1.856|Q10720238|Wilton,Wilton Abbey,abbaye de Wilton,abbazia di Wilton
Zwickau|50.719|12.496|Q3778|Zwickau,Cygnea
`;
