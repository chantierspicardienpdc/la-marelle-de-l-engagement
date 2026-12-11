/**
 * La marelle de l'engagement (Concordia) : le serveur, dans Google Apps Script.
 * Les données vivent dans ce Google Sheet, les photos dans Google Drive.
 * Première fois : exécuter la fonction « installer », puis Déployer > Nouveau déploiement > Application Web.
 */

const FUSEAU = 'Europe/Paris';
const NOMS = {
  actions: 'Actions', parcours: 'Parcours', quetes: 'Quêtes', paliers: 'Paliers', antennes: 'Antennes', reglages: 'Réglages',
  benevoles: 'Bénévoles', hautsfaits: 'Hauts faits', vignettes: 'Vignettes', sessions: 'Sessions'
};
// Un parcours réunit jusqu'à 8 défis ; le site les regroupe par niveau.
const ETAPES_MAX = 8;
const ETAPES = [1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return 'etape' + n; });
const COLONNES = {
  actions: ['id', 'niveau', 'points', 'titre', 'actif', 'lien', 'texte_lien'],
  parcours: ['nom'].concat(ETAPES),
  quetes: ['nom', 'action', 'debut', 'fin', 'bonus'],
  paliers: ['seuil', 'nom'],
  antennes: ['antenne', 'delegation'],
  reglages: ['cle', 'valeur'],
  benevoles: ['email', 'pseudo', 'antenne', 'role', 'visible', 'favoris', 'inscrit_le', 'mot_de_passe'],
  hautsfaits: ['id', 'date', 'email', 'pseudo', 'antenne', 'action', 'titre', 'points', 'statut', 'note', 'photo',
    'reutilisable', 'decide_par', 'decide_le', 'message', 'quete'],
  vignettes: ['id', 'image'],
  sessions: ['jeton', 'email', 'expire']
};
const ROLES = ['bénévole', 'référent·e', 'salarié·e'];
const STATUT = { attente: 'en attente', valide: 'validé', preciser: 'à préciser', retire: 'retiré' };
const DOSSIERS = { attente: 'En attente', reutilisables: 'Validées, réutilisables', preuves: 'Validées, preuve seulement' };
const PREFIXE_IMAGE = 'data:image/jpeg;base64,';
const POIDS_MAX_PHOTO = 3500000;   // octets ; au-delà, on montre l'aperçu
const ACTION_REFERENT = 'referent';
const ONGLETS_AJOUTES = ['quetes'];
const BONUS_MAX = 20;
const DOMAINE_PAR_DEFAUT = 'concordia.fr';

let _entetes = {};

/* ================= Points d'entrée ================= */

function doGet() { return sortie({ ok: true, service: "La marelle de l'engagement" }); }

function doPost(e) {
  _entetes = {}; DOMAINES = null;
  let rep;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const nom = String(req.fn || '');
    if (!Object.prototype.hasOwnProperty.call(API, nom)) throw refus('Demande inconnue.');
    rep = Object.assign({ ok: true }, API[nom](req) || {});
  } catch (x) {
    if (x && x.refus) rep = { ok: false, erreur: x.message, code: x.code || '' };
    else {
      console.error((x && x.stack) || x);
      rep = { ok: false, erreur: 'Le serveur a rencontré un problème. Réessaie dans un instant.', code: 'interne' };
    }
  }
  return sortie(rep);
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Hauts faits').addItem('Installer ou réparer', 'installer').addToUi();
}

function sortie(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function refus(message, code) { const x = new Error(message); x.refus = true; x.code = code || ''; return x; }

/* ================= Les demandes du site ================= */

const API = {
  config: function () { return { config: laConfig() }; },

  demanderCode: function (req) {
    const email = courriel(req.email);
    const cache = CacheService.getScriptCache();
    const n = Number(cache.get('dem:' + email) || 0);
    if (n >= 5) throw refus('Trop de demandes pour cette adresse. Réessaie dans une heure.');
    if (laConfig().inscription === 'liste' && !lire('benevoles').some(function (b) { return b.email === email; })) {
      throw refus("Cette adresse n'est pas encore inscrite. Contacte ton antenne.");
    }
    cache.put('dem:' + email, String(n + 1), 3600);
    const code = String(parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000 + 100000);
    cache.put('code:' + email, code, 900);
    cache.remove('ess:' + email);
    MailApp.sendEmail({
      to: email, name: "La marelle de l'engagement (Concordia)",
      subject: code + " : ton code pour La marelle de l'engagement",
      body: 'Bonjour,\n\nTon code de connexion : ' + code + '\nIl est valable 15 minutes.\n\n' +
        "Si tu n'as rien demandé, ignore ce message.\n\nL'équipe Concordia"
    });
    return {};
  },

  connexion: function (req) {
    const email = courriel(req.email);
    const code = S(req.code).replace(/\s/g, '');
    const cache = CacheService.getScriptCache();
    const essais = Number(cache.get('ess:' + email) || 0);
    if (essais >= 5) throw refus("Trop d'essais. Demande un nouveau code.");
    const bon = cache.get('code:' + email);
    if (!bon || bon !== code) {
      cache.put('ess:' + email, String(essais + 1), 900);
      throw refus('Code incorrect ou expiré.');
    }
    return verrou(function () {
      let b = lire('benevoles').find(function (x) { return x.email === email; });
      const mdp = String(req.mdp || '');
      if (!b) {
        if (!S(req.pseudo)) return { nouveau: true };
        const pseudo = pseudoValide(req.pseudo, email);
        const antenne = antenneValide(req.antenne);
        mdpValide(mdp);
        ajouter('benevoles', {
          email: email, pseudo: pseudo, antenne: antenne, role: ROLES[0],
          visible: req.visible === false ? 'non' : 'oui', favoris: '', inscrit_le: aujourdhui(),
          mot_de_passe: empreinteMdp(mdp)
        });
        b = lire('benevoles').find(function (x) { return x.email === email; });
      } else {
        if (!mdp) return { existant: true };
        mdpValide(mdp);
        modifier('benevoles', b._ligne, { mot_de_passe: empreinteMdp(mdp) });
      }
      cache.remove('code:' + email);
      purgerSessions();
      return Object.assign({ jeton: ouvrirSession(email) }, etatDe(b));
    });
  },

  entrer: function (req) {
    const ident = S(req.identifiant).toLowerCase().slice(0, 120);
    const mdp = String(req.mdp || '');
    const faux = 'Identifiant ou mot de passe incorrect.';
    if (!ident || !mdp) throw refus(faux);
    const cache = CacheService.getScriptCache();
    const essais = Number(cache.get('mdp:' + ident) || 0);
    if (essais >= 8) throw refus("Trop d'essais. Réessaie dans un quart d'heure, ou passe par « Mot de passe oublié ».");
    const b = lire('benevoles').find(function (x) {
      return ident.indexOf('@') >= 0 ? x.email === ident : S(x.pseudo).toLowerCase() === ident;
    });
    if (!b || !mdpCorrect(mdp, S(b.mot_de_passe))) {
      cache.put('mdp:' + ident, String(essais + 1), 900);
      throw refus(faux);
    }
    cache.remove('mdp:' + ident);
    return verrou(function () {
      purgerSessions();
      return Object.assign({ jeton: ouvrirSession(b.email) }, etatDe(b));
    });
  },

  deconnexion: function (req) {
    const h = hacher(S(req.jeton));
    verrou(function () {
      const sh = feuille('sessions');
      lire('sessions').filter(function (s) { return S(s.jeton) === h; }).reverse()
        .forEach(function (s) { sh.deleteRow(s._ligne); });
    });
    return {};
  },

  etat: function (req) { return etatDe(utilisateur(req)); },

  declarer: function (req) {
    const b = utilisateur(req);
    const id = S(req.action);
    const a = lire('actions').find(function (x) { return S(x.id) === id && estOui(x.actif); });
    if (!a) throw refus("Cette action n'existe plus.");
    const note = S(req.note).slice(0, 300);
    const photo = S(req.photo), vignette = S(req.vignette);
    if (photo && (photo.indexOf(PREFIXE_IMAGE) !== 0 || photo.length > 4000000)) throw refus('Photo trop lourde ou illisible.');
    if (photo && (vignette.indexOf(PREFIXE_IMAGE) !== 0 || vignette.length > 49000)) throw refus('Aperçu de la photo illisible.');
    return verrou(function () {
      const deja = lire('hautsfaits').filter(function (h) {
        return h.email === b.email && S(h.action) === id && h.statut !== STATUT.retire;
      });
      if (deja.some(function (h) { return h.statut === STATUT.valide; })) throw refus('Tu as déjà validé ce haut fait.');
      if (deja.some(function (h) { return h.statut === STATUT.attente; })) throw refus('Ta demande est déjà en attente.');
      const ancien = deja.find(function (h) { return h.statut === STATUT.preciser; });
      const hid = ancien ? S(ancien.id) : 'HF-' + Utilities.getUuid().slice(0, 8).toUpperCase();
      let url = ancien ? S(ancien.photo) : '';
      if (photo) {
        if (url) jeter(url);
        const nom = [aujourdhui(), b.antenne, b.pseudo, id, hid].join('_').replace(/[\\/:*?"<>|]/g, '-') + '.jpg';
        url = dossier('attente').createFile(
          Utilities.newBlob(Utilities.base64Decode(photo.slice(PREFIXE_IMAGE.length)), 'image/jpeg', nom)).getUrl();
        poserVignette(hid, vignette);
      }
      const champs = {
        date: aujourdhui(), note: note, photo: url, reutilisable: (req.reutilisable && url) ? 'oui' : 'non',
        statut: STATUT.attente, message: '', decide_par: '', decide_le: ''
      };
      if (ancien) modifier('hautsfaits', ancien._ligne, champs);
      else {
        const quete = quetesActives().find(function (q) { return q.action === id; });   // bonus fixé le jour de la déclaration
        ajouter('hautsfaits', Object.assign({
          id: hid, email: b.email, pseudo: b.pseudo, antenne: b.antenne, action: id,
          titre: S(a.titre), points: (Number(a.points) || 0) + (quete ? quete.bonus : 0), quete: quete ? quete.nom : ''
        }, champs));
      }
      return etatDe(b);
    });
  },

  retirer: function (req) {
    const b = utilisateur(req);
    const id = S(req.action);
    return verrou(function () {
      const h = lire('hautsfaits').find(function (x) {
        return x.email === b.email && S(x.action) === id && (x.statut === STATUT.attente || x.statut === STATUT.preciser);
      });
      if (!h) throw refus('Aucune demande en cours pour cette action.');
      modifier('hautsfaits', h._ligne, { statut: STATUT.retire, photo: '' });
      if (h.photo) jeter(S(h.photo));
      poserVignette(S(h.id), '');
      return etatDe(b);
    });
  },

  favoris: function (req) {
    const b = utilisateur(req);
    const liste = (Array.isArray(req.favoris) ? req.favoris : []).map(S).filter(Boolean);
    if (liste.length > 3) throw refus('Trois favoris au maximum.');
    return verrou(function () {
      const valides = lire('hautsfaits').filter(function (h) { return h.email === b.email && h.statut === STATUT.valide; })
        .map(function (h) { return S(h.action); });
      if (liste.some(function (id) { return valides.indexOf(id) < 0; })) throw refus('Seuls tes hauts faits validés peuvent être épinglés.');
      modifier('benevoles', b._ligne, { favoris: liste.join(', ') });
      b.favoris = liste.join(', ');
      return etatDe(b);
    });
  },

  profil: function (req) {
    const b = utilisateur(req);
    return verrou(function () {
      const champs = {
        pseudo: pseudoValide(req.pseudo, b.email), antenne: antenneValide(req.antenne),
        visible: req.visible ? 'oui' : 'non'
      };
      modifier('benevoles', b._ligne, champs);
      return etatDe(Object.assign(b, champs));
    });
  },

  vignette: function (req) {
    const b = utilisateur(req);
    const id = S(req.id);
    const h = lire('hautsfaits').find(function (x) { return S(x.id) === id; });
    if (!h) return { image: '' };
    exigerDroitPhoto(h, b);
    return { image: indexVignettes()[id] || '' };
  },

  // La photo telle qu'elle est rangée dans Drive, pour l'affichage en grand. Mêmes droits que la vignette.
  photo: function (req) {
    const b = utilisateur(req);
    const id = S(req.id);
    const h = lire('hautsfaits').find(function (x) { return S(x.id) === id; });
    if (!h || !h.photo) return { image: '' };
    exigerDroitPhoto(h, b);
    try {
      const f = DriveApp.getFileById(idFichier(h.photo));
      if (f.getSize() > POIDS_MAX_PHOTO) throw new Error('fichier trop lourd');
      return { image: PREFIXE_IMAGE + Utilities.base64Encode(f.getBlob().getBytes()) };
    } catch (x) {
      console.warn('Photo illisible dans Drive : ' + x);
      return { image: indexVignettes()[id] || '', reduite: true };
    }
  },

  file: function (req) {
    const b = utilisateur(req);
    exigerReferent(b);
    return { file: laFile(b) };
  },

  decider: function (req) {
    const b = utilisateur(req);
    exigerReferent(b);
    const id = S(req.id);
    const valider = req.decision === 'valider';
    return verrou(function () {
      const h = lire('hautsfaits').find(function (x) { return S(x.id) === id; });
      if (!h || h.statut !== STATUT.attente) throw refus("Cette demande n'est plus en attente.");
      if (h.email === b.email) throw refus('Tu ne peux pas valider ta propre demande.');
      if (S(h.action) === ACTION_REFERENT && !estSalarie(b)) throw refus("Seule l'équipe salariée valide ce haut fait.");
      if (valider) {
        modifier('hautsfaits', h._ligne, { statut: STATUT.valide, decide_par: b.pseudo, decide_le: aujourdhui(), message: '' });
        if (h.photo) deplacer(S(h.photo), estOui(h.reutilisable) ? 'reutilisables' : 'preuves');
        if (S(h.action) === ACTION_REFERENT) {
          const cible = lire('benevoles').find(function (x) { return x.email === h.email; });
          if (cible && !aRoleReferent(cible)) modifier('benevoles', cible._ligne, { role: ROLES[1] });
        }
      } else {
        const message = S(req.message).slice(0, 300) ||
          'Peux-tu ajouter une photo ou préciser en une phrase ce que tu as fait ?';
        modifier('hautsfaits', h._ligne, { statut: STATUT.preciser, decide_par: b.pseudo, decide_le: aujourdhui(), message: message });
      }
      return { file: laFile(b) };
    });
  },

  collectif: function (req) {
    utilisateur(req);
    const cfg = laConfig();
    const ben = lire('benevoles');
    const parEmail = {};
    ben.forEach(function (x) { parEmail[x.email] = x; });
    const delegDe = {};
    const parDelegation = {};
    cfg.antennes.forEach(function (a) { delegDe[a.antenne] = a.delegation; parDelegation[a.delegation] = 0; });
    const valides = lire('hautsfaits').filter(function (h) { return h.statut === STATUT.valide; });
    const pointsDe = {};
    let total = 0;
    valides.forEach(function (h) {
      const p = Number(h.points) || 0;
      total += p;
      pointsDe[h.email] = (pointsDe[h.email] || 0) + p;
      const d = delegDe[S(h.antenne)];
      if (d) parDelegation[d] += p;
    });
    const vig = indexVignettes();
    const galerie = valides.filter(function (h) { return estOui(h.reutilisable) && h.photo && vig[S(h.id)]; })
      .sort(function (x, y) { return S(y.decide_le).localeCompare(S(x.decide_le)); }).slice(0, 12)
      .map(function (h) {
        return {
          id: S(h.id), pseudo: (parEmail[h.email] || h).pseudo, date: S(h.decide_le) || S(h.date),
          action: S(h.action), titre: S(h.titre), image: vig[S(h.id)]
        };
      });
    // Fil d'actualité : les dernières validations ; le pseudo n'apparaît que si le profil est visible.
    const fil = valides.map(function (h, i) { return { h: h, i: i }; })
      .sort(function (x, y) { return S(y.h.decide_le).localeCompare(S(x.h.decide_le)) || y.i - x.i; }).slice(0, 10)
      .map(function (x) {
        const h = x.h, qui = parEmail[h.email];
        return {
          pseudo: qui && estOui(qui.visible) ? S(qui.pseudo) : '', antenne: S(h.antenne), action: S(h.action),
          titre: S(h.titre), date: S(h.decide_le) || S(h.date), quete: S(h.quete)
        };
      });
    const visibles = ben.filter(function (x) { return estOui(x.visible) && pointsDe[x.email]; })
      .map(function (x) { return { pseudo: S(x.pseudo), antenne: S(x.antenne), points: pointsDe[x.email], favoris: liste(x.favoris) }; })
      .sort(function (x, y) { return x.pseudo.localeCompare(y.pseudo); });
    return {
      collectif: {
        points: total, hautsFaits: valides.length, actifs: Object.keys(pointsDe).length,
        delegations: Object.keys(parDelegation).map(function (d) {
          return {
            nom: d, points: parDelegation[d],
            antennes: cfg.antennes.filter(function (a) { return a.delegation === d; }).map(function (a) { return a.antenne; })
          };
        }),
        galerie: galerie, fil: fil, benevoles: visibles
      }
    };
  }
};

/* ================= Règles et calculs ================= */

function laConfig() {
  const r = {};
  lire('reglages').forEach(function (x) { r[S(x.cle)] = x.valeur; });
  return {
    actions: lire('actions').filter(function (a) { return S(a.id) && estOui(a.actif); }).map(function (a) {
      const lien = lienSur(a.lien);
      return {
        id: S(a.id), niveau: Number(a.niveau) || 1, points: Number(a.points) || 0, titre: S(a.titre),
        lien: lien, lienTexte: lien ? S(a.texte_lien).slice(0, 80) : ''
      };
    }),
    quetes: quetesActives(),
    parcours: lire('parcours').filter(function (p) { return S(p.nom); }).map(function (p) {
      return { nom: S(p.nom), etapes: ETAPES.map(function (c) { return S(p[c]); }).filter(Boolean) };
    }),
    paliers: lire('paliers').map(function (p) { return { seuil: Number(p.seuil) || 0, nom: S(p.nom) }; })
      .sort(function (x, y) { return x.seuil - y.seuil; }),
    antennes: lire('antennes').filter(function (a) { return S(a.antenne); })
      .map(function (a) { return { antenne: S(a.antenne), delegation: S(a.delegation) }; }),
    niveaux: {
      1: S(r.niveau1) || 'Facile & Fun', 2: S(r.niveau2) || 'Intermédiaire & Challenges', 3: S(r.niveau3) || 'Hardcore & Ultimate'
    },
    objectif: { points: Number(r.objectif_points) || 0, titre: S(r.objectif_titre) },
    inscription: S(r.inscription) || 'ouverte'
  };
}

function etatDe(b) {
  const miens = {};
  let points = 0, enAttente = 0;
  lire('hautsfaits').forEach(function (h) {
    if (h.statut === STATUT.attente && h.email !== b.email) enAttente++;
    if (h.email !== b.email || h.statut === STATUT.retire) return;
    if (h.statut === STATUT.valide) points += Number(h.points) || 0;
    miens[S(h.action)] = {
      id: S(h.id), statut: h.statut, date: S(h.statut === STATUT.valide ? (h.decide_le || h.date) : h.date),
      fait: S(h.date), quete: S(h.quete),
      note: S(h.note), message: S(h.message), photo: !!h.photo, reutilisable: estOui(h.reutilisable), points: Number(h.points) || 0
    };
  });
  const antennes = lire('antennes');
  const a = antennes.find(function (x) { return S(x.antenne) === S(b.antenne); });
  return {
    moi: {
      pseudo: S(b.pseudo), antenne: S(b.antenne), delegation: a ? S(a.delegation) : '',
      role: estSalarie(b) ? 'salarie' : estReferent(b) ? 'referent' : 'benevole',
      visible: estOui(b.visible), favoris: liste(b.favoris), inscritLe: S(b.inscrit_le)
    },
    miens: miens, points: points, aValider: estReferent(b) ? enAttente : 0
  };
}

function laFile(b) {
  const vig = indexVignettes();
  const parEmail = {};
  lire('benevoles').forEach(function (x) { parEmail[x.email] = x; });
  return lire('hautsfaits').filter(function (h) { return h.statut === STATUT.attente; }).map(function (h) {
    return {
      id: S(h.id), date: S(h.date), pseudo: S((parEmail[h.email] || h).pseudo), antenne: S(h.antenne),
      action: S(h.action), titre: S(h.titre), points: Number(h.points) || 0, note: S(h.note),
      reutilisable: estOui(h.reutilisable), aPhoto: !!h.photo, image: vig[S(h.id)] || '',
      lien: estSalarie(b) ? S(h.photo) : '', mien: h.email === b.email,
      reserve: S(h.action) === ACTION_REFERENT && !estSalarie(b)
    };
  });
}

function utilisateur(req) {
  const jeton = S(req.jeton);
  if (jeton.length < 30) throw refus('Connecte-toi pour continuer.', 'session');
  const h = hacher(jeton);
  const s = lire('sessions').find(function (x) { return S(x.jeton) === h; });
  if (!s || S(s.expire) < aujourdhui()) throw refus('Ta session a expiré. Reconnecte-toi.', 'session');
  const b = lire('benevoles').find(function (x) { return x.email === s.email; });
  if (!b) throw refus('Compte introuvable. Reconnecte-toi.', 'session');
  return b;
}
function ouvrirSession(email) {
  const jeton = Utilities.getUuid() + Utilities.getUuid();
  ajouter('sessions', { jeton: hacher(jeton), email: email, expire: jour(new Date(Date.now() + 90 * 864e5)) });
  return jeton;
}

/* Mots de passe : jamais stockés en clair. Le Sheet garde une empreinte salée, calculée en 1 000 tours,
   puis scellée par une clé secrète conservée hors du Sheet (propriétés du script). */
const TOURS_MDP = 1000;
function mdpValide(mdp) {
  if (mdp.length < 8 || mdp.length > 100) throw refus('Le mot de passe doit faire au moins 8 caractères.');
}
function octets(texte) { return Utilities.newBlob(texte).getBytes(); }
function hexa(o) { return o.map(function (x) { return ((x + 256) % 256).toString(16).padStart(2, '0'); }).join(''); }
function cleSecrete() {
  const p = PropertiesService.getScriptProperties();
  let v = p.getProperty('cle_mdp');
  if (!v) { v = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('cle_mdp', v); }
  return v;
}
function calculMdp(mdp, sel, tours) {
  const cle = octets(mdp);
  let u = Utilities.computeHmacSha256Signature(octets(sel + '\u0001'), cle);
  const res = u.slice();
  for (let i = 1; i < tours; i++) {
    u = Utilities.computeHmacSha256Signature(u, cle);
    for (let j = 0; j < res.length; j++) res[j] ^= u[j];
  }
  return hexa(Utilities.computeHmacSha256Signature(res, octets(cleSecrete())));
}
function empreinteMdp(mdp) {
  const sel = Utilities.getUuid().replace(/-/g, '');
  return ['v1', TOURS_MDP, sel, calculMdp(mdp, sel, TOURS_MDP)].join('$');
}
function mdpCorrect(mdp, stocke) {
  const p = S(stocke).split('$');
  if (p.length !== 4 || p[0] !== 'v1') return false;
  const attendu = p[3], obtenu = calculMdp(mdp, p[2], Number(p[1]) || TOURS_MDP);
  let diff = attendu.length ^ obtenu.length;
  for (let i = 0; i < obtenu.length; i++) diff |= obtenu.charCodeAt(i) ^ (attendu.charCodeAt(i) || 0);
  return diff === 0;
}

// Lien d'un défi : une adresse https ou une adresse e-mail, rien d'autre.
function lienSur(v) {
  v = S(v);
  if (/^[^\s@<>"':]+@[^\s@<>"']+\.[a-z]{2,}$/i.test(v)) return 'mailto:' + v;
  return /^(https:\/\/|mailto:)[^\s<>"']+$/i.test(v) ? v : '';
}
// Quêtes en cours aujourd'hui : un défi du catalogue mis en avant entre deux dates, avec des points bonus.
function quetesActives() {
  const jourJ = aujourdhui();
  const actifs = {};
  lire('actions').forEach(function (a) { if (S(a.id) && estOui(a.actif)) actifs[S(a.id)] = true; });
  return lire('quetes').map(function (q) {
    return {
      nom: S(q.nom).slice(0, 60) || 'Quête du mois', action: S(q.action), debut: dateDe(q.debut), fin: dateDe(q.fin),
      bonus: Math.max(0, Math.min(BONUS_MAX, Math.round(Number(q.bonus) || 0)))
    };
  }).filter(function (q) {
    return actifs[q.action] && (!q.debut || q.debut <= jourJ) && (!q.fin || q.fin >= jourJ);
  });
}
// Date d'une cellule : une vraie date du Sheet, « 2026-12-31 » ou « 31/12/2026 ».
function dateDe(v) {
  v = S(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/);
  return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
}
function exigerDroitPhoto(h, b) {
  const libre = h.statut === STATUT.valide && estOui(h.reutilisable);
  if (h.email !== b.email && !estReferent(b) && !libre) throw refus("Cette photo n'est pas partagée.");
}
function exigerReferent(b) { if (!estReferent(b)) throw refus('Cette page est réservée aux référent·es.'); }
function estSalarie(b) { return /^s/i.test(S(b.role)); }
function aRoleReferent(b) { return /^[rs]/i.test(S(b.role)); }
// Valident : les rôles référent·e et salarié·e, plus toute adresse du domaine de l'association
// (réglage « domaine_validation »). L'adresse est prouvée par le code reçu à la création du compte.
function estReferent(b) { return aRoleReferent(b) || estDuDomaine(b.email); }

let DOMAINES = null;
function domainesValidation() {
  if (DOMAINES) return DOMAINES;
  const ligne = lire('reglages').find(function (x) { return S(x.cle) === 'domaine_validation'; });
  const brut = ligne ? S(ligne.valeur) : DOMAINE_PAR_DEFAUT;   // ligne absente : défaut ; valeur vide : désactivé
  DOMAINES = brut.toLowerCase().split(/[\s,;]+/).map(function (d) { return d.replace(/^@/, ''); })
    .filter(function (d) { return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d); });
  return DOMAINES;
}
function estDuDomaine(email) {
  const e = S(email).toLowerCase(), i = e.lastIndexOf('@');
  return i > 0 && domainesValidation().indexOf(e.slice(i + 1)) >= 0;
}

function courriel(x) {
  const e = S(x).toLowerCase();
  if (e.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw refus('Adresse e-mail invalide.');
  return e;
}
function pseudoValide(x, email) {
  const p = S(x).replace(/\s+/g, ' ');
  if (p.length < 2 || p.length > 24) throw refus('Le pseudo doit faire entre 2 et 24 caractères.');
  const pris = lire('benevoles').some(function (b) { return b.email !== email && S(b.pseudo).toLowerCase() === p.toLowerCase(); });
  if (pris) throw refus('Ce pseudo est déjà pris.');
  return p;
}
function antenneValide(x) {
  const a = S(x);
  if (!lire('antennes').some(function (y) { return S(y.antenne) === a; })) throw refus('Choisis ton antenne dans la liste.');
  return a;
}
function purgerSessions() {
  const sh = feuille('sessions'), auj = aujourdhui();
  lire('sessions').filter(function (s) { return S(s.expire) < auj; }).reverse()
    .forEach(function (s) { sh.deleteRow(s._ligne); });
}

/* ================= Photos ================= */

function dossier(cle) {
  return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('dossier_' + cle));
}
function idFichier(url) { return (S(url).match(/[-\w]{25,}/) || [])[0]; }
function deplacer(url, cle) {
  try { DriveApp.getFileById(idFichier(url)).moveTo(dossier(cle)); } catch (x) { console.warn('Photo non déplacée : ' + x); }
}
function jeter(url) {
  try { DriveApp.getFileById(idFichier(url)).setTrashed(true); } catch (x) { console.warn('Photo non supprimée : ' + x); }
}
function indexVignettes() {
  const index = {};
  lire('vignettes').forEach(function (v) { if (v.image) index[S(v.id)] = S(v.image); });
  return index;
}
function poserVignette(id, image) {
  const v = lire('vignettes').find(function (x) { return S(x.id) === id; });
  if (v) modifier('vignettes', v._ligne, { image: image });
  else if (image) ajouter('vignettes', { id: id, image: image });
}

/* ================= Lecture et écriture du Sheet ================= */

function classeur() { return SpreadsheetApp.getActiveSpreadsheet(); }
function feuille(k) {
  let sh = classeur().getSheetByName(NOMS[k]);
  if (!sh && ONGLETS_AJOUTES.indexOf(k) >= 0) {       // onglet arrivé après l'installation : il se crée tout seul
    try {
      sh = classeur().insertSheet(NOMS[k]);
      sh.getRange(1, 1, 1, COLONNES[k].length).setValues([COLONNES[k]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    } catch (x) { sh = classeur().getSheetByName(NOMS[k]); }
  }
  if (!sh) throw new Error('Onglet manquant : ' + NOMS[k] + '. Relance « installer ».');
  return sh;
}
function entetes(k) {
  if (!_entetes[k]) {
    const sh = feuille(k);
    const tete = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(S);
    while (tete.length && tete[tete.length - 1] === '') tete.pop();
    if (tete.length) COLONNES[k].forEach(function (c) {
      if (tete.indexOf(c) < 0) { tete.push(c); sh.getRange(1, tete.length).setValue(c).setFontWeight('bold'); }
    });
    _entetes[k] = tete;
  }
  return _entetes[k];
}
function lire(k) {
  const valeurs = feuille(k).getDataRange().getValues();
  const tete = (valeurs[0] || []).map(S);
  const cols = COLONNES[k];
  const idx = cols.map(function (c) { return tete.indexOf(c); });
  const lignes = [];
  for (let i = 1; i < valeurs.length; i++) {
    const o = { _ligne: i + 1 };
    let vide = true;
    cols.forEach(function (c, j) {
      let v = idx[j] < 0 ? '' : propre(valeurs[i][idx[j]]);
      if (c === 'email') v = S(v).toLowerCase();
      if (v !== '') vide = false;
      o[c] = v;
    });
    if (!vide) lignes.push(o);
  }
  return lignes;
}
function ajouter(k, obj) {
  feuille(k).appendRow(entetes(k).map(function (c) { return Object.prototype.hasOwnProperty.call(obj, c) ? sur(obj[c]) : ''; }));
}
function modifier(k, ligne, obj) {
  const sh = feuille(k), tete = entetes(k);
  Object.keys(obj).forEach(function (c) {
    const i = tete.indexOf(c);
    if (i >= 0) sh.getRange(ligne, i + 1).setValue(sur(obj[c]));
  });
}
function verrou(f) {
  const l = LockService.getScriptLock();
  l.waitLock(25000);
  try { return f(); } finally { l.releaseLock(); }
}

/* ================= Petits outils ================= */

function S(x) { return x === null || x === undefined ? '' : String(x).trim(); }
function propre(x) {
  if (Object.prototype.toString.call(x) === '[object Date]') return jour(x);
  return typeof x === 'string' ? x.trim() : (x === null || x === undefined ? '' : x);
}
/** Empêche qu'un texte saisi sur le site soit lu comme une formule par le Sheet. */
function sur(v) { return (typeof v === 'string' && /^[=+\-@']/.test(v)) ? "'" + v : v; }
function estOui(v) { return /^(oui|o|true|vrai|1|x)$/i.test(S(v)); }
function liste(v) { return S(v).split(',').map(S).filter(Boolean); }
function fuseau() { return classeur().getSpreadsheetTimeZone() || FUSEAU; }
function jour(d) { return Utilities.formatDate(d, fuseau(), 'yyyy-MM-dd'); }
function aujourdhui() { return jour(new Date()); }
function hacher(texte) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texte, Utilities.Charset.UTF_8)
    .map(function (o) { return ((o + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

/* ================= Installation ================= */

/** Crée les onglets, le catalogue de départ et les dossiers Drive. Peut être relancée sans rien écraser. */
function installer() {
  _entetes = {};
  const ss = classeur();
  ss.setSpreadsheetTimeZone(FUSEAU);
  Object.keys(NOMS).forEach(function (k) {
    let sh = ss.getSheetByName(NOMS[k]);
    if (!sh) sh = ss.insertSheet(NOMS[k]);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, COLONNES[k].length).setValues([COLONNES[k]]).setFontWeight('bold');
      sh.setFrozenRows(1);
      const lignes = SEMIS[k];
      if (lignes && lignes.length) sh.getRange(2, 1, lignes.length, lignes[0].length).setValues(lignes);
    }
  });
  feuille('sessions').hideSheet();
  feuille('vignettes').hideSheet();
  listeDeroulante('benevoles', 'role', ROLES);
  listeDeroulante('benevoles', 'visible', ['oui', 'non']);
  listeDeroulante('hautsfaits', 'statut', [STATUT.attente, STATUT.valide, STATUT.preciser, STATUT.retire]);

  const moi = S(Session.getEffectiveUser().getEmail()).toLowerCase();
  if (moi && !lire('benevoles').some(function (b) { return b.email === moi; })) {
    ajouter('benevoles', {
      email: moi, pseudo: moi.split('@')[0].slice(0, 24), antenne: 'Île-de-France', role: ROLES[2],
      visible: 'non', favoris: '', inscrit_le: aujourdhui(), mot_de_passe: ''
    });
  }

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('dossier_racine')) {
    const parents = DriveApp.getFileById(ss.getId()).getParents();
    const racine = (parents.hasNext() ? parents.next() : DriveApp.getRootFolder()).createFolder('Hauts faits, photos');
    props.setProperty('dossier_racine', racine.getId());
    Object.keys(DOSSIERS).forEach(function (cle) {
      props.setProperty('dossier_' + cle, racine.createFolder(DOSSIERS[cle]).getId());
    });
  }
  return 'Installation terminée.';
}

function listeDeroulante(k, colonne, valeurs) {
  const i = entetes(k).indexOf(colonne);
  if (i < 0) return;
  const regle = SpreadsheetApp.newDataValidation().requireValueInList(valeurs, true).setAllowInvalid(true).build();
  feuille(k).getRange(2, i + 1, 2000, 1).setDataValidation(regle);
}

/* Contenu de départ, tiré du document « Actions bénévoles - répertoire ». Tout se modifie ensuite dans le Sheet. */
const SEMIS = {
  actions: [
    ["gateau", 1, "Rencontrer l'équipe (salariée, volontaire, bénévole) autour d'un gâteau, voire APPORTER un gâteau !", "https://www.concordia.fr/notre-association/nos-equipes/", "Trouver mon antenne"],
    ["reseaux", 1, "S'abonner à nos réseaux sociaux et repartager une publication", "https://www.instagram.com/concordiafrance", "Notre Instagram"],
    ["adherer", 1, "Adhérer à l'association", "https://www.concordia.fr/notre-association/adherer-a-concordia/", "Adhérer à Concordia"],
    ["amis", 1, "Parler de Concordia et de ses actions à 3 ami·es"],
    ["ca1", 1, "Rencontrer un·e membre du Conseil d'administration", "mailto:ca@concordia.fr", "Écrire au Conseil d'administration"],
    ["fdf1", 1, "Rencontrer un·e membre de la Formation de formateurices", "https://www.concordia.fr/delegation-regionale/formation-de-formateurices/", "La Formation de formateurices"],
    ["atelier1", 1, "Participer à un atelier Concordia"],
    ["vieasso", 1, "Organiser un événement de vie associative"],
    ["textes", 1, "Lire le texte d'orientation et le projet éducatif", "https://www.concordia.fr/notre-association/notre-projet/", "Les textes de l'association"],
    ["coupdemain", 1, "Aider l'équipe : ranger le garage, trier les couverts, démonter un chantier…", "https://www.concordia.fr/notre-association/nos-equipes/", "Trouver mon antenne"],
    ["noms", 1, "Trouver des noms aux projets chantiers"],
    ["drapeau", 1, "Créer le drapeau, la mascotte et l'hymne de l'asso"],
    ["espacepublic", 1, "Réaliser des actions visibles dans l'espace public : collages, dessins à la craie…"],
    ["bookcrossing", 1, "Organiser un bookcrossing pour créer une bibliothèque Concordia"],
    ["visiteville", 1, "Faire visiter la ville aux volontaires du Corps européen de solidarité nouvellement arrivé·es", "https://youth.europa.eu/go-abroad/volunteering/opportunities_en", "Les missions du Corps européen de solidarité"],
    ["temoinces", 1, "Témoigner lors des sessions de préparation au départ du Corps européen de solidarité (quand on y a déjà participé)", "https://youth.europa.eu/go-abroad/volunteering/opportunities_en", "Les missions du Corps européen de solidarité"],
    ["projetasso", 1, "Lire le projet associatif", "https://www.concordia.fr/wp-content/uploads/2022/05/PROJET-ASSOCIATIF-CONCORDIA.pdf", "Lire le projet associatif"],
    ["accueil", 2, "Accueillir les nouvelleux bénévoles", "https://www.concordia.fr/notre-association/nos-equipes/", "Trouver mon antenne"],
    ["valoriser", 2, "Valoriser les projets Concordia sur les réseaux sociaux, le site internet…"],
    ["adherer3", 2, "Faire adhérer 3 personnes à l'association", "https://www.concordia.fr/notre-association/adherer-a-concordia/", "Adhérer à Concordia"],
    ["ag", 2, "Venir et participer à l'Assemblée générale", "https://www.concordia.fr/notre-association/notre-projet/", "Les documents des assemblées générales"],
    ["visiteprojet", 2, "Visiter un projet (européen, chantier, participation des jeunes…)"],
    ["ca2", 2, "Assister ou participer à un Conseil d'administration", "https://www.concordia.fr/delegation-regionale/conseil-dadministration/", "Le Conseil d'administration"],
    ["fdf2", 2, "Assister ou participer à une session de la Formation de formateurices", "https://www.concordia.fr/delegation-regionale/formation-de-formateurices/", "La Formation de formateurices"],
    ["partager", 2, "Partager un sujet qui nous est cher ou qui nous touche (documentaire, série, livre, article…)"],
    ["atelier2", 2, "Organiser un atelier Concordia : ciné-débat, cleanwalk…"],
    ["don", 2, "Faire un don (en argent, en nature, en temps…)"],
    ["chiner", 2, "Chiner pour Concordia"],
    ["elu", 2, "Parler de Concordia à un·e élu·e de sa commune"],
    ["inspirer", 2, "Inspirer en témoignant de son parcours auprès de volontaires ou d'autres bénévoles"],
    ["representer", 2, "Représenter Concordia sur des évènements (forums…)"],
    ["tutorer", 2, "Tutorer un·e ou des volontaires"],
    ["instances", 2, "Participer à d'autres instances (par exemple les Groupes d'action nécessaires ou les Communautés d'intérêt de l'Alliance)", "https://www.concordia.fr/notre-association/nos-reseaux-a-linternational/", "Nos réseaux internationaux"],
    ["recurrent", 2, "Instaurer un évènement récurrent (café des langues)"],
    ["crepes", 2, "Organiser une vente de crêpes"],
    ["mentorfr", 2, "Être mentor pour l'apprentissage du français auprès d'un·e volontaire du Corps européen de solidarité", "https://youth.europa.eu/go-abroad/volunteering/opportunities_en", "Les missions du Corps européen de solidarité"],
    ["communauteces", 2, "Animer la communauté des volontaires du Corps européen de solidarité, parti·es en Europe ou de retour en France", "https://youth.europa.eu/go-abroad/volunteering/opportunities_en", "Les missions du Corps européen de solidarité"],
    ["pssm", 2, "Se former aux Premiers secours en santé mentale"],
    ["rmc", 2, "Participer à une Réunion multi-collèges"],
    ["creerto", 2, "Participer à la création du texte d'orientation", "https://www.concordia.fr/wp-content/uploads/2026/07/TO-2026-2029-avec-mise-en-forme.pdf", "Le texte d'orientation 2026-2029"],
    ["recruter", 3, "Développer des moyens pour trouver de nouvelleux bénévoles"],
    ["animer", 3, "Animer bénévolement un projet ou un chantier", "https://www.concordia.fr/sengager/devenir-animateur%c2%b7rice-de-chantier/", "Devenir animateur·rice de chantier"],
    ["mecenes", 3, "Chercher des mécènes ou des legs"],
    ["ag3", 3, "Aider à l'organisation de l'Assemblée générale"],
    ["workshop", 3, "Animer un workshop sur un projet ou un chantier"],
    ["ca3", 3, "Se présenter et s'engager au Conseil d'administration", "https://www.concordia.fr/delegation-regionale/conseil-dadministration/", "Le Conseil d'administration"],
    ["fdf3", 3, "S'engager à la Formation de formateurices et devenir formateurice", "https://www.concordia.fr/delegation-regionale/formation-de-formateurices/", "La Formation de formateurices"],
    ["reflexion", 3, "Ouvrir une réflexion sur un sujet qui nous tient à cœur et la concrétiser en projet (échange de jeunes, training course…)", "https://www.concordia.fr/sengager/echange-de-jeunes-erasmus/", "Les échanges de jeunes"],
    ["caritatif", 3, "Organiser un évènement « caritatif » d'ampleur (course de baignoires, Pimp ton caddie…)"],
    ["projet", 3, "Construire son projet pour s'engager (Corps européen de solidarité, Service Civique, chantier international)", "https://www.concordia.fr/sengager/", "Toutes les façons de s'engager"],
    ["municipales", 3, "Se présenter aux élections municipales"],
    ["plaidoyer", 3, "Écrire un plaidoyer ou porter une pétition"],
    ["assoscool", 3, "Bonus : fonder le coollectif « Les Assos Cool » pour alerter sur le fait que les assos… coulent"],
    ["calendriers", 3, "Faire du porte-à-porte pour vendre des calendriers Concordia"],
    ["concert", 3, "Organiser un concert"],
    ["santementale", 3, "Mettre en place des actions bénévoles pour sensibiliser à la santé mentale (en école, etc.)"],
    ["statuts", 3, "Proposer une réécriture des statuts"],
    [ACTION_REFERENT, 3, "Devenir bénévole référent·e et valider les hauts faits des autres"]
  ].map(function (a) { return [a[0], a[1], a[1], a[2], 'oui', a[3] || '', a[4] || '']; }),
  parcours: [
    ["Accueil", "gateau", "accueil", "recruter"],
    ["Adhésion et soutien", "adherer", "adherer3", "mecenes"],
    ["Assemblée générale et instances", "amis", "ag", "ag3", "rmc", "instances"],
    ["Conseil d'administration", "ca1", "ca2", "ca3"],
    ["Formation de formateurices", "fdf1", "fdf2", "fdf3"],
    ["Idées et débats", "atelier1", "partager", "reflexion"],
    ["Organisation d'événements", "vieasso", "atelier2", "caritatif"],
    ["Citoyenneté", "textes", "elu", "municipales"],
    ["Faire rayonner les projets", "reseaux", "valoriser", "animer"],
    ["Textes fondateurs", "projetasso", "creerto", "statuts"],
    ["Volontariat européen", "visiteville", "mentorfr", "projet", "temoinces", "communauteces", "tutorer"],
    ["Faire connaître Concordia", "noms", "representer", "plaidoyer", "drapeau", "espacepublic", "assoscool"],
    ["Vie de l'antenne", "coupdemain", "recurrent", ACTION_REFERENT, "bookcrossing"],
    ["Collecte de fonds", "don", "calendriers", "chiner", "crepes", "concert"],
    ["Sur le terrain", "visiteprojet", "workshop", "inspirer"],
    ["Santé mentale", "pssm", "santementale"]
  ].map(function (p) { while (p.length < 1 + ETAPES_MAX) p.push(''); return p; }),

  paliers: [[0, 'Nouvelle recrue'], [5, 'Coup de main'], [12, 'Bâtisseureuse'], [25, "Pilier de l'asso"], [45, 'Légende de Concordia']],
  antennes: [
    ['Île-de-France', 'Siège national'],
    ['Hauts-de-France', 'Nord-Ouest'], ['Bretagne', 'Nord-Ouest'], ['Centre-Val de Loire', 'Nord-Ouest'],
    ['Aquitaine', 'Sud-Ouest'], ['Midi-Pyrénées', 'Sud-Ouest'], ['Languedoc-Roussillon', 'Sud-Ouest'],
    ['Rhône-Alpes', 'Sud-Est'], ['PACA', 'Sud-Est'], ['Auvergne', 'Sud-Est']
  ],
  reglages: [
    ['niveau1', 'Facile & Fun'], ['niveau2', 'Intermédiaire & Challenges'], ['niveau3', 'Hardcore & Ultimate'],
    ['objectif_points', 300], ['objectif_titre', 'Objectif collectif de la saison'],
    ['inscription', 'ouverte'],
    ['domaine_validation', DOMAINE_PAR_DEFAUT]
  ]
};
