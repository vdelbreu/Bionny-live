// Coach : transforme tes données en conseils courts et concrets. Aucune invention : chaque phrase s'appuie sur une
// mesure du bracelet ou une règle reconnue (OMS : 150 min d'effort par semaine ; ACSM : effort modéré dès 64 % de la
// FC max, intense dès 77 %), et dit quand les données manquent. Pur, testé dans test/coach.test.js.
import { duree, cleJour, debutJour, moyenne, ecartType, recuperation, norm, MIN, JOUR } from './sante.js';
import { siestesFaites } from './sommeil.js';
import { repere, joursPasses, decalerJour, comparerSemaines } from './stats.js';

export const OBJECTIF_EFFORT = 150;     // minutes par semaine (OMS)
const LATENCE = 15;                      // minutes pour s'endormir, valeur habituelle

/* ---------- Outils ---------- */

const minutesDuJour = t => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
const depuis18h = t => (minutesDuJour(t) + 6 * 60) % 1440;
const mediane = v => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };
export const heure = m => { const t = ((Math.round(m) % 1440) + 1440) % 1440; return `${Math.floor(t / 60)} h ${String(t % 60).padStart(2, '0')}`; };
export const minutesHHMM = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const nf = n => Math.round(n).toLocaleString('fr-FR');
const nuits7 = c => c.ns.filter(n => n.tst && n.fin > c.maintenant - 7 * JOUR);

/* ---------- Sommeil : besoin de cette nuit et heure de coucher ---------- */

// D'après les références : 7 à 9 h par nuit entre 18 et 25 ans (National Sleep Foundation, 2015) ; une dette se
// rattrape en dormant un peu plus plusieurs nuits de suite, en se couchant plus tôt plutôt qu'en se levant plus tard
// (Sleep Foundation). D'où :
//   besoin  = ton objectif + un quart de la dette de tes 7 dernières nuits, au plus 1 h (9 h au plus pour 8 h) ;
//   coucher = lever du lendemain − besoin − tes éveils habituels dans la nuit (mesurés) − 15 min pour t'endormir.
// Le lever dépend de tes cours : il est réglé par jour de la semaine, sinon c'est la médiane de tes réveils.
// Les « cycles de 90 min » des calculateurs en ligne ne sont pas utilisés : leur durée varie trop selon les
// personnes et les nuits, et aucune étude solide ne les appuie.
export const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
// Matin visé : demain, sauf en pleine nuit (avant 5 h) où c'est ce matin
export function matinSuivant(maintenant) {
  const d = new Date(maintenant), demain = d.getHours() >= 5;
  if (demain) d.setDate(d.getDate() + 1);
  return { jour: d.getDay(), nom: JOURS[d.getDay()], demain };
}
const RATTRAPAGE_MAX = 60;
const NUIT_MIN = 7 * 60 * MIN;    // 7 h : minimum conseillé par nuit de 18 à 25 ans (NSF)
const vers18h = m => ((m - 18 * 60) % 1440 + 1440) % 1440;   // minutes depuis 18 h : le soir et la nuit restent dans l'ordre
export function planSommeil(c) {
  const obj = c.R.objectif * MIN, nuits = nuits7(c);
  const moy = nuits.length ? moyenne(nuits.map(n => n.tst)) : null;
  // Siestes acceptées : à sommeil total égal sur 24 h, nuit + sieste vaut la nuit seule (Lo et al., Sleep 2020). Celles
  // d'avant ton dernier réveil réduisent ta dette ; celles d'aujourd'hui, depuis ton réveil, réduisent ce qu'il te faut
  // cette nuit, sans descendre sous 7 h (minimum conseillé par nuit de 18 à 25 ans, NSF) ni sous ton objectif s'il est
  // plus bas.
  const reveil = nuits.at(-1)?.fin ?? c.maintenant - JOUR;
  const faites = siestesFaites(c.D || {}, c.ns).filter(x => x.fin > c.maintenant - 7 * JOUR && x.fin <= c.maintenant);
  const somme = l => l.reduce((a, x) => a + x.fin - x.debut, 0);
  const siestesAvant = somme(faites.filter(x => x.fin <= reveil)), siesteJour = somme(faites.filter(x => x.debut >= reveil));
  const siestes = siestesAvant + siesteJour, derniereSieste = faites.filter(x => x.debut >= reveil).at(-1)?.fin ?? null;
  const dette = Math.max(0, nuits.reduce((a, n) => a + obj - n.tst, 0) - siestesAvant);
  const rattrapage = Math.min(RATTRAPAGE_MAX, Math.round(dette / MIN / 4 / 5) * 5) * MIN;
  const besoin = Math.max(Math.min(obj, NUIT_MIN), obj + rattrapage - siesteJour);
  const eveil = nuits.length ? Math.min(45, Math.max(0, Math.round(mediane(nuits.map(n => (n.fin - n.debut - n.tst) / MIN))))) : 0;
  const matin = matinSuivant(c.maintenant);
  const levers = nuits.map(n => minutesDuJour(n.fin));
  const habituel = levers.length ? Math.round(mediane(levers) / 5) * 5 : null;
  // le réveil de l'app Horloge (collé dans Réveil) du matin visé passe avant ton heure de lever réglée
  const horloge = (c.R.horloge?.t || []).find(t => t > c.maintenant && t - c.maintenant < JOUR && new Date(t).getDay() === matin.jour);
  const regle = horloge ? `${String(new Date(horloge).getHours()).padStart(2, '0')}:${String(new Date(horloge).getMinutes()).padStart(2, '0')}` : c.R.leverJours?.[matin.jour] ?? c.R.reveil ?? null;
  const lever = regle ? minutesHHMM(regle) : habituel;
  const base = { besoin, dette, rattrapage, moyenne: moy, siestes, siesteJour, siesteTardive: false, eveil, lever, habituel, matin, nuits: nuits.length, source: horloge ? 'horloge' : regle ? 'reglage' : 'habitude' };
  if (lever == null) return { ...base, coucher: null, avance: 0, tard: false, possible: null };
  const coucher = Math.round((lever - besoin / MIN - eveil - LATENCE) / 5) * 5;
  // avance sur ton endormissement habituel : au-delà d'1 h, le corps n'a pas encore sommeil, il faut l'y aider
  const endormis = nuits.map(n => vers18h(minutesDuJour(n.debut)));
  const avance = endormis.length ? Math.max(0, mediane(endormis) - vers18h(coucher + LATENCE)) : 0;
  // déjà passé l'heure : on dit combien de sommeil reste possible avant le lever
  const now = vers18h(minutesDuJour(c.maintenant)), lever18 = vers18h(lever);
  const tard = now > vers18h(coucher) && now < lever18;
  const possible = tard ? Math.max(0, lever18 - now - LATENCE - eveil) * MIN : null;
  // sieste finie moins de 8 h avant ton coucher : elle peut gêner ton endormissement (Sleep Foundation)
  const siesteTardive = derniereSieste != null && vers18h(coucher) - vers18h(minutesDuJour(derniereSieste)) < 8 * 60;
  return { ...base, coucher, avance, tard, possible, siesteTardive };
}

/* ---------- Effort : minutes au sens de l'OMS ---------- */

// Relevés automatiques : chaque relevé vaut jusqu'au suivant (10 min au plus). Les séances de sport que tu déclares
// (le bracelet n'est pas porté au sport) s'ajoutent ; pendant leur durée, on ignore les relevés pour ne pas compter
// deux fois. L'effort intense compte double (OMS).
export function effort(c, debut, fin) {
  const seances = (c.D.seances || []).filter(s => s.fin > debut && s.debut < fin);
  const dansSeance = t => seances.some(s => t >= s.debut && t <= s.fin);
  const fc = c.D.fc.filter(x => x.t >= debut && x.t < fin && !dansSeance(x.t));
  let moderes = 0, intenses = 0;
  for (let i = 0; i < fc.length; i++) {
    const dt = Math.min((fc[i + 1]?.t ?? fc[i].t + 5 * MIN) - fc[i].t, 10 * MIN) / MIN;
    const p = fc[i].v / c.fcmax;
    if (p >= .77) intenses += dt; else if (p >= .64) moderes += dt;
  }
  for (const s of seances) { moderes += s.effort?.moderes ?? 0; intenses += s.effort?.intenses ?? 0; }
  return { moderes: Math.round(moderes), intenses: Math.round(intenses), total: Math.round(moderes + 2 * intenses) };
}
export const effortSemaine = c => effort(c, debutJour(decalerJour(cleJour(c.maintenant), -6)), c.maintenant);
export const seuilsEffort = fcmax => ({ modere: Math.round(.64 * fcmax), intense: Math.round(.77 * fcmax) });

/* ---------- Conseil du jour ---------- */

export function conseilJour(c) {
  const rec = recuperation(c.ns, c.R.objectif, c.maintenant);
  const reste = Math.max(0, OBJECTIF_EFFORT - effortSemaine(c).total);
  if (!rec) return { niveau: 'info', titre: 'Synchronise après ta nuit', phrase: "Sans ta dernière nuit, je ne peux pas juger ta récupération. Synchronise le bracelet le matin.", rec };
  if (rec.niveau === 'bas') return { niveau: 'bas', titre: 'Journée calme', phrase: 'Ton corps récupère mal : marche tranquille et étirements, pas de séance intense aujourd\'hui.', rec };
  if (rec.niveau === 'moyen') {
    return { niveau: 'moyen', titre: 'Effort modéré', rec,
      phrase: reste ? `Une séance facile de 30 à 40 min (footing lent, vélo, natation) : il te manque ${reste} min d'effort cette semaine.` : 'Ton compte d\'effort de la semaine est fait : marche ou séance légère.' };
  }
  return { niveau: 'ok', rec, titre: reste ? 'Bonne journée pour du sport' : 'En forme',
    phrase: reste ? `Tu as bien récupéré : c'est le moment d'une vraie séance (course, foot, vélo, salle). Il te manque ${reste} min cette semaine.`
      : 'Objectif d\'effort de la semaine atteint : séance au choix ou repos actif.' };
}

/* ---------- Ta semaine ---------- */

export function semaine(c) {
  const nuits = nuits7(c), couchers = nuits.map(n => depuis18h(n.debut));
  // décalage du week-end : lever moyen samedi et dimanche face aux autres jours
  const levers = j => nuits.filter(n => j(new Date(n.fin).getDay())).map(n => minutesDuJour(n.fin));
  const we = levers(d => d === 0 || d === 6), sem = levers(d => d > 0 && d < 6);
  return {
    nuits: nuits.length,
    tst: nuits.length ? moyenne(nuits.map(n => n.tst)) : null,
    coucher: couchers.length ? moyenne(couchers) - 6 * 60 : null,
    regularite: couchers.length >= 3 ? ecartType(couchers) : null,
    decalageWeekend: we.length && sem.length ? moyenne(we) - moyenne(sem) : null,
    rhr: comparerSemaines(c.J, c.maintenant, j => j.rhr),
    pas: comparerSemaines(c.J, c.maintenant, j => j.pas, true),
    effort: effortSemaine(c),
  };
}

/* ---------- Phrases d'explication selon le cas ---------- */

export function phraseCoeur(v, r) {
  if (v == null) return 'Pas de mesure cette nuit.';
  if (!r) return 'Je la comparerai à ta normale dès 5 nuits mesurées.';
  if (v >= r.moy + 5) return 'Nettement plus haute que d\'habitude : manque de sommeil, alcool, stress ou rhume qui arrive. Lève le pied.';
  if (v > r.haut) return 'Un peu plus haute que d\'habitude : surveille ton sommeil ces prochains jours.';
  if (v < r.bas) return 'Plus basse que d\'habitude : bon signe de récupération.';
  return 'Normale pour toi. Basse et stable, c\'est le signe d\'un cœur en forme.';
}

// Version courte pour les tuiles, mêmes seuils que phraseCoeur et phraseSommeil
export function etatCoeur(v, r) {
  if (v == null) return { niveau: null, court: 'pas de mesure cette nuit' };
  if (!r) return { niveau: null, court: 'ta normale dès 5 nuits' };
  if (v >= r.moy + 5) return { niveau: 'bas', court: "plus haut que d'habitude" };
  if (v > r.haut) return { niveau: 'moyen', court: 'un peu haut' };
  if (v < r.bas) return { niveau: 'ok', court: 'plus bas, bon signe' };
  return { niveau: 'ok', court: 'normal pour toi' };
}
export function etatSommeil(n, plan) {
  if (!n) return { niveau: null, court: 'pas de nuit' };
  const ecart = n.tst - (plan.besoin - plan.rattrapage);
  return ecart >= -15 * MIN ? { niveau: 'ok', court: 'objectif atteint' }
    : ecart >= -60 * MIN ? { niveau: 'moyen', court: 'un peu court' } : { niveau: 'bas', court: 'nuit courte' };
}

// comparée à ton objectif (le rattrapage de dette ne compte que pour l'heure de coucher)
export function phraseSommeil(n, plan) {
  if (!n) return 'Pas de nuit enregistrée : garde le bracelet la nuit et synchronise le matin.';
  const ecart = n.tst - (plan.besoin - plan.rattrapage);
  if (ecart >= -15 * MIN) return 'Nuit complète : tu as atteint ton objectif.';
  if (ecart >= -60 * MIN) return 'Un peu court : la concentration baisse souvent en fin de journée.';
  return 'Nuit courte : ta concentration et ton humeur en pâtissent. Couche-toi plus tôt ce soir.';
}

export function phrasePas(pas, objectif, enCours) {
  if (pas == null) return 'Pas encore de pas reçus aujourd\'hui.';
  if (pas >= objectif) return 'Objectif atteint, bravo.';
  if (!enCours) return `${nf(objectif - pas)} pas sous ton objectif.`;
  const h = new Date().getHours();
  return h >= 17 ? `Encore ${nf(objectif - pas)} pas : une marche de ${Math.ceil((objectif - pas) / 100)} min suffit.` : 'Journée en cours : 10 min de marche après le déjeuner aident beaucoup.';
}

/* ---------- Questions au coach ---------- */

export const SUGGESTIONS = [
  ['jour', "Je fais quoi aujourd'hui ?"],
  ['coucher', 'À quelle heure me coucher ?'],
  ['sport', 'Je fais du sport ?'],
  ['energie', 'Pourquoi je suis fatigué ?'],
  ['sommeil', 'Comment je dors ?'],
  ['coeur', 'Mon cœur va bien ?'],
  ['semaine', 'Ma semaine'],
  ['mieuxDormir', 'Comment mieux dormir ?'],
];

const REGLES = [
  ['coucher', /(coucher|ce soir|quelle heure|reveil|lever|combien d.?heures)/],
  ['mieuxDormir', /(mieux dormir|astuce|m.?endormir|insomni|conseil.*(dorm|sommeil))/],
  ['energie', /(fatigu|creve|energie|epuis|pas en forme|coup de barre)/],
  ['sport', /(sport|entrain|courir|course|muscu|seance|cardio|bouger|velo|foot|salle|effort)/],
  ['sommeil', /(dormi|dors|dormir|sommeil|nuit|profond|paradoxal|reve)/],
  ['coeur', /(coeur|\bfc\b|pouls|cardiaque|bpm|tension)/],
  ['pas', /(\bpas\b.*(jour|aujourd|fait|combien)|nombre de pas|marche|\bkm\b|distance)/],
  ['semaine', /(semaine|bilan|global|resume|tendance|mois|progres|evolution)/],
  ['oxygene', /(oxygen|spo2|saturation|respir)/],
  ['stress', /(stress|variabilit|hrv|vfc)/],
  ['calories', /(calorie|kcal|manger|poids|maigrir)/],
  ['jour', /(aujourd|quoi faire|programme|journee)/],
];
export function detecter(texte) {
  const t = norm(texte).replace(/['’]/g, ' ');
  return REGLES.find(([, r]) => r.test(t))?.[0] ?? 'aide';
}

const derniereNuit = c => { const n = c.ns.filter(x => x.tst).at(-1); return n && c.maintenant - n.fin < 20 * 3600e3 ? n : null; };
const NIVEAU = { ok: 'bonne', moyen: 'moyenne', bas: 'faible' };
const phraseCoucher = p => p.tard ? `**au lit maintenant** (encore ${duree(p.possible)} de sommeil possible)` : `**au lit vers ${heure(p.coucher)}**`;
// Plus ou moins que ton objectif, et pourquoi : moyenne et dette de tes dernières nuits
const phraseSieste = p => (p.siesteJour ? ` Ta sieste d'aujourd'hui (${duree(p.siesteJour)}) compte : il te faut d'autant moins cette nuit, 7 h au moins.` : '')
  + (p.siesteTardive ? " Elle a fini moins de 8 h avant ton coucher : tu mettras peut-être plus de temps à t'endormir." : '');
export const phraseBesoin = (p, objectif) => phraseBesoinNuit(p, objectif) + phraseSieste(p);
const phraseBesoinNuit = (p, objectif) => {
  const semaine = p.moyenne == null ? '' : ` : tes ${p.nuits} dernières nuits font ${duree(p.moyenne)} en moyenne${p.siestes ? ` (+ ${duree(p.siestes)} de siestes)` : ''}`;
  if (p.besoin > objectif) return `Vise **${duree(p.besoin)}**, plus que tes ${duree(objectif)}${semaine}, il te manque ${duree(p.dette)}.`;
  if (p.besoin < objectif) return `Vise **${duree(p.besoin)}**, moins que tes ${duree(objectif)} grâce à ta sieste${semaine}.`;
  return p.moyenne == null ? `Vise **${duree(p.besoin)}** de sommeil, ton objectif.` : `**${duree(p.besoin)}** suffisent${semaine}, tu es à jour.`;
};
export const phraseAvance = p => p.avance >= 60 && !p.tard
  ? "C'est bien plus tôt que d'habitude : coupe les écrans et tamise la lumière 1 h avant, ça aide à s'endormir." : '';
const signeBpm = d => Math.abs(d) < 1 ? 'stable' : `${d > 0 ? '+' : ''}${Math.round(d)} bpm sur une semaine`;

// Réponses courtes : 3 lignes au plus, l'essentiel en premier (il ne lit pas les pavés)
const REPONSES = {
  jour(c) {
    const cj = conseilJour(c), plan = planSommeil(c), n = derniereNuit(c);
    const soir = plan.coucher == null ? '' : plan.tard ? ', **au lit maintenant**' : `, **au lit vers ${heure(plan.coucher)}** ce soir`;
    return [
      `**${cj.titre}** aujourd'hui${soir}.`,
      n ? `Cette nuit : ${duree(n.tst)} de sommeil, récupération ${NIVEAU[cj.rec?.niveau] ?? 'non calculée'}.` : "Synchronise le bracelet pour que j'aie ta dernière nuit.",
      cj.phrase,
    ];
  },

  coucher(c) {
    const p = planSommeil(c);
    if (p.coucher == null) return ["Dis-moi à quelle heure tu te lèves (carte Sommeil, sur Aujourd'hui) et je calcule ton heure de coucher."];
    return [
      p.tard ? `Il est l'heure : **va te coucher maintenant**, tu peux encore dormir ${duree(p.possible)} avant ton lever à ${heure(p.lever)}.`
        : `Ce soir, **au lit vers ${heure(p.coucher)}**, pour te lever à ${heure(p.lever)}.`,
      phraseBesoin(p, c.R.objectif * MIN),
      phraseAvance(p),
    ];
  },

  sommeil(c) {
    const n = derniereNuit(c), s = semaine(c), obj = c.R.objectif * MIN;
    if (!s.nuits) return ['Aucune nuit ces 7 derniers jours : garde le bracelet la nuit et synchronise le matin.'];
    return [
      n ? `Cette nuit : **${duree(n.tst)}**, ${etatSommeil(n, planSommeil(c)).court}.` : `Sur ${s.nuits} nuits : **${duree(s.tst)}** en moyenne.`,
      n ? `Sur ${s.nuits} nuit${s.nuits > 1 ? 's' : ''} : ${duree(s.tst)} en moyenne, endormi vers ${heure(s.coucher)}${planSommeil(c).siestes ? `, plus ${duree(planSommeil(c).siestes)} de siestes` : ''}.` : '',
      s.tst < obj - 30 * MIN ? 'Tu dors moins que ton objectif : avance ton coucher de 30 min.'
        : s.regularite > 45 ? `Tes horaires bougent beaucoup (± ${Math.round(s.regularite)} min) : vise la même heure chaque soir.` : 'Bon rythme, continue comme ça.',
    ];
  },

  sport(c) {
    const cj = conseilJour(c), e = effortSemaine(c), s = semaine(c);
    return [
      `**${cj.titre}** aujourd'hui. Cette semaine : **${e.total} / ${OBJECTIF_EFFORT} min** d'effort.`,
      cj.phrase,
      e.total < 30 && s.pas.cette?.moy > 7000 ? 'Tu marches beaucoup, mais ton cœur monte rarement : 2 ou 3 séances de cardio feraient la différence.'
        : e.total < OBJECTIF_EFFORT ? "Sport fait sans le bracelet ? Ajoute-le dans la tuile Effort, sur Aujourd'hui." : '',
    ];
  },

  energie(c) {
    const s = semaine(c), p = planSommeil(c), cj = conseilJour(c), e = effortSemaine(c);
    const causes = [];
    if (p.dette >= 60 * MIN) causes.push(`Tu as **${duree(p.dette)} de sommeil en retard** sur 7 nuits.`);
    if (s.coucher != null && s.coucher > 30 && s.coucher < 6 * 60) causes.push(`Tu t'endors tard (vers ${heure(s.coucher)}) : le réveil coupe ta fin de nuit.`);
    if (s.regularite > 45) causes.push(`Tes horaires varient de ± ${Math.round(s.regularite)} min : ton horloge interne se dérègle.`);
    if (s.decalageWeekend > 90) causes.push(`Tu te lèves ${duree(Math.round(s.decalageWeekend / 5) * 5 * MIN)} plus tard le week-end : un petit décalage horaire chaque semaine.`);
    if (cj.rec?.raisons.some(r => /FC de repos/.test(r.texte) && r.niveau !== 'ok')) causes.push('Ton cœur au repos est plus haut que d\'habitude : fatigue, stress, alcool ou début de maladie.');
    if (e.total < 30) causes.push('Presque pas d\'effort cette semaine : bouger donne de l\'énergie, pas l\'inverse.');
    if (!causes.length) return ['Rien d\'anormal dans tes données : sommeil, rythme et cœur sont bons.', "Regarde l'alimentation, l'eau et ta charge de travail. Si ça dure plus de 2 semaines, vois un médecin."];
    return causes.slice(0, 3);   // de la plus forte à la plus faible
  },

  coeur(c) {
    const n = derniereNuit(c), auj = cleJour(c.maintenant);
    const r = repere(c.J, decalerJour(auj, n ? 0 : 1), j => j.rhr);
    const v = n?.fcNuit?.repos ?? [...c.J.values()].reverse().find(j => j.rhr != null)?.rhr ?? null;
    if (v == null) return ['Pas encore de cœur au repos : il faut une nuit mesurée.'];
    const lignes = [`Cœur au repos : **${v} bpm**${r ? ` (ta normale : ${Math.round(r.bas)} à ${Math.round(r.haut)})` : ''}. ${phraseCoeur(v, r)}`];
    // tendance sur 30 jours : moyenne des 7 premiers jours face aux 7 derniers
    const serie = joursPasses(30, c.maintenant).map(k => c.J.get(k)?.rhr).filter(Number.isFinite);
    const d = serie.length >= 14 ? moyenne(serie.slice(-7)) - moyenne(serie.slice(0, 7)) : null;
    lignes.push(d == null ? 'Entre 50 et 70 bpm au repos, c\'est courant ; plus bas, c\'est souvent un cœur entraîné.'
      : d <= -2 ? `Il a baissé de ${Math.round(-d)} bpm en un mois : ta forme progresse.`
      : d >= 3 ? `Il a monté de ${Math.round(d)} bpm en un mois : plus de sommeil et moins d'alcool aident.` : 'Stable sur le mois.');
    if (v >= (r?.moy ?? 999) + 10) lignes.push('S\'il reste aussi haut plusieurs jours ou si tu te sens mal, vois un médecin.');
    return lignes;
  },

  pas(c) {
    const auj = cleJour(c.maintenant), j = c.J.get(auj), s = semaine(c);
    const pas = Math.max(j?.pas ?? 0, c.pasDirect?.cle === auj ? c.pasDirect.pas : 0);
    return [`Aujourd'hui : **${nf(pas)} pas** sur ${nf(c.R.objectifPas)}. ${phrasePas(pas, c.R.objectifPas, true)}`,
      s.pas.cette ? `Moyenne sur 7 jours : ${nf(s.pas.cette.moy)} pas par jour.` : ''];
  },

  semaine(c) {
    const s = semaine(c), p = planSommeil(c);
    return [
      s.effort.total < OBJECTIF_EFFORT / 2 ? 'Ta priorité : **2 ou 3 séances** où ton cœur monte vraiment.'
        : s.tst != null && s.tst < c.R.objectif * MIN - 30 * MIN ? 'Ta priorité : **dormir plus**, en avançant ton coucher.' : '**Belle semaine**, garde ce rythme.',
      s.nuits ? `Sommeil : ${duree(s.tst)} par nuit, endormi vers ${heure(s.coucher)}${p.dette >= 30 * MIN ? `, ${duree(p.dette)} de retard` : ''}.` : 'Sommeil : pas de nuit cette semaine.',
      `Activité : ${s.pas.cette ? `${nf(s.pas.cette.moy)} pas par jour, ` : ''}${s.effort.total} min d'effort sur ${OBJECTIF_EFFORT}${s.rhr.cette ? `. Cœur au repos : ${Math.round(s.rhr.cette.moy)} bpm${s.rhr.ecart != null ? `, ${signeBpm(s.rhr.ecart)}` : ''}` : ''}.`,
    ];
  },

  mieuxDormir(c) {
    const s = semaine(c), p = planSommeil(c), conseils = [];
    if (s.regularite > 45 || s.decalageWeekend > 90) conseils.push('**Des horaires réguliers**, moins d\'1 h d\'écart d\'un jour à l\'autre : chez les étudiants, c\'est lié à de meilleurs résultats.');
    if (p.avance >= 60) conseils.push(`**Écrans coupés et lumière tamisée** 1 h avant ${heure(p.coucher)} : ton corps a l'habitude de s'endormir plus tard.`);
    conseils.push('**Lumière du jour le matin**, écrans en mode nuit le soir.', '**Pas de café après 14 h**, chambre fraîche et sombre.');
    return conseils.slice(0, 3);
  },

  oxygene(c) {
    const v = [...c.J.values()].filter(j => j.nuit?.spo2Nuit).slice(-7);
    if (!v.length) return ["Pas encore de mesure d'oxygène la nuit."];
    const moy = Math.round(moyenne(v.map(j => j.nuit.spo2Nuit.moy))), min = Math.min(...v.map(j => j.nuit.spo2Nuit.min));
    return [`Oxygène la nuit : **${moy} %** en moyenne, minimum ${min} %.`,
      moy >= 95 ? 'Normal : entre 95 et 100 %, ton sang transporte bien l\'oxygène.' : 'Un peu bas. Au poignet la mesure est imprécise ; si ça se répète, vois un médecin.'];
  },

  stress(c) {
    return [
      c.fiab.stress.fiable ? 'Ton stress est affiché dans Données.' : 'Le « stress » du bracelet monte quand tu dors, ce qu\'un vrai stress ne fait pas : je ne l\'utilise pas.',
      c.fiab.vfc.fiable ? 'Ta variabilité cardiaque est affichée dans Données.' : 'Sa « variabilité » ne bouge presque pas : je ne l\'utilise pas. Pour ta fatigue, ton cœur au repos est plus fiable.',
    ];
  },

  calories() {
    return ['Je n\'affiche pas les calories : le bracelet ne dit pas leur unité, et je préfère ne rien montrer plutôt qu\'un chiffre faux.'];
  },

  aide() {
    return ['Je réponds à partir de tes données. Touche une question au-dessus, ou écris la tienne.'];
  },
};
const INCOMPRIS = ["Je n'ai pas compris.", 'Je sais répondre sur ton sommeil, ton heure de coucher, le sport, la fatigue, ton cœur, tes pas et ta semaine.'];

// Réponse en lignes de texte (**gras** autorisé). question = identifiant de suggestion ou texte libre.
export function repondre(question, c) {
  const id = REPONSES[question] ? question : detecter(question);
  const lignes = id === 'aide' && question !== 'aide' ? INCOMPRIS : REPONSES[id](c);
  return { id, lignes: lignes.filter(Boolean) };
}

// Séance de sport déclarée : soutenu (souffle court) compte comme intense, tranquille comme modéré
export function seanceDeclaree(fin, minutes, intensite) {
  const m = Math.max(5, Math.min(300, Math.round(minutes)));
  return { debut: fin - m * MIN, fin, declare: true, intensite,
    effort: intensite === 'soutenu' ? { moderes: 0, intenses: m } : { moderes: m, intenses: 0 } };
}
