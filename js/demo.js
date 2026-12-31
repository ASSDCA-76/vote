// Mode démonstration : imite la base Supabase dans le navigateur (données fictives).
(function () {
  const CLE = 'vote_demo_31';
  const jeton = () => [...crypto.getRandomValues(new Uint8Array(18))].map(b => b.toString(16).padStart(2, '0')).join('');
  const now = () => new Date().toISOString();
  const CONFIG = {
    titre: 'Assemblée générale ordinaire 2027', date_ag: '2027-02-13T14:00:00+01:00', accueil: '13 h 30',
    lieu: 'Grand Casino de Dieppe', adresse: '3 boulevard de Verdun – 76200 Dieppe',
    odj: ['Rapport moral du Président et approbation', 'Rapport d’activité 2026 et approbation', 'Rapport financier 2026 et approbation',
      'Budget prévisionnel 2027 et approbation', 'Élection des vérificateurs aux comptes 2027', 'Élection du conseil d’administration',
      'Les projets : projet associatif CAP 2031, ressourcerie d’Envermeu, école de secourisme « Les Cadets de l’ASSDCA »', 'Questions diverses'],
    diner_prix: '20 €', diner_limite: '17 janvier 2027 à minuit',
    diner_lien: 'https://adherent.assdca.fr/collect/description/797861-k-assemblee-generale-2026-le-13-02-2026',
    diner_menu: ['Pain de poisson, mayonnaise citronnée et mélange de jeunes pousses', 'Suprême de volaille crémé au cidre, pomme pochée et riz parfumé', 'Tarte aux poires et caramel façon grand-mère'],
    candidatures: '3 février 2027', expediteur: 'contact@assdca.fr', etat: 'preparation'
  };
  function charger() {
    try { const d = JSON.parse(localStorage.getItem(CLE)); if (d) return d; } catch (e) {}
    const membres = [['ADAM', 'Lucie', 'lucie.adam@exemple.fr'], ['MADEC', 'Adrien', 'adrien.madec@exemple.fr'], ['DUVAL', 'Camille', ''],
      ['LEROY', 'Hugo', 'hugo.leroy@exemple.fr'], ['BENALI', 'Nadia', 'nadia.benali@exemple.fr'], ['PETIT', 'Gérard', '']]
      .map(([nom, prenom, email], i) => ({id: i + 1, nom, prenom, email: email || null, ac_id: null, jeton: i === 0 ? 'demo' : jeton(),
        convoc_le: null, convoc_mode: null, vu_le: null, present: false, mandataire_id: null, actif: true}));
    return {config: CONFIG, mdp: null, membres, envois: [], journal: [{le: now(), texte: 'Mode démonstration : données fictives'}], seq: membres.length};
  }
  const sauver = d => localStorage.setItem(CLE, JSON.stringify(d));
  const note = (d, t) => d.journal.unshift({le: now(), texte: t});
  const err = m => { throw new Error(m); };

  const F = {
    admin_etat: d => ({initialise: !!d.mdp}),
    admin_initialiser: (d, a) => { if (d.mdp) err('Le mot de passe a déjà été défini.'); if ((a.mdp || '').length < 10) err('Choisissez un mot de passe d’au moins 10 caractères.'); d.mdp = a.mdp; note(d, 'Mot de passe d’administration défini'); return 'demo-session'; },
    admin_connexion: (d, a) => { if (!d.mdp) err('Mot de passe pas encore défini.'); return a.mdp === d.mdp ? 'demo-session' : null; },
    admin_changer_mdp: (d, a) => { if (a.ancien !== d.mdp) err('Ancien mot de passe incorrect.'); d.mdp = a.nouveau; },
    admin_deconnexion: () => null,
    admin_config: (d, a) => { if (a.nouvelle) { Object.assign(d.config, a.nouvelle); note(d, 'Réglages de l’assemblée modifiés'); } return d.config; },
    admin_membres: d => [...d.membres].sort((x, y) => (x.nom + x.prenom).localeCompare(y.nom + y.prenom, 'fr')),
    admin_importer: (d, a) => {
      let ajoutes = 0, maj = 0; const vus = new Set();
      for (const r of a.rows) {
        const nom = (r.nom || '').trim(), prenom = (r.prenom || '').trim(), email = (r.email || '').trim().toLowerCase() || null, ac = (r.ac_id || '').trim() || null;
        if (!nom) continue;
        let m = (ac && d.membres.find(x => x.ac_id === ac)) || (email && d.membres.find(x => (x.email || '') === email))
          || d.membres.find(x => x.nom.toLowerCase() === nom.toLowerCase() && x.prenom.toLowerCase() === prenom.toLowerCase());
        if (!m) { m = {id: ++d.seq, nom: nom.toUpperCase(), prenom, email, ac_id: ac, jeton: jeton(), convoc_le: null, convoc_mode: null, vu_le: null, present: false, mandataire_id: null, actif: true}; d.membres.push(m); ajoutes++; }
        else { Object.assign(m, {nom: nom.toUpperCase(), prenom, email: email || m.email, ac_id: ac || m.ac_id, actif: true}); maj++; }
        vus.add(m.id);
      }
      let desactives = 0;
      if (a.desactiver_absents) d.membres.forEach(m => { if (m.actif && !vus.has(m.id)) { m.actif = false; desactives++; } });
      note(d, `Import AssoConnect : ${ajoutes} ajouté(s), ${maj} mis à jour, ${desactives} retiré(s) de la liste`);
      return {ajoutes, maj, desactives};
    },
    admin_membre_enregistrer: (d, a) => {
      const m = a.m; if (!(m.nom || '').trim()) err('Le nom est obligatoire.');
      if (!m.id) { const n = {id: ++d.seq, nom: m.nom.trim().toUpperCase(), prenom: (m.prenom || '').trim(), email: (m.email || '').trim().toLowerCase() || null, ac_id: null, jeton: jeton(), convoc_le: null, convoc_mode: null, vu_le: null, present: false, mandataire_id: null, actif: true}; d.membres.push(n); return n.id; }
      const x = d.membres.find(y => y.id === m.id); Object.assign(x, {nom: m.nom.trim().toUpperCase(), prenom: (m.prenom || '').trim(), email: (m.email || '').trim().toLowerCase() || null, actif: m.actif == null ? x.actif : !!m.actif}); return x.id;
    },
    admin_membre_supprimer: (d, a) => { d.membres = d.membres.filter(m => m.id !== a.i); },
    admin_membre_nouveau_jeton: (d, a) => { const m = d.membres.find(x => x.id === a.i); m.jeton = jeton(); return m.jeton; },
    admin_marquer_convoque: (d, a) => { let n = 0; d.membres.forEach(m => { if (a.ids.includes(m.id)) { m.convoc_le = now(); m.convoc_mode = a.mode; n++; } }); return n; },
    admin_noter_envoi: (d, a) => { d.envois.unshift({le: now(), type: a.type, programme_pour: a.programme_pour, nb: a.nb, detail: a.detail}); note(d, `${a.type} : ${a.nb} e-mail(s)`); },
    admin_envois: d => d.envois,
    admin_journal: d => d.journal.slice(0, 300),
    config_publique: d => { const c = Object.assign({}, d.config); delete c.expediteur; return c; },
    page_membre: (d, a) => {
      const m = d.membres.find(x => x.jeton === a.j && x.actif); if (!m) return null;
      if (!m.vu_le) m.vu_le = now();
      const c = Object.assign({}, d.config); delete c.expediteur;
      return {prenom: m.prenom, nom: m.nom, present: m.present, config: c};
    }
  };

  window.VOTE_DEMO = {
    async rpc(fn, args) {
      const d = charger();
      if (!F[fn]) throw new Error('Fonction inconnue : ' + fn);
      const r = F[fn](d, args); sauver(d); return JSON.parse(JSON.stringify(r === undefined ? null : r));
    },
    reinitialiser() { localStorage.removeItem(CLE); }
  };
})();
