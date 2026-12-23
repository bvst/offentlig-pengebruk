// Setter sammen rådata + innsendte lister til site/data/data.json.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { lesCsv } from './lib/csv.js';
import { normaliser } from './lib/navn.js';
import { kobleProtokoller, lagIndikatorer, lagProtokollindikatorer } from './indikatorer.js';
import { lagSelskapsindikatorer } from './selskaper.js';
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
      // Tidligere kommunestyrer (f.eks. før en kommunesammenslåing) har egne kolonner for kommune og periode.
      ...(r.kommune ? { id: `${knr}-${normaliser(r.kommune)}-${normaliser(navn).replace(/ /g, '-')}${r.fodselsaar ? '-' + r.fodselsaar : ''}`, tidligere: true, tidligereKommune: r.kommune, periode: r.periode || null,
        verv: `${r.verv || 'Kommunestyremedlem'} i ${r.kommune}${r.periode ? ' ' + r.periode : ''}` } : {}),
    };
  });
}

/** Dagens kommunestyre, utvalgsmedlemmer utenom kommunestyret og, om filene finnes, tidligere kommunestyrer. */
export async function lesAlleFolkevalgte(mappe, knr) {
  // Medlemmer av utvalg som ikke sitter i kommunestyret, ligger i en egen fil.
  const utvalg = (await lesFolkevalgte(path.join(mappe, 'utvalgsmedlemmer.csv'), knr)).map((p) => ({ ...p, utvalgsmedlem: true }));
  return [...await lesFolkevalgte(path.join(mappe, 'folkevalgte.csv'), knr), ...utvalg, ...await lesFolkevalgte(path.join(mappe, 'folkevalgte-tidligere.csv'), knr)];
}

/** Kommunens direkte eierandel i prosent som tall («51 %», «33,3») – null når den ikke er dokumentert. */
export function eierandelTall(v) {
  const m = String(v ?? '').replace(',', '.').match(/\d+(\.\d+)?/);
  const n = m ? Number(m[0]) : NaN;
  return n >= 0 && n <= 100 ? n : null;
}

/** ROBEK-status for en kommune ut fra den innsendte listen. Uten liste vises ingenting. */
export function robekStatus(liste, knr) {
  if (!liste?.oppdatert || !Array.isArray(liste.kommuner)) return null;
  const k = liste.kommuner.find((x) => String(x.knr) === String(knr));
  return { oppdatert: liste.oppdatert, kilde: liste.kilde ?? null, registrert: !!k, hjemmel: k?.hjemmel ?? [] };
}

/**
 * Menons kartlegging av lovoppfyllelse for én kommune, med plassering og median blant alle kommunene.
 * Kartleggingen bruker kommunenumrene fra 2020, så tidligere numre prøves også.
 */
export function lovoppfyllelse(liste, koder) {
  const kode = koder.find((k) => liste?.kommuner?.[k]);
  if (!kode) return null;
  const k = liste.kommuner[kode], alle = Object.values(liste.kommuner);
  const median = (v) => { const s = v.filter((x) => x != null).sort((a, b) => a - b); return s.length ? +((s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2).toFixed(3) : null; };
  return {
    aar: liste.aar, kilde: liste.kilde, total: k.total, forventet: k.forventet, median: median(alle.map((x) => x.total)),
    rang: k.total == null ? null : 1 + alle.filter((x) => x.total > k.total).length, antall: alle.filter((x) => x.total != null).length,
    sektorer: liste.sektorer.map((s) => ({ id: s.id, navn: s.navn, indeks: k.sektorer[s.id]?.indeks ?? null, dekning: k.sektorer[s.id]?.dekning ?? null, median: median(alle.map((x) => x.sektorer[s.id]?.indeks)),
      indikatorer: s.indikatorer.map((i, n) => ({ ...i, verdi: k.sektorer[s.id]?.verdier[n] ?? null })) })),
  };
}

export async function bygg({ demo = false, ut = 'site/data/data.json' } = {}) {
  const rot = demo ? 'data/demo' : 'data';
  const raa = path.join(rot, 'raa');
  let knrListe = [];
  try { knrListe = (await readdir(raa)).filter((d) => /^\d{4}$/.test(d)).sort(); } catch { /* ingen */ }
  if (!knrListe.length) throw new Error(`Fant ingen kommuner i ${raa}. Kjør «npm run hent -- --kommune <nr>» først.`);

  const data = { generert: new Date().toISOString(), demo, kategorier: KATEGORIER, statuser: STATUSER, kommuner: [], folkevalgte: [], selskaper: {}, kontrakter: [], kommunaleSelskaper: [], saker: [], indikatorer: [], habilitetsvurderinger: [], sakstreff: [] };
  const fulleSelskaper = [];
  const robek = await lesJson(path.join(rot, 'innsendt', 'robek.json'), null);
  const lov = await lesJson(path.join(rot, 'innsendt', 'lovoppfyllelse.json'), null);
  for (const knr of knrListe) {
    const kommune = await lesJson(path.join(raa, knr, 'kommune.json'));
    if (!kommune) continue;
    const roller = await lesJson(path.join(raa, knr, 'roller.json'), { personer: {}, selskaper: {} });
    const kontrakter = await lesJson(path.join(raa, knr, 'kontrakter.json'), { kontrakter: [] });
    const kofa = await lesJson(path.join(raa, knr, 'kofa.json'), { saker: [] });
    const kommunale = await lesJson(path.join(raa, knr, 'kommunaleSelskaper.json'), { selskaper: [] });
    // Eierskap føres for hånd i selskaper.csv, og gjelder uten at rådataene må hentes på nytt.
    const eierliste = lesCsv(await readFile(path.join(rot, 'innsendt', knr, 'selskaper.csv'), 'utf8').catch(() => ''));
    for (const sel of kommunale.selskaper) {
      const e = eierliste.find((r) => String(r.orgnr ?? '').replace(/\D/g, '') === sel.orgnr);
      if (e) Object.assign(sel, { eierandel: e.eierandel || null, eier: e.eier || null, kildeUrl: e.kilde || null });
    }
    fulleSelskaper.push(...kommunale.selskaper);
    const folkevalgte = await lesAlleFolkevalgte(path.join(rot, 'innsendt', knr), knr);
    const eier = await lesJson(path.join(raa, knr, 'eierskap.json'), { personer: {}, aar: [] });
    const prot = await lesJson(path.join(raa, knr, 'protokoller.json'), { vurderinger: [], sakstreff: [], antall: 0, utvalg: [] });
    data.habilitetsvurderinger.push(...prot.vurderinger.map((v) => ({ ...v, knr })));
    data.sakstreff.push(...prot.sakstreff.map((v) => ({ ...v, knr })));
    const naer = await lesJson(path.join(raa, knr, 'naerstaaende.json'), { personer: {} });
    for (const p of folkevalgte) { p.roller = roller.personer[p.id] ?? []; p.eierskap = eier.personer[p.id] ?? []; p.naerstaaende = naer.personer[p.id] ?? []; }
    Object.assign(data.selskaper, roller.selskaper);
    const okonomi = await lesJson(path.join(raa, knr, 'okonomi.json'), null);
    data.kommuner.push({ ...kommune, okonomi, robek: robekStatus(robek, knr), lovoppfyllelse: lovoppfyllelse(lov, [knr, ...(okonomi?.koder ?? [])]), hentet: { roller: roller.hentet ?? null, kontrakter: kontrakter.hentet ?? null, kofa: kofa.hentet ?? null }, aksjonaeraar: eier.aar ?? [], protokoller: { antall: prot.antall ?? 0, fra: prot.fra ?? null, utvalg: prot.utvalg ?? [] }, harFolkevalgtliste: folkevalgte.some((p) => !p.tidligere) });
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
  data.kommunaleSelskaper = fulleSelskaper.map((s) => ({
    orgnr: s.orgnr, knr: s.knr, navn: s.navn, orgform: s.orgform ?? null, naering: s.naering ?? null, slettedato: s.slettedato ?? null,
    eierandel: eierandelTall(s.eierandel), eier: s.eier ?? null, kildeUrl: s.kildeUrl ?? null,
    personer: s.personer.map((p) => ({ navn: p.navn, perioder: p.perioder.map(({ rollekode, fra, til }) => ({ rollekode, fra, til })),
      andre: (p.andreRoller ?? []).filter((r) => data.selskaper[r.orgnr]).map(({ orgnr, rolle, rollekode, identitet }) => ({ orgnr, rolle, rollekode, identitet })) })),
  })).sort((a, b) => a.navn.localeCompare(b.navn, 'nb'));
  const rang = { hoy: 0, middels: 1, uavklart: 2 };
  data.indikatorer = [...lagIndikatorer(data), ...lagProtokollindikatorer(data), ...lagSelskapsindikatorer({ kommunaleSelskaper: fulleSelskaper, selskaper: data.selskaper })].sort((a, b) => rang[a.alvor] - rang[b.alvor]);
  kobleProtokoller(data);

  await mkdir(path.dirname(ut), { recursive: true });
  await writeFile(ut, JSON.stringify(data));
  return data;
}

/** Bytter bare ut økonomitallene, ROBEK-statusen og lovoppfyllelsen i en ferdig bygget datafil, uten at de øvrige rådataene trenger å ligge lokalt. */
export async function oppdaterOkonomi({ fil = 'site/data/data.json', raa = 'data/raa' } = {}) {
  const data = await lesJson(fil);
  if (!data) throw new Error(`Fant ikke ${fil}. Kjør «npm run bygg» først.`);
  if (data.demo) throw new Error(`${fil} inneholder demodata. Kjør «npm run bygg» først.`);
  const robek = await lesJson('data/innsendt/robek.json', null), lov = await lesJson('data/innsendt/lovoppfyllelse.json', null);
  for (const k of data.kommuner) {
    k.okonomi = await lesJson(path.join(raa, k.knr, 'okonomi.json'), k.okonomi ?? null);
    k.robek = robekStatus(robek, k.knr) ?? k.robek ?? null;
    k.lovoppfyllelse = lovoppfyllelse(lov, [k.knr, ...(k.okonomi?.koder ?? [])]) ?? k.lovoppfyllelse ?? null;
  }
  await writeFile(fil, JSON.stringify(data));
  return data;
}

/**
 * Bytter ut det som kommer fra møteprotokollene i en ferdig bygget datafil (for kommuner der protokoller.json ligger lokalt),
 * og kobler leverandørindikatorene til protokollsakene på nytt. De øvrige rådataene trenger ikke å ligge lokalt.
 */
export async function oppdaterProtokoller({ fil = 'site/data/data.json', raa = 'data/raa' } = {}) {
  const data = await lesJson(fil);
  if (!data) throw new Error(`Fant ikke ${fil}. Kjør «npm run bygg» først.`);
  if (data.demo) throw new Error(`${fil} inneholder demodata. Kjør «npm run bygg» først.`);
  for (const k of data.kommuner) {
    const prot = await lesJson(path.join(raa, k.knr, 'protokoller.json'), null);
    if (!prot) continue;
    data.habilitetsvurderinger = [...(data.habilitetsvurderinger ?? []).filter((v) => v.knr !== k.knr), ...prot.vurderinger.map((v) => ({ ...v, knr: k.knr }))];
    data.sakstreff = [...(data.sakstreff ?? []).filter((v) => v.knr !== k.knr), ...prot.sakstreff.map((v) => ({ ...v, knr: k.knr }))];
    k.protokoller = { antall: prot.antall ?? 0, fra: prot.fra ?? null, utvalg: prot.utvalg ?? [] };
  }
  const rang = { hoy: 0, middels: 1, uavklart: 2 };
  data.indikatorer = [...data.indikatorer.filter((i) => i.type !== 'SAK_UTEN_HABILITETSVURDERING'), ...lagProtokollindikatorer(data)].sort((a, b) => rang[a.alvor] - rang[b.alvor]);
  kobleProtokoller(data);
  await writeFile(fil, JSON.stringify(data));
  return data;
}
