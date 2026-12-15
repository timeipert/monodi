import type { Source } from '../api.service';

/**
 * Invented sources for the demo button of the place-and-date lab. The texts imitate the many ways catalogues write
 * places and dates (German, Latin, English; hedges; alternatives; regions; open ends). The shelfmarks are made up and
 * do not name real manuscripts.
 */
function demo(i: number, quellensigle: string, herkunftsort: string, herkunftsregion: string, datierung: string): Source {
  return {
    id: `demo-${i}`, quellensigle, herkunftsort, herkunftsregion, herkunftsinstitution: '', ordenstradition: '', quellentyp: '',
    bibliotheksort: '', bibliothek: '', bibliothekssignatur: '', kommentar: '', datierung,
  };
}

export const DEMO_SOURCES: Source[] = [
  demo(1, 'Demo A1', 'St. Gallen', '', 'um 1000'),
  demo(2, 'Demo A2', 'Einsiedeln', '', '10. Jh., 2. Hälfte'),
  demo(3, 'Demo B1', 'Limoges (Saint-Martial)', 'Aquitanien', 's. XI in.'),
  demo(4, 'Demo B2', 'Limoges', '', 'ca. 1000-1025'),
  demo(5, 'Demo C1', 'Winchester', '', '1. Hälfte 11. Jh.'),
  demo(6, 'Demo D1', 'Laon', '', 'Ende 12. Jh.'),
  demo(7, 'Demo D2', 'Cambrai oder Arras', '', 'um 1250'),
  demo(8, 'Demo E1', 'Magdeburg?', 'Sachsen', 'vor 1350 (?)'),
  demo(9, 'Demo F1', 'Santo Domingo de Silos', '', 'saec. XI ex.'),
  demo(10, 'Demo F2', 'Benevent', '', '1100–1125'),
  demo(11, '', '', 'Nordfrankreich', '13th century'),
  demo(12, 'Demo G1', '', 'Süddeutschland', '14./15. Jh.'),
  demo(13, 'Demo G2', 'bei Salzburg', '', 'nach 1200'),
  demo(14, 'Demo H1', 'wohl Reichenau', '', '1280/90'),
  demo(15, 'Demo H2', 'Metz', '', 'Mitte 12. Jahrhundert'),
  demo(16, 'Demo I1', 'Atlantis', '', 'unbekannt'),
  demo(17, 'Demo I2', 'Prag', '', '12.03.1370'),
  demo(18, 'Demo J1', '', 'Oberitalien', '1270er Jahre'),
  demo(19, 'Demo J2', 'Kloster Cluny', '', 'Wende vom 12. zum 13. Jh.'),
  demo(20, 'Demo K1', 'Lund', '', 'ca. 1150'),
  demo(21, 'Demo K2', 'Köln / Lüttich', '', '2. Hälfte 13. Jh.'),
  demo(22, 'Demo K3', 'Canterbury', '', 'Anfang 14. Jh. (nach 1300?)'),
].map((s, i) => (i === 10 ? { ...s, quellensigle: 'Demo C2' } : s));
