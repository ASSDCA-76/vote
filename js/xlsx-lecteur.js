// Lecture minimale d'un fichier Excel (.xlsx) : première feuille, valeurs affichées en texte.
// Aucune bibliothèque externe : le fichier est décompressé par le navigateur et lu comme du XML.
window.LIRE_XLSX = async function (buffer) {
  const d = new DataView(buffer), u8 = new Uint8Array(buffer);
  let fin = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (d.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error('Ce fichier n’est pas un classeur Excel (.xlsx).');
  const nb = d.getUint16(fin + 10, true); let p = d.getUint32(fin + 16, true);
  const fichiers = {}, txt = new TextDecoder('utf-8');
  for (let k = 0; k < nb; k++) {
    if (d.getUint32(p, true) !== 0x02014b50) break;
    const meth = d.getUint16(p + 10, true), taille = d.getUint32(p + 20, true), ln = d.getUint16(p + 28, true), le = d.getUint16(p + 30, true), lc = d.getUint16(p + 32, true), off = d.getUint32(p + 42, true);
    fichiers[txt.decode(u8.subarray(p + 46, p + 46 + ln))] = {meth, taille, off};
    p += 46 + ln + le + lc;
  }
  async function lire(nom) {
    const f = fichiers[nom]; if (!f) return null;
    const debut = f.off + 30 + d.getUint16(f.off + 26, true) + d.getUint16(f.off + 28, true), brut = u8.subarray(debut, debut + f.taille);
    if (f.meth === 0) return txt.decode(brut);
    if (f.meth !== 8) throw new Error('Compression non prise en charge.');
    const flux = new Blob([brut]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return txt.decode(await new Response(flux).arrayBuffer());
  }
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const tous = (n, tag) => [...n.getElementsByTagNameNS('*', tag)];
  // première feuille du classeur
  let chemin = 'xl/worksheets/sheet1.xml';
  const wb = await lire('xl/workbook.xml'), rels = await lire('xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    const s1 = tous(xml(wb), 'sheet')[0], rid = s1 && (s1.getAttribute('r:id') || s1.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    const r = tous(xml(rels), 'Relationship').find(x => x.getAttribute('Id') === rid);
    if (r) { const t = r.getAttribute('Target').replace(/^\//, ''); chemin = t.startsWith('xl/') ? t : 'xl/' + t; }
  }
  const ss = await lire('xl/sharedStrings.xml');
  const partages = ss ? tous(xml(ss), 'si').map(si => tous(si, 't').map(t => t.textContent).join('')) : [];
  const feuille = await lire(chemin); if (!feuille) throw new Error('Feuille introuvable dans le classeur.');
  const col = ref => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  return tous(xml(feuille), 'row').map(row => {
    const ligne = [];
    tous(row, 'c').forEach((c, i) => {
      const t = c.getAttribute('t'), v = tous(c, 'v')[0], ref = c.getAttribute('r');
      let val = '';
      if (t === 's' && v) val = partages[+v.textContent] || '';
      else if (t === 'inlineStr') val = tous(c, 't').map(x => x.textContent).join('');
      else if (v) val = v.textContent;
      ligne[ref ? col(ref) : i] = val;
    });
    for (let i = 0; i < ligne.length; i++) if (ligne[i] === undefined) ligne[i] = '';
    return ligne;
  });
};
