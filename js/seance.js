// Régie : résolutions et votes, bulletins papier, questions, écran et diapositives, état de la séance, procès-verbal.
(function () {
  const {esc, C} = window.VOTE;
  const S = window.SESSION, R = window.RESULTATS;
  const $page = document.getElementById('page'), $modal = document.getElementById('modal');
  let D = null, onglet = 'votes', pause = false;
  const fermer = () => { $modal.innerHTML = ''; pause = false; };
  const fmtH = iso => iso ? new Date(iso).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}) : '';
  const ONGLETS = [['votes', 'Votes'], ['correspondance', 'Par correspondance'], ['questions', 'Questions'], ['ecran', 'Écran et diapositives'], ['seance', 'Séance']];
  const ETATS = {preparation: 'Préparation', accueil: 'Accueil ouvert', seance: 'Séance en cours', cloture: 'Séance close'};

  function squelette() {
    $page.innerHTML = `<section class="carte" id="bandeau"></section><nav class="onglets">${ONGLETS.map(([k, l]) => `<button data-o="${k}" class="${k === onglet ? 'actif' : ''}">${l}</button>`).join('')}</nav><div id="contenu"></div>`;
    $page.querySelectorAll('nav button').forEach(b => b.onclick = () => { onglet = b.dataset.o; $page.querySelectorAll('nav button').forEach(x => x.classList.toggle('actif', x === b)); rendre(true); });
  }
  function bandeau() {
    const q = D.quorum, e = D.config.etat;
    document.getElementById('bandeau').innerHTML = `<div class="ligne" style="justify-content:space-between"><div><h2 style="margin:0">${esc(ETATS[e] || e)}</h2>
      <p class="petit muted">${q.presents} présents · ${q.representes} représenté${q.representes > 1 ? 's' : ''}${q.correspondance ? ' · ' + q.correspondance + ' par correspondance' : ''} · <b>${q.voix} voix</b> · quorum ${q.seuil} ${q.atteint ? '✅' : '⏳'} · émargement ${q.clos ? '🔒 clôturé à ' + fmtH(q.clos) : 'ouvert'}</p></div>
      <span class="pastille">${D.questions.filter(x => x.statut === 'attente').length} question(s) en attente</span></div>`;
  }
  // Ne pas redessiner pendant une saisie (champ actif) ou une fenêtre ouverte.
  function rendre(force) {
    if (!D) return; bandeau();
    const c = document.getElementById('contenu');
    if (!force && (pause || (c.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)))) return;
    // garde les volets ouverts, cases cochées et listes choisies d'un rafraîchissement à l'autre
    const ouverts = new Set([...c.querySelectorAll('details[data-k][open]')].map(d => d.dataset.k));
    const coches = new Set([...c.querySelectorAll('input[type=checkbox]:checked,input[type=radio]:checked')].map(i => (i.closest('[data-rid]') || {dataset: {}}).dataset.rid + i.name + ':' + i.value));
    const listes = Object.fromEntries([...c.querySelectorAll('select[name]')].map(x => [(x.closest('[data-rid]') || {dataset: {}}).dataset.rid + x.name, x.value]));
    const avant = c.innerHTML !== '';
    ({votes, correspondance, questions, ecran, seance})[onglet](c);
    if (avant && !force) {
      c.querySelectorAll('details[data-k]').forEach(d => { if (ouverts.has(d.dataset.k)) d.open = true; });
      c.querySelectorAll('input[type=checkbox],input[type=radio]').forEach(i => { const k = (i.closest('[data-rid]') || {dataset: {}}).dataset.rid + i.name + ':' + i.value; if (coches.has(k)) i.checked = true; });
      c.querySelectorAll('select[name]').forEach(x => { const k = (x.closest('[data-rid]') || {dataset: {}}).dataset.rid + x.name; if (listes[k]) x.value = listes[k]; });
    }
  }
  async function charger() { try { D = await S.appel('admin_seance'); if (!document.getElementById('bandeau')) squelette(); rendre(); } catch (e) {} }
  async function act(fn, args, ok) { const r = await S.faire(fn, args, ok); await charger(); rendre(true); return r; }

  // ---------------------------------------------------------------- votes
  function blocResultat(r) {
    const res = r.resultats;
    if (r.type === 'simple') {
      const s = R.simple(res);
      return `<p style="margin-top:8px"><b>${s.adoptee ? '✅ Adoptée' : '❌ Rejetée'}</b> · Pour ${s.pour} · Contre ${s.contre} · Abstention ${s.abst} · ${s.bulletins} bulletin(s)</p>`;
    }
    const e = R.election(res, r.nb_choix);
    return `<ol style="margin:8px 0 0;padding-left:20px">${e.classement.map(o => `<li>${esc(o.libelle)} : <b>${o.voix}</b>${o.elu ? (o.anciennete ? ' · élu(e) à l’ancienneté' : ' · élu(e)') : ''}${o.egalite && !o.elu ? ' · égalité' : ''}</li>`).join('')}</ol>
      <p class="petit muted">${e.bulletins} bulletin(s) dont ${e.blancs} blanc(s)${e.note ? ' · ' + esc(e.note) : ''}</p>`;
  }
  function choixHtml(r, nomChamp) {
    const max = r.type === 'simple' ? 1 : r.nb_choix;
    return r.resultats.options.map(o => `<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 10px 4px 0"><input type="${max === 1 ? 'radio' : 'checkbox'}" name="${nomChamp}" value="${o.id}">${esc(o.libelle)}</label>`).join('');
  }
  const lireChoix = (scope, nomChamp) => [...scope.querySelectorAll(`[name="${nomChamp}"]:checked`)].map(x => +x.value);

  function votes(c) {
    const rs = D.resolutions;
    c.innerHTML = `<section class="carte"><div class="ligne" style="justify-content:space-between"><h2 style="margin:0">Résolutions et votes</h2>
      <div class="ligne"><button class="btn petit" id="nouv">+ Nouvelle résolution</button><button class="btn clair petit" id="essai">+ Vote d’essai</button>${rs.length ? '' : '<button class="btn clair petit" id="odj">Préparer depuis l’ordre du jour</button>'}</div></div>
      ${rs.length ? '' : '<p class="muted petit" style="margin-top:10px">Aucune résolution : préparez-les avant l’assemblée.</p>'}
      <div id="lv">${rs.map(r => carteVote(r)).join('')}</div></section>`;
    document.getElementById('nouv').onclick = () => edition({type: 'simple', secret: false});
    document.getElementById('essai').onclick = () => act('admin_resolution_enregistrer', {r: {titre: 'Votre téléphone est-il prêt ?', description: 'Vote d’essai, non comptabilisé', type: 'simple', secret: true, essai: true, ordre: 0}}, 'Vote d’essai ajouté');
    const odj = document.getElementById('odj'); if (odj) odj.onclick = preparerOdj;
    c.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      const id = +b.dataset.id, a = b.dataset.act, r = rs.find(x => x.id === id);
      if (a === 'modifier') return edition(r);
      if (a === 'supprimer') return confirm('Supprimer « ' + r.titre + ' » ?') && act('admin_resolution_supprimer', {i: id}, 'Supprimée');
      if (a === 'secret') return act('admin_resolution_secret', {i: id, secret: !r.secret}, r.secret ? 'Vote nominatif' : 'Scrutin secret');
      if (a === 'zero') return confirm('Remettre ce vote à zéro ? Les bulletins déjà reçus seront effacés.') && act('admin_resolution_statut', {i: id, statut: 'brouillon'}, 'Vote remis à zéro');
      if (a === 'clos' && r.bulletins < r.voix_attendues && !confirm(`${r.voix_attendues - r.bulletins} voix n’ont pas encore voté. Clôturer quand même ?`)) return;
      if (a === 'afficher') return act('admin_ecran', {vue: {vue: 'resultat', resolution_id: id}}, 'Résultat affiché à l’écran');
      act('admin_resolution_statut', {i: id, statut: a}, {annonce: 'Vote annoncé sur les téléphones', ouvert: 'Vote ouvert', clos: 'Vote clos'}[a]);
    });
    // bulletins papier
    c.querySelectorAll('[data-papn]').forEach(b => b.onclick = async () => {
      const id = +b.dataset.papn, box = b.closest('.vote-carte'), mid = +box.querySelector('[name="papn_m"]').value;
      if (!mid) return S.toast('Choisissez l’adhérent.', true);
      act('admin_papier_nominatif', {rid: id, i: mid, choix: lireChoix(box, 'papn_c')}, 'Bulletin papier enregistré');
    });
    c.querySelectorAll('[data-papd]').forEach(b => b.onclick = () => {
      const id = +b.dataset.papd, box = b.closest('.vote-carte'), ids = [...box.querySelectorAll('[name="papd"]:checked')].map(x => +x.value);
      if (!ids.length) return S.toast('Cochez les adhérents qui ont déposé un bulletin.', true);
      act('admin_papier_deposants', {rid: id, ids}, ids.length + ' déposant(s) noté(s) : saisissez maintenant les bulletins');
    });
    c.querySelectorAll('[data-papb]').forEach(b => b.onclick = () => {
      const id = +b.dataset.papb, box = b.closest('.vote-carte'), r = rs.find(x => x.id === id), ch = lireChoix(box, 'papb_c');
      if (r.type === 'simple' && ch.length !== 1) return S.toast('Choisissez la réponse du bulletin.', true);
      act('admin_papier_bulletin', {rid: id, choix: ch}, 'Bulletin saisi');
    });
  }
  // ---------------------------------------------------------------- votes par correspondance (règlement intérieur, article 8)
  function correspondance(c) {
    const nom = m => m.nom + ' ' + m.prenom;
    const faits = D.membres.filter(m => m.correspondance);
    const possibles = D.membres.filter(m => !m.correspondance && !m.present && !m.mandataire_id);
    const points = D.resolutions.filter(r => !r.essai && (r.statut === 'brouillon' || r.statut === 'annonce'));
    c.innerHTML = `<section class="carte"><h2>Votes par correspondance</h2>
      <p class="petit muted">Saisissez chaque formulaire reçu au plus tard la veille de l’assemblée, après la répétition. Le membre ne pourra plus voter en séance ni donner pouvoir. Ses choix sont versés dans le décompte à l’ouverture de chaque vote, puis effacés.</p>
      <h3 style="margin-top:14px">${faits.length} membre(s) ont voté par correspondance</h3>
      ${faits.length ? `<div style="margin-top:6px">${faits.map(m => `<div class="ligne-m"><b style="flex:1">${esc(nom(m))}</b><button class="btn clair petit" data-retcorr="${m.id}">Retirer</button></div>`).join('')}</div>` : '<p class="muted petit">Aucun pour l’instant.</p>'}
    </section>
    <section class="carte" data-rid="corr"><h2>Saisir un formulaire</h2>
      ${points.length ? `<label class="champ" style="max-width:420px">Adhérent<select name="corr_m"><option value="">Choisir…</option>${possibles.map(m => `<option value="${m.id}">${esc(nom(m))}</option>`).join('')}</select></label>
      ${points.map(r => `<div class="vote-carte" style="margin-top:12px"><b>${esc(r.titre)}</b>${r.type === 'election' ? ` <span class="petit muted">· ${r.nb_choix} choix au plus</span>` : ''}
        <div style="margin-top:4px">${choixHtml(r, 'corr_' + r.id)}${r.type === 'election' ? `<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 10px 4px 0"><input type="checkbox" name="corrb_${r.id}" value="1">Bulletin blanc</label>` : ''}</div>
        <p class="petit muted">Rien de coché : le membre ne s’est pas exprimé sur ce point.</p></div>`).join('')}
      <div class="ligne" style="margin-top:12px"><button class="btn" id="corr_ok">Enregistrer le vote par correspondance</button></div>`
      : '<p class="muted petit">Aucune résolution à venir : créez d’abord les résolutions dans l’onglet Votes.</p>'}</section>`;
    c.querySelectorAll('[data-retcorr]').forEach(b => b.onclick = () => confirm('Retirer ce vote par correspondance ?') && act('admin_correspondance_retirer', {i: +b.dataset.retcorr}, 'Vote par correspondance retiré'));
    const ok = document.getElementById('corr_ok');
    if (ok) ok.onclick = () => {
      const box = c.querySelector('[data-rid="corr"]'), i = +box.querySelector('[name="corr_m"]').value;
      if (!i) return S.toast('Choisissez l’adhérent.', true);
      const votes = points.map(r => ({rid: r.id, choix: lireChoix(box, 'corr_' + r.id), blanc: !!box.querySelector(`[name="corrb_${r.id}"]:checked`)}))
        .filter(v => v.choix.length || v.blanc).map(v => ({rid: v.rid, choix: v.blanc ? [] : v.choix}));
      if (!votes.length) return S.toast('Aucun choix coché sur ce formulaire.', true);
      act('admin_correspondance', {i, votes}, 'Vote par correspondance enregistré');
    };
  }
  function carteVote(r) {
    const tags = `<span class="tag">${r.essai ? 'essai' : r.type === 'simple' ? 'résolution' : 'élection · ' + r.nb_choix + ' siège(s)'}</span> <span class="tag">${r.secret ? '🔒 secret' : 'nominatif'}</span>`;
    let actions = '', detail = '';
    if (r.statut === 'brouillon') actions = `<button class="btn clair petit" data-act="modifier" data-id="${r.id}">Modifier</button><button class="btn clair petit" data-act="secret" data-id="${r.id}">${r.secret ? 'Passer en nominatif' : 'Passer en secret'}</button>
      <button class="btn orange petit" data-act="annonce" data-id="${r.id}">Annoncer</button><button class="btn petit" data-act="ouvert" data-id="${r.id}">Ouvrir le vote</button><button class="btn clair petit" data-act="supprimer" data-id="${r.id}">Supprimer</button>`;
    if (r.statut === 'annonce') { actions = `<button class="btn petit" data-act="ouvert" data-id="${r.id}">Ouvrir le vote</button><button class="btn clair petit" data-act="secret" data-id="${r.id}">${r.secret ? 'Passer en nominatif' : 'Passer en secret'}</button><button class="btn clair petit" data-act="zero" data-id="${r.id}">Annuler l’annonce</button>`;
      detail = `<p class="petit" style="margin-top:6px">Demandes de scrutin secret : <b>${r.demandes}</b> (un quart des présents suffit).</p>`; }
    if (r.statut === 'ouvert') {
      const pct = r.voix_attendues ? Math.round(r.bulletins / r.voix_attendues * 100) : 0, rest = r.restants || [], papier = rest.filter(x => x.sans_telephone);
      actions = `<button class="btn rouge petit" data-act="clos" data-id="${r.id}">Clore le vote</button>`;
      detail = `<div class="barre" style="margin-top:10px"><div style="width:${pct}%"></div></div><p class="petit" style="margin-top:4px"><b>${r.bulletins} / ${r.voix_attendues}</b> voix exprimées</p>
        ${rest.length ? `<details data-k="rest${r.id}" style="margin-top:6px"><summary class="petit">Reste à voter (${rest.length})</summary><p class="petit muted">${rest.map(x => esc(x.nom) + (x.sans_telephone ? ' 📝' : '')).join(' · ')}</p></details>` : ''}
        <details data-k="pap${r.id}" style="margin-top:6px" ${papier.length || r.papier_saisis < r.papier_attendus ? 'open' : ''}><summary class="petit"><b>Bulletins papier</b>${papier.length ? ` (${papier.length} adhérent(s) sans téléphone)` : ''}</summary>
        ${!r.secret ? `<div class="ligne" style="margin-top:6px"><select name="papn_m" style="border:1px solid #D0D5DD;border-radius:8px;padding:6px"><option value="">Adhérent…</option>${rest.map(x => `<option value="${x.id}">${esc(x.nom)}</option>`).join('')}</select></div>
            <div>${choixHtml(r, 'papn_c')}</div><button class="btn petit" data-papn="${r.id}">Enregistrer ce bulletin</button>`
          : `<p class="petit" style="margin-top:6px">1. Cochez qui a déposé un bulletin dans l’urne :</p><div>${rest.map(x => `<label style="display:inline-flex;gap:6px;margin:3px 10px 3px 0"><input type="checkbox" name="papd" value="${x.id}" ${x.sans_telephone ? 'checked' : ''}>${esc(x.nom)}</label>`).join('')}</div>
            <button class="btn clair petit" data-papd="${r.id}">Noter les déposants</button>
            <p class="petit" style="margin-top:8px">2. Saisissez chaque bulletin de l’urne, sans nom (${r.papier_saisis} / ${r.papier_attendus}) :</p><div>${choixHtml(r, 'papb_c')}</div>
            <button class="btn petit" data-papb="${r.id}" ${r.papier_saisis >= r.papier_attendus ? 'disabled' : ''}>Saisir ce bulletin</button>`}</details>`;
    }
    if (r.statut === 'clos') { actions = `<button class="btn clair petit" data-act="afficher" data-id="${r.id}">Afficher à l’écran</button><button class="btn clair petit" data-act="zero" data-id="${r.id}">Remettre à zéro</button>`;
      detail = blocResultat(r) + `<p class="petit muted">Ouvert à ${fmtH(r.ouvert_le)}, clos à ${fmtH(r.clos_le)}</p>`; }
    return `<div class="vote-carte ${r.statut}" data-rid="${r.id}"><div class="ligne" style="justify-content:space-between"><div><b>${r.essai ? '' : r.ordre + '. '}${esc(r.titre)}</b> ${tags}</div>
      <span class="pastille ${r.statut === 'clos' ? 'ok' : r.statut === 'ouvert' ? 'ok' : ''}">${{brouillon: 'à venir', annonce: 'annoncé', ouvert: 'vote en cours', clos: 'clos'}[r.statut]}</span></div>
      ${r.description ? `<p class="petit muted">${esc(r.description)}</p>` : ''}${detail}<div class="ligne" style="margin-top:8px">${actions}</div></div>`;
  }
  function edition(r) {
    pause = true;
    const cands = r.id && r.type === 'election' ? r.resultats.options.map(o => o.libelle).join('\n') : '';
    $modal.innerHTML = `<div class="modal"><form class="carte" id="fe" style="max-width:560px"><h2>${r.id ? 'Modifier' : 'Nouvelle'} résolution</h2>
      <label class="champ" style="margin-top:10px">Titre<input name="titre" value="${esc(r.titre || '')}" required></label>
      <label class="champ" style="margin-top:10px">Texte de la résolution (facultatif)<textarea name="description" rows="3">${esc(r.description || '')}</textarea></label>
      <div class="grille2" style="margin-top:10px"><label class="champ">Type<select name="type"><option value="simple">Pour / Contre / Abstention</option><option value="election" ${r.type === 'election' ? 'selected' : ''}>Élection (candidats)</option></select></label>
      <label class="champ">Ordre<input name="ordre" type="number" value="${r.ordre != null ? r.ordre : ''}"></label></div>
      <div id="el" ${r.type === 'election' ? '' : 'hidden'}><label class="champ" style="margin-top:10px">Nombre de sièges (choix possibles par bulletin)<input name="nb_choix" type="number" min="1" value="${r.nb_choix || 1}"></label>
      <label class="champ" style="margin-top:10px">Candidats (un par ligne)<textarea name="candidats" rows="6">${esc(cands)}</textarea></label></div>
      <label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" name="secret" ${r.secret ? 'checked' : ''}> Scrutin secret</label>
      <div class="ligne" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn clair" id="an">Annuler</button><button class="btn">Enregistrer</button></div></form></div>`;
    const f = document.getElementById('fe');
    f.type.onchange = () => { document.getElementById('el').hidden = f.type.value !== 'election'; if (f.type.value === 'election') f.secret.checked = true; };
    document.getElementById('an').onclick = fermer;
    f.onsubmit = async e => {
      e.preventDefault();
      const ok = await S.faire('admin_resolution_enregistrer', {r: {id: r.id || null, titre: f.titre.value, description: f.description.value, type: f.type.value,
        ordre: f.ordre.value === '' ? null : +f.ordre.value, nb_choix: +f.nb_choix.value || 1, secret: f.secret.checked,
        candidats: f.candidats.value.split('\n').map(x => x.trim()).filter(Boolean)}}, 'Enregistré');
      if (ok) { fermer(); await charger(); rendre(true); }
    };
  }
  async function preparerOdj() {
    if (!confirm('Créer les résolutions à partir de l’ordre du jour ? Vous pourrez ensuite les modifier (candidats de l’élection, textes…).')) return;
    const odj = D.config.odj || []; let ordre = 0;
    for (const p of odj) {
      if (/questions diverses/i.test(p)) continue;
      if (/^les projets/i.test(p)) continue;
      ordre++;
      const el = /élection|election/i.test(p);
      await S.appel('admin_resolution_enregistrer', {r: {titre: p.replace(/ et approbation$/i, '').replace(/^Rapport/, 'Approbation du rapport').replace(/^Budget/, 'Approbation du budget'),
        type: el ? 'election' : 'simple', secret: /conseil d’administration/i.test(p), ordre, nb_choix: el ? (/vérificateurs/i.test(p) ? 2 : 5) : 1,
        candidats: el ? ['Candidat 1', 'Candidat 2'] : []}}).catch(e => S.toast(e.message, true));
    }
    S.toast('Résolutions créées : complétez les candidats des élections'); await charger(); rendre(true);
  }

  // ---------------------------------------------------------------- questions
  function questions(c) {
    const qs = D.questions, ouverte = !!D.config.parole_ouverte;
    c.innerHTML = `<section class="carte"><div class="ligne" style="justify-content:space-between"><h2 style="margin:0">Questions des adhérents</h2>
        <button class="btn ${ouverte ? 'clair' : 'orange'} petit" id="parole">${ouverte ? 'Fermer la parole' : 'Ouvrir la parole (questions diverses)'}</button></div>
      <p class="petit muted" style="margin-top:6px">Les adhérents posent leurs questions à tout moment ; la parole est donnée aux questions diverses. Notez ici la réponse apportée : elle figurera au procès-verbal.</p>
      <div id="lq">${qs.length ? qs.map(q => `<div class="vote-carte ${q.statut === 'parole' ? 'ouvert' : ''}"><div class="ligne" style="justify-content:space-between"><div><b>${esc(q.auteur || 'Question de la salle')}</b> <span class="tag">${esc(q.theme)}</span></div>
          <span class="pastille ${q.statut === 'traitee' ? 'ok' : q.statut === 'parole' ? 'att' : ''}">${{attente: 'en attente', parole: '🎤 a la parole', traitee: 'traitée'}[q.statut]}</span></div>
          <p style="margin:6px 0">${esc(q.texte)}</p>
          <label class="champ">Réponse apportée<textarea rows="2" data-rep="${q.id}">${esc(q.reponse)}</textarea></label>
          <div class="ligne" style="margin-top:6px">${q.statut === 'attente' ? `<button class="btn petit" data-par="${q.id}" ${ouverte ? '' : 'disabled'}>Donner la parole</button>` : ''}
          ${q.statut !== 'traitee' ? `<button class="btn clair petit" data-tr="${q.id}">Marquer traitée</button>` : ''}<button class="btn clair petit" data-sv="${q.id}">Enregistrer la réponse</button></div></div>`).join('') : '<p class="muted petit" style="margin-top:10px">Aucune question pour l’instant.</p>'}</div></section>
      <form class="carte" id="fq"><h3>Ajouter une question posée oralement</h3><div class="grille2" style="margin-top:8px"><label class="champ">Auteur<input name="auteur"></label><label class="champ">Thème<input name="theme"></label></div>
      <label class="champ" style="margin-top:8px">Question<textarea name="texte" rows="2" required></textarea></label><p style="margin-top:8px"><button class="btn clair">Ajouter</button></p></form>`;
    document.getElementById('parole').onclick = () => act('admin_parole', {ouverte: !ouverte}, ouverte ? 'Parole fermée' : 'Parole ouverte : l’écran affiche les questions');
    c.querySelectorAll('[data-par]').forEach(b => b.onclick = () => act('admin_question', {i: +b.dataset.par, statut: 'parole', reponse: null}, 'Parole donnée'));
    c.querySelectorAll('[data-tr]').forEach(b => b.onclick = () => act('admin_question', {i: +b.dataset.tr, statut: 'traitee', reponse: c.querySelector(`[data-rep="${b.dataset.tr}"]`).value}, 'Question traitée'));
    c.querySelectorAll('[data-sv]').forEach(b => b.onclick = () => act('admin_question', {i: +b.dataset.sv, statut: null, reponse: c.querySelector(`[data-rep="${b.dataset.sv}"]`).value}, 'Réponse enregistrée'));
    const f = document.getElementById('fq');
    f.onsubmit = e => { e.preventDefault(); act('admin_question_ajouter', {auteur: f.auteur.value, theme: f.theme.value, texte: f.texte.value}, 'Question ajoutée'); };
  }

  // ---------------------------------------------------------------- écran et diapositives
  async function ecran(c) {
    const cle = D.config.ecran_cle, lien = C.base + 'ecran.html#k=' + cle, vue = (D.config.ecran || {}).vue;
    const VUES = [['diapo', 'Diapositives', '🖼️', 'La présentation, pilotée au pupitre'], ['rebours', 'Compte à rebours', '⏱️', 'Avant l’ouverture de la séance'],
      ['quorum', 'Quorum', '👥', 'Présents, représentés, voix'], ['vote', 'Vote en cours', '🗳️', 'Participation et classement en direct'],
      ['questions', 'Questions', '🎤', 'Qui a la parole'], ['bilan', 'Bilan des votes', '✅', 'Adoptée ou rejetée, totaux'], ['titre', 'Titre de l’AG', '🏛️', 'Écran d’accueil de l’association']];
    c.innerHTML = `<section class="carte"><h2>Écran de la salle</h2><p class="petit">Sur le PC relié au vidéoprojecteur, ouvrez ce lien en plein écran (touche F11) :</p>
      <p class="petit" style="word-break:break-all;margin:6px 0"><a href="${esc(lien)}" target="_blank" rel="noopener">${esc(lien)}</a></p>
      <div class="ligne"><button class="btn clair petit" id="cp">Copier le lien</button><button class="btn clair petit" id="nk">Nouveau lien (l’ancien ne marche plus)</button></div>
      <h3 style="margin-top:16px">Afficher sur l’écran de la salle</h3><div class="vtuiles">${VUES.map(([k, l, ic, d]) => `<button class="vtuile ${vue === k ? 'on' : ''}" data-vue="${k}" aria-pressed="${vue === k}">
        <span class="vic">${ic}</span><span class="vtx"><b>${l}</b><small>${d}</small></span>${vue === k ? '<span class="vdirect">● À l’écran</span>' : ''}</button>`).join('')}</div></section>
      <section class="carte"><h2>Diapositives</h2><p class="petit">Enregistrez votre PowerPoint en PDF (Fichier > Exporter > PDF), puis choisissez-le ici. Chaque page devient une diapositive pilotée depuis le pupitre.</p>
      <p class="petit muted" style="margin-top:6px">${D.diapos.length} diapositive(s) chargée(s).</p>
      <div class="ligne" style="margin-top:8px"><input type="file" id="pdf" accept="application/pdf"></div><div id="prog" style="margin-top:8px"></div></section>
      ${diaposVote()}${reglagesGeneres()}${candidatsSection()}`;
    document.getElementById('cp').onclick = () => navigator.clipboard.writeText(lien).then(() => S.toast('Lien copié'));
    document.getElementById('nk').onclick = async () => { if (confirm('Créer un nouveau lien d’écran ?')) { await S.faire('admin_ecran_cle', {nouvelle: true}, 'Nouveau lien créé'); await charger(); rendre(true); } };
    c.querySelectorAll('[data-vue]').forEach(b => b.onclick = () => act('admin_ecran', {vue: {vue: b.dataset.vue}}, 'Écran mis à jour'));
    document.getElementById('pdf').onchange = e => e.target.files[0] && importerPdf(e.target.files[0]);
    c.querySelectorAll('[data-lier]').forEach(sel => sel.onchange = () => act('admin_diapo_lier', {i: +sel.dataset.lier, rid: sel.value ? +sel.value : null}, sel.value ? 'Diapositive de vote enregistrée' : 'Diapositive détachée'));
    c.querySelectorAll('[data-voir]').forEach(b => b.onclick = () => {
      const id = +b.dataset.voir, x = D.diapos.find(y => y.id === id); if (!VIGN.has(id)) return;
      pause = true;
      $modal.innerHTML = `<div class="modal" id="mv"><div class="carte" style="max-width:1100px;width:100%;padding:12px"><img src="${VIGN.get(id)}" alt="" style="width:100%;border-radius:10px;display:block">
        <div class="ligne" style="justify-content:space-between;margin-top:10px"><b>Diapositive ${x.ordre}</b><button class="btn clair petit" id="mvf">Fermer</button></div></div></div>`;
      document.getElementById('mvf').onclick = fermer; document.getElementById('mv').onclick = e => { if (e.target.id === 'mv') fermer(); };
    });
    if (D.diapos.length) chargerVignettes(c);
    brancherGeneres(c);
  }

  // Diapositives de vote : chacune est reliée à une résolution. Le pupitre propose d’ouvrir ce vote en arrivant dessus,
  // et une diapositive de bilan est ajoutée automatiquement après la dernière.
  function diaposVote() {
    const d = D.diapos, rs = D.resolutions;
    if (!d.length) return '';
    const nom = r => (r.essai ? 'Essai : ' : r.ordre + '. ') + r.titre;
    const pts = rs.filter(r => !r.essai).map(r => {
      const x = d.find(y => y.resolution_id === r.id);
      return `<span class="dpuce ${x ? 'ok' : 'ko'}">${x ? '✓' : '!'} ${esc(nom(r))}<small>${x ? 'diapositive ' + x.ordre : 'sans diapositive'}</small></span>`;
    }).join('');
    const carte = x => {
      const r = x.resolution_id ? rs.find(y => y.id === x.resolution_id) : null;
      const g = x.genre && GENRES[x.genre];
      if (g && x.genre !== 'vote') return `<div class="dcarte gen"><div class="dvign"><span class="dgen"><i>${g[0]}</i>${g[1]}<small>générée par l’application</small></span><span class="dnum">${x.ordre}</span></div>
        <div class="dpied"><span class="dtitre muted">Repère du PowerPoint, remplacé à l’écran par une diapositive animée</span></div></div>`;
      return `<div class="dcarte ${r ? 'vote' : ''}">
        ${g ? `<div class="dvign"><span class="dgen vote"><i>🗳️</i>${r ? esc(nom(r)) : 'Vote'}<small>annonce et vote générés</small></span><span class="dnum">${x.ordre}</span></div>`
          : `<button class="dvign" data-voir="${x.id}" title="Agrandir"><img data-vign="${x.id}" alt="Diapositive ${x.ordre}" ${VIGN.has(x.id) ? `src="${VIGN.get(x.id)}"` : ''}><span class="dnum">${x.ordre}</span>${r ? '<span class="dvote">🗳️ Vote</span>' : ''}</button>`}
        <div class="dpied">${r ? `<b class="dtitre">${esc(nom(r))}</b>` : '<span class="dtitre muted">Diapositive ordinaire</span>'}
          <select data-lier="${x.id}" aria-label="Vote annoncé par la diapositive ${x.ordre}"><option value="">— Aucun vote —</option>${rs.map(o =>
            `<option value="${o.id}" ${x.resolution_id === o.id ? 'selected' : ''}>${esc(nom(o))}</option>`).join('')}</select></div></div>`;
    };
    return `<section class="carte"><h2>Diapositives de vote</h2>
      <p class="petit muted">En arrivant sur une diapositive de vote, le pupitre propose d’ouvrir ce vote. Après la dernière diapositive, l’application affiche le bilan des votes.
        Dans le PowerPoint, les repères <b>[VOTE n]</b>, <b>[QUORUM]</b>, <b>[ODJ]</b>, <b>[CHIFFRES]</b>, <b>[CANDIDATS]</b>, <b>[RESULTATS]</b>, <b>[COMMENT VOTER]</b> et <b>[CLOTURE]</b> sont remplacés par des diapositives générées.</p>
      <div class="dpuces">${pts}</div>
      <div class="dgrille">${d.map(carte).join('')}
        <div class="dcarte bilan"><div class="dvign"><span class="dbilan">✔ Bilan des votes<small>généré par l’application</small></span><span class="dnum">fin</span></div>
          <div class="dpied"><span class="dtitre muted">Adoptée ou rejetée, totaux des voix</span></div></div></div></section>`;
  }
  // Réglages des diapositives générées : chiffres clés, remerciements, page de dons
  function reglagesGeneres() {
    const c = D.config;
    return `<section class="carte"><h2>Diapositives générées : contenu</h2>
      <div class="grille2"><label class="champ">Titre de la diapositive [CHIFFRES]<input id="g_ct" value="${esc(c.chiffres_titre || 'L’ASSDCA en chiffres')}"></label>
        <label class="champ">Page de dons (QR code sur [CLOTURE])<input id="g_don" placeholder="https://…" value="${esc(c.lien_don || '')}"></label></div>
      <label class="champ" style="margin-top:8px">Chiffres clés, un par ligne : <b>valeur | libellé</b> (6 au plus)<textarea id="g_ch" rows="5" placeholder="73 | bénévoles engagés&#10;1 250 | heures de secours">${esc(c.chiffres || '')}</textarea></label>
      <label class="champ" style="margin-top:8px">Message de remerciement [CLOTURE]<input id="g_mt" value="${esc(c.merci_texte || 'Merci de votre présence et de votre engagement à nos côtés.')}"></label>
      <div class="ligne" style="margin-top:10px"><button class="btn" id="g_ok">Enregistrer</button></div></section>`;
  }
  // Fiches des candidats : photo recadrée et courte présentation
  let FICHES = null;
  function candidatsSection() {
    const noms = [...new Set(D.resolutions.filter(r => r.type === 'election' && !r.essai).flatMap(r => ((r.resultats || {}).options || []).map(o => o.libelle)))];
    if (!noms.length) return '';
    const f = n => Object.values(FICHES || {}).find(x => norm(x.nom) === norm(n)) || {};
    return `<section class="carte"><h2>Candidats : photos et présentations</h2>
      <p class="petit muted">Affichées sur la diapositive [CANDIDATS], à l’annonce de l’élection et dans le classement en direct. Les photos sont effacées avec les données personnelles après l’AG.</p>
      ${FICHES === null ? '<p class="petit muted" style="margin-top:8px">Chargement…</p>' : `<div class="cgrille">${noms.map((n, i) => { const x = f(n); return `<div class="ccarte">
        <label class="cphoto" title="Choisir une photo">${x.photo ? `<img src="${x.photo}" alt="">` : '<span>📷<small>Ajouter une photo</small></span>'}<input type="file" accept="image/*" data-cph="${i}" hidden></label>
        <b>${esc(n)}</b><textarea data-ctx="${i}" rows="3" maxlength="400" placeholder="Présentation en une ou deux phrases">${esc(x.presentation || '')}</textarea>
        <div class="ligne"><button class="btn petit" data-cok="${i}">Enregistrer</button>${x.photo ? `<button class="btn clair petit" data-cdel="${i}">Retirer la photo</button>` : ''}</div></div>`; }).join('')}</div>`}</section>`;
  }
  async function chargerFiches() { try { FICHES = await S.appel('admin_candidats'); } catch (e) { FICHES = {}; } }
  // photo : recadrage carré centré, 480 px, JPEG
  function recadrer(fichier) {
    return new Promise((ok, ko) => {
      const im = new Image(), u = URL.createObjectURL(fichier);
      im.onload = () => { const c = Math.min(im.width, im.height), cv = document.createElement('canvas'); cv.width = cv.height = 480;
        cv.getContext('2d').drawImage(im, (im.width - c) / 2, (im.height - c) / 2.6, c, c, 0, 0, 480, 480); URL.revokeObjectURL(u);
        let q = 0.85, d = cv.toDataURL('image/jpeg', q); while (d.length > 380000 && q > 0.4) { q -= 0.1; d = cv.toDataURL('image/jpeg', q); } ok(d); };
      im.onerror = () => ko(new Error('Image illisible.')); im.src = u;
    });
  }
  function brancherGeneres(c) {
    const ok = document.getElementById('g_ok');
    if (ok) ok.onclick = () => act('admin_config', {nouvelle: {chiffres_titre: document.getElementById('g_ct').value.trim(), lien_don: document.getElementById('g_don').value.trim(),
      chiffres: document.getElementById('g_ch').value, merci_texte: document.getElementById('g_mt').value.trim()}}, 'Contenu enregistré');
    const noms = [...new Set(D.resolutions.filter(r => r.type === 'election' && !r.essai).flatMap(r => ((r.resultats || {}).options || []).map(o => o.libelle)))];
    const sauver = async (i, photo) => { await S.faire('admin_candidat', {nom: noms[i], photo, presentation: c.querySelector(`[data-ctx="${i}"]`).value.trim()}, 'Fiche enregistrée'); await chargerFiches(); rendre(true); };
    c.querySelectorAll('[data-cok]').forEach(b => b.onclick = () => sauver(+b.dataset.cok, null));
    c.querySelectorAll('[data-cdel]').forEach(b => b.onclick = () => sauver(+b.dataset.cdel, ''));
    c.querySelectorAll('[data-cph]').forEach(inp => inp.onchange = async () => { if (!inp.files[0]) return; try { sauver(+inp.dataset.cph, await recadrer(inp.files[0])); } catch (e) { S.toast(e.message, true); } });
    if (FICHES === null && noms.length) chargerFiches().then(() => rendre(true));
  }

  // vignettes gardées en mémoire : la page se redessine toutes les quelques secondes sans tout recharger
  const VIGN = new Map();
  async function chargerVignettes(c) {
    for (const im of c.querySelectorAll('img[data-vign]:not([src])')) {
      const id = +im.dataset.vign;
      if (!VIGN.has(id)) { try { const v = await S.appel('admin_diapo_image', {i: id}); if (/^data:image\/(jpeg|png);base64,/.test(v || '')) VIGN.set(id, v); } catch (e) {} }
      const cible = document.querySelector(`img[data-vign="${id}"]`); if (cible && VIGN.has(id)) cible.src = VIGN.get(id);
    }
  }

  // Repères du PowerPoint (modèle de l’ancienne application)
  const RE_VOTE = /\[\s*VOTES?\s+([\d\s,;et]+)\]/i;
  const RE_AUTO = /\[\s*(QUORUM|ODJ|ORDRE DU JOUR|CHIFFRES|CANDIDATS|R[ÉE]SULTATS|BILAN|COMMENT VOTER|CL[ÔO]TURE|MERCI)\s*\]/i;
  const genreRepere = t => { const x = norm(t); return x === 'odj' || x === 'ordre du jour' ? 'odj' : /^resultats|^bilan/.test(x) ? 'resultats' : x === 'comment voter' ? 'voter' : /^cloture|^merci/.test(x) ? 'cloture' : x; };
  const GENRES = {vote: ['🗳️', 'Vote'], quorum: ['👥', 'Quorum en direct'], odj: ['📋', 'Ordre du jour'], chiffres: ['📊', 'Chiffres clés'], candidats: ['🧑‍🤝‍🧑', 'Les candidats'],
    resultats: ['✅', 'Bilan des votes'], voter: ['📲', 'Comment voter'], cloture: ['🙏', 'Remerciements']};

  // Repère la résolution annoncée par une page du PDF : le mot vote / résolution, plus un seul titre ou numéro de résolution.
  const norm = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  function resolutionDeLaPage(texte) {
    const t = norm(texte);
    if (!/\b(vote|votes|voter|resolution|election|scrutin)\b/.test(t)) return null;
    const ok = D.resolutions.filter(r => {
      const ti = norm(r.titre);
      return (ti.length >= 6 && t.includes(ti)) || (!r.essai && new RegExp('resolution\\s*(n\\s*[°o]?\\s*)?' + r.ordre + '\\b').test(t));
    });
    return ok.length === 1 ? ok[0].id : null;
  }
  async function importerPdf(f) {
    pause = true;
    const prog = document.getElementById('prog');
    try {
      const BASE = new URL('vendor/pdfjs/', location.href).href;
      const m = await import(BASE + 'pdf.min.js'); m.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js';
      const doc = await m.getDocument({data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false, useWasm: false, standardFontDataUrl: BASE + 'polices/'}).promise;
      if (!confirm(`Remplacer les diapositives actuelles par les ${doc.numPages} pages de ce PDF ?`)) { pause = false; return; }
      await S.appel('admin_diapos_vider'); VIGN.clear();
      let votes = 0, gen = 0, ordre = 0; const alertes = [];
      const reels = D.resolutions.filter(r => !r.essai).sort((x, y) => x.ordre - y.ordre);
      const parNumero = k => reels.find(r => r.ordre === k) || reels[k - 1] || null;
      for (let n = 1; n <= doc.numPages; n++) {
        prog.innerHTML = `<div class="barre"><div style="width:${Math.round(n / doc.numPages * 100)}%"></div></div><p class="petit">Diapositive ${n} / ${doc.numPages}…</p>`;
        const pg = await doc.getPage(n);
        let texte = ''; try { texte = (await pg.getTextContent()).items.map(x => x.str).join(' '); } catch (e) {}
        // repères de l’ancienne application : la page est remplacée par une diapositive générée
        const ma = RE_AUTO.exec(texte), mv = RE_VOTE.exec(texte);
        if (ma) { await S.appel('admin_diapo_generee', {ordre: ++ordre, genre: genreRepere(ma[1]), rid: null}); gen++; continue; }
        if (mv) {
          const nums = [...new Set((mv[1].match(/\d+/g) || []).map(Number))], rs = nums.map(parNumero);
          if (rs.every(Boolean)) { for (const r of rs) { await S.appel('admin_diapo_generee', {ordre: ++ordre, genre: 'vote', rid: r.id}); votes++; } continue; }
          alertes.push(`page ${n} : ${mv[0]} ne correspond à aucune résolution, page gardée comme image`);
        }
        const v0 = pg.getViewport({scale: 1}), k = 1600 / v0.width, v = pg.getViewport({scale: k});
        const cv = document.createElement('canvas'); cv.width = Math.round(v.width); cv.height = Math.round(v.height);
        await pg.render({canvasContext: cv.getContext('2d'), viewport: v}).promise;
        const id = await S.appel('admin_diapo_ajouter', {ordre: ++ordre, image: cv.toDataURL('image/jpeg', 0.82)});
        const rid = mv ? null : resolutionDeLaPage(texte);
        if (rid && id) { await S.appel('admin_diapo_lier', {i: id, rid}); votes++; }
      }
      prog.innerHTML = `<div class="alerte ok">${doc.numPages} page(s) lue(s) : ${ordre} diapositive(s), dont ${votes} vote(s) et ${gen} diapositive(s) générée(s). Vérifiez-les ci-dessous.</div>`
        + alertes.map(a => `<div class="alerte ko petit" style="margin-top:6px">${esc(a)}</div>`).join('');
    } catch (e) { prog.innerHTML = `<div class="alerte ko">${esc(e.message)}</div>`; }
    pause = false; await charger();
  }

  // ---------------------------------------------------------------- kit papier de secours
  function kitPapier(k) {
    const c = D.config, w = window.open('', '_blank'); if (!w) return S.toast('Autorisez les fenêtres pour imprimer le kit.', true);
    const d = new Date(c.date_ag), date = d.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris'});
    const tete = t => `<header><img src="logo.png" alt=""><div><b>ASSDCA</b> · ${esc(c.titre)}<br><small>${esc(date)} · ${esc(c.lieu)}</small></div><span>${t}</span></header>`;
    const reels = D.resolutions.filter(r => !r.essai).sort((a, b) => a.ordre - b.ordre);
    const bulletin = r => { const opts = r.type === 'election' ? ((r.resultats || {}).options || []).map(o => o.libelle) : ['Pour', 'Contre', 'Abstention'];
      return `<div class="bu"><p class="k">${r.type === 'election' ? 'Élection' : 'Résolution n° ' + r.ordre}${r.secret || r.type === 'election' ? ' · bulletin secret' : ''}</p><h3>${esc(r.titre)}</h3>
        <p class="ins">${r.type === 'election' ? `Cochez ${r.nb_choix} nom${r.nb_choix > 1 ? 's' : ''} au plus. Rien coché : vote blanc.` : 'Cochez une seule case.'}</p>
        <ul>${opts.map(o => `<li><span class="cb"></span>${esc(o)}</li>`).join('')}</ul></div>`; };
    let corps = '', titre = '';
    if (k === 'bulletins') { titre = 'Bulletins de vote'; corps = reels.map(r => `<section class="page">${tete('Bulletins à découper')}<div class="grille4">${[0, 1, 2, 3].map(() => bulletin(r)).join('')}</div></section>`).join('') || '<p>Aucune résolution saisie.</p>'; }
    if (k === 'emargement') { titre = 'Feuille d’émargement'; const l = D.membres.slice().sort((a, b) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom, 'fr'));
      const pages = []; for (let i = 0; i < l.length; i += 22) pages.push(l.slice(i, i + 22));
      corps = (pages.length ? pages : [[]]).map((pg, n) => `<section class="page">${tete('Feuille d’émargement' + (pages.length > 1 ? ` · ${n + 1} / ${pages.length}` : ''))}
        <table><tr><th>Membre</th><th>Présent</th><th>Représenté par</th><th>Signature</th></tr>${pg.map(m => `<tr><td>${esc(m.nom)} ${esc(m.prenom)}${m.correspondance ? ' <small>(vote par correspondance)</small>' : ''}</td><td class="cbc"><span class="cb"></span></td><td></td><td></td></tr>`).join('')}</table>
        ${n === pages.length - 1 ? '<p class="cert">Certifiée sincère et véritable par le président de séance (statuts, article 10). Signature :</p>' : ''}</section>`).join(''); }
    if (k === 'consignes') { titre = 'Consignes de secours'; corps = `<section class="page">${tete('Consignes de secours')}<h2>Si l’application ou internet tombent pendant l’assemblée</h2>
      <ol class="cons"><li><b>Annoncer</b> à la salle que la séance continue sur papier. Noter l’heure de la panne.</li>
      <li><b>Accueil</b> : émarger sur la feuille papier. Les présents déjà émargés dans l’application signent aussi la feuille papier, pour qu’elle soit complète. Les pouvoirs papier sont gardés avec la feuille.</li>
      <li><b>Quorum</b> : compter les présents et les représentés sur la feuille papier. Le président de séance le constate à voix haute.</li>
      <li><b>Chaque vote</b> : le président lit la résolution ; la régie distribue un bulletin par voix (un de plus par pouvoir porté) ; les votants le déposent dans l’urne.</li>
      <li><b>Dépouillement</b> : deux scrutateurs volontaires comptent les bulletins à voix haute, devant la salle. Le secrétaire note les résultats.</li>
      <li><b>Élection du conseil</b> : bulletin secret obligatoire. Un bulletin avec plus de noms que de sièges est nul ; sans nom coché, il est blanc.</li>
      <li><b>Quand l’application revient</b> : reprendre les votes suivants dans l’application. Les résultats papier sont reportés au procès-verbal, avec l’heure de la panne et de la reprise.</li>
      <li><b>Garder</b> les bulletins, la feuille d’émargement et les pouvoirs jusqu’à l’approbation du procès-verbal.</li></ol>
      <p class="petit">Matériel : ce kit imprimé, une urne, des stylos, une liste des résolutions, la feuille d’émargement vierge.</p></section>`; }
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(titre)} – kit de secours</title><base href="${location.href.replace(/[^/]*$/, '')}"><link rel="stylesheet" href="fonts.css">
      <style>@page{size:A4;margin:10mm}body{font-family:'Open Sans',Arial;color:#101828;margin:0}.page{page-break-after:always;padding:2mm}
      header{display:flex;align-items:center;gap:10px;border-bottom:3px solid #1C1C68;padding-bottom:6px;margin-bottom:10px;font-size:11pt}header img{width:15mm}header span{margin-left:auto;font:700 11pt Montserrat,Arial;color:#1C1C68}
      h2{font:800 16pt Montserrat,Arial;color:#1C1C68}.grille4{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;height:250mm}
      .bu{border:1px dashed #98A2B3;padding:8mm;display:flex;flex-direction:column}.k{font:700 9pt Montserrat,Arial;letter-spacing:.08em;text-transform:uppercase;color:#D9822B;margin:0}
      .bu h3{font:800 14pt Montserrat,Arial;color:#1C1C68;margin:3mm 0}.ins{font-size:9.5pt;color:#344054;margin:0 0 4mm}.bu ul{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:4mm;font-size:12pt}
      .cb{display:inline-block;width:5mm;height:5mm;border:1.5px solid #1C1C68;border-radius:1mm;margin-right:3mm;vertical-align:-1mm}
      table{width:100%;border-collapse:collapse;font-size:10.5pt}th,td{border:1px solid #98A2B3;padding:2.4mm 2mm;text-align:left}th{background:#F1F4F4}td:nth-child(4){width:45mm}td:nth-child(3){width:45mm}.cbc{width:16mm;text-align:center}
      .cert{margin-top:8mm;font-size:10.5pt}.cons{font-size:11.5pt;line-height:1.55}.cons li{margin-bottom:3mm}.petit{font-size:10pt;color:#344054}
      </style></head><body>${corps}</body></html>`);
    w.document.close(); setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 700);
  }

  // ---------------------------------------------------------------- séance
  function seance(c) {
    const e = D.config.etat;
    c.innerHTML = `<section class="carte"><h2>État de l’assemblée</h2><p class="petit muted">Les téléphones des adhérents basculent automatiquement selon cet état.</p>
      <div class="etapes" style="margin-top:10px">${[['preparation', 'Préparation', 'Les adhérents voient le compte à rebours.'], ['accueil', 'Accueil ouvert', 'Les téléphones passent en mode émargement (arrivée, signature).'],
        ['seance', 'Séance en cours', 'Votes et questions sur les téléphones.'], ['cloture', 'Séance close', 'Fin de l’assemblée : les téléphones affichent un remerciement.']]
        .map(([k, l, t]) => `<div class="etape" style="${e === k ? 'outline:3px solid #7FD6A5' : ''}"><i>${e === k ? '✔' : '·'}</i><div style="flex:1"><b>${l}</b><br><span class="petit muted">${t}</span></div>${e === k ? '' : `<button class="btn petit" data-etat="${k}">Passer à cet état</button>`}</div>`).join('')}</div></section>
      <section class="carte"><h2>Documents</h2><div class="ligne" style="margin-top:6px"><a class="btn" href="pv.html" target="_blank">Procès-verbal</a><a class="btn clair" href="pv.html#emargement" target="_blank">Feuille d’émargement</a></div></section>
      <section class="carte"><h2>Kit papier de secours</h2><p class="petit">Si internet ou l’application tombent pendant l’assemblée, la séance continue sur papier. Imprimez ce kit à l’avance et gardez-le à la régie.</p>
        <div class="ligne" style="margin-top:8px"><button class="btn clair" data-kit="bulletins">🗳️ Bulletins de vote</button><button class="btn clair" data-kit="emargement">✍️ Émargement vierge</button><button class="btn clair" data-kit="consignes">📋 Consignes de secours</button></div>
        <p class="petit muted" style="margin-top:6px">Bulletins : une page par résolution, quatre bulletins à découper. Imprimez autant de pages que de groupes de quatre votants.</p></section>
      <section class="carte"><h2>Répétition</h2><p class="petit">Remet la séance à zéro (présences, signatures, pouvoirs posés à l’accueil, votes, questions) sans toucher aux adhérents ni aux résolutions. Les pouvoirs donnés en ligne par les adhérents sont gardés. À faire après la répétition, avant le jour J.</p>
        <p style="margin-top:8px"><button class="btn clair" id="zero">Remettre la séance à zéro</button></p></section>
      <section class="carte"><h2>Après l’assemblée</h2><p class="petit">Une fois le procès-verbal et la feuille d’émargement imprimés en PDF et archivés : effacement des signatures, e-mails, liens personnels et votes nominatifs. Irréversible.</p>
        <p style="margin-top:8px"><button class="btn rouge" id="purge">Effacer les données personnelles</button></p>${D.config.purge ? `<p class="alerte ok" style="margin-top:8px">Données effacées le ${new Date(D.config.purge).toLocaleString('fr-FR')}.</p>` : ''}</section>`;
    c.querySelectorAll('[data-etat]').forEach(b => b.onclick = () => {
      const k = b.dataset.etat; if (k === 'cloture' && !confirm('Clore la séance ?')) return;
      act('admin_etat_seance', {etat: k}, 'État : ' + ETATS[k]);
    });
    c.querySelectorAll('[data-kit]').forEach(b => b.onclick = () => kitPapier(b.dataset.kit));
    document.getElementById('zero').onclick = () => { const t = prompt('Tapez REMETTRE A ZERO pour confirmer :'); if (t) act('admin_reinitialiser_seance', {confirmation: t.trim().toUpperCase()}, 'Séance remise à zéro'); };
    document.getElementById('purge').onclick = () => { const t = prompt('Avez-vous archivé le procès-verbal et la feuille d’émargement ? Tapez PURGER pour confirmer :'); if (t) act('admin_purger', {confirmation: t.trim().toUpperCase()}, 'Données personnelles effacées'); };
  }

  S.exiger($page, () => { charger(); setInterval(charger, 3000); });
})();
