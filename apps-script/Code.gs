/**
 * La marelle de l'engagement (Concordia) : le serveur, dans Google Apps Script.
 * Les données vivent dans ce Google Sheet, les photos dans Google Drive.
 * Première fois : exécuter la fonction « installer », puis Déployer > Nouveau déploiement > Application Web.
 */

const FUSEAU = 'Europe/Paris';
const NOMS = {
  actions: 'Actions', parcours: 'Parcours', quetes: 'Quêtes', paliers: 'Paliers', recompenses: 'Récompenses',
  antennes: 'Antennes', chantiers: 'Chantiers', reglages: 'Réglages',
  benevoles: 'Bénévoles', hautsfaits: 'Hauts faits', bravos: 'Bravos', grilles: 'Bingo', trouvailles: 'Chantiers trouvés', evenements: 'Événements',
  vignettes: 'Vignettes', sessions: 'Sessions'
};
// Un parcours réunit jusqu'à 8 défis ; le site les regroupe par niveau.
const ETAPES_MAX = 8;
const ETAPES = [1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return 'etape' + n; });
const CASES = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return 'case' + n; });   // la grille de bingo : 3 × 3
const COLONNES = {
  actions: ['id', 'niveau', 'points', 'titre', 'actif', 'lien', 'texte_lien', 'debut', 'fin', 'binome', 'titre_en', 'texte_lien_en', 'rejouable'],
  parcours: ['nom'].concat(ETAPES, ['regle', 'nom_en']),
  quetes: ['nom', 'action', 'debut', 'fin', 'bonus', 'nom_en'],
  evenements: ['titre', 'date', 'antenne', 'lien', 'titre_en', 'rappel_envoye', 'message', 'message_en'],
  paliers: ['seuil', 'nom', 'nom_en'],
  recompenses: ['seuil', 'recompense', 'recompense_en'],
  antennes: ['antenne', 'delegation', 'lat', 'lon'],
  chantiers: ['id', 'antenne', 'nom', 'lieu', 'lat', 'lon', 'indice', 'autres_reponses', 'indice_en', 'anecdote', 'anecdote_en', 'photo', 'vague'],
  reglages: ['cle', 'valeur'],
  benevoles: ['email', 'pseudo', 'antenne', 'role', 'visible', 'favoris', 'inscrit_le', 'mot_de_passe', 'parrain', 'photo', 'rappels'],
  hautsfaits: ['id', 'date', 'email', 'pseudo', 'antenne', 'action', 'titre', 'points', 'statut', 'note', 'photo',
    'reutilisable', 'decide_par', 'decide_le', 'message', 'quete', 'lieu', 'avec', 'avec_statut'],
  bravos: ['photo', 'email', 'date'],
  grilles: ['nom', 'debut', 'fin'].concat(CASES, ['nom_en']),
  trouvailles: ['email', 'chantier', 'date', 'essais'],   // date vide : pas encore trouvé, on compte les essais
  vignettes: ['id', 'image'],
  sessions: ['jeton', 'email', 'expire']
};
const ROLES = ['bénévole', 'référent·e', 'salarié·e'];
const STATUT = { attente: 'en attente', valide: 'validé', preciser: 'à préciser', retire: 'retiré' };
const DOSSIERS = { attente: 'En attente', reutilisables: 'Validées, réutilisables', preuves: 'Validées, preuve seulement' };
const PREFIXE_IMAGE = 'data:image/jpeg;base64,';
const PORTRAIT_MAX = 30000;        // caractères : la photo de profil est une petite image, rangée dans le Sheet
const CLE_COLLECTIF = 'coll:9';      // la page collective, gardée deux minutes ; vidée dès qu'un haut fait ou un profil change
const CACHE_CONFIG = 600;           // secondes pendant lesquelles le catalogue reste en mémoire
const CHANTIERS_PAR_JOUR = 5;       // chantiers à deviner proposés chaque jour à chacun·e
const RAPPEL_JOURS = 7;             // un événement est rappelé par e-mail une semaine avant
const POIDS_MAX_PHOTO = 3500000;   // octets ; au-delà, on montre l'aperçu
const ACTION_REFERENT = 'referent';
const ONGLETS_AJOUTES = ['quetes', 'recompenses', 'chantiers', 'grilles', 'bravos', 'trouvailles', 'evenements'];   // créés tout seuls s'ils manquent
const BONUS_MAX = 20;
const DOMAINE_PAR_DEFAUT = 'concordia.fr';
const BINOME = { invite: 'invité', confirme: 'confirmé', decline: 'décliné' };
const ESSAIS_BINGO = 40;           // réponses proposées par personne et par quart d'heure

let _entetes = {};
let _lus = {};                     // onglets déjà lus pendant la demande en cours
let LANGUE = 'fr';                 // langue du site qui pose la demande : « fr » ou « en »

/* ================= Points d'entrée ================= */

function doGet() { return sortie({ ok: true, service: "La marelle de l'engagement" }); }

function doPost(e) {
  _entetes = {}; _lus = {}; DOMAINES = null; LANGUE = 'fr';
  let rep;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (req.lang === 'en') LANGUE = 'en';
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
  // Catalogue, et dans le même appel le carnet de la personne si elle est connectée : un seul aller-retour au démarrage.
  config: function (req) {
    const rep = { config: configRapide() };
    if (S(req && req.jeton)) {
      try { Object.assign(rep, etatDe(utilisateur(req)), { connecte: true }); }
      catch (x) { if (!(x && x.refus)) throw x; rep.connecte = false; }
    }
    return rep;
  },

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
    MailApp.sendEmail(LANGUE === 'en' ? {
      to: email, name: "La marelle de l'engagement (Concordia)",
      subject: code + " : your code for La marelle de l'engagement",
      body: 'Hello,\n\nYour sign-in code: ' + code + '\nIt is valid for 15 minutes.\n\n' +
        'If you did not ask for it, just ignore this message.\n\nThe Concordia team'
    } : {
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
        const parrain = S(req.parrain) ? parPseudo(req.parrain) : null;   // « Qui t'a fait découvrir le carnet ? »
        if (S(req.parrain) && !parrain) throw refus('Aucun carnet ne porte ce pseudo. Vérifie-le, ou laisse le champ vide.');
        ajouter('benevoles', {
          email: email, pseudo: pseudo, antenne: antenne, role: ROLES[0],
          visible: req.visible === false ? 'non' : 'oui', favoris: '', inscrit_le: aujourdhui(),
          mot_de_passe: empreinteMdp(mdp), parrain: parrain ? parrain.email : ''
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
    try { CacheService.getScriptCache().remove('ses:' + h); } catch (x) { /* sans gravité */ }
    verrou(function () {
      lire('sessions').filter(function (s) { return S(s.jeton) === h; }).reverse()
        .forEach(function (s) { supprimer('sessions', s._ligne); });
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
    const lieu = lire('antennes').some(function (x) { return S(x.antenne) === S(req.lieu); }) ? S(req.lieu) : '';
    const avec = S(req.avec) ? parPseudo(req.avec) : null;               // défi réalisé en binôme
    if (S(req.avec) && !avec) throw refus('Aucun carnet ne porte ce pseudo. Vérifie-le, ou laisse le champ vide.');
    if (avec && avec.email === b.email) throw refus('Un binôme, c\'est avec quelqu\'un d\'autre que toi.');
    const regle = regleBinome(a.binome);
    if (regle && !avec) throw refus('Ce défi se fait en binôme : indique le pseudo de la personne.');
    if (regle === 'autre' && S(avec.antenne) === S(b.antenne)) throw refus("Ce défi se fait avec quelqu'un d'une autre antenne que la tienne.");
    return verrou(function () {
      const deja = lire('hautsfaits').filter(function (h) {
        return h.email === b.email && S(h.action) === id && h.statut !== STATUT.retire;
      });
      const rejeu = regleRejouable(a.rejouable), dejaValide = deja.some(function (h) { return h.statut === STATUT.valide; });
      if (rejeu === 'mois') {                                            // une fois par mois
        const ceMois = aujourdhui().slice(0, 7);
        if (deja.some(function (h) { return h.statut === STATUT.valide && (S(h.decide_le) || S(h.date)).slice(0, 7) === ceMois; })) throw refus('Tu as déjà validé ce défi ce mois-ci. Reviens le mois prochain !');
      } else if (rejeu === 'saison') {                                   // une fois par saison, les points comptent chaque année
        const reg = {}; lire('reglages').forEach(function (x) { reg[S(x.cle)] = x.valeur; });
        const depuis = laSaison(reg.saison_debut).debut;
        if (deja.some(function (h) { return h.statut === STATUT.valide && (S(h.decide_le) || S(h.date)) >= depuis; })) throw refus('Tu as déjà validé ce défi cette saison. Rendez-vous à la prochaine !');
      } else if (rejeu) {                                                // une fois par antenne : il faut dire laquelle
        if (!lieu) throw refus('Indique dans quelle antenne tu as réalisé ce défi.');
        if (deja.some(function (h) { return h.statut === STATUT.valide && S(h.lieu) === lieu; })) throw refus('Tu as déjà validé ce défi dans cette antenne.');
      } else if (dejaValide) throw refus('Tu as déjà validé ce haut fait.');
      if (deja.some(function (h) { return h.statut === STATUT.attente; })) throw refus('Ta demande est déjà en attente.');
      const ancien = deja.find(function (h) { return h.statut === STATUT.preciser; });
      const jourJ = aujourdhui(), debut = dateDe(a.debut), fin = dateDe(a.fin);   // défi daté : une fête, un événement
      if (!ancien && debut && jourJ < debut) throw refus("Ce défi n'est pas encore ouvert.");
      if (!ancien && fin && jourJ > fin) throw refus('Ce défi est terminé pour cette saison.');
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
        statut: STATUT.attente, message: '', decide_par: '', decide_le: '', lieu: lieu,
        avec: avec ? avec.email : '',
        avec_statut: !avec ? '' : (ancien && ancien.avec === avec.email && S(ancien.avec_statut)) || BINOME.invite
      };
      if (ancien) modifier('hautsfaits', ancien._ligne, champs);
      else {
        const redite = rejeu === 'mois' && dejaValide;                    // rejoué : pour le badge, sans nouveaux points
        const quete = redite ? null : quetesActives().find(function (q) { return q.action === id; });   // bonus fixé le jour de la déclaration
        ajouter('hautsfaits', Object.assign({
          id: hid, email: b.email, pseudo: b.pseudo, antenne: b.antenne, action: id,
          titre: S(a.titre), points: redite ? 0 : (Number(a.points) || 0) + (quete ? quete.bonus : 0), quete: quete ? quete.nom : ''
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
      if ('rappels' in req) champs.rappels = req.rappels ? 'oui' : 'non';
      modifier('benevoles', b._ligne, champs);
      return etatDe(Object.assign(b, champs));
    });
  },

  // La fiche d'un·e autre bénévole : seulement si son profil est visible (ou si c'est le mien).
  profilDe: function (req) {
    const b = utilisateur(req);
    const x = parPseudo(req.pseudo);
    if (!x || (!estOui(x.visible) && x.email !== b.email)) throw refus("Ce profil n'est pas public.");
    const a = lire('antennes').find(function (y) { return S(y.antenne) === S(x.antenne); });
    const valides = lire('hautsfaits').filter(function (h) { return h.email === x.email && h.statut === STATUT.valide; })
      .sort(function (p, q) { return S(q.decide_le).localeCompare(S(p.decide_le)); });
    const lieux = [];
    valides.forEach(function (h) { if (S(h.lieu) && lieux.indexOf(S(h.lieu)) < 0) lieux.push(S(h.lieu)); });
    const partagees = valides.filter(function (h) { return estOui(h.reutilisable) && h.photo; }).slice(0, 9);
    const vig = vignettesDe(partagees.map(function (h) { return h.id; }));
    return {
      profil: {
        pseudo: S(x.pseudo), antenne: S(x.antenne), delegation: a ? S(a.delegation) : '', photo: portrait(x), inscritLe: S(x.inscrit_le),
        points: valides.reduce(function (n, h) { return n + (Number(h.points) || 0); }, 0), favoris: liste(x.favoris), lieux: lieux,
        faits: valides.slice(0, 60).map(function (h) { return { action: S(h.action), titre: S(h.titre), date: S(h.decide_le) || S(h.date), lieu: S(h.lieu) }; }),
        nombre: valides.length,
        photos: partagees.filter(function (h) { return vig[S(h.id)]; })
          .map(function (h) { return { id: S(h.id), action: S(h.action), titre: S(h.titre), image: vig[S(h.id)] }; }),
        chantiers: lire('trouvailles').filter(function (t) { return t.email === x.email && S(t.date); }).length
      }
    };
  },

  // Photo de profil : une petite image carrée, préparée par le site. Vide = on la retire.
  photoProfil: function (req) {
    const b = utilisateur(req);
    const image = S(req.image);
    if (image && (image.indexOf(PREFIXE_IMAGE) !== 0 || image.length > PORTRAIT_MAX)) throw refus('Photo trop lourde ou illisible.');
    return verrou(function () {
      modifier('benevoles', b._ligne, { photo: image });
      b.photo = image;
      return etatDe(b);
    });
  },

  // Un·e référent·e retire une photo de profil qui pose problème.
  retirerPortrait: function (req) {
    const b = utilisateur(req);
    exigerReferent(b);
    return verrou(function () {
      const cible = parPseudo(req.pseudo);
      if (!cible) throw refus('Aucun carnet ne porte ce pseudo.');
      modifier('benevoles', cible._ligne, { photo: '' });
      return {};
    });
  },

  vignette: function (req) {
    const b = utilisateur(req);
    const id = S(req.id);
    const h = lire('hautsfaits').find(function (x) { return S(x.id) === id; });
    if (!h) return { image: '' };
    exigerDroitPhoto(h, b);
    return { image: vignettesDe([id])[id] || '' };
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
      return { image: vignettesDe([id])[id] || '', reduite: true };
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
      if (!peutValider(b, h)) throw refus("Cette demande concerne une autre antenne : c'est à ses référent·es ou à l'équipe salariée de la valider.");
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

  // Binôme : la personne citée confirme (ou non) qu'elle était là.
  binome: function (req) {
    const b = utilisateur(req);
    const id = S(req.id);
    return verrou(function () {
      const h = lire('hautsfaits').find(function (x) {
        return S(x.id) === id && x.avec === b.email && x.avec_statut === BINOME.invite && x.statut !== STATUT.retire;
      });
      if (!h) throw refus("Cette invitation n'est plus d'actualité.");
      modifier('hautsfaits', h._ligne, { avec_statut: req.reponse === 'oui' ? BINOME.confirme : BINOME.decline });
      return etatDe(b);
    });
  },

  // Bravo : un par personne et par photo de la photothèque ; un second clic le retire.
  bravo: function (req) {
    const b = utilisateur(req);
    const id = S(req.id);
    return verrou(function () {
      const h = lire('hautsfaits').find(function (x) { return S(x.id) === id; });
      if (!h || h.statut !== STATUT.valide || !estOui(h.reutilisable) || !h.photo) throw refus("Cette photo n'est pas dans la photothèque.");
      if (h.email === b.email) throw refus("C'est ta photo : les bravos viennent des autres.");
      const tous = lire('bravos').filter(function (x) { return S(x.photo) === id; });
      const mien = tous.find(function (x) { return x.email === b.email; });
      if (mien) supprimer('bravos', mien._ligne);
      else ajouter('bravos', { photo: id, email: b.email, date: aujourdhui() });
      return { bravos: tous.length + (mien ? -1 : 1), moi: !mien };
    });
  },

  // Bingo des chantiers : la réponse se vérifie ici, elle n'est jamais envoyée au site avant d'être trouvée.
  deviner: function (req) {
    const b = utilisateur(req);
    const id = S(req.chantier), proposition = cleReponse(req.reponse);
    if (!proposition) throw refus('Écris ta réponse.');
    const cache = CacheService.getScriptCache();
    const n = Number(cache.get('bingo:' + b.email) || 0);
    if (n >= ESSAIS_BINGO) throw refus("Beaucoup d'essais d'un coup ! Reprends dans un quart d'heure.");
    cache.put('bingo:' + b.email, String(n + 1), 900);
    const c = lesChantiers().find(function (x) { return x.id === id; });
    if (!c) throw refus("Ce chantier n'est plus dans la grille.");
    const juste = c.reponses.indexOf(proposition) >= 0;
    return verrou(function () {
      const miennes = lire('trouvailles').filter(function (t) { return t.email === b.email; });
      const ligne = miennes.find(function (t) { return S(t.chantier) === id; });
      const trouves = {}; miennes.forEach(function (t) { if (S(t.date)) trouves[S(t.chantier)] = true; });
      if (!trouves[id] && chantiersDuJour(lesChantiers(), trouves).indexOf(id) < 0) throw refus("Ce chantier n'est pas dans ta sélection du jour. Reviens demain !");
      if (!juste) {                                                      // les indices arrivent au fil des essais
        if (ligne && S(ligne.date)) return { juste: false };
        const essais = (ligne ? Number(ligne.essais) || 0 : 0) + 1;
        if (ligne) modifier('trouvailles', ligne._ligne, { essais: essais });
        else ajouter('trouvailles', { email: b.email, chantier: id, date: '', essais: essais });
        return { juste: false, essais: essais, masque: masqueDe(c.nom, essais) };
      }
      if (!ligne) ajouter('trouvailles', { email: b.email, chantier: id, date: aujourdhui(), essais: 0 });
      else if (!S(ligne.date)) modifier('trouvailles', ligne._ligne, { date: aujourdhui() });
      return Object.assign({ juste: true }, jeuDe(b));   // seulement la partie du jeu : inutile de relire tout le carnet
    });
  },

  // « partie » : « chiffres » (compteurs, mur, antennes, bénévoles : la même réponse pour tout le monde, gardée deux
  // minutes en mémoire), « photos » (photothèque et photo du mois), ou rien pour tout recevoir d'un coup.
  collectif: function (req) {
    const b = utilisateur(req);
    const partie = S(req.partie), cache = CacheService.getScriptCache();
    if (partie === 'chiffres') {
      try { const garde = cache.get(CLE_COLLECTIF); if (garde) return { collectif: JSON.parse(garde) }; } catch (x) { /* on recalcule */ }
    }
    const cfg = laConfig();
    const ben = lire('benevoles');
    const parEmail = {};
    ben.forEach(function (x) { parEmail[x.email] = x; });
    const delegDe = {};
    const parDelegation = {};
    const parAntenne = {};
    cfg.antennes.forEach(function (a) { delegDe[a.antenne] = a.delegation; parDelegation[a.delegation] = 0; parAntenne[a.antenne] = 0; });
    const valides = lire('hautsfaits').filter(function (h) { return h.statut === STATUT.valide; });
    const pointsDe = {}, deSaison = {}, soutien = {};
    let total = 0, faits = 0;
    valides.forEach(function (h) {
      const p = Number(h.points) || 0;
      pointsDe[h.email] = (pointsDe[h.email] || 0) + p;          // points d'une personne : depuis toujours
      if (S(h.decide_le) < cfg.saison.debut) return;             // compteur collectif : il repart à chaque saison
      total += p; faits++; deSaison[h.email] = true;
      const chez = S(h.antenne), d = delegDe[chez];
      if (d) { parDelegation[d] += p; parAntenne[chez] += p; }
      // Coup de main : un défi réalisé dans une autre antenne, ou en binôme avec quelqu'un d'une autre antenne, compte aussi pour elle.
      const duo = h.avec_statut === BINOME.confirme && parEmail[h.avec] ? S(parEmail[h.avec].antenne) : '';
      [S(h.lieu), duo].filter(function (x, i, t) { return x && x !== chez && delegDe[x] && t.indexOf(x) === i; })
        .forEach(function (x) { soutien[x] = (soutien[x] || 0) + p; });
    });
    const bravos = {}, lesMiens = {};
    lire('bravos').forEach(function (x) {
      bravos[S(x.photo)] = (bravos[S(x.photo)] || 0) + 1;
      if (x.email === b.email) lesMiens[S(x.photo)] = true;
    });
    const enPhoto = function (h) {
      return {
        id: S(h.id), pseudo: S((parEmail[h.email] || h).pseudo), date: S(h.decide_le) || S(h.date),
        action: S(h.action), titre: S(h.titre), image: vig[S(h.id)],
        bravos: bravos[S(h.id)] || 0, moi: !!lesMiens[S(h.id)], mienne: h.email === b.email
      };
    };
    // Photo du mois : la plus applaudie parmi celles validées ce mois-ci, et la lauréate du mois dernier.
    const laur = laureats(valides, bravos), ceMois = aujourdhui().slice(0, 7), avant = moisPrecedent(ceMois);
    const recentes = partie === 'chiffres' ? [] : valides.filter(function (h) { return estOui(h.reutilisable) && h.photo; })
      .sort(function (x, y) { return S(y.decide_le).localeCompare(S(x.decide_le)); }).slice(0, 36);
    let vig = {};
    if (partie !== 'chiffres') vig = vignettesDe(recentes.concat([laur[ceMois], laur[avant]].filter(Boolean)).map(function (h) { return h.id; }));
    const galerie = recentes.filter(function (h) { return vig[S(h.id)]; }).slice(0, 30).map(enPhoto);
    if (partie === 'photos') {
      const led = function (mois) { const h = laur[mois]; return h && vig[S(h.id)] ? Object.assign(enPhoto(h), { mois: mois }) : null; };
      return { photos: { galerie: galerie, photoDuMois: { courant: led(ceMois), precedent: led(avant) } } };
    }
    const enLaureate = function (mois) {
      const h = laur[mois];
      return h && vig[S(h.id)] ? Object.assign(enPhoto(h), { mois: mois }) : null;
    };
    // Fil d'actualité : les dernières validations ; le pseudo n'apparaît que si le profil est visible.
    const fil = valides.map(function (h, i) { return { h: h, i: i }; })
      .sort(function (x, y) { return S(y.h.decide_le).localeCompare(S(x.h.decide_le)) || y.i - x.i; }).slice(0, 10)
      .map(function (x) {
        const h = x.h, qui = parEmail[h.email];
        const duo = h.avec_statut === BINOME.confirme ? parEmail[h.avec] : null;
        return {
          pseudo: qui && estOui(qui.visible) ? S(qui.pseudo) : '', antenne: S(h.antenne), action: S(h.action),
          titre: S(h.titre), date: S(h.decide_le) || S(h.date), quete: S(h.quete),
          avec: duo && estOui(duo.visible) ? S(duo.pseudo) : ''
        };
      });
    const visibles = ben.filter(function (x) { return estOui(x.visible) && pointsDe[x.email]; })
      .map(function (x) { return { pseudo: S(x.pseudo), antenne: S(x.antenne), points: pointsDe[x.email], favoris: liste(x.favoris), photo: portrait(x) }; })
      .sort(function (x, y) { return x.pseudo.localeCompare(y.pseudo); });
    const rep = {
      collectif: {
        points: total, hautsFaits: faits, actifs: Object.keys(deSaison).length,
        delegations: Object.keys(parDelegation).map(function (d) {
          return {
            nom: d, points: parDelegation[d],
            antennes: cfg.antennes.filter(function (a) { return a.delegation === d; }).map(function (a) { return a.antenne; })
          };
        }),
        // Part du mur de chaque antenne : ses points de la saison, et ceux apportés par les coups de main des autres.
        antennes: cfg.antennes.map(function (a) {
          return { nom: a.antenne, delegation: a.delegation, points: parAntenne[a.antenne], soutien: soutien[a.antenne] || 0 };
        }),
        galerie: galerie, photoDuMois: partie === 'chiffres' ? {} : { courant: enLaureate(ceMois), precedent: enLaureate(avant) },
        fil: fil, benevoles: visibles
      }
    };
    if (partie === 'chiffres') { try { cache.put(CLE_COLLECTIF, JSON.stringify(rep.collectif), 120); } catch (x) { /* trop gros : tant pis */ } }
    return rep;
  }
};

/* ================= Règles et calculs ================= */

// Le catalogue change rarement : on le garde quelques minutes en mémoire pour ne pas relire dix onglets à chaque visite.
// Une modification du Sheet apparaît donc sur le site au bout de dix minutes au plus.
function configRapide() {
  const cache = CacheService.getScriptCache(), cle = 'cfg:8:' + LANGUE;
  try { const garde = cache.get(cle); if (garde) return JSON.parse(garde); } catch (x) { /* cache illisible : on relit le Sheet */ }
  const cfg = laConfig();
  try { cache.put(cle, JSON.stringify(cfg), CACHE_CONFIG); } catch (x) { /* trop gros pour le cache : tant pis */ }
  return cfg;
}
function laConfig() {
  const en = LANGUE === 'en';
  const tr = function (o, c) { return (en && S(o[c + '_en'])) || S(o[c]); };      // colonne « …_en » si elle est remplie
  const r = {};
  lire('reglages').forEach(function (x) { r[S(x.cle)] = x.valeur; });
  const reg = function (c, fr, anglais) { return (en && (S(r[c + '_en']) || (!S(r[c]) && anglais))) || S(r[c]) || fr || ''; };
  const jourJ = aujourdhui();
  const recompenses = lire('recompenses').map(function (x) { return { seuil: Math.round(Number(x.seuil) || 0), texte: tr(x, 'recompense') }; })
    .filter(function (x) { return x.seuil > 0 && x.texte; }).sort(function (x, y) { return x.seuil - y.seuil; });
  const coord = function (v, min, max) { const n = Number(v); return S(v) !== '' && n >= min && n <= max ? n : null; };
  return {
    actions: lire('actions').filter(function (a) { return S(a.id) && estOui(a.actif); }).map(function (a) {
      const lien = lienSur(a.lien), debut = dateDe(a.debut), fin = dateDe(a.fin);
      return {
        id: S(a.id), niveau: Number(a.niveau) || 1, points: Number(a.points) || 0, titre: tr(a, 'titre'),
        lien: lien, lienTexte: lien ? tr(a, 'texte_lien').slice(0, 80) : '',
        debut: debut, fin: fin, etat: debut && jourJ < debut ? 'avant' : fin && jourJ > fin ? 'apres' : '',
        binome: regleBinome(a.binome), rejouable: regleRejouable(a.rejouable)
      };
    }),
    evenements: evenementsAVenir().map(function (e) { return { titre: en ? e.titreEn || e.titre : e.titre, date: e.date, antenne: e.antenne, lien: e.lien, message: en ? e.messageEn || e.message : e.message }; }),
    quetes: quetesActives().map(function (q) { return { nom: en ? q.nomEn || q.nom : q.nom, action: q.action, debut: q.debut, fin: q.fin, bonus: q.bonus }; }),
    parcours: lire('parcours').filter(function (p) { return S(p.nom); }).map(function (p) {
      return {
        nom: tr(p, 'nom'), etapes: ETAPES.map(function (c) { return S(p[c]); }).filter(Boolean),
        regle: /^tou/i.test(S(p.regle)) ? 'tous' : 'niveau'      // « tous » : il faut valider chaque défi du parcours
      };
    }),
    paliers: lire('paliers').map(function (p) { return { seuil: Number(p.seuil) || 0, nom: tr(p, 'nom') }; })
      .sort(function (x, y) { return x.seuil - y.seuil; }),
    antennes: lire('antennes').filter(function (a) { return S(a.antenne); }).map(function (a) {
      return { antenne: S(a.antenne), delegation: S(a.delegation), lat: coord(a.lat, -90, 90), lon: coord(a.lon, -180, 180) };
    }),
    niveaux: {
      1: reg('niveau1', 'Facile & Fun', 'Easy & Fun'), 2: reg('niveau2', 'Intermédiaire & Challenges', 'Intermediate & Challenges'),
      3: reg('niveau3', 'Hardcore & Ultimate', 'Hardcore & Ultimate')
    },
    // Le mur : l'objectif collectif est le dernier palier de récompense (à défaut, le réglage « objectif_points »).
    objectif: {
      points: recompenses.length ? recompenses[recompenses.length - 1].seuil : Number(r.objectif_points) || 0,
      titre: reg('objectif_titre')
    },
    mur: { titre: reg('mur_titre', 'Le mur qui nous sépare de la paix', 'The wall between us and peace'), mot: reg('mur_mot', 'Paix', 'Peace').slice(0, 12),
      // Photo révélée derrière le mur : un fichier du site (« mur.jpg ») ou une adresse https ; cadre = gauche, haut, largeur, hauteur en %.
      photo: /^(https:\/\/[^\s<>"']+|[\w.-]+\.(jpe?g|png|webp))$/i.test(reg('mur_photo', '', '')) ? reg('mur_photo', '', '') : '',
      cadre: reg('mur_photo_cadre', '', '').split(/[\s;,]+/).filter(Boolean).map(Number).filter(function (n) { return n >= 0 && n <= 100; }).slice(0, 4) },
    recompenses: recompenses,
    saison: laSaison(r.saison_debut),
    chantiers: lesChantiers().map(function (c) {
      return { id: c.id, antenne: c.antenne, lat: c.lat, lon: c.lon, indice: en ? c.indiceEn || c.indice : c.indice };
    }),
    // Bingo de saison : la grille en cours, sinon la prochaine.
    grille: lire('grilles').map(function (g) {
      const debut = dateDe(g.debut);
      return { nom: tr(g, 'nom') || 'Bingo', debut: debut, fin: dateDe(g.fin), aVenir: !!debut && debut > jourJ, cases: CASES.map(function (c) { return S(g[c]); }) };
    }).filter(function (g) { return g.cases.every(Boolean) && (!g.fin || g.fin >= jourJ); })
      .sort(function (x, y) { return x.debut.localeCompare(y.debut); })[0] || null,
    inscription: S(r.inscription) || 'ouverte'
  };
}

// Ma partie du jeu des chantiers : trouvés, indices acquis, sélection du jour, compteur collectif.
function jeuDe(b) {
  const trouves = {}, pistes = {};
  const chantiers = lesChantiers();
  // Compteur collectif du jeu : chantiers trouvés par tout le monde, et personnes ayant complété la grille d'une antenne.
  const jeu = { trouves: 0, complets: {} }, parAntenne = {}, parPersonne = {};
  chantiers.forEach(function (c) { parAntenne[c.antenne] = (parAntenne[c.antenne] || 0) + 1; });
  if (chantiers.length) lire('trouvailles').forEach(function (t) {
    const c = chantiers.find(function (x) { return x.id === S(t.chantier); });
    if (!c) return;
    if (S(t.date)) {
      jeu.trouves++;
      const k = t.email + '|' + c.antenne; parPersonne[k] = (parPersonne[k] || 0) + 1;
      if (parPersonne[k] === parAntenne[c.antenne]) jeu.complets[c.antenne] = (jeu.complets[c.antenne] || 0) + 1;
    }
    if (t.email !== b.email) return;
    if (S(t.date)) trouves[c.id] = { nom: c.nom, lieu: c.lieu, anecdote: LANGUE === 'en' ? c.anecdoteEn || c.anecdote : c.anecdote, photo: c.photo };
    else pistes[c.id] = { essais: Number(t.essais) || 0, masque: masqueDe(c.nom, Number(t.essais) || 0) };
  });
  const duJour = chantiersDuJour(chantiers, trouves);
  // Pour que le site réponde tout de suite : l'empreinte des bonnes réponses (jamais les réponses elles-mêmes)
  // et les deux indices des chantiers du jour. Le serveur reste seul à enregistrer ce qui est trouvé.
  const enigmes = {};
  chantiers.forEach(function (c) {
    if (duJour.indexOf(c.id) < 0) return;
    enigmes[c.id] = { cles: c.reponses.map(function (r) { return hacher('enigme|' + c.id + '|' + r); }), masques: [masqueDe(c.nom, 1), masqueDe(c.nom, 2)] };
  });
  return { trouves: trouves, pistes: pistes, duJour: duJour, jeu: jeu, enigmes: enigmes };
}

function etatDe(b) {
  const miens = {}, invitations = [];
  const parEmail = {};
  const ben = lire('benevoles');
  ben.forEach(function (x) { parEmail[x.email] = x; });
  const pseudoDe = function (email) { return parEmail[email] ? S(parEmail[email].pseudo) : ''; };
  const tous = lire('hautsfaits');
  const regS = {}; lire('reglages').forEach(function (x) { regS[S(x.cle)] = x.valeur; });
  const coupure = laSaison(regS.saison_debut).debut.slice(5);   // « 09-01 » : jour où la saison change
  const aValide = {};                                    // personnes ayant au moins un haut fait validé
  let points = 0, enAttente = 0, binomes = 0;
  tous.forEach(function (h) {
    if (h.statut === STATUT.valide) aValide[h.email] = true;
    if (h.statut === STATUT.attente && h.email !== b.email && peutValider(b, h)) enAttente++;
    if (h.avec === b.email && h.statut !== STATUT.retire) {
      if (h.avec_statut === BINOME.invite) {
        invitations.push({ id: S(h.id), pseudo: pseudoDe(h.email) || S(h.pseudo), action: S(h.action), titre: S(h.titre), date: S(h.date) });
      } else if (h.avec_statut === BINOME.confirme && h.statut === STATUT.valide) binomes++;
    }
    if (h.email !== b.email || h.statut === STATUT.retire) return;
    if (h.statut === STATUT.valide) {
      points += Number(h.points) || 0;
      if (h.avec_statut === BINOME.confirme) binomes++;
    }
    // Défi rejouable : plusieurs lignes pour un même défi. La demande en cours passe devant, sinon la dernière validée.
    const cle = S(h.action), avant = miens[cle], valide = h.statut === STATUT.valide;
    const fois = (avant ? avant.fois : 0) + (valide ? 1 : 0), lieux = avant ? avant.lieux : [], editions = avant ? avant.editions : [];
    if (valide) { const d = S(h.decide_le) || S(h.date), an = Number(d.slice(0, 4)) + (d.slice(5) >= coupure ? 1 : 0);   // édition = année où finit la saison
      if (an && editions.indexOf(an) < 0) editions.push(an); }
    if (valide && S(h.lieu) && lieux.indexOf(S(h.lieu)) < 0) lieux.push(S(h.lieu));
    if (avant && avant.statut !== STATUT.valide && valide) { avant.fois = fois; avant.lieux = lieux; avant.editions = editions; return; }
    miens[cle] = {
      fois: fois, lieux: lieux, editions: editions,
      id: S(h.id), statut: h.statut, date: S(h.statut === STATUT.valide ? (h.decide_le || h.date) : h.date),
      fait: S(h.date), quete: S(h.quete), lieu: S(h.lieu), avec: h.avec ? pseudoDe(h.avec) : '', avecStatut: S(h.avec_statut),
      note: S(h.note), message: S(h.message), photo: !!h.photo, reutilisable: estOui(h.reutilisable), points: Number(h.points) || 0
    };
  });
  const a = lire('antennes').find(function (x) { return S(x.antenne) === S(b.antenne); });
  // Photo du mois : les mois déjà terminés où ma photo a été la plus applaudie.
  const laur = laureats(tous.filter(function (h) { return h.statut === STATUT.valide; }), null), ceMois = aujourdhui().slice(0, 7);
  const photosDuMois = Object.keys(laur).filter(function (m) { return m < ceMois && laur[m].email === b.email; }).length;
  // Photos du mois que je n'ai pas encore applaudies (pour le petit rappel de vote).
  const mesBravos = {}; lire('bravos').forEach(function (x) { if (x.email === b.email) mesBravos[S(x.photo)] = true; });
  const aApplaudir = tous.filter(function (h) {
    return h.statut === STATUT.valide && h.email !== b.email && estOui(h.reutilisable) && h.photo && S(h.decide_le).slice(0, 7) === ceMois && !mesBravos[S(h.id)];
  }).length;
  const partie = jeuDe(b), trouves = partie.trouves, pistes = partie.pistes, duJour = partie.duJour, jeu = partie.jeu; const enigmes = partie.enigmes;
  return {
    moi: {
      pseudo: S(b.pseudo), antenne: S(b.antenne), delegation: a ? S(a.delegation) : '',
      role: estSalarie(b) ? 'salarie' : estReferent(b) ? 'referent' : 'benevole',
      visible: estOui(b.visible), favoris: liste(b.favoris), inscritLe: S(b.inscrit_le),
      photo: portrait(b), rappels: estOui(b.rappels), national: estSalarie(b)
    },
    miens: miens, points: points, aValider: estReferent(b) ? enAttente : 0,
    invitations: invitations, binomes: binomes, photosDuMois: photosDuMois, aApplaudir: aApplaudir, trouves: trouves, pistes: pistes, duJour: duJour, jeu: jeu, enigmes: enigmes,
    // Parrainage : compte dès le premier haut fait validé de la personne accueillie.
    filleuls: ben.filter(function (x) { return x.parrain === b.email && aValide[x.email]; }).length,
    parraine: !!(S(b.parrain) && aValide[b.email])
  };
}

function laFile(b) {
  const parEmail = {};
  lire('benevoles').forEach(function (x) { parEmail[x.email] = x; });
  const attente = lire('hautsfaits').filter(function (h) { return h.statut === STATUT.attente && peutValider(b, h); });
  const vig = vignettesDe(attente.filter(function (h) { return h.photo; }).map(function (h) { return h.id; }));
  return attente.map(function (h) {
    return {
      id: S(h.id), date: S(h.date), pseudo: S((parEmail[h.email] || h).pseudo), antenne: S(h.antenne),
      action: S(h.action), titre: S(h.titre), points: Number(h.points) || 0, note: S(h.note), lieu: S(h.lieu),
      avec: h.avec ? S((parEmail[h.avec] || {}).pseudo) : '', avecStatut: S(h.avec_statut),
      reutilisable: estOui(h.reutilisable), aPhoto: !!h.photo, image: vig[S(h.id)] || '',
      lien: estSalarie(b) ? S(h.photo) : '', mien: h.email === b.email,
      reserve: S(h.action) === ACTION_REFERENT && !estSalarie(b)
    };
  });
}

function utilisateur(req) {
  const jeton = S(req.jeton);
  if (jeton.length < 30) throw refus('Connecte-toi pour continuer.', 'session');
  const h = hacher(jeton), cache = CacheService.getScriptCache();
  let email = '';
  try { email = S(cache.get('ses:' + h)); } catch (x) { email = ''; }     // session déjà vérifiée il y a peu : on ne relit pas l'onglet
  if (!email) {
    const s = lire('sessions').find(function (x) { return S(x.jeton) === h; });
    if (!s || S(s.expire) < aujourdhui()) throw refus('Ta session a expiré. Reconnecte-toi.', 'session');
    email = s.email;
    try { cache.put('ses:' + h, email, CACHE_CONFIG); } catch (x) { /* sans gravité */ }
  }
  const b = lire('benevoles').find(function (x) { return x.email === email; });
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
      nom: S(q.nom).slice(0, 60) || 'Quête du mois', nomEn: S(q.nom_en).slice(0, 60), action: S(q.action), debut: dateDe(q.debut), fin: dateDe(q.fin),
      bonus: Math.max(0, Math.min(BONUS_MAX, Math.round(Number(q.bonus) || 0)))
    };
  }).filter(function (q) {
    return actifs[q.action] && (!q.debut || q.debut <= jourJ) && (!q.fin || q.fin >= jourJ);
  });
}
// Onglet « Événements » : ce qui arrive dans les trois mois. Antenne vide = événement national.
function evenementsAVenir() {
  const jourJ = aujourdhui(), limite = jour(new Date(Date.now() + 92 * 86400000));
  return lire('evenements').map(function (e) {
    return { titre: S(e.titre).slice(0, 120), titreEn: S(e.titre_en).slice(0, 120), date: dateDe(e.date), antenne: S(e.antenne), lien: lienSur(e.lien), envoye: S(e.rappel_envoye), _ligne: e._ligne,
      message: S(e.message).slice(0, 500), messageEn: S(e.message_en).slice(0, 500) };
  }).filter(function (e) { return e.titre && e.date >= jourJ && e.date <= limite; })
    .sort(function (x, y) { return x.date.localeCompare(y.date); });
}

/* Rappels par e-mail. À lancer une fois à la main : « activerRappels » pose un déclencheur quotidien.
   Chaque matin, « envoyerRappels » écrit aux personnes qui ont coché « rappels » : celles de l'antenne concernée,
   ou tout le monde pour un événement national. Un événement n'est rappelé qu'une fois. */
function activerRappels() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'envoyerRappels') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('envoyerRappels').timeBased().everyDays(1).atHour(9).create();
}
function envoyerRappels() {
  _lus = {}; oublierOnglet('evenements');   // on écrit dans cet onglet : on le relit pour de bon, numéros de ligne compris
  const dans = jour(new Date(Date.now() + RAPPEL_JOURS * 86400000));
  const aRappeler = evenementsAVenir().filter(function (e) { return !e.envoye && e.date <= dans; });
  if (!aRappeler.length) return 0;
  const inscrits = lire('benevoles').filter(function (x) { return estOui(x.rappels) && S(x.email); });
  let envoyes = 0;
  aRappeler.forEach(function (e) {
    const pour = inscrits.filter(function (x) { return !e.antenne || S(x.antenne) === e.antenne; });
    if (MailApp.getRemainingDailyQuota() < pour.length + 20) return;     // on garde de la marge pour les codes de connexion ; on réessaiera demain
    const quand = Utilities.formatDate(new Date(e.date + 'T12:00:00'), FUSEAU, 'dd/MM/yyyy');
    pour.forEach(function (x) {
      MailApp.sendEmail({
        to: S(x.email), name: "La marelle de l'engagement (Concordia)",
        subject: 'Bientôt : ' + e.titre + ' (' + quand + ')',
        body: 'Bonjour ' + S(x.pseudo) + ',\n\n' + e.titre + ', c\'est le ' + quand + (e.antenne ? ", dans l'antenne " + e.antenne : '') + '.\n' +
          (e.message ? '\n' + e.message + '\n\n' : '') +
          (e.lien ? 'En savoir plus : ' + e.lien + '\n' : '') +
          "\nPense à ton carnet : c'est peut-être l'occasion de valider un défi !\n\n" +
          'Pour ne plus recevoir ces rappels, décoche la case dans « Mes réglages », sur ton profil.\n\nL\'équipe Concordia'
      });
      envoyes++;
    });
    modifier('evenements', e._ligne, { rappel_envoye: aujourdhui() });
  });
  return envoyes;
}

// Date d'une cellule : une vraie date du Sheet, « 2026-12-31 » ou « 31/12/2026 ».
function dateDe(v) {
  v = S(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/);
  return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
}
// Lauréates de la photo du mois : par mois de validation, la photo réutilisable la plus applaudie (la plus ancienne en cas d'égalité).
function laureats(valides, bravos) {
  if (!bravos) { bravos = {}; lire('bravos').forEach(function (x) { bravos[S(x.photo)] = (bravos[S(x.photo)] || 0) + 1; }); }
  const parMois = {};
  valides.forEach(function (h) {
    const n = bravos[S(h.id)] || 0, mois = S(h.decide_le).slice(0, 7);
    if (!n || !h.photo || !estOui(h.reutilisable) || !/^\d{4}-\d{2}$/.test(mois)) return;
    const tenant = parMois[mois];
    if (!tenant || n > tenant.n || (n === tenant.n && S(h.decide_le) < S(tenant.h.decide_le))) parMois[mois] = { h: h, n: n };
  });
  Object.keys(parMois).forEach(function (m) { parMois[m] = parMois[m].h; });
  return parMois;
}
// Saison : du 1er septembre au 31 août, ou à partir de la date du réglage « saison_debut ».
function laSaison(reglage) {
  const jourJ = aujourdhui(), an = Number(jourJ.slice(0, 4));
  let debut = dateDe(reglage);
  if (!debut || debut > jourJ) debut = (jourJ.slice(5) >= '09-01' ? an : an - 1) + '-09-01';
  const a = Number(debut.slice(0, 4)), chevauche = debut.slice(5) > '01-01';
  return { debut: debut, nom: chevauche ? a + '-' + (a + 1) : String(a) };
}
// Colonne « binome » d'un défi : vide, « oui » (à deux) ou « autre antenne » (avec quelqu'un d'une autre antenne).
// Colonne « rejouable » d'un défi : vide, « antenne » (une fois dans chaque antenne) ou « mois » (une fois par mois,
// les points ne comptent que la première fois : c'est la persévérance qui est récompensée, par un badge)
// ou « saison » (les grands rendez-vous : une fois par saison, et chaque année de participation compte).
function regleRejouable(v) { return /antenne/i.test(S(v)) ? 'antenne' : /mois/i.test(S(v)) ? 'mois' : /saison|an/i.test(S(v)) ? 'saison' : ''; }
function regleBinome(v) { return /autre/i.test(S(v)) ? 'autre' : estOui(v) ? 'oui' : ''; }
function moisPrecedent(m) {
  const p = m.split('-').map(Number);
  return p[1] === 1 ? (p[0] - 1) + '-12' : p[0] + '-' + ('0' + (p[1] - 1)).slice(-2);
}
// Chantiers du bingo. Le site ne reçoit qu'un indice, une position arrondie et le nom masqué (« S•••••-•••-••••• »).
// Sélection du jour : l'ordre des chantiers est remélangé chaque jour (le même pour tout le monde) ;
// chacun·e reçoit les premiers qu'il ou elle n'a pas encore trouvés. La colonne « vague » (1, 2, 3…) fait passer
// certains chantiers avant les autres : ceux de la vague 1 d'abord, puis la 2… ; sans numéro, en dernier.
function chantiersDuJour(chantiers, trouves) {
  const jourJ = aujourdhui();
  return chantiers.filter(function (c) { return !trouves[c.id]; })
    .map(function (c) { return { id: c.id, vague: c.vague, ordre: hacher(jourJ + '|' + c.id) }; })
    .sort(function (x, y) { return x.vague !== y.vague ? x.vague - y.vague : x.ordre < y.ordre ? -1 : 1; }).slice(0, CHANTIERS_PAR_JOUR).map(function (c) { return c.id; });
}
// Indices du jeu des chantiers : rien au départ (seul le département est affiché), le nombre de lettres après
// un essai raté, la première lettre à partir du deuxième essai raté (donc pour le troisième essai).
function masqueDe(nom, essais) {
  if (essais < 1) return '';
  return S(nom).split('').map(function (l, i) { return (i === 0 && essais >= 2) || /[\s\-'’.,()]/.test(l) ? l : '•'; }).join('');
}
function lesChantiers() {
  const nombre = function (v, pas) { return S(v) === '' || isNaN(Number(v)) ? null : Math.round(Number(v) / pas) * pas; };
  return lire('chantiers').filter(function (c) { return S(c.id) && S(c.antenne) && S(c.nom); }).map(function (c) {
    const nom = S(c.nom), lieu = S(c.lieu);
    return {
      id: S(c.id), antenne: S(c.antenne), nom: nom, lieu: lieu, indice: S(c.indice).slice(0, 200), indiceEn: S(c.indice_en).slice(0, 200),
      lat: nombre(c.lat, 0.5), lon: nombre(c.lon, 0.5),
      anecdote: S(c.anecdote).slice(0, 400), anecdoteEn: S(c.anecdote_en).slice(0, 400), photo: /^https:\/\//i.test(lienSur(c.photo)) ? lienSur(c.photo) : '',
      vague: Number(c.vague) > 0 ? Number(c.vague) : 9999,
      reponses: [nom, lieu].concat(S(c.autres_reponses).split(/[;\n]/)).map(cleReponse).filter(Boolean)
    };
  });
}
// Compare deux réponses sans tenir compte des accents, des majuscules, des tirets ni de « Saint »/« St ».
function cleReponse(v) {
  return S(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\bsainte?s?\b/g, 'st').replace(/\bste\b/g, 'st').replace(/[^a-z0-9]/g, '').slice(0, 80);
}
function parPseudo(pseudo) {
  const p = S(pseudo).replace(/\s+/g, ' ').toLowerCase();
  return lire('benevoles').find(function (x) { return S(x.pseudo).toLowerCase() === p; }) || null;
}
function exigerDroitPhoto(h, b) {
  const libre = h.statut === STATUT.valide && estOui(h.reutilisable);
  if (h.email !== b.email && !estReferent(b) && !libre) throw refus("Cette photo n'est pas partagée.");
}
// Portée : l'équipe salariée valide pour tout le monde ; les autres référent·es pour leur antenne
// (les demandes de ses bénévoles, et les défis réalisés chez elle).
function peutValider(b, h) { return estSalarie(b) || S(h.antenne) === S(b.antenne) || (S(h.lieu) && S(h.lieu) === S(b.antenne)); }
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
  const auj = aujourdhui();
  lire('sessions').filter(function (s) { return S(s.expire) < auj; }).reverse()
    .forEach(function (s) { supprimer('sessions', s._ligne); });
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
function portrait(b) { const p = S(b.photo); return p.indexOf(PREFIXE_IMAGE) === 0 ? p : ''; }
// Les aperçus demandés, sans relire tout l'onglet Vignettes (le plus lourd du Sheet) : chacun reste six heures en mémoire.
function vignettesDe(ids) {
  const index = {};
  ids = ids.map(S).filter(function (id, i, t) { return id && t.indexOf(id) === i; });
  if (!ids.length) return index;
  const cache = CacheService.getScriptCache();
  let garde = {};
  try { garde = cache.getAll(ids.map(function (id) { return 'vig:' + id; })) || {}; } catch (x) { garde = {}; }
  const manquants = ids.filter(function (id) {
    const v = garde['vig:' + id];
    if (v === undefined || v === null) return true;
    if (v !== '-') index[id] = v;
    return false;
  });
  if (manquants.length) {
    const tout = indexVignettes();
    manquants.forEach(function (id) {
      if (tout[id]) index[id] = tout[id];
      try { cache.put('vig:' + id, tout[id] || '-', 21600); } catch (x) { /* trop gros : on relira */ }
    });
  }
  return index;
}
function indexVignettes() {
  const index = {};
  lire('vignettes').forEach(function (v) { if (v.image) index[S(v.id)] = S(v.image); });
  return index;
}
function poserVignette(id, image) {
  try { CacheService.getScriptCache().remove('vig:' + id); } catch (x) { /* sans gravité */ }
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
      const lignes = SEMIS[k];
      if (lignes && lignes.length) sh.getRange(2, 1, lignes.length, lignes[0].length).setValues(lignes);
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
// Onglets qui changent rarement : gardés dix minutes en mémoire, pour ne lire dans le Sheet que ce qui bouge
// (bénévoles, hauts faits, bravos…). Une écriture faite par le site les rafraîchit aussitôt.
const ONGLETS_STABLES = ['actions', 'parcours', 'paliers', 'antennes', 'reglages', 'chantiers', 'recompenses', 'grilles', 'quetes', 'evenements'];
function cleOnglet(k) { return 'tab:8:' + k; }
function oublierOnglet(k) {
  if (k === 'hautsfaits' || k === 'benevoles') { try { CacheService.getScriptCache().remove(CLE_COLLECTIF); } catch (x) { /* sans gravité */ } }
  if (ONGLETS_STABLES.indexOf(k) >= 0) { try { CacheService.getScriptCache().remove(cleOnglet(k)); } catch (x) { /* sans gravité */ } } }
function lire(k) {
  if (_lus[k]) return _lus[k];
  const stable = ONGLETS_STABLES.indexOf(k) >= 0;
  if (stable) {
    try { const garde = CacheService.getScriptCache().get(cleOnglet(k)); if (garde) { _lus[k] = JSON.parse(garde); return _lus[k]; } } catch (x) { /* on relit le Sheet */ }
  }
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
  _lus[k] = lignes;
  if (stable) { try { CacheService.getScriptCache().put(cleOnglet(k), JSON.stringify(lignes), CACHE_CONFIG); } catch (x) { /* trop gros : tant pis */ } }
  return lignes;
}
function supprimer(k, ligne) { feuille(k).deleteRow(ligne); _lus[k] = null; oublierOnglet(k); }
function ajouter(k, obj) {
  _lus[k] = null; oublierOnglet(k);
  feuille(k).appendRow(entetes(k).map(function (c) { return Object.prototype.hasOwnProperty.call(obj, c) ? sur(obj[c]) : ''; }));
}
function modifier(k, ligne, obj) {
  _lus[k] = null; oublierOnglet(k);
  const sh = feuille(k), tete = entetes(k);
  Object.keys(obj).forEach(function (c) {
    const i = tete.indexOf(c);
    if (i >= 0) sh.getRange(ligne, i + 1).setValue(sur(obj[c]));
  });
}
function verrou(f) {
  const l = LockService.getScriptLock();
  l.waitLock(25000);
  _lus = {};                         // sous le verrou, on relit le Sheet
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
  _entetes = {}; _lus = {};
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

/* Version anglaise du contenu de départ (colonnes « …_en » du Sheet). */
const TITRES_EN = {
  gateau: "Meet the team (staff and volunteers) over a cake, or even BRING a cake!",
  reseaux: "Follow us on social media and reshare a post",
  adherer: "Become a member of the association",
  amis: "Tell 3 friends about Concordia and what it does",
  ca1: "Meet a member of the Board of Directors",
  fdf1: "Meet a member of the Training of Trainers team",
  atelier1: "Take part in a Concordia workshop",
  vieasso: "Organise a community-life event",
  textes: "Read the orientation text and the educational project",
  coupdemain: "Help the team: tidy the garage, sort the cutlery, pack up a workcamp…",
  noms: "Come up with names for workcamp projects",
  drapeau: "Create the association's flag, mascot and anthem",
  espacepublic: "Do something visible in public space: posters, chalk drawings…",
  bookcrossing: "Set up a bookcrossing to start a Concordia library",
  visiteville: "Show newly arrived European Solidarity Corps volunteers around town",
  temoinces: "Share your experience at European Solidarity Corps pre-departure sessions (if you have already taken part)",
  projetasso: "Read the association's project",
  voice: "Discover the Voice project",
  discovereu: "Discover the DiscoverEU programme",
  arrivee: "Help welcome the volunteers arriving on a workcamp",
  rencontreantenne: "Meet a volunteer from another branch",
  projetantennes: "Create a project with someone from another branch",
  halloween: "Come to the Halloween party",
  findannee: "Come to the end-of-year party",
  galette: "Share the galette des rois (the Epiphany cake)",
  accueil: "Welcome new volunteers",
  valoriser: "Showcase Concordia projects on social media, the website…",
  adherer3: "Get 3 people to join the association",
  ag: "Come and take part in the General Assembly",
  visiteprojet: "Visit a project (European, workcamp, youth participation…)",
  ca2: "Attend or take part in a Board of Directors meeting",
  fdf2: "Attend or take part in a Training of Trainers session",
  partager: "Share a topic that matters to you or moves you (documentary, series, book, article…)",
  atelier2: "Organise a Concordia workshop: film debate, clean-up walk…",
  don: "Make a donation (money, goods, time…)",
  chiner: "Go bargain-hunting for Concordia",
  elu: "Talk about Concordia to an elected official in your town",
  inspirer: "Inspire others by sharing your journey with volunteers",
  representer: "Represent Concordia at events (fairs, forums…)",
  tutorer: "Mentor one or more volunteers",
  instances: "Take part in other bodies (for example the Alliance's Necessary Action Groups or Communities of Interest)",
  recurrent: "Start a recurring event (a language café)",
  crepes: "Organise a crêpe sale",
  mentorfr: "Be a French-language mentor for a European Solidarity Corps volunteer",
  communauteces: "Run the community of European Solidarity Corps volunteers, abroad in Europe or back in France",
  pssm: "Get trained in Mental Health First Aid",
  rmc: "Take part in a Multi-College Meeting",
  creerto: "Take part in writing the orientation text",
  recruter: "Develop ways to find new volunteers",
  animer: "Lead a project or a workcamp as a volunteer",
  mecenes: "Look for sponsors or legacies",
  ag3: "Help organise the General Assembly",
  workshop: "Run a workshop on a project or a workcamp",
  ca3: "Stand for election and commit to the Board of Directors",
  fdf3: "Join the Training of Trainers and become a trainer",
  reflexion: "Open a discussion on a topic close to your heart and turn it into a project (youth exchange, training course…)",
  caritatif: "Organise a large-scale charity event (bathtub race, Pimp your trolley…)",
  projet: "Build your own project to get involved (European Solidarity Corps, Service Civique, international workcamp)",
  municipales: "Stand in the municipal elections",
  plaidoyer: "Write an advocacy paper or lead a petition",
  assoscool: "Bonus: found the « Les Assos Cool » collective to sound the alarm: associations are… sinking",
  calendriers: "Go door to door selling Concordia calendars",
  concert: "Organise a concert",
  santementale: "Set up volunteer actions to raise awareness of mental health (in schools, etc.)",
  statuts: "Propose a rewrite of the statutes",
  referent: "Become a lead volunteer and validate other people's achievements"
};
const LIENS_EN = {
  "Trouver mon antenne": "Find my branch", "Notre Instagram": "Our Instagram", "Adhérer à Concordia": "Join Concordia",
  "Écrire au Conseil d'administration": "Write to the Board of Directors", "La Formation de formateurices": "The Training of Trainers",
  "Les textes de l'association": "The association's texts (in French)",
  "Les missions du Corps européen de solidarité": "European Solidarity Corps opportunities",
  "Lire le projet associatif": "Read the association's project (in French)",
  "Les documents des assemblées générales": "General Assembly documents (in French)", "Le Conseil d'administration": "The Board of Directors",
  "Nos réseaux internationaux": "Our international networks", "Le texte d'orientation 2026-2029": "The 2026-2029 orientation text (in French)",
  "Devenir animateur·rice de chantier": "Become a workcamp leader", "Les échanges de jeunes": "Youth exchanges",
  "Toutes les façons de s'engager": "All the ways to get involved", "Le programme DiscoverEU": "The DiscoverEU programme"
};
const PARCOURS_EN = {
  "Accueil": "Welcome", "Adhésion et soutien": "Membership and support", "Assemblée générale et instances": "General Assembly and governing bodies",
  "Conseil d'administration": "Board of Directors", "Formation de formateurices": "Training of Trainers", "Idées et débats": "Ideas and debates",
  "Organisation d'événements": "Organising events", "Citoyenneté": "Citizenship", "Faire rayonner les projets": "Spreading the word about projects",
  "Textes fondateurs": "Founding texts", "Volontariat européen": "European volunteering", "Faire connaître Concordia": "Making Concordia known",
  "Vie de l'antenne": "Branch life", "Collecte de fonds": "Fundraising", "Sur le terrain": "In the field", "Santé mentale": "Mental health",
  "D'une fête à l'autre": "From one party to the next", "Entre antennes": "Between branches"
};
// Défis rejouables : « antenne » = une fois par antenne visitée (de quoi nourrir le tour de France).
// Par défaut tout se rejoue chaque mois, sauf les défis de saison datés et « devenir référent·e ».
// Les rendez-vous et engagements annuels (AG, adhésion, mandats…) comptent une fois par saison : AG 2027, puis AG 2028…
const REJOUABLES = { gateau: 'antenne', ag: 'saison', ag3: 'saison', rmc: 'saison', adherer: 'saison', adherer3: 'saison', ca3: 'saison', fdf3: 'saison', referent: 'non' };
const BINOMES = { rencontreantenne: 'autre antenne', projetantennes: 'autre antenne' };   // défis qui se font forcément à deux
// Défis datés : on ne peut les déclarer qu'entre ces deux dates (une ligne par saison dans le Sheet).
const DATES = {
  halloween: ['2026-10-15', '2027-01-31'], findannee: ['2026-12-01', '2027-01-31'], galette: ['2027-01-01', '2027-02-28']
};
const REGLE_TOUS = { "D'une fête à l'autre": 'tous' };   // parcours dont il faut valider chaque défi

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
    ["voice", 1, "Découvrir le projet Voice"],
    ["discovereu", 1, "Découvrir le programme DiscoverEU", "https://youth.europa.eu/discovereu_fr", "Le programme DiscoverEU"],
    ["arrivee", 1, "Aider à l'arrivée des volontaires sur un chantier"],
    ["halloween", 1, "Venir à la soirée d'Halloween"],
    ["findannee", 1, "Venir à la fête de fin d'année"],
    ["galette", 1, "Partager la galette des rois"],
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
    ["rencontreantenne", 2, "Rencontrer un·e bénévole d'une autre antenne"],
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
    ["projetantennes", 3, "Créer un projet avec quelqu'un d'une autre antenne"],
    [ACTION_REFERENT, 3, "Devenir bénévole référent·e et valider les hauts faits des autres"]
  ].map(function (a) {
    const d = DATES[a[0]] || ['', ''];
    return [a[0], a[1], a[1], a[2], 'oui', a[3] || '', a[4] || '', d[0], d[1], BINOMES[a[0]] || '', TITRES_EN[a[0]] || '', LIENS_EN[a[4]] || '', REJOUABLES[a[0]] === 'non' || DATES[a[0]] ? '' : REJOUABLES[a[0]] || 'mois'];
  }),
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
    ["Sur le terrain", "visiteprojet", "workshop", "inspirer", "arrivee"],
    ["Entre antennes", "voice", "rencontreantenne", "projetantennes", "discovereu"],
    ["Santé mentale", "pssm", "santementale"],
    ["D'une fête à l'autre", "halloween", "findannee", "galette"]
  ].map(function (p) {
    const nom = p[0];
    while (p.length < 1 + ETAPES_MAX) p.push('');
    return p.concat([REGLE_TOUS[nom] || '', PARCOURS_EN[nom] || '']);
  }),

  paliers: [[0, 'Nouvelle recrue', 'New recruit'], [5, 'Coup de main', 'Helping hand'], [12, 'Bâtisseureuse', 'Builder'],
    [25, "Pilier de l'asso", 'Pillar of the association'], [45, 'Légende de Concordia', 'Concordia legend']],
  // Paliers collectifs : ce que l'on gagne ensemble quand le compteur national atteint le seuil.
  recompenses: [
    [100, "On organise un goûter à l'antenne", "We throw a tea party at the branch"],
    [300, "Avez-vous déjà vu un T-shirt Concordia ?", "Have you ever seen a Concordia T-shirt?"],
    [600, "Soirée nationale : on vous invite à l'Assemblée générale et on vous paie un coup à boire",
      "National evening: you are invited to the General Assembly and the first drink is on us"],
    [1000, "Serait-ce la résurrection du Weekend VAN (Vie associative nationale) ?",
      "Could this be the resurrection of the VAN Weekend (the national community-life weekend)?"]
  ],
  // Jeu des chantiers : liste d'essai (Picardie). L'indice et la position approximative sont les seules aides envoyées au site.
  chantiers: [
    ['avricourt', 'Hauts-de-France', 'Avricourt', '', 49.66, 2.86, "Dans l'Oise (60)", '', 'In the Oise department (60)'],
    ['saintmaximin', 'Hauts-de-France', 'Saint-Maximin', '', 49.22, 2.45, "Dans l'Oise (60)", '', 'In the Oise department (60)'],
    ['roye', 'Hauts-de-France', 'Roye', '', 49.7, 2.79, 'Dans la Somme (80)', '', 'In the Somme department (80)'],
    ['lilly', 'Hauts-de-France', 'Lilly', '', 49.4, 1.57, "Dans l'Eure (27)", '', 'In the Eure department (27)'],
    ['dannes', 'Hauts-de-France', 'Dannes', '', 50.59, 1.61, 'Dans le Pas-de-Calais (62)', '', 'In the Pas-de-Calais department (62)']
  ],
  // Bingo de saison : neuf défis du catalogue, une ligne par saison.
  grilles: [
    ['Bingo de la saison des chantiers', '2027-05-01', '2027-09-30',
      'arrivee', 'visiteprojet', 'coupdemain', 'gateau', 'animer', 'valoriser', 'visiteville', 'workshop', 'inspirer',
      'Workcamp season bingo']
  ],
  antennes: [
    ['Île-de-France', 'Siège national', 48.86, 2.35],
    ['Hauts-de-France', 'Nord-Ouest', 49.89, 2.3], ['Bretagne', 'Nord-Ouest', 48.11, -1.68], ['Centre-Val de Loire', 'Nord-Ouest', 47.39, 0.69],
    ['Aquitaine', 'Sud-Ouest', 44.84, -0.58], ['Midi-Pyrénées', 'Sud-Ouest', 43.6, 1.44], ['Languedoc-Roussillon', 'Sud-Ouest', 43.61, 3.88],
    ['Rhône-Alpes', 'Sud-Est', 45.76, 4.84], ['PACA', 'Sud-Est', 43.3, 5.37], ['Auvergne', 'Sud-Est', 45.78, 3.09]
  ],
  reglages: [
    ['niveau1', 'Facile & Fun'], ['niveau2', 'Intermédiaire & Challenges'], ['niveau3', 'Hardcore & Ultimate'],
    ['niveau1_en', 'Easy & Fun'], ['niveau2_en', 'Intermediate & Challenges'], ['niveau3_en', 'Hardcore & Ultimate'],
    ['objectif_points', 300], ['objectif_titre', 'Objectif collectif de la saison'],
    ['mur_photo', 'mur.jpg'], ['mur_photo_cadre', ''],
    ['mur_titre', 'Le mur qui nous sépare de la paix'], ['mur_titre_en', 'The wall between us and peace'],
    ['mur_mot', 'Paix'], ['mur_mot_en', 'Peace'],
    ['inscription', 'ouverte'],
    ['domaine_validation', DOMAINE_PAR_DEFAUT]
  ]
};
