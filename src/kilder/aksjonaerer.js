// Aksjonærregisteret (Skatteetaten): årlige uttrekk over alle aksjeeiere per 31. desember.
// Filene bestilles fra Skatteetaten og legges i data/innsendt/aksjonaerer/.
import { createReadStream } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { normaliser } from '../lib/navn.js';

const siffer = (s) => String(s ?? '').replace(/\D/g, '');

export async function finnFiler(mappe = 'data/innsendt/aksjonaerer') {
  let filer = [];
  try { filer = await readdir(mappe); } catch { return []; }
  return filer.filter((f) => /\.csv$/i.test(f) && /(19|20)\d{2}/.test(f))
    .map((f) => ({ fil: path.join(mappe, f), aar: Number(f.match(/(19|20)\d{2}/)[0]) })).sort((a, b) => a.aar - b.aar);
}

export function delLinje(linje, skille) {
  if (!linje.includes('"')) return linje.split(skille);
  const ut = []; let felt = '', sitat = false;
  for (let i = 0; i < linje.length; i++) {
    const c = linje[i];
    if (sitat) { if (c === '"' && linje[i + 1] === '"') { felt += '"'; i++; } else if (c === '"') sitat = false; else felt += c; }
    else if (c === '"') sitat = true;
    else if (c === skille) { ut.push(felt); felt = ''; } else felt += c;
  }
  ut.push(felt);
  return ut;
}

/** Finner skilletegn og kolonner ut fra første linje (med eller uten overskrifter). */
export function tolkHode(linje) {
  const skille = [';', '\t', ','].map((s) => [s, linje.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const felt = delLinje(linje, skille).map((f) => normaliser(f));
  if (/^\d{9}$/.test(siffer(felt[0])) && siffer(felt[0]).length === felt[0].replace(/ /g, '').length) {
    const n = felt.length; // uten overskrifter: fast rekkefølge, de to siste er antall og totalt antall
    return { skille, harHode: false, k: { orgnr: 0, selskap: 1, klasse: 2, navn: 3, fodt: 4, post: 5, antall: n - 2, total: n - 1 } };
  }
  const finn = (...ord) => felt.findIndex((f) => ord.every((o) => f.includes(o)));
  const k = { orgnr: felt.findIndex((f) => f === 'orgnr' || f === 'organisasjonsnummer'), selskap: felt.findIndex((f) => f === 'selskap' || f === 'selskapsnavn'),
    klasse: finn('aksjeklasse'), navn: finn('navn', 'aksjon'), fodt: finn('f', 'dsels'), post: finn('postnr'), total: finn('antall aksjer', 'selskap'),
    antall: felt.findIndex((f) => f.includes('antall aksjer') && !f.includes('selskap')) };
  const mangler = ['orgnr', 'navn', 'fodt', 'antall', 'total'].filter((x) => k[x] < 0);
  if (mangler.length) throw new Error(`Kjenner ikke igjen kolonnene i aksjonærfilen (mangler: ${mangler.join(', ')}). Overskrifter: ${felt.join(' | ')}`);
  return { skille, harHode: true, k };
}

async function koding(fil) {
  const fh = await open(fil);
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(262144), 0, 262144, 0);
    try { new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead - 4)); return 'utf8'; } catch { return 'latin1'; }
  } finally { await fh.close(); }
}

export async function* lesRader(fil) {
  const rl = readline.createInterface({ input: createReadStream(fil, { encoding: await koding(fil) }), crlfDelay: Infinity });
  let hode = null;
  for await (const raa of rl) {
    const linje = hode ? raa : raa.replace(/^\uFEFF/, '');
    if (!linje.trim()) continue;
    if (!hode) { hode = tolkHode(linje); if (hode.harHode) continue; }
    const f = delLinje(linje, hode.skille), k = hode.k;
    yield { orgnr: siffer(f[k.orgnr]), selskap: (f[k.selskap] ?? '').trim(), navn: (f[k.navn] ?? '').trim(), fodt: siffer(f[k.fodt]), post: (f[k.post] ?? '').trim(),
      antall: Number(String(f[k.antall] ?? '').replace(/[^\d.,]/g, '').replace(',', '.')) || 0, total: Number(String(f[k.total] ?? '').replace(/[^\d.,]/g, '').replace(',', '.')) || 0 };
  }
}

/**
 * Er aksjeeieren samme person? Registeret skriver navn i ulik rekkefølge, så navnene sammenlignes
 * som ordmengder: etternavn og første fornavn må finnes, og ingen av sidene kan ha fremmede navn.
 * 'sterk' krever likt fødselsår. Uten fødselsår gis 'svak', som den som kaller må avgrense videre.
 */
export function eierIdentitet(p, navn, fodt) {
  const a = new Set(normaliser(navn).split(' ').filter(Boolean));
  const b = normaliser(`${p.fornavn} ${p.etternavn}`).split(' ').filter(Boolean);
  const etternavn = normaliser(p.etternavn).split(' '), fornavn = normaliser(p.fornavn).split(' ')[0];
  if (!etternavn.every((d) => a.has(d)) || !a.has(fornavn)) return null;
  if (!(b.every((d) => a.has(d)) || [...a].every((d) => b.includes(d)))) return null;
  const aar = String(p.fodselsaar ?? p.fodselsdato ?? '').slice(0, 4);
  if (!aar) return 'svak';
  return fodt === aar ? 'sterk' : null;
}

/** Ett gjennomløp av alle filer: beholdninger for gitte personer og for gitte eierselskaper (org.nr.). */
export async function finnBeholdninger(filer, { personer = [], eierOrgnr = new Set() }) {
  const etternavn = new Map();
  for (const p of personer) { const n = normaliser(p.etternavn).split(' ').at(-1); if (!etternavn.has(n)) etternavn.set(n, []); etternavn.get(n).push(p); }
  const sum = new Map(); // nøkkel: eier|orgnr|år
  const legg = (eier, type, r, aar, identitet) => {
    const n = `${type}:${eier}|${r.orgnr}|${aar}`;
    const x = sum.get(n) ?? { eier, type, orgnr: r.orgnr, selskap: r.selskap, aar, antall: 0, total: r.total, identitet };
    x.antall += r.antall; x.total = Math.max(x.total, r.total);
    sum.set(n, x);
  };
  for (const { fil, aar } of filer) {
    for await (const r of lesRader(fil)) {
      if (!r.orgnr || !r.antall) continue;
      if (r.fodt.length === 9) { if (eierOrgnr.has(r.fodt)) legg(r.fodt, 'selskap', r, aar, 'sterk'); continue; }
      const ord = normaliser(r.navn).split(' ');
      for (const o of ord) for (const p of etternavn.get(o) ?? []) {
        const id = eierIdentitet(p, r.navn, r.fodt);
        if (id) legg(p.id, 'person', r, aar, id);
      }
    }
  }
  // Slå sammen årene til én linje per eier og selskap, med siste kjente andel.
  const ut = new Map();
  for (const x of [...sum.values()].sort((a, b) => a.aar - b.aar)) {
    const n = `${x.type}:${x.eier}|${x.orgnr}`;
    const e = ut.get(n) ?? { eier: x.eier, type: x.type, orgnr: x.orgnr, selskap: x.selskap, fraAar: x.aar, identitet: x.identitet };
    Object.assign(e, { tilAar: x.aar, andel: x.total ? Math.min(1, x.antall / x.total) : null, selskap: x.selskap });
    if (x.identitet === 'svak') e.identitet = 'svak';
    ut.set(n, e);
  }
  return [...ut.values()];
}

/**
 * Direkte eierskap og eierskap gjennom ett ledd (typisk et holdingselskap der personen eier minst en tredel).
 * Returnerer Map(personId -> [{ orgnr, selskap, andel, fraAar, tilAar, identitet, via }]) og kommunens egne beholdninger.
 */
export async function finnEierskap(filer, { personer, kommuneOrgnr }) {
  const direkte = await finnBeholdninger(filer, { personer, eierOrgnr: new Set([kommuneOrgnr]) });
  const persons = direkte.filter((x) => x.type === 'person');
  const holding = new Set(persons.filter((x) => (x.andel ?? 0) >= 1 / 3).map((x) => x.orgnr));
  const indirekte = holding.size ? (await finnBeholdninger(filer, { eierOrgnr: holding })).filter((x) => x.type === 'selskap') : [];
  const ut = new Map();
  const legg = (id, e) => { if (!ut.has(id)) ut.set(id, []); ut.get(id).push(e); };
  for (const x of persons) {
    legg(x.eier, { orgnr: x.orgnr, selskap: x.selskap, andel: x.andel, fraAar: x.fraAar, tilAar: x.tilAar, identitet: x.identitet, via: null });
    if ((x.andel ?? 0) < 1 / 3) continue;
    for (const y of indirekte.filter((i) => i.eier === x.orgnr && i.orgnr !== x.orgnr)) {
      legg(x.eier, { orgnr: y.orgnr, selskap: y.selskap, andel: x.andel * (y.andel ?? 0), fraAar: Math.max(x.fraAar, y.fraAar), tilAar: Math.min(x.tilAar, y.tilAar), identitet: x.identitet, via: { orgnr: x.orgnr, navn: x.selskap, andel: x.andel } });
    }
  }
  return { personer: ut, kommunens: direkte.filter((x) => x.type === 'selskap').map(({ orgnr, selskap, andel, fraAar, tilAar }) => ({ orgnr, selskap, andel, fraAar, tilAar })) };
}
