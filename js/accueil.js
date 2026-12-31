// Poste d'accueil : arrivées signalées par les téléphones, codes, présents sans téléphone, pouvoirs, clôture de l'émargement.
(function () {
  const {esc, qrPng, C} = window.VOTE;
  const S = window.SESSION;
  const $page = document.getElementById('page');
  let D = null, recherche = '', ouvert = null;

  function squelette() {
    $page.innerHTML = `<section class="carte"><div class="chiffres" id="chiffres"></div><div class="ligne" style="margin-top:12px" id="emarg"></div></section>
      <section class="carte"><h2>Arrivées signalées</h2><p class="petit muted">L’adhérent a scanné le QR code de l’entrée. <b>Confirmez uniquement la personne qui se trouve devant vous</b> et qui donne son nom.</p><div id="arrivees" class="liste-grande"></div></section>
      <section class="carte"><h2>Téléphone sans QR personnel</h2><p class="petit muted">L’adhérent affiche un code à 4 chiffres : saisissez-le, puis choisissez son nom.</p>
        <div class="ligne" style="margin-top:8px"><input id="code" inputmode="numeric" maxlength="4" placeholder="Code" style="width:110px;font-size:22px;letter-spacing:.2em;border:1px solid #D0D5DD;border-radius:10px;padding:8px">
        <select id="pourcode" style="flex:1;min-width:200px;border:1px solid #D0D5DD;border-radius:10px;padding:10px"></select><button class="btn" id="lier">Relier et émarger</button></div>
        <p class="petit muted" id="codes" style="margin-top:6px"></p></section>
      <section class="carte"><div class="ligne" style="justify-content:space-between"><h2 style="margin:0">Tous les adhérents</h2>
        <input id="cherche" placeholder="Rechercher un nom…" style="border:1px solid #D0D5DD;border-radius:10px;padding:9px 11px;min-width:220px" value="${esc(recherche)}"></div>
        <div id="tous" class="liste-grande" style="margin-top:8px"></div></section>
      <section class="carte"><h2>Affiche de l’entrée</h2><p class="petit">À imprimer et afficher à l’entrée de la salle : les adhérents la scannent en arrivant.</p>
        <p style="margin-top:8px"><button class="btn clair" id="affiche">Imprimer l’affiche d’entrée</button></p></section>`;
    document.getElementById('cherche').oninput = e => { recherche = e.target.value; tous(); };
    document.getElementById('lier').onclick = async () => {
      const code = document.getElementById('code').value.trim(), id = +document.getElementById('pourcode').value;
      if (!/^\d{4}$/.test(code) || !id) return S.toast('Saisissez le code et choisissez l’adhérent.', true);
      if (await S.faire('admin_lier_code', {code, i: id}, 'Téléphone relié, adhérent émargé')) { document.getElementById('code').value = ''; charger(); }
    };
    document.getElementById('affiche').onclick = affiche;
  }

  const nom = m => `${m.nom} ${m.prenom}`;
  function rendre() {
    const q = D.quorum, clos = !!q.clos;
    document.getElementById('chiffres').innerHTML = `<div><b>${q.presents}</b>présents</div><div><b>${q.representes}</b>représentés</div><div><b>${q.voix}</b>voix</div>
      <div><b>${q.seuil}</b>quorum ${q.atteint ? '✅ atteint' : '⏳ non atteint'}</div><div><b>${q.membres}</b>adhérents</div>`;
    document.getElementById('emarg').innerHTML = clos ? `<span class="pastille ok">🔒 Émargement clôturé</span><button class="btn clair petit" data-em="0">Rouvrir (retardataire)</button>`
      : `<button class="btn orange" data-em="1">Clôturer l’émargement</button><span class="petit muted">À faire au début de la séance : présents, pouvoirs et quorum sont alors figés.</span>`;
    document.querySelector('[data-em]').onclick = async e => {
      const clore = e.target.dataset.em === '1';
      if (clore && !confirm('Clôturer l’émargement ? Plus aucune arrivée ni procuration ne sera possible (sauf réouverture).')) return;
      if (await S.faire('admin_emargement', {clore}, clore ? 'Émargement clôturé' : 'Émargement rouvert')) charger();
    };
    const arr = D.membres.filter(m => m.demande && !m.present);
    document.getElementById('arrivees').innerHTML = arr.length ? arr.map(m => `<div class="ligne-m"><b style="flex:1">${esc(nom(m))} <span class="petit muted">signalé à ${new Date(m.demande).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}</span></b>
      <button class="btn vert" data-ok="${m.id}">✔ Confirmer la présence</button></div>`).join('') : '<p class="muted petit">Aucune arrivée en attente.</p>';
    document.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => { b.disabled = true; if (await S.faire('admin_valider_arrivee', {i: +b.dataset.ok, sans_tel: false})) charger(); });
    const sel = document.getElementById('pourcode'), v = sel.value;
    sel.innerHTML = '<option value="">— Choisir l’adhérent —</option>' + D.membres.filter(m => !m.present).map(m => `<option value="${m.id}">${esc(nom(m))}</option>`).join('');
    sel.value = v;
    document.getElementById('codes').textContent = D.codes.length ? 'Codes affichés en ce moment : ' + D.codes.map(c => c.code).join(', ') : '';
    if (!document.getElementById('tous').contains(document.activeElement)) tous();  // ne pas fermer une liste en cours de choix
  }

  function tous() {
    if (!D) return;
    const qn = recherche.toLowerCase(), presents = D.membres.filter(m => m.present && !m.mandataire_id);
    const liste = D.membres.filter(m => !qn || nom(m).toLowerCase().includes(qn));
    const charge = id => D.membres.filter(x => x.mandataire_id === id).length;
    document.getElementById('tous').innerHTML = liste.map(m => {
      const mand = m.mandataire_id && D.membres.find(x => x.id === m.mandataire_id);
      const etat = m.correspondance ? '<span class="pastille">vote par correspondance</span>' : m.present ? `<span class="pastille ok">présent${m.sans_telephone ? ' · papier' : ''}${m.signe ? ' · signé' : ''}</span>` : mand ? `<span class="pastille${mand.present ? '' : ' att'}">${m.pouvoir_en_ligne ? 'pouvoir en ligne à' : 'représenté par'} ${esc(nom(mand))}${mand.present ? '' : ' · pas encore arrivé'}</span>` : m.demande ? '<span class="pastille att">arrivée signalée</span>' : '';
      const detail = ouvert === m.id && m.correspondance ? `<div style="flex-basis:100%;margin-top:6px" class="petit muted">A voté par correspondance : ni émargement, ni vote en séance, ni procuration (règlement intérieur, article 8).</div>` : ouvert === m.id ? `<div style="flex-basis:100%;display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
        ${m.present ? `<button class="btn clair petit" data-ann="${m.id}">Annuler la présence</button>`
          : `<button class="btn petit" data-pr="${m.id}">Présent avec téléphone</button><button class="btn clair petit" data-pp="${m.id}">Présent sans téléphone (bulletins papier)</button>
             ${presents.some(p => p.id !== m.id) ? `<select data-proc="${m.id}" style="border:1px solid #D0D5DD;border-radius:10px;padding:7px"><option value="">Procuration à…</option>${presents.filter(p => p.id !== m.id).map(p => `<option value="${p.id}" ${m.mandataire_id === p.id ? 'selected' : ''}>${esc(nom(p))}${charge(p.id) ? ' (' + charge(p.id) + ' pouvoir' + (charge(p.id) > 1 ? 's' : '') + ')' : ''}</option>`).join('')}</select>` : `<span class="petit muted">Procuration : aucun membre n’est encore enregistré présent. Le mandataire doit d’abord être confirmé à l’accueil, puis il apparaîtra ici.</span>`}
             ${m.mandataire_id ? `<button class="btn clair petit" data-noproc="${m.id}">Retirer la procuration</button>` : ''}`}</div>` : '';
      return `<div class="ligne-m"><b style="flex:1;cursor:pointer" data-ouv="${m.id}">${esc(nom(m))}</b>${etat}<button class="btn clair petit" data-ouv="${m.id}">${ouvert === m.id ? 'Fermer' : 'Gérer'}</button>${detail}</div>`;
    }).join('') || '<p class="muted petit">Aucun adhérent trouvé.</p>';
    const t = document.getElementById('tous');
    t.querySelectorAll('[data-ouv]').forEach(b => b.onclick = () => { ouvert = ouvert === +b.dataset.ouv ? null : +b.dataset.ouv; tous(); });
    t.querySelectorAll('[data-pr]').forEach(b => b.onclick = async () => { if (await S.faire('admin_valider_arrivee', {i: +b.dataset.pr, sans_tel: false}, 'Présent')) { ouvert = null; charger(); } });
    t.querySelectorAll('[data-pp]').forEach(b => b.onclick = async () => { if (await S.faire('admin_valider_arrivee', {i: +b.dataset.pp, sans_tel: true}, 'Présent : remettez-lui les bulletins papier')) { ouvert = null; charger(); } });
    t.querySelectorAll('[data-ann]').forEach(b => b.onclick = async () => { if (confirm('Annuler la présence ?') && await S.faire('admin_annuler_presence', {i: +b.dataset.ann}, 'Présence annulée')) charger(); });
    t.querySelectorAll('[data-proc]').forEach(s => s.onchange = async () => { if (s.value && await S.faire('admin_procuration', {mandant: +s.dataset.proc, mandataire: +s.value}, 'Procuration enregistrée : le mandataire signe sur son téléphone')) { ouvert = null; charger(); } });
    t.querySelectorAll('[data-noproc]').forEach(b => b.onclick = async () => { if (await S.faire('admin_procuration', {mandant: +b.dataset.noproc, mandataire: null}, 'Procuration retirée')) charger(); });
  }

  function affiche() {
    const lien = C.base + '?entree', w = window.open('', '_blank');
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Affiche d’entrée</title><base href="${location.href.replace(/[^/]*$/, '')}"><link rel="stylesheet" href="fonts.css">
      <style>@page{size:A4;margin:12mm}body{font-family:'Open Sans',Arial;text-align:center;color:#1C1C68;margin:0}h1{font:800 34pt Montserrat,Arial;margin:10mm 0 4mm}p{font-size:16pt;margin:3mm 0}
      img.qr{width:120mm;height:120mm;margin:6mm auto;display:block}ol{text-align:left;display:inline-block;font-size:15pt;line-height:1.6}</style></head><body>
      <img src="logo.png" style="width:30mm"><h1>Bienvenue à l’assemblée générale</h1><p><b>Scannez ce QR code avec votre téléphone</b></p>
      <img class="qr" src="${qrPng(lien, 900)}"><ol><li>L’accueil confirme votre présence.</li><li>Vous signez sur votre téléphone.</li><li>Gardez la page ouverte : vos votes s’y afficheront.</li></ol>
      <p style="font-size:12pt;margin-top:8mm">Pas de smartphone ? Présentez-vous à l’accueil : des bulletins papier vous seront remis.</p>
      </body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 800);
  }

  async function charger() { try { D = await S.appel('admin_seance'); if (!document.getElementById('chiffres')) squelette(); rendre(); } catch (e) {} }
  S.exiger($page, () => { charger(); setInterval(charger, 3000); });
})();
