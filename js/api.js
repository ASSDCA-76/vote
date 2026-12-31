// Accès à la base Supabase (fonctions sécurisées uniquement) + mode démonstration.
(function () {
  const C = window.VOTE_CONFIG || {};
  const DEMO = !C.supabaseUrl || !C.supabaseKey;

  async function rpc(fn, args) {
    if (DEMO) return window.VOTE_DEMO.rpc(fn, args || {});
    const r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: Object.assign({'Content-Type': 'application/json', apikey: C.supabaseKey},
        /^eyJ/.test(C.supabaseKey) ? {Authorization: 'Bearer ' + C.supabaseKey} : {}),  // ancienne clé « anon » (JWT) : aussi en Authorization
      body: JSON.stringify(args || {})
    });
    const t = await r.text();
    let d = null; try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; }
    if (!r.ok) {
      let msg = (d && (d.message || d.hint)) || ('Erreur ' + r.status);
      if (/Could not find the function|schema cache/i.test(msg)) msg = 'La base n’est pas encore installée : exécutez le script 01_installation.sql dans Supabase (SQL Editor).';
      if (r.status === 401 || /Invalid API key/i.test(msg)) msg = 'Clé Supabase refusée : vérifiez la clé publishable dans config.js.';
      const err = new Error(msg); err.code = d && d.code; throw err;
    }
    return d;
  }

  // Petits outils partagés
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const lienMembre = jeton => (C.base || (location.origin + location.pathname.replace(/[^/]*$/, ''))) + '#t=' + jeton;

  // QR code en image PNG (data URL), dessiné net sur un canvas.
  function qrPng(texte, taille, couleur) {
    const q = qrcode(0, 'M'); q.addData(texte); q.make();
    const n = q.getModuleCount(), marge = 2, cell = Math.max(2, Math.floor((taille || 360) / (n + 2 * marge)));
    const c = document.createElement('canvas'); c.width = c.height = (n + 2 * marge) * cell;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = couleur || '#1C1C68';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + marge) * cell, (y + marge) * cell, cell, cell);
    return c.toDataURL('image/png');
  }

  window.VOTE = {C, DEMO, rpc, esc, lienMembre, qrPng};
})();
