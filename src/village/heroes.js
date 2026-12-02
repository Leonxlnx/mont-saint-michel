// Hero houses: the individual houses seen in the street photographs (cook/refs/streets), keyed by OSM footprint id.
// Each entry overrides the generic style of the units of that footprint (optionally per unit, chosen by the unit centroid).
// Fields: kind ('stone'|'render'|'timber'|'shingle'), ashlar, renderTint, timber, shutters (colour|null), frame,
// shopCol, paintFront, flowers, leaded, jetty, winW, winH, bay, board (name board by the door), lantern.
import { srgb } from './mesh.js';

const NAVY = srgb(34, 44, 62), NAVY2 = srgb(42, 52, 70), SLATEBLUE = srgb(84, 98, 116), WHITE = srgb(238, 236, 228), CREAM = srgb(236, 226, 200);
const RED_T = srgb(104, 42, 34), OCHRE_T = srgb(122, 100, 66), GREEN_T = srgb(68, 88, 76), DARK_T = srgb(60, 44, 34);

export const HEROES = {
  // --- street inside the Porte du Roi (w043 / w006 / w019) -------------------------------------------------------
  // "La Porte du Roy": navy painted front with gilt fascia, lit shop; west unit stone + slate-hung top, east unit cream render
  41665132: { awning: NAVY2, kind: 'shingle', cladFrom: 2, openShop: true, jetty: 0.04, ashlar: false, shopCol: NAVY, paintFront: true, frame: srgb(40, 46, 56), shutters: null, flowers: false, shingle: srgb(120, 126, 136) },
  // cream render house with slate-blue shutters over navy shopfronts (w006 / w043 centre)
  41665136: { units: [
    { test: (c) => c[0] > 64, kind: 'stone', ashlar: false, frame: srgb(70, 50, 36), shutters: null, board: 1 },
    { test: () => true, kind: 'render', renderTint: CREAM, shopCol: NAVY2, paintFront: true, frame: WHITE, shutters: SLATEBLUE, flowers: true },
  ] },
  // La Poste / hotel reception at the foot of the Escalier de la Poste: granite, red-framed windows, name boards, lantern (w006, w009)
  948965569: { kind: 'stone', ashlar: false, frame: srgb(150, 40, 34), shutters: null, board: 1, lantern: true, flowers: true },
  // Maison de l'Artichaut over the Grande Rue passage: slate-hung gable on timber
  41667870: { kind: 'shingle', jetty: 0.25, timber: DARK_T, shingle: srgb(118, 122, 130), frame: WHITE },
  // --- Grande Rue (w005 = R07, w042, w003) ----------------------------------------------------------------------
  // first house past the Artichaut passage, west side (F05 near left): stone ground floor, timber above, ox-blood shop with bottles
  41665330: { kind: 'timber', timber: srgb(62, 46, 36), renderTint: srgb(214, 200, 170), jetty: 0.35, multiJetty: true, shopKind: 'shelves', shopCol: srgb(92, 24, 22), paintFront: false, frame: srgb(92, 24, 22), ashlar: false },
  // east side opposite (F05 near right): stone ground floor with ox-blood shopfront under a big faded canvas awning, timber above
  41665332: { squareStones: true, lichen: 0.6, stoneScale: 0.95, kind: 'timber', timber: srgb(58, 44, 34), renderTint: srgb(200, 184, 150), jetty: 0.3, multiJetty: true, shopKind: 'shelves', shopCol: srgb(96, 26, 24), paintFront: false, frame: srgb(80, 30, 26), plainFront: true, awning: srgb(176, 158, 124), awnBig: true, noLantern: true, sparse: 0.6 },
  // west side, nearest the gate: granite with tall white windows and the boutique sign
  71130485: { lichen: 0.35, stoneScale: 0.72, jambTone: [0.6, 0.56, 0.48], pent: true, plainFront: true, awning: false, noSign: true, shopKind: 'shelves', gable: false, gf: 3.6, fh: 3.1, winH: 1.7, winW: 0.85, bay: 2.1, kind: 'stone', ashlar: false, frame: WHITE, shutters: null, shopCol: srgb(96, 26, 24), paintFront: false },
  // cream render with ochre timber posts, leaded glazing, red flower boxes ("La Sirène", w042 left)
  71130483: { multiJetty: true, gf: 3.4, fh: 2.7, gable: false, kind: 'timber', timber: OCHRE_T, renderTint: srgb(236, 228, 200), leaded: true, flowers: true, jetty: 0.3, shopCol: srgb(70, 56, 34), frame: OCHRE_T, winW: 0.95, winH: 1.45, bay: 1.55 },
  // dark wooden-shingle storeys (R07 left)
  948732591: { multiJetty: true, gable: false, kind: 'shingle', shingle: srgb(110, 104, 98), jetty: 0.25, frame: WHITE, shopCol: srgb(40, 70, 50) },
  948732590: { kind: 'timber', timber: DARK_T, renderTint: WHITE, jetty: 0.35, multiJetty: true, gable: true, bay: 1.5 },
  71130481: { kind: 'stone', ashlar: false, shutters: srgb(70, 92, 78) },
  // east side: green-timbered corner house with the St James / Les Lutins shop (w042 right)
  71130480: { shopKind: 'shelves', multiJetty: true, gable: true, gf: 3.3, fh: 2.6, bay: 1.7, winW: 0.9, winH: 1.3, kind: 'timber', timber: GREEN_T, renderTint: srgb(226, 222, 210), jetty: 0.3, shopCol: GREEN_T, paintFront: true, frame: GREEN_T, awning: srgb(60, 110, 90) },
  // Auberge Saint-Pierre: red timbers, cream infill, jetties (R07 right)
  41665333: { multiJetty: true, gable: true, gf: 3.2, fh: 2.6, bay: 1.35, winW: 0.95, winH: 1.25, kind: 'timber', timber: RED_T, renderTint: srgb(240, 228, 196), jetty: 0.4, frame: RED_T, shopCol: srgb(62, 44, 34) },
  // ochre-timbered house with red windows (w042 centre)
  948973058: { multiJetty: true, gable: true, bay: 1.4, winW: 0.9, kind: 'timber', timber: OCHRE_T, renderTint: srgb(214, 190, 120), jetty: 0.35, frame: srgb(150, 40, 30) },
  948973059: { kind: 'shingle', shingle: srgb(112, 118, 128), jetty: 0.15, frame: WHITE },
  71130488: { multiJetty: true, gable: true, bay: 1.45, kind: 'timber', timber: RED_T, renderTint: CREAM, jetty: 0.4, frame: RED_T },
  948732579: { kind: 'stone', ashlar: true, frame: WHITE, shutters: SLATEBLUE },
};

export function heroFor(F, unitCentroid, allUnitCentroids) {
  const h = HEROES[F.id]; if (!h) return null;
  if (!h.units) return h;
  const xs = allUnitCentroids.map((c) => c[0]); const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  const west = unitCentroid[0] <= mid;
  return h.units.find((u) => (u.test ? u.test(unitCentroid) : u.west === west)) || h.units[0];
}
