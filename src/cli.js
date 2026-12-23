#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bygg, lesAlleFolkevalgte, oppdaterOkonomi, oppdaterProtokoller } from './bygg.js';
import { finnKommunaleSelskaper, finnKommune, finnOrgnrForNavn, finnRollerIFil, hentEnhet, hentForetakIKommune, hentRollerForEnhet, lastNedRoller } from './kilder/brreg.js';
import { hentKontrakter } from './kilder/doffin.js';
import { hentSaker } from './kilder/kofa.js';
import { hentOkonomi } from './kilder/ssb.js';
import { hentProtokoller } from './kilder/protokoller.js';
import { analyser } from './protokoller.js';
import { finnSlettedeIKommune, hentHistorikk } from './kilder/kunngjoringer.js';
import { finnEierskap, finnFiler } from './kilder/aksjonaerer.js';
import { identitet, navnForenlig, normaliser } from './lib/navn.js';
import { lesCsv } from './lib/csv.js';
import { personerISelskap } from './selskaper.js';

const [kommando, ...rest] = process.argv.slice(2);
const flagg = (navn, reserve) => { const i = rest.indexOf(`--${navn}`); return i < 0 ? reserve : (rest[i + 1]?.startsWith('--') || rest[i + 1] == null ? true : rest[i + 1]); };
const logg = (m) => console.log(m);

/** Leser møteprotokollene: protokollerte habilitetsvurderinger, og saker som nevner en virksomhet en folkevalgt er knyttet til. */
async function lesProtokoller({ knr, naa, skriv, folkevalgte, selskaper, kontrakter }) {
  const kilde = JSON.parse(await readFile('data/protokollkilder.json', 'utf8').catch(() => '{}'))[knr];
  if (!kilde) return;
  const fraProt = flagg('protokoller-fra', '2023-10-01');
  logg(`Henter møteprotokoller siden ${fraProt} …`);
  try {
    const protokoller = await hentProtokoller(kilde, { fra: fraProt, logg });
    const alias = {};
    for (const a of lesCsv(await readFile(path.join('data/innsendt', knr, 'alias.csv'), 'utf8').catch(() => ''))) if (a.orgnr && a.alias) (alias[a.orgnr] ??= []).push(a.alias);
    const funn = analyser({ protokoller, folkevalgte, selskaper, alias, kontrakter });
    await skriv('protokoller.json', { hentet: naa, fra: fraProt, antall: protokoller.length, utvalg: [...new Set(protokoller.map((x) => x.utvalg))].sort(), ...funn });
    logg(`  ${protokoller.length} protokoller lest: ${funn.vurderinger.length} saker med protokollert habilitetsvurdering, ${funn.sakstreff.length} saker som nevner en virksomhet en folkevalgt er knyttet til`);
  } catch (e) { logg(`  Møteprotokoller ble ikke lest: ${e.message}`); }
}

/** Leser bare møteprotokollene på nytt. Roller, eierskap og kontrakter tas fra den ferdig byggede datafilen. */
async function hentBareProtokoller(knrListe) {
  const data = JSON.parse(await readFile('site/data/data.json', 'utf8').catch(() => 'null'));
  if (!data || data.demo) throw new Error('Fant ingen bygget datafil med ekte data. Kjør «npm run hent» og «npm run bygg» først.');
  for (const knr of knrListe) {
    const k = data.kommuner.find((x) => x.knr === knr);
    if (!k) { logg(`Kommune ${knr} finnes ikke i site/data/data.json; hopper over.`); continue; }
    logg(`\n== ${k.navn} kommune (${knr})`);
    const mappe = path.join('data/raa', knr);
    await mkdir(mappe, { recursive: true });
    await lesProtokoller({ knr, naa: new Date().toISOString(), skriv: (navn, d) => writeFile(path.join(mappe, navn), JSON.stringify(d, null, 1)),
      folkevalgte: data.folkevalgte.filter((p) => p.knr === knr && !p.tidligere), selskaper: data.selskaper, kontrakter: data.kontrakter.filter((c) => c.knr === knr) });
  }
}

async function hent() {
  const knrListe = String(flagg('kommune', '')).split(',').map((s) => s.trim()).filter(Boolean);
  if (!knrListe.length || knrListe.some((k) => !/^\d{4}$/.test(k))) throw new Error('Bruk: npm run hent -- --kommune 5001[,0301] [--fra 2019-01-01] [--slettede] [--bare-okonomi] [--bare-protokoller]');
  if (flagg('bare-protokoller', false) === true) return hentBareProtokoller(knrListe);
  const fra = flagg('fra', '2019-01-01');
  const naa = new Date().toISOString();
  let rollefil = null;
  for (const knr of knrListe) {
    const kommune = await finnKommune(knr);
    const historikk = JSON.parse(await readFile('data/kommunehistorikk.json', 'utf8').catch(() => '{}'))[knr];
    if (historikk) Object.assign(kommune, { opprettet: historikk.opprettet, forgjengere: historikk.forgjengere });
    logg(`\n== ${kommune.navn} kommune (${knr}, org.nr. ${kommune.orgnr})`);
    const mappe = path.join('data/raa', knr);
    await mkdir(mappe, { recursive: true });
    const skriv = (navn, d) => writeFile(path.join(mappe, navn), JSON.stringify(d, null, 1));
    // Kommuneøkonomi fra SSB. Med --bare-okonomi hentes ikke noe annet.
    try { await skriv('okonomi.json', { hentet: naa, ...await hentOkonomi(kommune, { logg }) }); } catch (e) { logg(`Økonomitall ble ikke hentet: ${e.message}`); }
    if (flagg('bare-okonomi', false) === true) continue;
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

    const folkevalgte = await lesAlleFolkevalgte(path.join('data/innsendt', knr), knr);
    if (!folkevalgte.length) logg(`Ingen liste over folkevalgte (data/innsendt/${knr}/folkevalgte.csv).`);
    const styrende = kommunale.flatMap((x) => x.personer.filter((p) => p.perioder.some((q) => q.rollekode !== 'VARA')));
    const selskaper = {};
    const eierskap = {};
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
      // Mulige nærstående: personer med samme etternavn som sitter i samme private foretak som en folkevalgt.
      // Slektskap står ikke i åpne registre, så dette er bare et holdepunkt. Bare roller hos kommunens
      // leverandører tas vare på.
      const leverandorer = new Set(vinnere.map((v) => v.orgnr).filter(Boolean));
      const kandidater = new Map();
      const sisteNavn = (n) => normaliser(n).split(' ').at(-1);
      for (const p of folkevalgte) {
        for (const r of personer[p.id] ?? []) {
          if (r.identitet !== 'sterk') continue;
          selskaper[r.orgnr] ??= await hentEnhet(r.orgnr);
          if (!['AS', 'ENK', 'ANS', 'DA', 'KS'].includes(selskaper[r.orgnr]?.orgformKode)) continue;
          for (const x of await hentRollerForEnhet(r.orgnr)) {
            if (!x.fodselsdato || !x.etternavn || sisteNavn(x.etternavn) !== sisteNavn(p.etternavn) || identitet(p, x)) continue;
            const id = `naer-${normaliser(`${x.fornavn} ${x.etternavn}`).replace(/ /g, '-')}-${x.fodselsdato}`;
            const k = kandidater.get(id) ?? { id, fornavn: x.fornavn, etternavn: x.etternavn, fodselsdato: x.fodselsdato, felles: [] };
            if (!k.felles.some((f) => f.personId === p.id && f.orgnr === r.orgnr)) k.felles.push({ personId: p.id, orgnr: r.orgnr });
            kandidater.set(id, k);
          }
        }
      }
      const naerstaaende = {};
      if (kandidater.size) {
        const nt = await finnRollerIFil(rollefil, [...kandidater.values()]);
        for (const k of kandidater.values()) {
          const hos = nt.get(k.id).filter((r) => r.identitet === 'sterk' && leverandorer.has(r.orgnr)).map(({ registrertFodselsaar, registrertNavn, ...r }) => r);
          for (const f of k.felles) {
            const andre = hos.filter((r) => !(personer[f.personId] ?? []).some((x) => x.orgnr === r.orgnr));
            if (andre.length) (naerstaaende[f.personId] ??= []).push({ fellesOrgnr: f.orgnr, roller: andre });
          }
        }
        for (const o of Object.values(naerstaaende).flat().flatMap((n) => n.roller.map((r) => r.orgnr))) selskaper[o] ??= await hentEnhet(o);
        logg(`Mulige nærstående: ${kandidater.size} personer med samme etternavn og felles foretak; ${Object.keys(naerstaaende).length} folkevalgte har en slik person hos en leverandør`);
      }
      await skriv('naerstaaende.json', { hentet: naa, personer: naerstaaende });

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
      // Slettede selskaper i kommunen: roller hentes fra kunngjøringene (valgfritt, tar tid i store kommuner).
      if (flagg('slettede', false) === true && styrende.length) {
        // Aksjeselskaper hentes alltid. Andre foretak (enkeltpersonforetak o.l.) bærer normalt innehaverens navn,
        // og hentes bare når navnet inneholder etternavnet til en av personene.
        const etternavn = new Set(styrende.map((p) => normaliser(p.etternavn).split(' ').at(-1)));
        const alle = (await finnSlettedeIKommune(knr)).filter((x) => !orgnre.includes(x.orgnr));
        const slettede = alle.filter((x) => { const ord = normaliser(x.navn).split(' '); return ord.includes('as') || ord.includes('asa') || ord.some((o) => etternavn.has(o)); });
        logg(`Henter historikk for ${slettede.length} av ${alle.length} oppløste/slettede selskaper i kommunen …`);
        let n = 0, neste = 0;
        const arbeid = async () => {
          while (neste < slettede.length) {
            const x = slettede[neste++];
            if (neste % 500 === 0) logg(`  ${neste} av ${slettede.length}`);
            let h;
            try { h = await hentHistorikk(x.orgnr, x.slettet ?? '9999', 250); } catch (e) { logg(`  hopper over ${x.orgnr}: ${e.message}`); continue; }
            for (const r of h.roller) {
              if (!['DAGL', 'LEDE', 'MEDL', 'INNH'].includes(r.rollekode)) continue;
              if (r.til === '9999') r.til = null;
              const d = r.navn.trim().split(/\s+/), reg = { fornavn: d.slice(0, -1).join(' '), etternavn: d.at(-1) };
              for (const p of styrende) {
                if (!navnForenlig(p, reg)) continue;
                (p.andreRoller ??= []).push({ orgnr: x.orgnr, rolle: { DAGL: 'Daglig leder', LEDE: 'Styrets leder', MEDL: 'Styremedlem', INNH: 'Innehaver' }[r.rollekode], rollekode: r.rollekode, sistEndret: r.fra, til: r.til, identitet: 'svak', registrertNavn: r.navn });
                selskaper[x.orgnr] = { orgnr: x.orgnr, navn: x.navn, slettedato: x.slettet, slettetSelskap: true, adresse: h.adresser.at(-1)?.adresse ?? null, kommunenummer: knr };
                n++;
              }
            }
          }
        };
        await Promise.all([arbeid(), arbeid(), arbeid()]);
        logg(`  ${n} roller i slettede selskaper funnet for personer fra kommunale selskaper`);
      }

      // Aksjonærregisteret (valgfritt): eierskap direkte og gjennom ett ledd.
      const aksjefiler = await finnFiler();
      if (aksjefiler.length) {
        logg(`Leser aksjonærregisteret for ${aksjefiler.map((f) => f.aar).join(', ')} …`);
        const eier = await finnEierskap(aksjefiler, { personer: [...folkevalgte.filter((p) => p.fodselsaar), ...styrende], kommuneOrgnr: kommune.orgnr });
        for (const p of [...folkevalgte, ...styrende]) {
          const liste = (eier.personer.get(p.id) ?? []).filter((e) => e.identitet === 'sterk' || lokale.has(e.orgnr) || (e.via && lokale.has(e.via.orgnr)));
          for (const e of liste) selskaper[e.orgnr] ??= lokale.get(e.orgnr) ?? await hentEnhet(e.orgnr);
          if (liste.length) eierskap[p.id] = liste;
          if (styrende.includes(p)) p.eierskap = liste;
        }
        await skriv('eierskap.json', { hentet: naa, aar: aksjefiler.map((f) => f.aar), personer: eierskap, kommunens: eier.kommunens });
        logg(`  eierskap funnet for ${Object.keys(eierskap).length} personer; kommunen står som eier i ${eier.kommunens.length} selskaper`);
      } else if (knr === knrListe[0]) logg('Ingen aksjonærfiler i data/innsendt/aksjonaerer/ (se LESMEG.md der). Eierskap uten rolle fanges ikke opp.');

      for (const orgnr of new Set(Object.values(personer).flat().map((r) => r.orgnr))) selskaper[orgnr] ??= await hentEnhet(orgnr);

      // Møteprotokoller: protokollerte habilitetsvurderinger, og saker som nevner en virksomhet der en folkevalgt har rolle.
      if (flagg('uten-protokoller', false) !== true) await lesProtokoller({ knr, naa, skriv, selskaper, kontrakter,
        folkevalgte: folkevalgte.filter((p) => !p.tidligere).map((p) => ({ ...p, roller: personer[p.id] ?? [], eierskap: eierskap[p.id] ?? [], naerstaaende: naerstaaende[p.id] ?? [] })) });
      for (const orgnr of Object.keys(selskaper)) if (!Object.values(personer).flat().some((r) => r.orgnr === orgnr) && !styrende.some((p) => p.andreRoller?.some((r) => r.orgnr === orgnr)) && !Object.values(eierskap).flat().some((e) => e.orgnr === orgnr) && !Object.values(naerstaaende).flat().some((n) => n.fellesOrgnr === orgnr || n.roller.some((r) => r.orgnr === orgnr))) delete selskaper[orgnr];
      logg(`Roller: ${Object.keys(personer).length} av ${folkevalgte.length} folkevalgte har registrerte roller (${Object.keys(selskaper).length} enheter totalt)`);
    }
    await skriv('roller.json', { hentet: folkevalgte.length ? naa : null, personer, selskaper });
    await skriv('kommunaleSelskaper.json', { hentet: naa, selskaper: kommunale });
  }
}

try {
  if (kommando === 'hent') { await hent(); logg(`\nFerdig. Kjør «npm run bygg${flagg('bare-okonomi', false) === true ? ' -- --bare-okonomi' : flagg('bare-protokoller', false) === true ? ' -- --bare-protokoller' : ''}» for å oppdatere nettsiden.`); }
  else if (kommando === 'bygg' && flagg('bare-protokoller', false) === true) {
    const d = await oppdaterProtokoller();
    logg(`Oppdaterte møteprotokollene i site/data/data.json: ${d.sakstreff.length} saker som nevner en virksomhet, ${d.indikatorer.filter((i) => i.protokoll).length} leverandørindikatorer koblet til protokollene`);
  }
  else if (kommando === 'bygg' && flagg('bare-okonomi', false) === true) {
    const d = await oppdaterOkonomi();
    logg(`Oppdaterte økonomitallene i site/data/data.json for ${d.kommuner.filter((k) => k.okonomi).map((k) => k.navn).join(', ') || 'ingen kommuner'}`);
  } else if (kommando === 'bygg') {
    const d = await bygg({ demo: flagg('demo', false) === true });
    logg(`Bygget site/data/data.json${d.demo ? ' (DEMODATA)' : ''}: ${d.kommuner.length} kommune(r), ${d.folkevalgte.length} folkevalgte, ${d.kontrakter.length} kontrakter, ${d.saker.length} saker, ${d.indikatorer.length} indikatorer`);
  } else { logg('Kommandoer: hent --kommune <nr> [--bare-okonomi] [--bare-protokoller], bygg [--demo] [--bare-okonomi] [--bare-protokoller]'); process.exitCode = 1; }
} catch (e) { console.error(`Feil: ${e.message}`); process.exitCode = 1; }
