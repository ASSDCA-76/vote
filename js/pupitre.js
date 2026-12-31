// Pupitre du président (tablette) : diapositives, vote en cours, parole.
(function () {
  const {esc} = window.VOTE;
  const S = window.SESSION, R = window.RESULTATS;
  const $page = document.getElementById('page');
  let D = null, imageId = null, occupe = false, choixPause = false;
  const heure = t => new Date(t).toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit'}).replace(':', ' h ');

  function squelette() {
    $page.innerHTML = `<div class="deux"><div>
        <section class="carte"><p id="lie" class="encadre petit" style="display:none;margin:0 0 8px"></p><div id="gen" class="pgen" hidden></div><img id="apercu" alt="Diapositive à l’écran"><div class="ligne" style="justify-content:space-between;margin-top:10px">
          <button class="btn geant clair" id="prec">◀ Précédente</button><span id="num" class="muted"></span><button class="btn geant" id="suiv">Suivante ▶</button></div>
          <div class="ligne" style="margin-top:10px" id="vues"></div></section>
        <section class="carte" id="quest"></section></div>
      <div><section class="carte" id="seance"></section><section class="carte" id="vote"></section><section class="carte" id="quorum"></section></div></div>`;
    document.getElementById('prec').onclick = () => aller(-1);
    document.getElementById('suiv').onclick = () => aller(1);
  }
  let seq = 0; // une lecture lancée avant une action est ignorée : elle écraserait la diapositive qui vient de changer
  async function act(fn, args, ok) {
    for (let k = 0; occupe && k < 50; k++) await new Promise(f => setTimeout(f, 100)); // attend la fin de l’action précédente au lieu d’ignorer l’appui
    if (occupe) return; occupe = true; seq++; await S.faire(fn, args, ok); occupe = false; charger();
  }
  function aller(pas) {
    const d = D.diapos; if (!d.length) return S.toast('Aucune diapositive chargée (régie > Écran et diapositives).', true);
    if (D.config.pause) return S.toast('La séance est suspendue : reprenez-la avant de changer de diapositive.', true);
    const vue = (D.config.ecran || {}).vue, i = d.findIndex(x => x.id === D.config.diapo);
    if (vue === 'bilan') { if (pas < 0) { D.config.diapo = d[d.length - 1].id; D.config.ecran = {vue: 'diapo'}; rendre(); envoyerDiapo(); } return; }
    const ouvert = D.resolutions.find(x => x.statut === 'ouvert');
    if (ouvert && !confirm(`Le vote « ${ouvert.titre} » est encore ouvert. Changer de diapositive quand même ?`)) return;
    // après la dernière diapositive : diapositive de bilan générée par l’application
    if (pas > 0 && i === d.length - 1) return act('admin_ecran', {vue: {vue: 'bilan'}}, 'Bilan des votes à l’écran');
    const n = Math.max(0, Math.min(d.length - 1, (i < 0 ? -1 : i) + pas));
    // chaque appui compte : la position change tout de suite au pupitre, l’écran suit avec la dernière position demandée
    D.config.diapo = d[n].id; D.config.ecran = {vue: 'diapo'}; rendre(); envoyerDiapo();
  }
  let attente = false;
  async function envoyerDiapo() {
    if (occupe) { attente = true; return; }
    occupe = true; seq++;
    do { attente = false; await S.faire('admin_diapo', {i: D.config.diapo}); } while (attente);
    occupe = false; charger();
  }
  // Reste à voter : les voix pas encore exprimées ; un téléphone inactif (page fermée, batterie, réseau) passe en tête
  function resteAVoter(r) {
    const l = [...(r.restants || [])].sort((a, b) => (b.inactif - a.inactif) || (b.sans_telephone - a.sans_telephone) || a.nom.localeCompare(b.nom, 'fr'));
    if (!l.length) return '<p class="alerte ok" style="margin-bottom:12px">Toutes les voix se sont exprimées.</p>';
    const ina = new Set(l.filter(x => x.inactif).map(x => x.votant || x.nom)).size, pap = l.filter(x => x.sans_telephone).length, max = 12;
    return `<details class="reste" ${l.length <= 6 || ina ? 'open' : ''}><summary><b>Reste à voter : ${l.length}</b>${ina ? ` · <span class="r-ina">📵 ${ina} téléphone${ina > 1 ? 's' : ''} inactif${ina > 1 ? 's' : ''}</span>` : ''}${pap ? ` · 📝 ${pap} bulletin${pap > 1 ? 's' : ''} papier` : ''}</summary>
      <ul>${l.slice(0, max).map(x => `<li class="${x.inactif ? 'ina' : ''}">${x.inactif ? '📵 ' : x.sans_telephone ? '📝 ' : ''}<b>${esc(x.nom)}</b>${x.votant ? ` <span class="muted">· pouvoir porté par ${esc(x.votant)}</span>` : ''}</li>`).join('')}${l.length > max ? `<li class="muted">et ${l.length - max} autre${l.length - max > 1 ? 's' : ''}</li>` : ''}</ul></details>`;
  }
  async function rendre() {
    const c = D.config, vue = (c.ecran || {}).vue, d = D.diapos, i = d.findIndex(x => x.id === c.diapo);
    const rs = D.resolutions, lie = vue !== 'bilan' && i >= 0 && d[i].resolution_id ? rs.find(x => x.id === d[i].resolution_id) : null;
    document.getElementById('num').innerHTML = !d.length ? 'Aucune diapositive' : vue === 'bilan' ? '<b>Diapositive finale : bilan des votes</b>'
      : `Diapositive ${i + 1} / ${d.length}${vue !== 'diapo' ? ' · écran sur « ' + esc(vue) + ' »' : ''}`;
    document.getElementById('suiv').textContent = vue === 'bilan' ? 'Fin' : d.length && i === d.length - 1 ? 'Bilan final ▶' : 'Suivante ▶';
    document.getElementById('suiv').disabled = vue === 'bilan';
    const GEN = {vote: ['🗳️', 'Vote'], quorum: ['👥', 'Quorum en direct'], odj: ['📋', 'Ordre du jour'], chiffres: ['📊', 'Chiffres clés'], candidats: ['🧑‍🤝‍🧑', 'Les candidats'],
      resultats: ['✅', 'Bilan des votes'], voter: ['📲', 'Comment voter'], cloture: ['🙏', 'Remerciements']};
    const g = vue === 'bilan' ? ['✅', 'Bilan des votes'] : i >= 0 && d[i].genre ? GEN[d[i].genre] : null;
    document.getElementById('gen').hidden = !g;
    if (g) document.getElementById('gen').innerHTML = `<i>${g[0]}</i><b>${g[0] === '🗳️' && lie ? esc(lie.titre) : g[1]}</b><small>Diapositive générée par l’application</small>`;
    document.getElementById('apercu').style.display = g ? 'none' : '';
    document.getElementById('apercu').style.visibility = c.diapo && vue !== 'bilan' ? 'visible' : 'hidden';
    document.getElementById('lie').innerHTML = lie ? `🗳️ Diapositive de vote : <b>${esc(lie.titre)}</b>` : '';
    document.getElementById('lie').style.display = lie ? '' : 'none';
    if (c.diapo && c.diapo !== imageId) { imageId = c.diapo; try { const im = await S.appel('admin_diapo_image', {i: c.diapo}); if (/^data:image\/(jpeg|png);base64,/.test(im || '')) document.getElementById('apercu').src = im; } catch (e) {} }
    document.getElementById('vues').innerHTML = [['diapo', 'Diapositives'], ['quorum', 'Quorum'], ['bilan', 'Bilan'], ['rebours', 'Compte à rebours']]
      .map(([k, l]) => `<button class="btn ${vue === k ? '' : 'clair'} petit" data-vue="${k}">${l}</button>`).join('');
    document.querySelectorAll('[data-vue]').forEach(b => b.onclick = () => act('admin_ecran', {vue: {vue: b.dataset.vue}}));

    // vote : en cours, sinon annoncé, sinon le prochain à venir ; le dernier clos reste visible.
    const P = c.pause, $s = document.getElementById('seance');
    if (P) {
      const min = Math.max(0, Math.floor((Date.now() - new Date(P.debut)) / 60000));
      $s.className = 'carte suspendue';
      $s.innerHTML = `<h2>⏸ Séance suspendue</h2><p>Depuis <b>${heure(P.debut)}</b> · ${min} min${P.duree ? ` · reprise prévue à <b>${heure(new Date(P.debut).getTime() + P.duree * 60000)}</b>` : ''}</p>
        <p class="petit muted" style="margin:4px 0 12px">L’écran de la salle affiche « Séance suspendue ». L’heure de reprise sera inscrite au procès-verbal.</p>
        <button class="btn geant large" id="reprise">▶ Reprendre la séance</button>`;
      document.getElementById('reprise').onclick = () => act('admin_reprise', {}, 'Séance reprise');
    } else {
      $s.className = 'carte';
      $s.innerHTML = `<div class="ligne" style="justify-content:space-between"><h2 style="margin:0">Séance</h2>${choixPause ? '' : '<button class="btn orange" id="pause">⏸ Suspendre la séance</button>'}</div>
        ${choixPause ? `<p class="petit" style="margin:10px 0 8px">Durée prévue de la suspension :</p><div class="ligne">${[5, 10, 15, 30].map(m => `<button class="btn clair" data-pause="${m}">${m} min</button>`).join('')}
          <button class="btn clair" data-pause="0">Sans durée</button><button class="btn clair petit" id="pauseno">Annuler</button></div>` : ''}`;
      if (!choixPause) document.getElementById('pause').onclick = () => { choixPause = true; rendre(); };
      else {
        document.getElementById('pauseno').onclick = () => { choixPause = false; rendre(); };
        document.querySelectorAll('[data-pause]').forEach(b => b.onclick = () => { choixPause = false; act('admin_pause', {duree: +b.dataset.pause || null}, 'Séance suspendue'); });
      }
    }
    // la diapositive de vote désigne le vote à ouvrir ; sinon : en cours, annoncé, puis le prochain à venir
    const enCours = rs.find(x => x.statut === 'ouvert');
    const r = enCours || (lie && lie.statut !== 'clos' ? lie : null) || rs.find(x => x.statut === 'annonce') || rs.find(x => x.statut === 'brouillon');
    const dernier = lie && lie.statut === 'clos' && !enCours ? lie : [...rs].filter(x => x.statut === 'clos').sort((a, b) => (b.clos_le || '').localeCompare(a.clos_le || ''))[0];
    let h = '<h2>Vote</h2>';
    if (r) {
      if (lie && r === lie && r.statut !== 'ouvert') h += '<div class="alerte ok" style="margin-bottom:8px">C’est le moment de ce vote : ouvrez-le quand la présentation est terminée.</div>';
      h += `<p class="petit muted">${r.statut === 'ouvert' ? 'Vote en cours' : r.statut === 'annonce' ? 'Vote annoncé' : 'Prochain vote'} · ${r.secret ? '🔒 scrutin secret' : 'vote nominatif'}</p><h3 style="font-size:20px;margin:4px 0 10px">${esc(r.titre)}</h3>`;
      if (r.statut === 'ouvert') {
        const pct = r.voix_attendues ? Math.round(r.bulletins / r.voix_attendues * 100) : 0;
        h += `<div class="barre" style="height:18px"><div style="width:${pct}%"></div></div><p style="margin:6px 0 12px"><b style="font-size:22px">${r.bulletins} / ${r.voix_attendues}</b> voix</p>
          ${resteAVoter(r)}<button class="btn rouge geant large" data-st="clos" data-id="${r.id}">Clore le vote</button>`;
      } else {
        h += `${r.statut === 'annonce' ? `<p class="petit">Demandes de scrutin secret : <b>${r.demandes}</b></p>` : ''}<div class="ligne" style="margin-top:8px">
          ${r.statut === 'brouillon' ? `<button class="btn orange geant" data-st="annonce" data-id="${r.id}">Annoncer</button>` : ''}<button class="btn geant" data-st="ouvert" data-id="${r.id}">Ouvrir le vote</button></div>`;
      }
    } else h += '<p class="muted">Tous les votes sont terminés.</p>';
    if (dernier && (!r || r.statut !== 'ouvert')) {
      let res;
      if (dernier.type === 'simple') { const s = R.simple(dernier.resultats); res = `<b>${s.adoptee ? '✅ Adoptée' : '❌ Rejetée'}</b> · Pour ${s.pour} · Contre ${s.contre} · Abst. ${s.abst}`; }
      else { const e = R.election(dernier.resultats, dernier.nb_choix); res = 'Élus : ' + e.classement.filter(o => o.elu).map(o => esc(o.libelle) + ' (' + o.voix + ')').join(', ') + (e.egalite ? (e.departage ? ' · égalité départagée à l’ancienneté' : ' · égalité à trancher') : ''); }
      h += `<div class="encadre" style="margin-top:14px"><p class="petit muted">Dernier résultat</p><p><b>${esc(dernier.titre)}</b></p><p class="petit">${res}</p>
        <p style="margin-top:8px"><button class="btn clair petit" data-res="${dernier.id}">Afficher à l’écran</button></p></div>`;
    }
    document.getElementById('vote').innerHTML = h;
    if (c.pause) document.querySelectorAll('#vote [data-st]').forEach(b => { b.disabled = true; b.title = 'Reprenez la séance pour ouvrir un vote'; });
    document.querySelectorAll('[data-st]').forEach(b => b.onclick = () => {
      const id = +b.dataset.id, st = b.dataset.st, x = rs.find(y => y.id === id);
      if (st === 'clos' && x.bulletins < x.voix_attendues && !confirm(`${x.voix_attendues - x.bulletins} voix n’ont pas encore voté. Clore quand même ?`)) return;
      act('admin_resolution_statut', {i: id, statut: st}, {annonce: 'Vote annoncé', ouvert: 'Vote ouvert', clos: 'Vote clos'}[st]);
    });
    document.querySelectorAll('[data-res]').forEach(b => b.onclick = () => act('admin_ecran', {vue: {vue: 'resultat', resolution_id: +b.dataset.res}}));

    const q = D.quorum;
    document.getElementById('quorum').innerHTML = `<h2>Présence</h2><p><b>${q.voix}</b> voix (${q.presents} présents, ${q.representes} représenté${q.representes > 1 ? 's' : ''}) · quorum ${q.seuil} ${q.atteint ? '✅' : '⏳'}</p>`;

    const ouverte = !!c.parole_ouverte, qs = D.questions.filter(x => x.statut === 'attente' || x.statut === 'parole');
    document.getElementById('quest').innerHTML = `<div class="ligne" style="justify-content:space-between"><h2 style="margin:0">Questions (${qs.filter(x => x.statut === 'attente').length})</h2>
      <button class="btn ${ouverte ? 'clair' : 'orange'}" id="par">${ouverte ? 'Fermer la parole' : 'Questions diverses : ouvrir la parole'}</button></div>
      ${qs.map(x => `<div class="vote-carte ${x.statut === 'parole' ? 'ouvert' : ''}"><div class="ligne" style="justify-content:space-between"><b>${esc(x.auteur)}</b><span class="tag">${esc(x.theme)}</span></div><p class="petit" style="margin:4px 0">${esc(x.texte)}</p>
        ${x.statut === 'parole' ? `<button class="btn clair petit" data-fin="${x.id}">Terminer</button>` : `<button class="btn petit" data-par="${x.id}" ${ouverte ? '' : 'disabled'}>🎤 Donner la parole</button>`}</div>`).join('') || '<p class="muted petit" style="margin-top:8px">Aucune question en attente.</p>'}`;
    document.getElementById('par').onclick = () => act('admin_parole', {ouverte: !ouverte});
    document.querySelectorAll('[data-par]').forEach(b => b.onclick = () => act('admin_question', {i: +b.dataset.par, statut: 'parole', reponse: null}));
    document.querySelectorAll('[data-fin]').forEach(b => b.onclick = () => act('admin_question', {i: +b.dataset.fin, statut: 'traitee', reponse: null}));
  }
  async function charger() { try { const n = seq, r = await S.appel('admin_seance'); if (n !== seq || occupe) return; D = r; if (!document.getElementById('vote')) squelette(); rendre(); } catch (e) {} }
  S.exiger($page, () => { charger(); setInterval(charger, 2000); });
})();
