// Connexion commune aux écrans d'équipe (accueil, régie, pupitre, procès-verbal) : mot de passe de l'administration.
(function () {
  const {rpc, esc} = window.VOTE;
  let tok = localStorage.getItem('ag_admin');

  function toast(t, ko) {
    const d = document.createElement('div'); d.className = 'alerte ' + (ko ? 'ko' : 'ok'); d.textContent = t;
    d.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:30;box-shadow:0 6px 20px rgba(0,0,0,.2);max-width:92vw';
    document.body.appendChild(d); setTimeout(() => d.remove(), ko ? 7000 : 3000);
  }
  function connexion(cible, suite, info) {
    cible.innerHTML = `<section class="carte" style="max-width:420px;margin:30px auto"><h2>Connexion de l’équipe</h2>
      <p class="muted petit" style="margin:6px 0 12px">Mot de passe de l’administration du vote.</p>${info ? `<p class="alerte ko" style="margin-bottom:10px">${esc(info)}</p>` : ''}
      <form id="fcx"><label class="champ">Mot de passe<input id="mdpx" type="password" autocomplete="current-password" required></label>
      <button class="btn large" style="margin-top:12px">Se connecter</button></form></section>`;
    document.getElementById('fcx').onsubmit = async e => {
      e.preventDefault();
      try { const t = await rpc('admin_connexion', {mdp: document.getElementById('mdpx').value}); if (!t) throw new Error('Mot de passe incorrect.');
        tok = t; localStorage.setItem('ag_admin', t); suite(); }
      catch (err) { connexion(cible, suite, err.message); }
    };
  }
  async function appel(fn, args) {
    try { return await rpc(fn, Object.assign({tok}, args || {})); }
    catch (e) { if (e.code === '28000') { localStorage.removeItem('ag_admin'); tok = null; location.reload(); } throw e; }
  }
  // Appel avec message d'erreur à l'écran ; renvoie undefined en cas d'échec.
  async function faire(fn, args, ok) {
    try { const r = await appel(fn, args); if (ok) toast(ok); return r == null ? true : r; } catch (e) { toast(e.message, true); }
  }
  async function sortir() { await rpc('admin_deconnexion', {tok}).catch(() => {}); localStorage.removeItem('ag_admin'); tok = null; location.reload(); }
  function boutonSortie() {
    const zone = document.querySelector('.bandeau .ligne') || document.querySelector('.bandeau'); if (!zone || document.getElementById('sortir-eq')) return;
    const b = document.createElement('button'); b.id = 'sortir-eq'; b.className = 'btn clair petit pasimp'; b.textContent = 'Se déconnecter'; b.onclick = sortir;
    if (!zone.classList.contains('ligne')) b.style.marginLeft = 'auto';
    zone.appendChild(b);
  }
  window.SESSION = {
    exiger(cible, suite) { if (tok) { boutonSortie(); suite(); } else connexion(cible, () => { boutonSortie(); suite(); }); },
    appel, faire, toast, jeton: () => tok
  };
})();
