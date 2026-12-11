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
    const inscrire = async (p, email, pseudo, antenne) => {
      await p.click('[data-act="login-creer"]'); await p.fill('#l-mail', email); await p.click('#f-mail button[type=submit]'); await p.waitForSelector('#l-code');
      await p.fill('#l-code', await mail(p)); await p.click('#f-code button[type=submit]'); await p.waitForSelector('#l-pseudo');
      await p.fill('#l-pseudo', pseudo); await p.selectOption('#l-antenne', antenne); await p.fill('#l-nmdp', 'marelle-2026!'); await p.click('#f-nouveau button[type=submit]'); await p.waitForSelector('.progress'); };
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
    await inscrire(i, 'ines@example.org', 'Inès', 'Bretagne');
    assert.strictEqual(await i.locator('#tabs a', { hasText: 'Validation' }).count(), 0, 'onglet Validation caché aux bénévoles');
    await i.request.get(URL0 + '__role?email=ines@example.org&role=' + encodeURIComponent('référent·e'));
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
    assert.strictEqual(await lignes(), 58); assert.strictEqual(await s.locator('.bilan').count(), 0);
    await s.fill('#f-q', 'reunion multi'); assert.strictEqual(await lignes(), 1); assert(/1 défi sur 58/.test(await s.locator('.bilan').innerText()));
    assert.strictEqual(await s.evaluate(() => document.activeElement.id), 'f-q', 'la recherche garde le curseur');
    await s.fill('#f-q', 'CREPES vente'); assert.strictEqual(await lignes(), 1); await shot(s, '4a-recherche');
    await s.selectOption('#f-st', 'todo'); assert.strictEqual(await lignes(), 0); assert(/Aucun défi/.test(await s.locator('.bilan').innerText()));
    await s.selectOption('#f-st', 'ok'); assert.strictEqual(await lignes(), 1);
    await s.fill('#f-q', ''); await s.selectOption('#f-st', 'all'); await s.selectOption('#f-lvl', '2');
    assert.strictEqual(await lignes(), 23); assert.strictEqual(await s.locator('#defis-liste .level').count(), 1);
    await s.click('[data-act="raz"]'); assert.strictEqual(await lignes(), 58);
    assert.strictEqual(await s.inputValue('#f-lvl'), '0'); assert.strictEqual(await s.inputValue('#f-q'), '');
    // 3 ter. Lien d'un défi : adresse du Conseil d'administration, page du site dans un nouvel onglet
    await s.click('[data-act="open"][data-v="ca1"]'); await s.waitForSelector('#sheet .ressource a[href="mailto:ca@concordia.fr"]');
    assert(/ca@concordia\.fr/.test(await s.locator('#sheet .ressource').innerText())); await shot(s, '4c-lien-defi'); await s.click('#sheet [data-act="close"]');
    await s.click('[data-act="open"][data-v="adherer"]'); assert.strictEqual(await s.locator('#sheet .ressource a').getAttribute('target'), '_blank'); await s.click('#sheet [data-act="close"]');
    await s.click('[data-act="open"][data-v="amis"]'); assert.strictEqual(await s.locator('#sheet .ressource').count(), 0); await s.click('#sheet [data-act="close"]');
    // 3 quater. Parcours : tous les défis rangés par niveau, recherche et avancement
    await s.click('#tabs a:has-text("Parcours")'); await s.waitForSelector('#p-q');
    const chemins = () => s.locator('#parcours-liste .path').count();
    assert.strictEqual(await chemins(), 16); assert.strictEqual(await s.locator('#parcours-liste .steps [data-act="open"]').count(), 58);
    const fonds = s.locator('.path', { hasText: 'Collecte de fonds' });
    assert(/1 \/ 2 niveaux/.test(await fonds.locator('.state').innerText())); assert.strictEqual(await fonds.locator('.steps > li').count(), 2);
    await s.fill('#p-q', 'crepes'); assert.strictEqual(await chemins(), 1); assert(/1 parcours sur 16/.test(await s.locator('.bilan').innerText()));
    assert.strictEqual(await s.evaluate(() => document.activeElement.id), 'p-q');
    await s.fill('#p-q', 'Textes fond'); assert.strictEqual(await chemins(), 1); assert.strictEqual(await s.locator('.path .steps [data-act="open"]').count(), 3);
    await s.fill('#p-q', ''); await s.selectOption('#p-av', 'cours'); assert.strictEqual(await chemins(), 1); await shot(s, '4d-parcours-telephone');
    await s.selectOption('#p-av', 'fini'); assert.strictEqual(await chemins(), 0); assert(/Aucun parcours/.test(await s.locator('.bilan').innerText()));
    await s.selectOption('#p-av', 'neuf'); assert.strictEqual(await chemins(), 15);
    await s.click('[data-act="raz"]'); assert.strictEqual(await chemins(), 16); assert.strictEqual(await s.inputValue('#p-av'), 'all');
    await i.click('#tabs a:has-text("Parcours")'); await i.waitForSelector('.path'); await shot(i, '4e-parcours-ordinateur');
    await s.click('#tabs a:has-text("Profil")'); await s.waitForSelector('[data-act="logout"]');
    await i.click('#tabs a:has-text("Défis")'); await i.selectOption('#f-lvl', '2'); await shot(i, '4b-filtres-ordinateur'); await i.selectOption('#f-lvl', '0');

    // 4. Vue collective
    await i.click('#tabs a:has-text("Collectif")'); await i.waitForSelector('.photos img'); await agrandir(i, '.photos button.ph', () => i.click('#zoom img')); await shot(i, '5-collectif');
    assert(/Sacha/.test(await i.locator('.fil li').first().innerText()) && /vente de crêpes/.test(await i.locator('.fil li').first().innerText())); assert.strictEqual(await i.locator('.fil li').count(), 1); await i.evaluate(() => window.scrollTo(0, 0)); await i.waitForTimeout(2600); await shot(i, '5b-fil');
    assert.strictEqual(await i.locator('.tile .v').first().innerText(), '2');
    assert(await i.locator('.person h3', { hasText: 'Sacha' }).count() === 1);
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
