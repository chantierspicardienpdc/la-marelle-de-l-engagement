// Parcours complet dans un vrai navigateur, sur le serveur local. Usage : node test/parcours.e2e.js [dossier des captures]
const { chromium } = require('playwright'); const { spawn } = require('child_process'); const path = require('path'); const assert = require('assert');
const PORT = 8137, URL0 = `http://localhost:${PORT}/`, out = process.argv[2];
(async () => {
  const srv = spawn('node', [path.join(__dirname, 'serveur.js'), PORT]); await new Promise(r => srv.stdout.once('data', r));
  const b = await chromium.launch(); const errs = [];
  try {
    const mail = async p => (await (await p.request.get(URL0 + '__mail')).json()).subject.slice(0, 6);
    const ouvrir = async (vp) => { const c = await b.newContext({ viewport: vp, deviceScaleFactor: 1 }); const p = await c.newPage();
      p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); }); await p.goto(URL0); await p.waitForSelector('#f-entrer'); return p; };
    const inscrire = async (p, email, pseudo, antenne, plus) => {
      await p.click('[data-act="login-creer"]'); await p.fill('#l-mail', email); await p.click('#f-mail button[type=submit]'); await p.waitForSelector('#l-code');
      await p.fill('#l-code', await mail(p)); await p.click('#f-code button[type=submit]'); await p.waitForSelector('#l-pseudo');
      await p.fill('#l-pseudo', pseudo); await p.selectOption('#l-antenne', antenne); await p.fill('#l-nmdp', 'marelle-2026!'); if (plus) await plus(p); await p.click('#f-nouveau button[type=submit]'); await p.waitForSelector('.progress'); };
    // ouvre la photo en grand, attend l'original (plus large que la vignette), puis ferme
    const agrandir = async (p, bouton, fermer, capture) => {
      const petite = await p.locator(bouton + ' img').evaluate(e => e.naturalWidth);
      await p.click(bouton); await p.waitForSelector('#zoom[open] img:not(.flou)');
      await p.waitForFunction(n => document.querySelector('#zoom img').naturalWidth > n, petite);
      assert.strictEqual(await p.locator('#zoom-etat').innerText(), '');
      if (capture) { await p.waitForTimeout(400); await shot(p, capture); }
      await fermer(); await p.waitForSelector('#zoom:not([open])', { state: 'attached' }); };
    const shot = async (p, n) => { if (out) await p.screenshot({ path: path.join(out, n + '.png') }); };

    // 0. Une quête du mois est en cours (posée dans l'onglet Quêtes)
    await (await b.newContext()).request.get(URL0 + '__quete?nom=' + encodeURIComponent('Quête de décembre') + '&action=rmc&bonus=1');
    // 1. Sacha s'inscrit sur téléphone et déclare un haut fait avec photo
    const s = await ouvrir({ width: 390, height: 800 });
    await shot(s, '1-accueil');
    await inscrire(s, 'sacha@example.org', 'Sacha', 'Île-de-France');
    const photo = await s.screenshot();
    await s.click('[data-act="open"][data-v="crepes"]'); await s.setInputFiles('#f-photo', { name: 'crepes.png', mimeType: 'image/png', buffer: photo });
    await s.waitForSelector('#f-prev img'); await s.fill('#f-note', '42 crêpes vendues au marché de Noël.'); await s.check('#f-consent');
    await shot(s, '2-declaration'); await s.click('#f-send'); await s.waitForSelector('.stamp.wait');
    assert.strictEqual(await s.locator('.progress .big').innerText().then(t => t.replace(/\s+/g, ' ').trim()), '0 point');

    // 1 a. La quête s'affiche en haut des défis, avec son bonus, et se rappelle dans la fiche
assert(/Quête de décembre/.test(await s.locator('.quete .q-nom').innerText())); assert(/\+1 point bonus, soit 3 points au lieu de 2/.test(await s.locator('.quete').innerText()));
    assert(/2 points \+ 1 bonus/.test(await s.locator('[data-act="open"][data-v="rmc"].row .hint').innerText()));
    await s.evaluate(() => window.scrollTo(0, 0)); await s.waitForTimeout(2600); await shot(s, '1b-quete'); await s.click('.quete [data-act="open"]'); assert(/Quête de décembre : \+1 point bonus/.test(await s.locator('#sheet .quete-rappel').innerText())); await s.click('#sheet [data-act="close"]');
    // 1 bis. Sur un appareil tactile, « Prendre une photo » ouvre l'appareil photo ; sur ordinateur, seul « Choisir une image » apparaît
    assert.strictEqual(await s.locator('[data-act="open"][data-v="amis"]').count(), 1); await s.click('[data-act="open"][data-v="amis"]');
    assert(!(await s.locator('#sheet .btn.cam').isVisible()), 'pas de bouton appareil photo à la souris'); assert(await s.locator('#sheet [data-act="photo-fichier"]').isVisible());
    await s.setInputFiles('#f-cam', { name: 'direct.png', mimeType: 'image/png', buffer: photo }); await s.waitForSelector('#f-prev img');
    await s.click('[data-act="photo-retirer"]'); assert.strictEqual(await s.locator('#f-prev img').count(), 0); await s.click('#sheet [data-act="close"]');
    const ct = await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }); const t = await ct.newPage();
    await t.goto(URL0); await t.waitForSelector('#f-entrer'); await t.fill('#l-ident', 'sacha'); await t.fill('#l-mdp', 'marelle-2026!'); await t.click('#f-entrer button[type=submit]'); await t.waitForSelector('.progress');
    await t.tap('[data-act="open"][data-v="amis"]'); await t.waitForSelector('#sheet .btn.cam', { state: 'visible' });
    assert.strictEqual(await t.locator('#f-cam').getAttribute('capture'), 'environment');
    const [choix] = await Promise.all([t.waitForEvent('filechooser'), t.tap('#sheet .btn.cam')]); assert(choix.element());
    await choix.setFiles({ name: 'direct.png', mimeType: 'image/png', buffer: photo }); await t.waitForSelector('#f-prev img');
    if (out) await t.screenshot({ path: path.join(out, '2b-prendre-photo.png') }); await ct.close();

    // 2. Inès, référente, valide sur ordinateur
    const i = await ouvrir({ width: 1100, height: 900 });
    await inscrire(i, 'ines@example.org', 'Inès', 'Bretagne', p => p.fill('#l-parrain', 'sacha'));
    assert.strictEqual(await i.locator('#tabs a', { hasText: 'Validation' }).count(), 0, 'onglet Validation caché aux bénévoles');
    await i.request.get(URL0 + '__role?email=ines@example.org&role=' + encodeURIComponent('salarié·e'));
    await i.reload(); await i.click('#tabs a:has-text("Validation")'); await i.waitForSelector('.sub img');
    await agrandir(i, '.sub button.ph', () => i.keyboard.press('Escape'), '3b-photo-en-grand-ordinateur');
    await shot(i, '3-validation'); await i.click('[data-act="approve"]'); await i.waitForSelector('text=Aucune demande en attente');

    // 3. Sacha retrouve son tampon, ses points, épingle un favori
    await s.reload(); await s.waitForSelector('.stamp:not(.wait)');
    assert.strictEqual(await s.locator('.progress .big').innerText().then(t => t.replace(/\s+/g, ' ').trim()), '2 points');
    await s.click('[data-act="open"][data-v="crepes"]'); await s.waitForSelector('#sheet .ph img'); 
    await agrandir(s, '#sheet button.ph', () => s.click('#zoom .x'), '3c-photo-en-grand-telephone'); assert(await s.locator('#sheet[open]').count() === 1, 'la fiche reste ouverte');
    await s.click('#sheet [data-act="fav"]');
    await s.click('#sheet [data-act="close"]'); await s.click('#tabs a:has-text("Profil")'); await s.waitForSelector('.fav:not(.empty)'); await shot(s, '4-profil');
    // 3 a. Badges : premier haut fait et photo gagnés, les autres affichent leur avancement
    assert.deepStrictEqual(await s.locator('.badges li.ok b').allInnerTexts(), ['Premier pas', "Preuve à l'appui"]);
    assert(/1 \/ 3/.test(await s.locator('.badges li', { hasText: 'Les trois cases' }).innerText())); assert(/1 \/ 5/.test(await s.locator('.badges li', { hasText: 'Touche-à-tout' }).innerText()));
    assert(/Série en cours : 1 mois/.test(await s.locator('.section', { hasText: 'Mes badges' }).innerText())); assert(/2 badges/.test(await s.locator('.who').innerText()));
    await s.locator('.badges').scrollIntoViewIfNeeded(); await shot(s, '4-badges');

    // 3 bis. Filtres des défis : recherche sans accents, listes Niveau et Statut, remise à zéro
    await s.click('#tabs a:has-text("Défis")'); await s.waitForSelector('#f-q');
    const lignes = () => s.locator('#defis-liste .row').count();
    assert.strictEqual(await lignes(), 66); assert.strictEqual(await s.locator('.bilan').count(), 0);
    await s.fill('#f-q', 'reunion multi'); assert.strictEqual(await lignes(), 1); assert(/1 défi sur 66/.test(await s.locator('.bilan').innerText()));
    assert.strictEqual(await s.evaluate(() => document.activeElement.id), 'f-q', 'la recherche garde le curseur');
    await s.fill('#f-q', 'CREPES vente'); assert.strictEqual(await lignes(), 1); await shot(s, '4a-recherche');
    await s.selectOption('#f-st', 'todo'); assert.strictEqual(await lignes(), 0); assert(/Aucun défi/.test(await s.locator('.bilan').innerText()));
    await s.selectOption('#f-st', 'ok'); assert.strictEqual(await lignes(), 1);
    await s.fill('#f-q', ''); await s.selectOption('#f-st', 'all'); await s.selectOption('#f-lvl', '2');
    assert.strictEqual(await lignes(), 24); assert.strictEqual(await s.locator('#defis-liste .level').count(), 1);
    await s.click('[data-act="raz"]'); assert.strictEqual(await lignes(), 66);
    assert.strictEqual(await s.inputValue('#f-lvl'), '0'); assert.strictEqual(await s.inputValue('#f-q'), '');
    // 3 ter. Lien d'un défi : adresse du Conseil d'administration, page du site dans un nouvel onglet
    await s.click('[data-act="open"][data-v="ca1"]'); await s.waitForSelector('#sheet .ressource a[href="mailto:ca@concordia.fr"]');
    assert(/ca@concordia\.fr/.test(await s.locator('#sheet .ressource').innerText())); await shot(s, '4c-lien-defi'); await s.click('#sheet [data-act="close"]');
    await s.click('[data-act="open"][data-v="adherer"]'); assert.strictEqual(await s.locator('#sheet .ressource a').getAttribute('target'), '_blank'); await s.click('#sheet [data-act="close"]');
    await s.click('[data-act="open"][data-v="amis"]'); assert.strictEqual(await s.locator('#sheet .ressource').count(), 0); await s.click('#sheet [data-act="close"]');
    // 3 quater. Parcours : tous les défis rangés par niveau, recherche et avancement
    await s.click('#tabs a:has-text("Parcours")'); await s.waitForSelector('#p-q');
    const chemins = () => s.locator('#parcours-liste .path').count();
    assert.strictEqual(await chemins(), 18); assert.strictEqual(await s.locator('#parcours-liste .steps [data-act="open"]').count(), 66);
    const fonds = s.locator('.path', { hasText: 'Collecte de fonds' });
    assert(/1 \/ 2 niveaux/.test(await fonds.locator('.state').innerText())); assert.strictEqual(await fonds.locator('.steps > li').count(), 2);
    await s.fill('#p-q', 'crepes'); assert.strictEqual(await chemins(), 1); assert(/1 parcours sur 18/.test(await s.locator('.bilan').innerText()));
    assert.strictEqual(await s.evaluate(() => document.activeElement.id), 'p-q');
    await s.fill('#p-q', 'Textes fond'); assert.strictEqual(await chemins(), 1); assert.strictEqual(await s.locator('.path .steps [data-act="open"]').count(), 3);
    await s.fill('#p-q', ''); await s.selectOption('#p-av', 'cours'); assert.strictEqual(await chemins(), 1); await shot(s, '4d-parcours-telephone');
    await s.selectOption('#p-av', 'fini'); assert.strictEqual(await chemins(), 0); assert(/Aucun parcours/.test(await s.locator('.bilan').innerText()));
    await s.selectOption('#p-av', 'neuf'); assert.strictEqual(await chemins(), 17);
    await s.click('[data-act="raz"]'); assert.strictEqual(await chemins(), 18); assert.strictEqual(await s.inputValue('#p-av'), 'all');
    await i.click('#tabs a:has-text("Parcours")'); await i.waitForSelector('.path'); await shot(i, '4e-parcours-ordinateur');
    await s.click('#tabs a:has-text("Profil")'); await s.waitForSelector('[data-act="logout"]');
    await i.click('#tabs a:has-text("Défis")'); await i.selectOption('#f-lvl', '2'); await shot(i, '4b-filtres-ordinateur'); await i.selectOption('#f-lvl', '0');

    // 4. Vue collective
    await i.click('#tabs a:has-text("Photos")'); await i.waitForSelector('.photos img'); await agrandir(i, '.photos button.ph', () => i.click('#zoom img'));
    assert.strictEqual(await i.locator('.vedette').count(), 0);
    await i.click('.photos .bravo'); await i.waitForSelector('.photos .bravo.on'); assert(/Bravo 1/.test(await i.locator('.photos .bravo').innerText()));
    await i.reload(); await i.waitForSelector('.vedette'); assert(/En tête ce mois-ci/.test(await i.locator('.vedette').innerText()) && /1 bravo/.test(await i.locator('.vedette').innerText())); await shot(i, '5-photos');
    await i.click('#tabs a:has-text("Collectif")'); await i.waitForSelector('.fil'); assert.strictEqual(await i.locator('.photos').count(), 0, 'la photothèque a son propre onglet');
    assert(/Sacha/.test(await i.locator('.fil li').first().innerText()) && /vente de crêpes/.test(await i.locator('.fil li').first().innerText())); assert.strictEqual(await i.locator('.fil li').count(), 1); await i.evaluate(() => window.scrollTo(0, 0)); await i.waitForTimeout(2600); await shot(i, '5b-fil');
    assert.strictEqual(await i.locator('.tile .v').first().innerText(), '2');
    assert(await i.locator('.person h3', { hasText: 'Sacha' }).count() === 1);
    // 4 bis. Le mur de la saison, ses paliers, et un bravo qui fait la photo du mois
    assert(/Le mur qui nous sépare de la paix/.test(await i.locator('.goal h3').innerText())); assert(/Saison \d{4}-\d{4}/.test(await i.locator('.goal').innerText()));
    await i.waitForSelector('.mur image'); assert.strictEqual(await i.locator('.mur svg').getAttribute('preserveAspectRatio'), 'xMidYMid slice');   // la photo se révèle derrière les briques
    assert.strictEqual(await i.locator('.mur text').innerHTML(), 'PAIX'); assert.strictEqual(await i.locator('.mur rect:not(.ciel)').count(), 124, 'une brique tombée sur 125');
    assert.deepStrictEqual(await i.locator('.etapes b').allInnerTexts(), ['100', '300', '600', '1 000'].map(x => x.replace(' ', ' ')));
    assert(/T-shirt Concordia \?/.test(await i.locator('.etapes').innerText()) && /encore 98 points/.test(await i.locator('.etapes li').first().innerText()));
    await i.evaluate(() => window.scrollTo(0, 0)); await shot(i, '7-mur');

    // 4 ter. Binôme : Sacha déclare un défi fait avec Inès, en Bretagne ; elle confirme puis valide
    await s.click('#tabs a:has-text("Défis")'); await s.click('[data-act="open"][data-v="gateau"]');
    assert.strictEqual(await s.inputValue('#f-lieu'), 'Île-de-France', "l'antenne de la personne est proposée d'office");
    await s.fill('#f-avec', 'Personne'); await s.click('#f-send'); await s.waitForSelector('#toast.on:has-text("Aucun carnet")');
    await s.selectOption('#f-lieu', 'Bretagne'); await s.fill('#f-avec', 'inès'); await shot(s, '8-declaration-binome'); await s.click('#f-send'); await s.waitForSelector('#sheet:not([open])', { state: 'attached' });
    await s.click('[data-act="open"][data-v="gateau"]'); assert(/En binôme avec Inès · en attente de sa confirmation/.test(await s.locator('#sheet').innerText())); await s.click('#sheet [data-act="close"]');
    await i.click('#tabs a:has-text("Défis")'); await i.reload(); await i.waitForSelector('.invit');
    assert(/Sacha dit avoir réalisé ce défi avec toi/.test(await i.locator('.invit').innerText())); await shot(i, '8b-invitation-binome');
    await i.click('[data-act="duo-oui"]'); await i.waitForSelector('.invit', { state: 'detached' });
    await i.click('#tabs a:has-text("Validation")'); await i.waitForSelector('.sub');
    assert(/En binôme avec Inès · confirmé/.test(await i.locator('.sub').innerText()) && /Réalisé dans l'antenne Bretagne/.test(await i.locator('.sub').innerText()));
    await i.click('[data-act="approve"]'); await i.waitForSelector('text=Aucune demande en attente');
    // le coup de main compte pour la Bretagne ; les antennes sans brique sont signalées
    await i.click('#tabs a:has-text("Collectif")'); await i.waitForSelector('.appel');
    const appel = await i.locator('.appel').innerText(); assert(/Auvergne/.test(appel) && /trouver leur paix/.test(appel) && !/Bretagne|Île-de-France/.test(appel), appel);
    assert(/dont 1 grâce aux autres antennes/.test(await i.locator('.rank').innerText())); assert(/Sacha avec Inès/.test(await i.locator('.fil li').first().innerText()));
    await i.locator('.appel').scrollIntoViewIfNeeded(); await shot(i, '7b-antennes');

    // Défi rejouable : une fois validé en Bretagne, Sacha peut le refaire dans une autre antenne (pas deux fois la même)
    await s.reload(); await s.waitForSelector('[data-act="open"][data-v="gateau"]'); await s.click('[data-act="open"][data-v="gateau"]');
    assert(/1 antenne sur 10/.test(await s.locator('#sheet').innerText())); await s.click('#sheet [data-act="encore"]'); await s.waitForSelector('#f-lieu');
    assert(!(await s.locator('#f-lieu option').allInnerTexts()).includes('Bretagne')); await s.selectOption('#f-lieu', 'PACA'); await shot(s, '8c-rejouer-autre-antenne');
    await s.click('#f-send'); await s.waitForSelector('#sheet:not([open])', { state: 'attached' });
    await s.click('[data-act="open"][data-v="gateau"]'); assert(/Envoyé le/.test(await s.locator('#sheet').innerText()) && /PACA/.test(await s.locator('#sheet').innerText()));
    await s.click('#sheet [data-act="withdraw"]'); await s.waitForSelector('#toast.on:has-text("Demande retirée")');
    // Seconde vague : lien CEC, photo de profil, rappels, événements à venir
    await s.click('#tabs a:has-text("Profil")'); await s.waitForSelector('.cec'); assert(/lecomptebenevole/.test(await s.locator('.cec a').getAttribute('href')));
    await s.setInputFiles('#p-photo', { name: 'moi.png', mimeType: 'image/png', buffer: photo }); await s.waitForSelector('img.avatar'); await s.waitForSelector('#toast.on:has-text("Photo de profil enregistrée")');
    await s.check('#p-rappels'); await s.click('#f-profil [type="submit"]'); await s.waitForSelector('#toast.on:has-text("Profil enregistré")'); await shot(s, '10-profil-photo');
    const dansDix = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    await s.request.get(URL0 + '__evenement?titre=' + encodeURIComponent('Assemblée générale') + '&date=' + dansDix);
    await s.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('hf_config')).forEach(k => localStorage.removeItem(k)));
    await s.click('#tabs a:has-text("Défis")'); await s.reload(); await s.waitForSelector('.agenda'); assert(/Assemblée générale/.test(await s.locator('.agenda').innerText()) && /Événement national/.test(await s.locator('.agenda').innerText())); await shot(s, '10b-agenda');
    await i.click('#tabs a:has-text("Collectif")'); await i.reload(); await i.waitForSelector('.person img.avatar'); assert.strictEqual(await i.locator('[data-act="portrait-retirer"]').count(), 1);
    await i.click('.person [data-act="fiche"]'); await i.waitForSelector('#sheet .fiche'); assert(/Sacha/.test(await i.locator('#sheet-title').innerText()) && /hauts? faits? validés?/.test(await i.locator('#sheet .fiche').innerText())); await shot(i, '10c-fiche'); await i.click('#sheet [data-act="close"]');
    // 4 quater. Jeux : grille de bingo et carte des chantiers à deviner
    await s.reload(); await s.click('#tabs a:has-text("Jeux")'); await s.waitForSelector('.verrou .voile');
    assert(/Ouverture le 1er mai/.test(await s.locator('.verrou .voile').innerText())); assert.strictEqual(await s.locator('.grille button').count(), 0);   // bingo à venir : visible mais fermé
    assert(await s.evaluate(() => document.querySelector('.chantiers').compareDocumentPosition(document.querySelector('.bingo')) & 4), 'les chantiers passent avant le bingo');
    await s.locator('.bingo').scrollIntoViewIfNeeded(); await shot(s, '9a-jeux-bingo-ferme');
    await s.request.get(URL0 + '__cellule?onglet=Bingo&ligne=1&col=1&v=2026-01-01'); await s.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('hf_config')).forEach(k => localStorage.removeItem(k)));
    await s.reload(); await s.click('#tabs a:has-text("Jeux")'); await s.waitForSelector('.grille button');
    assert.strictEqual(await s.locator('.grille .case').count(), 9); assert.deepStrictEqual(await s.locator('.grille .case.ok .t').allInnerTexts().then(x => x.length), 1);
    assert(/1 case validée sur 9/.test(await s.locator('.bingo').innerText()));
    assert.strictEqual(await s.locator('.devinettes li').count(), 5); assert.strictEqual(await s.locator('.carte .pt').count(), 5);
    assert.strictEqual(await s.locator('#ch-saintmaximin .nom').innerText(), 'Chantier mystère'); assert(/Dans l'Oise \(60\)/.test(await s.locator('#ch-saintmaximin').innerText()));   // au départ : seulement le département
    assert(!(await s.content()).includes('Maximin'), 'la réponse ne se lit pas dans la page');
    await s.fill('#d-roye', 'Amiens'); await s.click('#ch-roye button[type=submit]'); await s.waitForSelector('#toast.on:has-text("le nombre de lettres")'); assert.strictEqual(await s.locator('#ch-roye .nom').innerText(), '••••');
    await s.fill('#d-roye', 'Lille'); await s.click('#ch-roye button[type=submit]'); await s.waitForSelector('#toast.on:has-text("la première lettre")'); assert.strictEqual(await s.locator('#ch-roye .nom').innerText(), 'R•••');
    await s.fill('#d-saintmaximin', 'saint maximin'); await s.press('#d-saintmaximin', 'Enter'); await s.waitForSelector('#ch-saintmaximin.ok');
    await s.waitForSelector('#ch-saintmaximin .nom:text-is("Saint-Maximin")'); await s.waitForSelector('.ensemble:has-text("1 chantier trouvé par tout Concordia")');   // affiché tout de suite, puis complété par le serveur assert(/1 chantier trouvé par tout Concordia/.test(await s.locator('.ensemble').innerText()) && /Déjà trouvés/.test(await s.locator('.chantiers').innerText()));
    await s.reload(); await s.waitForSelector('#ch-roye'); assert.strictEqual(await s.locator('#ch-roye .nom').innerText(), 'R•••', 'les indices restent acquis après rechargement'); assert.strictEqual(await s.locator('.carte .pt.ok').count(), 1);
    assert(/1 chantier trouvé sur 5/.test(await s.locator('.chantiers').innerText()));
    await s.evaluate(() => window.scrollTo(0, 0)); await s.waitForTimeout(3800); await shot(s, '9-jeux-bingo'); await s.locator('.chantiers').scrollIntoViewIfNeeded(); await shot(s, '9b-jeux-chantiers');
    await i.click('#tabs a:has-text("Jeux")'); await i.waitForSelector('.carte'); await shot(i, '9c-jeux-ordinateur');
    // Profil : badge du binôme, tour de France des antennes
    await s.click('#tabs a:has-text("Profil")'); await s.waitForSelector('.escales');
    assert((await s.locator('.badges li.ok b').allInnerTexts()).includes('En binôme'));
    assert.deepStrictEqual(await s.locator('.escales li.ok').allInnerTexts().then(x => x.map(y => y.replace(/\s*\(visitée\)/, '').trim())), ['Île-de-France', 'Bretagne']);
    assert.strictEqual(await s.locator('.tour .pt.ok').count(), 2); await s.locator('.tour').scrollIntoViewIfNeeded(); await shot(s, '10-tour-de-france');

    // 4 quinquies. Défis datés, parcours de saison, défis à faire forcément à deux
    await s.request.get(URL0 + '__dates?id=galette&debut=5&fin=40'); await s.request.get(URL0 + '__dates?id=halloween&debut=-40&fin=-5'); await s.request.get(URL0 + '__dates?id=findannee&debut=-5&fin=20');
    await s.click('#tabs a:has-text("Parcours")'); await s.reload(); await s.waitForSelector('.path');
    const fetes = s.locator('.path', { hasText: "D'une fête à l'autre" });
    assert(/0 \/ 3 défis/.test(await fetes.locator('.state').innerText())); assert.strictEqual(await fetes.locator('.steps > li').count(), 3);
    const pas = await fetes.locator('.steps .s').allInnerTexts(); assert(/terminé pour cette saison/.test(pas[0]) && /jusqu'au/.test(pas[1]) && /ouvre le/.test(pas[2]), pas.join(' | '));
    await fetes.scrollIntoViewIfNeeded(); await shot(s, '11-parcours-fetes');
    await fetes.locator('[data-v="galette"]').click(); assert(/Ce défi ouvre le/.test(await s.locator('#sheet').innerText())); assert.strictEqual(await s.locator('#sheet #f').count(), 0); await s.click('#sheet .acts [data-act="close"]');
    await fetes.locator('[data-v="findannee"]').click(); assert.strictEqual(await s.locator('#sheet #f').count(), 1); await s.click('#sheet .x');
    await s.locator('.path', { hasText: 'Entre antennes' }).locator('[data-v="rencontreantenne"]').click();
    assert.strictEqual(await s.locator('#f-avec').getAttribute('required'), ''); await s.fill('#f-avec', 'inès'); await s.click('#f-send'); await s.waitForSelector('#sheet:not([open])', { state: 'attached' });

    // 4 sexies. Version anglaise : le drapeau bascule tout le site, et on revient au français
    await s.click('#tabs a:has-text("Défis")'); await s.click('.lang'); await s.waitForSelector('#tabs a:has-text("Challenges")');
    assert.strictEqual(await s.evaluate(() => document.documentElement.lang), 'en');
    assert.deepStrictEqual(await s.locator('#tabs a').allInnerTexts(), ['Challenges', 'Paths', 'Games', 'Photos', 'Profile', 'Together']);
    assert(/Organise a crêpe sale/.test(await s.locator('[data-act="open"][data-v="crepes"]').innerText()) && /Validated on \d+ \w+ \d{4}/.test(await s.locator('[data-act="open"][data-v="crepes"]').innerText()));
    assert.strictEqual(await s.locator('.level h2').first().innerText(), 'Easy & Fun'); assert(/On the trail of commitment/.test(await s.locator('.brand').innerText()));
    assert(/3 points/.test(await s.locator('.progress').innerText()) && /validated achievements out of 66/.test(await s.locator('.progress').innerText()));
    assert(await s.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'pas de débordement au téléphone en anglais');
    await s.evaluate(() => window.scrollTo(0, 0)); await s.waitForTimeout(3800); await shot(s, '12-anglais');
    await s.click('[data-act="open"][data-v="amis"]'); assert(/Send for validation/.test(await s.locator('#sheet').innerText()) && /In which branch\?/.test(await s.locator('#sheet').innerText())); await shot(s, '12b-anglais-declaration'); await s.click('#sheet .x');
    await s.click('#tabs a:has-text("Together")'); await s.waitForSelector('.mur'); assert.strictEqual(await s.locator('.mur text').innerHTML(), 'PEACE'); assert(/The wall between us and peace/.test(await s.locator('.goal').innerText()));
    assert(/Have you ever seen a Concordia T-shirt\?/.test(await s.locator('.etapes').innerText())); await shot(s, '12c-anglais-mur');
    await s.reload(); await s.waitForSelector('#tabs a:has-text("Challenges")');            // la langue est retenue sur l'appareil
    await s.click('.lang'); await s.waitForSelector('#tabs a:has-text("Défis")'); assert.strictEqual(await s.evaluate(() => document.documentElement.lang), 'fr');
    // en anglais, les messages du serveur et l'e-mail du code sont traduits
    const en = await ouvrir({ width: 390, height: 800 }); await en.click('.lang'); await en.waitForSelector('h2:has-text("Open your logbook")');
    await en.fill('#l-ident', 'sacha'); await en.fill('#l-mdp', 'pas-le-bon'); await en.click('#f-entrer button[type=submit]'); await en.waitForSelector('#toast.on:has-text("Wrong username or password")');
    await en.click('[data-act="login-creer"]'); await en.fill('#l-mail', 'noa@example.org'); await en.click('#f-mail button[type=submit]'); await en.waitForSelector('#l-code');
    assert(/your code/.test((await (await en.request.get(URL0 + '__mail')).json()).subject));
    // 4 septies. Profil privé : la première fois, une fenêtre propose de le rendre public
    await en.fill('#l-code', await mail(en)); await en.click('#f-code button[type=submit]'); await en.waitForSelector('#l-pseudo'); await en.click('.lang'); await en.waitForSelector('h2:has-text("Bienvenue")');
    await en.fill('#l-pseudo', 'Noa'); await en.selectOption('#l-antenne', 'PACA'); await en.fill('#l-nmdp', 'marelle-2026!'); await en.uncheck('#l-visible'); await en.click('#f-nouveau button[type=submit]');
    await en.waitForSelector('#sheet[open]:has-text("Partage tes meilleurs moments")'); await en.waitForTimeout(3800); await shot(en, '13-profil-public');
    await en.click('[data-act="profil-public"]'); await en.waitForSelector('#toast.on:has-text("maintenant public")');
    await en.click('#tabs a:has-text("Profil")'); assert(await en.isChecked('#p-visible')); await en.reload(); await en.waitForSelector('.who');
    // à la place, une fois par mois : le rappel d'aller applaudir les photos
    await en.waitForSelector('#sheet[open]:has-text("N\'oublie pas de voter")'); assert(!/Partage tes meilleurs moments/.test(await en.locator('#sheet').innerText())); await shot(en, '13b-rappel-vote');
    await en.click('#sheet a[href="#photos"]'); await en.waitForSelector('.photos img'); assert.strictEqual(await en.locator('#sheet[open]').count(), 0);
    await en.reload(); await en.waitForSelector('.photos img'); await en.waitForTimeout(1500); assert.strictEqual(await en.locator('#sheet[open]').count(), 0, 'une seule fois par mois');
    await s.click('#tabs a:has-text("Profil")'); await s.waitForSelector('[data-act="logout"]');
    // 5. Déconnexion, mauvais mot de passe, puis reconnexion par pseudo + mot de passe
    await s.click('[data-act="logout"]'); await s.waitForSelector('#f-entrer'); await shot(s, '6-connexion');
    await s.fill('#l-ident', 'sacha'); await s.fill('#l-mdp', 'pas-le-bon'); await s.click('#f-entrer button[type=submit]');
    await s.waitForSelector('#toast.on:has-text("incorrect")');
    await s.fill('#l-ident', 'sacha'); await s.fill('#l-mdp', 'marelle-2026!'); await s.click('#f-entrer button[type=submit]'); await s.waitForSelector('.progress');
    // 6. Mot de passe oublié : code par e-mail, nouveau mot de passe
    await s.click('#tabs a:has-text("Profil")'); await s.click('[data-act="logout"]'); await s.waitForSelector('#f-entrer');
    await s.click('[data-act="login-oubli"]'); await s.fill('#l-mail', 'sacha@example.org'); await s.click('#f-mail button[type=submit]'); await s.waitForSelector('#l-code');
    await s.fill('#l-code', await mail(s)); await s.click('#f-code button[type=submit]'); await s.waitForSelector('#f-mdp');
    await s.fill('#l-nmdp', 'nouveau-secret-9'); await s.click('#f-mdp button[type=submit]'); await s.waitForSelector('.progress');
    assert.deepStrictEqual(errs, []);
    console.log('Parcours complet réussi, aucune erreur dans le navigateur');
  } finally { await b.close(); srv.kill(); }
})().catch(e => { console.error('ÉCHEC', e); process.exit(1); });
