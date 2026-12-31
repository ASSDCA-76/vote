// Écran de la salle (vidéoprojecteur) : diapositives, votes, résultats, quorum, questions.
(function () {
  const {rpc, esc} = window.VOTE;
  const R = window.RESULTATS;
  const $e = document.getElementById('e');
  const cle = (/[#&]k=([0-9a-f]+)/.exec(location.hash) || [])[1];
  let dernier = '', diapoId = null, diapoSrc = '', rebours = null;
  document.getElementById('plein').onclick = () => { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); };
  document.addEventListener('fullscreenchange', () => { document.getElementById('plein').style.display = document.fullscreenElement ? 'none' : ''; });

  const haut = E => `<div class="haut"><span class="marque"><img src="img/logos/assdca.webp" alt="">ASSDCA · ${esc(E.titre)}</span><span class="etat">${E.quorum.voix} voix · quorum ${E.quorum.atteint ? '<b>atteint</b>' : E.quorum.seuil}</span></div>`;
  const vue = (h, E) => `${haut(E)}<div class="corps"><div class="deco" aria-hidden="true"></div><div class="v">${h}</div></div>`;

  // écran d’accueil : titre, date, lieu, devise, et les logos de l’association qui défilent
  const LOGOS = [['assdca.webp', 'ASSDCA'], ['securite-civile.webp', 'Association agréée de sécurité civile'], ['cadets.webp', 'Les Cadets de l’ASSDCA'],
    ['solidaires.webp', 'Les Solidaires'], ['ecosse.webp', 'L’Écosse Solidaire'], ['trouvailles.webp', 'Les Trouvailles de Valentin']];
  let logo = 0;
  setInterval(() => {
    const f = document.querySelectorAll('.medaillon figure'); if (!f.length) return;
    logo = (logo + 1) % f.length; f.forEach((x, i) => x.classList.toggle('on', i === logo));
    document.querySelectorAll('.points i').forEach((x, i) => x.classList.toggle('on', i === logo));
  }, 4500);
  function dateAG(iso) {
    const d = new Date(iso); if (isNaN(d)) return '';
    const o = {timeZone: 'Europe/Paris'}, j = d.toLocaleDateString('fr-FR', {...o, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
    const [h, m] = d.toLocaleTimeString('fr-FR', {...o, hour: 'numeric', minute: '2-digit'}).split(':');
    return j.charAt(0).toUpperCase() + j.slice(1) + ' · ' + (+h) + ' h ' + m;
  }
  const accueil = E => vue(`<div class="accueil"><div class="atexte">
      <p class="k">Association de Sauvetage et de Secourisme Dieppe Côte d’Albâtre</p>
      <h1>${esc(E.titre)}</h1>
      <p class="ainfo"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>${esc(dateAG(E.date_ag))}</p><p class="ainfo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>${esc(E.lieu)}</p>
      <p class="devise">Secourir · Aider · Protéger</p></div>
    <div class="medaillon">${LOGOS.map((l, i) => `<figure class="${i === logo ? 'on' : ''}"><span><img src="img/logos/${l[0]}" alt=""></span><figcaption>${esc(l[1])}</figcaption></figure>`).join('')}
      <div class="points">${LOGOS.map((l, i) => `<i class="${i === logo ? 'on' : ''}"></i>`).join('')}</div></div></div>`, E);

  function rendre(E) {
    clearInterval(rebours);
    const v = (E.vue || {}).vue || 'diapo', r = E.resolution, q = E.quorum;
    if (v === 'diapo') {
      if (!E.diapo) return accueil(E);
      return `<img class="diapo" id="dimg" alt="" src="${E.diapo === diapoId ? esc(diapoSrc) : ''}">`;
    }
    if (v === 'titre') return accueil(E);
    if (v === 'rebours') {
      setTimeout(() => {
        const maj = () => { const s = Math.max(0, Math.floor((new Date(E.date_ag) - Date.now()) / 1000)), el = document.getElementById('chr');
          if (el) el.textContent = s >= 86400 ? Math.floor(s / 86400) + ' j ' + Math.floor(s / 3600) % 24 + ' h' : s > 3600 ? Math.floor(s / 3600) + ' h ' + String(Math.floor(s / 60) % 60).padStart(2, '0') : String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
        maj(); rebours = setInterval(maj, 1000);
      });
      return vue(`<p class="k">${esc(E.titre)}</p><h2>Début de la séance dans</h2><p class="gros" id="chr">…</p><p class="pastille">👥 ${q.presents} membres émargés · ${q.voix} voix</p>`, E);
    }
    if (v === 'pause') {
      const P = E.vue, h = t => new Date(t).toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit'}).replace(':', ' h ');
      const fin = P.duree ? new Date(P.debut).getTime() + P.duree * 60000 : null;
      setTimeout(() => {
        const maj = () => { const el = document.getElementById('chr'); if (!el) return;
          const s = fin ? Math.max(0, Math.round((fin - Date.now()) / 1000)) : Math.round((Date.now() - new Date(P.debut)) / 1000);
          el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
        maj(); rebours = setInterval(maj, 1000);
      });
      return vue(`<div class="pausev"><div class="picone" aria-hidden="true"><i></i><i></i></div>
        <p class="k">Suspension de séance</p><h1>La séance est suspendue</h1>
        <p class="pastille">Depuis ${h(P.debut)}${fin ? ' · reprise prévue à ' + h(fin) : ''}</p>
        <p class="plabel">${fin ? 'Reprise dans' : 'Suspendue depuis'}</p><p class="gros" id="chr">…</p></div>`, E);
    }
    if (v === 'quorum') return vue(`<p class="k">Quorum</p><h1>Présence à l’assemblée</h1><div class="grille"><div class="case"><b>${q.presents}</b>présents</div><div class="case"><b>${q.representes}</b>représentés</div><div class="case"><b>${q.voix}</b>voix</div></div>
      <p class="pastille ${q.atteint ? 'ok' : ''}">${q.atteint ? '✔ Quorum atteint' : 'Quorum : ' + q.seuil + ' voix nécessaires'}${q.clos ? ' · émargement clôturé' : ''}</p>`, E);
    if (v === 'questions') return vue(`<p class="k">Questions diverses</p>${E.parole ? `<h2>La parole est à</h2><h1>${esc(E.parole.auteur)}</h1><h2 style="opacity:.8">${esc(E.parole.theme)}</h2>` : '<h1>Questions diverses</h1>'}
      <p class="pastille">🎤 ${E.attente} question(s) en attente · posez la vôtre depuis votre téléphone</p>`, E);
    if (v === 'bilan') return vue(`<p class="k">Bilan des votes</p><h1>Résultats de l’assemblée</h1><div class="bilan">${(E.bilan || []).map(x => {
        if (x.type === 'simple') {
          const s = R.simple(x.resultats);
          return `<div class="bl"><span class="t">${x.ordre}. ${esc(x.titre)}</span><span class="c">Pour <b>${s.pour}</b> · Contre <b>${s.contre}</b> · Abst. <b>${s.abst}</b></span><b class="d ${s.adoptee ? 'elu' : 'rej'}">${s.adoptee ? '✔ Adoptée' : '✖ Rejetée'}</b></div>`;
        }
        const e = R.election(x.resultats, x.nb_choix), elus = e.classement.filter(o => o.elu);
        return `<div class="bl"><span class="t">${x.ordre}. ${esc(x.titre)}</span><span class="c">${elus.map(o => esc(o.libelle) + ' <b>' + o.voix + '</b>' + (o.anciennete ? ' (ancienneté)' : '')).join(' · ')}${e.blancs ? ' · blancs <b>' + e.blancs + '</b>' : ''}</span><b class="d elu">✔ ${elus.length} élu${elus.length > 1 ? 's' : ''}</b></div>`;
      }).join('') || '<h2>Aucun vote clos.</h2>'}</div>`, E);
    if (!r) return vue(`<p class="k">Assemblée générale</p><h1>${esc(E.titre)}</h1>`, E);
    const entete = `<p class="k">${r.essai ? 'Vote d’essai · non comptabilisé' : (r.type === 'election' ? 'Élection' : 'Résolution n° ' + r.ordre)}${r.secret ? ' · 🔒 scrutin secret' : ''}</p><h1>${esc(r.titre)}</h1>`;
    if (r.statut === 'annonce') return vue(`<p class="k">Prochain vote</p><h1>${esc(r.titre)}</h1>${r.secret ? '<h2>🔒 Vote à bulletin secret</h2>' : `<h2>Demandes de vote à bulletin secret : ${r.demandes} / ${r.seuil}</h2><p style="font-size:2.6vh;opacity:.8">Un quart des présents peut demander le scrutin secret depuis son téléphone.</p>`}`, E);
    if (r.statut === 'ouvert') {
      const pct = r.voix_attendues ? Math.round(r.bulletins / r.voix_attendues * 100) : 0;
      if (r.type === 'election' && r.resultats) return vue(`${entete}${course(R.election(r.resultats, r.nb_choix), r.nb_choix, true)}
        <p class="disc">${r.nb_choix} siège(s) · classement en direct</p>
        <p style="font-size:5vh;font-weight:800;margin-top:1vh">${r.bulletins} <span style="font-size:3vh;opacity:.7">/ ${r.voix_attendues} voix</span></p><div class="barre"><div style="width:${pct}%"></div></div>`, E);
      return vue(`${entete}<h2 style="opacity:.85">Votez sur votre téléphone</h2>
        <p class="gros" style="margin-top:3vh">${r.bulletins} <span style="font-size:5vh;opacity:.7">/ ${r.voix_attendues} voix</span></p><div class="barre"><div style="width:${pct}%"></div></div>`, E);
    }
    // clos : résultats
    if (r.type === 'simple') {
      const s = R.simple(r.resultats), ligne = (l, n) => `<div class="l"><span class="n">${l}</span><div class="b"><div style="width:${s.bulletins ? n / s.bulletins * 100 : 0}%"></div></div><span class="c">${n}</span></div>`;
      return vue(`${entete}<p style="margin:1vh 0 3vh"><span class="${s.adoptee ? 'adopte' : 'rejete'}">${r.essai ? '✔ Tout fonctionne' : s.adoptee ? '✔ Adoptée' : '✖ Rejetée'}</span></p>
        ${ligne('Pour', s.pour)}${ligne('Contre', s.contre)}${ligne('Abstention', s.abst)}<p class="disc">${s.bulletins} bulletin(s) sur ${r.voix_attendues} voix</p>`, E);
    }
    const e = R.election(r.resultats, r.nb_choix);
    return vue(`${entete}${course(e, r.nb_choix, false)}
      <p class="disc">${e.bulletins} bulletin(s) dont ${e.blancs} blanc(s) · ${r.nb_choix} siège(s)</p>${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}`, E);
  }

  // Élection : une ligne par candidat, placée selon son rang ; l'écran anime les montées et descentes entre deux relevés.
  const PAS = 8;
  function course(e, nb, direct) {
    const max = Math.max(1, ...e.classement.map(o => o.voix));
    return `<div class="course" style="height:${e.classement.length * PAS}vh">${nb < e.classement.length ? `<div class="seuil" style="top:${nb * PAS - .6}vh"></div>` : ''}
      ${e.classement.map((o, i) => `<div class="l ${i < nb && (o.elu || direct) ? 'elu' : ''}" data-o="${o.id}" data-top="${i * PAS}vh" data-w="${o.voix / max * 100}%" style="top:${i * PAS}vh">
        <span class="r">${o.rang}</span><span class="n">${esc(o.libelle)}${o.anciennete ? ' <small>(ancienneté)</small>' : ''}</span><div class="b"><div style="width:${o.voix / max * 100}%"></div></div><span class="c">${o.voix}</span></div>`).join('')}</div>`;
  }
  const calme = matchMedia('(prefers-reduced-motion: reduce)');
  function animer(avant) {
    if (calme.matches) return;
    const l = $e.querySelectorAll('.course .l[data-o]');
    l.forEach(el => { const a = avant[el.dataset.o], b = el.querySelector('.b div'); if (!a) return;
      el.style.transition = 'none'; b.style.transition = 'none'; el.style.top = a.top; b.style.width = a.w; });
    void $e.offsetHeight;
    l.forEach(el => { const b = el.querySelector('.b div'); el.style.transition = ''; b.style.transition = ''; el.style.top = el.dataset.top; b.style.width = el.dataset.w; });
  }

  async function tour() {
    try {
      const E = await rpc('ecran_etat', {k: cle});
      if (E.diapo && E.diapo !== diapoId) { const src = await rpc('ecran_diapo', {k: cle, i: E.diapo}); diapoId = E.diapo; diapoSrc = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(src || '') ? src : ''; dernier = ''; }
      const k = JSON.stringify(E);
      if (k !== dernier) {
        dernier = k; const avant = {};
        $e.querySelectorAll('.course .l[data-o]').forEach(el => { avant[el.dataset.o] = {top: el.style.top, w: el.querySelector('.b div').style.width}; });
        $e.innerHTML = rendre(E); animer(avant);
      }
    } catch (e) {
      if (e.code === '28000') { $e.innerHTML = '<div class="v"><h1>Écran non autorisé</h1><h2>Ouvrez le lien d’écran donné par la régie.</h2></div>'; return; }
    }
    setTimeout(tour, 1500);
  }
  if (!cle) $e.innerHTML = '<div class="v"><h1>Écran de la salle</h1><h2>Ouvrez le lien d’écran donné par la régie (onglet « Écran et diapositives »).</h2></div>';
  else tour();
})();
