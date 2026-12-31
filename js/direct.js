// Le jour de l'AG, sur le téléphone de l'adhérent : arrivée, signature, votes, questions.
(function () {
  const {rpc, esc} = window.VOTE;
  const $page = document.getElementById('page');
  let jeton = null, E = null, cle = '', choix = new Set(), confirmer = false, envoi = false, minuteur = null, verrou = null, dernierVote = null;

  const carte = (h, cls) => `<section class="carte ${cls || ''}">${h}</section>`;
  const vibre = () => { try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {} };
  async function garderEcran() { try { if ('wakeLock' in navigator && !verrou) { verrou = await navigator.wakeLock.request('screen'); verrou.addEventListener('release', () => { verrou = null; }); } } catch (e) {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { garderEcran(); if (jeton) actualiser(); } });

  function erreur(e) {
    const d = document.createElement('div'); d.className = 'alerte ko'; d.textContent = e.message || e;
    d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:14px;z-index:20;box-shadow:0 6px 20px rgba(0,0,0,.25)';
    document.body.appendChild(d); setTimeout(() => d.remove(), 6000);
  }

  // ---------------------------------------------------------------- téléphone sans QR personnel : code à 4 chiffres
  async function parCode() {
    let d;
    try { d = await rpc('demande_code'); } catch (e) { $page.innerHTML = carte(`<h2>Accueil</h2><p class="muted">${esc(e.message)}</p>`); return; }
    $page.innerHTML = carte(`<h2 style="text-align:center">Bienvenue à l’assemblée générale</h2>
      <p class="muted" style="text-align:center;margin:8px 0 14px">Présentez ce code à l’accueil :</p>
      <p style="font-family:Montserrat,sans-serif;font-weight:800;font-size:72px;letter-spacing:.12em;text-align:center;color:#1C1C68">${esc(d.code)}</p>
      <p class="petit muted" style="text-align:center;margin-top:10px">Gardez cette page ouverte : elle deviendra votre bulletin de vote.</p>`);
    const attente = setInterval(async () => {
      try {
        const j = await rpc('code_statut', {k: d.cle});
        if (j) { clearInterval(attente); try { localStorage.setItem('ag_jeton', j); } catch (e) {} demarrer(j, false); }
      } catch (e) {}
    }, 2000);
  }

  // ---------------------------------------------------------------- boucle
  async function demarrer(j, entree) {
    jeton = j; garderEcran();
    try { E = entree ? await rpc('arrivee', {j}) : await rpc('etat_membre', {j}); rendre(); }
    catch (e) {
      if (e.code === '28001') { try { localStorage.removeItem('ag_jeton'); } catch (x) {} return parCode(); }
      $page.innerHTML = carte(`<h2>Connexion difficile</h2><p class="muted">${esc(e.message)}</p>`);
    }
    clearInterval(minuteur); minuteur = setInterval(actualiser, 2500);
  }
  async function actualiser() {
    if (envoi) return;
    try { E = await rpc('etat_membre', {j: jeton}); rendre(); } catch (e) { /* réseau : on réessaie au prochain tour */ }
  }
  async function action(fn, args) {
    envoi = true;
    try { E = await rpc(fn, Object.assign({j: jeton}, args)); cle = ''; rendre(); }
    catch (e) { erreur(e); cle = ''; rendre(); }
    finally { envoi = false; }
  }

  // ---------------------------------------------------------------- affichage
  function rendre() {
    if (!E) return;
    if (E.etat === 'preparation') { clearInterval(minuteur); location.reload(); return; }
    if (E.etat === 'cloture') {
      if (cle === 'cloture') return; cle = 'cloture'; clearInterval(minuteur); minuteur = setInterval(actualiser, 30000);
      $page.innerHTML = carte(`<div style="text-align:center"><p style="font-size:52px">🙏</p><h2>L’assemblée générale est close</h2><p>Merci de votre participation, ${esc(E.prenom)}.</p><p class="petit muted" style="margin-top:8px">Secourir · Aider · Protéger</p></div>`);
      return;
    }
    const voixRestantes = E.resolution ? E.resolution.voix.filter(v => !v.a_vote) : [];
    const signer = E.present && !E.sans_telephone ? (!E.signe ? {id: null, nom: 'vous'} : (E.mandants.find(d => !d.signe) || null)) : null;
    const q = E.question;
    const k = JSON.stringify([E.etat, E.present, E.demande, E.emargement_clos, E.sans_telephone, signer && signer.id, signer && !!signer.nom,
      E.resolution && E.resolution.id, voixRestantes.map(v => v.id), E.annonce && [E.annonce.id, E.annonce.a_demande, E.annonce.demandes, E.annonce.secret],
      q && [q.id, q.statut, q.rang], E.parole_ouverte, E.mandants.length]);
    if (k === cle) return;
    if (document.getElementById('sig') && signer && cle && JSON.parse(cle)[5] === (signer && signer.id)) { cle = k; return; }  // ne pas effacer une signature en cours
    if (E.resolution && E.resolution.id !== dernierVote && voixRestantes.length) { vibre(); }
    if (!E.resolution || E.resolution.id !== dernierVote) { choix = new Set(); confirmer = false; dernierVote = E.resolution ? E.resolution.id : null; }
    cle = k;
    const nb = 1 + E.mandants.length;
    const entete = `<section class="rebours" style="padding:16px"><p class="kick">${esc(E.config.titre || 'Assemblée générale')}</p>
      <h1 style="margin:6px 0 0;font-size:22px">${esc(E.prenom)} ${esc(E.nom)}</h1>
      <p class="quand" style="margin-top:6px">${E.present ? `✔ Présent(e) · ${nb} voix${E.mandants.length ? ' (dont ' + E.mandants.map(d => esc(d.nom)).join(', ') + ')' : ''}` : 'Pas encore émargé(e)'}</p></section>`;
    let corps = '';

    if (!E.present) {
      if (E.demande) corps = carte(`<h2>Présentez-vous à l’accueil</h2><p>Votre arrivée est signalée. L’accueil va confirmer votre présence : donnez simplement votre nom.</p>
        <p style="text-align:center;font-size:44px;margin-top:10px">👋</p>`);
      else if (E.emargement_clos) corps = carte(`<h2>Émargement clôturé</h2><p>Adressez-vous à l’accueil.</p>`);
      else corps = carte(`<h2>Vous êtes arrivé(e) ?</h2><p>Scannez le QR code affiché à l’entrée, ou touchez le bouton ci-dessous.</p>
        <p style="margin-top:12px"><button class="btn large" data-a="arrivee">Je suis arrivé(e)</button></p>`);
    } else if (signer) {
      corps = carte(`<h2>Feuille d’émargement</h2><p>${signer.id ? `Signez pour la procuration de <b>${esc(signer.nom)}</b>.` : 'Signez avec votre doigt dans le cadre.'}</p>
        <canvas id="sig" style="width:100%;height:180px;border:2px dashed #B4BCC8;border-radius:12px;margin:12px 0;background:#fff"></canvas>
        <div class="ligne"><button class="btn clair" id="eff">Effacer</button><button class="btn" id="val" style="flex:1">Valider ma signature</button></div>`);
    } else {
      const r = E.resolution;
      if (E.sans_telephone) corps += carte(`<h2>Bulletins papier</h2><p>Vous votez avec les bulletins papier remis par l’accueil.</p>`);
      else if (r && voixRestantes.length) {
        const v = voixRestantes[0], max = r.type === 'simple' ? 1 : r.nb_choix;
        corps += carte(`<p class="kick" style="color:#B54708;font-family:Montserrat,sans-serif;font-weight:700;font-size:12px;letter-spacing:.15em;text-transform:uppercase">${r.essai ? 'Vote d’essai · non comptabilisé' : r.secret ? '🔒 Scrutin secret' : 'Vote'}${nb > 1 ? ` · voix de ${v.moi ? 'vous-même' : esc(v.nom) + ' (procuration)'}` : ''}</p>
          <h2 style="margin:6px 0">${esc(r.titre)}</h2>${r.description ? `<p class="muted petit">${esc(r.description)}</p>` : ''}
          ${max > 1 ? `<p class="petit" style="margin-top:8px">Choisissez jusqu’à <b>${max}</b> réponse(s). Aucun choix = vote blanc.</p>` : ''}
          <div class="etapes" style="margin-top:12px">${r.options.map(o => `<button class="btn ${choix.has(o.id) ? 'vert' : 'clair'} large" data-o="${o.id}" style="justify-content:flex-start;font-size:18px;padding:16px">${choix.has(o.id) ? '✔ ' : ''}${esc(o.libelle)}</button>`).join('')}</div>
          ${confirmer ? `<div class="encadre" style="margin-top:12px"><p><b>Confirmer votre vote ?</b><br>${choix.size ? r.options.filter(o => choix.has(o.id)).map(o => esc(o.libelle)).join(', ') : 'Vote blanc'}</p><p class="petit muted">Un vote confirmé est définitif.</p>
            <div class="ligne" style="margin-top:10px"><button class="btn clair" data-a="modifier">Modifier</button><button class="btn" data-a="voter" style="flex:1">Confirmer</button></div></div>`
            : `<p style="margin-top:12px"><button class="btn large" data-a="confirmer" ${r.type === 'simple' && !choix.size ? 'disabled' : ''}>Valider</button></p>`}`);
      } else if (r) corps += carte(`<div style="text-align:center"><p style="font-size:56px">✅</p><h2>Vote enregistré</h2><p class="muted">${esc(r.titre)}</p>${r.secret ? '<p class="petit muted">Scrutin secret : votre choix n’est relié à aucun nom.</p>' : ''}</div>`);
      else if (E.annonce) {
        const a = E.annonce;
        corps += carte(`<p class="petit muted">📢 Prochain vote</p><h2 style="margin:4px 0 8px">${esc(a.titre)}</h2>
          ${a.secret ? '<p><b>🔒 Ce vote se fera à bulletin secret.</b></p>' : `<p class="petit">Vous pouvez demander un vote à bulletin secret (un quart des présents suffit : ${a.demandes} / ${a.seuil}).</p>
          <p style="margin-top:10px"><button class="btn ${a.a_demande ? 'orange' : 'clair'} large" data-a="${a.a_demande ? 'nonsecret' : 'secret'}">${a.a_demande ? '✔ Demande enregistrée (annuler)' : '🔒 Je demande un vote à bulletin secret'}</button></p>`}`);
      } else corps += carte(`<div style="text-align:center"><p style="font-size:44px">⏳</p><h2>En attente du prochain vote</h2><p class="muted petit">Gardez cette page ouverte : le vote s’affichera tout seul.</p></div>`);

      // questions
      if (E.etat === 'seance') {
        if (q && q.statut === 'parole') corps += carte(`<div style="text-align:center"><p style="font-size:44px">🎤</p><h2>Vous avez la parole</h2><p class="muted">${esc(q.texte)}</p></div>`, 'encadre');
        else if (q) corps += carte(`<h2>Votre question</h2><p class="muted">${esc(q.theme)}</p><p>${esc(q.texte)}</p><p class="petit" style="margin-top:6px">En attente · rang ${q.rang}. ${E.parole_ouverte ? 'Le président donne la parole dans l’ordre.' : 'La parole sera donnée aux questions diverses.'}</p>
          <p style="margin-top:8px"><button class="btn clair petit" data-a="retirer">Retirer ma question</button></p>`);
        else corps += carte(`<h2>Une question ?</h2><p class="petit muted">Posez-la à tout moment : elle rejoint la file du président, qui donne la parole aux questions diverses.</p>
          <label class="champ" style="margin-top:10px;display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600">Thème<select id="qth" style="border:1px solid #D0D5DD;border-radius:10px;padding:9px">${(E.themes || []).map(t => `<option>${esc(t)}</option>`).join('')}<option>Autre</option></select></label>
          <label class="champ" style="margin-top:8px;display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600">Votre question<textarea id="qtx" rows="3" maxlength="500" style="border:1px solid #D0D5DD;border-radius:10px;padding:9px"></textarea></label>
          <p style="margin-top:10px"><button class="btn large" data-a="question">❓ Envoyer ma question</button></p>`);
      }
    }
    const garde = {qtx: (document.getElementById('qtx') || {}).value, qth: (document.getElementById('qth') || {}).value};
    $page.innerHTML = entete + corps + '<p class="pied">Gardez cette page ouverte pendant toute l’assemblée.</p>';
    if (garde.qtx && document.getElementById('qtx')) document.getElementById('qtx').value = garde.qtx;
    if (garde.qth && document.getElementById('qth')) document.getElementById('qth').value = garde.qth;
    brancher(signer);
  }

  function brancher(signer) {
    $page.querySelectorAll('[data-o]').forEach(b => b.onclick = () => {
      const r = E.resolution, id = +b.dataset.o, max = r.type === 'simple' ? 1 : r.nb_choix;
      if (max === 1) choix = new Set([id]);
      else if (choix.has(id)) choix.delete(id);
      else if (choix.size < max) choix.add(id);
      else return erreur('Vous avez déjà choisi ' + max + ' réponse(s).');
      confirmer = false; cle = ''; rendre();
    });
    $page.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const a = b.dataset.a; b.disabled = true;
      if (a === 'arrivee') return action('arrivee', {});
      if (a === 'confirmer') { confirmer = true; cle = ''; return rendre(); }
      if (a === 'modifier') { confirmer = false; cle = ''; return rendre(); }
      if (a === 'voter') {
        const v = E.resolution.voix.filter(x => !x.a_vote)[0];
        const c = [...choix]; choix = new Set(); confirmer = false;
        return action('voter', {rid: E.resolution.id, pour_id: v.moi ? null : v.id, choix: c});
      }
      if (a === 'secret' || a === 'nonsecret') return action('demander_secret', {rid: E.annonce.id, oui: a === 'secret'});
      if (a === 'retirer') return action('retirer_question', {});
      if (a === 'question') {
        const t = document.getElementById('qtx').value.trim(); if (!t) { b.disabled = false; return erreur('Écrivez votre question.'); }
        return action('poser_question', {theme: document.getElementById('qth').value, texte: t});
      }
    });
    if (signer) {
      const s = window.SIGNATURE(document.getElementById('sig'));
      document.getElementById('eff').onclick = () => s.effacer();
      document.getElementById('val').onclick = () => { if (s.vide()) return erreur('Signez dans le cadre.'); action('signer', {image: s.image(), pour_id: signer.id}); };
    }
  }

  window.DIRECT = {demarrer, parCode};
})();
