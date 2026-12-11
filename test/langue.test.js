// Version anglaise : chaque texte du site et chaque message du serveur a sa traduction dans docs/en.js.
// Usage : node test/langue.test.js [--liste]  (--liste affiche les textes à traduire)
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const lis = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
// lit une chaîne JavaScript commençant à la position i (guillemet simple, double ou accent grave)
function chaine(src, i) {
  const q = src[i]; let j = i + 1, brut = '';
  while (j < src.length && src[j] !== q) { if (src[j] === '\\') { brut += src[j] + src[j + 1]; j += 2; } else brut += src[j++]; }
  if (q === '`' && brut.includes('${')) return null;
  return { texte: vm.runInNewContext(q + brut + q), fin: j + 1 };
}
function textesDuSite(src) {
  const cles = new Set();
  const re = /(^|[^\w$.])(t|pl)\(/g; let m;
  while ((m = re.exec(src))) {
    let i = re.lastIndex;
    if (m[2] === 'pl') { i = src.indexOf(',', i) + 1; }                       // pl(n, 'singulier', 'pluriel')
    while (/\s/.test(src[i])) i++;
    if (m[2] === 't' && !/['"`]/.test(src[i])) {                              // t(condition ? 'a' : 'b')
      const fin = src.indexOf(')', i), tern = src.slice(i, fin).match(/\?\s*'([^']*)'\s*:\s*'([^']*)'$/);
      if (tern) { cles.add(tern[1]); cles.add(tern[2]); }
      continue;
    }
    if (!/['"`]/.test(src[i])) continue;
    const un = chaine(src, i); if (!un) continue;
    cles.add(un.texte);
    if (m[2] === 'pl') {
      let k = un.fin; while (/\s/.test(src[k])) k++;
      if (src[k] === ',') { k++; while (/\s/.test(src[k])) k++; const deux = chaine(src, k); if (deux) cles.add(deux.texte === un.texte ? un.texte + ' (pluriel)' : deux.texte); }
      else cles.add(un.texte + 's');
    }
  }
  return [...cles];
}
function messagesDuServeur(src) {
  const cles = new Set(), re = /refus\(/g; let m;
  while ((m = re.exec(src))) { let i = re.lastIndex; while (/\s/.test(src[i])) i++; if (/['"]/.test(src[i])) cles.add(chaine(src, i).texte); }
  ['Le serveur a rencontré un problème. Réessaie dans un instant.', 'Une erreur est survenue.', 'Identifiant ou mot de passe incorrect.'].forEach(x => cles.add(x));
  return [...cles];
}
const site = textesDuSite(lis('docs/app.js')), serveur = messagesDuServeur(lis('apps-script/Code.gs'));
if (process.argv.includes('--liste')) { console.log(JSON.stringify({ site, serveur }, null, 1)); process.exit(0); }
const bac = { window: {} }; vm.runInNewContext(lis('docs/en.js'), bac); const EN = bac.window.HF_EN;
const manquants = site.concat(serveur).filter(k => typeof EN[k] !== 'string' || !EN[k]);
assert.deepStrictEqual(manquants, [], 'textes sans traduction');
const inutiles = Object.keys(EN).filter(k => !site.includes(k) && !serveur.includes(k));
assert.deepStrictEqual(inutiles, [], 'traductions qui ne servent plus');
// les emplacements {0}, {1}… sont les mêmes dans les deux langues
const trous = x => (x.match(/\{\d\}/g) || []).sort().join('');
assert.deepStrictEqual(Object.keys(EN).filter(k => trous(k) !== trous(EN[k])), [], 'emplacements différents');
assert(site.length > 200 && serveur.length > 30);
console.log(`  ok  ${site.length} textes du site et ${serveur.length} messages du serveur traduits`);
