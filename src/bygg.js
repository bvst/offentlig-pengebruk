// Setter sammen rådata + innsendte lister til site/data/data.json.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { lesCsv } from './lib/csv.js';
import { normaliser } from './lib/navn.js';
import { lagIndikatorer } from './indikatorer.js';
import { KATEGORIER, STATUSER, lesSaker } from './saker.js';

const lesJson = async (fil, reserve) => { try { return JSON.parse(await readFile(fil, 'utf8')); } catch { return reserve; } };

export async function lesFolkevalgte(fil, knr) {
  let tekst;
  try { tekst = await readFile(fil, 'utf8'); } catch { return []; }
  return lesCsv(tekst).map((r, i) => {
    if (!r.fornavn || !r.etternavn) throw new Error(`${fil}: rad ${i + 2} mangler fornavn/etternavn`);
    if (r.fodselsaar && !/^(19|20)\d{2}$/.test(r.fodselsaar)) throw new Error(`${fil}: rad ${i + 2} har ugyldig fodselsaar`);
    const navn = `${r.fornavn} ${r.etternavn}`;
    return {
      id: `${knr}-${normaliser(navn).replace(/ /g, '-')}${r.fodselsaar ? '-' + r.fodselsaar : ''}`,
      knr, navn, fornavn: r.fornavn, etternavn: r.etternavn,
      fodselsaar: r.fodselsaar || null, parti: r.parti || null, verv: r.verv || null, kilde: r.kilde || null,
    };
  });
}

export async function bygg({ demo = false, ut = 'site/data/data.json' } = {}) {
  const rot = demo ? 'data/demo' : 'data';
  const raa = path.join(rot, 'raa');
  let knrListe = [];
  try { knrListe = (await readdir(raa)).filter((d) => /^\d{4}$/.test(d)).sort(); } catch { /* ingen */ }
  if (!knrListe.length) throw new Error(`Fant ingen kommuner i ${raa}. Kjør «npm run hent -- --kommune <nr>» først.`);

  const data = { generert: new Date().toISOString(), demo, kategorier: KATEGORIER, statuser: STATUSER, kommuner: [], folkevalgte: [], selskaper: {}, kontrakter: [], saker: [], indikatorer: [] };
  for (const knr of knrListe) {
    const kommune = await lesJson(path.join(raa, knr, 'kommune.json'));
    if (!kommune) continue;
    const roller = await lesJson(path.join(raa, knr, 'roller.json'), { personer: {}, selskaper: {} });
    const kontrakter = await lesJson(path.join(raa, knr, 'kontrakter.json'), { kontrakter: [] });
    const kofa = await lesJson(path.join(raa, knr, 'kofa.json'), { saker: [] });
    const folkevalgte = await lesFolkevalgte(path.join(rot, 'innsendt', knr, 'folkevalgte.csv'), knr);
    for (const p of folkevalgte) p.roller = roller.personer[p.id] ?? [];
    Object.assign(data.selskaper, roller.selskaper);
    data.kommuner.push({ ...kommune, hentet: { roller: roller.hentet ?? null, kontrakter: kontrakter.hentet ?? null, kofa: kofa.hentet ?? null }, harFolkevalgtliste: folkevalgte.length > 0 });
    data.folkevalgte.push(...folkevalgte);
    data.kontrakter.push(...kontrakter.kontrakter);
    data.saker.push(...kofa.saker.map((s) => ({
      id: s.id, knr: s.knr, kilde: 'KOFA', kategori: 'anskaffelsesbrudd', status: 'tilsynsavgjorelse',
      tittel: `KOFA ${s.saksnummer}: ${s.gjelder ?? s.typeSak ?? 'Klagesak'}`,
      sammendrag: s.sammendrag, dato: s.avsluttet, utfall: s.utfall, avgjorelse: s.avgjorelse,
      kilder: [{ tittel: `KOFA-sak ${s.saksnummer}`, url: s.url }, ...(s.dokument ? [{ tittel: 'Avgjørelsen (PDF)', url: s.dokument }] : [])],
    })));
  }
  data.kommuner.sort((a, b) => a.navn.localeCompare(b.navn, 'nb'));
  const kjente = new Set(data.kommuner.map((k) => k.knr));
  data.saker.push(...(await lesSaker(path.join(rot, 'innsendt', 'saker'))).filter((s) => kjente.has(String(s.knr))).map((s) => ({ ...s, knr: String(s.knr) })));
  data.saker.sort((a, b) => String(b.dato ?? '').localeCompare(String(a.dato ?? '')));
  data.kontrakter.sort((a, b) => String(b.dato ?? '').localeCompare(String(a.dato ?? '')));
  data.indikatorer = lagIndikatorer(data);

  await mkdir(path.dirname(ut), { recursive: true });
  await writeFile(ut, JSON.stringify(data));
  return data;
}
