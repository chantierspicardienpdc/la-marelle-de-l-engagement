const assert = require('assert'); const { creer } = require('./faux-google');
const g = creer(); const A = (fn, req) => g.appel(fn, fn === 'declarer' && req.action === 'gateau' && !('lieu' in req) ? Object.assign({ lieu: 'Bretagne' }, req) : req); let n = 0;   // « gateau » se rejoue par antenne : il lui faut un lieu
const ok = (nom, f) => { f(); n++; console.log('  ok  ' + nom); };
const IMG = 'data:image/jpeg;base64,' + Buffer.from('fausse image').toString('base64');
const MDP = 'marelle-2026!';
const code = () => g.mails[g.mails.length - 1].subject.slice(0, 6);
function inscrire(email, pseudo, antenne) {
  assert(A('demanderCode', { email }).ok);
  const c = code(); const r1 = A('connexion', { email, code: c }); assert(r1.ok && r1.nouveau);
  assert.strictEqual(A('connexion', { email, code: c, pseudo, antenne, mdp: 'court' }).ok, false, 'mot de passe trop court refusé');
  const r2 = A('connexion', { email, code: c, pseudo, antenne, visible: true, mdp: MDP }); assert(r2.ok && r2.jeton, JSON.stringify(r2)); return r2.jeton;
}
let sacha, ines, staff;
ok('installation : onglets, catalogue, dossiers à côté du Sheet', () => {
  assert.strictEqual(g.installer(), 'Installation terminée.'); g.installer(); // relançable
  const c = A('config').config;
  assert.strictEqual(c.actions.length, 66); assert(c.actions.some(a => a.id === 'rmc' && a.niveau === 2 && a.points === 2)); assert.strictEqual(c.parcours.length, 18); assert.strictEqual(c.antennes.length, 10);
  assert.strictEqual(new Set(c.antennes.map(a => a.delegation)).size, 4);
  assert(c.parcours.every(p => p.etapes.every(e => c.actions.some(a => a.id === e))), 'étape de parcours inconnue');
  assert.strictEqual(c.actions.filter(a => a.niveau === 2).every(a => a.points === 2), true);
  const racine = Object.values(g.files).find(f => f.name === 'Hauts faits, photos'); assert(racine && racine.parent === g.partage);
  assert(g.sheets['Sessions'].isHidden() && g.sheets['Vignettes'].isHidden());
  assert.strictEqual(g.sheets['Bénévoles']._data.length, 2); // en-tête + compte installateur
});
ok('catalogue : chaque défi dans un seul parcours, termes complets, liens sûrs', () => {
  const c = A('config').config, vus = [].concat(...c.parcours.map(p => p.etapes));
  assert.deepStrictEqual(vus.slice().sort(), c.actions.map(a => a.id).sort());
  assert(c.parcours.every(p => p.regle === 'tous' || new Set(p.etapes.map(e => c.actions.find(a => a.id === e).niveau)).size >= 2), 'au moins deux niveaux par parcours');
  const sigle = c.actions.concat(c.parcours.map(p => ({ titre: p.nom }))).filter(a => /\b(CA|AG|FDF|TO|PE|CES|EDJ|RMC|COI|NAG|PSSM)\b/.test(a.titre));
  assert.deepStrictEqual(sigle.map(a => a.titre), []);
  const ca = c.actions.find(a => a.id === 'ca1'); assert.strictEqual(ca.lien, 'mailto:ca@concordia.fr'); assert(ca.lienTexte);
  assert(c.actions.every(a => a.lien === '' ? a.lienTexte === '' : /^(https:\/\/|mailto:)/.test(a.lien)));
  // dans le Sheet : une adresse seule devient un lien d'écriture, tout autre format est ignoré
  const act = g.sheets['Actions']._data, col = act[0].indexOf('lien'), l = act.find(r => r[0] === 'amis');
  const essai = v => { l[col] = v; return A('config').config.actions.find(a => a.id === 'amis').lien; };
  assert.strictEqual(essai('info@concordia.fr'), 'mailto:info@concordia.fr'); assert.strictEqual(essai('https://www.concordia.fr/contact/'), 'https://www.concordia.fr/contact/');
  assert.strictEqual(essai('javascript:alert(1)'), ''); assert.strictEqual(essai('http://exemple.org'), ''); assert.strictEqual(essai('www.concordia.fr'), '');
  assert.strictEqual(essai(''), '');
  // un Sheet resté à l'ancien format (trois étapes, pas de colonne lien) se lit toujours
  const par = g.sheets['Parcours']._data, garde = par[1].slice(); par[1] = par[1].slice(0, 4);
  assert.deepStrictEqual(A('config').config.parcours[0].etapes, ['gateau', 'accueil', 'recruter']); par[1] = garde;
});
ok('connexion : code par e-mail, inscription, mauvais code refusé', () => {
  assert.strictEqual(A('demanderCode', { email: 'pas-un-mail' }).ok, false);
  sacha = inscrire('Sacha@Example.org', 'Sacha', 'Île-de-France');
  ines = inscrire('ines@example.org', 'Inès', 'Bretagne');
  A('demanderCode', { email: 'x@example.org' });
  assert.strictEqual(A('connexion', { email: 'x@example.org', code: '000000' }).ok, false);
  const e = A('etat', { jeton: sacha }); assert(e.ok && e.moi.pseudo === 'Sacha' && e.moi.delegation === 'Siège national' && e.moi.role === 'benevole');
  assert.strictEqual(A('etat', { jeton: 'x'.repeat(40) }).code, 'session');
  assert(!JSON.stringify(g.sheets['Sessions']._data).includes(sacha), 'le jeton ne doit pas être stocké en clair');
});
ok('mot de passe : connexion par e-mail ou pseudo, jamais stocké en clair, oubli', () => {
  const r = A('entrer', { identifiant: 'SACHA@example.org', mdp: MDP }); assert(r.ok && r.jeton && r.moi.pseudo === 'Sacha', JSON.stringify(r));
  assert(A('entrer', { identifiant: 'inès', mdp: MDP }).ok, 'connexion par pseudo');
  assert.strictEqual(A('entrer', { identifiant: 'sacha', mdp: 'mauvais-mot-de-passe' }).ok, false);
  assert.strictEqual(A('entrer', { identifiant: 'inconnu@example.org', mdp: MDP }).erreur, A('entrer', { identifiant: 'sacha', mdp: 'x' }).erreur);
  const feuille = JSON.stringify(g.sheets['Bénévoles']._data); assert(!feuille.includes(MDP) && feuille.includes('v1$1000$'));
  const [a, b] = g.sheets['Bénévoles']._data.slice(2).map(l => l[7]); assert(a !== b, 'deux empreintes différentes pour le même mot de passe');
  // compte créé par l'installation : pas de mot de passe, donc passage par le code
  assert.strictEqual(A('entrer', { identifiant: 'equipe@example.org', mdp: MDP }).ok, false);
  A('demanderCode', { email: 'sacha@example.org' }); const c = code();
  assert.strictEqual(A('connexion', { email: 'sacha@example.org', code: c }).existant, true);
  assert(A('connexion', { email: 'sacha@example.org', code: c, mdp: 'nouveau-secret-9' }).jeton);
  assert.strictEqual(A('entrer', { identifiant: 'sacha', mdp: MDP }).ok, false); assert(A('entrer', { identifiant: 'sacha', mdp: 'nouveau-secret-9' }).ok);
  for (let i = 0; i < 8; i++) A('entrer', { identifiant: 'force@example.org', mdp: 'x' });
  assert(/Trop d'essais/.test(A('entrer', { identifiant: 'force@example.org', mdp: 'x' }).erreur));
});
ok('mise à jour : la colonne mot_de_passe se crée toute seule sur un Sheet déjà installé', () => {
  const g2 = creer(); g2.installer(); const d = g2.sheets['Bénévoles']._data; d.forEach(l => l.splice(7)); assert.strictEqual(d[0].length, 7);
  g2.appel('demanderCode', { email: 'equipe@example.org' }); const c = g2.mails[0].subject.slice(0, 6);
  assert(g2.appel('connexion', { email: 'equipe@example.org', code: c, mdp: MDP }).jeton);
  assert.strictEqual(d[0][7], 'mot_de_passe'); assert(g2.appel('entrer', { identifiant: 'equipe@example.org', mdp: MDP }).ok);
});
ok('pseudo déjà pris et antenne inconnue refusés', () => {
  A('demanderCode', { email: 'z@example.org' }); const c = code();
  assert.strictEqual(A('connexion', { email: 'z@example.org', code: c, pseudo: 'sacha', antenne: 'Bretagne' }).ok, false);
  assert.strictEqual(A('connexion', { email: 'z@example.org', code: c, pseudo: 'Zoé', antenne: 'Mars' }).ok, false);
});
ok('déclarer : photo dans Drive « En attente », vignette, doublon refusé', () => {
  const r = A('declarer', { jeton: sacha, action: 'ag', note: '=IMPORTXML("x")', photo: IMG, vignette: IMG, reutilisable: true });
  assert(r.ok, JSON.stringify(r)); assert.strictEqual(r.miens.ag.statut, 'en attente'); assert.strictEqual(r.points, 0);
  assert.strictEqual(r.miens.ag.note, '=IMPORTXML("x")'); // rendu tel quel au site, neutralisé dans le Sheet
  const f = Object.values(g.files).find(x => x.kind === 'file'); assert.strictEqual(f.folder.name, 'En attente'); assert(/Sacha_ag_HF-/.test(f.name));
  assert.strictEqual(A('declarer', { jeton: sacha, action: 'ag' }).ok, false);
  assert.strictEqual(A('declarer', { jeton: sacha, action: 'inconnue' }).ok, false);
  assert(A('declarer', { jeton: sacha, action: 'gateau', note: 'Sans photo' }).ok);
  assert.strictEqual(A('declarer', { jeton: sacha, action: 'amis', photo: 'data:text/html;base64,AAAA', vignette: IMG }).ok, false);
});
ok('validation : réservée aux référent·es, jamais sa propre demande', () => {
  assert.strictEqual(A('file', { jeton: ines }).ok, false);
  assert.strictEqual(A('decider', { jeton: ines, id: 'HF-X', decision: 'valider' }).ok, false);
  g.sheets['Bénévoles']._data.find(r => r[0] === 'ines@example.org')[3] = 'référent·e';
  const file = A('file', { jeton: ines }).file; assert.strictEqual(file.length, 2);
  const ag = file.find(x => x.action === 'ag'); assert(ag.image === IMG && ag.lien === '' && !ag.mien && ag.pseudo === 'Sacha');
  assert(A('decider', { jeton: ines, id: ag.id, decision: 'valider' }).ok);
  const e = A('etat', { jeton: sacha }); assert.strictEqual(e.points, 2); assert.strictEqual(e.miens.ag.statut, 'validé');
  assert.strictEqual(Object.values(g.files).find(x => x.kind === 'file').folder.name, 'Validées, réutilisables');
  assert.strictEqual(A('decider', { jeton: ines, id: ag.id, decision: 'valider' }).ok, false); // déjà traité
  A('declarer', { jeton: ines, action: 'gateau' });
  const mien = A('file', { jeton: ines }).file.find(x => x.mien);
  assert.strictEqual(A('decider', { jeton: ines, id: mien.id, decision: 'valider' }).ok, false);
});
ok('demande de précisions puis nouvel envoi sur la même ligne', () => {
  const gat = A('file', { jeton: ines }).file.find(x => x.action === 'gateau' && !x.mien);
  assert(A('decider', { jeton: ines, id: gat.id, decision: 'preciser', message: 'Une photo ?' }).ok);
  let e = A('etat', { jeton: sacha }); assert(e.miens.gateau.statut === 'à préciser' && e.miens.gateau.message === 'Une photo ?');
  const lignes = g.sheets['Hauts faits']._data.length;
  e = A('declarer', { jeton: sacha, action: 'gateau', note: 'Avec photo', photo: IMG, vignette: IMG });
  assert(e.ok && e.miens.gateau.statut === 'en attente' && e.miens.gateau.id === gat.id);
  assert.strictEqual(g.sheets['Hauts faits']._data.length, lignes);
});
ok('retirer une demande : photo à la corbeille', () => {
  const e = A('retirer', { jeton: sacha, action: 'gateau' }); assert(e.ok && !e.miens.gateau);
  assert(Object.values(g.files).some(x => x.kind === 'file' && x.trashed));
  assert.strictEqual(A('retirer', { jeton: sacha, action: 'ag' }).ok, false); // déjà validé
});
ok('favoris : validés seulement, trois au plus', () => {
  assert.strictEqual(A('favoris', { jeton: sacha, favoris: ['gateau'] }).ok, false);
  const e = A('favoris', { jeton: sacha, favoris: ['ag'] }); assert.deepStrictEqual(e.moi.favoris, ['ag']);
  assert.strictEqual(A('favoris', { jeton: sacha, favoris: ['ag', 'a', 'b', 'c'] }).ok, false);
});
ok('devenir référent·e : validé par l\'équipe salariée seulement, rôle donné automatiquement', () => {
  A('declarer', { jeton: sacha, action: 'referent' });
  const d = A('file', { jeton: ines }).file.find(x => x.action === 'referent'); assert(d.reserve);
  assert.strictEqual(A('decider', { jeton: ines, id: d.id, decision: 'valider' }).ok, false);
  A('demanderCode', { email: 'equipe@example.org' }); staff = A('connexion', { email: 'equipe@example.org', code: code(), mdp: MDP }).jeton; assert(staff);
  const f = A('file', { jeton: staff }).file.find(x => x.action === 'referent'); assert(!f.reserve);
  assert(A('decider', { jeton: staff, id: f.id, decision: 'valider' }).ok);
  const e = A('etat', { jeton: sacha }); assert(e.moi.role === 'referent' && e.points === 5);
});
ok('collectif : totaux, délégations, galerie, profils visibles', () => {
  const c = A('collectif', { jeton: ines }).collectif;
  assert.strictEqual(c.points, 5); assert.strictEqual(c.hautsFaits, 2); assert.strictEqual(c.actifs, 1);
  assert.strictEqual(c.delegations.find(d => d.nom === 'Siège national').points, 5);
  assert.strictEqual(c.delegations.find(d => d.nom === 'Nord-Ouest').antennes.length, 3);
  assert(c.galerie.length === 1 && c.galerie[0].pseudo === 'Sacha');
  assert.deepStrictEqual(c.benevoles.map(b => b.pseudo), ['Sacha']);
  A('profil', { jeton: sacha, pseudo: 'Sacha', antenne: 'Île-de-France', visible: false });
  assert.strictEqual(A('collectif', { jeton: ines }).collectif.benevoles.length, 0);
  assert.strictEqual(A('collectif', {}).ok, false);
});
ok('vignette : privée tant que non partagée', () => {
  const hid = A('etat', { jeton: sacha }).miens.ag.id;
  assert.strictEqual(A('vignette', { jeton: sacha, id: hid }).image, IMG);
  inscrire('tiers@example.org', 'Tiers', 'PACA'); const t = A('entrer', { identifiant: 'tiers', mdp: MDP }).jeton; assert(t);
  assert.strictEqual(A('vignette', { jeton: t, id: hid }).image, IMG); // validée et réutilisable : visible
  A('declarer', { jeton: sacha, action: 'amis', photo: IMG, vignette: IMG, reutilisable: false });
  assert.strictEqual(A('vignette', { jeton: t, id: A('etat', { jeton: sacha }).miens.amis.id }).ok, false);
});
ok('photo en grand : l\'original de Drive, mêmes droits que la vignette, aperçu si le fichier manque', () => {
  const t = A('entrer', { identifiant: 'tiers', mdp: MDP }).jeton;
  const ag = A('etat', { jeton: sacha }).miens.ag.id, amis = A('etat', { jeton: sacha }).miens.amis.id;
  assert(!A('photo', { jeton: sacha, id: ag }).reduite);
  assert.strictEqual(A('photo', { jeton: sacha, id: ag }).image, IMG); assert.strictEqual(A('photo', { jeton: t, id: ag }).image, IMG);
  assert.strictEqual(A('photo', { jeton: sacha, id: amis }).image, IMG);          // la sienne, non partagée
  assert.strictEqual(A('photo', { jeton: t, id: amis }).ok, false);               // pas celle des autres
  assert.strictEqual(A('photo', { jeton: ines, id: amis }).image, IMG);           // référente : pour valider
  assert.strictEqual(A('photo', { id: ag }).code, 'session'); assert.strictEqual(A('photo', { jeton: t, id: 'inconnu' }).image, '');
  const fichier = g.files[g.sheets['Hauts faits']._data.find(r => r[0] === ag)[10].match(/[-\w]{25,}/)[0]];
  fichier.trashed = true; const r = A('photo', { jeton: t, id: ag }); assert(r.ok && r.reduite && r.image === IMG); fichier.trashed = false;
});
ok('adresses @concordia.fr : valident les autres, jamais soi-même, ni « devenir référent·e »', () => {
  const reg = g.sheets['Réglages']._data, ben = g.sheets['Bénévoles']._data;
  assert(reg.some(r => r[0] === 'domaine_validation' && r[1] === 'concordia.fr'));
  const lea = inscrire('Lea@Concordia.fr', 'Léa', 'Bretagne');
  const faux = inscrire('lea@concordia.fr.example.org', 'Faux', 'Bretagne');   // domaine qui ressemble : refusé
  assert.strictEqual(ben.find(r => r[0] === 'lea@concordia.fr')[3], 'bénévole');
  assert.strictEqual(A('etat', { jeton: lea }).moi.role, 'referent'); assert.strictEqual(A('etat', { jeton: faux }).moi.role, 'benevole');
  assert.strictEqual(A('file', { jeton: faux }).ok, false);
  const t = A('entrer', { identifiant: 'tiers', mdp: MDP }).jeton;
  A('declarer', { jeton: t, action: 'rmc', note: 'RMC de décembre' }); A('declarer', { jeton: lea, action: 'rmc' }); A('declarer', { jeton: t, action: 'referent' });
  const file = A('file', { jeton: lea }).file, rmc = file.find(x => x.action === 'rmc' && !x.mien);
  assert.strictEqual(A('decider', { jeton: lea, id: file.find(x => x.mien).id, decision: 'valider' }).ok, false);
  assert(file.find(x => x.action === 'referent').reserve);
  assert.strictEqual(A('decider', { jeton: lea, id: file.find(x => x.action === 'referent').id, decision: 'valider' }).ok, false);
  assert(A('decider', { jeton: lea, id: rmc.id, decision: 'valider' }).ok);
  assert.strictEqual(A('etat', { jeton: t }).miens.rmc.statut, 'validé'); assert.strictEqual(A('etat', { jeton: t }).points, 2);
  // l'équipe salariée valide « devenir référent·e » d'une adresse du domaine : le rôle est bien écrit dans la feuille
  A('declarer', { jeton: lea, action: 'referent' });
  assert(A('decider', { jeton: staff, id: A('file', { jeton: staff }).file.find(x => x.action === 'referent' && x.pseudo === 'Léa').id, decision: 'valider' }).ok);
  assert.strictEqual(ben.find(r => r[0] === 'lea@concordia.fr')[3], 'référent·e');
  ben.find(r => r[0] === 'lea@concordia.fr')[3] = 'bénévole';
  // réglage : valeur vide = désactivé ; ligne absente = concordia.fr ; plusieurs domaines possibles
  const ligne = reg.find(r => r[0] === 'domaine_validation');
  ligne[1] = ''; assert.strictEqual(A('etat', { jeton: lea }).moi.role, 'benevole'); assert.strictEqual(A('file', { jeton: lea }).ok, false);
  ligne[1] = 'example.net, @Concordia.fr'; assert.strictEqual(A('etat', { jeton: lea }).moi.role, 'referent');
  reg.splice(reg.indexOf(ligne), 1); assert.strictEqual(A('etat', { jeton: lea }).moi.role, 'referent');
  reg.push(ligne); ligne[1] = 'concordia.fr';
});
ok('quête du mois : bonus fixé à la déclaration, dates, onglet créé tout seul', () => {
  const t = A('entrer', { identifiant: 'tiers', mdp: MDP }).jeton, lea = A('entrer', { identifiant: 'léa', mdp: MDP }).jeton;
  delete g.sheets['Quêtes'];                                   // Sheet installé avant l'arrivée des quêtes
  assert.deepStrictEqual(A('config').config.quetes, []); assert.deepStrictEqual(g.sheets['Quêtes']._data[0], ['nom', 'action', 'debut', 'fin', 'bonus', 'nom_en']);
  const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x; };
  const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const fr = x => iso(x).split('-').reverse().join('/');
  const q = g.sheets['Quêtes']._data;
  q.push(['Quête de test', 'gateau', d(-1), d(1), 2], ['Passée', 'amis', '01/01/2020', '31/01/2020', 5], ['À venir', 'elu', d(2), d(9), 5],
    ['Défi inconnu', 'nexistepas', '', '', 1], ['', 'adherer3', fr(d(0)), fr(d(0)), 99]);
  const c = A('config').config.quetes;
  assert.deepStrictEqual(c.map(x => x.action), ['gateau', 'adherer3']);
  assert.deepStrictEqual(c[0], { nom: 'Quête de test', action: 'gateau', debut: iso(d(-1)), fin: iso(d(1)), bonus: 2 });
  assert(c[1].nom === 'Quête du mois' && c[1].bonus === 20 && c[1].fin === iso(d(0)));
  const avant = A('etat', { jeton: t }).points;
  const e = A('declarer', { jeton: t, action: 'gateau' }); assert.strictEqual(e.miens.gateau.points, 3); assert.strictEqual(e.miens.gateau.quete, 'Quête de test');
  assert.strictEqual(A('declarer', { jeton: t, action: 'elu' }).miens.elu.points, 2); assert.strictEqual(A('etat', { jeton: t }).miens.elu.quete, '');
  const f = A('file', { jeton: lea }).file.find(x => x.action === 'gateau' && x.pseudo === 'Tiers'); assert.strictEqual(f.points, 3);
  q[1][3] = d(-1);                                             // la quête se termine : le bonus déjà déclaré reste acquis
  assert.strictEqual(A('config').config.quetes.length, 1); assert(A('decider', { jeton: lea, id: f.id, decision: 'valider' }).ok);
  const ap = A('etat', { jeton: t }); assert.strictEqual(ap.points, avant + 3); assert(ap.miens.gateau.fait && ap.miens.gateau.date);
  assert.strictEqual(g.sheets['Hauts faits']._data[0].indexOf('quete') >= 0, true);
});
ok('fil d\'actualité : dernières validations d\'abord, pseudo masqué si le profil ne l\'est pas', () => {
  const t = A('entrer', { identifiant: 'tiers', mdp: MDP }).jeton, fil = A('collectif', { jeton: t }).collectif.fil;
  assert.deepStrictEqual([fil[0].pseudo, fil[0].action, fil[0].quete, fil[0].antenne], ['Tiers', 'gateau', 'Quête de test', 'PACA']);
  const deSacha = fil.filter(x => x.antenne === 'Île-de-France'); assert(deSacha.length === 2 && deSacha.every(x => x.pseudo === ''));
  assert.strictEqual(fil.length, 5);
  assert(fil.every((x, i) => !i || fil[i - 1].date >= x.date)); assert(fil.every(x => !('email' in x)));
});
ok('trop de demandes de code et déconnexion', () => {
  for (let i = 0; i < 5; i++) A('demanderCode', { email: 'spam@example.org' });
  assert.strictEqual(A('demanderCode', { email: 'spam@example.org' }).ok, false);
  assert(A('deconnexion', { jeton: sacha }).ok); assert.strictEqual(A('etat', { jeton: sacha }).code, 'session');
  assert.strictEqual(A('constructor', {}).ok, false);
});
console.log(`\n${n} groupes de tests réussis`);
