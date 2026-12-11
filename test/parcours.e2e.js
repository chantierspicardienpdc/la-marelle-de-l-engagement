// Parcours complet dans un vrai navigateur, sur le serveur local. Usage : node test/parcours.e2e.js [dossier des captures]
const { chromium } = require('playwright'); const { spawn } = require('child_process'); const path = require('path'); const assert = require('assert');
const PORT = 8137, URL0 = `http://localhost:${PORT}/`, out = process.argv[2];
(async () => {
  const srv = spawn('node', [path.join(__dirname, 'serveur.js'), PORT]); await new Promise(r => srv.stdout.once('data', r));
  const b = await chromium.launch(); const errs = [];
  try {
    const mail = async p => (await (await p.request.get(URL0 + '__mail')).json()).subject.slice(0, 6);
    const ouvrir = async (vp) => { const c = await b.newContext({ viewport: vp, deviceScaleFactor: 1 }); const p = await c.newPage();
      p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); }); await p.goto(URL0); await p.waitForSelector('#f-mail'); return p; };
    const inscrire = async (p, email, pseudo, antenne) => {
      await p.fill('#l-mail', email); await p.click('#f-mail button[type=submit]'); await p.waitForSelector('#l-code');
      await p.fill('#l-code', await mail(p)); await p.click('#f-code button[type=submit]'); await p.waitForSelector('#l-pseudo');
      await p.fill('#l-pseudo', pseudo); await p.selectOption('#l-antenne', antenne); await p.click('#f-nouveau button[type=submit]'); await p.waitForSelector('.progress'); };
    const shot = async (p, n) => { if (out) await p.screenshot({ path: path.join(out, n + '.png') }); };

    // 1. Sacha s'inscrit sur téléphone et déclare un haut fait avec photo
    const s = await ouvrir({ width: 390, height: 800 });
    await shot(s, '1-accueil');
    await inscrire(s, 'sacha@example.org', 'Sacha', 'Île-de-France');
    const photo = await s.screenshot();
    await s.click('[data-act="open"][data-v="crepes"]'); await s.setInputFiles('#f-photo', { name: 'crepes.png', mimeType: 'image/png', buffer: photo });
    await s.waitForSelector('#f-prev img'); await s.fill('#f-note', '42 crêpes vendues au marché de Noël.'); await s.check('#f-consent');
    await shot(s, '2-declaration'); await s.click('#f-send'); await s.waitForSelector('.stamp.wait');
    assert.strictEqual(await s.locator('.progress .big').innerText().then(t => t.replace(/\s+/g, ' ').trim()), '0 point');

    // 2. Inès, référente, valide sur ordinateur
    const i = await ouvrir({ width: 1100, height: 900 });
    await inscrire(i, 'ines@example.org', 'Inès', 'Bretagne');
    assert.strictEqual(await i.locator('#tabs a', { hasText: 'Validation' }).count(), 0, 'onglet Validation caché aux bénévoles');
    await i.request.get(URL0 + '__role?email=ines@example.org&role=' + encodeURIComponent('référent·e'));
    await i.reload(); await i.click('#tabs a:has-text("Validation")'); await i.waitForSelector('.sub img');
    await shot(i, '3-validation'); await i.click('[data-act="approve"]'); await i.waitForSelector('text=Aucune demande en attente');

    // 3. Sacha retrouve son tampon, ses points, épingle un favori
    await s.reload(); await s.waitForSelector('.stamp:not(.wait)');
    assert.strictEqual(await s.locator('.progress .big').innerText().then(t => t.replace(/\s+/g, ' ').trim()), '2 points');
    await s.click('[data-act="open"][data-v="crepes"]'); await s.waitForSelector('#sheet .ph img'); await s.click('#sheet [data-act="fav"]');
    await s.click('#sheet [data-act="close"]'); await s.click('#tabs a:has-text("Profil")'); await s.waitForSelector('.fav:not(.empty)'); await shot(s, '4-profil');

    // 4. Vue collective
    await i.click('#tabs a:has-text("Collectif")'); await i.waitForSelector('.photos img'); await shot(i, '5-collectif');
    assert.strictEqual(await i.locator('.tile .v').first().innerText(), '2');
    assert(await i.locator('.person h3', { hasText: 'Sacha' }).count() === 1);
    // 5. Déconnexion
    await s.click('[data-act="logout"]'); await s.waitForSelector('#f-mail');
    assert.deepStrictEqual(errs, []);
    console.log('Parcours complet réussi, aucune erreur dans le navigateur');
  } finally { await b.close(); srv.kill(); }
})().catch(e => { console.error('ÉCHEC', e); process.exit(1); });
