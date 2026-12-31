// Zone de signature au doigt (téléphone) ; rend une image PNG légère.
window.SIGNATURE = function (canvas) {
  const g = canvas.getContext('2d');
  let dessin = false, vide = true, last = null;
  function taille() {
    const r = canvas.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(r.width * d); canvas.height = Math.round(r.height * d);
    g.setTransform(d, 0, 0, d, 0, 0); g.lineWidth = 2.6; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#101828';
    vide = true;
  }
  const pos = e => { const r = canvas.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', e => { dessin = true; last = pos(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!dessin) return; const p = pos(e); g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(p.x, p.y); g.stroke(); last = p; vide = false; });
  ['pointerup', 'pointercancel'].forEach(t => canvas.addEventListener(t, () => { dessin = false; }));
  taille();
  return {
    effacer() { g.clearRect(0, 0, canvas.width, canvas.height); vide = true; },
    vide: () => vide,
    image() {   // réduite à 500 px de large, fond blanc
      const w = 500, h = Math.round(500 * canvas.height / canvas.width), c = document.createElement('canvas');
      c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(canvas, 0, 0, w, h);
      return c.toDataURL('image/png');
    }
  };
};
