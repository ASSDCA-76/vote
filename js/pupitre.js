// Pupitre du président (tablette) : diapositives, vote en cours, parole.
(function () {
  const {esc} = window.VOTE;
  const S = window.SESSION, R = window.RESULTATS;
  const $page = document.getElementById('page');
  let D = null, imageId = null, occupe = false;

  function squelette() {
    $page.innerHTML = `<div class="deux"><div>
        <section class="carte"><img id="apercu" alt="Diapositive à l’écran"><div class="ligne" style="justify-content:space-between;margin-top:10px">
          <button class="btn geant clair" id="prec">◀ Précédente</button><span id="num" class="muted"></span><button class="btn geant" id="suiv">Suivante ▶</button></div>
          <div class="ligne" style="margin-top:10px" id="vues"></div></section>
        <section class="carte" id="quest"></section></div>
      <div><section class="carte" id="vote"></section><section class="carte" id="quorum"></section></div></div>`;
    document.getElementById('prec').onclick = () => aller(-1);
    document.getElementById('suiv').onclick = () => aller(1);
  }
  async function act(fn, args, ok) { if (occupe) return; occupe = true; await S.faire(fn, args, ok); occupe = false; charger(); }
  function aller(pas) {
    const d = D.diapos; if (!d.length) return S.toast('Aucune diapositive chargée (régie > Écran et diapositives).', true);
    const i = d.findIndex(x => x.id === D.config.diapo), n = Math.max(0, Math.min(d.length - 1, (i < 0 ? -1 : i) + pas));
    act('admin_diapo', {i: d[n].id});
  }
  async function rendre() {
    const c = D.config, vue = (c.ecran || {}).vue, d = D.diapos, i = d.findIndex(x => x.id === c.diapo);
    document.getElementById('num').textContent = d.length ? `Diapositive ${i + 1} / ${d.length}${vue !== 'diapo' ? ' · écran sur « ' + vue + ' »' : ''}` : 'Aucune diapositive';
    document.getElementById('apercu').style.visibility = c.diapo ? 'visible' : 'hidden';
    if (c.diapo && c.diapo !== imageId) { imageId = c.diapo; try { const im = await S.appel('admin_diapo_image', {i: c.diapo}); if (/^data:image\/(jpeg|png);base64,/.test(im || '')) document.getElementById('apercu').src = im; } catch (e) {} }
    document.getElementById('vues').innerHTML = [['diapo', 'Diapositives'], ['quorum', 'Quorum'], ['bilan', 'Bilan'], ['rebours', 'Compte à rebours']]
      .map(([k, l]) => `<button class="btn ${vue === k ? '' : 'clair'} petit" data-vue="${k}">${l}</button>`).join('');
    document.querySelectorAll('[data-vue]').forEach(b => b.onclick = () => act('admin_ecran', {vue: {vue: b.dataset.vue}}));

    // vote : en cours, sinon annoncé, sinon le prochain à venir ; le dernier clos reste visible.
    const rs = D.resolutions, r = rs.find(x => x.statut === 'ouvert') || rs.find(x => x.statut === 'annonce') || rs.find(x => x.statut === 'brouillon');
    const dernier = [...rs].filter(x => x.statut === 'clos').sort((a, b) => (b.clos_le || '').localeCompare(a.clos_le || ''))[0];
    let h = '<h2>Vote</h2>';
    if (r) {
      h += `<p class="petit muted">${r.statut === 'ouvert' ? 'Vote en cours' : r.statut === 'annonce' ? 'Vote annoncé' : 'Prochain vote'} · ${r.secret ? '🔒 scrutin secret' : 'vote nominatif'}</p><h3 style="font-size:20px;margin:4px 0 10px">${esc(r.titre)}</h3>`;
      if (r.statut === 'ouvert') {
        const pct = r.voix_attendues ? Math.round(r.bulletins / r.voix_attendues * 100) : 0;
        h += `<div class="barre" style="height:18px"><div style="width:${pct}%"></div></div><p style="margin:6px 0 12px"><b style="font-size:22px">${r.bulletins} / ${r.voix_attendues}</b> voix</p>
          <button class="btn rouge geant large" data-st="clos" data-id="${r.id}">Clore le vote</button>`;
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
  async function charger() { try { D = await S.appel('admin_seance'); if (!document.getElementById('vote')) squelette(); rendre(); } catch (e) {} }
  S.exiger($page, () => { charger(); setInterval(charger, 2000); });
})();
