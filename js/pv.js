// Procès-verbal prérédigé et feuille d'émargement, à compléter puis imprimer en PDF.
(function () {
  const {esc} = window.VOTE;
  const S = window.SESSION, R = window.RESULTATS;
  const $page = document.getElementById('page');
  let P = null;
  const fmtD = iso => new Date(iso).toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris'});
  const fmtH = iso => iso ? new Date(iso).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'}).replace(':', ' h ') : '';

  function rendre() {
    const c = P.config, pv = c.pv || {}, q = P.quorum, d = new Date(c.date_ag);
    const v = k => esc(pv[k] || '');
    const resl = P.resolutions.map((r, i) => {
      let t;
      if (r.type === 'simple') {
        const s = R.simple(r.resultats);
        t = `<p>${r.description ? esc(r.description) + '<br>' : ''}Vote ${r.secret ? 'à bulletin secret' : 'nominatif'} : ${s.bulletins} bulletin(s) pour ${r.voix_attendues} voix.</p>
          <p><b>La résolution est ${s.adoptee ? 'adoptée' : 'rejetée'}</b> par ${s.pour} voix pour, ${s.contre} voix contre et ${s.abst} abstention(s).</p>`;
      } else {
        const e = R.election(r.resultats, r.nb_choix), elus = e.classement.filter(o => o.elu);
        t = `<p>${r.description ? esc(r.description) + '<br>' : ''}Scrutin ${r.secret ? 'secret' : 'nominatif'}, ${r.nb_choix} siège(s) à pourvoir : ${e.bulletins} bulletin(s) dont ${e.blancs} blanc(s), pour ${r.voix_attendues} voix.</p>
          <table><tr><th>Candidat</th><th>Voix</th><th></th></tr>${e.classement.map(o => `<tr><td>${esc(o.libelle)}</td><td>${o.voix}</td><td>${o.elu ? (o.anciennete ? 'élu(e) à l’ancienneté' : 'élu(e)') : o.egalite ? 'égalité' : ''}</td></tr>`).join('')}</table>
          <p><b>${elus.length > 1 ? 'Sont élus' : elus.length ? 'Est élu(e)' : 'Aucun élu'}</b>${elus.length ? ' : ' + elus.map(o => esc(o.libelle)).join(', ') : ''}.${e.note ? ' ' + esc(e.note) : ''}</p>`;
      }
      return {t: r.ouvert_le || r.clos_le || '', h: `<h2>${i + 1}. ${esc(r.titre)}</h2>${t}${partic(r)}`};
    });
    const hpv = t => new Date(t).toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit'}).replace(':', ' h ');
    const susp = (c.suspensions || []).map(x => ({t: x.debut, h: `<p class="susp"><i>La séance est suspendue à ${hpv(x.debut)} et reprend à ${hpv(x.fin)}.</i></p>`}));
    const res = [...resl, ...susp].sort((a, b) => (Date.parse(a.t) || 0) - (Date.parse(b.t) || 0)).map(x => x.h).join('');
    const quest = P.questions.length ? P.questions.map(x => `<p><b>${esc(x.auteur || 'Question de la salle')}</b>${x.theme ? ' (' + esc(x.theme) + ')' : ''} : ${esc(x.texte)}<br><i>Réponse :</i> ${esc(x.reponse || '—')}</p>`).join('') : '<p>Aucune question n’a été posée.</p>';
    const emarg = P.membres.map(m => `<tr><td>${esc(m.nom)} ${esc(m.prenom)}</td><td>${m.present ? (m.sans_telephone ? 'Présent (bulletins papier)' : 'Présent') : m.correspondance ? 'Vote par correspondance' : 'Représenté par ' + esc(m.mandataire || '?') + (m.pouvoir_en_ligne && m.pouvoir_le ? '<br><small>pouvoir signé en ligne le ' + esc(new Date(m.pouvoir_le).toLocaleDateString('fr-FR', {timeZone: 'Europe/Paris'})) + '</small>' : '')}</td>
      <td>${/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(m.signature || '') ? `<img src="${esc(m.signature)}" alt="signature">` : m.present && m.sans_telephone ? 'signature sur papier' : ''}</td><td>${fmtH(m.signe_le)}</td></tr>`).join('');

    $page.innerHTML = `<div class="outils carte pasimp"><h2>Compléter avant d’imprimer</h2>
        <div class="grille2" style="margin-top:8px"><label class="champ">Président de séance<input data-k="president" value="${v('president') || 'Morgan JOVELIN, Président'}"></label><label class="champ">Secrétaire de séance<input data-k="secretaire" value="${v('secretaire')}"></label>
        <label class="champ">Heure d’ouverture<input data-k="ouverture" value="${v('ouverture') || fmtH(c.date_ag)}"></label><label class="champ">Heure de levée de séance<input data-k="levee" value="${v('levee')}"></label></div>
        <label class="champ" style="margin-top:8px">Texte complémentaire (déroulé, interventions, départage…)<textarea data-k="texte" rows="4">${v('texte')}</textarea></label>
        <div class="ligne" style="margin-top:10px"><button class="btn" id="sv">Enregistrer</button><button class="btn clair" id="ipv">Imprimer le procès-verbal</button><button class="btn clair" id="iem">Imprimer la feuille d’émargement</button><button class="btn clair" id="itout">Tout imprimer</button></div>
        ${(c.pv || {}).empreinte && P.empreinte && (c.pv || {}).empreinte !== P.empreinte ? `<div class="alerte ko" style="margin-top:8px">Les résultats ont changé depuis l’empreinte figée le ${esc(fmtD(c.pv.empreinte_le))} : empreinte actuelle <code>${groupes(P.empreinte)}</code>. Vérifiez le journal avant d’imprimer.</div>` : ''}
        <p class="petit muted" style="margin-top:6px">Dans la fenêtre d’impression, choisissez « Enregistrer au format PDF », puis archivez le fichier.</p></div>
      <article class="doc" id="pvdoc"><header><img src="logo.png" alt=""><div><b>Association de Sauvetage et de Secourisme Dieppe Côte d’Albâtre</b><br>8 rue Léon Rogé, 76200 Dieppe · SIRET 792 667 743 00035<br><small>Agrément de sécurité civile n° 76D-2014-03-ADSC</small></div></header>
        <h1>Procès-verbal de l’${esc(c.titre.charAt(0).toLowerCase() + c.titre.slice(1))}</h1>
        <p>Le ${esc(fmtD(c.date_ag))}, les membres de l’ASSDCA se sont réunis en assemblée générale ordinaire, ${esc(c.lieu)}, ${esc(c.adresse)}, sur convocation du Président.</p>
        <p>La séance est ouverte à <b>${v('ouverture') || fmtH(c.date_ag)}</b> sous la présidence de <b>${v('president') || 'Morgan JOVELIN, Président'}</b>${pv.secretaire ? `, <b>${v('secretaire')}</b> étant secrétaire de séance` : ''}.</p>
        <p>Il est établi une feuille de présence, émargée par chaque membre présent. Sur ${q.membres} membres, <b>${q.presents} sont présents et ${q.representes} représenté${q.representes > 1 ? 's' : ''}</b>${q.correspondance ? `, et ${q.correspondance} ont voté par correspondance` : ''}, soit ${q.voix} voix. Le quorum, fixé à ${q.seuil} voix, est ${q.atteint ? '<b>atteint</b> : l’assemblée peut valablement délibérer' : '<b>non atteint</b>'}.</p>
        <p>Les votes ont été réalisés par voie électronique depuis le téléphone des membres, avec des bulletins papier pour les membres qui en ont fait la demande.</p>
        <h2>Ordre du jour</h2><ol>${(c.odj || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>
        ${res || '<p>Aucun vote n’a été clos.</p>'}
        ${P.resolutions.length ? `<h2>Participation aux votes</h2><table class="tpart"><tr><th>Vote</th><th>Votants</th><th>Voix</th><th>Taux</th><th>Téléphone</th><th>Procuration</th><th>Papier</th><th>Correspondance</th></tr>${P.resolutions.map((r, i) => { const p = r.participation || {}; return `<tr><td>${i + 1}. ${esc(r.titre)}</td><td>${p.total || 0}</td><td>${r.voix_attendues || ''}</td><td>${pct(p.total || 0, r.voix_attendues)} %</td><td>${p.telephone || 0}</td><td>${p.procuration || 0}</td><td>${p.papier || 0}</td><td>${p.correspondance || 0}</td></tr>`; }).join('')}</table>` : ''}
        <h2>Questions diverses</h2>${quest}
        ${pv.texte ? `<h2>Observations</h2><p>${v('texte').replace(/\n/g, '<br>')}</p>` : ''}
        <p style="margin-top:14px">L’ordre du jour étant épuisé, la séance est levée à <b>${v('levee') || '…'}</b>.</p>
        ${P.empreinte ? `<p class="empreinte">Empreinte des résultats (SHA-256)${(c.pv || {}).empreinte_le ? ', figée le ' + esc(fmtD((c.pv || {}).empreinte_le)) + ' à ' + esc(fmtH((c.pv || {}).empreinte_le)) : ''} : <code>${groupes((c.pv || {}).empreinte || P.empreinte)}</code></p>` : ''}
        <div class="sigs"><div>Le président de séance<br>${v('president') || 'Morgan JOVELIN'}</div><div>Le secrétaire de séance<br>${v('secretaire')}</div></div></article>
      <article class="doc saut" id="emarg" style="margin-top:16px"><header><img src="logo.png" alt=""><div><b>ASSDCA</b><br>Feuille d’émargement</div></header>
        <h1>Feuille d’émargement – ${esc(c.titre)}</h1><p>${esc(fmtD(c.date_ag))} · ${esc(c.lieu)} · ${q.presents} présents, ${q.representes} représenté${q.representes > 1 ? 's' : ''}${q.correspondance ? ', ' + q.correspondance + ' par correspondance' : ''}, ${q.voix} voix</p>
        <table><tr><th>Membre</th><th>Qualité</th><th>Signature</th><th>Heure</th></tr>${emarg}</table></article>`;
    document.getElementById('sv').onclick = enregistrer;
    const imp = cls => async () => { await enregistrer(true); rendre(); document.body.className = cls; window.print(); };
    document.getElementById('ipv').onclick = imp('seul-pv'); document.getElementById('iem').onclick = imp('seul-em'); document.getElementById('itout').onclick = imp('');
    if (location.hash === '#emargement') setTimeout(() => document.getElementById('emarg').scrollIntoView(), 100);
  }
  // Participation d'un vote, par canal
  const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : 0).toLocaleString('fr-FR');
  function partic(r) {
    const p = r.participation; if (!p || !p.total) return '';
    const l = [[p.telephone, 'par téléphone'], [p.procuration, 'par procuration'], [p.papier, 'sur bulletin papier'], [p.correspondance, 'par correspondance']].filter(x => x[0]);
    return `<p class="partic">Participation : ${p.total} votant${p.total > 1 ? 's' : ''} sur ${r.voix_attendues || '?'} voix (${pct(p.total, r.voix_attendues)} %)${l.length ? ', dont ' + l.map(x => x[0] + ' ' + x[1]).join(', ') : ''}.</p>`;
  }
  // Empreinte des résultats : texte canonique des votes clos, puis SHA-256. Toute modification ultérieure change l'empreinte.
  function canon(P) {
    const c = P.config, l = ['ASSDCA|' + c.titre + '|' + c.date_ag];
    P.resolutions.forEach(r => {
      if (r.type === 'simple') { const x = R.simple(r.resultats); l.push([r.ordre, r.titre, 'simple', 'pour=' + x.pour, 'contre=' + x.contre, 'abstention=' + x.abst, 'bulletins=' + x.bulletins, x.adoptee ? 'adoptee' : 'rejetee'].join('|')); }
      else { const e = R.election(r.resultats, r.nb_choix); l.push([r.ordre, r.titre, 'election', ...e.classement.map(o => o.libelle + '=' + o.voix + (o.elu ? '*' : '')), 'bulletins=' + e.bulletins, 'blancs=' + e.blancs].join('|')); }
    });
    return l.join('\n');
  }
  async function sha256(t) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
  const groupes = h => (h || '').match(/.{1,8}/g).join(' ');
  window.PV_CANON = () => P && { texte: canon(P), empreinte: P.empreinte };

  async function enregistrer(silence) {
    const pv = Object.assign({}, P.config.pv || {}); document.querySelectorAll('[data-k]').forEach(x => { pv[x.dataset.k] = x.value; });
    if (await S.faire('admin_pv_enregistrer', {pv}, silence === true ? null : 'Enregistré')) { P.config.pv = pv; if (silence !== true) rendre(); }
  }
  S.exiger($page, async () => { try { P = await S.appel('admin_pv'); try { P.empreinte = P.resolutions.length ? await sha256(canon(P)) : ''; } catch (e) { P.empreinte = ''; }
      const pv = P.config.pv || {};
      if (P.empreinte && !pv.empreinte && P.config.etat === 'cloture') { const n = Object.assign({}, pv, {empreinte: P.empreinte, empreinte_le: new Date().toISOString(), empreinte_texte: canon(P)}); if (await S.faire('admin_pv_enregistrer', {pv: n})) P.config.pv = n; }
      rendre(); } catch (e) { $page.innerHTML = `<div class="carte">${esc(e.message)}</div>`; } });
})();
