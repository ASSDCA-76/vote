// Écran de la salle (vidéoprojecteur) : diapositives, votes, résultats, quorum, questions.
(function () {
  const {rpc, esc} = window.VOTE;
  const R = window.RESULTATS;
  const $e = document.getElementById('e');
  const cle = (/[#&]k=([0-9a-f]+)/.exec(location.hash) || [])[1];
  let dernier = '', diapoId = null, diapoSrc = '', rebours = null;
  document.getElementById('plein').onclick = () => { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); };
  document.addEventListener('fullscreenchange', () => { document.getElementById('plein').style.display = document.fullscreenElement ? 'none' : ''; });

  const pied = E => `<div class="pied"><span>ASSDCA · ${esc(E.titre)}</span><span>${E.quorum.voix} voix · quorum ${E.quorum.atteint ? 'atteint' : E.quorum.seuil}</span></div>`;
  const vue = (h, E) => `<div class="v">${h}</div>${pied(E)}`;

  function rendre(E) {
    clearInterval(rebours);
    const v = (E.vue || {}).vue || 'diapo', r = E.resolution, q = E.quorum;
    if (v === 'diapo') {
      if (!E.diapo) return vue(`<p class="k">Assemblée générale</p><h1>${esc(E.titre)}</h1><h2>${esc(E.lieu)}</h2>`, E);
      return `<img class="diapo" id="dimg" alt="" src="${E.diapo === diapoId ? esc(diapoSrc) : ''}">`;
    }
    if (v === 'titre') return vue(`<p class="k">Association de Sauvetage et de Secourisme Dieppe Côte d’Albâtre</p><h1>${esc(E.titre)}</h1><h2>${esc(E.lieu)}</h2><p class="k" style="margin-top:4vh;color:#F2A65A">Secourir · Aider · Protéger</p>`, E);
    if (v === 'rebours') {
      setTimeout(() => {
        const maj = () => { const s = Math.max(0, Math.floor((new Date(E.date_ag) - Date.now()) / 1000)), el = document.getElementById('chr');
          if (el) el.textContent = s > 3600 ? Math.floor(s / 3600) + ' h ' + String(Math.floor(s / 60) % 60).padStart(2, '0') : String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
        maj(); rebours = setInterval(maj, 1000);
      });
      return vue(`<p class="k">${esc(E.titre)}</p><h2>Début de la séance dans</h2><p class="gros" id="chr">…</p><h2 style="margin-top:4vh">${q.presents} membres émargés · ${q.voix} voix</h2>`, E);
    }
    if (v === 'quorum') return vue(`<p class="k">Quorum</p><h1>Présence à l’assemblée</h1><div class="grille"><div class="case"><b>${q.presents}</b>présents</div><div class="case"><b>${q.representes}</b>représentés</div><div class="case"><b>${q.voix}</b>voix</div></div>
      <h2 style="margin-top:4vh">${q.atteint ? '✔ Quorum atteint' : 'Quorum : ' + q.seuil + ' voix nécessaires'}${q.clos ? ' · émargement clôturé' : ''}</h2>`, E);
    if (v === 'questions') return vue(`<p class="k">Questions diverses</p>${E.parole ? `<h2>La parole est à</h2><h1>${esc(E.parole.auteur)}</h1><h2 style="opacity:.8">${esc(E.parole.theme)}</h2>` : '<h1>Questions diverses</h1>'}
      <h2 style="margin-top:4vh;opacity:.8">${E.attente} question(s) en attente · posez la vôtre depuis votre téléphone</h2>`, E);
    if (v === 'bilan') return vue(`<p class="k">Bilan des votes</p><h1>Résultats de l’assemblée</h1><div style="margin-top:2vh">${(E.bilan || []).map(x => {
        if (x.type === 'simple') { const s = R.simple(x.resultats); return `<div class="l"><span class="n" style="width:auto;flex:1">${x.ordre}. ${esc(x.titre)}</span><b class="${s.adoptee ? 'elu' : ''}">${s.adoptee ? '✔ Adoptée' : '✖ Rejetée'}</b></div>`; }
        const e = R.election(x.resultats, x.nb_choix); return `<div class="l"><span class="n" style="width:auto;flex:1">${x.ordre}. ${esc(x.titre)}</span><b class="elu">${e.classement.filter(o => o.elu).map(o => esc(o.libelle)).join(', ')}</b></div>`;
      }).join('') || '<h2>Aucun vote clos.</h2>'}</div>`, E);
    if (!r) return vue(`<p class="k">Assemblée générale</p><h1>${esc(E.titre)}</h1>`, E);
    const entete = `<p class="k">${r.essai ? 'Vote d’essai · non comptabilisé' : (r.type === 'election' ? 'Élection' : 'Résolution n° ' + r.ordre)}${r.secret ? ' · 🔒 scrutin secret' : ''}</p><h1>${esc(r.titre)}</h1>`;
    if (r.statut === 'annonce') return vue(`<p class="k">Prochain vote</p><h1>${esc(r.titre)}</h1>${r.secret ? '<h2>🔒 Vote à bulletin secret</h2>' : `<h2>Demandes de vote à bulletin secret : ${r.demandes} / ${r.seuil}</h2><p style="font-size:2.6vh;opacity:.8">Un quart des présents peut demander le scrutin secret depuis son téléphone.</p>`}`, E);
    if (r.statut === 'ouvert') {
      const pct = r.voix_attendues ? Math.round(r.bulletins / r.voix_attendues * 100) : 0;
      return vue(`${entete}${r.type === 'election' ? `<div class="grille" style="grid-template-columns:repeat(auto-fit,minmax(18vw,1fr))">${r.options.map(o => `<div class="case" style="text-align:center;font-size:3vh;font-weight:700">${esc(o.libelle)}</div>`).join('')}</div>
        <p style="font-size:2.4vh;opacity:.8;margin-top:2vh">${r.nb_choix} choix possible(s) · les résultats s’afficheront à la clôture du vote</p>` : `<h2 style="opacity:.85">Votez sur votre téléphone</h2>`}
        <p class="gros" style="margin-top:3vh">${r.bulletins} <span style="font-size:5vh;opacity:.7">/ ${r.voix_attendues} voix</span></p><div class="barre"><div style="width:${pct}%"></div></div>`, E);
    }
    // clos : résultats
    if (r.type === 'simple') {
      const s = R.simple(r.resultats), ligne = (l, n) => `<div class="l"><span class="n">${l}</span><div class="b"><div style="width:${s.bulletins ? n / s.bulletins * 100 : 0}%"></div></div><span class="c">${n}</span></div>`;
      return vue(`${entete}<p style="margin:1vh 0 3vh"><span class="${s.adoptee ? 'adopte' : 'rejete'}">${r.essai ? '✔ Tout fonctionne' : s.adoptee ? '✔ Adoptée' : '✖ Rejetée'}</span></p>
        ${ligne('Pour', s.pour)}${ligne('Contre', s.contre)}${ligne('Abstention', s.abst)}<p style="font-size:2.4vh;opacity:.8;margin-top:2vh">${s.bulletins} bulletin(s) sur ${r.voix_attendues} voix</p>`, E);
    }
    const e = R.election(r.resultats, r.nb_choix), max = Math.max(1, ...e.classement.map(o => o.voix));
    return vue(`${entete}<div style="margin-top:2vh">${e.classement.map((o, i) => `${i === r.nb_choix ? '<div class="seuil"></div>' : ''}<div class="l ${o.elu ? 'elu' : ''}"><span class="n">${o.rang}. ${esc(o.libelle)}</span><div class="b"><div style="width:${o.voix / max * 100}%"></div></div><span class="c">${o.voix}</span></div>`).join('')}</div>
      <p style="font-size:2.4vh;opacity:.8;margin-top:2vh">${e.bulletins} bulletin(s) dont ${e.blancs} blanc(s) · ${r.nb_choix} siège(s)${e.egalite ? ' · égalité pour le dernier siège' : ''}</p>`, E);
  }

  async function tour() {
    try {
      const E = await rpc('ecran_etat', {k: cle});
      if (E.diapo && E.diapo !== diapoId) { const src = await rpc('ecran_diapo', {k: cle, i: E.diapo}); diapoId = E.diapo; diapoSrc = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(src || '') ? src : ''; dernier = ''; }
      const k = JSON.stringify(E);
      if (k !== dernier) { dernier = k; $e.innerHTML = rendre(E); }
    } catch (e) {
      if (e.code === '28000') { $e.innerHTML = '<div class="v"><h1>Écran non autorisé</h1><h2>Ouvrez le lien d’écran donné par la régie.</h2></div>'; return; }
    }
    setTimeout(tour, 1500);
  }
  if (!cle) $e.innerHTML = '<div class="v"><h1>Écran de la salle</h1><h2>Ouvrez le lien d’écran donné par la régie (onglet « Écran et diapositives »).</h2></div>';
  else tour();
})();
