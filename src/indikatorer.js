// Risikoindikatorer. En indikator er et faktisk sammenfall i offentlige registre som
// kan gi grunn til å stille spørsmål – ikke en påstand om inhabilitet eller lovbrudd.

// Roller som etter forvaltningsloven § 6 første ledd bokstav e gjør en person inhabil
// når selskapet er part i saken (leder, ledende stilling, styre-/bedriftsforsamlingsmedlem),
// pluss eierlignende roller (innehaver, deltaker).
export const LEDENDE_ROLLER = new Set(['DAGL', 'LEDE', 'NEST', 'MEDL', 'INNH', 'DTPR', 'DTSO', 'KOMP', 'BEST', 'FFØR']);

export function lagIndikatorer({ folkevalgte, kontrakter, selskaper }) {
  const ut = [];
  // En folkevalgt kobles bare mot kontrakter fra kommunen vedkommende satt i kommunestyret for.
  const gjelder = (p, k) => (p.tidligere ? k.oppdragsgiver === `${p.tidligereKommune} kommune` : !k.oppdragsgiver);
  const alleLeverandorer = new Map();
  const perLeverandor = { for: (p, orgnr) => (alleLeverandorer.get(`${p.knr}:${orgnr}`) ?? []).filter((k) => gjelder(p, k)) };
  for (const k of kontrakter) {
    for (const v of k.vinnere) {
      if (!v.orgnr) continue;
      const n = `${k.knr}:${v.orgnr}`;
      if (!alleLeverandorer.has(n)) alleLeverandorer.set(n, []);
      alleLeverandorer.get(n).push(k);
    }
  }
  for (const p of folkevalgte) {
    const perSelskap = new Map();
    for (const r of p.roller ?? []) {
      if (!perLeverandor.for(p, r.orgnr).length) continue;
      if (!perSelskap.has(r.orgnr)) perSelskap.set(r.orgnr, []);
      perSelskap.get(r.orgnr).push(r);
    }
    for (const [orgnr, roller] of perSelskap) {
      const kontr = perLeverandor.for(p, orgnr);
      const sterk = roller.some((r) => r.identitet === 'sterk');
      const ledende = roller.some((r) => LEDENDE_ROLLER.has(r.rollekode));
      const selskap = selskaper[orgnr]?.navn ?? kontr[0].vinnere.find((v) => v.orgnr === orgnr)?.navn ?? orgnr;
      const rolletekst = [...new Set(roller.map((r) => r.rolle.toLowerCase()))].join(', ');
      ut.push({
        id: `rolle-${p.id}-${orgnr}`,
        knr: p.knr,
        type: 'ROLLE_HOS_LEVERANDOR',
        alvor: !sterk ? 'uavklart' : ledende ? 'hoy' : 'middels',
        tittel: `${p.navn} har rolle i ${selskap}, som har fått kontrakt med kommunen`,
        forklaring: `${p.navn} (${p.verv || 'folkevalgt'}${p.parti ? ', ' + p.parti : ''}) er registrert som ${rolletekst} i ${selskap}. `
          + `Selskapet står som vinner av ${kontr.length} kunngjort${kontr.length > 1 ? 'e' : ''} kontrakt${kontr.length > 1 ? 'er' : ''} der ${p.tidligere ? p.tidligereKommune + ' kommune' : 'kommunen'} er oppdragsgiver.`
          + (p.tidligere ? ' Rollen er hentet fra dagens register og kan være tatt etter at vervet og kontrakten var avsluttet.' : '')
          + (kontr.some((k) => k.vinnere.some((v) => v.orgnr === orgnr && v.orgnrKilde === 'navneoppslag')) ? ' Kunngjøringen oppgir ikke organisasjonsnummer; selskapet er funnet ved oppslag på navn.' : '')
          + (sterk ? '' : ' Identiteten er ikke bekreftet: treffet bygger bare på navn og må kontrolleres før det brukes.'),
        sporsmaal: 'Deltok den folkevalgte i behandlingen av saker som gjaldt selskapet, og ble habiliteten vurdert og protokollert?',
        personId: p.id,
        orgnr,
        kontraktIder: kontr.map((k) => k.id),
      });
    }
  }
  // Mulig nærstående: en person med samme etternavn, som sitter i et privat foretak sammen med den folkevalgte,
  // har ledende rolle hos en leverandør. Slektskapet er ikke bekreftet, så alvoret er alltid «uavklart».
  for (const p of folkevalgte) {
    const perSelskap = new Map();
    for (const n of p.naerstaaende ?? []) for (const r of n.roller) {
      if (!LEDENDE_ROLLER.has(r.rollekode) || !perLeverandor.for(p, r.orgnr).length) continue;
      if (!perSelskap.has(r.orgnr)) perSelskap.set(r.orgnr, { roller: new Set(), felles: new Set() });
      perSelskap.get(r.orgnr).roller.add(r.rolle.toLowerCase()); perSelskap.get(r.orgnr).felles.add(n.fellesOrgnr);
    }
    for (const [orgnr, v] of perSelskap) {
      const kontr = perLeverandor.for(p, orgnr);
      const selskap = selskaper[orgnr]?.navn ?? orgnr, felles = [...v.felles].map((o) => selskaper[o]?.navn ?? o).join(', ');
      ut.push({
        id: `naer-${p.id}-${orgnr}`, knr: p.knr, type: 'MULIG_NAERSTAAENDE', alvor: 'uavklart',
        tittel: `Mulig nærstående av ${p.navn} har rolle i ${selskap}, som har fått kontrakt med kommunen`,
        forklaring: `En person med samme etternavn som ${p.navn} (${p.verv || 'folkevalgt'}${p.parti ? ', ' + p.parti : ''}) er registrert som ${[...v.roller].join(', ')} i ${selskap}. De to har roller i samme foretak (${felles}), noe som kan tyde på slektskap, men slektskap står ikke i åpne registre og er ikke bekreftet. Selskapet står som vinner av ${kontr.length} kunngjort${kontr.length > 1 ? 'e' : ''} kontrakt${kontr.length > 1 ? 'er' : ''} der ${p.tidligere ? p.tidligereKommune + ' kommune' : 'kommunen'} er oppdragsgiver.`,
        sporsmaal: 'Er de to i nær slekt eller gift, og ble habiliteten i så fall vurdert etter forvaltningsloven § 6 annet ledd da saker om selskapet ble behandlet?',
        personId: p.id, orgnr, kontraktIder: kontr.map((k) => k.id),
      });
    }
  }
  // Eierskap fra aksjonærregisteret: folkevalgt eier minst 5 % (direkte eller gjennom ett ledd) av en leverandør.
  for (const p of folkevalgte) {
    for (const e of p.eierskap ?? []) {
      const kontr = perLeverandor.for(p, e.orgnr);
      if (!kontr.length || (e.andel ?? 0) < 0.05) continue;
      const pst = `${(e.andel * 100).toFixed(e.andel < 0.1 ? 1 : 0).replace('.', ',')} %`;
      ut.push({
        id: `eier-${p.id}-${e.orgnr}`, knr: p.knr, type: 'EIER_HOS_LEVERANDOR', alvor: e.andel >= 0.2 ? 'hoy' : 'middels',
        tittel: `${p.navn} eier ${pst} av ${e.selskap}, som har fått kontrakt med kommunen`,
        forklaring: `${p.navn} (${p.verv || 'folkevalgt'}${p.parti ? ', ' + p.parti : ''}) sto per 31. desember ${e.tilAar} som eier av ${pst} av ${e.selskap}${e.via ? `, gjennom ${e.via.navn}` : ''}. Selskapet står som vinner av ${kontr.length} kunngjort${kontr.length > 1 ? 'e' : ''} kontrakt${kontr.length > 1 ? 'er' : ''} der kommunen er oppdragsgiver. Koblingen bygger på navn og fødselsår.`,
        sporsmaal: 'Deltok den folkevalgte i behandlingen av saker som gjaldt selskapet, og ble habiliteten vurdert og protokollert?',
        synligFra: `${e.fraAar + 1}-05-31`, personId: p.id, orgnr: e.orgnr, kontraktIder: kontr.map((k) => k.id),
      });
    }
  }
  const rang = { hoy: 0, middels: 1, uavklart: 2 };
  return ut.sort((a, b) => rang[a.alvor] - rang[b.alvor] || b.kontraktIder.length - a.kontraktIder.length);
}

/**
 * Fra møteprotokollene: en sak nevner en virksomhet der en folkevalgt har en rolle som gjør vedkommende inhabil
 * når virksomheten er part, den folkevalgte står som møtt, og protokollen viser ingen habilitetsvurdering for
 * vedkommende i saken. At virksomheten er nevnt, betyr ikke at den er part, så alvoret er alltid «uavklart».
 */
export function lagProtokollindikatorer({ folkevalgte, sakstreff = [] }) {
  const grupper = new Map();
  for (const t of sakstreff) {
    // Bare saker som trolig gjelder virksomheten; en enkelt omtale i et innlegg er for svakt.
    if (!t.tilStede || t.habilitet || !t.gjelderVirksomheten || t.tilknytning) continue;
    const n = `${t.personId}|${t.orgnr}`;
    if (!grupper.has(n)) grupper.set(n, []);
    grupper.get(n).push(t);
  }
  const ut = [];
  for (const treff of grupper.values()) {
    const p = folkevalgte.find((x) => x.id === treff[0].personId);
    if (!p) continue;
    treff.sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
    const t = treff[0], no = (d) => String(d).split('-').reverse().join('.');
    ut.push({
      id: `prot-${p.id}-${t.orgnr}`, knr: p.knr, type: 'SAK_UTEN_HABILITETSVURDERING', alvor: t.inhabilIAndreSaker || treff.some((x) => x.iTittel) ? 'middels' : 'uavklart',
      tittel: `${p.navn} møtte i ${treff.length === 1 ? 'en sak' : `${treff.length} saker`} om ${t.selskap}, uten protokollert habilitetsvurdering`,
      forklaring: `${p.navn} er registrert som ${String(t.rolle).toLowerCase()} i ${t.selskap}. Virksomheten er nevnt i ${treff.slice(0, 5).map((x) => `sak ${x.sak} i ${x.utvalg} ${no(x.dato)}`).join(', ')}${treff.length > 5 ? ` og ${treff.length - 5} til` : ''}. ${p.navn} står som møtt, og protokollen viser ingen habilitetsvurdering for vedkommende i ${treff.length === 1 ? 'saken' : 'sakene'}. At virksomheten er nevnt, betyr ikke nødvendigvis at den er part i saken. Treffet er gjort maskinelt i protokollteksten.`
        + (t.inhabilIAndreSaker ? ` I ${t.inhabilIAndreSaker} andre sak${t.inhabilIAndreSaker > 1 ? 'er' : ''} som nevner samme virksomhet, er ${p.navn} protokollert som inhabil eller fratrådt.` : '')
        + (t.omtale ? ` Utdrag: «… ${t.omtale} …»` : ''),
      sporsmaal: 'Var virksomheten part i saken, og burde habiliteten i så fall vært vurdert og protokollert?',
      synligFra: treff.at(-1).dato, personId: p.id, orgnr: t.orgnr, kontraktIder: [],
      kilder: treff.slice(0, 5).map((x) => ({ tittel: `Protokoll ${x.utvalg} ${no(x.dato)}`, url: x.url })),
    });
  }
  return ut;
}

const LEVERANDORTYPER = new Set(['ROLLE_HOS_LEVERANDOR', 'EIER_HOS_LEVERANDOR', 'MULIG_NAERSTAAENDE']);
const DAG = 86_400_000;

/**
 * Svarer på spørsmålet leverandørindikatorene stiller: finnes saken igjen i møteprotokollene?
 * Hver indikator om en leverandør får feltet «protokoll» med sakene som nevner virksomheten, om den folkevalgte
 * står som møtt, hva som er protokollert om habilitet (også for andre folkevalgte), og avstanden i tid til kontrakten.
 * Kommuner der protokollene ikke er lest, får ikke feltet.
 */
export function kobleProtokoller({ indikatorer = [], sakstreff = [], habilitetsvurderinger = [], kontrakter = [], kommuner = [], folkevalgte = [], selskaper = {} }) {
  const navnAv = (id) => folkevalgte.find((p) => p.id === id)?.navn ?? null;
  const norm = (t) => ` ${String(t ?? '').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim()} `;
  for (const i of indikatorer) {
    if (!LEVERANDORTYPER.has(i.type)) continue;
    const lest = kommuner.find((k) => k.knr === i.knr)?.protokoller;
    if (!lest?.antall) { delete i.protokoll; continue; }
    const selskap = selskaper[i.orgnr]?.navn ?? sakstreff.find((t) => t.orgnr === i.orgnr)?.selskap ?? i.orgnr;
    const kortnavn = norm(selskap).replace(/ (as|asa|sa|ans|da|ba|ks|if|kf|iks) $/, ' ');
    const datoer = kontrakter.filter((k) => i.kontraktIder?.includes(k.id) && k.dato).map((k) => Date.parse(k.dato));
    const saker = new Map();
    for (const t of sakstreff) {
      if (t.knr !== i.knr || t.orgnr !== i.orgnr) continue;
      const n = `${t.protokollId}|${t.sak}`, egen = t.personId === i.personId;
      if (!saker.has(n)) saker.set(n, { dato: t.dato, utvalg: t.utvalg, sak: t.sak, tittel: t.tittel, url: t.url, iTittel: !!t.iTittel, antallOmtaler: t.antallOmtaler ?? 0, gjelderVirksomheten: !!t.gjelderVirksomheten, omtale: t.omtale ?? null, motte: null, habilitet: null, _n: n });
      if (egen) Object.assign(saker.get(n), { motte: !!t.tilStede, habilitet: t.habilitet ?? null });
    }
    // Habilitetsvurderinger i de samme sakene, og vurderinger som selv nevner virksomheten (også for andre folkevalgte).
    for (const v of habilitetsvurderinger) {
      if (v.knr !== i.knr) continue;
      const n = `${v.protokollId}|${v.sak}`, nevner = kortnavn.trim().length >= 9 && norm(`${v.tittel} ${v.tekst}`).includes(kortnavn);
      if (!saker.has(n) && nevner) saker.set(n, { dato: v.dato, utvalg: v.utvalg, sak: v.sak, tittel: v.tittel, url: v.url, iTittel: false, antallOmtaler: 0, gjelderVirksomheten: false, omtale: null, motte: null, habilitet: null, _n: n });
      const s = saker.get(n);
      if (!s || !(nevner || s.gjelderVirksomheten)) continue;
      s.vurdering = { utfall: v.utfall, tekst: v.tekst, nevnerVirksomheten: nevner };
      const egen = (v.personer ?? []).find((x) => x.id === i.personId);
      if (egen && !s.habilitet) s.habilitet = egen.utfall;
    }
    const liste = [...saker.values()].map(({ _n, ...s }) => {
      // Negativt tall: saken ble behandlet før kontrakten ble kunngjort.
      const avstand = datoer.map((d) => Math.round((Date.parse(s.dato) - d) / DAG)).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      const relevant = s.gjelderVirksomheten || !!s.vurdering?.nevnerVirksomheten;
      return { ...s, relevant, ...(relevant && avstand !== undefined && avstand >= -90 && avstand <= 30 ? { dagerFraKontrakt: avstand } : {}) };
    }).sort((a, b) => b.relevant - a.relevant || String(b.dato).localeCompare(String(a.dato)));
    const rel = liste.filter((s) => s.relevant), motte = rel.filter((s) => s.motte), vurdert = motte.filter((s) => s.habilitet), ukjent = rel.filter((s) => s.motte === null && !s.habilitet);
    // Hvem vurderingene gjelder, navngis ikke her: teksten fra protokollen vises i stedet, så ingen knyttes maskinelt til feil sak.
    const medVurdering = rel.filter((s) => s.vurdering && !s.habilitet).length;
    const navn = navnAv(i.personId) ?? 'Den folkevalgte', ant = (n, en, fl) => `${n === 1 ? en : `${n} ${fl}`}`;
    const deler = [];
    if (!liste.length) deler.push(`${selskap} er ikke funnet nevnt i de ${lest.antall} møteprotokollene som er lest.`);
    else {
      deler.push(`${selskap} er nevnt i ${ant(liste.length, 'én sak', 'saker')} i møteprotokollene${rel.length ? `, og ${rel.length === liste.length ? (rel.length === 1 ? 'den' : 'alle') : rel.length} gjelder trolig virksomheten` : ', men ingen av dem ser ut til å gjelde virksomheten selv'}.`);
      if (rel.length) {
        if (motte.length) deler.push(`${navn} står som møtt i ${motte.length === rel.length ? (rel.length === 1 ? 'saken' : 'alle') : `${motte.length} av dem`}; ${vurdert.length ? `habiliteten er protokollert i ${vurdert.length === motte.length && motte.length > 1 ? 'alle' : vurdert.length}${vurdert.some((s) => s.habilitet === 'inhabil') ? ` (inhabil i ${vurdert.filter((s) => s.habilitet === 'inhabil').length})` : ''}` : 'ingen habilitetsvurdering er protokollert for vedkommende'}.`);
        else if (ukjent.length === rel.length) deler.push(`Det er ikke undersøkt om ${navn} møtte i ${rel.length === 1 ? 'saken' : 'sakene'}.`);
        else deler.push(`${navn} står ikke som møtt i ${rel.length === 1 ? 'saken' : 'noen av dem'}.`);
        if (medVurdering) deler.push(`I ${medVurdering === 1 ? (rel.length === 1 ? 'saken' : 'én av sakene') : `${medVurdering} av sakene`} er habiliteten til andre folkevalgte protokollert.`);
      }
    }
    i.protokoll = { antallLest: lest.antall, fra: lest.fra ?? null, oppsummering: deler.join(' '), saker: liste };
  }
  return indikatorer;
}
