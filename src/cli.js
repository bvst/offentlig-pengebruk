#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bygg, lesFolkevalgte } from './bygg.js';
import { finnKommune, finnOrgnrForNavn, finnRollerIFil, hentEnhet, lastNedRoller } from './kilder/brreg.js';
import { hentKontrakter } from './kilder/doffin.js';
import { hentSaker } from './kilder/kofa.js';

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

    const folkevalgte = await lesFolkevalgte(path.join('data/innsendt', knr, 'folkevalgte.csv'), knr);
    if (!folkevalgte.length) {
      logg(`Ingen liste over folkevalgte (data/innsendt/${knr}/folkevalgte.csv). Hopper over roller.`);
      await skriv('roller.json', { hentet: null, personer: {}, selskaper: {} });
      continue;
    }
    rollefil ??= await lastNedRoller(logg);
    logg(`Søker gjennom rolleregisteret for ${folkevalgte.length} folkevalgte …`);
    const treff = await finnRollerIFil(rollefil, folkevalgte);
    const personer = Object.fromEntries([...treff].filter(([, r]) => r.length));
    const selskaper = {};
    for (const orgnr of new Set(Object.values(personer).flat().map((r) => r.orgnr))) selskaper[orgnr] = await hentEnhet(orgnr);
    for (const v of kontrakter.flatMap((k) => k.vinnere)) if (v.orgnr && !selskaper[v.orgnr] && Object.values(personer).flat().some((r) => r.orgnr === v.orgnr)) selskaper[v.orgnr] = await hentEnhet(v.orgnr);
    logg(`Roller: ${Object.keys(personer).length} av ${folkevalgte.length} folkevalgte har registrerte roller (${Object.keys(selskaper).length} enheter)`);
    await skriv('roller.json', { hentet: naa, personer, selskaper });
  }
}

try {
  if (kommando === 'hent') { await hent(); logg('\nFerdig. Kjør «npm run bygg» for å oppdatere nettsiden.'); }
  else if (kommando === 'bygg') {
    const d = await bygg({ demo: flagg('demo', false) === true });
    logg(`Bygget site/data/data.json${d.demo ? ' (DEMODATA)' : ''}: ${d.kommuner.length} kommune(r), ${d.folkevalgte.length} folkevalgte, ${d.kontrakter.length} kontrakter, ${d.saker.length} saker, ${d.indikatorer.length} indikatorer`);
  } else { logg('Kommandoer: hent --kommune <nr>, bygg [--demo]'); process.exitCode = 1; }
} catch (e) { console.error(`Feil: ${e.message}`); process.exitCode = 1; }
