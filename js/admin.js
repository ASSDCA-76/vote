// Administration du vote de l'AG : adhérents, convocations, rappels, réglages.
(function () {
  const {C, DEMO, rpc, esc, lienMembre, qrPng} = window.VOTE;
  const M = window.COURRIEL;
  const $page = document.getElementById('page'), $modal = document.getElementById('modal');
  document.getElementById('ver').textContent = C.version || '';
  if (DEMO) document.getElementById('demo').hidden = false;

  let tok = localStorage.getItem('ag_admin'), config = null, membres = [], onglet = 'bord', occupe = false;
  const fmt = iso => iso ? new Date(iso).toLocaleString('fr-FR', {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : '';
  const pause = ms => new Promise(r => setTimeout(r, ms));

  async function appel(fn, args) {
    try { return await rpc(fn, Object.assign({tok}, args || {})); }
    catch (e) { if (e.code === '28000') { localStorage.removeItem('ag_admin'); tok = null; ecranConnexion(e.message); } throw e; }
  }
  function message(t, ko) { const d = document.createElement('div'); d.className = 'alerte ' + (ko ? 'ko' : 'ok'); d.textContent = t; d.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:20;box-shadow:0 6px 20px rgba(0,0,0,.2);max-width:90vw'; document.body.appendChild(d); setTimeout(() => d.remove(), ko ? 7000 : 3500); }
  const fermer = () => { $modal.innerHTML = ''; };

  // ---------------------------------------------------------------- connexion
  async function ecranConnexion(info) {
    document.getElementById('sortir').hidden = true;
    let etat = {initialise: true}; try { etat = await rpc('admin_etat'); } catch (e) { info = e.message; }
    $page.innerHTML = `<section class="carte" style="max-width:440px;margin:30px auto"><h2>${etat.initialise ? 'Connexion' : 'Première connexion'}</h2>
      <p class="muted petit" style="margin-bottom:12px">${etat.initialise ? 'Mot de passe de l’administration du vote.' : 'Choisissez le mot de passe de l’administration (14 caractères minimum). Notez-le : il n’est pas récupérable.'}</p>
      ${info ? `<p class="alerte ko" style="margin-bottom:10px">${esc(info)}</p>` : ''}
      <form id="f"><label class="champ">Mot de passe<input id="mdp" type="password" autocomplete="${etat.initialise ? 'current-password' : 'new-password'}" required></label>
      ${etat.initialise ? '' : '<label class="champ" style="margin-top:10px">Confirmer<input id="mdp2" type="password" autocomplete="new-password" required></label>'}
      <button class="btn large" style="margin-top:14px">${etat.initialise ? 'Se connecter' : 'Définir le mot de passe'}</button></form></section>`;
    document.getElementById('f').onsubmit = async ev => {
      ev.preventDefault();
      const mdp = document.getElementById('mdp').value;
      try {
        if (!etat.initialise) {
          if (mdp !== document.getElementById('mdp2').value) throw new Error('Les deux mots de passe sont différents.');
          tok = await rpc('admin_initialiser', {mdp});
        } else {
          tok = await rpc('admin_connexion', {mdp});
          if (!tok) throw new Error('Mot de passe incorrect.');
        }
        localStorage.setItem('ag_admin', tok); demarrer();
      } catch (e) { ecranConnexion(e.message); }
    };
  }
  document.getElementById('sortir').onclick = async () => { await rpc('admin_deconnexion', {tok}).catch(() => {}); localStorage.removeItem('ag_admin'); tok = null; ecranConnexion(); };

  // ---------------------------------------------------------------- squelette
  const ONGLETS = [['bord', 'Tableau de bord'], ['membres', 'Adhérents'], ['convoc', 'Convocations'], ['rappels', 'Rappels'], ['reglages', 'Réglages'], ['archive', 'Après l’AG'], ['journal', 'Journal']];
  async function recharger() { [config, membres] = await Promise.all([appel('admin_config'), appel('admin_membres')]); }
  async function demarrer() {
    document.getElementById('sortir').hidden = false;
    try { await recharger(); } catch (e) { return; }
    await M.init().catch(() => null);
    afficher();
  }
  function afficher() {
    $page.innerHTML = `<nav class="onglets">${ONGLETS.map(([k, l]) => `<button data-o="${k}" class="${k === onglet ? 'actif' : ''}">${l}</button>`).join('')}</nav><div id="contenu"></div>`;
    $page.querySelectorAll('nav button').forEach(b => b.onclick = () => { if (occupe) return message('Envoi en cours : attendez la fin avant de changer d’onglet.', true); onglet = b.dataset.o; afficher(); });
    ({bord, membres: vueMembres, convoc: vueConvoc, rappels: vueRappels, reglages: vueReglages, archive: vueArchive, journal: vueJournal})[onglet]();
  }
  const $c = () => document.getElementById('contenu');
  const actifs = () => membres.filter(m => m.actif);
  // Adhérent fictif pour les aperçus et les envois tests, quand la liste n'est pas encore importée
  // adhérent fictif des e-mails de test et des aperçus : jamais la fiche (ni le QR code personnel) d’un vrai adhérent
  const EXEMPLE = {id: null, nom: 'NOM', prenom: 'Prénom', email: null, jeton: 'exemple'};

  // ---------------------------------------------------------------- tableau de bord
  function bord() {
    const a = actifs(), avec = a.filter(m => m.email), conv = a.filter(m => m.convoc_le), vus = a.filter(m => m.vu_le);
    const d = new Date(config.date_ag), j = Math.ceil((d - Date.now()) / 864e5);
    const etapes = [
      [a.length > 0, 'Importer la liste des adhérents (onglet Adhérents)'],
      [!!M.compte() || M.SIMULATION, 'Se connecter à Microsoft 365 pour envoyer depuis ' + config.expediteur + ' (onglet Convocations)'],
      [avec.length > 0 && avec.every(m => m.convoc_le), 'Envoyer les convocations par e-mail'],
      [a.filter(m => !m.email).every(m => m.convoc_le), 'Imprimer et poster les convocations des adhérents sans e-mail'],
      [(config.rappels || []).some(r => r.programme_le), 'Programmer les rappels (onglet Rappels)']];
    const apres = config.etat === 'cloture' && !config.purge, jApres = Math.floor((Date.now() - d) / 864e5);
    $c().innerHTML = `${apres ? `<section class="carte"><div class="alerte ${jApres > 30 ? 'ko' : ''}"><b>Après l’assemblée${jApres > 0 ? ' (il y a ' + jApres + ' jour' + (jApres > 1 ? 's' : '') + ')' : ''} :</b> ${config.archive_le ? 'archives déposées le ' + esc(fmt(config.archive_le)) + '. Il reste à effacer les données personnelles.' : 'archivez le procès-verbal et la feuille d’émargement, puis effacez les données personnelles.'} <a href="#" data-va="archive">Onglet « Après l’AG »</a></div></section>` : ''}<section class="carte"><h2>${esc(config.titre)}</h2><p class="muted">${esc(d.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}))} · ${esc(config.lieu)} · ${j > 0 ? 'J-' + j : j === 0 ? 'aujourd’hui' : 'passée'}</p></section>
      <section class="carte"><div class="chiffres">
        <div><b>${a.length}</b>adhérents</div><div><b>${avec.length}</b>avec e-mail</div><div><b>${a.length - avec.length}</b>sans e-mail (courrier)</div>
        <div><b>${conv.length}</b>convoqués</div><div><b>${vus.length}</b>ont ouvert leur page</div></div></section>
      <section class="carte"><h2>Étapes</h2>${etapes.map(([ok, t]) => `<p style="padding:5px 0">${ok ? '✅' : '⬜'} ${esc(t)}</p>`).join('')}</section>
      <section class="carte"><h2>Le jour de l’assemblée</h2><p class="petit muted">Mêmes identifiants que cette administration.</p>
        <div class="ligne" style="margin-top:8px"><a class="btn" href="accueil.html">Accueil (émargement, pouvoirs)</a><a class="btn" href="seance.html">Régie (votes, questions, écran)</a><a class="btn" href="pupitre.html">Pupitre du président</a><a class="btn clair" href="pv.html">Procès-verbal</a></div></section>
      <section class="carte"><h2>Liens utiles</h2><p class="petit">Page générale de l’assemblée (compte à rebours) : <a href="${esc(C.base)}" target="_blank" rel="noopener">${esc(C.base)}</a></p></section>`;    document.querySelectorAll('[data-va]').forEach(a => a.onclick = e => { e.preventDefault(); onglet = a.dataset.va; afficher(); });
  }

  // ---------------------------------------------------------------- adhérents
  function vueMembres() {
    $c().innerHTML = `<section class="carte"><h2>Importer la liste AssoConnect</h2>
      <p class="petit muted">Exportez vos adhérents depuis AssoConnect (Excel ou CSV), puis choisissez le fichier. Les adhérents déjà présents gardent leur QR code.</p>
      <div class="ligne" style="margin-top:10px"><input type="file" id="fic" accept=".csv,.xlsx,text/csv"></div><div id="previsu"></div></section>
      <section class="carte"><div class="ligne" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Adhérents (${actifs().length})</h2>
        <div class="ligne"><input id="cherche" placeholder="Rechercher…" style="border:1px solid #D0D5DD;border-radius:10px;padding:8px 10px"><button class="btn petit" id="ajout">+ Ajouter</button></div></div>
        <div style="overflow-x:auto"><table class="liste"><thead><tr><th>Nom</th><th>E-mail</th><th>Convocation</th><th>Page</th><th></th></tr></thead><tbody id="tb"></tbody></table></div></section>`;
    const tb = document.getElementById('tb');
    const lignes = q => {
      q = (q || '').toLowerCase();
      tb.innerHTML = membres.filter(m => !q || (m.nom + ' ' + m.prenom + ' ' + (m.email || '')).toLowerCase().includes(q)).map(m => `<tr class="${m.actif ? '' : 'inactif'}">
        <td><b>${esc(m.nom)}</b> ${esc(m.prenom)}${m.actif ? '' : ' <span class="pastille">hors liste</span>'}</td><td>${esc(m.email || '—')}</td>
        <td>${m.convoc_le ? `<span class="pastille ok">${m.convoc_mode === 'papier' ? 'courrier' : 'e-mail'}</span> <span class="petit muted">${fmt(m.convoc_le)}</span>` : '<span class="pastille att">à envoyer</span>'}</td>
        <td>${m.vu_le ? '<span class="pastille ok">ouverte</span>' : '<span class="pastille">non</span>'}</td>
        <td style="white-space:nowrap"><button class="btn clair petit" data-qr="${m.id}">QR</button> <button class="btn clair petit" data-ed="${m.id}">Modifier</button></td></tr>`).join('');
      tb.querySelectorAll('[data-qr]').forEach(b => b.onclick = () => fenetreQr(membres.find(m => m.id == b.dataset.qr)));
      tb.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => fenetreMembre(membres.find(m => m.id == b.dataset.ed)));
    };
    lignes(); document.getElementById('cherche').oninput = e => lignes(e.target.value);
    document.getElementById('ajout').onclick = () => fenetreMembre({nom: '', prenom: '', email: '', actif: true});
    document.getElementById('fic').onchange = e => e.target.files[0] && lireFichier(e.target.files[0]);
  }

  function fenetreQr(m) {
    const lien = lienMembre(m.jeton);
    $modal.innerHTML = `<div class="modal"><div class="carte" style="text-align:center"><h2>${esc(m.prenom)} ${esc(m.nom)}</h2>
      <img src="${qrPng(lien, 320)}" alt="QR code" style="width:240px;height:240px;margin:12px auto;display:block">
      <p class="petit" style="word-break:break-all"><a href="${esc(lien)}" target="_blank" rel="noopener">${esc(lien)}</a></p>
      <div class="ligne" style="justify-content:center;margin-top:12px"><button class="btn clair petit" id="cp">Copier le lien</button><button class="btn clair petit" id="imp">Imprimer sa convocation</button>
      <button class="btn orange petit" id="nj">Nouveau QR code</button><button class="btn petit" id="fm">Fermer</button></div>
      <p class="petit muted" style="margin-top:10px">« Nouveau QR code » rend l’ancien inutilisable (QR perdu ou transmis à quelqu’un d’autre).</p></div></div>`;
    document.getElementById('fm').onclick = fermer;
    document.getElementById('cp').onclick = () => navigator.clipboard.writeText(lien).then(() => message('Lien copié'));
    document.getElementById('imp').onclick = () => imprimer([m]);
    document.getElementById('nj').onclick = async () => {
      if (!confirm('Créer un nouveau QR code pour ' + m.prenom + ' ' + m.nom + ' ? L’ancien ne fonctionnera plus.')) return;
      m.jeton = await appel('admin_membre_nouveau_jeton', {i: m.id}); message('Nouveau QR code créé : pensez à le renvoyer.'); fenetreQr(m);
    };
  }

  function fenetreMembre(m) {
    $modal.innerHTML = `<div class="modal"><form class="carte" id="fm"><h2>${m.id ? 'Modifier' : 'Ajouter'} un adhérent</h2>
      <div class="grille2" style="margin-top:10px"><label class="champ">Nom<input name="nom" value="${esc(m.nom)}" required></label><label class="champ">Prénom<input name="prenom" value="${esc(m.prenom)}"></label></div>
      <label class="champ" style="margin-top:10px">E-mail<input name="email" type="email" value="${esc(m.email || '')}"></label>
      ${m.id ? `<label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" name="actif" ${m.actif ? 'checked' : ''}> Fait partie des adhérents convoqués</label>` : ''}
      <div class="ligne" style="margin-top:14px;justify-content:space-between">${m.id ? '<button type="button" class="btn rouge petit" id="sup">Supprimer</button>' : '<span></span>'}
      <div class="ligne"><button type="button" class="btn clair" id="an">Annuler</button><button class="btn">Enregistrer</button></div></div></form></div>`;
    const f = document.getElementById('fm');
    document.getElementById('an').onclick = fermer;
    f.onsubmit = async ev => {
      ev.preventDefault();
      try { await appel('admin_membre_enregistrer', {m: {id: m.id || null, nom: f.nom.value, prenom: f.prenom.value, email: f.email.value, actif: m.id ? f.actif.checked : true}}); fermer(); await recharger(); vueMembres(); message('Enregistré'); }
      catch (e) { message(e.message, true); }
    };
    if (m.id) document.getElementById('sup').onclick = async () => {
      if (!confirm('Supprimer définitivement ' + m.prenom + ' ' + m.nom + ' ?')) return;
      await appel('admin_membre_supprimer', {i: m.id}); fermer(); await recharger(); vueMembres(); message('Supprimé');
    };
  }

  // Lecture du fichier AssoConnect (CSV ou Excel) et repérage automatique des colonnes.
  async function lireFichier(f) {
    let lignes;
    try {
      if (/\.csv$/i.test(f.name)) {
        const buf = new Uint8Array(await f.arrayBuffer());
        let txt = new TextDecoder('utf-8').decode(buf); if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1252').decode(buf);
        lignes = lireCsv(txt.replace(/^\uFEFF/, ''));
      } else {
        if (!/\.xlsx$/i.test(f.name)) throw new Error('Enregistrez le fichier au format .xlsx ou .csv.');
        lignes = await window.LIRE_XLSX(await f.arrayBuffer());
      }
    } catch (e) { return message('Fichier illisible : ' + e.message, true); }
    const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const iEnt = lignes.findIndex(l => l.some(c => /^nom( de famille)?$/.test(norm(c))));
    if (iEnt < 0) return message('Colonne « Nom » introuvable dans le fichier.', true);
    const ent = lignes[iEnt].map(norm);
    const col = re => ent.findIndex(c => re.test(c));
    const iN = col(/^nom( de famille)?$/), iP = col(/^prenom/), iE = col(/e-?mail|courriel/), iA = col(/^(id|identifiant)( du| de)?( contact)?$|^id contact|numero de contact/);
    // Date d'adhésion (départage à l'ancienneté, règlement intérieur art. 9) : de préférence la première adhésion.
    const iD = ((i => i >= 0 ? i : col(/adhesion|membre depuis|date d.?inscription/))(col(/premiere adhesion|1re adhesion|date de debut d.?adhesion/)));
    const jour = v => { if (v === '' || v == null) return '';
      if (typeof v === 'number' || /^\d{4,5}(\.\d+)?$/.test(String(v))) { const n = +v; if (n > 3000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5).toISOString().slice(0, 10); }
      let m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(String(v).trim()); if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
      m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v).trim()); return m ? m[0] : ''; };
    const rows = lignes.slice(iEnt + 1).map(l => ({nom: l[iN] || '', prenom: iP >= 0 ? l[iP] : '', email: iE >= 0 ? l[iE] : '', ac_id: iA >= 0 ? String(l[iA] || '') : '', adhesion: iD >= 0 ? jour(l[iD]) : ''})).filter(r => String(r.nom).trim());
    const p = document.getElementById('previsu');
    p.innerHTML = `<div class="encadre" style="margin-top:12px"><p><b>${rows.length} adhérent(s) trouvé(s).</b> Colonnes reconnues : nom${iP >= 0 ? ', prénom' : ''}${iE >= 0 ? ', e-mail' : ' (pas de colonne e-mail !)'}${iA >= 0 ? ', identifiant AssoConnect' : ''}${iD >= 0 ? ', date d’adhésion' : ' (pas de date d’adhésion : le départage d’une égalité à l’élection ne sera pas possible)'}.</p>
      <table class="liste" style="margin:8px 0"><tbody>${rows.slice(0, 4).map(r => `<tr><td>${esc(r.nom)}</td><td>${esc(r.prenom)}</td><td>${esc(r.email)}</td></tr>`).join('')}</tbody></table>
      <label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" id="desact"> Retirer de la liste les adhérents absents de ce fichier (ex. cotisation non renouvelée)</label>
      <div class="ligne" style="margin-top:10px"><button class="btn" id="go">Importer</button></div></div>`;
    document.getElementById('go').onclick = async () => {
      try { const r = await appel('admin_importer', {rows, desactiver_absents: document.getElementById('desact').checked});
        const prog = (config.rappels || []).filter(x => x.programme_le && new Date(x.quand) > new Date());
        if (prog.length && (r.desactives || r.ajoutes)) {
          const t = `L’import a ${[r.desactives ? r.desactives + ' adhérent(s) retiré(s)' : '', r.ajoutes ? r.ajoutes + ' ajouté(s)' : ''].filter(Boolean).join(' et ')} alors que ${prog.length} rappel(s) sont déjà programmés avec l’ancienne liste.`;
          const rs = (config.rappels || []).map(x => Object.assign({}, x, x.programme_le && new Date(x.quand) > new Date() ? {a_revoir: true} : {}));
          config = await appel('admin_config', {nouvelle: {rappels: rs, rappels_a_revoir: t}});
          message(`${r.ajoutes} ajouté(s), ${r.maj} mis à jour, ${r.desactives} retiré(s). ${prog.length} rappel(s) déjà programmé(s) : mettez-les à jour dans l’onglet Rappels.`, true);
        } else message(`${r.ajoutes} ajouté(s), ${r.maj} mis à jour, ${r.desactives} retiré(s)`);
        await recharger(); vueMembres(); }
      catch (e) { message(e.message, true); }
    };
  }
  function lireCsv(t) {
    const prem = t.split(/\r?\n/)[0] || '', sep = (prem.match(/;/g) || []).length >= (prem.match(/,/g) || []).length ? ';' : ',';
    const out = []; let l = [], v = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (q) { if (ch === '"') { if (t[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { l.push(v); v = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; l.push(v); out.push(l); l = []; v = ''; }
      else v += ch;
    }
    if (v || l.length) { l.push(v); out.push(l); }
    return out;
  }

  // ---------------------------------------------------------------- convocations
  function blocMicrosoft() {
    const c = M.compte();
    if (M.SIMULATION) return `<p class="alerte ko">Mode simulation : ${DEMO ? 'démonstration' : 'l’inscription Microsoft 365 n’est pas encore renseignée dans config.js'}. Les e-mails ne partent pas réellement.</p>`;
    return c ? `<p>Connecté : <b>${esc(c.name || '')}</b> (${esc(c.username)}) · envoi depuis <b>${esc(config.expediteur)}</b> <button class="btn clair petit" id="msout">Changer de compte</button></p>`
      : `<p>Connectez-vous avec votre compte Microsoft 365 de l’ASSDCA pour envoyer depuis <b>${esc(config.expediteur)}</b>.</p><p style="margin-top:8px"><button class="btn" id="msin">Se connecter à Microsoft 365</button></p>`;
  }
  function brancherMicrosoft(apres) {
    const i = document.getElementById('msin'), o = document.getElementById('msout');
    if (i) i.onclick = async () => { try { await M.connexion(config.expediteur); apres(); } catch (e) { message(e.message, true); } };
    if (o) o.onclick = async () => { await M.deconnexion(); apres(); };
  }
  const apercuHtml = html => html.replace(/cid:logo/g, 'logo.png');

  function vueConvoc() {
    const a = actifs(), avec = a.filter(m => m.email), aFaire = avec.filter(m => !m.convoc_le), papier = a.filter(m => !m.email);
    const ex = EXEMPLE;
    $c().innerHTML = `<section class="carte"><h2>Envoi depuis Microsoft 365</h2>${blocMicrosoft()}</section>
      <section class="carte"><h2>Convocations par e-mail</h2>
        <p class="petit muted">Chaque adhérent reçoit sa convocation, son QR code personnel et, en pièce jointe, la convocation et le formulaire de pouvoir (PDF). Un envoi toutes les 2 secondes environ (limite de Microsoft 365) : gardez la page ouverte.</p>
        <div class="grille2" style="margin-top:12px">
          <label class="champ">Destinataires<select id="dest">
            <option value="afaire">Adhérents pas encore convoqués (${aFaire.length})</option>
            <option value="tous">Tous les adhérents avec e-mail (${avec.length})</option>
            <option value="test">Un test à une adresse de mon choix</option></select></label>
          <label class="champ" id="ltest" hidden>Adresse de test<input id="atest" type="email" placeholder="morgan.jovelin@assdca.fr"></label></div>
        <div class="ligne" style="margin-top:12px"><button class="btn" id="envoi">Envoyer</button><button class="btn clair" id="voir">Aperçu</button></div>
        <div id="prog" style="margin-top:12px"></div></section>
      <section class="carte"><h2>Convocations par courrier</h2>
        <p>${papier.length} adhérent(s) sans e-mail. Chaque feuille comporte son QR code personnel ; joignez le formulaire de pouvoir (<a href="convocation.pdf" target="_blank" rel="noopener">PDF commun</a>).</p>
        <div class="ligne" style="margin-top:10px"><button class="btn" id="imp" ${papier.length ? '' : 'disabled'}>Imprimer les convocations papier</button>
        <button class="btn clair" id="post" ${papier.filter(m => !m.convoc_le).length ? '' : 'disabled'}>Marquer comme postées</button></div></section>`;
    brancherMicrosoft(vueConvoc);
    const dest = document.getElementById('dest');
    dest.onchange = () => { document.getElementById('ltest').hidden = dest.value !== 'test'; };
    document.getElementById('voir').onclick = () => {
      const {sujet, html} = M.convocation(config, ex);
      $modal.innerHTML = `<div class="modal"><div class="carte" style="max-width:720px"><h2>Aperçu – ${esc(ex.prenom)} ${esc(ex.nom)}</h2><p class="petit muted" style="margin:6px 0 10px">Objet : ${esc(sujet)}</p>
        <iframe class="apercu" sandbox="" id="ifr"></iframe><p style="margin-top:10px;text-align:right"><button class="btn" id="fm">Fermer</button></p></div></div>`;
      document.getElementById('ifr').srcdoc = apercuHtml(html).replace(/cid:qr/g, qrPng(lienMembre(ex.jeton), 300));
      document.getElementById('fm').onclick = fermer;
    };
    document.getElementById('envoi').onclick = async () => {
      if (!M.SIMULATION && !M.compte()) return message('Connectez-vous d’abord à Microsoft 365.', true);
      let liste;
      if (dest.value === 'test') {
        const adr = document.getElementById('atest').value.trim(); if (!adr) return message('Indiquez l’adresse de test.', true);
        liste = [Object.assign({}, ex, {email: adr, test: true})];
      } else liste = dest.value === 'tous' ? avec : aFaire;
      if (!liste.length) return message('Aucun destinataire.', true);
      if (!liste[0].test && !confirm(`Envoyer la convocation à ${liste.length} adhérent(s) depuis ${config.expediteur} ?`)) return;
      await envoyerLot(liste, m => M.convocation(config, m), true, null, 'Convocation');
    };
    document.getElementById('imp').onclick = () => imprimer(papier);
    document.getElementById('post').onclick = async () => {
      const ids = papier.filter(m => !m.convoc_le).map(m => m.id);
      if (!confirm(`Marquer ${ids.length} convocation(s) papier comme postée(s) ?`)) return;
      await appel('admin_marquer_convoque', {ids, mode: 'papier'}); await recharger(); vueConvoc(); message('Noté');
    };
  }

  // Envoi d'une série d'e-mails, avec barre de progression ; les convocations envoyées sont notées au fur et à mesure.
  async function envoyerLot(liste, modele, avecPdf, differe, type, rappel) {
    const prog = document.getElementById('prog'); occupe = true;
    const btns = $c().querySelectorAll('button'); btns.forEach(b => b.disabled = true);
    let ok = 0; const erreurs = [], faits = [];
    const maj = () => { prog.innerHTML = `<div class="barre"><div style="width:${Math.round((ok + erreurs.length) / liste.length * 100)}%"></div></div><p class="petit" style="margin-top:6px">${ok} envoyé(s) sur ${liste.length}${erreurs.length ? ` · ${erreurs.length} erreur(s)` : ''}</p>`; };
    maj();
    for (const m of liste) {
      try {
        const {sujet, html} = modele(m);
        await M.envoyer({exp: config.expediteur, a: m.email, sujet: (m.test ? '[TEST] ' : '') + sujet, html, pieces: await M.piecesCommunes(m, avecPdf), differe, rappel: m.test ? null : rappel});
        ok++; if (!m.test) faits.push(m.id);
        if (type === 'Convocation' && faits.length >= 10) { await appel('admin_marquer_convoque', {ids: faits.splice(0), mode: 'email'}); }
      } catch (e) { erreurs.push(`${m.prenom} ${m.nom} (${m.email}) : ${e.message}`); if (/Session|reconnect/i.test(e.message)) break; }
      maj(); if (!M.SIMULATION) await pause(2100);
    }
    if (type === 'Convocation' && faits.length) await appel('admin_marquer_convoque', {ids: faits, mode: 'email'}).catch(() => {});
    if (!liste[0].test) await appel('admin_noter_envoi', {type, programme_pour: differe || null, nb: ok, detail: erreurs.length ? erreurs.length + ' erreur(s)' : ''}).catch(() => {});
    occupe = false;
    await recharger();
    btns.forEach(b => b.disabled = false);
    prog.innerHTML += erreurs.length ? `<div class="alerte ko" style="margin-top:8px"><b>Non envoyés :</b><br>${erreurs.map(esc).join('<br>')}</div>`
      : `<div class="alerte ok" style="margin-top:8px">${M.SIMULATION ? 'Simulation terminée : ' : ''}${ok} e-mail(s) ${differe ? 'programmé(s) pour le ' + fmt(differe) : 'envoyé(s)'}.</div>`;
    return ok;
  }

  // Feuilles de convocation papier, une par adhérent, avec son QR code personnel.
  function imprimer(liste) {
    const c = config, d = new Date(c.date_ag);
    const date = d.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris'});
    const heure = d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'}).replace(':', ' h ');
    const qrRepas = c.diner_lien ? qrPng(c.diner_lien, 300) : '';
    const feuilles = liste.map(m => `<section class="f"><header><img src="logo.png" alt=""><div><b>Association de Sauvetage et de Secourisme</b><br>Dieppe Côte d’Albâtre<br><small>8 rue Léon Rogé, 76200 Dieppe</small></div></header>
      <h1>Convocation à l’assemblée générale ordinaire</h1>
      <p>${esc(m.prenom)} ${esc(m.nom)},</p>
      <p>J’ai le plaisir de vous convier à l’assemblée générale ordinaire de l’ASSDCA, qui se tiendra le <b>${esc(date)} à ${esc(heure)}</b>, ${esc(c.lieu)}, ${esc(c.adresse)} (accueil à partir de ${esc(c.accueil)}).</p>
      <h2>Ordre du jour</h2><ol>${(c.odj || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>
      <div class="qr"><img src="${qrPng(lienMembre(m.jeton), 420)}" alt=""><div><b>Votre QR code personnel</b><br>Scannez-le avec votre smartphone : compte à rebours, informations pratiques et, le jour de l’assemblée, vos votes. Le jour J, scannez aussi le QR code affiché à l’entrée. Sans smartphone, un bulletin papier vous sera remis.</div></div>
      ${c.diner_lien ? `<div class="qr"><img src="${qrRepas}" alt=""><div><b>Dîner de l’assemblée générale : ${esc(c.diner_prix)} par personne</b><br>À régler en ligne au plus tard le ${esc(c.diner_limite)}, en scannant ce QR code.</div></div>` : ''}
      <p>Si vous ne pouvez pas être présent, vous pouvez donner pouvoir à un autre membre (2 pouvoirs maximum, article 11 des statuts) avec le formulaire joint.</p>
      <p class="sig">Morgan JOVELIN<br>Président de l’ASSDCA</p>
      <p class="rgpd">Données personnelles : utilisées uniquement pour l’émargement, le vote et le procès-verbal, puis effacées après archivage. Ce QR code est personnel.</p></section>`).join('');
    const w = window.open('', '_blank');
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Convocations papier</title><base href="${location.href.replace(/[^/]*$/, '')}">
      <link rel="stylesheet" href="fonts.css"><style>
      @page{size:A4;margin:14mm}body{font:10.5pt/1.45 'Open Sans',Arial,sans-serif;color:#101828;margin:0}
      .f{page-break-after:always;max-width:180mm;margin:0 auto}.f:last-child{page-break-after:auto}
      header{display:flex;gap:12px;align-items:center;border-bottom:3px solid #1C1C68;padding-bottom:8px;margin-bottom:14px;color:#1C1C68}header img{width:56px;height:56px}
      h1{font:800 15pt Montserrat,Arial;color:#1C1C68;margin:6px 0 12px}h2{font:700 11pt Montserrat,Arial;color:#1C1C68;margin:12px 0 4px}ol{margin:0;padding-left:20px}
      .qr{display:flex;gap:14px;align-items:center;background:#F1F4F4;border-left:5px solid #1C1C68;padding:10px;margin:12px 0;border-radius:6px}.qr img{width:34mm;height:34mm}
      .sig{text-align:right;margin-top:16px}.rgpd{font-size:8pt;color:#5A5A7A;margin-top:14px}</style></head><body>${feuilles}
      </body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 800);
  }

  // ---------------------------------------------------------------- rappels
  const RAPPELS_DEFAUT = [
    {id: 'diner', titre: 'Rappel du dîner', quand: '2027-01-14T09:00', sujet: 'AG ASSDCA du 13 février : pensez à réserver votre dîner',
      texte: 'Vous avez jusqu’au 17 janvier 2027 à minuit pour réserver et régler votre dîner de l’assemblée générale (20 € par personne).\nSi c’est déjà fait, merci, et à très bientôt !'},
    {id: 'semaine', titre: 'Une semaine avant', quand: '2027-02-06T10:00', sujet: 'AG ASSDCA : rendez-vous samedi 13 février',
      texte: 'Notre assemblée générale a lieu samedi 13 février à 14 h 00 au Grand Casino de Dieppe (accueil à partir de 13 h 30).\nVous ne pourrez pas venir ? Pensez à donner pouvoir à un autre membre avec le formulaire de votre convocation.'},
    {id: 'veille', titre: 'La veille', quand: '2027-02-12T18:00', sujet: 'Demain, l’assemblée générale de l’ASSDCA',
      texte: 'C’est demain ! Rendez-vous à 14 h 00 au Grand Casino de Dieppe, accueil à partir de 13 h 30.\nPensez à charger votre téléphone : à votre arrivée, scannez le QR code affiché à l’entrée. Gardez cet e-mail.'}];

  function vueRappels() {
    const rappels = config.rappels && config.rappels.length ? config.rappels : RAPPELS_DEFAUT.map(r => Object.assign({}, r));
    const avec = actifs().filter(m => m.email);
    $c().innerHTML = `<section class="carte"><h2>Envoi depuis Microsoft 365</h2>${blocMicrosoft()}</section>
      <section class="carte"><h2>Rappels automatiques</h2><p class="petit muted">Les rappels sont préparés maintenant et Microsoft 365 les envoie tout seul à la date prévue, même si votre ordinateur est éteint. Ils partent aux ${avec.length} adhérents avec e-mail, chacun avec son QR code personnel. Programmez-les après l’envoi des convocations.</p>
      <div id="lr"></div><div id="prog" style="margin-top:12px"></div></section>
      <section class="carte"><h2>Historique des envois</h2><div id="hist" class="petit muted">…</div></section>`;
    brancherMicrosoft(vueRappels);
    document.getElementById('lr').innerHTML = rappels.map((r, i) => `<div class="encadre" style="margin-top:12px" data-i="${i}">
      <div class="ligne" style="justify-content:space-between"><h3>${esc(r.titre)}</h3>${r.programme_le ? (r.a_revoir ? '<span class="pastille att">à mettre à jour</span>' : `<span class="pastille ok">programmé le ${fmt(r.programme_le)}</span>`) : '<span class="pastille att">non programmé</span>'}</div>
      <div class="grille2" style="margin-top:8px"><label class="champ">Date et heure d’envoi<input type="datetime-local" data-k="quand" value="${esc(r.quand)}"></label><label class="champ">Objet<input data-k="sujet" value="${esc(r.sujet)}"></label></div>
      <label class="champ" style="margin-top:8px">Message<textarea rows="3" data-k="texte">${esc(r.texte)}</textarea></label>
      <div class="ligne" style="margin-top:8px"><button class="btn petit" data-prog="${i}">${r.programme_le ? 'Mettre à jour (liste actuelle)' : 'Programmer ce rappel'}</button>${r.programme_le ? `<button class="btn clair petit" data-annul="${i}">Annuler ce rappel</button>` : ''}<button class="btn clair petit" data-test="${i}">M’envoyer un test maintenant</button></div></div>`).join('')
      + (config.rappels_a_revoir ? `<div class="alerte ko" style="margin-top:12px">${esc(config.rappels_a_revoir)} Cliquez sur « Mettre à jour (liste actuelle) » pour chaque rappel programmé.</div>` : '');
    const lire = i => { const b = document.querySelector(`[data-i="${i}"]`); const r = rappels[i]; b.querySelectorAll('[data-k]').forEach(x => r[x.dataset.k] = x.value); return r; };
    const sauver = async () => { config = await appel('admin_config', {nouvelle: {rappels}}); };
    document.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
      if (!M.SIMULATION && !M.compte()) return message('Connectez-vous d’abord à Microsoft 365.', true);
      const adr = prompt('Adresse e-mail pour le test :', M.compte() ? M.compte().username : ''); if (!adr) return;
      const r = lire(b.dataset.test), ex = EXEMPLE;
      await envoyerLot([Object.assign({}, ex, {email: adr, test: true})], m => M.rappel(config, m, r.sujet, r.texte), false, null, 'Rappel');
    });
    // Supprime les e-mails encore en attente d’un rappel déjà programmé (boîte d’envoi Microsoft 365).
    const retirer = async r => {
      message('Recherche des e-mails en attente de « ' + r.titre + ' »…');
      const n = await M.annulerRappel(config.expediteur, r.id || r.titre, r.sujet_programme || r.sujet);
      await appel('admin_noter_envoi', {type: 'Annulation du rappel « ' + r.titre + ' »', programme_pour: null, nb: n, detail: 'e-mails en attente supprimés'}).catch(() => {});
      return n;
    };
    document.querySelectorAll('[data-prog]').forEach(b => b.onclick = async () => {
      if (!M.SIMULATION && !M.compte()) return message('Connectez-vous d’abord à Microsoft 365.', true);
      const r = lire(b.dataset.prog), quand = new Date(r.quand);
      if (!(quand > new Date(Date.now() + 10 * 60e3))) return message('Choisissez une date future (au moins dans 10 minutes).', true);
      if (!confirm(r.programme_le ? `Mettre à jour « ${r.titre} » : les e-mails encore en attente sont supprimés, puis le rappel est reprogrammé pour les ${avec.length} adhérent(s) de la liste actuelle, envoi le ${fmt(quand.toISOString())}. Continuer ?`
        : `Programmer « ${r.titre} » pour ${avec.length} adhérent(s), envoi le ${fmt(quand.toISOString())} ?`)) return;
      let suppr = 0;
      if (r.programme_le) { try { suppr = await retirer(r); } catch (e) { return message('Les rappels en attente n’ont pas pu être supprimés : ' + e.message + '. Rien n’a été reprogrammé.', true); } }
      const n = await envoyerLot(avec, m => M.rappel(config, m, r.sujet, r.texte), false, quand.toISOString(), 'Rappel « ' + r.titre + ' »', r.id || r.titre);
      if (n) { r.programme_le = new Date().toISOString(); r.sujet_programme = r.sujet; r.a_revoir = false; await sauver(); if (config.rappels_a_revoir && !rappels.some(x => x.a_revoir)) config = await appel('admin_config', {nouvelle: {rappels_a_revoir: null}});
        vueRappels(); message((r.programme_le && suppr ? suppr + ' e-mail(s) en attente supprimé(s), ' : '') + n + ' e-mail(s) programmé(s).'); }
    });
    document.querySelectorAll('[data-annul]').forEach(b => b.onclick = async () => {
      if (!M.SIMULATION && !M.compte()) return message('Connectez-vous d’abord à Microsoft 365.', true);
      const r = lire(b.dataset.annul);
      if (!confirm(`Annuler « ${r.titre} » ? Les e-mails encore en attente dans la boîte d’envoi de ${config.expediteur} seront supprimés.`)) return;
      try { const n = await retirer(r); r.programme_le = null; r.a_revoir = false; await sauver(); if (config.rappels_a_revoir && !rappels.some(x => x.a_revoir)) config = await appel('admin_config', {nouvelle: {rappels_a_revoir: null}}); vueRappels(); message(n + ' e-mail(s) en attente supprimé(s).'); }
      catch (e) { message('Annulation impossible : ' + e.message, true); }
    });
    appel('admin_envois').then(h => {
      document.getElementById('hist').innerHTML = h.length ? h.map(e => `<p>${fmt(e.le)} · <b>${esc(e.type)}</b> · ${e.nb} e-mail(s)${e.programme_pour ? ' programmé(s) pour le ' + fmt(e.programme_pour) : ''}${e.detail ? ' · ' + esc(e.detail) : ''}</p>`).join('') : 'Aucun envoi pour l’instant.';
    }).catch(() => {});
  }

  // ---------------------------------------------------------------- réglages
  function vueReglages() {
    const c = config, d = new Date(c.date_ag);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
    const menu = c.diner_menu || [];
    $c().innerHTML = `<form class="carte" id="fr"><h2>L’assemblée</h2>
      <div class="grille2"><label class="champ">Titre<input name="titre" value="${esc(c.titre)}"></label><label class="champ">Date et heure de début<input type="datetime-local" name="date_ag" value="${local}"></label>
      <label class="champ">Accueil à partir de<input name="accueil" value="${esc(c.accueil)}"></label><label class="champ">Lieu<input name="lieu" value="${esc(c.lieu)}"></label>
      <label class="champ">Adresse<input name="adresse" value="${esc(c.adresse)}"></label><label class="champ">Date limite des candidatures au CA<input name="candidatures" value="${esc(c.candidatures || '')}"></label></div>
      <label class="champ" style="margin-top:12px">Ordre du jour (un point par ligne)<textarea name="odj" rows="8">${esc((c.odj || []).join('\n'))}</textarea></label>
      <h2 style="margin-top:18px">Le dîner</h2>
      <div class="grille2"><label class="champ">Prix<input name="diner_prix" value="${esc(c.diner_prix || '')}"></label><label class="champ">Paiement au plus tard le<input name="diner_limite" value="${esc(c.diner_limite || '')}"></label></div>
      <label class="champ" style="margin-top:12px">Lien de paiement AssoConnect<input name="diner_lien" value="${esc(c.diner_lien || '')}"></label>
      <h2 style="margin-top:18px">Page publique</h2>
      <div class="grille2"><label class="champ">Lien de paiement de la cotisation (AssoConnect)<input name="cotisation_lien" placeholder="https://…" value="${esc(c.cotisation_lien || '')}"></label><label class="champ">Adresse de contact affichée<input name="contact" type="email" placeholder="contact@assdca.fr" value="${esc(c.contact || '')}"></label></div>
      <div class="grille2" style="margin-top:12px"><label class="champ">Entrée<input name="m0" value="${esc(menu[0] || '')}"></label><label class="champ">Plat<input name="m1" value="${esc(menu[1] || '')}"></label><label class="champ">Dessert<input name="m2" value="${esc(menu[2] || '')}"></label></div>
      <h2 style="margin-top:18px">Envoi des e-mails</h2>
      <label class="champ">Adresse d’envoi<input name="expediteur" type="email" value="${esc(c.expediteur || '')}"></label>
      <p style="margin-top:14px"><button class="btn">Enregistrer</button></p></form>
      <form class="carte" id="fp"><h2>Mot de passe de l’administration</h2><div class="grille2"><label class="champ">Actuel<input type="password" name="a" autocomplete="current-password" required></label><label class="champ">Nouveau (14 caractères minimum)<input type="password" name="n" autocomplete="new-password" required></label></div>
      <p style="margin-top:12px"><button class="btn clair">Changer le mot de passe</button></p></form>
      <section class="carte"><h2>Clé de l’Espace ASSDCA</h2>
      <p class="petit muted">Elle permet à la page « Assemblée » de l’Espace de lire l’ordre du jour, qui n’est plus sur la page publique. Avec elle, on ne lit que les informations de la page d’un adhérent : aucun adhérent, aucun vote. Collez-la dans l’Espace, page Assemblée, puis ne la transmettez à personne d’autre.</p>
      <p id="cleesp" class="petit" style="margin-top:10px;word-break:break-all"></p>
      <p class="ligne" style="margin-top:10px"><button class="btn clair" id="cleaff" type="button">Afficher et copier la clé</button><button class="btn clair" id="cleren" type="button">Renouveler la clé</button></p></section>`;
    const cle = async neuve => {
      try { const k = await appel('admin_cle_espace', {nouvelle: neuve}); document.getElementById('cleesp').textContent = k;
        try { await navigator.clipboard.writeText(k); message(neuve ? 'Nouvelle clé copiée : collez-la dans l’Espace' : 'Clé copiée'); } catch (e) { message('Clé affichée'); } }
      catch (e) { message(e.message, true); }
    };
    document.getElementById('cleaff').onclick = () => cle(false);
    document.getElementById('cleren').onclick = () => { if (confirm('Renouveler la clé ? L’Espace ne lira plus l’ordre du jour tant que la nouvelle clé n’y aura pas été collée.')) cle(true); };
    const f = document.getElementById('fr');
    f.onsubmit = async ev => {
      ev.preventDefault();
      const v = n => f[n].value.trim();
      const nouvelle = {titre: v('titre'), date_ag: new Date(f.date_ag.value).toISOString(), accueil: v('accueil'), lieu: v('lieu'), adresse: v('adresse'), candidatures: v('candidatures'),
        odj: f.odj.value.split('\n').map(x => x.trim()).filter(Boolean), diner_prix: v('diner_prix'), diner_limite: v('diner_limite'), diner_lien: v('diner_lien'), cotisation_lien: v('cotisation_lien'), contact: v('contact'),
        diner_menu: [v('m0'), v('m1'), v('m2')].filter(Boolean), expediteur: v('expediteur')};
      if (nouvelle.cotisation_lien && !/^https:\/\/[^\s"<>]+$/.test(nouvelle.cotisation_lien)) return message('Le lien de la cotisation doit commencer par https://', true);
      try { config = await appel('admin_config', {nouvelle}); message('Réglages enregistrés'); } catch (e) { message(e.message, true); }
    };
    const p = document.getElementById('fp');
    p.onsubmit = async ev => { ev.preventDefault(); try { await appel('admin_changer_mdp', {ancien: p.a.value, nouveau: p.n.value}); p.reset(); message('Mot de passe changé'); } catch (e) { message(e.message, true); } };
  }

  // ---------------------------------------------------------------- journal
  // ---------------------------------------------------------------- après l'AG : archivage puis effacement
  function vueArchive() {
    const c = config, ok = c.etat === 'cloture';
    $c().innerHTML = `<section class="carte"><h2>1. Archiver</h2><p class="petit muted">Le procès-verbal et la feuille d’émargement (avec les signatures), les résultats, l’empreinte de contrôle et le journal sont préparés puis déposés dans un dossier SharePoint. Imprimez aussi le procès-verbal pour le faire signer.</p>
        ${ok ? '' : '<p class="alerte ko" style="margin-top:8px">La séance n’est pas encore close (régie, onglet Séance). L’archivage est possible, mais l’empreinte des résultats n’est figée qu’à la clôture.</p>'}
        <label class="champ" style="margin-top:10px">Lien du dossier SharePoint d’archive<input id="ar_lien" placeholder="https://…sharepoint.com/…" value="${esc(c.archive_lien || '')}"></label>
        <p class="petit muted">Dans SharePoint, ouvrez le dossier, puis « Copier le lien ». Le lien sert seulement à trouver le dossier : les droits restent ceux de SharePoint.</p>
        <div style="margin-top:12px">${blocMicrosoft()}</div>
        <div class="ligne" style="margin-top:12px"><button class="btn" id="ar_go">Archiver dans SharePoint</button><button class="btn clair" id="ar_dl">Télécharger les fichiers</button></div>
        <div id="prog" style="margin-top:10px"></div>${c.archive_le ? `<p class="alerte ok" style="margin-top:8px">Archives déposées le ${esc(fmt(c.archive_le))} (${esc(String(c.archive_nb || ''))} fichiers).</p>` : ''}</section>
      <section class="carte"><h2>2. Effacer les données personnelles</h2><p class="petit">Une fois les archives vérifiées dans SharePoint : régie, onglet Séance, « Effacer les données personnelles ». Les signatures, e-mails, liens personnels, pouvoirs en ligne, votes nominatifs et photos des candidats sont supprimés. Les résultats restent pour le procès-verbal.</p>
        <p style="margin-top:8px">${c.purge ? `<span class="alerte ok">Données effacées le ${esc(fmt(c.purge))}.</span>` : '<a class="btn clair" href="seance.html">Ouvrir la régie</a>'}</p></section>`;
    brancherMicrosoft(vueArchive);
    const lien = () => document.getElementById('ar_lien').value.trim();
    document.getElementById('ar_dl').onclick = async () => { try { const f = await fichiersArchive(); f.forEach((x, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([x.contenu], {type: x.type})); a.download = x.nom; a.click(); }, i * 400)); } catch (e) { message(e.message, true); } };
    document.getElementById('ar_go').onclick = async () => {
      if (!/^https:\/\/[^\s"<>]+$/.test(lien())) return message('Collez le lien du dossier SharePoint (il commence par https://).', true);
      if (!M.SIMULATION && !M.compte()) return message('Connectez-vous d’abord à Microsoft 365.', true);
      const prog = document.getElementById('prog');
      try { prog.innerHTML = '<p class="petit">Préparation des fichiers…</p>'; const f = await fichiersArchive();
        prog.innerHTML = `<p class="petit">Dépôt de ${f.length} fichiers…</p>`; const faits = await M.deposer(lien(), f);
        config = await appel('admin_config', {nouvelle: {archive_lien: lien(), archive_le: new Date().toISOString(), archive_nb: faits.length}});
        vueArchive(); message((M.SIMULATION ? 'Simulation : ' : '') + faits.length + ' fichiers déposés : ' + faits.join(', ') + '.');
      } catch (e) { prog.innerHTML = ''; message(e.message, true); }
    };
  }
  // Prépare les fichiers d'archive : le procès-verbal est rendu par sa propre page, dans un cadre invisible
  async function fichiersArchive() {
    const an = new Date(config.date_ag).getFullYear(), cadre = document.createElement('iframe');
    cadre.style.cssText = 'position:fixed;left:-10000px;top:0;width:1100px;height:1400px;border:0'; cadre.src = 'pv.html'; document.body.appendChild(cadre);
    try {
      const doc = await new Promise((ok, ko) => { let n = 0; const t = setInterval(() => { const d = cadre.contentDocument; if (d && d.getElementById('pvdoc') && cadre.contentWindow.PV_CANON && cadre.contentWindow.PV_CANON().empreinte !== undefined) { clearInterval(t); ok(d); } else if (++n > 80) { clearInterval(t); ko(new Error('Le procès-verbal n’a pas pu être préparé.')); } }, 250); });
      const css = [...doc.querySelectorAll('style')].map(x => x.textContent).join('\n') + '\n' + (await (await fetch('app.css')).text());
      const lg = await logo64(), page = (t, el) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(t)}</title><style>${css}\nbody{background:#fff}.doc{box-shadow:none}</style></head><body>${el.outerHTML.replace(/src="logo.png"/g, 'src="' + lg + '"')}</body></html>`;
      const canon = cadre.contentWindow.PV_CANON(), res = await appel('admin_pv'), journal = await appel('admin_journal');
      const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const lignes = [['Vote', 'Type', 'Option', 'Voix', 'Bulletins', 'Blancs', 'Voix attendues'].map(q).join(';')];
      res.resolutions.forEach(r => ((r.resultats || {}).options || []).forEach(o => lignes.push([r.ordre + '. ' + r.titre, r.type, o.libelle, o.voix, (r.resultats || {}).bulletins, (r.resultats || {}).blancs, r.voix_attendues].map(q).join(';'))));
      return [
        {nom: `PV_AG_${an}.html`, type: 'text/html', contenu: page('Procès-verbal ' + an, doc.getElementById('pvdoc'))},
        {nom: `Emargement_AG_${an}.html`, type: 'text/html', contenu: page('Feuille d’émargement ' + an, doc.getElementById('emarg'))},
        {nom: `Resultats_AG_${an}.csv`, type: 'text/csv', contenu: '\ufeff' + lignes.join('\r\n')},
        {nom: `Controle_empreinte_AG_${an}.txt`, type: 'text/plain', contenu: `Empreinte SHA-256 des résultats de l’assemblée générale ${an}\n${canon.empreinte || '(aucun vote clos)'}\n\nTexte contrôlé (une ligne par vote) :\n${canon.texte}\n\nPour vérifier : enregistrez le texte contrôlé seul, sans retour à la ligne final, dans un fichier, puis calculez son SHA-256 (par exemple « certutil -hashfile fichier.txt SHA256 » sous Windows). Le résultat doit être identique à l’empreinte.\n`},
        {nom: `Journal_AG_${an}.csv`, type: 'text/csv', contenu: '\ufeff' + ['"Date";"Événement"', ...journal.slice().reverse().map(x => q(new Date(x.le).toLocaleString('fr-FR', {timeZone: 'Europe/Paris'})) + ';' + q(x.texte))].join('\r\n')}];
    } finally { cadre.remove(); }
  }
  let logoData = null;
  async function logo64() { if (logoData) return logoData; const b = await (await fetch('logo.png')).blob(); logoData = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); return logoData; }

  async function vueJournal() {
    $c().innerHTML = '<section class="carte"><h2>Journal</h2><div class="journal" id="j">…</div></section>';
    const j = await appel('admin_journal');
    document.getElementById('j').innerHTML = j.map(x => `<p><time>${fmt(x.le)}</time>${esc(x.texte)}</p>`).join('') || '<p>Vide.</p>';
  }

  if (tok) demarrer(); else ecranConnexion();
})();
