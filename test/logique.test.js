const assert = require('assert'); const { creer } = require('./faux-google');
const g = creer(); const A = g.appel; let n = 0;
const ok = (nom, f) => { f(); n++; console.log('  ok  ' + nom); };
const IMG = 'data:image/jpeg;base64,' + Buffer.from('fausse image').toString('base64');
const code = () => g.mails[g.mails.length - 1].subject.slice(0, 6);
function inscrire(email, pseudo, antenne) {
  assert(A('demanderCode', { email }).ok);
  const c = code(); const r1 = A('connexion', { email, code: c }); assert(r1.ok && r1.nouveau);
  const r2 = A('connexion', { email, code: c, pseudo, antenne, visible: true }); assert(r2.ok && r2.jeton, JSON.stringify(r2)); return r2.jeton;
}
let sacha, ines, staff;
ok('installation : onglets, catalogue, dossiers à côté du Sheet', () => {
  assert.strictEqual(g.installer(), 'Installation terminée.'); g.installer(); // relançable
  const c = A('config').config;
  assert.strictEqual(c.actions.length, 54); assert.strictEqual(c.parcours.length, 9); assert.strictEqual(c.antennes.length, 10);
  assert.strictEqual(new Set(c.antennes.map(a => a.delegation)).size, 4);
  assert(c.parcours.every(p => p.etapes.every(e => c.actions.some(a => a.id === e))), 'étape de parcours inconnue');
  assert.strictEqual(c.actions.filter(a => a.niveau === 2).every(a => a.points === 2), true);
  const racine = Object.values(g.files).find(f => f.name === 'Hauts faits, photos'); assert(racine && racine.parent === g.partage);
  assert(g.sheets['Sessions'].isHidden() && g.sheets['Vignettes'].isHidden());
  assert.strictEqual(g.sheets['Bénévoles']._data.length, 2); // en-tête + compte installateur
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
  A('demanderCode', { email: 'equipe@example.org' }); staff = A('connexion', { email: 'equipe@example.org', code: code() }).jeton; assert(staff);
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
  inscrire('tiers@example.org', 'Tiers', 'PACA'); const t = A('connexion', { email: 'tiers@example.org', code: (A('demanderCode', { email: 'tiers@example.org' }), code()) }).jeton;
  assert.strictEqual(A('vignette', { jeton: t, id: hid }).image, IMG); // validée et réutilisable : visible
  A('declarer', { jeton: sacha, action: 'amis', photo: IMG, vignette: IMG, reutilisable: false });
  assert.strictEqual(A('vignette', { jeton: t, id: A('etat', { jeton: sacha }).miens.amis.id }).ok, false);
});
ok('trop de demandes de code et déconnexion', () => {
  for (let i = 0; i < 5; i++) A('demanderCode', { email: 'spam@example.org' });
  assert.strictEqual(A('demanderCode', { email: 'spam@example.org' }).ok, false);
  assert(A('deconnexion', { jeton: sacha }).ok); assert.strictEqual(A('etat', { jeton: sacha }).code, 'session');
  assert.strictEqual(A('constructor', {}).ok, false);
});
console.log(`\n${n} groupes de tests réussis`);
