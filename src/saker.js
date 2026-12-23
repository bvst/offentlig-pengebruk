// Manuelt registrerte, dokumenterte saker (data/innsendt/saker/*.json).
// Regelen er enkel: ingen sak uten kilde, og statusen må si hva som faktisk er avgjort.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const KATEGORIER = {
  inhabilitet: 'Inhabilitet',
  korrupsjon: 'Korrupsjon',
  grov_uaktsomhet: 'Grov uaktsomhet',
  anskaffelsesbrudd: 'Brudd på anskaffelsesregler',
  okonomisk_utroskap: 'Økonomisk utroskap / underslag',
  annet: 'Annet',
};

export const STATUSER = {
  rettskraftig_dom: 'Rettskraftig dom',
  dom_ikke_rettskraftig: 'Dom (ikke rettskraftig)',
  forelegg_vedtatt: 'Vedtatt forelegg',
  tilsynsavgjorelse: 'Avgjørelse fra tilsyn/klageorgan',
  lovlighetskontroll: 'Lovlighetskontroll (Statsforvalteren)',
  revisjonsrapport: 'Revisjonsrapport',
  kontrollutvalg: 'Behandlet i kontrollutvalget',
  under_etterforskning: 'Under etterforskning / siktelse',
  frifunnet_henlagt: 'Frifunnet eller henlagt',
};

export function validerSak(sak, filnavn = '') {
  const feil = [];
  const krev = (ok, m) => { if (!ok) feil.push(m); };
  krev(typeof sak.tittel === 'string' && sak.tittel.trim(), 'mangler tittel');
  krev(/^\d{4}$/.test(String(sak.knr ?? '')), 'knr må være fire siffer');
  krev(sak.kategori in KATEGORIER, `kategori må være en av: ${Object.keys(KATEGORIER).join(', ')}`);
  krev(sak.status in STATUSER, `status må være en av: ${Object.keys(STATUSER).join(', ')}`);
  krev(/^\d{4}(-\d{2}(-\d{2})?)?$/.test(String(sak.dato ?? '')), 'dato må være ÅÅÅÅ, ÅÅÅÅ-MM eller ÅÅÅÅ-MM-DD');
  krev(typeof sak.sammendrag === 'string' && sak.sammendrag.trim().length >= 20, 'sammendrag mangler eller er for kort');
  const kilder = Array.isArray(sak.kilder) ? sak.kilder : [];
  krev(kilder.length > 0, 'minst én kilde kreves');
  for (const k of kilder) krev(k && /^https:\/\/\S+$/.test(k.url ?? '') && k.tittel, 'hver kilde må ha tittel og https-lenke');
  if (feil.length) throw new Error(`Ugyldig sak ${filnavn}: ${feil.join('; ')}`);
  return sak;
}

export async function lesSaker(mappe) {
  let filer = [];
  try { filer = (await readdir(mappe)).filter((f) => f.endsWith('.json')).sort(); } catch { return []; }
  const ut = [];
  for (const f of filer) {
    const sak = validerSak(JSON.parse(await readFile(path.join(mappe, f), 'utf8')), f);
    ut.push({ id: `sak-${f.replace(/\.json$/, '')}`, kilde: 'Manuelt registrert', ...sak });
  }
  return ut;
}
