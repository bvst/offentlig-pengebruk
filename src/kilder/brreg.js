// Brønnøysundregistrene (Enhetsregisteret): kommuneoppslag, roller og enhetsinfo.
// Åpne data, NLOD-lisens. https://data.brreg.no/enhetsregisteret/api/docs/index.html
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { CACHE, hent, hentJson } from '../lib/http.js';
import { identitet, normaliser } from '../lib/navn.js';

const API = 'https://data.brreg.no/enhetsregisteret/api';

export async function finnKommune(knr) {
  const d = await hentJson(`${API}/enheter?kommunenummer=${knr}&organisasjonsform=KOMM`);
  const e = d?._embedded?.enheter?.[0];
  if (!e) throw new Error(`Fant ingen kommune med kommunenummer ${knr} i Enhetsregisteret`);
  const navn = e.navn.replace(/\s+KOMMUNE$/i, '').toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
  return { knr, navn, orgnr: e.organisasjonsnummer };
}

/** Laster ned dagens totalbestand av roller (ca. 130 MB gzip) til cache og returnerer filstien. */
export async function lastNedRoller(logg = () => {}) {
  const fil = path.join(CACHE, `roller-${new Date().toISOString().slice(0, 10)}.json.gz`);
  try { if ((await stat(fil)).size > 50e6) return fil; } catch { /* last ned */ }
  await mkdir(CACHE, { recursive: true });
  logg('Laster ned rolleregisteret fra Brønnøysund (ca. 130 MB) …');
  const res = await hent(`${API}/roller/totalbestand`, { tidsavbrudd: 0, headers: { accept: 'application/gzip' } });
  await pipeline(Readable.fromWeb(res.body), createWriteStream(fil + '.del'));
  await rename(fil + '.del', fil);
  return fil;
}

/**
 * Leser en rollefil (gzip, én enhet per toppnivåobjekt, slik Brreg leverer den) og
 * finner roller for de oppgitte personene. Returnerer Map(personId -> [rolle]).
 * Bare enheter som inneholder et aktuelt etternavn blir tolket, så dette går fort.
 */
export async function finnRollerIFil(fil, personer) {
  const etternavn = new Set(personer.map((p) => normaliser(p.etternavn)));
  const treff = new Map(personer.map((p) => [p.id, []]));
  const inn = createReadStream(fil).pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input: inn, crlfDelay: Infinity });
  let blokk = null, aktuell = false;
  for await (const linje of rl) {
    if (linje === '  {') { blokk = ['{']; aktuell = false; continue; }
    if (!blokk) continue;
    if (linje === '},' || linje === '}') {
      if (aktuell) behandleEnhet(JSON.parse(blokk.join('\n') + '}'), personer, treff);
      blokk = null;
      continue;
    }
    blokk.push(linje);
    if (!aktuell) {
      const m = linje.match(/"etternavn" : "(.*)"/);
      if (m && etternavn.has(normaliser(JSON.parse(`"${m[1]}"`)))) aktuell = true;
    }
  }
  return treff;
}

export function behandleEnhet(enhet, personer, treff) {
  for (const gruppe of enhet.rollegrupper ?? []) {
    for (const r of gruppe.roller ?? []) {
      if (!r.person || r.avregistrert || r.fratraadt || r.person.erDoed) continue;
      const reg = { fornavn: [r.person.navn?.fornavn, r.person.navn?.mellomnavn].filter(Boolean).join(' '), etternavn: r.person.navn?.etternavn, fodselsdato: r.person.fodselsdato };
      for (const p of personer) {
        const id = identitet(p, reg);
        if (!id) continue;
        treff.get(p.id).push({
          orgnr: enhet.organisasjonsnummer,
          rolle: r.type?.beskrivelse ?? gruppe.type?.beskrivelse,
          rollekode: r.type?.kode ?? gruppe.type?.kode,
          sistEndret: gruppe.sistEndret ?? null,
          identitet: id,
          registrertNavn: `${reg.fornavn} ${reg.etternavn}`.trim(),
          registrertFodselsaar: String(reg.fodselsdato ?? '').slice(0, 4) || null,
        });
      }
    }
  }
}

/** Slår opp navn, organisasjonsform, kommune og status for en enhet. */
export async function hentEnhet(orgnr) {
  const e = await hentJson(`${API}/enheter/${orgnr}`, { tillat404: true }, 24 * 30);
  if (!e || !e.navn) return { orgnr, navn: null, slettet: true };
  return tilInfo(e);
}

function tilInfo(e) {
  return {
    orgnr: e.organisasjonsnummer,
    navn: e.navn,
    orgform: e.organisasjonsform?.beskrivelse ?? null,
    orgformKode: e.organisasjonsform?.kode ?? null,
    naering: e.naeringskode1?.beskrivelse ?? null,
    naeringskode: e.naeringskode1?.kode ?? null,
    sektorkode: e.institusjonellSektorkode?.kode ?? null,
    adresse: (e.forretningsadresse?.adresse ?? []).filter((l) => !/^(c\/o|v\/)/i.test(l)).at(-1) ?? null,
    slettedato: e.slettedato ?? null,
    kommune: e.forretningsadresse?.kommune ?? e.postadresse?.kommune ?? null,
    kommunenummer: e.forretningsadresse?.kommunenummer ?? null,
    konkurs: !!e.konkurs,
    underAvvikling: !!e.underAvvikling,
    slettet: !!e.slettedato,
  };
}

/**
 * Finner org.nr. ut fra virksomhetsnavn når kunngjøringen mangler det.
 * Godtas bare når nøyaktig én registrert enhet har akkurat dette navnet.
 */
export async function finnOrgnrForNavn(navn) {
  const d = await hentJson(`${API}/enheter?navn=${encodeURIComponent(navn)}&size=20`, { tillat404: true }, 24 * 30).catch(() => null);
  const like = (d?._embedded?.enheter ?? []).filter((e) => normaliser(e.navn) === normaliser(navn));
  return like.length === 1 ? like[0].organisasjonsnummer : null;
}

/** Kommunalt eide selskaper registrert i kommunen (institusjonell sektorkode 1510 og 1520). */
export async function finnKommunaleSelskaper(knr) {
  const ut = [];
  for (const sektor of ['1520', '1510']) {
    const d = await hentJson(`${API}/enheter?kommunenummer=${knr}&institusjonellSektorkode=${sektor}&size=200`, {}, 24);
    ut.push(...(d?._embedded?.enheter ?? []).map((e) => e.organisasjonsnummer));
  }
  return ut;
}

/** Dagens personroller i én enhet, med fødselsdato (gir sikker kobling videre). */
export async function hentRollerForEnhet(orgnr) {
  const d = await hentJson(`${API}/enheter/${orgnr}/roller`, { tillat404: true }, 24).catch(() => null);
  const ut = [];
  for (const g of d?.rollegrupper ?? []) {
    for (const r of g.roller ?? []) {
      if (!r.person || r.avregistrert || r.fratraadt) continue;
      ut.push({ fornavn: [r.person.navn?.fornavn, r.person.navn?.mellomnavn].filter(Boolean).join(' '), etternavn: r.person.navn?.etternavn, fodselsdato: r.person.fodselsdato ?? null, rolle: r.type?.beskrivelse, rollekode: r.type?.kode, fra: g.sistEndret ?? null });
    }
  }
  return ut;
}

/** Alle private foretak i kommunen, hentet i store bolker (unngår ett oppslag per treff). */
export async function hentForetakIKommune(knr, former = ['ENK', 'AS', 'ANS', 'DA', 'KS', 'NUF']) {
  const ut = new Map();
  for (const form of former) {
    for (let side = 0; side < 10; side++) {
      const d = await hentJson(`${API}/enheter?kommunenummer=${knr}&organisasjonsform=${form}&size=1000&page=${side}`, {}, 24 * 7);
      for (const e of d?._embedded?.enheter ?? []) ut.set(e.organisasjonsnummer, tilInfo(e));
      if (side + 1 >= (d?.page?.totalPages ?? 0)) break;
    }
  }
  return ut;
}
