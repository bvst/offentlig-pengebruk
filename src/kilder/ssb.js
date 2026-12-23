// SSB (KOSTRA): kommunenes regnskapstall, for kommunekonsernet. Tallene er de kommunene selv har
// rapportert til SSB. Sammenlignes med landet uten Oslo og med kommunens KOSTRA-gruppe.
import { hentJson } from '../lib/http.js';

const API = 'https://data.ssb.no/api/v0/no/table';
const KLASS = 'https://data.ssb.no/api/klass/v1/classifications';
const LANDET = 'EAKUO';

// Nøkkeltall i prosent av brutto driftsinntekter (tabell 12143).
export const NOKKELTALL = [
  { id: 'netto_driftsresultat', kode: 'AGD23', navn: 'Netto driftsresultat', forklaring: 'Det kommunen har igjen av driftsinntektene når drift, renter og avdrag er betalt. Teknisk beregningsutvalg anbefaler minst 1,75 prosent over tid.', anbefalt: 1.75 },
  { id: 'disposisjonsfond', kode: '56', navn: 'Disposisjonsfond', forklaring: 'Oppsparte midler kommunen fritt kan bruke til drift eller investeringer.' },
  { id: 'netto_laanegjeld', kode: 'KG31', navn: 'Netto lånegjeld', forklaring: 'Langsiktig gjeld uten pensjonsforpliktelser, fratrukket utlån og ubrukte lånemidler.' },
  { id: 'investeringer', kode: 'AGI1', navn: 'Brutto investeringsutgifter', forklaring: 'Årets investeringer i bygg, anlegg og utstyr.' },
];
// Hovedtall i kroner og kroner per innbygger (tabell 12137).
export const HOVEDTALL = [
  { id: 'driftsinntekter', kode: 'AGD13', navn: 'Brutto driftsinntekter' },
  { id: 'driftsutgifter', kode: 'AGD9', navn: 'Brutto driftsutgifter' },
  { id: 'netto_driftsresultat', kode: 'AGD23', navn: 'Netto driftsresultat' },
  { id: 'frie_inntekter', kode: 'AG11', navn: 'Frie inntekter (skatt og rammetilskudd)' },
  { id: 'skatt', kode: 'AG12', navn: 'Skatt på inntekt og formue' },
  { id: 'rammetilskudd', kode: 'A800', navn: 'Rammetilskudd fra staten' },
  { id: 'eiendomsskatt', kode: 'AG10', navn: 'Eiendomsskatt' },
  { id: 'investeringer', kode: 'AGI1', navn: 'Brutto investeringsutgifter' },
  { id: 'netto_laanegjeld', kode: 'KG31', navn: 'Netto lånegjeld' },
  { id: 'pensjonsforpliktelse', kode: '40', navn: 'Pensjonsforpliktelse' },
];

/** Gjør et JSON-stat2-svar om til et oppslag: verdi({ dimensjon: kode, … }) → tall eller null. */
export function tolkJsonStat(j) {
  const dim = j.id.map((id, i) => ({ id, n: j.size[i], indeks: j.dimension[id].category.index, navn: j.dimension[id].category.label }));
  const verdi = (valg) => {
    let p = 0;
    for (const d of dim) { const k = d.indeks[valg[d.id]]; if (k == null) return null; p = p * d.n + k; }
    return j.value[p] ?? null;
  };
  verdi.koder = (id) => Object.entries(dim.find((d) => d.id === id).indeks).sort((a, b) => a[1] - b[1]).map(([k]) => k);
  verdi.navn = (id, kode) => dim.find((d) => d.id === id).navn?.[kode] ?? kode;
  return verdi;
}

/**
 * Kommunenummeret bakover i tid. Rene omnummereringer (fylkesreformene) følges, slik at tidsserien
 * henger sammen. Ved sammenslåing eller deling stopper kjeden: tallene før er ikke sammenlignbare.
 */
export function kodekjede(endringer, knr) {
  const koder = [knr];
  let brudd = null, naa = knr, foer = '9999';
  for (;;) {
    const inn = endringer.filter((e) => e.newCode === naa && e.changeOccurred < foer);
    if (!inn.length) break;
    const dato = inn.map((e) => e.changeOccurred).sort().at(-1);
    const gruppe = inn.filter((e) => e.changeOccurred === dato);
    foer = dato;
    if (gruppe.length === 1 && gruppe[0].oldCode === naa) continue; // bare navneendring
    const delt = endringer.some((e) => e.changeOccurred === dato && e.newCode !== naa && gruppe.some((g) => g.oldCode === e.oldCode));
    if (gruppe.length > 1 || delt) { brudd = { dato, aar: +dato.slice(0, 4), av: gruppe.map((g) => g.oldName), type: gruppe.length > 1 ? 'sammenslaaing' : 'deling' }; break; }
    naa = gruppe[0].oldCode;
    koder.push(naa);
  }
  return { koder, brudd };
}

async function tabell(nr, utvalg) {
  const body = JSON.stringify({ query: Object.entries(utvalg).map(([code, values]) => ({ code, selection: { filter: 'item', values } })), response: { format: 'json-stat2' } });
  const j = await hentJson(`${API}/${nr}`, { method: 'POST', body, headers: { 'content-type': 'application/json' }, takt: 2100 }, 24);
  return Object.assign(tolkJsonStat(j), { oppdatert: j.updated ?? null });
}

export async function hentOkonomi(kommune, { logg = () => {} } = {}) {
  const idag = new Date().toISOString().slice(0, 10);
  const endringer = (await hentJson(`${KLASS}/131/changes.json?from=2015-01-01&to=${idag}`, {}, 24)).codeChanges ?? [];
  const { koder: alleKoder, brudd } = kodekjede(endringer, kommune.knr);
  const meta = await hentJson(`${API}/12143`, {}, 24);
  const finnes = new Set(meta.variables[0].values), aar = meta.variables.find((v) => v.code === 'Tid').values;
  const koder = alleKoder.filter((k) => finnes.has(k));
  if (!koder.includes(kommune.knr)) throw new Error(`SSB har ingen KOSTRA-tall for kommune ${kommune.knr}`);

  let gruppe = null;
  try {
    const k = (await hentJson(`${KLASS}/131/corresponds.json?targetClassificationId=112&from=${idag}`, {}, 24)).correspondenceItems.find((x) => x.sourceCode === kommune.knr);
    if (k && finnes.has(k.targetCode)) gruppe = { kode: k.targetCode, navn: k.targetName };
  } catch { /* uten KOSTRA-gruppe sammenlignes det bare med landet */ }

  const regioner = [...koder, LANDET, ...(gruppe ? [gruppe.kode] : [])];
  const R = 'KOKkommuneregion0000', A = 'KOKartkap0000';
  // Kommunens egen serie: første kode i kjeden som har tall for året, og ingenting fra før en sammenslåing.
  const serie = (t, valg, region) => aar.map((Tid) => {
    if (region) return t({ ...valg, [R]: region, Tid });
    if (brudd && +Tid < brudd.aar) return null;
    for (const k of koder) { const v = t({ ...valg, [R]: k, Tid }); if (v != null) return v; }
    return null;
  });

  const andel = await tabell('12143', { [R]: regioner, [A]: NOKKELTALL.map((n) => n.kode), ContentsCode: ['KOSbelopbrinv0000'] });
  const nokkeltall = NOKKELTALL.map(({ kode, ...n }) => {
    const valg = { [A]: kode, ContentsCode: 'KOSbelopbrinv0000' };
    return { ...n, kommune: serie(andel, valg), landet: serie(andel, valg, LANDET), gruppe: gruppe ? serie(andel, valg, gruppe.kode) : null };
  });

  const kroner = await tabell('12137', { [R]: regioner, [A]: HOVEDTALL.map((n) => n.kode), ContentsCode: ['KOSbelop0000', 'KOSbelopprinnb0000'] });
  const hovedtall = HOVEDTALL.map(({ kode, ...n }) => ({
    ...n,
    belop: serie(kroner, { [A]: kode, ContentsCode: 'KOSbelop0000' }),
    perInnbygger: serie(kroner, { [A]: kode, ContentsCode: 'KOSbelopprinnb0000' }),
    landetPerInnbygger: serie(kroner, { [A]: kode, ContentsCode: 'KOSbelopprinnb0000' }, LANDET),
  }));

  // Netto driftsutgifter per tjenesteområde, siste år med tall.
  const funksjoner = (await hentJson(`${API}/12362`, {}, 24)).variables.find((v) => v.code === 'KOKfunksjon0000');
  const omraader = funksjoner.values.filter((k) => k.startsWith('FGK'));
  const tj = await tabell('12362', { [R]: regioner, KOKfunksjon0000: omraader, KOKart0000: ['AGD2'], ContentsCode: ['KOSbelop0000', 'KOSbelopinnbygge0000'] });
  const siste = (s) => s.findLastIndex((v) => v != null);
  const tjAar = Math.max(...omraader.map((f) => siste(serie(tj, { KOKfunksjon0000: f, KOKart0000: 'AGD2', ContentsCode: 'KOSbelop0000' }))));
  const tjenester = tjAar < 0 ? null : {
    aar: aar[tjAar],
    rader: omraader.map((f) => {
      const v = (ContentsCode, region) => serie(tj, { KOKfunksjon0000: f, KOKart0000: 'AGD2', ContentsCode }, region)[tjAar];
      return { kode: f, navn: funksjoner.valueTexts[funksjoner.values.indexOf(f)].replace(/, kommune$/, ''), belop: v('KOSbelop0000'), perInnbygger: v('KOSbelopinnbygge0000'),
        landetPerInnbygger: v('KOSbelopinnbygge0000', LANDET), gruppePerInnbygger: gruppe ? v('KOSbelopinnbygge0000', gruppe.kode) : null };
    }).filter((r) => r.belop != null).sort((a, b) => b.belop - a.belop),
  };

  // Ta bare med år der kommunen har tall.
  const harTall = aar.map((_, i) => nokkeltall.some((n) => n.kommune[i] != null) || hovedtall.some((h) => h.belop[i] != null));
  const forste = harTall.indexOf(true), sisteAar = harTall.lastIndexOf(true);
  if (forste < 0) throw new Error(`SSB har ingen regnskapstall for ${kommune.navn}`);
  const klipp = (s) => s?.slice(forste, sisteAar + 1) ?? null;
  for (const n of nokkeltall) Object.assign(n, { kommune: klipp(n.kommune), landet: klipp(n.landet), gruppe: klipp(n.gruppe) });
  for (const h of hovedtall) Object.assign(h, { belop: klipp(h.belop), perInnbygger: klipp(h.perInnbygger), landetPerInnbygger: klipp(h.landetPerInnbygger) });

  logg(`Økonomi (SSB KOSTRA): regnskapstall ${aar[forste]}–${aar[sisteAar]}${gruppe ? `, sammenlignet med ${gruppe.navn}` : ''}${brudd ? `; tall før ${brudd.aar} er utelatt (${brudd.type === 'deling' ? 'deling' : 'sammenslåing'})` : ''}`);
  return {
    kilde: { navn: 'Statistisk sentralbyrå, KOSTRA (kommunekonsern)', oppdatert: andel.oppdatert, tabeller: ['12143', '12137', '12362'] },
    koder, brudd, gruppe, aar: aar.slice(forste, sisteAar + 1), nokkeltall, hovedtall, tjenester,
  };
}
