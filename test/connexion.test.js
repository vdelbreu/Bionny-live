// Faux bracelet Web Bluetooth qui répond au protocole Colmi : teste l'enchaînement de connexion.js sans matériel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ouvrir, synchroniser, fermer, mode, demarrerDirect, arreterDirect, journal, lireReveils, ecrireReveils, mettreALHeure, vibrer, DELAIS_DIRECT, verifierMesuresAuto } from '../js/connexion.js';
import { UART, UART_ECRITURE, UART_NOTIF, V2, V2_ECRITURE, V2_NOTIF, paquetGros } from '../js/bracelet.js';
import { fusionner, vide } from '../js/sante.js';
import { nuits } from '../js/sommeil.js';

const p16 = (...o) => { const p = new Uint8Array(16); p.set(o); return p; };
const bcd = n => ((n / 10 | 0) << 4) | (n % 10);

// sansReponse : le canal v2 n'accepte que l'écriture sans réponse, les longues trames arrivent par morceaux de 20 octets
function fauxBracelet({ muetSur = [], sansReponse = false, mesuresCoupees = false } = {}) {
  // mesures automatiques : [actif, minutes] par commande (pouls 0x16, oxygène 0x2c, stress 0x36, variabilité 0x38)
  const mesures = { 0x16: [!mesuresCoupees, mesuresCoupees ? 0 : 5], 0x2c: [!mesuresCoupees], 0x36: [!mesuresCoupees], 0x38: [true] };
  let reveils = [0x01, 0], tampon = [];   // liste en mémoire (charge de réponse à la lecture) ; trame v2 en cours
  const ecoutes = { [UART_NOTIF]: [], [V2_NOTIF]: [] };
  const emettre = (uuid, octets) => setTimeout(() => {
    for (const f of ecoutes[uuid]) f({ target: { value: new DataView(Uint8Array.from(octets).buffer) } });
  }, 5);
  const v1 = o => emettre(UART_NOTIF, o);
  const repondre = p => {
    if (muetSur.includes(p[0])) return;
    if (p[0] === 0x03) v1(p16(0x03, 81, 0));
    if (p[0] === 0x69 && p[2] === 1) { v1(p16(0x69, 1, 2, 0)); v1(p16(0x69, 1, 0, 0)); v1(p16(0x69, 1, 0, 64)); }   // préchauffage puis une valeur
    if (mesures[p[0]] && p[1] === 0x01) v1(p16(p[0], 0x01, mesures[p[0]][0] ? 0x01 : (p[0] === 0x16 ? 0x02 : 0x00), mesures[p[0]][1] ?? 0));
    if (mesures[p[0]] && p[1] === 0x02) { mesures[p[0]] = [p[2] === 0x01, p[3]]; v1(p16(p[0], 0x02)); }
    if (p[0] === 0x1e && p[1] === 0x01) { v1(p16(0x1e, 0)); v1(p16(0x1e, 71)); v1(p16(0x1e, 72)); }   // continu : 0 puis une valeur par seconde
    if (p[0] === 0x15) {
      v1(p16(0x15, 0, 3, 5));
      v1(p16(0x15, 1, 0, 0, 0, 0, 58, 57, 56, 55, 54, 53, 52, 51, 50));
      v1(p16(0x15, 2, 60, 61, 62));
    }
    if (p[0] === 0x43) {
      const d = new Date(); d.setDate(d.getDate() - p[1]);
      const date = [bcd(d.getFullYear() - 2000), bcd(d.getMonth() + 1), bcd(d.getDate())];
      v1(p16(0x43, 0xf0));
      v1(p16(0x43, ...date, 4, 0, 2, 5, 0, 0xe8, 0x03));   // 1 000 pas à 1 h
      v1(p16(0x43, ...date, 5, 1, 2, 5, 0, 0xf4, 0x01));   // 500 pas à 1 h 15
    }
    if (p[0] === 0x39 || p[0] === 0x37) { v1(p16(p[0], 0, 5)); for (let n = 1; n <= 4; n++) v1(p16(p[0], n, n === 1 ? 0 : 50, 50)); }
    if (p[0] === 0xbc && p[1] === 0x27) {
      // nuit de la veille (1 jour avant) : toujours passée, quelle que soit l'heure du test
      const jour = [1, 4 + 2 * 3, 1380 & 0xff, 1380 >> 8, 400 & 0xff, 400 >> 8, 2, 200, 3, 120, 4, 120];
      const donnees = [1, ...jour], o = [0xbc, 0x27, donnees.length, 0, 0, 0, ...donnees];
      for (let i = 0; i < o.length; i += 20) emettre(V2_NOTIF, o.slice(i, i + 20));   // MTU de 20 octets
    }
    if (p[0] === 0xbc && p[1] === 0x2a) emettre(V2_NOTIF, [0xbc, 0x2a, 0, 0, 0, 0]);
    if (p[0] === 0xbc && p[1] === 0x2c) {
      const charge = [...p.slice(6)], r = charge[0] === 0x02 ? [0x02] : reveils;
      if (charge[0] === 0x02) reveils = [0x01, ...charge.slice(1)];
      const o = [...paquetGros(0x2c, r)];
      for (let i = 0; i < o.length; i += 20) emettre(V2_NOTIF, o.slice(i, i + 20));
    }
  };
  // recolle une grande trame reçue en morceaux grâce à sa longueur annoncée
  const recevoir = p => {
    if (!tampon.length && p[0] !== 0xbc) return repondre(p);
    tampon.push(...p);
    if (tampon.length >= (tampon[2] | (tampon[3] << 8)) + 6) { const t = Uint8Array.from(tampon); tampon = []; repondre(t); }
  };
  const carac = uuid => ({
    properties: { write: !(sansReponse && uuid === V2_ECRITURE) },
    addEventListener: (_, f) => ecoutes[uuid]?.push(f),
    startNotifications: async () => {},
    writeValueWithResponse: async p => recevoir(p),
    writeValueWithoutResponse: async p => { if (p.length > 20) throw new Error('trop long sans réponse'); recevoir(p); },
  });
  const services = {
    [UART]: { [UART_ECRITURE]: carac(UART_ECRITURE), [UART_NOTIF]: carac(UART_NOTIF) },
    [V2]: { [V2_ECRITURE]: carac(V2_ECRITURE), [V2_NOTIF]: carac(V2_NOTIF) },
  };
  const introuvable = () => Object.assign(new Error('introuvable'), { name: 'NotFoundError' });
  return {
    name: 'Bionny 4.0',
    gatt: {
      connected: true,
      disconnect() { this.connected = false; },
      connect: async () => ({
        getPrimaryService: async uuid => {
          if (!services[uuid]) throw introuvable();
          return { getCharacteristic: async c => services[uuid][c] ?? Promise.reject(introuvable()) };
        },
      }),
    },
  };
}

test('connexion au protocole du Bionny, batterie, puis synchronisation complète', async () => {
  let batterie = null;
  const appareil = fauxBracelet();
  const m = await ouvrir(appareil, { mesure() {}, contact() {}, batterie: v => { batterie = v; } });
  assert.equal(m, 'colmi');
  assert.equal(mode(), 'colmi');
  await new Promise(r => setTimeout(r, 30));
  assert.equal(batterie, 81);

  const etapes = [];
  const imp = await synchroniser(2, t => etapes.push(t));
  assert.deepEqual(etapes, ['Fréquence cardiaque 1/2', 'Fréquence cardiaque 2/2', 'Pas 1/2', 'Pas 2/2', 'Variabilité 1/2', 'Variabilité 2/2', 'Stress', 'Sommeil', 'Oxygène']);
  assert.ok(imp.fc.length >= 9 && imp.fc.length <= 24, `FC : ${imp.fc.length}`);   // aujourd'hui peut être tronqué à l'heure actuelle
  assert.equal(imp.pas.reduce((a, x) => a + x.v, 0) % 1500, 0);
  assert.ok(imp.vfc.length > 0);
  assert.ok(imp.stress.length > 0);
  assert.equal(imp.activite.length, imp.pas.length);
  assert.equal(imp.activite.reduce((a, x) => a + x.dist, 0), 0);
  assert.equal(imp.sommeil.length, 3);
  assert.deepEqual(imp.sommeil.map(x => x.k), ['core', 'deep', 'rem']);

  // les données passent ensuite par la même chaîne que le raccourci Santé ; les nuits viennent du pouls (sommeil.js) :
  // le faux bracelet relève 50 à 62 bpm de minuit à 1 h, donc au plus 1 h de sommeil par nuit
  const d = fusionner(vide(), imp, Date.now());
  assert.equal(d.sommeil.length, 3);
  const ns = nuits(d);
  assert.ok(ns.length >= 1 && ns.every(n => n.tst > 0 && n.tst <= 60 * 60e3), ns.map(n => n.tst).join(' '));
  fermer();
});

test("une demande sans réponse n'arrête pas la synchronisation (attente puis suite)", async () => {
  const appareil = fauxBracelet({ muetSur: [0x39] });
  await ouvrir(appareil, { mesure() {}, contact() {}, batterie() {} });
  const debut = Date.now();
  const imp = await synchroniser(1);
  assert.equal(imp.vfc.length, 0);
  assert.equal(imp.sommeil.length, 3);
  assert.ok(Date.now() - debut >= 2900, 'attend le silence avant de passer à la suite');
  fermer();
});

test('pouls en continu : 0x1e d\'abord, valeurs reçues sans fin, arrêt propre', async () => {
  const mesures = [];
  await ouvrir(fauxBracelet(), { mesure: b => mesures.push(b), contact() {}, batterie() {} });
  demarrerDirect();
  await new Promise(r => setTimeout(r, 60));
  arreterDirect();
  assert.deepEqual(mesures, [71, 72]);                       // le 0 initial est ignoré
  assert.match(journal(), /→ v1 1e 01/);
  assert.match(journal(), /→ v1 1e 02/);
  assert.doesNotMatch(journal().split('pouls en continu : démarrage').at(-1), /→ v1 69/);
  fermer();
});

test('mesure en direct : sans réponse au continu, mesures ponctuelles ; valeurs nulles et code 2 ignorés', async () => {
  const mesures = [], etats = [], essai = DELAIS_DIRECT.essai;
  DELAIS_DIRECT.essai = 100;
  await ouvrir(fauxBracelet({ muetSur: [0x1e] }), { mesure: b => mesures.push(b), contact() {}, batterie() {}, direct: d => etats.push(d.erreur) });
  demarrerDirect();
  await new Promise(r => setTimeout(r, 1300));
  arreterDirect();
  DELAIS_DIRECT.essai = essai;
  assert.match(journal(), /pouls en continu non géré/);
  assert.deepEqual(mesures, [64]);
  assert.deepEqual(etats, [2, 0]);
  assert.match(journal(), /→ v1 69 01 01/);
  assert.match(journal(), /← v1 69 01 00 40/);
  assert.match(journal(), /→ v1 6a 01 00 00/);
  fermer();
});

test('réveils : lecture, écriture en un bloc ou en morceaux de 20 octets, relecture identique', async () => {
  const liste = [
    { minutes: 7 * 60 + 20, jours: [1, 2, 4], actif: true, nom: 'Reveil' },
    { minutes: 8 * 60, jours: [3], actif: true, nom: 'Reveil' },
    { minutes: 21 * 60 + 35, jours: [3], actif: true, nom: 'Coucher' },
    { minutes: 13 * 60, jours: [0, 1, 2, 3, 4, 5, 6], actif: false, nom: 'Médicament' },
  ];
  for (const sansReponse of [false, true]) {
    await ouvrir(fauxBracelet({ sansReponse }), { mesure() {}, contact() {}, batterie() {} });
    assert.deepEqual(await lireReveils(), []);
    assert.equal(await ecrireReveils(liste), true);
    assert.deepEqual(await lireReveils(), liste);
    assert.equal(await mettreALHeure(new Date(2026, 9, 25, 3, 0).getTime()), true);
    assert.equal(await vibrer(), true);
    assert.match(journal(), /écriture de 4 réveil\(s\), canal v2 (avec|sans) réponse/);
    fermer();
  }
});

test('réveils : un bracelet qui ne répond pas donne null, sans bloquer', async () => {
  await ouvrir(fauxBracelet({ muetSur: [0xbc] }), { mesure() {}, contact() {}, batterie() {} });
  assert.equal(await lireReveils(), null);
  assert.equal(await ecrireReveils([]), false);
  fermer();
});

test('mesures automatiques coupées : relues, rallumées (pouls toutes les 5 min), vérifiées', async () => {
  await ouvrir(fauxBracelet({ mesuresCoupees: true }), { mesure() {}, contact() {}, batterie() {} });
  const r = await verifierMesuresAuto();
  assert.equal(r.avant.pouls.actif, false);
  assert.deepEqual(r.rallumees, ['pouls', 'oxygene', 'stress']);
  assert.ok(Object.values(r.apres).every(x => x.actif));
  assert.equal(r.apres.pouls.minutes, 5);
  assert.match(journal(), /→ v1 16 02 01 05/);
  fermer();
});

test('mesures automatiques déjà actives : rien n’est écrit', async () => {
  await ouvrir(fauxBracelet(), { mesure() {}, contact() {}, batterie() {} });
  const r = await verifierMesuresAuto();
  assert.deepEqual(r.rallumees, []);
  assert.doesNotMatch(journal().split('mesures automatiques :').at(-1), /→ v1 (16|2c|36|38) 02/);
  fermer();
});
