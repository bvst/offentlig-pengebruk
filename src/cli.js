#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bygg, lesFolkevalgte } from './bygg.js';
import { finnKommunaleSelskaper, finnKommune, finnOrgnrForNavn, finnRollerIFil, hentEnhet, hentForetakIKommune, hentRollerForEnhet, lastNedRoller } from './kilder/brreg.js';
import { hentKontrakter } from './kilder/doffin.js';
import { hentSaker } from './kilder/kofa.js';
import { hentHistorikk } from './kilder/kunngjoringer.js';
import { lesCsv } from './lib/csv.js';
import { personerISelskap } from './selskaper.js';

const [kommando, ...rest] = process.argv.slice(2);
const flagg = (navn, reserve) => { const i = rest.indexOf(`--${navn}`); return i < 0 ? reserve : (rest[i + 1]?.startsWith('--') || rest[i + 1] == null ? true : rest[i + 1]); };
const logg = (m) => console.log(m);

async function hent() {
  const knrListe = String(flagg('kommune', '')).split(',').map((s) => s.trim()).filter(Boolean);
  if (!knrListe.length || knrListe.some((k) => !/^\d{4}$/.test(k))) throw new Error('Bruk: npm run hent -- --kommune 5001[,0301] [--fra 2019-01-01]');
  const fra = flagg('fra', '2019-01-01');
  const naa = new Date().toISOString();
  let rollefil = null;
  for (const knr of knrListe) {
    const kommune = await finnKommune(knr);
    logg(`\n== ${kommune.navn} kommune (${knr}, org.nr. ${kommune.orgnr})`);
    const mappe = path.join('data/raa', knr);
    await mkdir(mappe, { recursive: true });
    const skriv = (navn, d) => writeFile(path.join(mappe, navn), JSON.stringify(d, null, 1));
    await skriv('kommune.json', kommune);

    const kontrakter = await hentKontrakter(kommune, { fra, logg });
    const vinnere = kontrakter.flatMap((k) => k.vinnere);
    for (const v of vinnere.filter((v) => !v.orgnr)) {
      v.orgnr = await finnOrgnrForNavn(v.navn);
      if (v.orgnr) v.orgnrKilde = 'navneoppslag';
    }
    logg(`Vinnere: ${vinnere.filter((v) => v.orgnrKilde === 'kunngjoring').length} med org.nr. fra kunngjøringen, ${vinnere.filter((v) => v.orgnrKilde === 'navneoppslag').length} funnet ved navneoppslag, ${vinnere.filter((v) => !v.orgnr).length} uten org.nr.`);
    await skriv('kontrakter.json', { hentet: naa, kontrakter });

    await skriv('kofa.json', { hentet: naa, saker: await hentSaker(kommune, { logg }) });

    // Kommunalt eide selskaper: fra sektorkoden i Enhetsregisteret, pluss innsendte (f.eks. slettede).
    let innsendte = [];
    try { innsendte = lesCsv(await readFile(path.join('data/innsendt', knr, 'selskaper.csv'), 'utf8')); } catch { /* ingen */ }
    const orgnre = [...new Set([...innsendte.map((r) => r.orgnr.replace(/\D/g, '')), ...await finnKommunaleSelskaper(knr)])];
    const kommunale = [];
    for (const orgnr of orgnre) {
      const info = await hentEnhet(orgnr);
      const ekstra = innsendte.find((r) => r.orgnr.replace(/\D/g, '') === orgnr);
      const sel = { knr, ...info, navn: info.navn ?? ekstra?.navn ?? orgnr, eierandel: ekstra?.eierandel || null, kildeUrl: ekstra?.kilde || null,
        historikk: await hentHistorikk(orgnr, info.slettedato), naaRoller: info.slettedato ? [] : await hentRollerForEnhet(orgnr) };
      sel.personer = personerISelskap(sel);
      kommunale.push(sel);
    }
    logg(`Kommunalt eide selskaper: ${kommunale.length} (${kommunale.reduce((n, x) => n + x.personer.length, 0)} personer i styre og ledelse over tid)`);

    const folkevalgte = await lesFolkevalgte(path.join('data/innsendt', knr, 'folkevalgte.csv'), knr);
    if (!folkevalgte.length) logg(`Ingen liste over folkevalgte (data/innsendt/${knr}/folkevalgte.csv).`);
    const styrende = kommunale.flatMap((x) => x.personer.filter((p) => p.perioder.some((q) => q.rollekode !== 'VARA')));
    const selskaper = {};
    let personer = {};
    if (folkevalgte.length || styrende.length) {
      rollefil ??= await lastNedRoller(logg);
      logg(`Søker gjennom rolleregisteret for ${folkevalgte.length} folkevalgte og ${styrende.length} personer fra kommunale selskaper …`);
      const treff = await finnRollerIFil(rollefil, [...folkevalgte, ...styrende]);
      // Folkevalgte uten fødselsår: treffer navnet flere ulike personer, forkastes alle navnetreffene.
      for (const p of folkevalgte) {
        let r = treff.get(p.id);
        const svake = r.filter((x) => x.identitet === 'svak');
        if (new Set(svake.map((x) => x.registrertFodselsaar)).size > 1) r = r.filter((x) => x.identitet !== 'svak');
        if (r.length) personer[p.id] = r.map(({ registrertFodselsaar, ...x }) => x);
      }
      // Personer som bare er kjent ved navn (fra kunngjøringer): behold kun treff i samme kommune.
      const lokale = styrende.length ? await hentForetakIKommune(knr) : new Map();
      for (const p of styrende) {
        const ut = [];
        for (const x of treff.get(p.id)) {
          if (x.identitet === 'svak' && !lokale.has(x.orgnr)) continue;
          selskaper[x.orgnr] ??= lokale.get(x.orgnr) ?? await hentEnhet(x.orgnr);
          const { registrertFodselsaar, ...rolle } = x;
          ut.push(rolle);
        }
        p.andreRoller = ut;
      }
      for (const orgnr of new Set(Object.values(personer).flat().map((r) => r.orgnr))) selskaper[orgnr] ??= await hentEnhet(orgnr);
      for (const orgnr of Object.keys(selskaper)) if (!Object.values(personer).flat().some((r) => r.orgnr === orgnr) && !styrende.some((p) => p.andreRoller?.some((r) => r.orgnr === orgnr))) delete selskaper[orgnr];
      logg(`Roller: ${Object.keys(personer).length} av ${folkevalgte.length} folkevalgte har registrerte roller (${Object.keys(selskaper).length} enheter totalt)`);
    }
    await skriv('roller.json', { hentet: folkevalgte.length ? naa : null, personer, selskaper });
    await skriv('kommunaleSelskaper.json', { hentet: naa, selskaper: kommunale });
  }
}

try {
  if (kommando === 'hent') { await hent(); logg('\nFerdig. Kjør «npm run bygg» for å oppdatere nettsiden.'); }
  else if (kommando === 'bygg') {
    const d = await bygg({ demo: flagg('demo', false) === true });
    logg(`Bygget site/data/data.json${d.demo ? ' (DEMODATA)' : ''}: ${d.kommuner.length} kommune(r), ${d.folkevalgte.length} folkevalgte, ${d.kontrakter.length} kontrakter, ${d.saker.length} saker, ${d.indikatorer.length} indikatorer`);
  } else { logg('Kommandoer: hent --kommune <nr>, bygg [--demo]'); process.exitCode = 1; }
} catch (e) { console.error(`Feil: ${e.message}`); process.exitCode = 1; }
