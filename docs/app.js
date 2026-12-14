/* Carnet de route : sur les traces de l'engagement (Concordia) : le site. Il parle au Google Sheet par l'adresse indiquée dans config.js.
   Tous les textes passent par t() : en anglais, ils sont remplacés par ceux du fichier en.js. */
(function () {
'use strict';

const CFG = window.HF_CONFIG || {};
const EN = window.HF_EN || {};
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const garde = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) {} } };

/* ---------- langue ---------- */
let LANG = garde.get('hf_lang') === 'en' ? 'en' : 'fr';
function t(s) {
  let x = LANG === 'en' && Object.prototype.hasOwnProperty.call(EN, s) ? EN[s] : s;
  for (let i = 1; i < arguments.length; i++) x = x.split('{' + (i - 1) + '}').join(arguments[i]);
  return x;
}
const locale = () => (LANG === 'en' ? 'en-GB' : 'fr-FR');
const fmt = d => { const p = String(d || '').split('-'); return p.length === 3 ? `${p[2]}.${p[1]}.${p[0].slice(2)}` : ''; };
const fmtLong = d => { const x = new Date(d + 'T12:00:00'); return isNaN(x) ? '' : x.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }).replace(/^1 (?=\D)/, LANG === 'en' ? '1 ' : '1er '); };
const jourMois = d => fmtLong(d).replace(/ \d{4}$/, '');
const nomMois = m => { const x = new Date(m + '-15T12:00:00'); return isNaN(x) ? '' : x.toLocaleDateString(locale(), { month: 'long' }); };
// « 3 points » : en anglais le pluriel commence à zéro ; un nom invariable en français (« mois ») a sa clé « mois (pluriel) ».
function pl(n, s, p) {
  p = p || s + 's';
  if (LANG !== 'en') return `${n} ${n > 1 ? p : s}`;
  return `${n} ${t(n === 1 ? s : p === s ? s + ' (pluriel)' : p)}`;
}
const nf = n => Number(n || 0).toLocaleString(locale());
const STATUTS = { 'validé': 'ok', 'en attente': 'pending', 'à préciser': 'refused' };
const DRAPEAUX = {
  en: '<svg viewBox="0 0 60 40" width="30" height="20" aria-hidden="true"><rect width="60" height="40" fill="#012169"/><path d="M0 0L60 40M60 0L0 40" stroke="#fff" stroke-width="8"/><path d="M0 0L60 40M60 0L0 40" stroke="#c8102e" stroke-width="3"/><path d="M30 0V40M0 20H60" stroke="#fff" stroke-width="13"/><path d="M30 0V40M0 20H60" stroke="#c8102e" stroke-width="7"/></svg>',
  fr: '<svg viewBox="0 0 60 40" width="30" height="20" aria-hidden="true"><rect width="20" height="40" fill="#0055a4"/><rect x="20" width="20" height="40" fill="#fff"/><rect x="40" width="20" height="40" fill="#ef4135"/></svg>'
};
// Textes de la page elle-même (en-tête, pied de page), hors des vues.
function statique() {
  document.documentElement.lang = LANG;
  document.title = t('Carnet de route · Concordia');
  const pose = (sel, texte) => { const el = $(sel); if (el) el.textContent = texte; };
  pose('#sous-titre', t("Sur les traces de l'engagement"));
  pose('#pied', t("Un projet de l'association Concordia."));
  pose('#donnees-titre', t('Tes données'));
  pose('#donnees-texte', t("Ton adresse e-mail sert uniquement à créer ton carnet et à retrouver ton mot de passe. Ton mot de passe n'est jamais enregistré en clair. Ton pseudo, ton antenne, tes points et tes favoris sont visibles des autres bénévoles seulement si tu l'acceptes dans ton profil. Tes photos servent de preuve aux référent·es ; Concordia ne les réutilise que si tu coches la case à l'envoi. Pour faire supprimer ton compte ou une photo, écris à ton antenne."));
  $('#logo-img').alt = t("Concordia, retour au site de l'association");
  $('#tabs').parentNode.setAttribute('aria-label', t('Sections'));
  $('#zoom').setAttribute('aria-label', t('Photo en grand'));
  const autre = LANG === 'en' ? 'fr' : 'en';
  $('#lang').innerHTML = `<button type="button" class="lang" data-act="lang" lang="${autre}" aria-label="${autre === 'en' ? 'Switch to English' : 'Passer en français'}" title="${autre === 'en' ? 'English' : 'Français'}">${DRAPEAUX[autre]}</button>`;
}

let C = null;            // catalogue : actions, parcours, paliers, antennes, récompenses, jeux
let A = {};              // actions par identifiant
let E = null;            // mon état : moi, miens, points, aValider, invitations…
let jeton = garde.get('hf_jeton');
let FILE = null, COLL = null;
let PH = null, phPerime = false;   // photothèque et photo du mois : chargées à part, c'est la partie lourde
let collPerime = false;  // la page collective déjà chargée reste affichée pendant qu'on la rafraîchit
let MURIMG = null;       // photo révélée derrière le mur, une fois chargée
let filtreFile = '';     // validation : antenne choisie par l'équipe salariée
const VIG = {};          // vignettes déjà chargées
let filtre = { lvl: 0, st: 'all', q: '' };
let filtreP = { av: 'all', q: '' };   // parcours
const sansAccent = x => String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
let login = { etape: 'entrer', email: '', code: '', motif: 'creer' };
let hit = null, occupe = 0, brouillon = null;

/* ---------- échanges avec le serveur ---------- */
async function api(fn, data, discret) {
  if (!discret) { occupe++; document.body.classList.add('busy'); }
  try {
    let r;
    try {
      r = await fetch(CFG.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ fn: fn, jeton: jeton, lang: LANG }, data || {})) });
    } catch (_) { throw new Error(t('Connexion impossible. Vérifie ton réseau et réessaie.')); }
    let j;
    try { j = await r.json(); } catch (_) { throw new Error(t("Le serveur n'a pas répondu correctement. Réessaie dans un instant.")); }
    if (!j.ok) {
      if (j.code === 'session') oublier();
      throw new Error(t(j.erreur || 'Une erreur est survenue.'));
    }
    return j;
  } finally { if (!discret && --occupe === 0) document.body.classList.remove('busy'); }
}
function prendreEtat(j) {
  E = { moi: j.moi, miens: j.miens || {}, points: j.points || 0, aValider: j.aValider || 0, invitations: j.invitations || [], binomes: j.binomes || 0,
    photosDuMois: j.photosDuMois || 0, trouves: j.trouves || {}, filleuls: j.filleuls || 0, parraine: !!j.parraine,
    aApplaudir: j.aApplaudir || 0, pistes: j.pistes || {}, duJour: j.duJour || null, jeu: j.jeu || null, enigmes: j.enigmes || {} };
  collPerime = true; phPerime = true;
  garde.set('hf_etat', JSON.stringify(E));   // pour afficher le carnet tout de suite à la prochaine visite
}
function oublier() { garde.set('hf_etat', null); jeton = null; E = null; FILE = null; COLL = null; PH = null; garde.set('hf_coll', null); garde.set('hf_jeton', null); login = { etape: 'entrer', email: '', code: '', motif: 'creer' }; }
function poserConfig(c) {
  C = Object.assign({ quetes: [], recompenses: [], chantiers: [], grille: null, mur: { titre: '', mot: '' }, saison: { debut: '', nom: '' } }, c);
  A = {}; C.actions.forEach(a => { A[a.id] = a; });
  const src = C.mur.photo || '';
  if (src && (!MURIMG || MURIMG.src !== src)) {   // si la photo manque, le mur garde simplement son mot
    const img = new Image();
    img.onload = () => { MURIMG = { src, w: img.naturalWidth, h: img.naturalHeight }; if (location.hash === '#collectif') render(); };
    img.src = src;
  } else if (!src) MURIMG = null;
}
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove('on'), 3600); }

/* ---------- calculs ---------- */
const S7 = d => String(d || '').slice(0, 7);
const statusOf = id => (E && E.miens[id] && (E.miens[id].fois ? 'ok' : STATUTS[E.miens[id].statut])) || 'todo';   // rejouable : validé dès la première fois
const count = st => E ? Object.keys(E.miens).filter(id => statusOf(id) === st).length : 0;
const palier = p => { let i = 0; C.paliers.forEach((x, k) => { if (p >= x.seuil) i = k; }); return i; };
const estReferent = () => !!E && E.moi.role !== 'benevole';
const titreDe = x => (A[x.action] || x).titre;      // titre du catalogue (dans la langue du site), sinon celui gardé à la déclaration

function stamp(id, big) {
  const m = E && E.miens[id], a = A[id], st = statusOf(id), cls = big ? ' lg' : '';
  if (!m || !a) return '';
  if (st === 'ok') return `<span class="stamp l${a.niveau}${cls}${hit === id ? ' hit' : ''}"><b>${t('Validé')}</b><i>${fmt(m.date)}</i></span>`;
  if (st === 'pending') return `<span class="stamp wait${cls}"><b>${t('En<br>attente')}</b></span>`;
  return `<span class="stamp no"><b>${t('À revoir')}</b></span>`;
}
function photoBox(niveau, image, alt, id, legende) {
  if (image && id) return `<button type="button" class="ph l${niveau}" data-act="zoom" data-v="${esc(id)}" data-legende="${esc(legende || '')}" aria-label="${esc(alt || t('Photo'))}. ${t('Afficher en grand')}"><img src="${esc(image)}" alt=""></button>`;
  if (image) return `<div class="ph l${niveau}"><img src="${esc(image)}" alt="${esc(alt || t('Photo'))}"></div>`;
  return `<div class="ph" style="background:var(--card)">${t('Sans photo')}</div>`;
}
function maPhoto(id) {
  const m = E.miens[id]; if (!m || !m.photo) return '';
  if (VIG[m.id]) return photoBox(A[id].niveau, VIG[m.id], t('Ta photo'), m.id, A[id].titre);
  api('vignette', { id: m.id }).then(j => { VIG[m.id] = j.image || ' '; const el = document.querySelector(`[data-vig="${m.id}"]`); if (el && j.image) el.outerHTML = photoBox(A[id].niveau, j.image, t('Ta photo'), m.id, A[id].titre); }).catch(() => {});
  return `<div class="ph l${A[id].niveau}" data-vig="${esc(m.id)}">${t('Chargement de la photo…')}</div>`;
}

/* ---------- connexion ---------- */
function renderLogin() {
  const box = $('#login');
  if (E || !C) { box.innerHTML = ''; return; }
  let h = '';
  const champMdp = (id, label, auto) => `<div class="field"><label for="${id}">${label}</label><input type="password" id="${id}" required minlength="8" maxlength="100" autocomplete="${auto}"></div>`;
  if (login.etape === 'entrer') {
    h = `<h2>${t('Ouvre ton carnet')}</h2>
      <form id="f-entrer"><div class="field"><label for="l-ident">${t('E-mail ou pseudo')}</label><input type="text" id="l-ident" required autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(login.email)}"></div>
      <div class="field"><label for="l-mdp">${t('Mot de passe')}</label><input type="password" id="l-mdp" required autocomplete="current-password"></div>
      <div class="acts"><button type="submit" class="btn pri">${t('Me connecter')}</button><button type="button" class="btn" data-act="login-creer">${t('Créer mon carnet')}</button></div>
      <p class="small"><button type="button" class="link" data-act="login-oubli">${t('Mot de passe oublié ou première connexion')}</button></p></form>`;
  } else if (login.etape === 'mail') {
    h = `<h2>${login.motif === 'oubli' ? t('Choisir un nouveau mot de passe') : t('Crée ton carnet')}</h2><p class="muted">${login.motif === 'oubli' ? t("On t'envoie un code par e-mail pour vérifier que c'est bien toi.") : t('On vérifie ton adresse une seule fois, avec un code envoyé par e-mail.')}</p>
      <form id="f-mail"><div class="field"><label for="l-mail">${t('Ton adresse e-mail')}</label><input type="email" id="l-mail" required autocomplete="email" value="${esc(login.email.indexOf('@') > 0 ? login.email : '')}"></div>
      <div class="acts"><button type="submit" class="btn pri">${t('Recevoir mon code')}</button><button type="button" class="btn" data-act="login-entrer">${t("J'ai déjà un mot de passe")}</button></div></form>`;
  } else if (login.etape === 'mdp') {
    h = `<h2>${t('Ton nouveau mot de passe')}</h2><p class="muted">${t('Tu as déjà un carnet avec cette adresse. Choisis le mot de passe qui servira à tes prochaines connexions.')}</p>
      <form id="f-mdp">${champMdp('l-nmdp', t('Nouveau mot de passe (8 caractères au moins)'), 'new-password')}
      <div class="acts"><button type="submit" class="btn pri">${t('Enregistrer et me connecter')}</button></div></form>`;
  } else if (login.etape === 'code') {
    h = `<h2>${t('Ton code')}</h2><p class="muted">${t('Code à 6 chiffres envoyé à {0}. Pense à regarder dans les indésirables.', esc(login.email))}</p>
      <form id="f-code"><div class="field"><label for="l-code">${t('Code reçu')}</label><input type="text" class="code" id="l-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></div>
      <div class="acts"><button type="submit" class="btn pri">${t('Me connecter')}</button><button type="button" class="btn" data-act="login-retour">${t("Changer d'adresse")}</button></div></form>`;
  } else {
    h = `<h2>${t('Bienvenue !')}</h2><p class="muted">${t('Dernière étape : choisis ton pseudo et ton antenne.')}</p>
      <form id="f-nouveau"><div class="field"><label for="l-pseudo">${t('Pseudo')}</label><input type="text" id="l-pseudo" required minlength="2" maxlength="24" autocomplete="nickname"></div>
      <div class="field"><label for="l-antenne">${t('Ton antenne')}</label><select id="l-antenne" required><option value="">${t('Choisir…')}</option>${optionsAntennes('')}</select></div>
      ${champMdp('l-nmdp', t('Mot de passe (8 caractères au moins)'), 'new-password')}
      <div class="field"><label for="l-parrain">${t("Qui t'a fait découvrir le carnet ? Son pseudo (facultatif)")}</label><input type="text" id="l-parrain" maxlength="24" autocomplete="off"></div>
      <label class="check" for="l-visible"><input type="checkbox" id="l-visible" checked><span>${t('Afficher mon profil aux autres bénévoles <span class="muted">(pseudo, antenne, points, favoris)</span>')}</span></label>
      <div class="acts"><button type="submit" class="btn pri">${t('Créer mon carnet')}</button></div></form>`;
  }
  box.innerHTML = `<section class="login" aria-label="${t('Connexion')}">${h}</section>`;
}
function optionsAntennes(sel) {
  const groupes = {};
  C.antennes.forEach(a => { (groupes[a.delegation] = groupes[a.delegation] || []).push(a.antenne); });
  return Object.keys(groupes).map(d => `<optgroup label="${esc(d)}">${groupes[d].map(n => `<option${n === sel ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
}
function connecter(j) { jeton = j.jeton; garde.set('hf_jeton', jeton); prendreEtat(j); login = { etape: 'entrer', email: '', code: '', motif: 'creer' }; toast(t('Bienvenue, {0} !', E.moi.pseudo)); render(); inviterProfilPublic(); }
// La première fois, sur un profil privé : proposer de le rendre public.
function inviterProfilPublic() {
  if (!E || E.moi.visible || garde.get('hf_vu_profil')) return;
  garde.set('hf_vu_profil', '1');
  const d = $('#sheet');
  d.innerHTML = `<div class="sheet"><div class="head"><div><div class="lvl">${t('Ton profil')}</div><h3 id="sheet-title">${t('Partage tes meilleurs moments')}</h3></div><button type="button" class="x" data-act="close" aria-label="${t('Fermer')}">×</button></div>
    <p>${t("Ton profil est privé pour l'instant. Mets-le en public pour partager tes meilleurs moments : les autres bénévoles verront ton pseudo, ton antenne, tes points et tes hauts faits favoris.")}</p>
    <p class="small muted">${t('Tu pourras changer d\'avis à tout moment dans ton profil.')}</p>
    <div class="acts"><button type="button" class="btn pri" data-act="profil-public">${t('Rendre mon profil public')}</button><button type="button" class="btn" data-act="close">${t('Plus tard')}</button></div></div>`;
  if (!d.open) d.showModal();
}

// Une fois par mois : rappel d'aller applaudir les photos, s'il en reste à voir.
function rappelerVote() {
  const cle = 'hf_vote_' + new Date().toISOString().slice(0, 7), d = $('#sheet');
  if (!E || !E.aApplaudir || d.open || garde.get(cle)) return;
  garde.set(cle, '1');
  d.innerHTML = `<div class="sheet"><div class="head"><div><div class="lvl">${t('Photo du mois')}</div><h3 id="sheet-title">${t("N'oublie pas de voter !")}</h3></div><button type="button" class="x" data-act="close" aria-label="${t('Fermer')}">×</button></div>
    <p>${t("{0} t'attendent dans la photothèque. Applaudis celles que tu préfères : la plus applaudie devient la photo du mois.", pl(E.aApplaudir, 'nouvelle photo', 'nouvelles photos'))}</p>
    <div class="acts"><a class="btn pri" href="#photos" data-act="close">${t('Voir les photos')}</a><button type="button" class="btn" data-act="close">${t('Plus tard')}</button></div></div>`;
  d.showModal();
}
function blocEvenements() {
  const ev = (C.evenements || []).filter(e => !e.antenne || !E || e.antenne === E.moi.antenne).slice(0, 3);
  if (!ev.length) return '';
  return `<section class="agenda"><h3>${t('À venir')}</h3><ul>${ev.map(e => `<li><b class="num">${jourMois(e.date)}</b><span>${/^https:/.test(e.lien || '') ? `<a href="${esc(e.lien)}" target="_blank" rel="noopener">${esc(e.titre)}</a>` : esc(e.titre)} <span class="muted small">· ${e.antenne ? t('Antenne {0}', esc(e.antenne)) : t('Événement national')}</span>${e.message ? `<span class="mot-ev">${esc(e.message)}</span>` : ''}</span></li>`).join('')}</ul>
    ${E && !E.moi.rappels ? `<p class="small"><a href="#profil">${t('Recevoir un rappel par e-mail une semaine avant')}</a></p>` : ''}</section>`;
}
const portraitDe = (photo, pseudo, cls) => (photo ? `<img class="avatar ${cls || ''}" src="${esc(photo)}" alt="">` : `<div class="avatar ${cls || ''}" aria-hidden="true">${esc(pseudo.slice(0, 1).toUpperCase())}</div>`);

/* ---------- quêtes, séries, badges ---------- */
const queteDe = id => (C.quetes || []).find(q => q.action === id);
function blocQuetes() {
  return (C.quetes || []).filter(q => A[q.action]).map(q => { const a = A[q.action], st = statusOf(a.id);
    const fin = q.fin ? ' · ' + t("jusqu'au {0}", jourMois(q.fin)) : '';
    return `<section class="quete l${a.niveau}" aria-label="${esc(q.nom)}"><div><span class="q-nom">${esc(q.nom)}</span>
      <h2>${esc(a.titre)}</h2>
      <p class="small">${q.bonus ? t('<strong>+{0} bonus</strong>, soit {1} au lieu de {2}', pl(q.bonus, 'point'), pl(a.points + q.bonus, 'point'), a.points) : t("Défi à l'honneur")}${fin}</p></div>
      <button type="button" class="btn pri" data-act="open" data-v="${esc(a.id)}">${st === 'ok' ? t('Quête accomplie') : st === 'pending' ? t('En attente de validation') : t('Je relève la quête')}</button></section>`;
  }).join('');
}
// Invitations de binôme : quelqu'un dit avoir réalisé un défi avec moi.
function blocInvitations() {
  if (!E || !E.invitations.length) return '';
  return `<section class="invits" aria-label="${t('Binômes à confirmer')}">${E.invitations.map(x => `<article class="invit"><p>${t('<strong>{0}</strong> dit avoir réalisé ce défi avec toi :', esc(x.pseudo))} « ${esc(titreDe(x))} »</p>
    <div class="acts"><button type="button" class="btn pri" data-act="duo-oui" data-v="${esc(x.id)}">${t("C'est vrai")}</button><button type="button" class="btn" data-act="duo-non" data-v="${esc(x.id)}">${t("Ce n'était pas moi")}</button></div></article>`).join('')}</section>`;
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
const mesValides = () => Object.keys(E.miens).filter(id => statusOf(id) === 'ok' && A[id]);
// Tour de France : les antennes où j'ai réalisé au moins un haut fait validé.
const antennesVues = () => [...new Set([].concat(...mesValides().map(id => E.miens[id].lieux || [E.miens[id].lieu])).filter(l => C.antennes.some(a => a.antenne === l)))];
// Bingo de saison : lignes, colonnes et diagonales complètes de la grille.
const LIGNES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
function bingo() {
  const cases = C.grille ? C.grille.cases : [], ok = cases.map(id => statusOf(id) === 'ok');
  return { ok: ok, faits: ok.filter(Boolean).length, lignes: LIGNES.filter(l => cases.length === 9 && l.every(i => ok[i])) };
}
// Jeu des chantiers : l'antenne dont j'ai trouvé la plus grande part.
function pisteChantiers() {
  const par = {};
  C.chantiers.forEach(c => { const x = par[c.antenne] = par[c.antenne] || { n: 0, sur: 0 }; x.sur++; if (E.trouves[c.id]) x.n++; });
  return Object.keys(par).map(k => par[k]).sort((x, y) => y.n / y.sur - x.n / x.sur)[0] || { n: 0, sur: 1 };
}
function mesBadges() {
  const ok = mesValides(), s = serie(), tour = antennesVues().length, piste = pisteChantiers(), b = bingo();
  const liste = [
    { nom: t('Premier pas'), quoi: t('Valider un premier haut fait'), n: ok.length, sur: 1 },
    { nom: t("Preuve à l'appui"), quoi: t('Valider un haut fait avec une photo'), n: ok.filter(id => E.miens[id].photo).length, sur: 1 },
    { nom: t('Les trois cases'), quoi: t('Valider un défi de chaque niveau'), n: new Set(ok.map(id => A[id].niveau)).size, sur: 3 },
    { nom: t('Touche-à-tout'), quoi: t('Valider des défis dans cinq parcours différents'), n: C.parcours.filter(p => p.etapes.some(id => ok.includes(id))).length, sur: 5 },
    { nom: t('Quête accomplie'), quoi: t('Valider une quête du mois'), n: ok.filter(id => E.miens[id].quete).length, sur: 1 },
    { nom: t('Régularité'), quoi: t("Trois mois d'affilée avec au moins un haut fait"), n: s.record, sur: 3 },
    { nom: t('Au long cours'), quoi: t("Six mois d'affilée avec au moins un haut fait"), n: s.record, sur: 6 },
    { nom: t('En binôme'), quoi: t('Valider un défi réalisé à deux, confirmé par ton binôme'), n: E.binomes, sur: 1 },
    { nom: t('Passage de relais'), quoi: t('Faire découvrir le carnet à une personne qui valide son premier haut fait'), n: E.filleuls, sur: 1 },
    { nom: t('Photo du mois'), quoi: t("Avoir la photo la plus applaudie d'un mois"), n: E.photosDuMois, sur: 1 },
    { nom: t('En voyage'), quoi: t('Réaliser des défis dans trois antennes'), n: tour, sur: 3 },
    { nom: t('Grand tour'), quoi: t('Réaliser des défis dans cinq antennes'), n: tour, sur: 5 },
    { nom: t('Tour de France'), quoi: t('Réaliser un défi dans chacune des antennes'), n: tour, sur: Math.max(1, C.antennes.length) }
  ];
  const rejoues = C.actions.filter(a => a.rejouable === 'mois').map(a => (E.miens[a.id] || {}).fois || 0);
  if (rejoues.length) { const r = Math.max(...rejoues);
    liste.push({ nom: t('Persévérance'), quoi: t('Refaire un même défi trois mois différents'), n: r, sur: 3 }, { nom: t('Fidèle au poste'), quoi: t('Refaire un même défi cinq mois différents'), n: r, sur: 5 }, { nom: t('Pilier'), quoi: t('Refaire un même défi dix mois différents'), n: r, sur: 10 }); }
  if (C.grille) liste.push({ nom: t('Bingo !'), quoi: t('Compléter une ligne de la grille de saison'), n: b.lignes.length, sur: 1 },
    { nom: t('Carton plein'), quoi: t('Compléter toute la grille de saison'), n: b.faits, sur: 9 });
  if (C.chantiers.length) liste.push({ nom: t('Sur la piste des chantiers'), quoi: t("Retrouver tous les chantiers d'une antenne"), n: piste.n, sur: piste.sur });
  if (E.parraine) liste.push({ nom: t('Bienvenue à bord'), quoi: t('Valider ton premier haut fait après avoir été accueilli·e par un·e bénévole'), n: 1, sur: 1 });
  return liste.map(x => Object.assign(x, { n: Math.min(x.n, x.sur), ok: x.n >= x.sur }))
    .concat(C.parcours.filter(p => avancement(p).fini).map(p => ({ nom: p.nom, quoi: t('Parcours terminé'), ok: true, n: 1, sur: 1 })));
}

// Un parcours regroupe ses défis par niveau ; le badge demande un défi validé dans chaque niveau présent.
// Règle « tous » (parcours d'événements datés) : chaque défi est une étape, et il faut les valider tous.
function avancement(p) {
  const ids = p.etapes.filter(id => A[id]), tous = p.regle === 'tous';
  const niveaux = tous ? ids.map(id => ({ l: A[id].niveau, ids: [id] }))
    : [1, 2, 3].map(l => ({ l: l, ids: ids.filter(id => A[id].niveau === l) })).filter(n => n.ids.length);
  const faits = niveaux.filter(n => n.ids.some(id => statusOf(id) === 'ok')).length;
  const fini = niveaux.length > 0 && faits === niveaux.length;
  return { niveaux: niveaux, faits: faits, fini: fini, tous: tous, etat: fini ? 'fini' : ids.some(id => statusOf(id) !== 'todo') ? 'cours' : 'neuf' };
}
const motEtat = st => (st === 'ok' ? t('validé') : st === 'pending' ? t('en attente') : st === 'refused' ? t('à compléter') : t('à faire'));
// Ce qu'il faut savoir d'un défi avant de le déclarer : ses dates, s'il se fait à deux.
function precisions(a) {
  const x = [];
  if (a.etat === 'avant') x.push(t('ouvre le {0}', jourMois(a.debut)));
  else if (a.etat === 'apres') x.push(t('terminé pour cette saison'));
  else if (a.fin) x.push(t("jusqu'au {0}", jourMois(a.fin)));
  if (a.binome) x.push(a.binome === 'autre' ? t("en binôme avec une autre antenne") : t('en binôme'));
  return x.length ? ' · ' + x.join(' · ') : '';
}
function listeParcours() {
  const mots = sansAccent(filtreP.q).split(/\s+/).filter(Boolean);
  const actif = filtreP.av !== 'all' || mots.length;
  const vus = C.parcours.map(p => ({ p: p, av: avancement(p) })).filter(x => {
    if (!x.av.niveaux.length || (filtreP.av !== 'all' && x.av.etat !== filtreP.av)) return false;
    const texte = sansAccent(x.p.nom + ' ' + x.p.etapes.map(id => A[id] ? A[id].titre : '').join(' '));
    return mots.every(m => texte.includes(m));
  });
  const bilan = !actif ? '' : `<p class="bilan" role="status">${vus.length ? t('{0} sur {1}', pl(vus.length, 'parcours', 'parcours'), C.parcours.length) : t('Aucun parcours ne correspond.')} <button type="button" class="link" data-act="raz">${t('Tout réafficher')}</button></p>`;
  return bilan + `<div class="paths">${vus.map(x => {
    const av = x.av;
    return `<article class="path${av.fini ? ' done' : ''}"><header><h3>${esc(x.p.nom)}</h3><span class="state num">${av.fini ? t('Badge obtenu') : !E ? pl(x.p.etapes.filter(id => A[id]).length, 'défi') : av.tous ? `${av.faits} / ${pl(av.niveaux.length, 'défi')}` : `${av.faits} / ${pl(av.niveaux.length, 'niveau', 'niveaux')}`}</span></header>
    ${av.tous ? `<p class="small muted">${t('Parcours de saison : il faut valider chaque défi.')}</p>` : ''}
    <ol class="steps">${av.niveaux.map(n => {
      const ok = n.ids.some(id => statusOf(id) === 'ok'), pend = !ok && n.ids.some(id => statusOf(id) === 'pending');
      return `<li class="l${n.l} ${ok ? 'ok' : pend ? 'pend' : ''}"><span class="dot" aria-hidden="true">${n.l}</span><span>${n.ids.length > 1 ? `<span class="choix">${t('{0} · un défi au choix', esc(C.niveaux[n.l]))}</span>` : ''}${n.ids.map(id => { const a = A[id];
        return `<span class="d"><button type="button" data-act="open" data-v="${esc(id)}">${esc(a.titre)}</button><span class="s">${pl(a.points, 'point')} · ${motEtat(statusOf(id))}${statusOf(id) === 'todo' ? precisions(a) : ''}</span></span>`; }).join('')}</span></li>`; }).join('')}</ol></article>`;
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
      const st = statusOf(a.id), texte = sansAccent(a.titre);
      return (filtre.st === 'all' || st === filtre.st || (filtre.st === 'todo' && st === 'refused')) && mots.every(m => texte.includes(m));
    });
    if (!list.length) return;
    shown += list.length;
    const done = all.filter(a => statusOf(a.id) === 'ok').length;
    html += `<section class="level l${l}"><header><h2>${esc(C.niveaux[l])}</h2>${E ? `<span class="n num">${done} / ${all.length}</span>` : `<span class="n num">${pl(all.length, 'action')}</span>`}</header>
    <div class="rows">${list.map(a => {
      const st = statusOf(a.id), m = E && E.miens[a.id], q = queteDe(a.id);
      const right = st !== 'todo' ? stamp(a.id) : a.etat ? '' : `<span class="go">${t("Je l'ai fait")}</span>`;
      const sub = st === 'ok' ? t('Validé le {0}', fmtLong(m.date)) : st === 'pending' ? t('Envoyé, en attente de validation') : st === 'refused' ? t('À compléter, voir le message')
        : pl(a.points, 'point') + (q && q.bonus ? ' ' + t('+ {0} bonus (quête)', q.bonus) : '') + precisions(a);
      return `<button type="button" class="row${a.etat && st === 'todo' ? ' ferme' : ''}" data-act="open" data-v="${esc(a.id)}"><span><span class="t">${esc(a.titre)}</span><span class="hint">${sub}</span></span>${right}</button>`;
    }).join('')}</div></section>`;
  });
  const bilan = !actif ? '' : `<p class="bilan" role="status">${shown ? t('{0} sur {1}', pl(shown, 'défi'), C.actions.length) : t('Aucun défi ne correspond.')} <button type="button" class="link" data-act="raz">${t('Tout réafficher')}</button></p>`;
  return bilan + html;
}

/* ---------- carte de France (approximative) ---------- */
const FRANCE = [[51.05, 2.37], [50.95, 1.85], [50.72, 1.6], [50.06, 1.37], [49.49, 0.1], [49.3, -0.4], [49.65, -1.62], [49.72, -1.94], [48.83, -1.6], [48.63, -1.51], [48.65, -2], [48.85, -3], [48.72, -4], [48.33, -4.77], [48.04, -4.74], [47.8, -4.3], [47.7, -3.4], [47.5, -3.1], [47.27, -2.2], [46.5, -1.8], [46.16, -1.15], [45.62, -1.03], [44.65, -1.25], [43.37, -1.78], [43, -1.4], [42.8, -0.5], [42.7, 0.7], [42.5, 1.7], [42.43, 3.17], [42.7, 3.04], [43.1, 3.1], [43.4, 3.7], [43.35, 4.6], [43.3, 5.37], [43.1, 5.93], [43.2, 6.7], [43.7, 7.27], [43.78, 7.5], [44.15, 7.65], [44.4, 6.9], [45.1, 6.65], [45.9, 7], [46.2, 6.15], [46.45, 6.1], [47, 6.7], [47.5, 7], [47.6, 7.55], [48.6, 7.8], [48.97, 8.2], [49.2, 6.9], [49.45, 6.4], [49.5, 5.9], [49.55, 5.45], [50.15, 4.83], [49.95, 4.15], [50.3, 3.7], [50.75, 3.15]];
const CORSE = [[43, 9.4], [42.7, 9.45], [42, 9.55], [41.4, 9.2], [41.5, 8.9], [42, 8.6], [42.5, 8.7], [42.7, 9.1], [43, 9.35]];
const proj = (lat, lon) => [Math.round((lon + 5.4) * 27.5 * 10) / 10, Math.round((51.4 - lat) * 40 * 10) / 10];
// points : [{ lat, lon, n (numéro affiché), cls, titre, v (cible du clic) }]
function carte(points, label, act) {
  const trace = pts => 'M' + pts.map(p => proj(p[0], p[1]).join(' ')).join('L') + 'Z';
  const vus = {};
  const marques = points.filter(p => p.lat != null && p.lon != null).map(p => {
    const cle = p.lat + ',' + p.lon, k = vus[cle] = (vus[cle] || 0) + 1;          // même position arrondie : on écarte les marques
    const c = proj(p.lat, p.lon), x = c[0] + (k - 1) * 19, y = c[1] + ((k - 1) % 2) * 9;
    return `<g class="pt ${p.cls || ''}"${act ? ` data-act="${act}" data-v="${esc(p.v)}"` : ''}><title>${esc(p.titre)}</title><circle cx="${x}" cy="${y}" r="11"/><text x="${x}" y="${y + 4}">${esc(p.n)}</text></g>`;
  }).join('');
  return `<svg class="carte" viewBox="0 0 420 410" role="img" aria-label="${esc(label)}"><path class="terre" d="${trace(FRANCE)} ${trace(CORSE)}"/>${marques}</svg>`;
}

/* ---------- le mur de la saison ---------- */
// 120 briques ; elles tombent par le haut, de façon irrégulière, à mesure que le compteur collectif approche de l'objectif.
function mur(points, objectif) {
  const RANGS = 10, COL = 12, L = 50, H = 24, briques = [];
  for (let r = 0; r < RANGS; r++) for (let c = 0; c <= COL; c++) {
    const decale = r % 2 === 1, x = decale ? c * L - L / 2 : c * L;
    if (!decale && c === COL) continue;
    const x0 = Math.max(0, x), x1 = Math.min(COL * L, x + L);
    briques.push({ x: x0, y: r * H, w: x1 - x0, ordre: r + ((r * 7 + c * 13) % 10) / 4, ton: (r * 3 + c * 5) % 3 });
  }
  const total = briques.length, part = objectif ? Math.min(1, points / objectif) : 0;
  const tombees = points > 0 ? Math.max(1, Math.round(part * total)) : 0;
  briques.slice().sort((a, b) => a.ordre - b.ordre).slice(0, tombees).forEach(b => { b.out = true; });
  const pct = Math.round(part * 100);
  return `<svg class="mur" viewBox="0 0 600 240" role="img" aria-label="${esc(t('Le mur : {0} % est tombé', pct))}">
    <rect class="ciel" width="600" height="240"/>${MURIMG ? (() => { const k = C.mur.cadre && C.mur.cadre.length === 4 ? C.mur.cadre : [0, 0, 100, 100], i = MURIMG;
      return `<svg width="600" height="240" viewBox="${i.w * k[0] / 100} ${i.h * k[1] / 100} ${i.w * k[2] / 100} ${i.h * k[3] / 100}" preserveAspectRatio="xMidYMid slice"><image href="${esc(i.src)}" width="${i.w}" height="${i.h}"/></svg><text class="mot petit" x="588" y="228">${esc(C.mur.mot.toUpperCase())}</text>`; })()
      : `<text class="mot" x="300" y="158" textLength="${Math.min(520, 110 * Math.max(2, C.mur.mot.length))}" lengthAdjust="spacingAndGlyphs">${esc(C.mur.mot.toUpperCase())}</text>`}
    ${briques.filter(b => !b.out).map(b => `<rect class="b${b.ton}" x="${b.x}" y="${b.y}" width="${b.w}" height="${H}"/>`).join('')}</svg>`;
}
const enListe = noms => (noms.length < 2 ? noms.join('') : noms.slice(0, -1).join(', ') + ' ' + t('et') + ' ' + noms[noms.length - 1]);
const motBinome = st => (st === 'confirmé' ? t('confirmé') : st === 'décliné' ? t("n'a pas confirmé") : t('en attente de sa confirmation'));
const bravoDe = g => (g.mienne ? `<span class="bravo mine num">${pl(g.bravos, 'bravo')}</span>`
  : `<button type="button" class="bravo${g.moi ? ' on' : ''}" data-act="bravo" data-v="${esc(g.id)}" aria-pressed="${g.moi ? 'true' : 'false'}" aria-label="${t('Applaudir cette photo')}">${t('Bravo')} <span class="num">${g.bravos}</span></button>`);

const vedette = (x, titre) => (!x ? '' : `<figure class="vedette">${photoBox((A[x.action] || {}).niveau || 1, x.image, t('Photo de {0}', x.pseudo), x.id, x.pseudo + ' · ' + titreDe(x))}<figcaption><span class="q-nom">${titre}</span><strong>${esc(x.pseudo)}</strong><span class="muted">${esc(titreDe(x))}</span><span class="num">${pl(x.bravos, 'bravo')}</span></figcaption></figure>`);

/* Jeu des chantiers : la réponse se vérifie ici, tout de suite, grâce à l'empreinte envoyée par le serveur ;
   l'essai part ensuite en arrière-plan pour être enregistré (le serveur reste seul juge de ce qui est trouvé). */
const cleReponse = v => String(v || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\bsainte?s?\b/g, 'st').replace(/\bste\b/g, 'st').replace(/[^a-z0-9]/g, '').slice(0, 80);
async function empreinte(texte) {
  const o = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte));
  return Array.from(new Uint8Array(o)).map(x => x.toString(16).padStart(2, '0')).join('');
}
function poserJeu(j) {   // réponse du serveur : on garde les indices déjà gagnés ici si leur envoi est encore en route
  const pistes = j.pistes || {};
  Object.keys(E.pistes || {}).forEach(k => { if (!j.trouves[k] && (!pistes[k] || pistes[k].essais < E.pistes[k].essais)) pistes[k] = E.pistes[k]; });
  Object.assign(E, { trouves: j.trouves, pistes: pistes, duJour: j.duJour || null, jeu: j.jeu || null, enigmes: j.enigmes || {} });
  garde.set('hf_etat', JSON.stringify(E));
}
let fileJeu = Promise.resolve();
function envoyerEssai(id, reponse) {
  fileJeu = fileJeu.then(() => api('deviner', { chantier: id, reponse: reponse }, true)).then(j => {
    if (!j.juste || !E) return;
    poserJeu(j);
    if (!$('.chantiers')) return;
    const saisies = {}, actif = document.activeElement && document.activeElement.id;   // on ne perd pas ce qui est en train d'être écrit
    document.querySelectorAll('.devine input').forEach(i => { saisies[i.id] = i.value; });
    render();
    Object.keys(saisies).forEach(k => { const i = document.getElementById(k); if (i) i.value = saisies[k]; });
    if (actif && /^d-/.test(actif) && document.getElementById(actif)) document.getElementById(actif).focus();
  }).catch(() => {});
}
const masqueDe = c => ((E && E.pistes && E.pistes[c.id]) || {}).masque || '';
const indiceSuivant = c => { const n = ((E && E.pistes && E.pistes[c.id]) || {}).essais || 0;
  return n === 0 ? t('Après un essai : le nombre de lettres.') : n === 1 ? t('Au prochain essai raté : la première lettre.') : t('Tous les indices sont là.'); };

/* ---------- vues ---------- */
const VIEWS = {
  defis: { get label() { return t('Défis'); }, render() {
    let html = '';
    if (E) {
      const p = E.points, i = palier(p), next = C.paliers[i + 1];
      const pct = next ? Math.round((p - C.paliers[i].seuil) / (next.seuil - C.paliers[i].seuil) * 100) : 100;
      html += `<section class="progress" aria-label="${t('Ta progression')}">
        <div class="big num">${p} <small>${t(p > 1 ? 'points' : 'point')}</small></div>
        <div><div class="palier">${esc(C.paliers[i].nom)}</div>
        <div class="bar" role="img" aria-label="${t('Progression vers le palier suivant : {0} %', pct)}"><i style="width:${pct}%"></i></div>
        <div class="small">${next ? t('Encore {0} avant « {1} »', pl(next.seuil - p, 'point'), esc(next.nom)) : t('Dernier palier atteint')} · ${t('{0} sur {1}', pl(count('ok'), 'haut fait validé', 'hauts faits validés'), C.actions.length)}${count('pending') ? ' · ' + t('{0} en attente', count('pending')) : ''}${serie().enCours > 1 ? ' · ' + t('série de {0} mois', serie().enCours) : ''}</div></div>
      </section>`;
    }
    html += blocInvitations() + blocQuetes() + blocEvenements();
    const stF = { all: t('Tous'), todo: t('À faire'), pending: t('En attente'), ok: t('Validés') };
    if (!E) filtre.st = 'all';
    html += `<div class="filters" role="search" aria-label="${t('Filtrer les défis')}">
      <div class="field f-q"><label for="f-q">${t('Recherche')}</label><input type="search" id="f-q" value="${esc(filtre.q)}" placeholder="${t('Un mot du défi : gâteau, assemblée, chantier…')}" autocomplete="off" enterkeyhint="search"></div>
      <div class="field"><label for="f-lvl">${t('Niveau')}</label><select id="f-lvl"><option value="0">${t('Tous')}</option>${[1, 2, 3].map(l => `<option value="${l}"${filtre.lvl === l ? ' selected' : ''}>${l} · ${esc(C.niveaux[l])}</option>`).join('')}</select></div>
      ${E ? `<div class="field"><label for="f-st">${t('Statut')}</label><select id="f-st">${Object.keys(stF).map(k => `<option value="${k}"${filtre.st === k ? ' selected' : ''}>${stF[k]}</option>`).join('')}</select></div>` : ''}
    </div>
    <div id="defis-liste">${listeDefis()}</div>`;
    return html;
  } },

  parcours: { get label() { return t('Parcours'); }, render() {
    const avF = { all: t('Tous'), neuf: t('Non commencés'), cours: t('Commencés'), fini: t('Terminés') };
    if (!E) filtreP.av = 'all';
    return `<div class="section"><h2>${t('Parcours')}</h2><p class="lead">${t("Chaque défi appartient à un parcours : on découvre, on participe, puis on s'engage. Valide au moins un défi par niveau pour obtenir le badge du parcours.")}</p></div>
    <div class="filters" role="search" aria-label="${t('Filtrer les parcours')}">
      <div class="field f-q"><label for="p-q">${t('Recherche')}</label><input type="search" id="p-q" value="${esc(filtreP.q)}" placeholder="${t('Accueil, crêpes, statuts…')}" autocomplete="off" enterkeyhint="search"></div>
      ${E ? `<div class="field"><label for="p-av">${t('Avancement')}</label><select id="p-av">${Object.keys(avF).map(k => `<option value="${k}"${filtreP.av === k ? ' selected' : ''}>${avF[k]}</option>`).join('')}</select></div>` : ''}
    </div>
    <div id="parcours-liste">${listeParcours()}</div>`;
  } },

  jeux: { get label() { return t('Jeux'); }, prive: true, render() {
    let html = `<div class="section"><h2>${t('Jeux')}</h2><p class="lead">${t("Deux façons de jouer ensemble : la carte des chantiers à deviner avant la saison, puis le bingo pendant la saison des chantiers.")}</p></div>`;
    if (C.chantiers.length) {
      const num = {}; C.chantiers.forEach((c, i) => { num[c.id] = i + 1; });
      const faits = C.chantiers.filter(c => E.trouves[c.id]);
      const jour = (E.duJour ? C.chantiers.filter(c => E.duJour.includes(c.id)) : C.chantiers).filter(c => !E.trouves[c.id]);
      const reste = C.chantiers.length - faits.length - jour.length, jeu = E.jeu;
      html += `<section class="section chantiers"><h3>${t('Devine les chantiers de {0}', Number(String(C.saison.nom || '').split('-')[1]) || new Date().getFullYear())} <span class="pill">${t('En test')}</span></h3>
        <p class="tip">${t("Ce jeu est en test : la liste des chantiers est un essai, et tes retours sont les bienvenus.")}</p>
        <p class="small muted">${t("Chaque numéro de la carte est un chantier, placé à peu près. Retrouve son nom ou sa commune à partir du département. Les indices arrivent au fil des essais : le nombre de lettres, puis la première lettre.")} <strong class="num">${t('{0} sur {1}', pl(faits.length, 'chantier trouvé', 'chantiers trouvés'), C.chantiers.length)}</strong></p>
        ${jeu ? `<p class="ensemble"><strong class="num">${nf(jeu.trouves)}</strong> ${t(jeu.trouves > 1 ? 'chantiers trouvés par tout Concordia' : 'chantier trouvé par tout Concordia')}${Object.keys(jeu.complets || {}).map(n => ` · ${t('Antenne {0}', esc(n))} : ${pl(jeu.complets[n], 'grille complète', 'grilles complètes')}`).join('')}</p>` : ''}
        <div class="jeu-carte">${carte(jour.concat(faits).map(c => ({ lat: c.lat, lon: c.lon, n: num[c.id], cls: E.trouves[c.id] ? 'ok' : '', titre: E.trouves[c.id] ? E.trouves[c.id].nom : masqueDe(c) || t('Chantier {0}', num[c.id]), v: c.id })), t('Carte de France des chantiers à deviner'), 'viser')}
        <div><h4>${t('À deviner aujourd\'hui')} <span class="num muted">${jour.length}</span></h4>
          ${jour.length ? `<ol class="devinettes">${jour.map(c => `<li id="ch-${esc(c.id)}"><span class="dot num" aria-hidden="true">${num[c.id]}</span><div><p class="nom">${esc(masqueDe(c)) || `<span class="muted">${t('Chantier mystère')}</span>`}</p>${c.indice ? `<p class="small muted">${esc(c.indice)}</p>` : ''}<p class="small muted">${indiceSuivant(c)}</p>
              <form class="devine" data-id="${esc(c.id)}"><label class="sr" for="d-${esc(c.id)}">${t('Ta réponse pour le chantier {0}', num[c.id])}</label><input type="text" id="d-${esc(c.id)}" maxlength="60" autocomplete="off" autocapitalize="words" placeholder="${t('Nom du chantier ou de la commune')}"><button type="submit" class="btn pri">${t('Vérifier')}</button></form></div></li>`).join('')}</ol>`
            : `<p class="muted">${reste > 0 ? t("Tu as trouvé tous les chantiers du jour. D'autres arrivent demain !") : t('Tu as trouvé tous les chantiers. Bravo !')}</p>`}
          ${reste > 0 && jour.length ? `<p class="small muted">${t('Cinq chantiers par jour : {0} à venir les prochains jours.', pl(reste, 'autre', 'autres'))}</p>` : ''}
          ${faits.length ? `<h4>${t('Déjà trouvés')} <span class="num muted">${faits.length}</span></h4><ol class="devinettes">${faits.map(c => { const ok = E.trouves[c.id];
            return `<li class="ok" id="ch-${esc(c.id)}"><span class="dot num" aria-hidden="true">${num[c.id]}</span><div><p class="nom">${esc(ok.nom)}</p><p class="small muted">${t('Antenne {0}', esc(c.antenne))}${c.indice ? ' · ' + esc(c.indice) : ''}</p>
              ${ok.anecdote ? `<p class="anecdote">${esc(ok.anecdote)}</p>` : ''}${/^https:/.test(ok.photo || '') ? `<img class="decouverte" src="${esc(ok.photo)}" alt="" loading="lazy">` : ''}</div></li>`; }).join('')}</ol>` : ''}
        </div></div></section>`;
    }
    if (C.grille) {
      const g = C.grille, b = bingo(), dansLigne = new Set([].concat(...b.lignes));
      html += `<section class="section bingo"><h3>${esc(g.nom)}${g.aVenir ? ` <span class="pill">${t('À venir')}</span>` : ''}</h3>
        ${g.aVenir ? `<p class="tip">${t("Le bingo se joue du {0} au {1}. D'ici là, la grille reste fermée.", jourMois(g.debut), fmtLong(g.fin))}</p>` : ''}
        <p class="small muted">${g.debut && g.fin && !g.aVenir ? t('Du {0} au {1}.', fmtLong(g.debut), fmtLong(g.fin)) + ' ' : ''}${t('Une ligne, une colonne ou une diagonale validée : bingo ! Les neuf cases : carton plein.')}</p>
        ${g.aVenir ? `<div class="verrou"><div class="grille" aria-hidden="true">${g.cases.map(id => `<span class="case l${A[id] ? A[id].niveau : 1}"><span class="t">${esc(A[id] ? A[id].titre : '')}</span></span>`).join('')}</div>
          <p class="voile"><strong>${t('Ouverture le {0}', jourMois(g.debut))}</strong><span>${t('Rendez-vous pour la saison des chantiers')}</span></p></div>` : `<div class="grille">${g.cases.map((id, i) => { const a = A[id], st = statusOf(id);
          return a ? `<button type="button" class="case l${a.niveau} ${st === 'ok' ? 'ok' : st === 'pending' ? 'pend' : ''}${dansLigne.has(i) ? ' ligne' : ''}" data-act="open" data-v="${esc(id)}"><span class="t">${esc(a.titre)}</span><span class="s">${motEtat(st)}</span></button>` : '<span class="case"></span>'; }).join('')}</div>
        <p role="status"><strong>${b.faits === 9 ? t('Carton plein !') : b.lignes.length ? t('Bingo ! {0}', pl(b.lignes.length, 'ligne complète', 'lignes complètes')) : t('{0} sur 9', pl(b.faits, 'case validée', 'cases validées'))}</strong></p>`}</section>`;
    }
    if (!C.grille && !C.chantiers.length) html += `<p class="muted">${t("Pas de jeu en ce moment : reviens à l'approche de la saison.")}</p>`;
    return html;
  } },

  photos: { get label() { return t('Photos'); }, prive: true, render() {
    if (!PH) { chargerPhotos(); return `<div class="section"><h2>${t('Photothèque')}</h2><p class="muted">${t('Chargement…')}</p></div>`; }
    if (phPerime) chargerPhotos();
    const c = PH, pdm = c.photoDuMois || {};
    return `<div class="section"><h2>${t('Photothèque')}</h2><p class="lead">${t("Les photos des défis, partagées par les bénévoles. Un bravo par photo : la plus applaudie devient la photo du mois.")}</p></div>
    ${pdm.precedent || pdm.courant ? `<section class="section"><h3>${t('Photo du mois')}</h3>
      <div class="vedettes">${vedette(pdm.precedent, pdm.precedent ? t('Photo du mois : {0}', nomMois(pdm.precedent.mois)) : '')}${vedette(pdm.courant, t('En tête ce mois-ci'))}</div>
      <p class="small muted">${t('Applaudis tes photos préférées ci-dessous : la plus applaudie du mois arrive ici.')}</p></section>` : ''}
    <section class="section"><h3>${t('Toutes les photos')}</h3>
      <p class="small muted">${t("Les dernières photos validées dont l'auteur·ice a autorisé la réutilisation. Un bravo par photo : la plus applaudie devient la photo du mois.")}</p>
      ${c.galerie.length ? `<div class="photos">${c.galerie.map(g => `<figure class="photo">${photoBox((A[g.action] || {}).niveau || 1, g.image, t('Photo de {0}', g.pseudo), g.id, g.pseudo + ' · ' + titreDe(g))}<figcaption><strong>${esc(g.pseudo)}</strong> · ${fmt(g.date)}<br><span class="muted">${esc(titreDe(g))}</span><br>${bravoDe(g)}</figcaption></figure>`).join('')}</div>` : `<p class="muted">${t('Pas encore de photo partagée.')}</p>`}
    </section>`;
  } },

  profil: { get label() { return t('Profil'); }, prive: true, render() {
    const p = E.points, i = palier(p), moi = E.moi;
    const done = mesValides().sort((x, y) => E.miens[y].date.localeCompare(E.miens[x].date));
    const badges = mesBadges(), gagnes = badges.filter(x => x.ok), s = serie(), vues = antennesVues();
    const favs = moi.favoris.filter(id => statusOf(id) === 'ok' && A[id]);
    const slots = [0, 1, 2].map(k => {
      const id = favs[k];
      if (!id) return `<div class="fav empty">${t('Emplacement libre.<br>Épingle un haut fait validé depuis la liste ci-dessous.')}</div>`;
      return `<article class="fav l${A[id].niveau}">${stamp(id)}<p class="t">${esc(A[id].titre)}</p><p class="small muted">${esc(E.miens[id].note)}</p><button type="button" class="link small" data-act="fav" data-v="${esc(id)}">${t('Retirer des favoris')}</button></article>`;
    }).join('');
    return `
    <section class="who"><div class="portrait">${portraitDe(moi.photo, moi.pseudo)}
        <input type="file" id="p-photo" accept="image/*" hidden><button type="button" class="link small" data-act="portrait">${moi.photo ? t('Changer') : t('Ajouter une photo')}</button>${moi.photo ? `<button type="button" class="link small" data-act="portrait-oter">${t('Retirer')}</button>` : ''}</div>
      <div><h2>${esc(moi.pseudo)}</h2><p class="muted">${t('Antenne {0}', esc(moi.antenne))}${moi.delegation ? ' · ' + esc(moi.delegation) : ''}${moi.role === 'referent' ? ' · ' + t('référent·e') : moi.role === 'salarie' ? ' · ' + t('équipe salariée') : ''}</p>
      <p><strong class="num">${pl(p, 'point')}</strong> · ${esc(C.paliers[i].nom)}${gagnes.length ? ` · ${pl(gagnes.length, 'badge')}` : ''}${s.enCours > 1 ? ' · ' + t('série de {0} mois', s.enCours) : ''}</p></div>
    </section>
    <section class="section"><h3>${t('Paliers')}</h3>
      <ol class="ladder">${C.paliers.map((x, k) => `<li class="${k <= i ? 'on' : ''} ${k === i ? 'cur' : ''}"><b class="num">${x.seuil}</b>${esc(x.nom)}</li>`).join('')}</ol>
    </section>
    <section class="section"><h3>${t('Mes badges')}</h3>
      <p class="small muted">${s.enCours ? t("Série en cours : {0} d'affilée avec au moins un haut fait", pl(s.enCours, 'mois', 'mois')) + (s.record > s.enCours ? ' ' + t('(record : {0})', s.record) : '') + '.' + (s.ceMois ? '' : ' ' + t('Déclare un défi ce mois-ci pour la prolonger.')) : t('Un haut fait validé chaque mois fait grandir ta série.')}</p>
      <ul class="badges">${badges.map(x => `<li class="${x.ok ? 'ok' : ''}"><b>${esc(x.nom)}</b><span>${esc(x.quoi)}</span>${x.ok ? '' : `<span class="num">${x.n} / ${x.sur}</span>`}</li>`).join('')}</ul>
    </section>
    <section class="section"><h3>${t('Mon tour de France des antennes')}</h3>
      <p class="small muted">${t('À chaque déclaration, indique dans quelle antenne tu as réalisé le défi : la carte se remplit.')} <strong class="num">${t('{0} sur {1}', pl(vues.length, 'antenne visitée', 'antennes visitées'), C.antennes.length)}</strong></p>
      <div class="tour">${carte(C.antennes.map((a, k) => ({ lat: a.lat, lon: a.lon, n: k + 1, cls: vues.includes(a.antenne) ? 'ok' : '', titre: a.antenne })), t('Carte de France des antennes visitées'))}
      <ol class="escales">${C.antennes.map(a => `<li class="${vues.includes(a.antenne) ? 'ok' : ''}">${esc(a.antenne)}${vues.includes(a.antenne) ? ` <span class="sr">(${t('visitée')})</span>` : ''}</li>`).join('')}</ol></div>
    </section>
    <section class="section"><h3>${t('Mes hauts faits favoris')}</h3><div class="favs">${slots}</div></section>
    <section class="section"><h3>${t('Tous mes hauts faits validés')}</h3>
      ${done.length ? `<div class="rows">${done.map(id => { const a = A[id], m = E.miens[id], on = favs.includes(id);
        return `<div class="row l${a.niveau}"><span><span class="t">${esc(a.titre)}</span><span class="hint">${fmtLong(m.date)} · ${pl(m.points, 'point')} · <button type="button" class="link" data-act="fav" data-v="${esc(id)}">${on ? t('Retirer des favoris') : t('Épingler en favori')}</button></span></span>${stamp(id)}</div>`; }).join('')}</div>`
        : `<p class="muted">${t('Rien pour l\'instant. Va voir les <a href="#defis">défis</a> !')}</p>`}
    </section>
    <section class="section cec"><h3>${t('Ton bénévolat peut aussi te former')}</h3>
      <p>${t("Avec le Compte d'engagement citoyen (CEC), certaines missions bénévoles te font gagner des droits à la formation, crédités sur ton Compte personnel de formation (CPF). Valorise ton engagement : déclare tes heures de bénévolat, sous conditions, sur Le Compte Bénévole.")}</p>
      <div class="acts"><a class="btn" href="https://lecomptebenevole.associations.gouv.fr/" target="_blank" rel="noopener">${t('Valoriser mon bénévolat')}<span aria-hidden="true"> ↗</span></a></div>
    </section>
    <section class="section"><h3>${t('Mes réglages')}</h3>
      <form id="f-profil" class="section" style="max-width:480px">
        <div class="field"><label for="p-pseudo">${t('Pseudo')}</label><input type="text" id="p-pseudo" required minlength="2" maxlength="24" value="${esc(moi.pseudo)}"></div>
        <div class="field"><label for="p-antenne">${t('Antenne')}</label><select id="p-antenne" required>${optionsAntennes(moi.antenne)}</select></div>
        <label class="check" for="p-visible"><input type="checkbox" id="p-visible" ${moi.visible ? 'checked' : ''}><span>${t('<strong>Profil visible par les autres bénévoles</strong><br><span class="muted">Décoché, seul·es toi et les référent·es voient tes hauts faits.</span>')}</span></label>
        <label class="check" for="p-rappels"><input type="checkbox" id="p-rappels" ${moi.rappels ? 'checked' : ''}><span>${t("<strong>Me prévenir par e-mail</strong><br><span class=\"muted\">Un message une semaine avant les événements de mon antenne et les événements nationaux.</span>")}</span></label>
        ${moi.photo && !moi.visible ? `<p class="small muted">${t('Ta photo de profil ne se voit que si ton profil est visible.')}</p>` : ''}
        <div class="acts"><button type="submit" class="btn pri">${t('Enregistrer')}</button><button type="button" class="btn" data-act="logout">${t('Me déconnecter')}</button></div>
      </form>
    </section>`;
  } },

  collectif: { get label() { return t('Collectif'); }, prive: true, render() {
    if (!COLL) { chargerCollectif(); return `<div class="section"><h2>${t('Tout Concordia')}</h2><p class="muted">${t('Chargement…')}</p></div>`; }
    rafraichirCollectif();
    const c = COLL, obj = C.objectif;
    const pct = obj.points ? Math.min(100, Math.round(c.points / obj.points * 100)) : 0;
    const antennes = c.antennes || [];
    const max = Math.max(1, ...antennes.map(a => a.points + a.soutien));
    const aSoutenir = c.points > 0 ? antennes.filter(a => a.points + a.soutien === 0).map(a => a.nom) : [];
    return `<div class="section"><h2>${t('Tout Concordia')}</h2><p class="lead">${t("Les points de chacun·e s'additionnent dans un compteur national, qui repart de zéro à chaque saison.")}</p></div>
    <div class="tiles">
      <div class="tile"><div class="v num">${nf(c.points)}</div><div class="k">${t(c.points > 1 ? 'points gagnés ensemble cette saison' : 'point gagné ensemble cette saison')}</div></div>
      <div class="tile"><div class="v num">${nf(c.hautsFaits)}</div><div class="k">${t(c.hautsFaits > 1 ? 'hauts faits validés' : 'haut fait validé')}</div></div>
      <div class="tile"><div class="v num">${nf(c.actifs)}</div><div class="k">${t(c.actifs > 1 ? 'bénévoles avec au moins un haut fait' : 'bénévole avec au moins un haut fait')}</div></div>
    </div>
    ${obj.points ? `<section class="goal"><h3>${esc(C.mur.titre)}</h3>
      <p class="small muted">${C.saison.nom ? t('Saison {0}', esc(C.saison.nom)) + ' · ' : ''}${t('Chaque point gagné fait tomber un peu du mur. Ensemble, toutes antennes confondues.')}</p>
      ${mur(c.points, obj.points)}
      <p class="num"><strong>${t('{0} sur {1}', nf(c.points), nf(obj.points) + ' ' + t(obj.points > 1 ? 'points' : 'point'))}</strong>, ${t('soit {0} % du mur', pct)}</p>
      ${C.recompenses.length ? `<ol class="etapes">${C.recompenses.map(r => `<li class="${c.points >= r.seuil ? 'ok' : ''}"><b class="num">${nf(r.seuil)}</b><span>${esc(r.texte)}</span><span class="small num">${c.points >= r.seuil ? t('Atteint !') : t('encore {0}', pl(r.seuil - c.points, 'point'))}</span></li>`).join('')}</ol>` : ''}
    </section>` : ''}
    <p><a class="btn" href="#photos">${t('Voir la photothèque et la photo du mois')}</a></p>
    <section class="section"><h3>${t('Dernières nouvelles')}</h3>
      ${(c.fil || []).length ? `<ol class="fil">${c.fil.map(f => { const niv = (A[f.action] || {}).niveau || 1;
        return `<li class="l${niv}"><span class="dot" aria-hidden="true">${niv}</span><span><strong>${f.pseudo ? esc(f.pseudo) : t('Un·e bénévole')}${f.avec ? ' ' + t('avec {0}', esc(f.avec)) : ''}</strong> <span class="muted">· ${esc(f.antenne)} · ${fmt(f.date)}</span><br>${esc(titreDe(f))}${f.quete ? ` <span class="pill yes">${esc(f.quete)}</span>` : ''}</span></li>`; }).join('')}</ol>` : `<p class="muted">${t("Rien pour l'instant : le premier haut fait validé apparaîtra ici.")}</p>`}
    </section>
    <section class="section"><h3>${t('Chaque antenne fait tomber sa part du mur')}</h3>
      ${aSoutenir.length ? `<p class="tip appel">${t('Pas encore de brique tombée du côté de {0}. Allons aider les camarades à trouver leur paix : un défi réalisé chez elles et eux, ou en binôme avec l\'un·e des leurs, compte aussi pour leur antenne.', `<strong>${esc(enListe(aSoutenir))}</strong>`)}</p>` : ''}
      <div class="rank">${antennes.map(a => { const me = a.nom === E.moi.antenne, tout = a.points + a.soutien;
        return `<span class="${me ? 'mine' : ''}">${esc(a.nom)}${me ? ' ' + t('(la tienne)') : ''}<span class="ant">${esc(a.delegation)}${a.soutien ? ' · ' + t('dont {0} grâce aux autres antennes', a.soutien) : ''}</span></span><span><span class="b" style="display:block;width:${Math.round(tout / max * 100)}%"></span></span><span class="num ${me ? 'mine' : ''}">${nf(tout)}</span>`; }).join('')}</div>
    </section>
    <section class="section"><h3>${t('Les bénévoles')}</h3>
      ${c.benevoles.length ? `<div class="people">${c.benevoles.map(b => { const fav = b.favoris.filter(id => A[id]);
        return `<article class="person"><button type="button" class="link voir" data-act="fiche" data-v="${esc(b.pseudo)}">${t('Voir le profil')}</button>${b.photo ? `${portraitDe(b.photo, b.pseudo, 'mini')}${estReferent() ? `<button type="button" class="link small" data-act="portrait-retirer" data-v="${esc(b.pseudo)}">${t('Retirer cette photo')}</button>` : ''}` : ''}<h3>${esc(b.pseudo)}</h3><p class="small muted">${t('Antenne {0}', esc(b.antenne))}</p><p class="small"><strong class="num">${pl(b.points, 'point')}</strong> · ${esc(C.paliers[palier(b.points)].nom)}</p>${fav.length ? `<ul>${fav.map(id => `<li>${esc(A[id].titre)}</li>`).join('')}</ul>` : ''}</article>`; }).join('')}</div>` : `<p class="muted">${t("Personne n'a encore de haut fait validé.")}</p>`}
    </section>`;
  } },

  validation: { get label() { return t('Validation'); }, prive: true, referent: true, render() {
    if (!FILE) { charger('file', j => { poserFile(j.file); }); return `<div class="section"><h2>${t('À valider')}</h2><p class="muted">${t('Chargement…')}</p></div>`; }
    return `<div class="section"><h2>${t('À valider')}</h2><p class="lead">${FILE.length ? t('{0} en attente. Un clic suffit : les points sont crédités et le tampon apparaît dans le carnet de la personne.', pl(FILE.length, 'demande')) : t('Aucune demande en attente. Beau travail.')}</p></div>
    ${E.moi.national ? `<div class="field" style="max-width:320px"><label for="v-antenne">${t('Antenne')}</label><select id="v-antenne"><option value="">${t('Toutes les antennes')}</option>${optionsAntennes(filtreFile)}</select></div>`
      : `<p class="small muted">${t("Tu vois les demandes de l'antenne {0} et les défis réalisés chez elle. L'équipe salariée valide pour toutes les antennes.", esc(E.moi.antenne))}</p>`}
    <div class="queue">${FILE.filter(x => !filtreFile || x.antenne === filtreFile || x.lieu === filtreFile).map(x => { const niv = (A[x.action] || {}).niveau || 1;
      const bloque = x.mien ? t("C'est ta demande : un·e autre référent·e doit la valider.") : x.reserve ? t("Seule l'équipe salariée valide ce haut fait.") : '';
      return `<article class="sub l${niv}">${photoBox(niv, x.image, t('Photo envoyée par {0}', x.pseudo), x.id, x.pseudo + ' · ' + titreDe(x))}<div>
        <p class="meta">${esc(x.pseudo)} · ${t('Antenne {0}', esc(x.antenne))} · ${fmtLong(x.date)}</p>
        <p class="t">${esc(titreDe(x))}</p>
        ${x.note ? `<blockquote>« ${esc(x.note)} »</blockquote>` : ''}
        ${x.avec ? `<p class="small"><strong>${t('En binôme avec {0}', esc(x.avec))}</strong> · ${motBinome(x.avecStatut)}</p>` : ''}
        ${x.lieu && x.lieu !== x.antenne ? `<p class="small">${t("Réalisé dans l'antenne {0}", esc(x.lieu))}</p>` : ''}
        ${x.aPhoto ? `<span class="pill ${x.reutilisable ? 'yes' : 'nope'}">${x.reutilisable ? t('Photo réutilisable') : t('Photo non réutilisable')}</span>` : ''}
        ${x.lien ? ` <a class="small" href="${esc(x.lien)}" target="_blank" rel="noopener">${t('Ouvrir dans Drive')}</a>` : ''}
        ${bloque ? `<p class="small muted" style="margin-top:8px">${bloque}</p>` : `<div class="acts"><button type="button" class="btn pri" data-act="approve" data-v="${esc(x.id)}">${t('Valider, +{0}', pl(x.points, 'point'))}</button><button type="button" class="btn" data-act="ask" data-v="${esc(x.id)}">${t('Demander des précisions')}</button></div>`}
      </div></article>`; }).join('')}</div>`;
  } }
};
// La page collective sans ses photos : légère, la même pour tout le monde, gardée d'une visite à l'autre.
function chargerCollectif() {
  collPerime = false;
  charger('collectif', j => { COLL = j.collectif; try { garde.set('hf_coll', JSON.stringify(COLL)); } catch (_) {} if (j.collectif.galerie && j.collectif.galerie.length && !PH) PH = { galerie: j.collectif.galerie, photoDuMois: j.collectif.photoDuMois || {} }; }, { partie: 'chiffres' });
}
function chargerPhotos() {
  phPerime = false;
  charger('collectif', j => { PH = j.photos || { galerie: j.collectif.galerie || [], photoDuMois: j.collectif.photoDuMois || {} }; }, { partie: 'photos' }, 'photos');
}
function rafraichirCollectif() { if (collPerime) chargerCollectif(); }
function poserFile(f) { FILE = f; if (E) E.aValider = f.filter(x => !x.mien).length; }
function charger(fn, poser, data, cle) {
  cle = cle || fn; charger.encours = charger.encours || {};
  if (charger.encours[cle]) return; charger.encours[cle] = true;
  api(fn, data).then(j => { poser(j); }).catch(x => { toast(x.message); if (fn === 'file') FILE = FILE || []; if (fn === 'collectif' && !(cle === 'photos' ? PH : COLL)) location.hash = 'defis'; })   // un rafraîchissement raté garde l'affichage en place
    .finally(() => { charger.encours[cle] = false; render(); });
}

/* ---------- fenêtre d'une action ---------- */
function openSheet(id, encore) {
  const a = A[id]; if (!a) return;
  // Défi rejouable (une fois par antenne) : on regarde la demande en cours, et « encore » rouvre le formulaire.
  const m = E && E.miens[id], brut = m ? STATUTS[m.statut] || 'todo' : 'todo', d = $('#sheet');
  const faites = (m && m.lieux) || [], reste = a.rejouable === 'antenne' ? C.antennes.filter(x => !faites.includes(x.antenne)) : [];
  const ceMois = new Date().toISOString().slice(0, 7), rejouer = a.rejouable === 'mois' ? !!m && brut === 'ok' && S7(m.date) < ceMois : a.rejouable === 'saison' ? !!m && brut === 'ok' && !!C.saison.debut && m.date < C.saison.debut : reste.length > 0;
  const st = !a.rejouable ? statusOf(id) : encore && brut === 'ok' && rejouer ? 'todo' : brut;
  const edition = Number(String(C.saison.nom || '').split('-')[1]) || new Date().getFullYear();   // « AG 2027 » : l'année où finit la saison
  const compte = a.rejouable === 'saison' && E ? `<p class="tip">${t('Ce défi revient chaque saison, et chaque édition compte : {0}, puis {1}…', edition, edition + 1)}${m && (m.editions || []).length ? ` <strong class="num">${t('Tes éditions : {0}', m.editions.join(', '))}</strong>` : ''}</p>` : a.rejouable === 'mois' && E ? `<p class="tip">${t('Ce défi se rejoue chaque mois : les points comptent la première fois, et ta persévérance débloque des badges.')}${m && m.fois ? ` <strong class="num">${pl(m.fois, 'fois', 'fois')}</strong>` : ''}${brut === 'ok' && !rejouer ? ' ' + t('Tu pourras le refaire le mois prochain.') : ''}</p>` : a.rejouable && E ? `<p class="tip">${t('Ce défi se rejoue dans chaque antenne : chaque rencontre compte et fait avancer ton tour de France.')} <strong class="num">${t('{0} sur {1}', pl(faites.length, 'antenne', 'antennes'), C.antennes.length)}</strong>${faites.length ? ` · ${faites.map(esc).join(', ')}` : ''}</p>` : '';
  brouillon = null;
  const fermer = `<button type="button" class="x" data-act="close" aria-label="${t('Fermer')}">×</button>`;
  const head = `<div class="head"><div><div class="lvl">${esc(C.niveaux[a.niveau])} · ${pl(a.points, 'point')}${a.rejouable === 'saison' ? ' · ' + t('Édition {0}', edition) : ''}</div><h3 id="sheet-title">${esc(a.titre)}</h3></div>${fermer}</div>`;
  const lien = /^(https:\/\/|mailto:)/i.test(a.lien || '') ? a.lien : '', courriel = /^mailto:/i.test(lien) ? lien.slice(7).split('?')[0] : '';
  const aide = !lien ? '' : `<p class="ressource"><a class="btn" href="${esc(lien)}"${courriel ? '' : ' target="_blank" rel="noopener"'}>${esc(a.lienTexte || (courriel ? t('Écrire un message') : t('En savoir plus')))}<span aria-hidden="true">${courriel ? '' : ' ↗'}</span></a>${courriel ? `<span class="small muted">${esc(courriel)}</span>` : ''}</p>`;
  const q = queteDe(id), rappel = q && st !== 'ok' && st !== 'pending' ? `<p class="tip quete-rappel"><strong>${esc(q.nom)}</strong>${q.bonus ? ' : ' + t('+{0} bonus', pl(q.bonus, 'point')) : ''}${q.fin ? ' ' + t('si tu le déclares avant le {0} inclus', jourMois(q.fin)) : ''}.</p>` : '';
  const duo = m && m.avec ? `<p class="small"><strong>${t('En binôme avec {0}', esc(m.avec))}</strong> · ${motBinome(m.avecStatut)}</p>` : '';
  const ou = m && m.lieu ? `<p class="small muted">${t("Réalisé dans l'antenne {0}", esc(m.lieu))}</p>` : '';
  let body;
  if (!E) {
    body = `<p class="muted">${t('Connecte-toi pour déclarer ce haut fait et gagner {0}.', pl(a.points, 'point'))}</p><div class="acts"><button type="button" class="btn pri" data-act="go-login">${t('Me connecter')}</button></div>`;
  } else if (st === 'ok') {
    body = `<div class="center">${stamp(id, true)}<div><p><strong>${t('Validé le {0}', fmtLong(m.date))}</strong>${m.quete ? ` · ${esc(m.quete)}` : ''}</p>${m.note ? `<p class="muted">« ${esc(m.note)} »</p>` : ''}${duo}${ou}</div></div>${maPhoto(id)}
      <div class="acts"><button type="button" class="btn pri" data-act="fav" data-v="${esc(id)}">${E.moi.favoris.includes(id) ? t('Retirer des favoris') : t('Épingler en favori sur mon profil')}</button>${rejouer ? `<button type="button" class="btn" data-act="encore" data-v="${esc(id)}">${a.rejouable === 'mois' ? t('Je l\'ai refait ce mois-ci') : a.rejouable === 'saison' ? t("Déclarer l'édition {0}", edition) : t('Le refaire dans une autre antenne')}</button>` : ''}</div>`;
  } else if (st === 'pending') {
    body = `<div class="center">${stamp(id, true)}<div><p><strong>${t('Envoyé le {0}', fmtLong(m.date))}</strong></p><p class="muted">${t('Un·e référent·e va regarder ta demande. Tu recevras tes points dès la validation.')}</p>${duo}${ou}</div></div>${maPhoto(id)}${m.note ? `<p class="muted">« ${esc(m.note)} »</p>` : ''}
      <div class="acts"><button type="button" class="btn" data-act="withdraw" data-v="${esc(id)}">${t('Retirer ma demande')}</button></div>`;
  } else if (a.etat && st === 'todo') {
    body = `<p class="tip">${a.etat === 'avant' ? t('Ce défi ouvre le {0}. Reviens à ce moment-là pour le déclarer.', fmtLong(a.debut)) : t("Ce défi est terminé pour cette saison. Il reviendra peut-être l'an prochain.")}</p><div class="acts"><button type="button" class="btn" data-act="close">${t('Fermer')}</button></div>`;
  } else {
    const lieu = st === 'refused' ? m.lieu : E.moi.antenne;
    body = `${st === 'refused' ? `<p class="tip"><strong>${t('Message de la personne référente :')}</strong> ${esc(m.message)}</p>` : ''}
      <form id="f" class="section" style="gap:14px">
        <div class="field"><span class="lab" id="f-photo-lab">${t('Une photo, si possible')}</span>
          <div class="acts photo-choix" role="group" aria-labelledby="f-photo-lab"><button type="button" class="btn cam" data-act="photo-cam">${t('Prendre une photo')}</button><button type="button" class="btn" data-act="photo-fichier">${t('Choisir une image')}</button></div>
          <input type="file" id="f-cam" accept="image/*" capture="environment" hidden><input type="file" id="f-photo" accept="image/*" hidden>
          <div id="f-prev"></div></div>
        <div class="field"><label for="f-note">${t('Raconte en une phrase')}</label><textarea id="f-note" rows="2" maxlength="300" placeholder="${t('Où, quand, avec qui ?')}">${st === 'refused' ? esc(m.note) : ''}</textarea></div>
        <div class="duo">
          <div class="field"><label for="f-lieu">${t('Dans quelle antenne ?')}</label><select id="f-lieu"${a.rejouable === 'antenne' ? ' required' : ''}>${a.rejouable === 'antenne' ? `<option value="">${t('Choisis une antenne')}</option>${reste.map(x => `<option${x.antenne === lieu ? ' selected' : ''}>${esc(x.antenne)}</option>`).join('')}` : `<option value="">${t('Ailleurs ou en ligne')}</option>${optionsAntennes(lieu)}`}</select></div>
          <div class="field"><label for="f-avec">${a.binome === 'autre' ? t("Avec qui ? Le pseudo d'un·e bénévole d'une autre antenne") : a.binome ? t('Avec qui ? Son pseudo') : t('En binôme ? Son pseudo (facultatif)')}</label><input type="text" id="f-avec" maxlength="24" autocomplete="off" autocapitalize="none" spellcheck="false"${a.binome ? ' required' : ''} value="${st === 'refused' ? esc(m.avec) : ''}"></div>
        </div>
        ${a.binome ? `<p class="small muted">${t('Ce défi se fait à deux : ton binôme le confirmera d\'un clic dans son carnet.')}</p>` : ''}
        <label class="check" for="f-consent"><input type="checkbox" id="f-consent"><span>${t("J'autorise Concordia à réutiliser cette photo (site, réseaux sociaux, rapport d'activité). <span class=\"muted\">Sans cette case, elle sert seulement de preuve.</span>")}</span></label>
        <p class="tip">${t("Pense à demander l'accord des personnes visibles. Et si tu partages ton défi sur tes réseaux, tague Concordia.")}</p>
        <div class="acts"><button type="submit" class="btn pri" id="f-send">${t('Envoyer pour validation')}</button><button type="button" class="btn" data-act="close">${t('Annuler')}</button></div>
      </form>`;
  }
  d.innerHTML = `<div class="sheet l${a.niveau}" data-id="${esc(id)}">${head}${rappel}${aide}${compte}${body}</div>`;
  if (!d.open) d.showModal();
}
// La fiche d'un·e autre bénévole (profil public).
function ouvrirFiche(p) {
  const d = $('#sheet'), fav = p.favoris.filter(id => A[id]);
  d.innerHTML = `<div class="sheet fiche"><div class="head"><div><div class="lvl">${t('Antenne {0}', esc(p.antenne))}${p.delegation ? ' · ' + esc(p.delegation) : ''}</div><h3 id="sheet-title">${esc(p.pseudo)}</h3></div><button type="button" class="x" data-act="close" aria-label="${t('Fermer')}">×</button></div>
    <div class="who">${portraitDe(p.photo, p.pseudo)}<div><p><strong class="num">${pl(p.points, 'point')}</strong> · ${esc(C.paliers[palier(p.points)].nom)}</p>
      <p class="small muted">${pl(p.nombre, 'haut fait validé', 'hauts faits validés')} · ${pl(p.lieux.length, 'antenne visitée', 'antennes visitées')}${p.chantiers ? ' · ' + pl(p.chantiers, 'chantier trouvé', 'chantiers trouvés') : ''}</p>
      ${p.inscritLe ? `<p class="small muted">${t('Dans le carnet depuis le {0}', fmtLong(p.inscritLe))}</p>` : ''}</div></div>
    ${fav.length ? `<h4>${t('Ses hauts faits favoris')}</h4><ul>${fav.map(id => `<li>${esc(A[id].titre)}</li>`).join('')}</ul>` : ''}
    ${p.photos.length ? `<h4>${t('Ses photos')}</h4><div class="photos mini">${p.photos.map(g => `<figure class="photo">${photoBox((A[g.action] || {}).niveau || 1, g.image, t('Photo de {0}', p.pseudo), g.id, p.pseudo + ' · ' + titreDe(g))}</figure>`).join('')}</div>` : ''}
    ${p.lieux.length ? `<h4>${t('Son tour de France')}</h4><p class="small">${p.lieux.map(esc).join(', ')}</p>` : ''}
    ${p.faits.length ? `<h4>${t('Ses derniers hauts faits')}</h4><ol class="fil">${p.faits.slice(0, 12).map(f => { const niv = (A[f.action] || {}).niveau || 1;
      return `<li class="l${niv}"><span class="dot" aria-hidden="true">${niv}</span><span>${esc(titreDe(f))} <span class="muted">· ${fmt(f.date)}</span></span></li>`; }).join('')}</ol>` : ''}
    <div class="acts"><button type="button" class="btn" data-act="close">${t('Fermer')}</button></div></div>`;
  if (!d.open) d.showModal();
}
function openAsk(hid) {
  const x = (FILE || []).find(f => f.id === hid); if (!x) return;
  const d = $('#sheet');
  d.innerHTML = `<div class="sheet"><div class="head"><div><div class="lvl">${t('Demande de {0}', esc(x.pseudo))}</div><h3 id="sheet-title">${t('Demander des précisions')}</h3></div><button type="button" class="x" data-act="close" aria-label="${t('Fermer')}">×</button></div>
    <form id="f-ask" data-id="${esc(hid)}" class="section" style="gap:14px"><div class="field"><label for="a-msg">${t('Ton message')}</label><textarea id="a-msg" rows="3" maxlength="300">${t('Peux-tu ajouter une photo ou préciser en une phrase ce que tu as fait ?')}</textarea></div>
    <div class="acts"><button type="submit" class="btn pri">${t('Envoyer')}</button><button type="button" class="btn" data-act="close">${t('Annuler')}</button></div></form></div>`;
  if (!d.open) d.showModal();
}

/* ---------- photo en grand ---------- */
const GRAND = {};        // photos d'origine déjà chargées
async function openZoom(id, el) {
  const z = $('#zoom'), vue = el.querySelector('img'), apercu = vue ? vue.src : '', legende = el.dataset.legende || '';
  const ratio = vue && vue.naturalHeight ? (vue.naturalWidth / vue.naturalHeight).toFixed(4) : '1.3333';   // l'aperçu a les proportions de l'original
  z.dataset.id = id;
  z.innerHTML = `<figure class="zoom"><button type="button" class="x" data-act="zoom-close" aria-label="${t('Fermer la photo')}">×</button>
    <img src="${esc(GRAND[id] || apercu)}" alt="${esc(legende || t('Photo'))}"${GRAND[id] ? '' : ' class="flou"'} style="--r:${ratio}" data-act="zoom-close">
    <figcaption>${legende ? `<strong>${esc(legende)}</strong>` : ''}<span id="zoom-etat" role="status">${GRAND[id] ? '' : t('Chargement de la photo en grand…')}</span></figcaption></figure>`;
  if (!z.open) z.showModal();
  if (GRAND[id]) return;
  let j = null;
  try { j = await api('photo', { id: id }); } catch (_) {}
  if (j && j.image && !j.reduite) GRAND[id] = j.image;
  if (z.dataset.id !== id || !z.open) return;
  const img = z.querySelector('img'), etat = $('#zoom-etat');
  if (GRAND[id]) { img.src = GRAND[id]; etat.textContent = ''; }
  else etat.textContent = t("La photo d'origine n'est pas disponible : voici l'aperçu.");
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
  else if (favs.length >= 3) { toast(t("Trois favoris au maximum : retires-en un d'abord")); return; }
  else favs.push(id);
  const on = favs.includes(id);
  prendreEtat(await api('favoris', { favoris: favs }));
  toast(on ? t('Épinglé sur ton profil') : t('Retiré des favoris'));
}
async function changerLangue() {
  LANG = LANG === 'en' ? 'fr' : 'en'; garde.set('hf_lang', LANG); statique();
  try { const c = (await api('config')).config; poserConfig(c); garde.set('hf_config_' + LANG, JSON.stringify(c)); } catch (x) { toast(x.message); }
  if (!E) renderLogin();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el || el.matches('input')) return;
  const v = el.dataset.v, d = $('#sheet');
  try {
    switch (el.dataset.act) {
      case 'raz': if (route() === 'parcours') filtreP = { av: 'all', q: '' }; else filtre = { lvl: 0, st: 'all', q: '' }; break;
      case 'lang': await changerLangue(); break;
      case 'open': openSheet(v); return;
      case 'close': d.close(); return;
      case 'photo-cam': $('#f-cam').click(); return;
      case 'photo-fichier': $('#f-photo').click(); return;
      case 'photo-retirer': brouillon = null; $('#f-prev').innerHTML = ''; return;
      case 'zoom': openZoom(v, el); return;
      case 'zoom-close': $('#zoom').close(); return;
      case 'viser': { const i = document.getElementById('d-' + v) || document.getElementById('ch-' + v); if (i) { i.scrollIntoView({ block: 'center' }); if (i.focus) i.focus({ preventScroll: true }); } return; }
      case 'go-login': d.close(); window.scrollTo(0, 0); { const i = $('#l-ident') || $('#l-mail') || $('#l-code') || $('#l-pseudo') || $('#l-nmdp'); if (i) i.focus(); } return;
      case 'login-retour': login.etape = 'mail'; renderLogin(); return;
      case 'login-entrer': login.etape = 'entrer'; renderLogin(); return;
      case 'login-creer': case 'login-oubli': { const i = $('#l-ident'); if (i) login.email = i.value.trim(); login.motif = el.dataset.act === 'login-oubli' ? 'oubli' : 'creer'; login.etape = 'mail'; renderLogin(); $('#l-mail').focus(); return; }
      case 'fav': await basculerFavori(v); if (d.open) openSheet(v); break;
      case 'withdraw': prendreEtat(await api('retirer', { action: v })); FILE = null; d.close(); toast(t('Demande retirée')); break;
      case 'approve': { const x = FILE.find(f => f.id === v); poserFile((await api('decider', { id: v, decision: 'valider' })).file); COLL = null; toast(t('Validé : +{0} pour {1}', pl(x.points, 'point'), x.pseudo)); break; }
      case 'ask': openAsk(v); return;
      case 'encore': openSheet(v, true); return;
      case 'fiche': ouvrirFiche((await api('profilDe', { pseudo: v })).profil); return;
      case 'portrait': $('#p-photo').click(); return;
      case 'portrait-oter': prendreEtat(await api('photoProfil', { image: '' })); COLL = null; toast(t('Photo retirée')); break;
      case 'portrait-retirer': await api('retirerPortrait', { pseudo: v }); COLL = null; toast(t('Photo retirée')); break;
      case 'duo-oui': case 'duo-non': { const oui = el.dataset.act === 'duo-oui'; prendreEtat(await api('binome', { id: v, reponse: oui ? 'oui' : 'non' })); toast(oui ? t('Binôme confirmé, merci !') : t("C'est noté : tu n'y étais pas")); break; }
      case 'profil-public': prendreEtat(await api('profil', { pseudo: E.moi.pseudo, antenne: E.moi.antenne, visible: true })); d.close(); toast(t('Ton profil est maintenant public')); break;
      case 'bravo': { const j = await api('bravo', { id: v }); const pdm = (PH && PH.photoDuMois) || {};
        ((PH && PH.galerie) || []).concat([pdm.courant, pdm.precedent]).forEach(g => { if (g && g.id === v) { g.bravos = j.bravos; g.moi = j.moi; } }); break; }
      case 'logout': api('deconnexion').catch(() => {}); oublier(); location.hash = 'defis'; toast(t('À bientôt !')); break;
      default: return;
    }
  } catch (x) { toast(x.message); }
  render();
});

function filtrer(e) {
  const el = e.target;
  if (el.id === 'f-q') filtre.q = el.value.slice(0, 60);
  else if (el.id === 'f-lvl') filtre.lvl = +el.value;
  else if (el.id === 'f-st') filtre.st = el.value;
  else if (el.id === 'p-q') filtreP.q = el.value.slice(0, 60);
  else if (el.id === 'p-av') filtreP.av = el.value;
  else return;
  const l = $('#defis-liste'), p = $('#parcours-liste');
  if (l) l.innerHTML = listeDefis();
  if (p) p.innerHTML = listeParcours();
}
document.addEventListener('input', filtrer);
document.addEventListener('change', filtrer);
document.addEventListener('change', async e => {
  if (e.target.id === 'v-antenne') { filtreFile = e.target.value; render(); return; }
  if (e.target.id === 'p-photo') {
    const f = e.target.files[0]; if (!f) return;
    try {
      const img = await lireImage(f), c = document.createElement('canvas'), g = c.getContext('2d'), cote = Math.min(img.naturalWidth, img.naturalHeight);
      c.width = c.height = 160; g.drawImage(img, (img.naturalWidth - cote) / 2, (img.naturalHeight - cote) / 2, cote, cote, 0, 0, 160, 160);
      let q = 0.8, v = c.toDataURL('image/jpeg', q); while (v.length > 28000 && q > 0.3) { q -= 0.1; v = c.toDataURL('image/jpeg', q); }
      prendreEtat(await api('photoProfil', { image: v })); COLL = null; toast(t('Photo de profil enregistrée')); render();
    } catch (x) { toast(x && x.message && !/decode/i.test(x.message) ? x.message : t('Photo illisible sur cet appareil. Essaie un fichier JPEG ou PNG.')); }
    return;
  }
  if (e.target.id !== 'f-photo' && e.target.id !== 'f-cam') return;
  const f = e.target.files[0], box = $('#f-prev');
  if (!f) return;                      // choix annulé : on garde la photo déjà prête
  brouillon = null; box.innerHTML = '';
  try {
    const img = await lireImage(f);
    brouillon = { photo: reduire(img, 1600, 0.8), vignette: petite(img) };
    box.innerHTML = `<div class="ph" style="max-width:220px"><img src="${brouillon.vignette}" alt="${t('Aperçu de ta photo')}"></div><button type="button" class="link small" data-act="photo-retirer">${t('Retirer la photo')}</button>`;
    e.target.value = '';               // permet de reprendre la même photo ensuite
  } catch (_) { e.target.value = ''; toast(t('Photo illisible sur cet appareil. Essaie un fichier JPEG ou PNG.')); }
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
      connecter(await api('connexion', { email: login.email, code: login.code, pseudo: $('#l-pseudo').value, antenne: $('#l-antenne').value, visible: $('#l-visible').checked, mdp: $('#l-nmdp').value, parrain: $('#l-parrain').value.trim() }));
    } else if (f.id === 'f') {
      const id = $('#sheet .sheet').dataset.id, b = brouillon || {};
      const j = await api('declarer', { action: id, note: $('#f-note').value.trim(), photo: b.photo || '', vignette: b.vignette || '', reutilisable: $('#f-consent').checked && !!b.photo, lieu: $('#f-lieu').value, avec: $('#f-avec').value.trim() });
      prendreEtat(j); FILE = null;
      if (b.vignette && j.miens[id]) VIG[j.miens[id].id] = b.vignette;
      $('#sheet').close(); toast(t('Envoyé ! En attente de validation')); render();
    } else if (f.id === 'f-ask') {
      poserFile((await api('decider', { id: f.dataset.id, decision: 'preciser', message: $('#a-msg').value.trim() })).file);
      $('#sheet').close(); toast(t('Demande de précisions envoyée')); render();
    } else if (f.id === 'f-profil') {
      prendreEtat(await api('profil', { pseudo: $('#p-pseudo').value, antenne: $('#p-antenne').value, visible: $('#p-visible').checked, rappels: $('#p-rappels').checked }));
      COLL = null; toast(t('Profil enregistré')); render();
    } else if (f.classList.contains('devine')) {
      const champ = f.querySelector('input'), id = f.dataset.id, en = (E.enigmes || {})[id];
      let j;
      if (en && window.crypto && crypto.subtle && cleReponse(champ.value)) {   // vérification immédiate, enregistrement en arrière-plan
        const juste = en.cles.includes(await empreinte('enigme|' + id + '|' + cleReponse(champ.value)));
        envoyerEssai(id, champ.value);
        if (juste) { E.trouves[id] = { nom: champ.value.trim() }; delete (E.pistes || {})[id]; toast(t('Bravo, c\'est bien {0} !', champ.value.trim())); render(); return; }
        const essais = (((E.pistes || {})[id] || {}).essais || 0) + 1;
        j = { juste: false, essais: essais, masque: en.masques[Math.min(essais, 2) - 1] };
      } else j = await api('deviner', { chantier: id, reponse: champ.value });
      if (j.juste) { if (j.moi) prendreEtat(j); else poserJeu(j); toast(t('Bravo, c\'est bien {0} !', j.trouves[id].nom)); render(); }
      else { if (j.essais) { E.pistes = E.pistes || {}; E.pistes[id] = { essais: j.essais, masque: j.masque }; garde.set('hf_etat', JSON.stringify(E)); }
        toast(j.essais === 1 ? t("Ce n'est pas ça. Indice : le nombre de lettres.") : j.essais === 2 ? t("Ce n'est pas ça. Indice : la première lettre.") : t("Ce n'est pas ça. Essaie encore !")); render(); const c2 = $('#d-' + id); if (c2) c2.focus(); }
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
  statique();
  if (!CFG.api) {
    $('#view').innerHTML = `<div class="notice"><h2>${t('Bientôt ouvert')}</h2><p>${t("Le site n'est pas encore relié à son Google Sheet. L'adresse de l'application Google se renseigne dans le fichier <code>config.js</code> (voir le fichier LISEZMOI).")}</p></div>`;
    return;
  }
  $('#view').innerHTML = `<p class="muted">${t('Chargement…')}</p>`;
  garde.set('hf_config', null);      // ancien nom du catalogue gardé en mémoire
  // Affichage immédiat avec ce qu'on connaît déjà (catalogue et carnet de la dernière visite), puis mise à jour en un seul appel.
  try { const c = JSON.parse(garde.get('hf_config_' + LANG) || 'null'); if (c && c.actions) { poserConfig(c);
    const e = jeton ? JSON.parse(garde.get('hf_etat') || 'null') : null; if (e && e.moi) { E = e; try { COLL = JSON.parse(garde.get('hf_coll') || 'null'); collPerime = true; } catch (_) { COLL = null; } } if (!jeton || E) render(); } } catch (_) {}
  try {
    const cfg = await api('config');
    poserConfig(cfg.config); garde.set('hf_config_' + LANG, JSON.stringify(cfg.config));
    if (cfg.moi) prendreEtat(cfg);
    else if (jeton && cfg.connecte === false) oublier();
    else if (jeton) { const et = await api('etat').catch(() => null); if (et) prendreEtat(et); }   // ancien serveur : deux appels
  } catch (x) {
    if (!C) { $('#view').innerHTML = `<div class="notice"><h2>${t('Le carnet ne répond pas')}</h2><p>${esc(x.message)}</p><button type="button" class="btn pri" onclick="location.reload()">${t('Réessayer')}</button></div>`; return; }
    toast(x.message);
  }
  render(); inviterProfilPublic(); rappelerVote();
}
demarrer();
})();
