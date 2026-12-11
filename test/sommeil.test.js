import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vide, MIN, H } from '../js/sante.js';
import { nuits, nuitAuPouls, nuitNonPortee, siestesFaites, siestesProbables, SEUIL_EVEIL } from '../js/sommeil.js';

const le = (j, h, m = 0) => new Date(2026, 11, j, h, m).getTime();
const hm = t => `${String(new Date(t).getHours()).padStart(2, '0')}:${String(new Date(t).getMinutes()).padStart(2, '0')}`;
// un relevé de pouls toutes les 5 min de a à b (exclu) ; v : valeur, ou fonction de l'instant
const releves = (a, b, v) => { const out = []; for (let t = a; t < b; t += 5 * MIN) out.push({ t, v: typeof v === 'function' ? v(t) : v }); return out; };
const donnees = (fc, sommeil = []) => ({ ...vide(), fc: fc.flat().sort((x, y) => x.t - y.t), sommeil });
const nuit11 = (d, o) => nuits(d, o).find(n => n.cle === '2026-12-11');
const DORT = 52, EVEIL = 75;

test('ta nuit du 10 au 11/12 : bracelet posé dès 18 h (sa « nuit » de 18 h à 4 h ne compte pas), porté de 1 h à 11 h 30', () => {
  const d = donnees([releves(le(11, 1), le(11, 11, 30), DORT)], [{ s: le(10, 18), e: le(11, 4), k: 'core' }]);
  const n = nuit11(d);
  assert.deepEqual([hm(n.debut), hm(n.fin), n.tst], ['01:00', '11:30', 10.5 * H]);
  assert.equal(n.aDesStades, false);                              // la nuit du bracelet ne recouvre pas la tienne
  assert.deepEqual([hm(n.porte.debut), hm(n.porte.fin)], ['01:00', '11:30']);
  assert.equal(nuits(d).length, 1);
});

test('pas de pouls, pas de nuit : bracelet pas porté, rien n\'est deviné', () => {
  const d = donnees([releves(le(9, 23), le(10, 7), DORT)], [{ s: le(10, 23), e: le(11, 7), k: 'core' }]);
  assert.equal(nuit11(d), undefined);
  assert.equal(nuitNonPortee(d, '2026-12-11', le(11, 14)), 'pas porte');
  assert.equal(nuitNonPortee(d, '2026-12-10', le(11, 14)), false);           // porté cette nuit-là
  assert.equal(nuitNonPortee(donnees([]), '2026-12-11', le(11, 14)), false); // jamais porté : rien à dire
});

test('nuit du 10 au 11/12 : bracelet au poignet (oxygène mesuré) mais pouls pas enregistré, on le dit', () => {
  const d = { ...donnees([releves(le(9, 23), le(10, 7), DORT)]), spo2: [{ t: le(11, 2), v: 97 }, { t: le(11, 3), v: 98 }] };
  assert.equal(nuit11(d), undefined);
  assert.equal(nuitNonPortee(d, '2026-12-11', le(11, 14)), 'sans pouls');
});

test('sous ton pouls d\'éveil tu dors ; un relevé isolé au-dessus est un rêve', () => {
  const d = donnees([releves(le(10, 23), le(11, 7), t => (t === le(11, 3) ? 80 : DORT)), releves(le(11, 7), le(11, 8), EVEIL)]);
  const n = nuit11(d);
  assert.deepEqual([hm(n.debut), hm(n.fin), n.reveils, n.tst], ['23:00', '07:00', 0, 8 * H]);
});

test('réveillé 10 min puis rendormi : la même nuit, pas de sieste proposée', () => {
  const pic = t => (t === le(11, 4) || t === le(11, 4, 5) ? EVEIL : DORT);
  const d = donnees([releves(le(10, 23), le(11, 7), pic), releves(le(11, 7), le(11, 8), EVEIL)]);
  const ns = nuits(d), n = nuit11(d);
  assert.deepEqual([hm(n.debut), hm(n.fin), n.reveils, n.tst], ['23:00', '07:00', 1, 8 * H - 10 * MIN]);
  assert.deepEqual(siestesProbables(d, ns, le(11, 20)), []);
});

test('réveillé 45 min puis rendormi 2 h 15 : la même nuit ; rendormi 45 min seulement : levé, sieste proposée', () => {
  const longue = donnees([releves(le(10, 23), le(11, 6), DORT), releves(le(11, 6), le(11, 6, 45), EVEIL), releves(le(11, 6, 45), le(11, 9), DORT), releves(le(11, 9), le(11, 10), EVEIL)]);
  assert.deepEqual([hm(nuit11(longue).fin), nuit11(longue).reveils], ['09:00', 1]);
  const courte = donnees([releves(le(10, 23), le(11, 6), DORT), releves(le(11, 6), le(11, 6, 45), EVEIL), releves(le(11, 6, 45), le(11, 7, 30), DORT), releves(le(11, 7, 30), le(11, 10), EVEIL)]);
  assert.equal(hm(nuit11(courte).fin), '06:00');
  assert.deepEqual(siestesProbables(courte, nuits(courte), le(11, 20)).map(p => [hm(p.debut), hm(p.fin)]), [['06:45', '07:30']]);
});

test('un petit bout de calme puis un long éveil au matin : tu es levé, la nuit finit avant', () => {
  const d = donnees([releves(le(11, 0), le(11, 8), DORT), releves(le(11, 8), le(11, 8, 20), EVEIL), releves(le(11, 8, 20), le(11, 8, 40), DORT), releves(le(11, 8, 40), le(11, 10), EVEIL)]);
  assert.deepEqual([hm(nuit11(d).fin), nuit11(d).tst], ['08:00', 8 * H]);
});

test('calme avant 22 h : pas ta nuit', () => {
  const d = donnees([releves(le(10, 20), le(10, 21, 30), DORT), releves(le(10, 21, 30), le(10, 23, 30), EVEIL), releves(le(10, 23, 30), le(11, 7), DORT), releves(le(11, 7), le(11, 8), EVEIL)]);
  assert.deepEqual([hm(nuit11(d).debut), hm(nuit11(d).fin)], ['23:30', '07:00']);
});

test('bracelet mis en pleine nuit : ta nuit commence quand tu l\'as mis, c\'est dit', () => {
  const n = nuit11(donnees([releves(le(11, 3), le(11, 9), DORT), releves(le(11, 9), le(11, 9, 30), EVEIL)]));
  assert.deepEqual([hm(n.debut), hm(n.fin), hm(n.porte.debut)], ['03:00', '09:00', '03:00']);
});

test('plus de 30 min sans pouls coupent la nuit (bracelet retiré)', () => {
  const p = nuitAuPouls(donnees([releves(le(11, 0), le(11, 3), DORT), releves(le(11, 4), le(11, 8), DORT)]).fc, '2026-12-11');
  assert.deepEqual([hm(p.debut), hm(p.fin)], ['04:00', '08:00']);
});

test('phases du bracelet gardées quand sa nuit est la tienne', () => {
  const phases = [{ s: le(11, 0), e: le(11, 2), k: 'core' }, { s: le(11, 2), e: le(11, 3), k: 'deep' }, { s: le(11, 3), e: le(11, 4), k: 'rem' }, { s: le(11, 4), e: le(11, 8), k: 'core' }];
  const n = nuit11(donnees([releves(le(11, 0), le(11, 8), DORT), releves(le(11, 8), le(11, 9), EVEIL)], phases));
  assert.equal(n.aDesStades, true);
  assert.deepEqual([n.stades.deep, n.stades.rem, n.tst], [H, H, 8 * H]);
});

test('ton pouls d\'éveil se règle : 65 par défaut', () => {
  const d = donnees([releves(le(11, 0), le(11, 8), DORT), releves(le(11, 8), le(11, 9), EVEIL)]);
  assert.equal(SEUIL_EVEIL, 65);
  assert.equal(nuit11(d, { seuil: 50 }), undefined);                       // à 50, un pouls de 52 est l'éveil
});

test('heure de réveil corrigée par toi : elle passe avant ton pouls', () => {
  const d = donnees([releves(le(10, 23), le(11, 7), DORT), releves(le(11, 7), le(11, 8), EVEIL)]);
  d.reveils = { '2026-12-11': le(11, 6, 30) };
  const n = nuit11(d);
  assert.deepEqual([hm(n.fin), n.finSource, hm(n.finAuto)], ['06:30', 'toi', '07:00']);
});

test('siestes : déclarée ou confirmée, sauf si elle chevauche une nuit ; proposée après 30 min sous ton seuil sans marcher', () => {
  const d = donnees([releves(le(10, 23), le(11, 7), DORT), releves(le(11, 7), le(11, 14), EVEIL), releves(le(11, 14), le(11, 14, 40), DORT), releves(le(11, 14, 40), le(11, 16), EVEIL)]);
  d.siestes = [{ debut: le(11, 6), fin: le(11, 7), source: 'confirmee' }, { debut: le(10, 15), fin: le(10, 15, 30), source: 'declaree' }];
  const ns = nuits(d);
  assert.deepEqual(siestesFaites(d, ns).map(x => hm(x.debut)), ['15:00']);
  assert.deepEqual(siestesProbables(d, ns, le(11, 20)).map(p => [hm(p.debut), hm(p.fin)]), [['14:00', '14:40']]);
  d.activite = [{ t: le(11, 14), v: 900, dist: 0, cal: 0 }];
  assert.deepEqual(siestesProbables(d, ns, le(11, 20)), []);                 // tu marchais
});

test("sieste l'après-midi, mêmes critères qu'une nuit : 20 min sous ton pouls d'éveil suffisent, un court éveil n'y coupe rien", () => {
  const nuit = [releves(le(10, 23), le(11, 7), DORT), releves(le(11, 7), le(11, 13), EVEIL)];
  const courte = donnees([...nuit, releves(le(11, 13), le(11, 13, 25), DORT), releves(le(11, 13, 25), le(11, 16), EVEIL)]);
  assert.deepEqual(siestesProbables(courte, nuits(courte), le(11, 20)).map(p => [hm(p.debut), hm(p.fin)]), [['13:00', '13:25']]);
  const coupee = donnees([...nuit, releves(le(11, 13), le(11, 13, 30), DORT), releves(le(11, 13, 30), le(11, 13, 40), EVEIL),
    releves(le(11, 13, 40), le(11, 14, 20), DORT), releves(le(11, 14, 20), le(11, 16), EVEIL)]);
  assert.deepEqual(siestesProbables(coupee, nuits(coupee), le(11, 20)).map(p => [hm(p.debut), hm(p.fin), p.dort]), [['13:00', '14:20', 70 * MIN]]);
});
