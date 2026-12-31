// Lecture des résultats d'un vote (partagée par la régie, le pupitre, l'écran et le procès-verbal).
window.RESULTATS = {
  // Résolution simple : adoptée si les voix « Pour » dépassent les voix « Contre » (abstentions non comptées comme exprimées).
  simple(res) {
    const v = l => (res.options.find(o => o.libelle === l) || {voix: 0}).voix;
    const pour = v('Pour'), contre = v('Contre'), abst = v('Abstention'), exprimes = pour + contre;
    return {pour, contre, abst, exprimes, bulletins: res.bulletins, adoptee: pour > contre,
      pct: x => exprimes ? Math.round(x / exprimes * 1000) / 10 : 0};
  },
  // Élection : classement, élus = les « nb » premiers ; égalité au dernier siège signalée.
  election(res, nb) {
    const tri = [...res.options].sort((a, b) => b.voix - a.voix || a.libelle.localeCompare(b.libelle, 'fr'));
    const seuil = tri[nb - 1] ? tri[nb - 1].voix : -1, apres = tri[nb] ? tri[nb].voix : -2;
    return {classement: tri.map((o, i) => Object.assign({}, o, {rang: i + 1, elu: i < nb && !(o.voix === apres && o.voix === seuil), egalite: o.voix === seuil && seuil === apres})),
      bulletins: res.bulletins, blancs: res.blancs, egalite: seuil === apres};
  }
};
