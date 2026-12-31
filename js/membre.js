// Page de l'adhérent : ouverte par le QR code personnel de sa convocation.
(function () {
  const {rpc, esc, DEMO} = window.VOTE;
  const $page = document.getElementById('page');
  if (DEMO) document.getElementById('demo').hidden = false;

  // Le jeton est dans l'adresse (#t=…) au premier scan, puis gardé sur le téléphone.
  let jeton = null;
  const m = /[#&]t=([0-9a-z]+)/i.exec(location.hash);
  const exemple = !!m && m[1] === 'exemple';   // lien des e-mails de test : relié à aucun adhérent, rien n’est gardé
  if (m && !exemple) { jeton = m[1]; try { localStorage.setItem('ag_jeton', jeton); } catch (e) {} history.replaceState(null, '', location.pathname); }
  else { try { jeton = localStorage.getItem('ag_jeton'); } catch (e) {} }

  if (exemple) {
    history.replaceState(null, '', location.pathname);
    $page.innerHTML = `<div class="carte" style="max-width:520px;margin:30px auto"><h2>E-mail de test</h2>
      <p class="muted" style="margin-top:8px">Ce lien d’exemple n’est relié à aucun adhérent. Chaque adhérent reçoit dans sa convocation son propre QR code personnel, qui ouvre sa page.</p></div>`;
    return;
  }
  const LOGOS = [['assdca.webp', 'ASSDCA', 'Secourir, Aider, Protéger'], ['securite-civile.webp', 'ASSDCA, association agréée de sécurité civile', 'Association agréée de sécurité civile'],
    ['cadets.webp', 'Les Cadets de l’ASSDCA', 'Les Cadets de l’ASSDCA, école de secourisme'],
    ['solidaires.webp', 'Les Solidaires', 'Boutiques ouvertes à tous'], ['ecosse.webp', 'L’Écosse Solidaire', 'Boutique solidaire'], ['trouvailles.webp', 'Les Trouvailles de Valentin', 'Boutique solidaire']];
  const fmtDate = d => d.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris'});
  const fmtHeure = d => d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'}).replace(':', ' h ');
  const jourParis = d => d.toLocaleDateString('fr-CA', {timeZone: 'Europe/Paris'});

  function ics(c, d) {
    const z = x => x.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const fin = new Date(d.getTime() + 4 * 3600e3);
    const txt = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ASSDCA//Vote AG//FR', 'BEGIN:VEVENT', 'UID:ag-' + z(d) + '@assdca.fr',
      'DTSTAMP:' + z(new Date()), 'DTSTART:' + z(d), 'DTEND:' + z(fin), 'SUMMARY:' + c.titre + ' – ASSDCA',
      'LOCATION:' + c.lieu + ', ' + c.adresse.replace(/[,;]/g, ' '), 'DESCRIPTION:Accueil à partir de ' + c.accueil + '. Pensez à votre smartphone chargé.',
      'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Assemblée générale ASSDCA demain', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(txt);
  }

  function rendre(c, membre) {
    const d = new Date(c.date_ag), auj = jourParis(new Date()) === jourParis(d), passe = Date.now() > d.getTime() + 6 * 3600e3;
    const nom = membre ? esc(membre.prenom || membre.nom) : '';
    let haut;
    if (passe) haut = `<section class="rebours"><p class="kick">${esc(c.titre)}</p><h1>L’assemblée a eu lieu</h1><p class="quand">le ${esc(fmtDate(d))}. Merci de votre participation.</p></section>`;
    else if (auj) haut = `<section class="rebours"><p class="kick">${esc(c.titre)}</p><h1>C’est aujourd’hui${nom ? ', ' + nom : ''} !</h1>
      <p class="quand">Accueil à partir de ${esc(c.accueil)}, début à ${esc(fmtHeure(d))}.<br><b>À votre arrivée, scannez le QR code affiché à l’entrée.</b></p></section>`;
    else haut = `<section class="rebours"><p class="kick">${esc(c.titre)}</p><h1>${nom ? 'Bonjour ' + nom + ',<br>' : ''}rendez-vous dans</h1>
      <div class="chrono"><div><b id="cj">–</b><span>jours</span></div><div><b id="ch">–</b><span>heures</span></div><div><b id="cm">–</b><span>minutes</span></div><div><b id="cs">–</b><span>secondes</span></div></div>
      <p class="quand">${esc(fmtDate(d))} à ${esc(fmtHeure(d))}<br>${esc(c.lieu)}</p></section>`;

    const menu = (c.diner_menu || []), lab = ['Entrée', 'Plat', 'Dessert'];
    document.body.classList.add('vitrine');
    const diapos = `<div class="vitrine-logos" role="img" aria-label="Les activités de l’ASSDCA : sécurité civile, Les Cadets de l’ASSDCA, Les Solidaires, L’Écosse Solidaire, Les Trouvailles de Valentin">${LOGOS.map((l, i) => `<figure${i === 0 ? ' class="on"' : ''}><span><img src="img/logos/${l[0]}" alt=""></span><figcaption>${esc(l[2])}</figcaption></figure>`).join('')}</div>`;
    haut = haut.replace('<section class="rebours">', '<section class="rebours">' + diapos);
    $page.innerHTML = haut + `<div class="grille">
      ${membre ? '' : `<div class="carte encadre petit">Cette page est la page générale de l’assemblée. Pour retrouver votre page personnelle, scannez le QR code de votre convocation.</div>`}
      <div class="cartes">
      <section class="carte c-rdv"><img class="photo-lieu" src="img/lieux/casino.webp" alt="Le Grand Casino de Dieppe" hidden><h2>Le rendez-vous</h2>
        <p><b>${esc(fmtDate(d))}</b> à <b>${esc(fmtHeure(d))}</b> · accueil à partir de ${esc(c.accueil)}</p>
        <p>${esc(c.lieu)}<br><span class="muted">${esc(c.adresse)}</span></p>
        <div class="ligne" style="margin-top:12px">
          <a class="btn clair petit" href="${ics(c, d)}" download="AG_ASSDCA.ics">📅 Ajouter à mon agenda</a>
          <a class="btn clair petit" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.lieu + ' ' + c.adresse)}" target="_blank" rel="noopener">📍 Itinéraire</a>
        </div></section>
      ${(c.odj || []).length ? `<section class="carte"><h2>Ordre du jour</h2><ol class="odj">${c.odj.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
        ${c.candidatures ? `<p class="petit muted" style="margin-top:10px">Candidatures au conseil d’administration : par courrier au Président, au plus tard le ${esc(c.candidatures)}.</p>` : ''}</section>`
        : ''}
      <section class="carte"><h2>Le jour J : un vote sur votre téléphone</h2>
        <div class="etapes">
          <div class="etape"><i>1</i><p><b>Avant de venir :</b> chargez votre téléphone et gardez votre convocation.</p></div>
          <div class="etape"><i>2</i><p><b>À votre arrivée :</b> scannez le QR code affiché à l’entrée ; l’accueil confirme votre présence.</p></div>
          <div class="etape"><i>3</i><p><b>Émargement :</b> vous signez sur votre téléphone.</p></div>
          <div class="etape"><i>4</i><p><b>Pendant l’assemblée :</b> chaque vote s’ouvre sur votre écran. Vous choisissez, vous confirmez, c’est enregistré.</p></div>
        </div>
        <p class="petit muted" style="margin-top:10px">Pas de smartphone ? Un bulletin papier vous sera remis à l’accueil.</p></section>
      <section class="carte c-cotis"><h2>Pour voter : être à jour de cotisation</h2>
        <p>Seuls les membres à jour de leur cotisation peuvent voter et recevoir un pouvoir. Si vous n’avez pas encore réglé votre cotisation, faites-le avant l’assemblée : vous gagnerez du temps à l’accueil.</p>
        ${/^https:\/\//.test(c.cotisation_lien || '') ? `<a class="btn large" href="${esc(c.cotisation_lien)}" target="_blank" rel="noopener" style="margin-top:12px">Régler ma cotisation</a>` : `<p class="petit muted" style="margin-top:8px">Un doute ? Écrivez-nous${c.contact ? ` à <a href="mailto:${esc(c.contact)}">${esc(c.contact)}</a>` : ''}.</p>`}</section>
      ${/^https:\/\//.test(c.diner_lien || '') ? `<section class="carte c-diner"><img class="photo-lieu" src="img/lieux/salle-ango.webp" alt="La salle Ango du Grand Casino de Dieppe" hidden><h2>Dîner de l’assemblée générale</h2>
        <p>À l’issue de l’assemblée, un dîner réunira les adhérents qui le souhaitent. <b>Participation : ${esc(c.diner_prix)} par personne</b>, à régler en ligne au plus tard le <b>${esc(c.diner_limite)}</b>.</p>
        ${menu.length ? `<div class="menu">${menu.map((x, i) => `<p><b>${lab[i] || ''}</b><br>${esc(x)}</p>`).join('')}</div>` : ''}
        <a class="btn vert large" href="${esc(c.diner_lien)}" target="_blank" rel="noopener">Payer mon repas</a></section>` : ''}
      <section class="carte"><h2>Vous ne pourrez pas venir ?</h2>
        <p>Vous pouvez donner pouvoir à un autre membre (2 pouvoirs maximum par membre, article 11 des statuts). Remplissez le formulaire de pouvoir : votre mandataire le présentera à l’accueil.</p>
        <div class="ligne" style="margin-top:12px"><a class="btn clair" href="convocation.pdf" target="_blank" rel="noopener">📄 Convocation et formulaire de pouvoir</a></div></section>
      <section class="carte c-faq"><h2>Questions fréquentes</h2>
        <details><summary>Je n’ai pas de smartphone.</summary><p>Présentez-vous à l’accueil : on vous remet des bulletins papier, comptés avec les votes des téléphones.</p></details><details><summary>Mon téléphone est déchargé ou s’éteint.</summary><p>Pensez à le charger avant de venir. S’il s’éteint, rallumez-le et rouvrez la page : vous retrouvez vos votes. Sinon, l’accueil vous remet des bulletins papier.</p></details><details><summary>J’arrive en retard.</summary><p>Présentez-vous à l’accueil. Tant que l’émargement n’est pas clos, vous pouvez voter les résolutions qui restent.</p></details><details><summary>J’ai perdu ma convocation ou mon QR code.</summary><p>Aucun problème : scannez le QR code affiché à l’entrée, votre téléphone affiche un code à 4 chiffres, et l’accueil vous retrouve.</p></details><details><summary>Peut-on savoir ce que j’ai voté ?</summary><p>Non pour les votes à bulletin secret, dont l’élection du conseil d’administration : l’application enregistre seulement que vous avez voté.</p></details>
        ${c.contact ? `<p class="petit" style="margin-top:12px">Une autre question ? Écrivez-nous à <a href="mailto:${esc(c.contact)}">${esc(c.contact)}</a>.</p>` : ''}</section>
      </div>
      <p class="pied">Données personnelles : utilisées uniquement pour l’émargement, le vote et le procès-verbal de l’assemblée, puis effacées après archivage.<br>ASSDCA · 8 rue Léon Rogé, 76200 Dieppe${c.contact ? ` · <a href="mailto:${esc(c.contact)}">${esc(c.contact)}</a>` : ''}</p></div>`;

    document.querySelectorAll('.photo-lieu').forEach(i => { i.onload = () => { i.hidden = false; }; if (i.complete && i.naturalWidth) i.hidden = false; });
    clearInterval(window.__diapos);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      let n = 0; const l = document.querySelectorAll('.vitrine-logos figure');
      window.__diapos = setInterval(() => { l[n].classList.remove('on'); n = (n + 1) % l.length; l[n].classList.add('on'); }, 4000);
    }
    if (!auj && !passe) {
      const maj = () => {
        const s = Math.max(0, Math.floor((d.getTime() - Date.now()) / 1000));
        const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
        set('cj', Math.floor(s / 86400)); set('ch', String(Math.floor(s / 3600) % 24).padStart(2, '0'));
        set('cm', String(Math.floor(s / 60) % 60).padStart(2, '0')); set('cs', String(s % 60).padStart(2, '0'));
        if (s === 0) setTimeout(demarrer, 1500);
      };
      maj(); clearInterval(window.__rebours); window.__rebours = setInterval(maj, 1000);
    }
  }

  const entree = /[?&]entree/.test(location.search);
  async function demarrer() {
    try {
      let membre = null, c;
      if (entree && !jeton) { document.body.classList.remove('vitrine'); return window.DIRECT.parCode(); }
      if (jeton) {
        membre = await rpc('page_membre', {j: jeton});
        if (!membre) { try { localStorage.removeItem('ag_jeton'); } catch (e) {} }
      }
      c = membre ? membre.config : await rpc('config_publique');
      if (membre && (entree || ['accueil', 'seance'].includes(c.etat))) { clearInterval(window.__rebours); clearInterval(window.__diapos); document.body.classList.remove('vitrine'); return window.DIRECT.demarrer(jeton, entree); }
      rendre(c, membre);
      if (membre) {   // téléphone prêté ou lien ouvert par erreur : délier ce téléphone de la fiche
        const pas = document.createElement('p'); pas.className = 'petit muted'; pas.style.cssText = 'text-align:center;margin:18px 0 8px';
        pas.innerHTML = `Vous n’êtes pas ${esc(membre.prenom || '')} ${esc(membre.nom || '')} ? <button class="lien" id="pasmoi" style="background:none;border:0;padding:0;color:inherit;text-decoration:underline;cursor:pointer">Délier ce téléphone</button>`;
        $page.appendChild(pas);
        document.getElementById('pasmoi').onclick = () => { if (!confirm('Délier ce téléphone de cette fiche ? Pour la retrouver, il faudra rescanner le QR code personnel de la convocation.')) return;
          try { localStorage.removeItem('ag_jeton'); } catch (e) {} location.replace(location.pathname); };
      }
      // Le jour J, la page bascule toute seule dès l'ouverture de l'accueil.
      if (membre && !window.__veille) window.__veille = setInterval(async () => {
        try { const x = await rpc('config_publique'); if (['accueil', 'seance'].includes(x.etat)) { clearInterval(window.__veille); clearInterval(window.__rebours); clearInterval(window.__diapos); document.body.classList.remove('vitrine'); window.DIRECT.demarrer(jeton, false); } } catch (e) {}
      }, 60000);
    } catch (e) {
      $page.innerHTML = `<div class="carte"><h2>Page momentanément indisponible</h2><p class="muted">${esc(e.message)}</p><p style="margin-top:10px"><button class="btn" id="reessayer">Réessayer</button></p></div>`;
      document.getElementById('reessayer').onclick = () => location.reload();
    }
  }
  demarrer();
})();
