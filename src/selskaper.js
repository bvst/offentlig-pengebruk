// Kommunalt eide selskaper: hvem har styrt dem, og hvilke egne foretak har de samme personene?
// Indikatorene bygger på daterte registeropplysninger, slik at det går an å se hva som var
// synlig i åpne data før en sak ble kjent.
import { normaliser } from './lib/navn.js';

export const ROLLENAVN = { LEDE: 'styrets leder', NEST: 'nestleder', MEDL: 'styremedlem', VARA: 'varamedlem', DAGL: 'daglig leder', INNH: 'innehaver', OBS: 'observatør' };
const STYRENDE = new Set(['DAGL', 'LEDE', 'NEST', 'MEDL']);
const EIERLIGNENDE = new Set(['INNH', 'DAGL', 'LEDE', 'DTSO', 'DTPR', 'KOMP', 'EIER']);
const prosent = (a) => `${(a * 100).toFixed(a < 0.1 ? 1 : 0).replace('.', ',')} %`;
const PRIVATE_FORMER = new Set(['ENK', 'AS', 'ANS', 'DA', 'KS', 'NUF']);
// Bransjer som typisk leverer til, eller har direkte nytte av, kommunale drifts- og anleggsselskaper
// (utbygging, anlegg, håndverk og eiendomsdrift).
const LEVERANDORBRANSJER = new Set(['41', '42', '43', '81']);
const aar = (d) => (d ? d.slice(0, 4) : 'i dag');
const delNavn = (navn) => { const d = navn.trim().split(/\s+/); return { fornavn: d.slice(0, -1).join(' '), etternavn: d.at(-1) }; };

/** Slår sammen dagens roller (med fødselsdato) og historikken (bare navn) til én personliste per selskap. */
export function personerISelskap(selskap) {
  const map = new Map();
  const legg = (navn, ekstra, periode) => {
    const n = normaliser(navn);
    if (!map.has(n)) map.set(n, { id: `sp-${selskap.orgnr}-${n.replace(/ /g, '-')}`, navn, ...delNavn(navn), fodselsdato: null, perioder: [] });
    const p = map.get(n);
    Object.assign(p, ekstra);
    if (periode && !p.perioder.some((x) => x.rollekode === periode.rollekode && x.fra === periode.fra)) p.perioder.push(periode);
  };
  for (const r of selskap.historikk?.roller ?? []) legg(r.navn, {}, { rollekode: r.rollekode, fra: r.fra, til: r.til, url: r.url });
  for (const r of selskap.naaRoller ?? []) {
    const navn = `${r.fornavn} ${r.etternavn}`;
    const kjent = [...map.values()].find((p) => normaliser(p.etternavn) === normaliser(r.etternavn) && normaliser(p.fornavn).split(' ')[0] === normaliser(r.fornavn).split(' ')[0]);
    legg(kjent?.navn ?? navn, { fodselsdato: r.fodselsdato, fornavn: r.fornavn, etternavn: r.etternavn }, kjent?.perioder.some((x) => x.rollekode === r.rollekode && !x.til) ? null : { rollekode: r.rollekode, fra: r.fra, til: null, url: null });
  }
  return [...map.values()];
}

const adresseLik = (a, b) => !!a && !!b && normaliser(a) === normaliser(b);
const senest = (...d) => d.filter(Boolean).sort().at(-1) ?? null;

export function lagSelskapsindikatorer({ kommunaleSelskaper, selskaper }) {
  const konsernord = new Set(kommunaleSelskaper.map((x) => normaliser(x.navn).split(' ')[0]));
  const ut = [];
  const kommunale = new Set(kommunaleSelskaper.map((s) => s.orgnr));
  for (const s of kommunaleSelskaper) {
    const adresser = [s.adresse, ...(s.historikk?.adresser ?? []).map((a) => a.adresse)].filter(Boolean);
    const brreg = `https://virksomhet.brreg.no/nb/oppslag/enheter/`;
    const kunngj = `https://w2.brreg.no/kunngjoring/hent_nr.jsp?orgnr=${s.orgnr}`;

    // 1) Styrende person i det kommunale selskapet har eget foretak.
    for (const p of s.personer) {
      const styrende = p.perioder.filter((x) => STYRENDE.has(x.rollekode));
      if (!styrende.length) continue;
      const perEnhet = new Map();
      // Eierskap fra aksjonærregisteret (minst 10 %) behandles som en egen «rolle».
      const eierroller = (p.eierskap ?? []).filter((x) => (x.andel ?? 0) >= 0.1).map((x) => ({
        orgnr: x.orgnr, rollekode: 'EIER', identitet: x.identitet, sistEndret: `${x.fraAar + 1}-05-31`, til: x.tilAar ? `${x.tilAar}-12-31` : null,
        rolle: `eier av ${prosent(x.andel)}${x.via ? ` gjennom ${x.via.navn}` : ''} (aksjonærregisteret ${x.fraAar === x.tilAar ? x.tilAar : `${x.fraAar}–${x.tilAar}`})` }));
      for (const r of [...(p.andreRoller ?? []), ...eierroller]) {
        const e = selskaper[r.orgnr];
        if (!e || r.orgnr === s.orgnr || kommunale.has(r.orgnr) || ['1510', '1520'].includes(e.sektorkode)) continue;
        // Datterselskaper i samme konsern (navnet begynner likt som det kommunale selskapet) er ikke egne foretak.
        const forstav = (n) => normaliser(n).split(' ').slice(0, 2).join(' ');
        if (normaliser(s.navn).split(' ').length > 2 && forstav(e.navn ?? '') === forstav(s.navn)) continue;
        const erEier = r.rollekode === 'EIER';
        // Dobbeltrolle: daglig leder i det kommunale selskapet har også leder- eller styreverv i et privat selskap.
        const dobbel = ['DAGL', 'LEDE', 'MEDL'].includes(r.rollekode) && styrende.some((x) => x.rollekode === 'DAGL');
        if ((!PRIVATE_FORMER.has(e.orgformKode) && !e.slettetSelskap && !erEier) || !(EIERLIGNENDE.has(r.rollekode) || dobbel)) continue;
        const sammeAdresse = adresser.some((a) => adresseLik(a, e.adresse));
        // Slettede selskaper på samme adresse, eller med samme første navneledd som et kommunalt selskap i kommunen,
        // er som regel datterselskaper i samme konsern og ikke personens egne foretak.
        if (e.slettetSelskap && (sammeAdresse || konsernord.has(normaliser(e.navn ?? '').split(' ')[0]))) continue;
        const bransje = LEVERANDORBRANSJER.has(String(e.naeringskode ?? '').slice(0, 2));
        const lederEier = erEier && styrende.some((x) => ['DAGL', 'LEDE'].includes(x.rollekode));
        if (!sammeAdresse && !bransje && !dobbel && !lederEier) continue;
        // Rollen i det private foretaket må ha vært registrert mens personen satt i det kommunale selskapet.
        const overlapp = styrende.filter((x) => (!x.til || !r.sistEndret || r.sistEndret <= x.til) && (!r.til || r.til >= x.fra));
        if (!overlapp.length) continue;
        if (!perEnhet.has(r.orgnr)) perEnhet.set(r.orgnr, { e, roller: [], sammeAdresse, overlapp, sikker: false });
        if (dobbel || erEier) perEnhet.get(r.orgnr).sikker = true;
        perEnhet.get(r.orgnr).roller.push(r);
      }
      // Et styreverv i et aksjeselskap viser ikke eierskap (det kan være et konsern- eller datterselskap).
      // Aksjeselskaper tas bare med når personen er både daglig leder og styreleder, eller selskapet bærer etternavnet.
      for (const [orgnr, v] of perEnhet) {
        if (v.e.orgformKode !== 'AS') { v.personlig = !v.e.slettetSelskap; continue; }
        const koder = new Set(v.roller.map((r) => r.rollekode));
        const baererNavnet = ` ${normaliser(v.e.navn)} `.includes(` ${normaliser(p.etternavn)} `);
        v.personlig = (koder.has('DAGL') && koder.has('LEDE')) || baererNavnet || koder.has('EIER');
        if (!v.personlig && !v.sikker) perEnhet.delete(orgnr);
      }
      if (perEnhet.size) {
        // Én indikator per person og selskap, med alle foretakene samlet.
        const treff = [...perEnhet.entries()].map(([orgnr, v]) => ({ orgnr, ...v }));
        const overlapp = [...new Map(treff.flatMap((t) => t.overlapp).map((x) => [`${x.rollekode}${x.fra}`, x])).values()];
        const rolleHer = overlapp.map((x) => `${ROLLENAVN[x.rollekode]} ${aar(x.fra)}–${aar(x.til)}`).join(', ');
        const sammeAdresse = treff.some((t) => t.sammeAdresse && t.personlig);
        const sterk = treff.every((t) => t.roller.some((r) => r.identitet === 'sterk'));
        const foretak = treff.map((t) => `${t.e.navn} (${[...new Set(t.roller.map((r) => r.rolle.toLowerCase()))].join(' og ')}; ${t.e.slettedato ? `slettet ${t.e.slettedato.slice(0, 4)}` : (t.e.naering ?? 'ukjent næring').toLowerCase()}${t.sammeAdresse ? `; samme adresse som selskapet: ${t.e.adresse}` : ''})`);
        ut.push({
          id: `eget-${p.id}`, knr: s.knr, type: 'EGET_FORETAK', personnavn: normaliser(p.navn), selskapsnavn: s.navn,
          alvor: sammeAdresse ? 'hoy' : 'middels',
          tittel: `${p.navn} i ${s.navn} har ${treff.length === 1 ? 'rolle eller eierskap i ett annet foretak' : `roller eller eierskap i ${treff.length} andre foretak`}${sammeAdresse ? ', blant dem på selskapets adresse' : ''}`,
          forklaring: `${p.navn} er registrert som ${rolleHer} i det kommunalt eide selskapet ${s.navn}, og har i samme tidsrom vært registrert i: ${foretak.join('; ')}.`
            + (sterk ? '' : ' Koblingen bygger på navn og kommune, ikke fødselsdato, og må kontrolleres.'),
          sporsmaal: 'Har foretakene levert varer eller tjenester til selskapet eller hatt nytte av selskapets beslutninger, og ble sakene i så fall behandlet uten at vedkommende deltok (aksjeloven §§ 3-8 og 6-27)?',
          synligFra: senest(overlapp.map((x) => x.fra).sort()[0], treff.map((t) => t.roller.map((r) => r.sistEndret).filter(Boolean).sort()[0]).filter(Boolean).sort()[0]),
          selskapOrgnr: s.orgnr, orgnr: treff[0].orgnr, kontraktIder: [],
          kilder: [{ tittel: `Kunngjøringer for ${s.navn}`, url: kunngj }, ...treff.map((t) => ({ tittel: `${t.e.navn} i Enhetsregisteret`, url: brreg + t.orgnr }))],
        });
      }
    }

    // 2) Samme etternavn i ledelsen og styret i overlappende perioder.
    const sett = new Set();
    const flate = s.personer.flatMap((p) => p.perioder.filter((x) => STYRENDE.has(x.rollekode)).map((x) => ({ p, x })));
    for (const a of flate) for (const b of flate) {
      if (a.p.id >= b.p.id || normaliser(a.p.etternavn) !== normaliser(b.p.etternavn)) continue;
      if (!['DAGL', 'LEDE'].includes(a.x.rollekode) && !['DAGL', 'LEDE'].includes(b.x.rollekode)) continue;
      const start = senest(a.x.fra, b.x.fra);
      const slutt = [a.x.til, b.x.til].filter(Boolean).sort()[0] ?? null;
      if (slutt && start >= slutt) continue;
      const n = `${a.p.id}|${b.p.id}`;
      if (sett.has(n)) continue;
      sett.add(n);
      const beskriv = (q) => `${q.p.navn} (${ROLLENAVN[q.x.rollekode]} ${aar(q.x.fra)}–${aar(q.x.til)})`;
      ut.push({
        id: `navn-${s.orgnr}-${n}`, knr: s.knr, type: 'FELLES_ETTERNAVN', alvor: 'uavklart',
        tittel: `Samme etternavn i ledelse og styre i ${s.navn}`,
        forklaring: `${beskriv(a)} og ${beskriv(b)} hadde verv i selskapet samtidig og har samme etternavn. Det kan bety at de er i slekt, men det trenger ikke være slik.`,
        sporsmaal: 'Er de nærstående, og fratrådte de i så fall når styret behandlet saker som gjaldt den andre?',
        synligFra: start, selskapOrgnr: s.orgnr, orgnr: s.orgnr, kontraktIder: [],
        kilder: [{ tittel: `Kunngjøringer for ${s.navn}`, url: kunngj }],
      });
    }
  }
  // Samme person med de samme foretakene i flere kommunale selskaper (typisk et konsern) vises én gang.
  const samlet = new Map();
  for (const i of ut) {
    const n = i.type === 'EGET_FORETAK' ? `${i.knr}|${i.personnavn}|${i.kilder.slice(1).map((k) => k.url).sort().join(',')}` : i.id;
    const f = samlet.get(n);
    if (!f) { samlet.set(n, { ...i, selskapOrgnre: [i.selskapOrgnr] }); continue; }
    f.selskapOrgnre.push(i.selskapOrgnr);
    f.forklaring += ` Vedkommende har også verv i ${i.selskapsnavn}.`;
    if (i.alvor === 'hoy') f.alvor = 'hoy';
    if (i.synligFra && (!f.synligFra || i.synligFra < f.synligFra)) f.synligFra = i.synligFra;
  }
  const rang = { hoy: 0, middels: 1, uavklart: 2 };
  return [...samlet.values()].sort((a, b) => rang[a.alvor] - rang[b.alvor] || String(a.synligFra).localeCompare(String(b.synligFra)));
}
