// Écran de la salle (vidéoprojecteur) : diapositives, votes, résultats, quorum, questions.
(function () {
  const {rpc, esc, qrPng, C} = window.VOTE;
  const R = window.RESULTATS;
  const $e = document.getElementById('e');
  const cle = (/[#&]k=([0-9a-f]+)/.exec(location.hash) || [])[1];
  let dernier = '', diapoId = null, diapoSrc = '', rebours = null, vueAvant = '';
  const PHOTOS = {}, heureFR = t => new Date(t).toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit'}).replace(':', ' h ');
  document.getElementById('plein').onclick = () => { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); };
  document.addEventListener('fullscreenchange', () => { document.getElementById('plein').style.display = document.fullscreenElement ? 'none' : ''; });

  const haut = E => `<div class="haut"><span class="marque"><img src="img/logos/assdca.webp" alt="">ASSDCA · ${esc(E.titre)}</span><span class="etat">${E.quorum.voix} voix · quorum ${E.quorum.atteint ? '<b>atteint</b>' : E.quorum.seuil}</span></div>`;
  const vue = (h, E) => `${haut(E)}<div class="corps"><div class="deco" aria-hidden="true"></div><div class="v">${h}</div></div>`;

  // ---------------------------------------------------------------- éléments communs des diapositives générées
  const initiales = n => esc(String(n).split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase());
  const portrait = (rid, oid, nom, cls) => { const ph = (PHOTOS[rid] || {})[oid];
    return `<span class="portrait ${cls || ''}">${ph ? `<img src="${ph}" alt="">` : `<i>${initiales(nom)}</i>`}</span>`; };
  function photosDe(rid) {   // chargées une fois par élection
    if (!rid || PHOTOS[rid] !== undefined) return; PHOTOS[rid] = {};
    rpc('ecran_photos', {k: cle, rid}).then(p => { PHOTOS[rid] = p || {}; dernier = ''; }).catch(() => {});
  }
  // compteur animé : « 1 250 » ou « 4 ans » comptent depuis zéro, le reste du texte est gardé
  const compteur = v => { const m = /^(\D*)([\d\s\u202f.,]*\d)(.*)$/.exec(String(v).trim());
    if (!m) return `<b>${esc(v)}</b>`; const n = parseFloat(m[2].replace(/[\s\u202f]/g, '').replace(',', '.'));
    return `<b>${esc(m[1])}<span class="cpt" data-n="${n}" data-dec="${(m[2].split(/[.,]/)[1] || '').length}">${esc(m[2])}</span>${esc(m[3])}</b>`; };
  function lancerCompteurs() {
    if (calme.matches) return;
    document.querySelectorAll('.v.entree .cpt').forEach(el => { const n = +el.dataset.n, dec = +el.dataset.dec, t0 = performance.now(), D = 1600;
      const pas = t => { const x = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - x, 3);
        el.textContent = (n * e).toLocaleString('fr-FR', {minimumFractionDigits: dec, maximumFractionDigits: dec}); if (x < 1) requestAnimationFrame(pas); };
      requestAnimationFrame(pas); });
  }
  // anneau Pour / Contre / Abstention
  function anneau(s) {
    const tot = Math.max(1, s.pour + s.contre + s.abst), C0 = 2 * Math.PI * 42; let off = 0;
    const arc = (n, coul) => { const l = n / tot * C0, a = `<circle cx="50" cy="50" r="42" fill="none" stroke="${coul}" stroke-width="13" stroke-dasharray="${l} ${C0 - l}" stroke-dashoffset="${-off}" class="arc" style="--l:${l}"/>`; off += l; return n ? a : ''; };
    return `<svg class="anneau" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" fill="none" stroke="#DDE1EA" stroke-width="13"/>
      <g transform="rotate(-90 50 50)">${arc(s.pour, '#1E9E63')}${arc(s.contre, '#C8443A')}${arc(s.abst, '#9AA0B8')}</g>
      <text x="50" y="47" text-anchor="middle" class="at1">${Math.round(s.pour / tot * 100)} %</text><text x="50" y="60" text-anchor="middle" class="at2">pour</text></svg>`;
  }
  // correspondance souple entre une ligne de l’ordre du jour et une résolution
  const motsDe = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !/^(approbation|election|resolution|annee|2026|2027)$/.test(w));
  const concerne = (ligne, r) => { const a = motsDe(r.titre), b = new Set(motsDe(ligne)); return a.length && a.filter(w => b.has(w)).length / a.length >= 0.5; };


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
      const debut = new Date(E.date_ag).getTime(), C0 = 2 * Math.PI * 46;
      setTimeout(() => {
        const maj = () => { const el = document.getElementById('chr'); if (!el) return;
          const s = Math.max(0, Math.floor((debut - Date.now()) / 1000)), arc = document.getElementById('arc');
          el.textContent = s === 0 ? 'C’est l’heure !' : s >= 86400 ? Math.floor(s / 86400) + ' j ' + Math.floor(s / 3600) % 24 + ' h' : s >= 3600 ? Math.floor(s / 3600) + ' h ' + String(Math.floor(s / 60) % 60).padStart(2, '0') : String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
          el.classList.toggle('court', s === 0 || s >= 3600);
          if (arc) { const f = Math.min(1, s / 1800); arc.style.strokeDashoffset = C0 * f; arc.classList.toggle('fin', s <= 300); } };
        maj(); rebours = setInterval(maj, 1000);
      });
      return vue(`<div class="rebours"><div class="rring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" class="rfond"/><circle id="arc" cx="50" cy="50" r="46" class="rarc" stroke-dasharray="${C0}" stroke-dashoffset="${C0}" transform="rotate(-90 50 50)"/></svg>
          <div class="rtxt"><small>Début de la séance dans</small><p id="chr">…</p><small>${esc(heureFR(E.date_ag))}</small></div></div>
        <div class="rcote"><p class="k">${esc(E.titre)}</p><div class="rcases"><div class="case">${compteur(q.presents)}présents</div><div class="case">${compteur(q.voix)}voix</div></div>
          <p class="pastille ${q.atteint ? 'ok' : ''}">${q.atteint ? '✔ Quorum atteint' : 'Quorum : ' + q.seuil + ' voix'}</p>
          <div class="rqr"><img src="${qrPng(C.base + '?entree', 500)}" alt=""><span><b>Pas encore émargé ?</b>Scannez ce QR code, puis présentez-vous à l’accueil.</span></div></div></div>`, E);
    }
    if (v === 'odj') {
      const X = E.extra || {}, lignes = (X.odj || []).length ? X.odj : (X.resolutions || []).map(r => r.titre);
      return vue(`<p class="k">Ordre du jour</p><h1>Ordre du jour</h1><ol class="odj ${lignes.length > 6 ? 'serre' : ''}">${lignes.map((l, i) => {
        const rs = (X.resolutions || []).filter(r => concerne(l, r)), fait = rs.length && rs.every(r => r.statut === 'clos'), cours = rs.some(r => r.statut === 'ouvert' || r.statut === 'annonce');
        return `<li class="${fait ? 'fait' : cours ? 'cours' : ''}" style="--i:${i}"><span class="num">${fait ? '✓' : i + 1}</span><span>${esc(l)}</span>${cours ? '<em>en cours</em>' : ''}</li>`; }).join('')}</ol>`, E);
    }
    if (v === 'chiffres') {
      const X = E.extra || {}, L = String(X.texte || '').split('\n').map(l => l.split('|')).filter(x => x[0] && x[0].trim()).slice(0, 6);
      return vue(`<p class="k">Rapport d’activité</p><h1>${esc(X.titre || 'L’ASSDCA en chiffres')}</h1>
        <div class="chiffres n${L.length}">${L.map(([val, lib], i) => `<div class="case" style="--i:${i}">${compteur(val)}${esc((lib || '').trim())}</div>`).join('') || '<h2>Chiffres clés à saisir dans la régie.</h2>'}</div>`, E);
    }
    if (v === 'candidats') {
      const X = E.extra; if (!X) return vue('<p class="k">Élection</p><h1>Aucune élection</h1>', E);
      photosDe(X.id);
      return vue(`<p class="k">Élection · ${X.nb_choix} siège${X.nb_choix > 1 ? 's' : ''} à pourvoir</p><h1>${esc(X.titre)} : les candidats</h1>
        <div class="galerie n${Math.min(X.options.length, 12)}">${X.options.map((o, i) => { const f = (X.fiches || {})[o.id] || {};
          return `<figure style="--i:${i}">${portrait(X.id, o.id, o.libelle)}<figcaption><b>${esc(o.libelle)}</b>${f.texte ? `<span>${esc(f.texte)}</span>` : ''}</figcaption></figure>`; }).join('')}</div>`, E);
    }
    if (v === 'voter') return vue(`<p class="k">Mode d’emploi</p><h1>Comment voter</h1><div class="etapes">
        <div class="case" style="--i:0"><span class="eic">📱</span><b>1. Gardez la page ouverte</b>Celle qui s’est affichée après votre émargement. Ne fermez pas l’onglet.</div>
        <div class="case" style="--i:1"><span class="eic">👆</span><b>2. Choisissez</b>À l’ouverture d’un vote, la question apparaît toute seule : touchez votre choix.</div>
        <div class="case" style="--i:2"><span class="eic">✅</span><b>3. Validez</b>Confirmez : « Vote enregistré » s’affiche. Vous votez aussi pour vos pouvoirs.</div></div>
        <p class="pastille">🔒 En scrutin secret, personne ne peut savoir ce que vous avez voté.</p>`, E);
    if (v === 'cloture') {
      const X = E.extra || {};
      return vue(`<div class="cloture"><div><p class="k">Assemblée générale</p><h1 class="merci">Merci</h1><h2>${esc(X.texte || '')}</h2><p class="devise">Secourir · Aider · Protéger</p></div>
        ${X.lien_don ? `<div class="don"><img src="${qrPng(X.lien_don, 600)}" alt=""><b>Soutenir l’ASSDCA</b><span>Les dons ouvrent droit à une réduction d’impôt.</span></div>` : ''}</div>`, E);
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
    if (v === 'quorum') return vue(`<p class="k">Quorum</p><h1>Présence à l’assemblée</h1><div class="grille"><div class="case" style="--i:0">${compteur(q.presents)}présents</div><div class="case" style="--i:1">${compteur(q.representes)}représentés</div><div class="case" style="--i:2">${compteur(q.voix)}voix</div></div>
      <p class="pastille ${q.atteint ? 'ok' : ''}">${q.atteint ? '✔ Quorum atteint' : 'Quorum : ' + q.seuil + ' voix nécessaires'}${q.clos ? ' · émargement clôturé' : ''}</p>`, E);
    if (v === 'questions') return vue(`<p class="k">Questions diverses</p>${E.parole ? `<h2>La parole est à</h2><h1>${esc(E.parole.auteur)}</h1><h2 style="opacity:.8">${esc(E.parole.theme)}</h2>` : '<h1>Questions diverses</h1>'}
      <p class="pastille">🎤 ${E.attente} question(s) en attente · posez la vôtre depuis votre téléphone</p>`, E);
    if (v === 'bilan') return vue(`<p class="k">Bilan des votes</p><h1>Résultats de l’assemblée</h1><div class="bilan ${(E.bilan || []).length > 4 ? 'deux' : ''}">${(E.bilan || []).map(x => {
        if (x.type === 'simple') {
          const s = R.simple(x.resultats);
          return `<div class="bl"><span class="t">${x.ordre}. ${esc(x.titre)}</span><span class="c">Pour <b>${s.pour}</b> · Contre <b>${s.contre}</b> · Abst. <b>${s.abst}</b></span><b class="d ${s.adoptee ? 'elu' : 'rej'}">${s.adoptee ? '✔ Adoptée' : '✖ Rejetée'}</b></div>`;
        }
        const e = R.election(x.resultats, x.nb_choix), elus = e.classement.filter(o => o.elu);
        return `<div class="bl"><span class="t">${x.ordre}. ${esc(x.titre)}</span><span class="c">${elus.map(o => esc(o.libelle) + ' <b>' + o.voix + '</b>' + (o.anciennete ? ' (ancienneté)' : '')).join(' · ')}${e.blancs ? ' · blancs <b>' + e.blancs + '</b>' : ''}</span><b class="d elu">✔ ${elus.length} élu${elus.length > 1 ? 's' : ''}</b></div>`;
      }).join('') || '<h2>Aucun vote clos.</h2>'}</div>`, E);
    if (!r) return vue(`<p class="k">Assemblée générale</p><h1>${esc(E.titre)}</h1>`, E);
    const entete = `<p class="k">${r.essai ? 'Vote d’essai · non comptabilisé' : (r.type === 'election' ? 'Élection' : 'Résolution n° ' + r.ordre)}${r.secret ? ' · 🔒 scrutin secret' : ''}</p><h1>${esc(r.titre)}</h1>`;
    if (r.statut === 'annonce') {
      if (r.type === 'election') photosDe(r.id);
      const F = (E.extra || {}).fiches || {};
      return vue(`<p class="k">Prochain vote${r.type === 'election' ? ' · élection, ' + r.nb_choix + ' siège' + (r.nb_choix > 1 ? 's' : '') : ''}</p><h1>${esc(r.titre)}</h1>
        ${r.description ? `<p class="desc">${esc(r.description)}</p>` : ''}
        ${r.type === 'election' ? `<div class="galerie mini n${Math.min(r.options.length, 12)}">${r.options.map((o, i) => `<figure style="--i:${i}">${portrait(r.id, o.id, o.libelle)}<figcaption><b>${esc(o.libelle)}</b>${(F[o.id] || {}).texte ? `<span>${esc(F[o.id].texte)}</span>` : ''}</figcaption></figure>`).join('')}</div>` : ''}
        ${r.secret ? '<p class="pastille">🔒 Vote à bulletin secret</p>' : `<p class="pastille">Demandes de scrutin secret : <b>&nbsp;${r.demandes} / ${r.seuil}</b>&nbsp;· un quart des présents peut le demander depuis son téléphone</p>`}`, E);
    }
    if (r.statut === 'ouvert') {
      const pct = r.voix_attendues ? Math.round(r.bulletins / r.voix_attendues * 100) : 0;
      if (r.type === 'election' && r.resultats) return vue(`${entete}${course(R.election(r.resultats, r.nb_choix), r.nb_choix, true, r.id)}
        <p class="disc">${r.nb_choix} siège(s) · classement en direct</p>
        <p style="font-size:5vh;font-weight:800;margin-top:1vh">${r.bulletins} <span style="font-size:3vh;opacity:.7">/ ${r.voix_attendues} voix</span></p><div class="barre"><div style="width:${pct}%"></div></div>`, E);
      return vue(`${entete}<h2 style="opacity:.85">Votez sur votre téléphone</h2>
        <p class="gros" style="margin-top:3vh">${r.bulletins} <span style="font-size:5vh;opacity:.7">/ ${r.voix_attendues} voix</span></p><div class="barre"><div style="width:${pct}%"></div></div>`, E);
    }
    // clos : résultats
    if (r.type === 'simple') {
      const s = R.simple(r.resultats), ligne = (l, n) => `<div class="l"><span class="n">${l}</span><div class="b"><div style="width:${s.bulletins ? n / s.bulletins * 100 : 0}%"></div></div><span class="c">${n}</span></div>`;
      return vue(`${entete}<div class="resultat">${anneau(s)}<div><p style="margin:0 0 3vh"><span class="${s.adoptee ? 'adopte' : 'rejete'}">${r.essai ? '✔ Tout fonctionne' : s.adoptee ? '✔ Adoptée' : '✖ Rejetée'}</span></p>
        ${r.essai ? `<p class="legende"><b>${s.bulletins}</b> vote(s) reçu(s)</p>` : `<p class="legende"><i style="background:#1E9E63"></i>Pour <b>${s.pour}</b></p><p class="legende"><i style="background:#C8443A"></i>Contre <b>${s.contre}</b></p><p class="legende"><i style="background:#9AA0B8"></i>Abstention <b>${s.abst}</b></p>`}
        <p class="disc">${s.bulletins} bulletin(s) sur ${r.voix_attendues} voix</p></div></div>`, E);
    }
    const e = R.election(r.resultats, r.nb_choix);
    return vue(`${entete}${course(e, r.nb_choix, false, r.id)}
      <p class="disc">${e.bulletins} bulletin(s) dont ${e.blancs} blanc(s) · ${r.nb_choix} siège(s)</p>${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}`, E);
  }

  // Élection : une ligne par candidat, placée selon son rang ; l'écran anime les montées et descentes entre deux relevés.
  const PAS = 8;
  function course(e, nb, direct, rid) {
    photosDe(rid);
    const max = Math.max(1, ...e.classement.map(o => o.voix));
    return `<div class="course" style="height:${e.classement.length * PAS}vh">${nb < e.classement.length ? `<div class="seuil" style="top:${nb * PAS - .6}vh"></div>` : ''}
      ${e.classement.map((o, i) => `<div class="l ${i < nb && (o.elu || direct) ? 'elu' : ''}" data-o="${o.id}" data-top="${i * PAS}vh" data-w="${o.voix / max * 100}%" style="top:${i * PAS}vh">
        <span class="r">${o.rang}</span>${portrait(rid, o.id, o.libelle, 'mini')}<span class="n">${esc(o.libelle)}${o.anciennete && !direct ? ' <small>(ancienneté)</small>' : ''}</span><div class="b"><div style="width:${o.voix / max * 100}%"></div></div><span class="c">${o.voix}</span></div>`).join('')}</div>`;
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

  // un fondu seulement quand la vue change, pas à chaque rafraîchissement des chiffres
  const cleVue = E => { const v = (E.vue || {}).vue || 'diapo'; return v + ':' + (v === 'diapo' ? E.diapo : (E.resolution ? E.resolution.id + ':' + E.resolution.statut : '')); };
  let ETAT = null, occupe = false;
  async function maj() {
    if (occupe) return; occupe = true;
    try {
      const E = await rpc('ecran_etat', {k: cle}); ETAT = E;
      if (E.diapo && E.diapo !== diapoId) { const src = await rpc('ecran_diapo', {k: cle, i: E.diapo}); diapoId = E.diapo; diapoSrc = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(src || '') ? src : ''; dernier = ''; }
      const k = JSON.stringify(E) + Object.keys(PHOTOS).map(x => x + Object.keys(PHOTOS[x]).length).join();
      if (k !== dernier) {
        dernier = k; const avant = {}, cv = cleVue(E), neuve = cv !== vueAvant; vueAvant = cv;
        $e.querySelectorAll('.course .l[data-o]').forEach(el => { avant[el.dataset.o] = {top: el.style.top, w: el.querySelector('.b div').style.width}; });
        $e.innerHTML = rendre(E);
        const v = $e.querySelector('.v, img.diapo');
        if (neuve && v && !calme.matches) { v.classList.add('entree'); lancerCompteurs(); }
        animer(avant);
      }
    } catch (e) {
      if (e.code === '28000') { $e.innerHTML = '<div class="v"><h1>Écran non autorisé</h1><h2>Ouvrez le lien d’écran donné par la régie.</h2></div>'; occupe = false; return 'stop'; }
    }
    occupe = false;
  }
  async function tour() { if (await maj() !== 'stop') setTimeout(tour, 1500); }

  // ---------------------------------------------------------------- télécommande
  // Seulement dans un navigateur connecté à l’administration : un spectateur qui ouvre l’écran ne peut rien faire défiler.
  const tok = localStorage.getItem('ag_admin');
  let clore = 0;
  function bulle(t, ko) {
    let b = document.getElementById('bulle'); if (!b) { b = document.createElement('div'); b.id = 'bulle'; document.body.appendChild(b); }
    b.textContent = t; b.className = ko ? 'ko' : ''; b.style.opacity = 1; clearTimeout(b._t); b._t = setTimeout(() => { b.style.opacity = 0; }, 2600);
  }
  async function commande(fn, args) {
    try { await rpc(fn, Object.assign({tok}, args)); dernier = ''; await maj(); }
    catch (e) { bulle(e.code === '28000' ? 'Télécommande : reconnectez l’administration dans ce navigateur.' : e.message, true); }
  }
  function suivant() {
    const E = ETAT; if (!E) return;
    const r = E.resolution, v = (E.vue || {}).vue;
    if (r && r.statut === 'ouvert') {   // deux appuis pour clôturer, pour éviter une clôture accidentelle
      if (Date.now() - clore < 3000) { clore = 0; return commande('admin_resolution_statut', {i: r.id, statut: 'clos'}); }
      clore = Date.now(); return bulle(`Appuyez encore pour clôturer le vote (${r.bulletins} / ${r.voix_attendues} voix)`);
    }
    if (r && v === 'vote' && (r.statut === 'annonce' || r.statut === 'brouillon')) return commande('admin_resolution_statut', {i: r.id, statut: 'ouvert'});
    commande('admin_avancer', {pas: 1});
  }
  const precedent = () => commande('admin_avancer', {pas: -1});
  if (tok && cle) {
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(e.key)) { e.preventDefault(); suivant(); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(e.key)) { e.preventDefault(); precedent(); }
    });
    document.addEventListener('click', e => { if (e.target.closest('#plein')) return; (e.clientX < innerWidth * 0.2 ? precedent : suivant)(); });
    document.addEventListener('contextmenu', e => { e.preventDefault(); precedent(); });
    setTimeout(() => bulle('🎛 Télécommande active : flèches, espace, télécommande ou clic'), 1200);
  }

  if (!cle) $e.innerHTML = '<div class="v"><h1>Écran de la salle</h1><h2>Ouvrez le lien d’écran donné par la régie (onglet « Écran et diapositives »).</h2></div>';
  else tour();
})();
