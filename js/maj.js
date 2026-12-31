// Mise à jour automatique : toutes les minutes, la page vérifie si une nouvelle version a été publiée.
// L'écran de la salle se recharge seul ; les autres pages proposent de recharger, sans interrompre une saisie.
(function () {
  const actuelle = (window.VOTE_CONFIG || {}).version, ecran = /ecran\.html$/.test(location.pathname);
  if (!actuelle) return;
  async function verifier() {
    try {
      const r = await fetch('version.json?t=' + Date.now(), {cache: 'no-store'}); if (!r.ok) return;
      const v = (await r.json()).version; if (!v || v === actuelle) return;
      if (ecran) return location.reload();
      if (document.getElementById('maj-bandeau')) return;
      const b = document.createElement('div'); b.id = 'maj-bandeau';
      b.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:50;background:#1C1C68;color:#fff;padding:10px 14px;border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.25);display:flex;gap:12px;align-items:center;font:600 14px "Open Sans",sans-serif';
      b.innerHTML = 'Nouvelle version de l’application disponible.';
      const btn = document.createElement('button'); btn.textContent = 'Recharger'; btn.style.cssText = 'border:0;border-radius:8px;padding:6px 12px;font-weight:700;background:#7FD6A5;color:#1C1C68;cursor:pointer';
      btn.onclick = () => location.reload(); b.appendChild(btn); document.body.appendChild(b);
    } catch (e) {}
  }
  setInterval(verifier, 60000);
})();
