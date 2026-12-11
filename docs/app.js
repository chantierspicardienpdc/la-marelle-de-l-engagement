/* La marelle de l'engagement (Concordia) : le site. Il parle au Google Sheet par l'adresse indiquée dans config.js. */
(function () {
'use strict';

const CFG = window.HF_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = d => { const p = String(d || '').split('-'); return p.length === 3 ? `${p[2]}.${p[1]}.${p[0].slice(2)}` : ''; };
const fmtLong = d => { const t = new Date(d + 'T12:00:00'); return isNaN(t) ? '' : t.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); };
const pl = (n, s, p) => `${n} ${n > 1 ? (p || s + 's') : s}`;
const nf = n => Number(n || 0).toLocaleString('fr-FR');
const STATUTS = { 'validé': 'ok', 'en attente': 'pending', 'à préciser': 'refused' };
const garde = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) {} } };

let C = null;            // catalogue : actions, parcours, paliers, antennes
let A = {};              // actions par identifiant
let E = null;            // mon état : moi, miens, points, aValider
let jeton = garde.get('hf_jeton');
let FILE = null, COLL = null;
const VIG = {};          // vignettes déjà chargées
let filtre = { lvl: 0, st: 'all', q: '' };
let filtreP = { av: 'all', q: '' };   // parcours
const sansAccent = x => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let login = { etape: 'entrer', email: '', code: '', motif: 'creer' };
let hit = null, occupe = 0, brouillon = null;

/* ---------- échanges avec le serveur ---------- */
async function api(fn, data) {
  occupe++; document.body.classList.add('busy');
  try {
    let r;
    try {
      r = await fetch(CFG.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ fn: fn, jeton: jeton }, data || {})) });
    } catch (_) { throw new Error('Connexion impossible. Vérifie ton réseau et réessaie.'); }
    let j;
    try { j = await r.json(); } catch (_) { throw new Error("Le serveur n'a pas répondu correctement. Réessaie dans un instant."); }
    if (!j.ok) {
      if (j.code === 'session') oublier();
      throw new Error(j.erreur || 'Une erreur est survenue.');
    }
    return j;
  } finally { if (--occupe === 0) document.body.classList.remove('busy'); }
}
function prendreEtat(j) { E = { moi: j.moi, miens: j.miens || {}, points: j.points || 0, aValider: j.aValider || 0 }; COLL = null; }
function oublier() { jeton = null; E = null; FILE = null; COLL = null; garde.set('hf_jeton', null); login = { etape: 'entrer', email: '', code: '', motif: 'creer' }; }
function poserConfig(c) { C = c; A = {}; c.actions.forEach(a => { A[a.id] = a; }); }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 3600); }

/* ---------- calculs ---------- */
const statusOf = id => (E && E.miens[id] && STATUTS[E.miens[id].statut]) || 'todo';
const count = st => E ? Object.keys(E.miens).filter(id => statusOf(id) === st).length : 0;
const palier = p => { let i = 0; C.paliers.forEach((x, k) => { if (p >= x.seuil) i = k; }); return i; };
const estReferent = () => !!E && E.moi.role !== 'benevole';

function stamp(id, big) {
  const m = E && E.miens[id], a = A[id], st = statusOf(id), cls = big ? ' lg' : '';
  if (!m || !a) return '';
  if (st === 'ok') return `<span class="stamp l${a.niveau}${cls}${hit === id ? ' hit' : ''}"><b>Validé</b><i>${fmt(m.date)}</i></span>`;
  if (st === 'pending') return `<span class="stamp wait${cls}"><b>En<br>attente</b></span>`;
  return `<span class="stamp no"><b>À revoir</b></span>`;
}
function photoBox(niveau, image, alt, id, legende) {
  if (image && id) return `<button type="button" class="ph l${niveau}" data-act="zoom" data-v="${esc(id)}" data-legende="${esc(legende || '')}" aria-label="${esc(alt || 'Photo')}. Afficher en grand"><img src="${esc(image)}" alt=""></button>`;
  if (image) return `<div class="ph l${niveau}"><img src="${esc(image)}" alt="${esc(alt || 'Photo')}"></div>`;
  return `<div class="ph" style="background:var(--card)">Sans photo</div>`;
}
function maPhoto(id) {
  const m = E.miens[id]; if (!m || !m.photo) return '';
  if (VIG[m.id]) return photoBox(A[id].niveau, VIG[m.id], 'Ta photo', m.id, A[id].titre);
  api('vignette', { id: m.id }).then(j => { VIG[m.id] = j.image || ' '; const el = document.querySelector(`[data-vig="${m.id}"]`); if (el && j.image) el.outerHTML = photoBox(A[id].niveau, j.image, 'Ta photo', m.id, A[id].titre); }).catch(() => {});
  return `<div class="ph l${A[id].niveau}" data-vig="${esc(m.id)}">Chargement de la photo…</div>`;
}

/* ---------- connexion ---------- */
function renderLogin() {
  const box = $('#login');
  if (E || !C) { box.innerHTML = ''; return; }
  let h = '';
  const champMdp = (id, label, auto) => `<div class="field"><label for="${id}">${label}</label><input type="password" id="${id}" required minlength="8" maxlength="100" autocomplete="${auto}"></div>`;
  if (login.etape === 'entrer') {
    h = `<h2>Ouvre ton carnet</h2>
      <form id="f-entrer"><div class="field"><label for="l-ident">E-mail ou pseudo</label><input type="text" id="l-ident" required autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(login.email)}"></div>
      <div class="field"><label for="l-mdp">Mot de passe</label><input type="password" id="l-mdp" required autocomplete="current-password"></div>
      <div class="acts"><button type="submit" class="btn pri">Me connecter</button><button type="button" class="btn" data-act="login-creer">Créer mon carnet</button></div>
      <p class="small"><button type="button" class="link" data-act="login-oubli">Mot de passe oublié ou première connexion</button></p></form>`;
  } else if (login.etape === 'mail') {
    h = `<h2>${login.motif === 'oubli' ? 'Choisir un nouveau mot de passe' : 'Crée ton carnet'}</h2><p class="muted">${login.motif === 'oubli' ? "On t'envoie un code par e-mail pour vérifier que c'est bien toi." : 'On vérifie ton adresse une seule fois, avec un code envoyé par e-mail.'}</p>
      <form id="f-mail"><div class="field"><label for="l-mail">Ton adresse e-mail</label><input type="email" id="l-mail" required autocomplete="email" value="${esc(login.email.indexOf('@') > 0 ? login.email : '')}"></div>
      <div class="acts"><button type="submit" class="btn pri">Recevoir mon code</button><button type="button" class="btn" data-act="login-entrer">J'ai déjà un mot de passe</button></div></form>`;
  } else if (login.etape === 'mdp') {
    h = `<h2>Ton nouveau mot de passe</h2><p class="muted">Tu as déjà un carnet avec cette adresse. Choisis le mot de passe qui servira à tes prochaines connexions.</p>
      <form id="f-mdp">${champMdp('l-nmdp', 'Nouveau mot de passe (8 caractères au moins)', 'new-password')}
      <div class="acts"><button type="submit" class="btn pri">Enregistrer et me connecter</button></div></form>`;
  } else if (login.etape === 'code') {
    h = `<h2>Ton code</h2><p class="muted">Code à 6 chiffres envoyé à ${esc(login.email)}. Pense à regarder dans les indésirables.</p>
      <form id="f-code"><div class="field"><label for="l-code">Code reçu</label><input type="text" class="code" id="l-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></div>
      <div class="acts"><button type="submit" class="btn pri">Me connecter</button><button type="button" class="btn" data-act="login-retour">Changer d'adresse</button></div></form>`;
  } else {
    h = `<h2>Bienvenue !</h2><p class="muted">Dernière étape : choisis ton pseudo et ton antenne.</p>
      <form id="f-nouveau"><div class="field"><label for="l-pseudo">Pseudo</label><input type="text" id="l-pseudo" required minlength="2" maxlength="24" autocomplete="nickname"></div>
      <div class="field"><label for="l-antenne">Ton antenne</label><select id="l-antenne" required><option value="">Choisir…</option>${optionsAntennes('')}</select></div>
      ${champMdp('l-nmdp', 'Mot de passe (8 caractères au moins)', 'new-password')}
      <label class="check" for="l-visible"><input type="checkbox" id="l-visible" checked><span>Afficher mon profil aux autres bénévoles <span class="muted">(pseudo, antenne, points, favoris)</span></span></label>
      <div class="acts"><button type="submit" class="btn pri">Créer mon carnet</button></div></form>`;
  }
  box.innerHTML = `<section class="login" aria-label="Connexion">${h}</section>`;
}
function optionsAntennes(sel) {
  const groupes = {};
  C.antennes.forEach(a => { (groupes[a.delegation] = groupes[a.delegation] || []).push(a.antenne); });
  return Object.keys(groupes).map(d => `<optgroup label="${esc(d)}">${groupes[d].map(n => `<option${n === sel ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
}
function connecter(j) { jeton = j.jeton; garde.set('hf_jeton', jeton); prendreEtat(j); login = { etape: 'entrer', email: '', code: '', motif: 'creer' }; toast(`Bienvenue, ${E.moi.pseudo} !`); render(); }

/* ---------- quêtes, séries, badges ---------- */
const queteDe = id => (C.quetes || []).find(q => q.action === id);
function blocQuetes() {
  return (C.quetes || []).filter(q => A[q.action]).map(q => { const a = A[q.action], st = statusOf(a.id);
    const fin = q.fin ? ` · jusqu'au ${fmtLong(q.fin).replace(/ \d{4}$/, '')}` : '';
    return `<section class="quete l${a.niveau}" aria-label="${esc(q.nom)}"><div><span class="q-nom">${esc(q.nom)}</span>
      <h2>${esc(a.titre)}</h2>
      <p class="small">${q.bonus ? `<strong>+${pl(q.bonus, 'point')} bonus</strong>, soit ${pl(a.points + q.bonus, 'point')} au lieu de ${a.points}` : 'Défi à l\'honneur'}${fin}</p></div>
      <button type="button" class="btn pri" data-act="open" data-v="${esc(a.id)}">${st === 'ok' ? 'Quête accomplie' : st === 'pending' ? 'En attente de validation' : 'Je relève la quête'}</button></section>`;
  }).join('');
}
// Série : mois d'affilée avec au moins un haut fait validé, comptés au jour de la déclaration.
function serie() {
  const rang = m => { const p = m.split('-').map(Number); return p[0] * 12 + p[1] - 1; };
  const mois = [...new Set(Object.keys(E.miens).filter(id => statusOf(id) === 'ok').map(id => String(E.miens[id].fait || E.miens[id].date).slice(0, 7)).filter(m => /^\d{4}-\d{2}$/.test(m)))].map(rang).sort((x, y) => x - y);
  let record = 0, suite = 0;
  mois.forEach((x, i) => { suite = i && x === mois[i - 1] + 1 ? suite + 1 : 1; record = Math.max(record, suite); });
  const d = new Date(), ici = d.getFullYear() * 12 + d.getMonth(), ceMois = mois.includes(ici);
  let enCours = 0;
  for (let k = ceMois ? ici : ici - 1; mois.includes(k); k--) enCours++;
  return { enCours: enCours, record: record, ceMois: ceMois };
}
function mesBadges() {
  const ok = Object.keys(E.miens).filter(id => statusOf(id) === 'ok' && A[id]), s = serie();
  const liste = [
    { nom: 'Premier pas', quoi: 'Valider un premier haut fait', n: ok.length, sur: 1 },
    { nom: 'Preuve à l\'appui', quoi: 'Valider un haut fait avec une photo', n: ok.filter(id => E.miens[id].photo).length, sur: 1 },
    { nom: 'Les trois cases', quoi: 'Valider un défi de chaque niveau', n: new Set(ok.map(id => A[id].niveau)).size, sur: 3 },
    { nom: 'Touche-à-tout', quoi: 'Valider des défis dans cinq parcours différents', n: C.parcours.filter(p => p.etapes.some(id => ok.includes(id))).length, sur: 5 },
    { nom: 'Quête accomplie', quoi: 'Valider une quête du mois', n: ok.filter(id => E.miens[id].quete).length, sur: 1 },
    { nom: 'Régularité', quoi: 'Trois mois d\'affilée avec au moins un haut fait', n: s.record, sur: 3 },
    { nom: 'Au long cours', quoi: 'Six mois d\'affilée avec au moins un haut fait', n: s.record, sur: 6 }
  ].map(b => Object.assign(b, { n: Math.min(b.n, b.sur), ok: b.n >= b.sur }));
  return liste.concat(C.parcours.filter(p => avancement(p).fini).map(p => ({ nom: p.nom, quoi: 'Parcours terminé', ok: true, n: 1, sur: 1 })));
}

// Un parcours regroupe ses défis par niveau ; le badge demande un défi validé dans chaque niveau présent.
function avancement(p) {
  const ids = p.etapes.filter(id => A[id]);
  const niveaux = [1, 2, 3].map(l => ({ l: l, ids: ids.filter(id => A[id].niveau === l) })).filter(n => n.ids.length);
  const faits = niveaux.filter(n => n.ids.some(id => statusOf(id) === 'ok')).length;
  const fini = niveaux.length > 0 && faits === niveaux.length;
  return { niveaux: niveaux, faits: faits, fini: fini, etat: fini ? 'fini' : ids.some(id => statusOf(id) !== 'todo') ? 'cours' : 'neuf' };
}
function listeParcours() {
  const mots = sansAccent(filtreP.q).split(/\s+/).filter(Boolean);
  const actif = filtreP.av !== 'all' || mots.length;
  const vus = C.parcours.map(p => ({ p: p, av: avancement(p) })).filter(x => {
    if (!x.av.niveaux.length || (filtreP.av !== 'all' && x.av.etat !== filtreP.av)) return false;
    const texte = sansAccent(x.p.nom + ' ' + x.p.etapes.map(id => A[id] ? A[id].titre : '').join(' '));
    return mots.every(m => texte.includes(m));
  });
  const bilan = !actif ? '' : `<p class="bilan" role="status">${vus.length ? `${pl(vus.length, 'parcours', 'parcours')} sur ${C.parcours.length}` : 'Aucun parcours ne correspond.'} <button type="button" class="link" data-act="raz">Tout réafficher</button></p>`;
  return bilan + `<div class="paths">${vus.map(x => {
    const av = x.av;
    return `<article class="path${av.fini ? ' done' : ''}"><header><h3>${esc(x.p.nom)}</h3><span class="state num">${av.fini ? 'Badge obtenu' : E ? `${av.faits} / ${pl(av.niveaux.length, 'niveau', 'niveaux')}` : pl(x.p.etapes.filter(id => A[id]).length, 'défi')}</span></header>
    <ol class="steps">${av.niveaux.map(n => {
      const ok = n.ids.some(id => statusOf(id) === 'ok'), pend = !ok && n.ids.some(id => statusOf(id) === 'pending');
      return `<li class="l${n.l} ${ok ? 'ok' : pend ? 'pend' : ''}"><span class="dot" aria-hidden="true">${n.l}</span><span>${n.ids.length > 1 ? `<span class="choix">${esc(C.niveaux[n.l])} · un défi au choix</span>` : ''}${n.ids.map(id => { const a = A[id], st = statusOf(id);
        return `<span class="d"><button type="button" data-act="open" data-v="${esc(id)}">${esc(a.titre)}</button><span class="s">${pl(a.points, 'point')} · ${st === 'ok' ? 'validé' : st === 'pending' ? 'en attente' : st === 'refused' ? 'à compléter' : 'à faire'}</span></span>`; }).join('')}</span></li>`; }).join('')}</ol></article>`;
  }).join('')}</div>`;
}

function listeDefis() {
  const mots = sansAccent(filtre.q).split(/\s+/).filter(Boolean);
  const actif = filtre.lvl || filtre.st !== 'all' || mots.length;
  let html = '', shown = 0;
  [1, 2, 3].forEach(l => {
    if (filtre.lvl && filtre.lvl !== l) return;
    const all = C.actions.filter(a => a.niveau === l);
    const list = all.filter(a => {
      const st = statusOf(a.id), t = sansAccent(a.titre);
      return (filtre.st === 'all' || st === filtre.st || (filtre.st === 'todo' && st === 'refused')) && mots.every(m => t.includes(m));
    });
    if (!list.length) return;
    shown += list.length;
    const done = all.filter(a => statusOf(a.id) === 'ok').length;
    html += `<section class="level l${l}"><header><h2>${esc(C.niveaux[l])}</h2>${E ? `<span class="n num">${done} / ${all.length}</span>` : `<span class="n num">${pl(all.length, 'action')}</span>`}</header>
    <div class="rows">${list.map(a => {
      const st = statusOf(a.id), m = E && E.miens[a.id];
      const right = st === 'todo' ? `<span class="go">Je l'ai fait</span>` : stamp(a.id);
      const sub = st === 'ok' ? `Validé le ${fmtLong(m.date)}` : st === 'pending' ? 'Envoyé, en attente de validation' : st === 'refused' ? 'À compléter, voir le message' : pl(a.points, 'point') + (queteDe(a.id) && queteDe(a.id).bonus ? ` + ${queteDe(a.id).bonus} bonus (quête)` : '');
      return `<button type="button" class="row" data-act="open" data-v="${esc(a.id)}"><span><span class="t">${esc(a.titre)}</span><span class="hint">${sub}</span></span>${right}</button>`;
    }).join('')}</div></section>`;
  });
  const bilan = !actif ? '' : shown
    ? `<p class="bilan" role="status">${pl(shown, 'défi')} sur ${C.actions.length} <button type="button" class="link" data-act="raz">Tout réafficher</button></p>`
    : `<p class="bilan" role="status">Aucun défi ne correspond. <button type="button" class="link" data-act="raz">Tout réafficher</button></p>`;
  return bilan + html;
}

/* ---------- vues ---------- */
const VIEWS = {
  defis: { label: 'Défis', render() {
    let html = '';
    if (E) {
      const p = E.points, i = palier(p), next = C.paliers[i + 1];
      const pct = next ? Math.round((p - C.paliers[i].seuil) / (next.seuil - C.paliers[i].seuil) * 100) : 100;
      html += `<section class="progress" aria-label="Ta progression">
        <div class="big num">${p} <small>${p > 1 ? 'points' : 'point'}</small></div>
        <div><div class="palier">${esc(C.paliers[i].nom)}</div>
        <div class="bar" role="img" aria-label="Progression vers le palier suivant : ${pct} %"><i style="width:${pct}%"></i></div>
        <div class="small">${next ? `Encore ${pl(next.seuil - p, 'point')} avant « ${esc(next.nom)} »` : 'Dernier palier atteint'} · ${pl(count('ok'), 'haut fait validé', 'hauts faits validés')} sur ${C.actions.length}${count('pending') ? ` · ${count('pending')} en attente` : ''}${serie().enCours > 1 ? ` · série de ${serie().enCours} mois` : ''}</div></div>
      </section>`;
    }
    html += blocQuetes();
    const stF = { all: 'Tous', todo: 'À faire', pending: 'En attente', ok: 'Validés' };
    if (!E) filtre.st = 'all';
    html += `<div class="filters" role="search" aria-label="Filtrer les défis">
      <div class="field f-q"><label for="f-q">Recherche</label><input type="search" id="f-q" value="${esc(filtre.q)}" placeholder="Un mot du défi : gâteau, AG, RMC…" autocomplete="off" enterkeyhint="search"></div>
      <div class="field"><label for="f-lvl">Niveau</label><select id="f-lvl"><option value="0">Tous</option>${[1, 2, 3].map(l => `<option value="${l}"${filtre.lvl === l ? ' selected' : ''}>${l} · ${esc(C.niveaux[l])}</option>`).join('')}</select></div>
      ${E ? `<div class="field"><label for="f-st">Statut</label><select id="f-st">${Object.keys(stF).map(k => `<option value="${k}"${filtre.st === k ? ' selected' : ''}>${stF[k]}</option>`).join('')}</select></div>` : ''}
    </div>
    <div id="defis-liste">${listeDefis()}</div>`;
    return html;
  } },

  parcours: { label: 'Parcours', render() {
    const avF = { all: 'Tous', neuf: 'Non commencés', cours: 'Commencés', fini: 'Terminés' };
    if (!E) filtreP.av = 'all';
    return `<div class="section"><h2>Parcours</h2><p class="lead">Chaque défi appartient à un parcours : on découvre, on participe, puis on s'engage. Valide au moins un défi par niveau pour obtenir le badge du parcours.</p></div>
    <div class="filters" role="search" aria-label="Filtrer les parcours">
      <div class="field f-q"><label for="p-q">Recherche</label><input type="search" id="p-q" value="${esc(filtreP.q)}" placeholder="Accueil, crêpes, statuts…" autocomplete="off" enterkeyhint="search"></div>
      ${E ? `<div class="field"><label for="p-av">Avancement</label><select id="p-av">${Object.keys(avF).map(k => `<option value="${k}"${filtreP.av === k ? ' selected' : ''}>${avF[k]}</option>`).join('')}</select></div>` : ''}
    </div>
    <div id="parcours-liste">${listeParcours()}</div>`;
  } },

  profil: { label: 'Profil', prive: true, render() {
    const p = E.points, i = palier(p), moi = E.moi;
    const done = Object.keys(E.miens).filter(id => statusOf(id) === 'ok' && A[id]).sort((x, y) => E.miens[y].date.localeCompare(E.miens[x].date));
    const badges = mesBadges(), gagnes = badges.filter(x => x.ok), s = serie();
    const favs = moi.favoris.filter(id => statusOf(id) === 'ok' && A[id]);
    const slots = [0, 1, 2].map(k => {
      const id = favs[k];
      if (!id) return `<div class="fav empty">Emplacement libre.<br>Épingle un haut fait validé depuis la liste ci-dessous.</div>`;
      return `<article class="fav l${A[id].niveau}">${stamp(id)}<p class="t">${esc(A[id].titre)}</p><p class="small muted">${esc(E.miens[id].note)}</p><button type="button" class="link small" data-act="fav" data-v="${esc(id)}">Retirer des favoris</button></article>`;
    }).join('');
    return `
    <section class="who"><div class="avatar" aria-hidden="true">${esc(moi.pseudo.slice(0, 1).toUpperCase())}</div>
      <div><h2>${esc(moi.pseudo)}</h2><p class="muted">Antenne ${esc(moi.antenne)}${moi.delegation ? ' · ' + esc(moi.delegation) : ''}${moi.role === 'referent' ? ' · référent·e' : moi.role === 'salarie' ? ' · équipe salariée' : ''}</p>
      <p><strong class="num">${pl(p, 'point')}</strong> · ${esc(C.paliers[i].nom)}${gagnes.length ? ` · ${pl(gagnes.length, 'badge')}` : ''}${s.enCours > 1 ? ` · série de ${s.enCours} mois` : ''}</p></div>
    </section>
    <section class="section"><h3>Paliers</h3>
      <ol class="ladder">${C.paliers.map((x, k) => `<li class="${k <= i ? 'on' : ''} ${k === i ? 'cur' : ''}"><b class="num">${x.seuil}</b>${esc(x.nom)}</li>`).join('')}</ol>
    </section>
    <section class="section"><h3>Mes badges</h3>
      <p class="small muted">${s.enCours ? `Série en cours : ${pl(s.enCours, 'mois', 'mois')} d'affilée avec au moins un haut fait${s.record > s.enCours ? ` (record : ${s.record})` : ''}.${s.ceMois ? '' : ' Déclare un défi ce mois-ci pour la prolonger.'}` : 'Un haut fait validé chaque mois fait grandir ta série.'}</p>
      <ul class="badges">${badges.map(x => `<li class="${x.ok ? 'ok' : ''}"><b>${esc(x.nom)}</b><span>${esc(x.quoi)}</span>${x.ok ? '' : `<span class="num">${x.n} / ${x.sur}</span>`}</li>`).join('')}</ul>
    </section>
    <section class="section"><h3>Mes hauts faits favoris</h3><div class="favs">${slots}</div></section>
    <section class="section"><h3>Tous mes hauts faits validés</h3>
      ${done.length ? `<div class="rows">${done.map(id => { const a = A[id], m = E.miens[id], on = favs.includes(id);
        return `<div class="row l${a.niveau}"><span><span class="t">${esc(a.titre)}</span><span class="hint">${fmtLong(m.date)} · ${pl(m.points, 'point')} · <button type="button" class="link" data-act="fav" data-v="${esc(id)}">${on ? 'Retirer des favoris' : 'Épingler en favori'}</button></span></span>${stamp(id)}</div>`; }).join('')}</div>`
        : `<p class="muted">Rien pour l'instant. Va voir les <a href="#defis">défis</a> !</p>`}
    </section>
    <section class="section"><h3>Mes réglages</h3>
      <form id="f-profil" class="section" style="max-width:480px">
        <div class="field"><label for="p-pseudo">Pseudo</label><input type="text" id="p-pseudo" required minlength="2" maxlength="24" value="${esc(moi.pseudo)}"></div>
        <div class="field"><label for="p-antenne">Antenne</label><select id="p-antenne" required>${optionsAntennes(moi.antenne)}</select></div>
        <label class="check" for="p-visible"><input type="checkbox" id="p-visible" ${moi.visible ? 'checked' : ''}><span><strong>Profil visible par les autres bénévoles</strong><br><span class="muted">Décoché, seul·es toi et les référent·es voient tes hauts faits.</span></span></label>
        <div class="acts"><button type="submit" class="btn pri">Enregistrer</button><button type="button" class="btn" data-act="logout">Me déconnecter</button></div>
      </form>
    </section>`;
  } },

  collectif: { label: 'Collectif', prive: true, render() {
    if (!COLL) { charger('collectif', j => { COLL = j.collectif; }); return `<div class="section"><h2>Tout Concordia</h2><p class="muted">Chargement…</p></div>`; }
    const c = COLL, max = Math.max(1, ...c.delegations.map(d => d.points)), obj = C.objectif;
    const pct = obj.points ? Math.min(100, Math.round(c.points / obj.points * 100)) : 0;
    return `<div class="section"><h2>Tout Concordia</h2><p class="lead">Les points de chacun·e s'additionnent dans un compteur national.</p></div>
    <div class="tiles">
      <div class="tile"><div class="v num">${nf(c.points)}</div><div class="k">${c.points > 1 ? 'points gagnés' : 'point gagné'} ensemble</div></div>
      <div class="tile"><div class="v num">${nf(c.hautsFaits)}</div><div class="k">${c.hautsFaits > 1 ? 'hauts faits validés' : 'haut fait validé'}</div></div>
      <div class="tile"><div class="v num">${nf(c.actifs)}</div><div class="k">${c.actifs > 1 ? 'bénévoles' : 'bénévole'} avec au moins un haut fait</div></div>
    </div>
    ${obj.points ? `<section class="goal"><h3>${esc(obj.titre || 'Objectif collectif')} : ${nf(obj.points)} points</h3>
      <div class="bar" role="img" aria-label="${pct} % de l'objectif atteint"><i style="width:${pct}%"></i></div>
      <p class="small muted num">${nf(c.points)} sur ${nf(obj.points)} points, soit ${pct} %.</p></section>` : ''}
    <section class="section"><h3>Dernières nouvelles</h3>
      ${(c.fil || []).length ? `<ol class="fil">${c.fil.map(f => { const niv = (A[f.action] || {}).niveau || 1;
        return `<li class="l${niv}"><span class="dot" aria-hidden="true">${niv}</span><span><strong>${f.pseudo ? esc(f.pseudo) : 'Un·e bénévole'}</strong> <span class="muted">· ${esc(f.antenne)} · ${fmt(f.date)}</span><br>${esc(f.titre)}${f.quete ? ` <span class="pill yes">${esc(f.quete)}</span>` : ''}</span></li>`; }).join('')}</ol>` : `<p class="muted">Rien pour l'instant : le premier haut fait validé apparaîtra ici.</p>`}
    </section>
    <section class="section"><h3>Points par délégation</h3>
      <div class="rank">${c.delegations.map(d => { const me = d.nom === E.moi.delegation;
        return `<span class="${me ? 'mine' : ''}">${esc(d.nom)}${me ? ' (la tienne)' : ''}<span class="ant">${esc(d.antennes.join(', '))}</span></span><span><span class="b" style="display:block;width:${Math.round(d.points / max * 100)}%"></span></span><span class="num ${me ? 'mine' : ''}">${nf(d.points)}</span>`; }).join('')}</div>
    </section>
    <section class="section"><h3>Photothèque</h3>
      <p class="small muted">Les dernières photos validées dont l'auteur·ice a autorisé la réutilisation. L'équipe retrouve les originaux dans le Drive.</p>
      ${c.galerie.length ? `<div class="photos">${c.galerie.map(g => `<figure class="photo">${photoBox((A[g.action] || {}).niveau || 1, g.image, 'Photo de ' + g.pseudo, g.id, g.pseudo + ' · ' + g.titre)}<figcaption><strong>${esc(g.pseudo)}</strong> · ${fmt(g.date)}<br><span class="muted">${esc(g.titre)}</span></figcaption></figure>`).join('')}</div>` : `<p class="muted">Pas encore de photo partagée.</p>`}
    </section>
    <section class="section"><h3>Les bénévoles</h3>
      ${c.benevoles.length ? `<div class="people">${c.benevoles.map(b => { const fav = b.favoris.filter(id => A[id]);
        return `<article class="person"><h3>${esc(b.pseudo)}</h3><p class="small muted">Antenne ${esc(b.antenne)}</p><p class="small"><strong class="num">${pl(b.points, 'point')}</strong> · ${esc(C.paliers[palier(b.points)].nom)}</p>${fav.length ? `<ul>${fav.map(id => `<li>${esc(A[id].titre)}</li>`).join('')}</ul>` : ''}</article>`; }).join('')}</div>` : `<p class="muted">Personne n'a encore de haut fait validé.</p>`}
    </section>`;
  } },

  validation: { label: 'Validation', prive: true, referent: true, render() {
    if (!FILE) { charger('file', j => { poserFile(j.file); }); return `<div class="section"><h2>À valider</h2><p class="muted">Chargement…</p></div>`; }
    return `<div class="section"><h2>À valider</h2><p class="lead">${FILE.length ? `${pl(FILE.length, 'demande')} en attente. Un clic suffit : les points sont crédités et le tampon apparaît dans le carnet de la personne.` : 'Aucune demande en attente. Beau travail.'}</p></div>
    <div class="queue">${FILE.map(x => { const niv = (A[x.action] || {}).niveau || 1;
      const bloque = x.mien ? "C'est ta demande : un·e autre référent·e doit la valider." : x.reserve ? "Seule l'équipe salariée valide ce haut fait." : '';
      return `<article class="sub l${niv}">${photoBox(niv, x.image, 'Photo envoyée par ' + x.pseudo, x.id, x.pseudo + ' · ' + x.titre)}<div>
        <p class="meta">${esc(x.pseudo)} · Antenne ${esc(x.antenne)} · ${fmtLong(x.date)}</p>
        <p class="t">${esc(x.titre)}</p>
        ${x.note ? `<blockquote>« ${esc(x.note)} »</blockquote>` : ''}
        ${x.aPhoto ? `<span class="pill ${x.reutilisable ? 'yes' : 'nope'}">${x.reutilisable ? 'Photo réutilisable' : 'Photo non réutilisable'}</span>` : ''}
        ${x.lien ? ` <a class="small" href="${esc(x.lien)}" target="_blank" rel="noopener">Ouvrir dans Drive</a>` : ''}
        ${bloque ? `<p class="small muted" style="margin-top:8px">${bloque}</p>` : `<div class="acts"><button type="button" class="btn pri" data-act="approve" data-v="${esc(x.id)}">Valider, +${pl(x.points, 'point')}</button><button type="button" class="btn" data-act="ask" data-v="${esc(x.id)}">Demander des précisions</button></div>`}
      </div></article>`; }).join('')}</div>`;
  } }
};
function poserFile(f) { FILE = f; if (E) E.aValider = f.filter(x => !x.mien).length; }
function charger(fn, poser) {
  if (charger.encours === fn) return; charger.encours = fn;
  api(fn).then(j => { poser(j); }).catch(x => { toast(x.message); if (fn === 'file') FILE = FILE || []; if (fn === 'collectif') location.hash = 'defis'; })
    .finally(() => { charger.encours = null; render(); });
}

/* ---------- fenêtre d'une action ---------- */
function openSheet(id) {
  const a = A[id]; if (!a) return;
  const m = E && E.miens[id], st = statusOf(id), d = $('#sheet');
  brouillon = null;
  const head = `<div class="head"><div><div class="lvl">${esc(C.niveaux[a.niveau])} · ${pl(a.points, 'point')}</div><h3 id="sheet-title">${esc(a.titre)}</h3></div><button type="button" class="x" data-act="close" aria-label="Fermer">×</button></div>`;
  const lien = /^(https:\/\/|mailto:)/i.test(a.lien || '') ? a.lien : '', courriel = /^mailto:/i.test(lien) ? lien.slice(7).split('?')[0] : '';
  const aide = !lien ? '' : `<p class="ressource"><a class="btn" href="${esc(lien)}"${courriel ? '' : ' target="_blank" rel="noopener"'}>${esc(a.lienTexte || (courriel ? 'Écrire un message' : 'En savoir plus'))}<span aria-hidden="true">${courriel ? '' : ' ↗'}</span></a>${courriel ? `<span class="small muted">${esc(courriel)}</span>` : ''}</p>`;
  const q = queteDe(id), rappel = q && st !== 'ok' && st !== 'pending' ? `<p class="tip quete-rappel"><strong>${esc(q.nom)}</strong>${q.bonus ? ` : +${pl(q.bonus, 'point')} bonus` : ''}${q.fin ? ` si tu le déclares avant le ${fmtLong(q.fin).replace(/ \d{4}$/, '')} inclus` : ''}.</p>` : '';
  let body;
  if (!E) {
    body = `<p class="muted">Connecte-toi pour déclarer ce haut fait et gagner ${pl(a.points, 'point')}.</p><div class="acts"><button type="button" class="btn pri" data-act="go-login">Me connecter</button></div>`;
  } else if (st === 'ok') {
    body = `<div class="center">${stamp(id, true)}<div><p><strong>Validé le ${fmtLong(m.date)}</strong>${m.quete ? ` · ${esc(m.quete)}` : ''}</p>${m.note ? `<p class="muted">« ${esc(m.note)} »</p>` : ''}</div></div>${maPhoto(id)}
      <div class="acts"><button type="button" class="btn pri" data-act="fav" data-v="${esc(id)}">${E.moi.favoris.includes(id) ? 'Retirer des favoris' : 'Épingler en favori sur mon profil'}</button></div>`;
  } else if (st === 'pending') {
    body = `<div class="center">${stamp(id, true)}<div><p><strong>Envoyé le ${fmtLong(m.date)}</strong></p><p class="muted">Un·e référent·e va regarder ta demande. Tu recevras tes points dès la validation.</p></div></div>${maPhoto(id)}${m.note ? `<p class="muted">« ${esc(m.note)} »</p>` : ''}
      <div class="acts"><button type="button" class="btn" data-act="withdraw" data-v="${esc(id)}">Retirer ma demande</button></div>`;
  } else {
    body = `${st === 'refused' ? `<p class="tip"><strong>Message de la personne référente :</strong> ${esc(m.message)}</p>` : ''}
      <form id="f" class="section" style="gap:14px">
        <div class="field"><span class="lab" id="f-photo-lab">Une photo, si possible</span>
          <div class="acts photo-choix" role="group" aria-labelledby="f-photo-lab"><button type="button" class="btn cam" data-act="photo-cam">Prendre une photo</button><button type="button" class="btn" data-act="photo-fichier">Choisir une image</button></div>
          <input type="file" id="f-cam" accept="image/*" capture="environment" hidden><input type="file" id="f-photo" accept="image/*" hidden>
          <div id="f-prev"></div></div>
        <div class="field"><label for="f-note">Raconte en une phrase</label><textarea id="f-note" rows="2" maxlength="300" placeholder="Où, quand, avec qui ?">${st === 'refused' ? esc(m.note) : ''}</textarea></div>
        <label class="check" for="f-consent"><input type="checkbox" id="f-consent"><span>J'autorise Concordia à réutiliser cette photo (site, réseaux sociaux, rapport d'activité). <span class="muted">Sans cette case, elle sert seulement de preuve.</span></span></label>
        <p class="tip">Pense à demander l'accord des personnes visibles. Et si tu partages ton défi sur tes réseaux, tague Concordia.</p>
        <div class="acts"><button type="submit" class="btn pri" id="f-send">Envoyer pour validation</button><button type="button" class="btn" data-act="close">Annuler</button></div>
      </form>`;
  }
  d.innerHTML = `<div class="sheet l${a.niveau}" data-id="${esc(id)}">${head}${rappel}${aide}${body}</div>`;
  if (!d.open) d.showModal();
}
function openAsk(hid) {
  const x = (FILE || []).find(f => f.id === hid); if (!x) return;
  const d = $('#sheet');
  d.innerHTML = `<div class="sheet"><div class="head"><div><div class="lvl">Demande de ${esc(x.pseudo)}</div><h3 id="sheet-title">Demander des précisions</h3></div><button type="button" class="x" data-act="close" aria-label="Fermer">×</button></div>
    <form id="f-ask" data-id="${esc(hid)}" class="section" style="gap:14px"><div class="field"><label for="a-msg">Ton message</label><textarea id="a-msg" rows="3" maxlength="300">Peux-tu ajouter une photo ou préciser en une phrase ce que tu as fait ?</textarea></div>
    <div class="acts"><button type="submit" class="btn pri">Envoyer</button><button type="button" class="btn" data-act="close">Annuler</button></div></form></div>`;
  if (!d.open) d.showModal();
}

/* ---------- photo en grand ---------- */
const GRAND = {};        // photos d'origine déjà chargées
async function openZoom(id, el) {
  const z = $('#zoom'), vue = el.querySelector('img'), apercu = vue ? vue.src : '', legende = el.dataset.legende || '';
  const ratio = vue && vue.naturalHeight ? (vue.naturalWidth / vue.naturalHeight).toFixed(4) : '1.3333';   // l'aperçu a les proportions de l'original
  z.dataset.id = id;
  z.innerHTML = `<figure class="zoom"><button type="button" class="x" data-act="zoom-close" aria-label="Fermer la photo">×</button>
    <img src="${esc(GRAND[id] || apercu)}" alt="${esc(legende || 'Photo')}"${GRAND[id] ? '' : ' class="flou"'} style="--r:${ratio}" data-act="zoom-close">
    <figcaption>${legende ? `<strong>${esc(legende)}</strong>` : ''}<span id="zoom-etat" role="status">${GRAND[id] ? '' : 'Chargement de la photo en grand…'}</span></figcaption></figure>`;
  if (!z.open) z.showModal();
  if (GRAND[id]) return;
  let j = null;
  try { j = await api('photo', { id: id }); } catch (_) {}
  if (j && j.image && !j.reduite) GRAND[id] = j.image;
  if (z.dataset.id !== id || !z.open) return;
  const img = z.querySelector('img'), etat = $('#zoom-etat');
  if (GRAND[id]) { img.src = GRAND[id]; etat.textContent = ''; }
  else etat.textContent = "La photo d'origine n'est pas disponible : voici l'aperçu.";
  img.classList.remove('flou');
}

/* ---------- photos : réduites avant l'envoi ---------- */
async function lireImage(file) {
  const url = URL.createObjectURL(file);
  try { const img = new Image(); img.src = url; await img.decode(); return img; }
  finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}
function reduire(img, max, q) {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
function petite(img) {
  let taille = 360, q = 0.62, v = reduire(img, taille, q);
  while (v.length > 44000 && taille > 120) { if (q > 0.4) q -= 0.1; else taille -= 60; v = reduire(img, taille, q); }
  return v;
}

/* ---------- actions ---------- */
async function basculerFavori(id) {
  let favs = E.moi.favoris.filter(x => statusOf(x) === 'ok' && A[x]);
  if (favs.includes(id)) favs = favs.filter(x => x !== id);
  else if (favs.length >= 3) { toast("Trois favoris au maximum : retires-en un d'abord"); return; }
  else favs.push(id);
  const on = favs.includes(id);
  prendreEtat(await api('favoris', { favoris: favs }));
  toast(on ? 'Épinglé sur ton profil' : 'Retiré des favoris');
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el || el.matches('input')) return;
  const v = el.dataset.v, d = $('#sheet');
  try {
    switch (el.dataset.act) {
      case 'raz': if (route() === 'parcours') filtreP = { av: 'all', q: '' }; else filtre = { lvl: 0, st: 'all', q: '' }; break;
      case 'open': openSheet(v); return;
      case 'close': d.close(); return;
      case 'photo-cam': $('#f-cam').click(); return;
      case 'photo-fichier': $('#f-photo').click(); return;
      case 'photo-retirer': brouillon = null; $('#f-prev').innerHTML = ''; return;
      case 'zoom': openZoom(v, el); return;
      case 'zoom-close': $('#zoom').close(); return;
      case 'go-login': d.close(); window.scrollTo(0, 0); { const i = $('#l-ident') || $('#l-mail') || $('#l-code') || $('#l-pseudo') || $('#l-nmdp'); if (i) i.focus(); } return;
      case 'login-retour': login.etape = 'mail'; renderLogin(); return;
      case 'login-entrer': login.etape = 'entrer'; renderLogin(); return;
      case 'login-creer': case 'login-oubli': { const i = $('#l-ident'); if (i) login.email = i.value.trim(); login.motif = el.dataset.act === 'login-oubli' ? 'oubli' : 'creer'; login.etape = 'mail'; renderLogin(); $('#l-mail').focus(); return; }
      case 'fav': await basculerFavori(v); if (d.open) openSheet(v); break;
      case 'withdraw': prendreEtat(await api('retirer', { action: v })); FILE = null; d.close(); toast('Demande retirée'); break;
      case 'approve': { const x = FILE.find(f => f.id === v); poserFile((await api('decider', { id: v, decision: 'valider' })).file); COLL = null; toast(`Validé : +${pl(x.points, 'point')} pour ${x.pseudo}`); break; }
      case 'ask': openAsk(v); return;
      case 'logout': api('deconnexion').catch(() => {}); oublier(); location.hash = 'defis'; toast('À bientôt !'); break;
      default: return;
    }
  } catch (x) { toast(x.message); }
  render();
});

function filtrer(e) {
  const t = e.target;
  if (t.id === 'f-q') filtre.q = t.value.slice(0, 60);
  else if (t.id === 'f-lvl') filtre.lvl = +t.value;
  else if (t.id === 'f-st') filtre.st = t.value;
  else if (t.id === 'p-q') filtreP.q = t.value.slice(0, 60);
  else if (t.id === 'p-av') filtreP.av = t.value;
  else return;
  const l = $('#defis-liste'), p = $('#parcours-liste');
  if (l) l.innerHTML = listeDefis();
  if (p) p.innerHTML = listeParcours();
}
document.addEventListener('input', filtrer);
document.addEventListener('change', filtrer);
document.addEventListener('change', async e => {
  if (e.target.id !== 'f-photo' && e.target.id !== 'f-cam') return;
  const f = e.target.files[0], box = $('#f-prev');
  if (!f) return;                      // choix annulé : on garde la photo déjà prête
  brouillon = null; box.innerHTML = '';
  try {
    const img = await lireImage(f);
    brouillon = { photo: reduire(img, 1600, 0.8), vignette: petite(img) };
    box.innerHTML = `<div class="ph" style="max-width:220px"><img src="${brouillon.vignette}" alt="Aperçu de ta photo"></div><button type="button" class="link small" data-act="photo-retirer">Retirer la photo</button>`;
    e.target.value = '';               // permet de reprendre la même photo ensuite
  } catch (_) { e.target.value = ''; toast('Photo illisible sur cet appareil. Essaie un fichier JPEG ou PNG.'); }
});

document.addEventListener('submit', async e => {
  const f = e.target; e.preventDefault();
  try {
    if (f.id === 'f-entrer') {
      login.email = $('#l-ident').value.trim();
      connecter(await api('entrer', { identifiant: login.email, mdp: $('#l-mdp').value }));
    } else if (f.id === 'f-mdp') {
      connecter(await api('connexion', { email: login.email, code: login.code, mdp: $('#l-nmdp').value }));
    } else if (f.id === 'f-mail') {
      login.email = $('#l-mail').value.trim();
      await api('demanderCode', { email: login.email });
      login.etape = 'code'; renderLogin(); $('#l-code').focus();
    } else if (f.id === 'f-code') {
      login.code = $('#l-code').value.trim();
      const j = await api('connexion', { email: login.email, code: login.code });
      if (j.nouveau) { login.etape = 'profil'; renderLogin(); $('#l-pseudo').focus(); }
      else if (j.existant) { login.etape = 'mdp'; renderLogin(); $('#l-nmdp').focus(); }
      else connecter(j);
    } else if (f.id === 'f-nouveau') {
      connecter(await api('connexion', { email: login.email, code: login.code, pseudo: $('#l-pseudo').value, antenne: $('#l-antenne').value, visible: $('#l-visible').checked, mdp: $('#l-nmdp').value }));
    } else if (f.id === 'f') {
      const id = $('#sheet .sheet').dataset.id, b = brouillon || {};
      const j = await api('declarer', { action: id, note: $('#f-note').value.trim(), photo: b.photo || '', vignette: b.vignette || '', reutilisable: $('#f-consent').checked && !!b.photo });
      prendreEtat(j); FILE = null;
      if (b.vignette && j.miens[id]) VIG[j.miens[id].id] = b.vignette;
      $('#sheet').close(); toast('Envoyé ! En attente de validation'); render();
    } else if (f.id === 'f-ask') {
      poserFile((await api('decider', { id: f.dataset.id, decision: 'preciser', message: $('#a-msg').value.trim() })).file);
      $('#sheet').close(); toast('Demande de précisions envoyée'); render();
    } else if (f.id === 'f-profil') {
      prendreEtat(await api('profil', { pseudo: $('#p-pseudo').value, antenne: $('#p-antenne').value, visible: $('#p-visible').checked }));
      toast('Profil enregistré'); render();
    }
  } catch (x) { toast(x.message); if (!E) renderLogin(); }
});
$('#sheet').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$('#zoom').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

/* ---------- rendu ---------- */
function onglets() { return Object.keys(VIEWS).filter(k => (!VIEWS[k].prive || E) && (!VIEWS[k].referent || estReferent())); }
function route() { const h = location.hash.slice(1); return onglets().includes(h) ? h : 'defis'; }
function render() {
  if (!C) return;
  const r = route();
  $('#tabs').innerHTML = onglets().map(k => `<a href="#${k}" ${k === r ? 'aria-current="page"' : ''}>${VIEWS[k].label}${k === 'validation' && E.aValider ? `<span class="count num">${E.aValider}</span>` : ''}</a>`).join('');
  $('#me').innerHTML = E ? `<a class="me" href="#profil">${esc(E.moi.pseudo)} · <span class="num">${pl(E.points, 'pt')}</span></a>` : '';
  if (E || $('#login').innerHTML === '') renderLogin();
  $('#view').innerHTML = VIEWS[r].render();
  hit = null;
}
window.addEventListener('hashchange', () => { if (location.hash === '#validation') FILE = null; render(); window.scrollTo(0, 0); });

async function demarrer() {
  if (!CFG.api) {
    $('#view').innerHTML = `<div class="notice"><h2>Bientôt ouvert</h2><p>Le site n'est pas encore relié à son Google Sheet. L'adresse de l'application Google se renseigne dans le fichier <code>config.js</code> (voir le fichier LISEZMOI).</p></div>`;
    return;
  }
  try { const c = JSON.parse(garde.get('hf_config') || 'null'); if (c && c.actions) { poserConfig(c); if (!jeton) render(); } } catch (_) {}
  try {
    const [cfg, et] = await Promise.all([api('config'), jeton ? api('etat').catch(() => null) : null]);
    poserConfig(cfg.config); garde.set('hf_config', JSON.stringify(cfg.config));
    if (et) prendreEtat(et);
  } catch (x) {
    if (!C) { $('#view').innerHTML = `<div class="notice"><h2>Le carnet ne répond pas</h2><p>${esc(x.message)}</p><button type="button" class="btn pri" onclick="location.reload()">Réessayer</button></div>`; return; }
    toast(x.message);
  }
  render();
}
demarrer();
})();
