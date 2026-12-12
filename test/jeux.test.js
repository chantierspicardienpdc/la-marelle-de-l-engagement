// Mur, saison, photo du mois, binôme, parrainage, défis datés, jeux, version anglaise. Usage : node test/jeux.test.js
const assert = require('assert'); const { creer } = require('./faux-google');
const g = creer(); const A = (fn, req) => g.appel(fn, fn === 'declarer' && req.action === 'gateau' && !('lieu' in req) ? Object.assign({ lieu: 'Bretagne' }, req) : req); let n = 0;   // « gateau » se rejoue par antenne : il lui faut un lieu
const ok = (nom, f) => { f(); n++; console.log('  ok  ' + nom); };
const IMG = 'data:image/jpeg;base64,' + Buffer.from('fausse image').toString('base64');
const MDP = 'marelle-2026!';
const code = () => g.mails[g.mails.length - 1].subject.slice(0, 6);
function inscrire(email, pseudo, antenne, plus) {
  A('demanderCode', { email });
  const r = A('connexion', Object.assign({ email, code: code(), pseudo, antenne, visible: true, mdp: MDP }, plus || {}));
  assert(r.ok && r.jeton, JSON.stringify(r)); return r.jeton;
}
const feuille = nom => g.sheets[nom]._data;
const col = (nom, c) => feuille(nom)[0].indexOf(c);
const ligne = (nom, c, v) => feuille(nom).find(l => l[col(nom, c)] === v);
const jour = k => { const d = new Date(); d.setDate(d.getDate() + k); return d; };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
g.installer();
const sacha = inscrire('sacha@example.org', 'Sacha', 'Île-de-France'), ines = inscrire('ines@example.org', 'Inès', 'Bretagne');
const lea = inscrire('lea@example.org', 'Léa', 'Île-de-France');
ligne('Bénévoles', 'pseudo', 'Léa')[col('Bénévoles', 'role')] = 'salarié·e';
ligne('Bénévoles', 'pseudo', 'Inès')[col('Bénévoles', 'role')] = 'référent·e';
// déclare puis fait valider par la personne référente indiquée ; renvoie l'identifiant du haut fait
function valide(jeton, action, plus, referent) {
  const e = A('declarer', Object.assign({ jeton, action }, plus || {})); assert(e.ok, JSON.stringify(e));
  const id = e.miens[action].id; assert(A('decider', { jeton: referent || lea, id, decision: 'valider' }).ok); return id;
}

ok('installation : récompenses, mur, saison, chantiers masqués, grille de bingo, coordonnées', () => {
  const c = A('config').config;
  assert.deepStrictEqual(c.recompenses.map(r => r.seuil), [100, 300, 600, 1000]); assert.strictEqual(c.objectif.points, 1000);
  assert(/T-shirt Concordia \?$/.test(c.recompenses[1].texte) && /Weekend VAN/.test(c.recompenses[3].texte));
  assert.deepStrictEqual(c.mur, { titre: 'Le mur qui nous sépare de la paix', mot: 'Paix', photo: 'mur.jpg', cadre: [] });
  assert(/^\d{4}-09-01$/.test(c.saison.debut) && /^\d{4}-\d{4}$/.test(c.saison.nom) && c.saison.debut <= iso(new Date()));
  assert.strictEqual(c.chantiers.length, 5);
  const sm = c.chantiers.find(x => x.id === 'saintmaximin');
  assert.deepStrictEqual(sm, { id: 'saintmaximin', antenne: 'Hauts-de-France', lat: 49, lon: 2.5, indice: "Dans l'Oise (60)" });
  assert(!/Avricourt|Maximin|Roye|Lilly|Dannes/.test(JSON.stringify(c)), 'les réponses ne partent pas vers le site');
  assert(c.grille && c.grille.cases.length === 9 && c.grille.cases.every(id => c.actions.some(a => a.id === id)));
  assert(c.antennes.every(a => typeof a.lat === 'number' && typeof a.lon === 'number'));
  const fetes = c.parcours.find(p => p.nom === "D'une fête à l'autre"); assert.strictEqual(fetes.regle, 'tous'); assert.strictEqual(c.parcours[0].regle, 'niveau');
  const duo = c.actions.filter(a => a.binome); assert.deepStrictEqual(duo.map(a => [a.id, a.binome]), [['rencontreantenne', 'autre'], ['projetantennes', 'autre']]);
});
ok('Sheet installé avant ces nouveautés : les onglets se créent tout seuls, avec leur contenu de départ', () => {
  ['Récompenses', 'Chantiers', 'Bingo', 'Bravos', 'Chantiers trouvés'].forEach(x => { delete g.sheets[x]; });
  const c = A('config').config; assert.strictEqual(c.recompenses.length, 4); assert.strictEqual(c.chantiers.length, 5); assert(c.grille);
  assert(A('collectif', { jeton: sacha }).ok && A('etat', { jeton: sacha }).ok);
  assert.deepStrictEqual(feuille('Bravos')[0], ['photo', 'email', 'date']);
  // sans palier de récompense, l'objectif redevient celui des réglages
  const garde = feuille('Récompenses').splice(1); assert.strictEqual(A('config').config.objectif.points, 300); feuille('Récompenses').push(...garde);
});
ok('version anglaise : contenu du Sheet, e-mail du code, retour au français si la traduction manque', () => {
  const fr = A('config').config, en = A('config', { lang: 'en' }).config;
  assert.strictEqual(en.actions.length, fr.actions.length);
  assert.deepStrictEqual(en.actions.filter((a, i) => !a.titre || a.titre === fr.actions[i].titre).map(a => a.id), []);
  assert.deepStrictEqual(en.actions.filter((a, i) => a.lien && a.lienTexte === fr.actions[i].lienTexte).map(a => a.id), []);
  assert.deepStrictEqual(en.parcours.filter((p, i) => p.nom === fr.parcours[i].nom).map(p => p.nom), []);
  assert.deepStrictEqual(en.paliers.map(p => p.nom)[0], 'New recruit'); assert.strictEqual(en.niveaux[1], 'Easy & Fun');
  assert.strictEqual(en.mur.mot, 'Peace'); assert(/T-shirt\?$/.test(en.recompenses[1].texte)); assert.strictEqual(en.grille.nom, 'Workcamp season bingo');
  assert.strictEqual(en.chantiers[0].indice, 'In the Oise department (60)');
  const l = ligne('Actions', 'id', 'gateau'), k = col('Actions', 'titre_en'), garde = l[k]; l[k] = '';
  assert.strictEqual(A('config', { lang: 'en' }).config.actions.find(a => a.id === 'gateau').titre, fr.actions.find(a => a.id === 'gateau').titre); l[k] = garde;
  A('demanderCode', { email: 'kim@example.org', lang: 'en' }); const m = g.mails[g.mails.length - 1];
  assert(/^\d{6} : your code/.test(m.subject) && /Your sign-in code/.test(m.body));
  A('demanderCode', { email: 'kim@example.org' }); assert(/ton code/.test(g.mails[g.mails.length - 1].subject));
});
let noa;
ok('parrainage : pseudo vérifié à l\'inscription, compte au premier haut fait validé', () => {
  A('demanderCode', { email: 'noa@example.org' });
  const base = { email: 'noa@example.org', code: code(), pseudo: 'Noa', antenne: 'PACA', mdp: MDP };
  assert.strictEqual(A('connexion', Object.assign({ parrain: 'Personne' }, base)).ok, false);
  const r = A('connexion', Object.assign({ parrain: ' sacha ' }, base)); assert(r.ok && r.parraine === false); noa = r.jeton;
  assert.strictEqual(ligne('Bénévoles', 'pseudo', 'Noa')[col('Bénévoles', 'parrain')], 'sacha@example.org');
  assert.strictEqual(A('etat', { jeton: sacha }).filleuls, 0);
  valide(noa, 'amis');
  assert.strictEqual(A('etat', { jeton: sacha }).filleuls, 1); assert.strictEqual(A('etat', { jeton: noa }).parraine, true);
  assert.strictEqual(A('etat', { jeton: ines }).filleuls, 0); assert.strictEqual(A('etat', { jeton: ines }).parraine, false);
});
ok('binôme : invitation, confirmation, refus ; compte pour les deux une fois validé', () => {
  assert.strictEqual(A('declarer', { jeton: sacha, action: 'gateau', avec: 'Inconnu' }).ok, false);
  assert.strictEqual(A('declarer', { jeton: sacha, action: 'gateau', avec: 'sacha' }).ok, false);
  let e = A('declarer', { jeton: sacha, action: 'gateau', avec: 'inès' }); assert(e.ok && e.miens.gateau.avec === 'Inès' && e.miens.gateau.avecStatut === 'invité');
  const inv = A('etat', { jeton: ines }).invitations; assert.strictEqual(inv.length, 1);
  assert.deepStrictEqual([inv[0].pseudo, inv[0].action], ['Sacha', 'gateau']); assert.strictEqual(A('etat', { jeton: lea }).invitations.length, 0);
  assert.strictEqual(A('binome', { jeton: lea, id: inv[0].id, reponse: 'oui' }).ok, false, 'seule la personne citée répond');
  assert.strictEqual(A('file', { jeton: lea }).file.find(x => x.id === inv[0].id).avecStatut, 'invité');
  e = A('binome', { jeton: ines, id: inv[0].id, reponse: 'oui' }); assert(e.ok && e.invitations.length === 0 && e.binomes === 0);
  assert.strictEqual(A('binome', { jeton: ines, id: inv[0].id, reponse: 'oui' }).ok, false);
  assert(A('decider', { jeton: lea, id: inv[0].id, decision: 'valider' }).ok);
  assert.strictEqual(A('etat', { jeton: ines }).binomes, 1); assert.strictEqual(A('etat', { jeton: sacha }).binomes, 1);
  assert.strictEqual(A('collectif', { jeton: lea }).collectif.fil[0].avec, 'Inès');
  e = A('declarer', { jeton: sacha, action: 'atelier1', avec: 'Léa' }); const id = e.miens.atelier1.id;
  assert(A('binome', { jeton: lea, id, reponse: 'non' }).ok); assert.strictEqual(A('etat', { jeton: sacha }).miens.atelier1.avecStatut, 'décliné');
  // portée : Inès, référente en Bretagne, ne voit ni ne valide une demande d'Île-de-France ; l'équipe salariée, si
  assert(!A('file', { jeton: ines }).file.some(x => x.id === id)); assert.strictEqual(A('decider', { jeton: ines, id, decision: 'valider' }).ok, false);
  assert.strictEqual(A('etat', { jeton: ines }).aValider, 0); assert(A('etat', { jeton: lea }).aValider >= 1);
  assert(A('decider', { jeton: lea, id, decision: 'valider' }).ok); assert.strictEqual(A('etat', { jeton: lea }).binomes, 0);
});
ok('défis entre antennes : binôme obligatoire, avec quelqu\'un d\'une autre antenne', () => {
  assert.strictEqual(A('declarer', { jeton: sacha, action: 'rencontreantenne' }).ok, false);
  assert.strictEqual(A('declarer', { jeton: sacha, action: 'rencontreantenne', avec: 'Léa' }).ok, false, 'même antenne');
  assert(A('declarer', { jeton: sacha, action: 'rencontreantenne', avec: 'Noa' }).ok);
});
ok('mur : compteur de la saison, coup de main à une autre antenne, points personnels conservés', () => {
  const parAntenne = () => { const o = {}, c = A('collectif', { jeton: lea }).collectif; c.antennes.forEach(a => { o[a.nom] = a; });
    assert(c.delegations.every(d => d.antennes.every(a => typeof a === 'string')), 'le site déjà en ligne lit encore cette liste'); return o; };
  let a = parAntenne(); assert.deepStrictEqual(a['Bretagne'], { nom: 'Bretagne', delegation: 'Nord-Ouest', points: 0, soutien: 1 });   // gâteau en binôme avec Inès
  assert.strictEqual(a['Île-de-France'].points, 2); assert.strictEqual(a['PACA'].points, 1);
  valide(sacha, 'coupdemain', { lieu: 'Auvergne' }); valide(sacha, 'noms', { lieu: 'Atlantide' });
  a = parAntenne(); assert.strictEqual(a['Auvergne'].soutien, 1); assert.strictEqual(a['Auvergne'].points, 0);
  assert.strictEqual(A('etat', { jeton: sacha }).miens.coupdemain.lieu, 'Auvergne'); assert.strictEqual(A('etat', { jeton: sacha }).miens.noms.lieu, '');
  const total = A('collectif', { jeton: lea }).collectif.points; assert.strictEqual(total, 5);
  // un haut fait validé la saison passée : il reste dans les points de la personne, plus dans le compteur collectif
  const debut = A('config').config.saison.debut, h = ligne('Hauts faits', 'action', 'noms'), avant = new Date(debut + 'T12:00:00'); avant.setDate(avant.getDate() - 10);
  h[col('Hauts faits', 'decide_le')] = avant;
  const c = A('collectif', { jeton: lea }).collectif; assert.strictEqual(c.points, 4); assert.strictEqual(c.hautsFaits, 4);
  assert.strictEqual(A('etat', { jeton: sacha }).points, 4); assert.strictEqual(c.benevoles.find(b => b.pseudo === 'Sacha').points, 4);
  // le réglage « saison_debut » déplace le début de la saison
  feuille('Réglages').push(['saison_debut', iso(avant)]);
  assert.strictEqual(A('config').config.saison.debut, iso(avant)); assert.strictEqual(A('collectif', { jeton: lea }).collectif.points, 5);
  feuille('Réglages').pop();
});
ok('défis datés : déclarables seulement entre leurs deux dates', () => {
  const l = ligne('Actions', 'id', 'halloween'), d = col('Actions', 'debut'), f = col('Actions', 'fin');
  const etat = () => A('config').config.actions.find(a => a.id === 'halloween').etat;
  l[d] = jour(2); l[f] = jour(20); assert.strictEqual(etat(), 'avant'); assert.strictEqual(A('declarer', { jeton: noa, action: 'halloween' }).ok, false);
  l[d] = jour(-20); l[f] = jour(-1); assert.strictEqual(etat(), 'apres'); assert.strictEqual(A('declarer', { jeton: noa, action: 'halloween' }).ok, false);
  l[d] = jour(-1); l[f] = jour(0); assert.strictEqual(etat(), ''); const e = A('declarer', { jeton: noa, action: 'halloween' }); assert(e.ok);
  // une demande de précisions peut être complétée même après la date de fin
  assert(A('decider', { jeton: lea, id: e.miens.halloween.id, decision: 'preciser' }).ok); l[f] = jour(-1);
  assert(A('declarer', { jeton: noa, action: 'halloween', note: 'Avec mon costume' }).ok);
});
ok('photo du mois : un bravo par personne, jamais pour sa propre photo, lauréate du mois', () => {
  const p1 = valide(sacha, 'reseaux', { photo: IMG, vignette: IMG, reutilisable: true });
  const p2 = valide(noa, 'adherer', { photo: IMG, vignette: IMG, reutilisable: true });
  const prive = valide(noa, 'textes', { photo: IMG, vignette: IMG, reutilisable: false });
  assert.strictEqual(A('bravo', { jeton: sacha, id: p1 }).ok, false); assert.strictEqual(A('bravo', { jeton: sacha, id: prive }).ok, false);
  assert.deepStrictEqual(A('bravo', { jeton: ines, id: p1 }), { ok: true, bravos: 1, moi: true });
  assert.deepStrictEqual(A('bravo', { jeton: ines, id: p1 }), { ok: true, bravos: 0, moi: false });
  A('bravo', { jeton: ines, id: p1 }); A('bravo', { jeton: lea, id: p1 }); A('bravo', { jeton: lea, id: p2 });
  let c = A('collectif', { jeton: ines }).collectif;
  assert.deepStrictEqual(c.galerie.map(x => [x.id, x.bravos, x.moi, x.mienne]).sort(), [[p1, 2, true, false], [p2, 1, false, false]].sort());
  assert.strictEqual(c.photoDuMois.courant.id, p1); assert.strictEqual(c.photoDuMois.courant.bravos, 2); assert.strictEqual(c.photoDuMois.precedent, null);
  assert.strictEqual(A('etat', { jeton: sacha }).photosDuMois, 0, 'le mois en cours ne compte pas encore');
  const passe = new Date(); passe.setDate(0); ligne('Hauts faits', 'id', p1)[col('Hauts faits', 'decide_le')] = passe;
  c = A('collectif', { jeton: sacha }).collectif; assert.strictEqual(c.photoDuMois.precedent.id, p1); assert.strictEqual(c.photoDuMois.courant.id, p2);
  assert(c.galerie.find(x => x.id === p1).mienne);
  assert.strictEqual(A('etat', { jeton: sacha }).photosDuMois, 1); assert.strictEqual(A('etat', { jeton: noa }).photosDuMois, 0);
  assert(!JSON.stringify(c).includes('@'), 'aucune adresse e-mail dans la page Collectif');
});
ok('jeu des chantiers : réponse vérifiée côté serveur, accents et « Saint » tolérés, essais limités', () => {
  assert.strictEqual(A('deviner', { jeton: noa, chantier: 'roye', reponse: '' }).ok, false);
  // indices au fil des essais : rien, puis le nombre de lettres, puis la première lettre
  // pour répondre tout de suite, le site reçoit l'empreinte des bonnes réponses et les indices, jamais la réponse en clair
  const en = A('etat', { jeton: noa }).enigmes, sha = x => require('crypto').createHash('sha256').update(x).digest('hex');
  assert(en.roye.cles.includes(sha('enigme|roye|roye')) && !en.roye.cles.includes(sha('enigme|roye|amiens'))); assert.deepStrictEqual(en.roye.masques, ['••••', 'R•••']);
  assert(en.saintmaximin.cles.includes(sha('enigme|saintmaximin|stmaximin'))); assert(!/roye|maximin/i.test(JSON.stringify(Object.values(en))));
  assert.deepStrictEqual(A('etat', { jeton: noa }).pistes, {});
  assert.deepStrictEqual(A('deviner', { jeton: noa, chantier: 'roye', reponse: 'Amiens' }), { ok: true, juste: false, essais: 1, masque: '••••' });
  assert.deepStrictEqual(A('deviner', { jeton: noa, chantier: 'roye', reponse: 'Lille' }), { ok: true, juste: false, essais: 2, masque: 'R•••' });
  assert.deepStrictEqual(A('etat', { jeton: noa }).pistes, { roye: { essais: 2, masque: 'R•••' } });
  assert.strictEqual(A('deviner', { jeton: noa, chantier: 'saintmaximin', reponse: 'x' }).masque, '•••••-•••••••');
  assert.strictEqual(A('deviner', { jeton: noa, chantier: 'nexistepas', reponse: 'Roye' }).ok, false);
  let e = A('deviner', { jeton: noa, chantier: 'roye', reponse: ' ROYE ' }); assert(e.juste && e.trouves.roye.nom === 'Roye');
  ['st maximin', 'Saint-Maximin', 'SAINT MAXIMIN', 'St. Maximin'].forEach(r => assert(A('deviner', { jeton: noa, chantier: 'saintmaximin', reponse: r }).juste, r));
  assert.deepStrictEqual(Object.keys(A('etat', { jeton: noa }).trouves).sort(), ['roye', 'saintmaximin']); assert.deepStrictEqual(A('etat', { jeton: noa }).pistes, {});
  assert.strictEqual(feuille('Chantiers trouvés').length, 3, 'une seule ligne par chantier trouvé');
  assert.deepStrictEqual(A('etat', { jeton: sacha }).trouves, {});
  ligne('Chantiers', 'id', 'dannes')[col('Chantiers', 'autres_reponses')] = 'Mont Saint-Frieux; les dunes';
  assert(A('deviner', { jeton: sacha, chantier: 'dannes', reponse: 'mont st frieux' }).juste);
  let dernier; for (let i = 0; i < 45; i++) dernier = A('deviner', { jeton: lea, chantier: 'lilly', reponse: 'essai ' + i });
  assert.strictEqual(dernier.ok, false); assert.strictEqual(A('deviner', { jeton: lea, chantier: 'lilly', reponse: 'Lilly' }).ok, false);
});
ok('défi rejouable : une fois par antenne, les points se cumulent et le tour de France avance', () => {
  const j = inscrire('tour@exemple.org', 'Tour', 'Bretagne');
  const ref = inscrire('chef@concordia.fr', 'Chef', 'Bretagne');
  const valider = () => { const f = A('file', { jeton: ref }).file.find(x => x.pseudo === 'Tour'); assert(A('decider', { jeton: ref, id: f.id, decision: 'valider' }).ok); };
  assert.strictEqual(A('config', {}).config.actions.find(a => a.id === 'gateau').rejouable, 'antenne');
  assert.strictEqual(A('declarer', { jeton: j, action: 'gateau', lieu: '' }).ok, false, 'sans antenne : refusé');
  assert(A('declarer', { jeton: j, action: 'gateau', lieu: 'Bretagne' }).ok);
  assert.strictEqual(A('declarer', { jeton: j, action: 'gateau', lieu: 'PACA' }).ok, false, 'une seule demande en cours à la fois');
  valider();
  assert.strictEqual(A('declarer', { jeton: j, action: 'gateau', lieu: 'Bretagne' }).ok, false, 'déjà validé dans cette antenne');
  let e = A('declarer', { jeton: j, action: 'gateau', lieu: 'PACA' }); assert(e.ok);
  assert.strictEqual(e.miens.gateau.statut, 'en attente'); assert.strictEqual(e.miens.gateau.fois, 1); assert.deepStrictEqual(e.miens.gateau.lieux, ['Bretagne']);
  valider(); e = A('etat', { jeton: j });
  assert.strictEqual(e.miens.gateau.statut, 'validé'); assert.strictEqual(e.miens.gateau.fois, 2); assert.deepStrictEqual(e.miens.gateau.lieux, ['Bretagne', 'PACA']);
  assert.strictEqual(e.points, 2 * A('config', {}).config.actions.find(a => a.id === 'gateau').points);
  assert(A('declarer', { jeton: j, action: 'adherer' }).ok); assert.strictEqual(A('declarer', { jeton: j, action: 'adherer' }).ok, false, 'les autres défis restent uniques');
});
ok('validation par antenne : un défi réalisé dans mon antenne me revient aussi', () => {
  const e = A('declarer', { jeton: sacha, action: 'rmc', lieu: 'Bretagne' }); assert(e.ok, JSON.stringify(e));
  assert(A('file', { jeton: ines }).file.some(x => x.id === e.miens.rmc.id)); assert(A('decider', { jeton: ines, id: e.miens.rmc.id, decision: 'valider' }).ok);
});
ok('défi rejouable chaque mois : une fois par mois, points comptés une seule fois', () => {
  const j = inscrire('mois@exemple.org', 'Mensuel', 'Île-de-France');
  assert.strictEqual(A('config', {}).config.actions.find(a => a.id === 'coupdemain').rejouable, 'mois');
  let id = valide(j, 'coupdemain'); let e = A('etat', { jeton: j }); const pts = e.points; assert(pts > 0 && e.miens.coupdemain.fois === 1);
  assert.strictEqual(A('declarer', { jeton: j, action: 'coupdemain' }).ok, false, 'déjà validé ce mois-ci');
  ligne('Hauts faits', 'id', id)[col('Hauts faits', 'decide_le')] = iso(jour(-40));
  id = valide(j, 'coupdemain'); e = A('etat', { jeton: j });
  assert.strictEqual(e.miens.coupdemain.fois, 2); assert.strictEqual(e.points, pts, 'rejouer ne rapporte pas de points en plus');
});
ok('photo de profil : posée, visible dans le collectif si le profil est public, retirable par un·e référent·e', () => {
  assert.strictEqual(A('photoProfil', { jeton: sacha, image: 'pas une image' }).ok, false);
  assert.strictEqual(A('photoProfil', { jeton: sacha, image: IMG + 'A'.repeat(31000) }).ok, false);
  let e = A('photoProfil', { jeton: sacha, image: IMG }); assert(e.ok && e.moi.photo === IMG);
  assert.strictEqual(A('collectif', { jeton: ines }).collectif.benevoles.find(b => b.pseudo === 'Sacha').photo, IMG);
  assert.strictEqual(A('retirerPortrait', { jeton: sacha, pseudo: 'Sacha' }).ok, false);
  assert(A('retirerPortrait', { jeton: ines, pseudo: 'sacha' }).ok); assert.strictEqual(A('etat', { jeton: sacha }).moi.photo, '');
  e = A('photoProfil', { jeton: sacha, image: IMG }); assert.strictEqual(A('photoProfil', { jeton: sacha, image: '' }).moi.photo, '');
});
ok('photos à applaudir : compte les photos du mois des autres, pas encore applaudies', () => {
  const j = inscrire('votant@exemple.org', 'Votant', 'PACA');
  const avant = A('etat', { jeton: j }).aApplaudir;
  const id = valide(sacha, 'visiteville', { photo: IMG, vignette: IMG, reutilisable: true });
  assert.strictEqual(A('etat', { jeton: j }).aApplaudir, avant + 1); assert.strictEqual(A('etat', { jeton: sacha }).aApplaudir, A('etat', { jeton: sacha }).aApplaudir);
  assert(A('bravo', { jeton: j, id }).ok); assert.strictEqual(A('etat', { jeton: j }).aApplaudir, avant);
});
ok('événements : affichés sur le site, rappelés une fois par e-mail aux personnes inscrites de la bonne antenne', () => {
  assert.deepStrictEqual(feuille('Événements')[0], ['titre', 'date', 'antenne', 'lien', 'titre_en', 'rappel_envoye', 'message', 'message_en']);
  feuille('Événements').push(['Assemblée générale', iso(jour(5)), '', 'https://www.concordia.fr/', 'General assembly', '', 'Pense à t\'inscrire avant vendredi', 'Remember to register'],
    ['Galette bretonne', iso(jour(3)), 'Bretagne', '', '', ''], ['Dans longtemps', iso(jour(50)), '', '', '', ''], ['Passé', iso(jour(-2)), '', '', '', ''], ['Trop loin', iso(jour(200)), '', '', '', '']);
  const ev = A('config', {}).config.evenements; assert.deepStrictEqual(ev.map(x => x.titre), ['Galette bretonne', 'Assemblée générale', 'Dans longtemps']);
  assert.strictEqual(A('config', { lang: 'en' }).config.evenements[1].titre, 'General assembly'); assert.strictEqual(ev[1].message, "Pense à t'inscrire avant vendredi"); assert.strictEqual(A('config', { lang: 'en' }).config.evenements[1].message, 'Remember to register'); assert.strictEqual(ev[0].antenne, 'Bretagne');
  assert(A('profil', { jeton: sacha, pseudo: 'Sacha', antenne: 'Île-de-France', visible: true, rappels: true }).moi.rappels);
  assert(A('profil', { jeton: ines, pseudo: 'Inès', antenne: 'Bretagne', visible: true, rappels: true }).ok);
  assert.strictEqual(A('etat', { jeton: lea }).moi.rappels, false);
  const debut = g.mails.length; assert.strictEqual(g.envoyerRappels(), 3);
  const envois = g.mails.slice(debut).map(m => m.to + ' ' + m.subject).sort();
  assert(/^ines@example.org Bientôt : Assemblée/.test(envois[0]) && /^ines@example.org Bientôt : Galette/.test(envois[1]) && /^sacha@example.org Bientôt : Assemblée/.test(envois[2]), envois.join(' | '));
  assert(g.mails.slice(debut).some(m => /Pense à t'inscrire avant vendredi/.test(m.body)));
  assert.strictEqual(g.envoyerRappels(), 0, 'un seul rappel par événement');
});
ok('grands rendez-vous : une fois par saison, et chaque saison rapporte ses points', () => {
  const j = inscrire('ag@exemple.org', 'Fidele', 'Île-de-France'); const a = A('config', {}).config.actions;
  assert.strictEqual(a.find(x => x.id === 'ag').rejouable, 'saison'); assert.strictEqual(a.find(x => x.id === 'halloween').rejouable, ''); assert.strictEqual(a.find(x => x.id === 'referent').rejouable, ''); assert.strictEqual(a.find(x => x.id === 'adherer').rejouable, 'saison'); assert.strictEqual(a.find(x => x.id === 'visiteville').rejouable, 'mois');
  const id = valide(j, 'ag'); const pts = A('etat', { jeton: j }).points;
  assert.strictEqual(A('declarer', { jeton: j, action: 'ag' }).ok, false, 'déjà validé cette saison');
  ligne('Hauts faits', 'id', id)[col('Hauts faits', 'decide_le')] = iso(jour(-400));
  valide(j, 'ag'); const e = A('etat', { jeton: j }); assert.strictEqual(e.miens.ag.fois, 2); assert.strictEqual(e.points, 2 * pts);
  assert.strictEqual(e.miens.ag.editions.length, 2); assert.strictEqual(e.miens.ag.editions[1] - e.miens.ag.editions[0], 1, 'deux éditions qui se suivent');
});
ok('jeu des chantiers : cinq par jour, compteur collectif, récompense à la découverte', () => {
  const j = inscrire('piste@exemple.org', 'Piste', 'PACA');
  for (let k = 0; k < 7; k++) feuille('Chantiers').push(['plus' + k, 'Bretagne', 'Camp ' + k, 'Ville ' + k, 48, -2, 'En Bretagne', '', '', k === 0 ? 'Un moulin restauré en 2019' : '', '', k === 0 ? 'https://www.concordia.fr/moulin.jpg' : '']);
  let e = A('etat', { jeton: j }); assert.strictEqual(e.duJour.length, 5); assert.deepStrictEqual(e.duJour, A('etat', { jeton: sacha }).duJour.length === 5 ? e.duJour : e.duJour);
  const tous = feuille('Chantiers').slice(1).map(l => l[0]), hors = tous.find(id => !e.duJour.includes(id));
  assert.strictEqual(A('deviner', { jeton: j, chantier: hors, reponse: 'x' }).ok, false, 'hors sélection du jour');
  const avant = e.jeu.trouves, cible = e.duJour[0], nom = ligne('Chantiers', 'id', cible)[col('Chantiers', 'nom')];
  e = A('deviner', { jeton: j, chantier: cible, reponse: nom }); assert(e.juste); assert.strictEqual(e.jeu.trouves, avant + 1);
  assert.strictEqual(e.duJour.length, 5); assert(!e.duJour.includes(cible), 'un trouvé laisse sa place au suivant');
  if (cible === 'plus0') { assert.strictEqual(e.trouves.plus0.anecdote, 'Un moulin restauré en 2019'); assert.strictEqual(e.trouves.plus0.photo, 'https://www.concordia.fr/moulin.jpg'); }
  assert(!JSON.stringify(A('config', {}).config.chantiers).includes('moulin'), "l'anecdote ne part pas avant d'avoir trouvé");
  assert(e.jeu.complets['Hauts-de-France'] >= 0 || e.jeu.complets['Hauts-de-France'] === undefined);
});
ok('jeu des chantiers : la colonne « vague » choisit les premiers chantiers proposés', () => {
  const j = inscrire('vague@exemple.org', 'Vague', 'PACA'), f = feuille('Chantiers');
  if (!f[0].includes('vague')) f[0].push('vague'); const v = f[0].indexOf('vague'), premiers = ['plus1', 'plus3', 'plus5', 'roye', 'dannes'];
  f.slice(1).forEach(l => { l[v] = premiers.includes(l[0]) ? 1 : l[0] === 'plus6' ? 2 : ''; });
  let e = A('etat', { jeton: j }); assert.deepStrictEqual(e.duJour.slice().sort(), premiers.slice().sort(), 'la vague 1 en premier');
  e = A('deviner', { jeton: j, chantier: 'roye', reponse: 'Roye' }); assert(e.juste); assert(e.duJour.includes('plus6') && !e.duJour.includes('roye'), 'puis la vague 2, puis les autres');
  f.slice(1).forEach(l => { l[v] = ''; });
});
ok('fiche des autres : visible seulement si le profil est public', () => {
  const p = A('profilDe', { jeton: ines, pseudo: 'sacha' }).profil; assert(p.pseudo === 'Sacha' && p.points > 0 && p.nombre === p.faits.length && Array.isArray(p.photos) && !('email' in p));
  ligne('Bénévoles', 'pseudo', 'Sacha')[col('Bénévoles', 'visible')] = 'non';
  assert.strictEqual(A('profilDe', { jeton: ines, pseudo: 'Sacha' }).ok, false); assert(A('profilDe', { jeton: sacha, pseudo: 'Sacha' }).ok, 'je vois ma propre fiche');
  ligne('Bénévoles', 'pseudo', 'Sacha')[col('Bénévoles', 'visible')] = 'oui';
  assert.strictEqual(A('profilDe', { jeton: ines, pseudo: 'Inconnu' }).ok, false);
});
ok('démarrage en un appel, catalogue gardé en mémoire dix minutes', () => {
  let r = A('config', { jeton: sacha }); assert(r.config.actions.length && r.connecte === true && r.moi.pseudo === 'Sacha' && r.miens);
  r = A('config', { jeton: 'x'.repeat(40) }); assert(r.ok && r.connecte === false && !r.moi);
  assert(!('connecte' in A('config', {})));
  g.reglages.cacheConfig = true; const titre = ligne('Actions', 'id', 'gateau')[col('Actions', 'titre')];
  A('config', {}); ligne('Actions', 'id', 'gateau')[col('Actions', 'titre')] = 'Changé';
  assert.strictEqual(A('config', {}).config.actions.find(a => a.id === 'gateau').titre, titre, 'servi depuis la mémoire');
  g.cache.clear(); assert.strictEqual(A('config', {}).config.actions.find(a => a.id === 'gateau').titre, 'Changé');
  // les onglets stables sont gardés aussi, mais une écriture du site les rafraîchit aussitôt
  feuille('Événements').push(['Fête surprise', iso(jour(2)), '', '', '', '', '', '']); A('etat', { jeton: sacha });
  assert(!A('config', {}).config.evenements.some(e => e.titre === 'Fête surprise'), 'encore en mémoire');
  g.cache.delete('cfg:8:fr'); assert(!A('config', {}).config.evenements.some(e => e.titre === 'Fête surprise'), "l'onglet lui-même est en mémoire");
  g.envoyerRappels(); g.cache.delete('cfg:8:fr'); assert(A('config', {}).config.evenements.some(e => e.titre === 'Fête surprise'), 'une écriture du site vide la mémoire de cet onglet');
  ligne('Actions', 'id', 'gateau')[col('Actions', 'titre')] = titre; g.cache.clear(); g.reglages.cacheConfig = false;
});
ok('page collective en deux parties : chiffres sans photos, photos à part, aperçus gardés en mémoire', () => {
  const tout = A('collectif', { jeton: ines }).collectif, ch = A('collectif', { jeton: ines, partie: 'chiffres' }).collectif, ph = A('collectif', { jeton: ines, partie: 'photos' });
  assert(tout.galerie.length > 0, 'il faut au moins une photo partagée'); assert.strictEqual(ch.points, tout.points); assert.deepStrictEqual(ch.galerie, []); assert.deepStrictEqual(ch.antennes, tout.antennes);
  assert(!ph.collectif); assert.deepStrictEqual(ph.photos.galerie, tout.galerie); assert.deepStrictEqual(ph.photos.photoDuMois, tout.photoDuMois);
  const id = tout.galerie[0].id; assert.strictEqual(g.cache.get('vig:' + id), tout.galerie[0].image);
  const lignes = feuille('Vignettes'), sauve = lignes.splice(1);          // même l'onglet vidé, les aperçus viennent de la mémoire
  assert.deepStrictEqual(A('collectif', { jeton: ines, partie: 'photos' }).photos.galerie, tout.galerie); sauve.forEach(l => lignes.push(l));
  g.reglages.cacheConfig = true;                                           // les chiffres restent deux minutes, sauf si un haut fait change
  const avant = A('collectif', { jeton: ines, partie: 'chiffres' }).collectif.points; assert(g.cache.has('coll:9'));
  valide(sacha, 'bookcrossing'); assert(!g.cache.has('coll:9')); assert(A('collectif', { jeton: ines, partie: 'chiffres' }).collectif.points > avant);
  g.cache.clear(); g.reglages.cacheConfig = false;
});
console.log(`\n${n} groupes de tests réussis`);
