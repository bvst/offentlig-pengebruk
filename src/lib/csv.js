// Liten CSV-leser (anførselstegn, ; eller , som skilletegn, BOM).
export function lesCsv(tekst) {
  tekst = tekst.replace(/^\uFEFF/, '');
  const forste = tekst.split(/\r?\n/, 1)[0] ?? '';
  const skille = (forste.match(/;/g) ?? []).length >= (forste.match(/,/g) ?? []).length ? ';' : ',';
  const rader = [];
  let rad = [], felt = '', iSitat = false;
  const ferdigRad = () => {
    rad.push(felt); felt = '';
    if (rad.some((f) => f.trim() !== '')) rader.push(rad);
    rad = [];
  };
  for (let i = 0; i < tekst.length; i++) {
    const c = tekst[i];
    if (iSitat) {
      if (c === '"' && tekst[i + 1] === '"') { felt += '"'; i++; }
      else if (c === '"') iSitat = false;
      else felt += c;
    } else if (c === '"') iSitat = true;
    else if (c === skille) { rad.push(felt); felt = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && tekst[i + 1] === '\n') i++;
      ferdigRad();
    } else felt += c;
  }
  ferdigRad();
  if (!rader.length) return [];
  const hode = rader[0].map((h) => h.trim().toLowerCase());
  return rader.slice(1).map((r) => Object.fromEntries(hode.map((h, i) => [h, (r[i] ?? '').trim()])));
}
