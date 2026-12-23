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
