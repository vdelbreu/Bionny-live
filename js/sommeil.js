// Sommeil : tes nuits et tes siestes, d'après ton pouls seul (un relevé toutes les 5 min quand tu portes le bracelet).
// Reconstruit le 11/12 sur tes règles, à la place de tout l'ancien calcul :
// - pas de pouls = bracelet pas porté : on ne sait rien, ce n'est jamais du sommeil (la « nuit » que le bracelet note
//   posé sur une table ne compte pas) ;
// - sous ton pouls d'éveil (65 bpm, Réglages → Objectifs) tu dors, au-dessus tu es éveillé ; un relevé isolé au-dessus
//   est un rêve, 10 min au-dessus (ou plusieurs pics rapprochés) un éveil ;
// - ta nuit : ton plus long sommeil entre 22 h et midi. Un éveil court suivi d'un vrai rendormissement en fait partie ;
//   un petit bout de calme suivi d'un long éveil, non : tu es levé (sieste proposée s'il dure 30 min) ;
// - les phases du bracelet (profond, paradoxal) ne servent que si sa nuit recouvre au moins la moitié de la tienne.
// Pur, testé dans test/sommeil.test.js.
import { analyseNuit, sansCopies, union, total, fcRepos, cleJour, debutJour, moyenne, MIN, H, JOUR } from './sante.js';

export const SEUIL_EVEIL = 65;
const TROU = 30 * MIN;                   // plus de 30 min sans pouls : bracelet retiré
const DEBUT_NUIT = 22, FIN_NUIT = 12;     // la nuit d'un jour : de 22 h la veille à midi
const BLOC = 20 * MIN;                    // un sommeil compte à partir de 20 min

const indexDe = (fc, t) => { let a = 0, b = fc.length; while (a < b) { const m = (a + b) >> 1; if (fc[m].t < t) a = m + 1; else b = m; } return a; };
const entre = (fc, a, b) => fc.slice(indexDe(fc, a), indexDe(fc, b));
const trie = (fc = []) => (fc.every((x, i) => !i || fc[i - 1].t <= x.t) ? fc : [...fc].sort((a, b) => a.t - b.t));
const duree = x => x.e - x.s;

// Relevé par relevé : éveillé si au-dessus du seuil 10 min de suite (2 relevés) ou en plusieurs pics rapprochés (3 sur 5
// relevés en 25 min) ; un relevé isolé au-dessus est un rêve. Un creux isolé au milieu de l'éveil ne te rendort pas.
export function etatsAuSeuil(fc, seuil = SEUIL_EVEIL) {
  const haut = fc.map(x => x.v > seuil);
  const pres = (i, j) => j >= 0 && j < fc.length && Math.abs(fc[j].t - fc[i].t) <= 10 * MIN;
  const eveil = fc.map((x, i) => haut[i] && ((pres(i, i - 1) && haut[i - 1]) || (pres(i, i + 1) && haut[i + 1])));
  for (let i = 0; i + 4 < fc.length; i++) {
    if (fc[i + 4].t - fc[i].t > 25 * MIN) continue;
    const pics = [0, 1, 2, 3, 4].filter(k => haut[i + k]);
    if (pics.length >= 3) for (const k of pics) eveil[i + k] = true;
  }
  return eveil.map((e, i) => e || (pres(i, i - 1) && pres(i, i + 1) && eveil[i - 1] && eveil[i + 1]));
}

// Suites de relevés de même état ({ dort, s, e }), coupées par 30 min sans pouls (bracelet retiré)
function suites(fc, seuil) {
  const ev = etatsAuSeuil(fc, seuil), out = [];
  fc.forEach((x, i) => {
    const p = out.at(-1);
    if (p && p.dort === !ev[i] && x.t - p.dernier <= TROU) { p.dernier = x.t; p.e = x.t + 5 * MIN; }
    else out.push({ dort: !ev[i], s: x.t, e: x.t + 5 * MIN, dernier: x.t });
  });
  return out;
}

// Épisodes de sommeil, mêmes critères pour une nuit et pour une sieste :
// - des blocs de 20 min au moins sous ton pouls d'éveil ;
// - un éveil entre deux blocs en fait partie s'il dure 30 min au plus, ou 90 min au plus quand tu te rendors ensuite
//   au moins deux fois plus longtemps (et 1 h) ; un trou de pouls de plus de 30 min coupe (bracelet retiré) ;
// - à la fin, un bout de sommeil de moins de 30 min avant le dernier éveil n'en fait pas partie : tu étais levé.
// Renvoie des listes de blocs { s, e }, dans l'ordre ; seuls comptent les blocs commencés avant debutAvant.
function episodes(releves, seuil, debutAvant = Infinity) {
  const tout = suites(releves, seuil);
  const sommeils = tout.filter(x => x.dort && duree(x) >= BLOC && x.s < debutAvant);
  // porté sans interruption de x à y : aucun trou de plus de 30 min entre deux suites
  const contigus = (x, y) => { const i = tout.indexOf(x); return tout.slice(i, tout.indexOf(y)).every((z, m) => tout[i + m + 1].s - z.dernier <= TROU); };
  const out = [];
  for (const x of sommeils) {
    const e = out.at(-1), p = e?.at(-1), trou = p ? x.s - p.e : Infinity;
    if (p && contigus(p, x) && (trou <= 30 * MIN || (trou <= 90 * MIN && duree(x) >= Math.max(H, 2 * trou)))) e.push(x);
    else out.push([x]);
  }
  for (const e of out) while (e.length > 1 && duree(e.at(-1)) < 30 * MIN) e.pop();
  return out;
}
const dormi = e => e.reduce((t, x) => t + duree(x), 0);

// Ta nuit du jour cle, de 22 h la veille à midi : l'épisode où tu dors le plus, 1 h de sommeil au moins (tu peux ne
// porter le bracelet qu'une partie de la nuit).
// Renvoie { debut, fin, dort, eveil, porte } (porte : de ton premier à ton dernier relevé de la nuit), ou null.
export function nuitAuPouls(fc, cle, seuil = SEUIL_EVEIL) {
  const j = debutJour(cle), a = j - (24 - DEBUT_NUIT) * H, b = j + FIN_NUIT * H;
  const releves = entre(fc, a, b + 6 * H);
  if (!releves.length) return null;
  const nuit = episodes(releves, seuil, b).filter(e => e.at(-1).e > a).sort((x, y) => dormi(y) - dormi(x))[0];
  if (!nuit || dormi(nuit) < H) return null;
  const dort = nuit.map(x => ({ s: Math.max(x.s, a), e: x.e })), porte = entre(fc, a, Math.max(b, dort.at(-1).e));
  return { debut: dort[0].s, fin: dort.at(-1).e, dort, eveil: dort.slice(1).map((x, k) => ({ s: dort[k].e, e: x.s })),
    porte: { debut: porte[0].t, fin: porte.at(-1).t + 5 * MIN } };
}

const couperA = (segs, t) => segs.filter(x => x.s < t).map(x => (x.e > t ? { ...x, e: t } : x));
const prolongerA = (segs, t) => { const fin = Math.max(...segs.map(x => x.e)); return t > fin ? [...segs, { s: fin, e: t, k: 'asleep' }] : segs; };
const dans = (serie, a, b) => serie.filter(x => x.t >= a && x.t <= b).map(x => x.v);
// jour de la nuit à laquelle un relevé peut appartenir (de 22 h la veille à midi), ou null l'après-midi
const nuitDe = t => { const h = new Date(t).getHours(); return h >= DEBUT_NUIT ? cleJour(t + 3 * H) : h < FIN_NUIT ? cleJour(t) : null; };

// Tes nuits, datées par le jour du réveil, d'après ton pouls. Les phases du bracelet sont gardées entre tes heures si
// sa nuit recouvre la moitié de la tienne ; tes éveils dans la nuit comptent éveillés. L'heure de réveil que tu corriges
// toi-même (fiche Sommeil) passe avant.
export function nuits(d, { seuil = SEUIL_EVEIL } = {}) {
  const fc = trie(d.fc), bracelet = sansCopies(d.sommeil || []);
  const cles = new Set(fc.map(x => nuitDe(x.t)).filter(Boolean));
  const out = [];
  for (const cle of cles) {
    const p = nuitAuPouls(fc, cle, seuil);
    if (!p) continue;
    const phases = couperA(bracelet.filter(x => x.e > p.debut && x.s < p.fin).map(x => (x.s < p.debut ? { ...x, s: p.debut } : x)), p.fin);
    const avecPhases = total(union(phases)) >= .5 * (p.fin - p.debut);
    let n = analyseNuit([...(avecPhases ? phases : []), ...p.dort.map(x => ({ ...x, k: 'asleep' })), ...p.eveil.map(x => ({ ...x, k: 'awake' }))]);
    const toi = d.reveils?.[cle], finAuto = n.fin;
    let finSource = 'pouls';
    if (Number.isFinite(toi) && toi > n.debut + H && toi < n.fin + 3 * H) {
      n = analyseNuit(toi < n.finLit ? couperA(n.segs, toi) : prolongerA(n.segs, toi));
      finSource = 'toi';
    }
    const vfc = dans(d.vfc || [], n.debut - H, n.fin + 2 * H), spo2 = dans(d.spo2 || [], n.debut, n.fin);
    out.push({
      cle, ...n, porte: p.porte, finSource, finAuto,
      fcNuit: fcRepos(fc, n.debut, n.fin),
      vfcNuit: vfc.length ? Math.round(moyenne(vfc)) : null,
      spo2Nuit: spo2.length ? { moy: Math.round(moyenne(spo2)), min: Math.round(Math.min(...spo2)) } : null,
    });
  }
  return out.sort((x, y) => x.fin - y.fin);
}

// Nuit sans pouls : moins de 30 min de pouls entre 22 h la veille et midi, alors que tu as porté le bracelet dans les 14
// jours d'avant. Rien n'est deviné : la nuit n'existe pas, on dit pourquoi. 'sans pouls' si le bracelet a pourtant
// mesuré ton oxygène ou ta variabilité (il était au poignet, mais n'a pas enregistré le pouls : 9-11/12), sinon
// 'pas porte'. false s'il y a du pouls.
export function nuitNonPortee(d, cle, maintenant) {
  const j = debutJour(cle), fc = trie(d.fc), a = j - (24 - DEBUT_NUIT) * H, b = j + FIN_NUIT * H;
  if (maintenant <= j + 6 * H || !entre(fc, j - 14 * JOUR, a).length || entre(fc, a, b).length >= 6) return false;
  const mesures = [...(d.spo2 || []), ...(d.vfc || [])].filter(x => x.t >= a && x.t < b).length;
  return mesures >= 2 ? 'sans pouls' : 'pas porte';
}

// Siestes faites : celles que tu as déclarées ou confirmées, sauf si elles chevauchent une nuit (elles en font partie)
const chevauche = (liste, a, b) => liste.some(x => x.debut < b && x.fin > a);
export function siestesFaites(d, ns = []) {
  return (d.siestes || []).filter(x => !chevauche(ns, x.debut, x.fin)).map(x => ({ ...x })).sort((a, b) => a.debut - b.debut);
}

// Siestes probables, à confirmer, jamais comptées seules : mêmes critères qu'une nuit (blocs de 20 min sous ton pouls
// d'éveil, éveils courts compris), hors de tes nuits (à 30 min près), de 6 h à 22 h, 20 min de sommeil au moins (une
// sieste conseillée dure 20 à 30 min, Sleep Foundation), presque sans marcher (150 pas par heure au plus ; une heure
// absente = aucun pas). Rester assis au calme peut y ressembler : d'où la confirmation.
export function siestesProbables(d, ns, maintenant, jours = 2, seuil = SEUIL_EVEIL) {
  const faites = siestesFaites(d, ns), refusees = d.nonSiestes || [];
  const pasH = new Map();
  for (const x of d.activite || []) { const h = Math.floor(x.t / H); pasH.set(h, (pasH.get(h) || 0) + x.v); }
  const horsNuit = t => !ns.some(n => t >= n.debut - 30 * MIN && t <= n.fin + 30 * MIN);
  const jour = t => { const h = new Date(t).getHours(); return h >= 6 && h < DEBUT_NUIT; };
  const fc = trie(d.fc).filter(x => x.t > maintenant - jours * JOUR && x.t <= maintenant && jour(x.t) && horsNuit(x.t));
  return episodes(fc, seuil).filter(e => dormi(e) >= BLOC).flatMap(e => {
    const debut = e[0].s, fin = e.at(-1).e, heures = [];
    for (let h = Math.floor(debut / H); h <= Math.floor((fin - 1) / H); h++) heures.push(pasH.get(h) ?? 0);
    if (moyenne(heures) > 150 || chevauche(faites, debut, fin) || refusees.some(t => Math.abs(t - debut) < 20 * MIN)) return [];
    return [{ debut, fin, dort: dormi(e), moy: Math.round(moyenne(entre(fc, debut, fin).map(x => x.v))) }];
  });
}
