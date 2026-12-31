// Envoi des e-mails depuis la boîte de l'association (Microsoft 365), directement depuis le navigateur.
// Aucun mot de passe ni secret n'est stocké : l'administrateur se connecte avec son compte Microsoft.
(function () {
  const {C, DEMO, esc, lienMembre, qrPng} = window.VOTE;
  const SIMULATION = DEMO || !C.clientId;
  let app = null, compte = null;

  function getApp() {
    if (app) return app;
    app = new msal.PublicClientApplication({
      auth: {clientId: C.clientId, authority: 'https://login.microsoftonline.com/' + C.tenantId,
        redirectUri: location.origin + location.pathname},
      cache: {cacheLocation: 'sessionStorage'}
    });
    return app;
  }
  async function init() {
    if (SIMULATION) return null;
    await getApp().initialize();
    const r = await app.handleRedirectPromise().catch(() => null);
    compte = (r && r.account) || app.getAllAccounts()[0] || null;
    return compte;
  }
  const portees = exp => (compte && exp && compte.username.toLowerCase() === exp.toLowerCase()) ? ['Mail.Send'] : ['Mail.Send.Shared'];
  // retrouver et supprimer les rappels en attente demande l’accès à la boîte d’envoi
  const porteesBoite = exp => (compte && exp && compte.username.toLowerCase() === exp.toLowerCase()) ? ['Mail.ReadWrite'] : ['Mail.ReadWrite.Shared'];
  // repère invisible posé sur chaque rappel programmé, pour le retrouver dans la boîte d’envoi
  const REPERE = 'String {8f2b6c1e-3d4a-4e9b-9c7d-5a1e2f3b4c6d} Name AGVoteRappel';
  async function connexion(exp) {
    if (SIMULATION) return {username: 'simulation@assdca.fr', name: 'Mode simulation'};
    const r = await app.loginPopup({scopes: ['User.Read', ...portees(exp)], prompt: 'select_account'});
    compte = r.account; return compte;
  }
  async function deconnexion() { if (!SIMULATION && compte) await app.logoutPopup({account: compte}).catch(() => {}); compte = null; }
  async function jetonGraph(exp, scopes) {
    const req = {scopes: scopes || portees(exp), account: compte};
    try { return (await app.acquireTokenSilent(req)).accessToken; }
    catch (e) { return (await app.acquireTokenPopup(req)).accessToken; }
  }

  // Pièces jointes communes (convocation PDF, logo), chargées une fois.
  const cache = {};
  async function enBase64(url) {
    if (cache[url]) return cache[url];
    const r = await fetch(url); if (!r.ok) throw new Error('Fichier introuvable : ' + url);
    const b = new Uint8Array(await r.arrayBuffer()); let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return (cache[url] = btoa(s));
  }
  const piece = (nom, type, b64, cid) => Object.assign({'@odata.type': '#microsoft.graph.fileAttachment', name: nom, contentType: type, contentBytes: b64},
    cid ? {contentId: cid, isInline: true} : {});

  async function envoyer({exp, a, sujet, html, pieces, differe, rappel}) {
    if (SIMULATION) { await new Promise(r => setTimeout(r, 120)); return; }
    const message = {subject: sujet, body: {contentType: 'HTML', content: html}, toRecipients: [{emailAddress: {address: a}}],
      from: {emailAddress: {address: exp}}, attachments: pieces || []};
    if (differe) message.singleValueExtendedProperties = [{id: 'SystemTime 0x3FEF', value: new Date(differe).toISOString()}].concat(rappel ? [{id: REPERE, value: rappel}] : []);
    const moi = compte.username.toLowerCase() === exp.toLowerCase();
    const url = 'https://graph.microsoft.com/v1.0/' + (moi ? 'me' : 'users/' + encodeURIComponent(exp)) + '/sendMail';
    for (let essai = 0; essai < 4; essai++) {
      const r = await fetch(url, {method: 'POST', headers: {Authorization: 'Bearer ' + await jetonGraph(exp), 'Content-Type': 'application/json'},
        body: JSON.stringify({message, saveToSentItems: true})});
      if (r.status === 202) return;
      if (r.status === 429 || r.status >= 500) { const w = parseInt(r.headers.get('Retry-After') || '20', 10); await new Promise(x => setTimeout(x, w * 1000)); continue; }
      let m = 'Erreur ' + r.status; try { m = (await r.json()).error.message || m; } catch (e) {}
      if (r.status === 403) m += ' (vérifiez que votre compte a le droit « Envoyer en tant que » sur ' + exp + ')';
      throw new Error(m);
    }
    throw new Error('Microsoft 365 refuse temporairement les envois : réessayez plus tard.');
  }

  // Supprime de la boîte d’envoi les e-mails d’un rappel programmé et pas encore parti.
  // Les rappels programmés par cette version portent un repère ; les plus anciens sont reconnus à leur objet.
  async function annulerRappel(exp, id, sujet) {
    if (SIMULATION) { await new Promise(r => setTimeout(r, 200)); return 0; }
    const moi = compte.username.toLowerCase() === exp.toLowerCase(), base = 'https://graph.microsoft.com/v1.0/' + (moi ? 'me' : 'users/' + encodeURIComponent(exp));
    const jeton = await jetonGraph(exp, porteesBoite(exp)), h = {Authorization: 'Bearer ' + jeton};
    let url = base + "/mailFolders('outbox')/messages?$top=100&$select=id,subject&$expand=" + encodeURIComponent(`singleValueExtendedProperties($filter=id eq '${REPERE}')`);
    const cibles = [];
    while (url) {
      const r = await fetch(url, {headers: h});
      if (!r.ok) { let m = 'Erreur ' + r.status; try { m = (await r.json()).error.message || m; } catch (e) {}
        if (r.status === 403) m += ' (votre compte doit avoir un accès complet à la boîte ' + exp + ')'; throw new Error(m); }
      const j = await r.json();
      (j.value || []).forEach(x => { const rep = (x.singleValueExtendedProperties || [])[0];
        if ((rep && rep.value === id) || (!rep && sujet && x.subject === sujet)) cibles.push(x.id); });
      url = j['@odata.nextLink'] || null;
    }
    let n = 0;
    for (const mid of cibles) {
      const r = await fetch(base + '/messages/' + encodeURIComponent(mid), {method: 'DELETE', headers: h});
      if (r.ok || r.status === 404) n++;
    }
    return n;
  }

  // Archivage : dépôt de fichiers dans un dossier SharePoint désigné par son lien de partage
  async function deposer(lien, fichiers) {
    if (SIMULATION) { await new Promise(r => setTimeout(r, 300)); return fichiers.map(f => f.nom); }
    const scopes = ['Files.ReadWrite.All'], h = async () => ({Authorization: 'Bearer ' + await jetonGraph(null, scopes)});
    const code = 'u!' + btoa(unescape(encodeURIComponent(lien))).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
    const r = await fetch('https://graph.microsoft.com/v1.0/shares/' + code + '/driveItem?$select=id,name,folder,parentReference', {headers: await h()});
    if (!r.ok) throw new Error(r.status === 403 || r.status === 401 ? 'Accès refusé à ce dossier SharePoint : vérifiez que votre compte peut y écrire.' : 'Dossier SharePoint introuvable : collez le lien du dossier (SharePoint > Copier le lien).');
    const dos = await r.json(); if (!dos.folder) throw new Error('Ce lien mène à un fichier, pas à un dossier.');
    const base = 'https://graph.microsoft.com/v1.0/drives/' + dos.parentReference.driveId + '/items/' + dos.id, faits = [];
    for (const f of fichiers) {
      const blob = new Blob([f.contenu], {type: f.type}), url = base + ':/' + encodeURIComponent(f.nom) + ':';
      if (blob.size < 4e6) { const x = await fetch(url + '/content?@microsoft.graph.conflictBehavior=rename', {method: 'PUT', headers: Object.assign(await h(), {'Content-Type': f.type}), body: blob}); if (!x.ok) throw new Error('Dépôt de ' + f.nom + ' refusé (' + x.status + ').'); }
      else { const sres = await fetch(url + '/createUploadSession', {method: 'POST', headers: Object.assign(await h(), {'Content-Type': 'application/json'}), body: JSON.stringify({item: {'@microsoft.graph.conflictBehavior': 'rename'}})});
        const u = (await sres.json()).uploadUrl, L = 327680 * 16;
        for (let i = 0; i < blob.size; i += L) { const fin = Math.min(i + L, blob.size), x = await fetch(u, {method: 'PUT', headers: {'Content-Range': `bytes ${i}-${fin - 1}/${blob.size}`}, body: blob.slice(i, fin)}); if (!x.ok) throw new Error('Dépôt de ' + f.nom + ' interrompu.'); } }
      faits.push(f.nom);
    }
    return faits;
  }

  // ---------------------------------------------------------------- modèles d'e-mails
  const fmtDate = d => d.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris'});
  const fmtHeure = d => d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'}).replace(':', ' h ');
  const N = '#1C1C68';
  function cadre(contenu) {
    return `<!doctype html><html lang="fr"><body style="margin:0;background:#F1F4F4;font-family:'Open Sans',Arial,sans-serif;color:#101828">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F4F4"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:${N};padding:18px 24px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="cid:logo" width="52" height="52" alt="ASSDCA" style="display:block;border-radius:50%;background:#fff"></td>
<td style="padding-left:14px;color:#ffffff"><div style="font-family:Montserrat,Arial,sans-serif;font-weight:800;font-size:18px">Association de Sauvetage et de Secourisme</div>
<div style="font-size:13px;opacity:.85">Dieppe Côte d’Albâtre · Secourir, Aider, Protéger</div></td></tr></table></td></tr>
<tr><td style="padding:26px 26px 10px;font-size:15px;line-height:1.55">${contenu}</td></tr>
<tr><td style="padding:16px 26px 22px;font-size:11px;color:#5A5A7A;border-top:1px solid #E4E7EC">ASSDCA · 8 rue Léon Rogé, 76200 Dieppe · SIRET 792 667 743 00035 · Agrément n° 76D-2014-03-ADSC<br>
Données personnelles : utilisées uniquement pour l’émargement, le vote et le procès-verbal de l’assemblée, puis effacées après archivage. Ce QR code est personnel : ne le transférez pas.</td></tr>
</table></td></tr></table></body></html>`;
  }
  const blocQr = (lien, titre, texte) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F4F4;border-left:5px solid ${N};border-radius:8px;margin:18px 0">
<tr><td style="padding:16px" valign="middle"><div style="font-family:Montserrat,Arial,sans-serif;font-weight:700;color:${N};font-size:16px">${titre}</div>
<div style="margin:6px 0 12px;font-size:14px">${texte}</div>
<a href="${lien}" style="display:inline-block;background:${N};color:#ffffff;text-decoration:none;font-weight:700;padding:10px 16px;border-radius:8px">Ouvrir ma page</a></td>
<td width="150" align="center" style="padding:12px"><img src="cid:qr" width="140" height="140" alt="QR code personnel" style="display:block"></td></tr></table>`;

  function convocation(c, m) {
    const d = new Date(c.date_ag), lien = lienMembre(m.jeton), lab = ['Entrée', 'Plat', 'Dessert'];
    const html = cadre(`<p style="margin:0 0 6px;font-family:Montserrat,Arial,sans-serif;font-weight:800;font-size:20px;color:${N}">Convocation à l’${esc(c.titre.charAt(0).toLowerCase() + c.titre.slice(1))}</p>
<p>Bonjour ${esc(m.prenom || '')} ${esc(m.nom)},</p>
<p>J’ai le plaisir de vous convier à l’assemblée générale ordinaire de l’ASSDCA, qui se tiendra le :</p>
<p style="text-align:center;font-size:16px;margin:14px 0"><b style="color:${N}">${esc(fmtDate(d))} à ${esc(fmtHeure(d))}</b><br>${esc(c.lieu)}, ${esc(c.adresse)}<br><i>Accueil à partir de ${esc(c.accueil)}</i></p>
<p style="font-family:Montserrat,Arial,sans-serif;font-weight:700;color:${N};margin:16px 0 4px">Ordre du jour</p>
<ol style="margin:0;padding-left:22px">${(c.odj || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>
${c.candidatures ? `<p style="font-size:14px">Les candidatures au conseil d’administration sont à adresser par courrier au Président, au plus tard le <b>${esc(c.candidatures)}</b>.</p>` : ''}
${blocQr(lien, 'Votre QR code personnel', 'Scannez-le dès maintenant : vous retrouverez le compte à rebours, toutes les informations pratiques et, le jour de l’assemblée, vos votes. <b>Gardez cet e-mail.</b>')}
<p><b style="color:${N}">Un vote électronique.</b> Le jour J, tous les votes se feront depuis votre smartphone. À votre arrivée, scannez le QR code affiché à l’entrée : l’accueil confirme votre présence et vous signez sur votre téléphone. Pensez à le charger. Sans smartphone, un bulletin papier vous sera remis.</p>
${/^https:\/\//.test(c.diner_lien || '') ? `<p><b style="color:${N}">Dîner de l’assemblée générale.</b> À l’issue de l’assemblée, un dîner réunira les adhérents qui le souhaitent. Participation : <b>${esc(c.diner_prix)} par personne</b>, à régler en ligne au plus tard le <b>${esc(c.diner_limite)}</b>.</p>
<p style="margin:4px 0 4px 0;padding-left:12px;border-left:3px solid #7FD6A5;font-size:14px">${(c.diner_menu || []).map((x, i) => `<b>${lab[i] || ''} :</b> <i>${esc(x)}</i>`).join('<br>')}</p>
<p><a href="${esc(c.diner_lien)}" style="display:inline-block;background:#7FD6A5;color:${N};text-decoration:none;font-weight:700;padding:10px 16px;border-radius:8px">Payer mon repas</a></p>` : ''}
<p>Si vous ne pouvez pas être présent, vous pouvez donner pouvoir à un autre membre, dans la limite de 2 pouvoirs (article 11 des statuts) : le formulaire est joint à cet e-mail. Votre mandataire le présentera à l’accueil.</p>
<p>Je vous prie de croire, ${esc(m.prenom || '')} ${esc(m.nom)}, en mes salutations distinguées.</p>
<p style="margin-top:18px"><b>Morgan JOVELIN</b><br>Président de l’ASSDCA</p>`);
    return {sujet: 'Convocation – ' + c.titre + ' – ' + fmtDate(d), html};
  }

  function rappel(c, m, sujet, texte) {
    const lien = lienMembre(m.jeton);
    const corps = esc(texte).replace(/\n/g, '<br>');
    return {sujet, html: cadre(`<p>Bonjour ${esc(m.prenom || '')} ${esc(m.nom)},</p><p>${corps}</p>
${/^https:\/\//.test(c.diner_lien || '') && /repas|dîner|diner/i.test(texte) ? `<p><a href="${esc(c.diner_lien)}" style="display:inline-block;background:#7FD6A5;color:${N};text-decoration:none;font-weight:700;padding:10px 16px;border-radius:8px">Payer mon repas</a></p>` : ''}
${blocQr(lien, 'Votre QR code personnel', 'Toutes les informations de l’assemblée et, le jour J, vos votes.')}
<p style="margin-top:18px"><b>Morgan JOVELIN</b><br>Président de l’ASSDCA</p>`)};
  }

  async function piecesCommunes(m, avecConvocation) {
    const qr = qrPng(lienMembre(m.jeton), 420).split(',')[1];
    const p = [piece('logo.png', 'image/png', await enBase64('logo.png'), 'logo'), piece('qr.png', 'image/png', qr, 'qr')];
    if (avecConvocation) p.push(piece('Convocation_et_pouvoir_AG_ASSDCA.pdf', 'application/pdf', await enBase64('convocation.pdf')));
    return p;
  }

  window.COURRIEL = {SIMULATION, init, connexion, deconnexion, compte: () => compte, envoyer, convocation, rappel, piecesCommunes, annulerRappel, deposer};
})();
