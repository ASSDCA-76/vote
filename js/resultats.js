// Lecture des résultats d'un vote (partagée par la régie, le pupitre, l'écran et le procès-verbal).
window.RESULTATS = {
  // Résolution simple : adoptée si les voix « Pour » dépassent les voix « Contre » (abstentions non comptées comme exprimées).
  simple(res) {
    const v = l => (res.options.find(o => o.libelle === l) || {voix: 0}).voix;
    const pour = v('Pour'), contre = v('Contre'), abst = v('Abstention'), exprimes = pour + contre;
    return {pour, contre, abst, exprimes, bulletins: res.bulletins, adoptee: pour > contre,
      pct: x => exprimes ? Math.round(x / exprimes * 1000) / 10 : 0};
  },
  // Élection : classement par voix ; élus = les « nb » premiers.
  // Égalité pour le dernier siège : le candidat le plus ancien dans l'association est élu (règlement intérieur, article 9),
  // d'après la date d'adhésion de l'export AssoConnect. Sans date pour un candidat à égalité, l'égalité reste à trancher.
  election(res, nb) {
    const adh = o => o.adhesion || '9999-12-31';
    const tri = [...res.options].sort((a, b) => b.voix - a.voix || adh(a).localeCompare(adh(b)) || a.libelle.localeCompare(b.libelle, 'fr'));
    const seuil = tri[nb - 1] ? tri[nb - 1].voix : -1, apres = tri[nb] ? tri[nb].voix : -2, egalite = seuil === apres && seuil >= 0;
    const ex = tri.filter(o => o.voix === seuil);
    const departage = egalite && ex.every(o => o.adhesion) && new Set(ex.map(o => o.adhesion)).size === ex.length;
    const classement = tri.map((o, i) => Object.assign({}, o, {rang: i + 1,
      elu: i < nb && (!egalite || o.voix !== seuil || departage),
      egalite: egalite && o.voix === seuil, anciennete: departage && o.voix === seuil && i < nb}));
    return {classement, bulletins: res.bulletins, blancs: res.blancs, egalite, departage,
      note: !egalite ? '' : departage ? 'Égalité pour le dernier siège : élu au bénéfice de l’ancienneté dans l’association (règlement intérieur, article 9).'
        : 'Égalité pour le dernier siège à trancher : la date d’adhésion d’un candidat à égalité est inconnue (règlement intérieur, article 9 : le plus ancien est élu).'};
  }
};
