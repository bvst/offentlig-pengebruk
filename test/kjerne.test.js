import test from 'node:test';
import assert from 'node:assert/strict';
import { identitet, navnForenlig, normaliser } from '../src/lib/navn.js';
import { lesCsv } from '../src/lib/csv.js';
import { behandleEnhet } from '../src/kilder/brreg.js';
import { organisasjonerIKunngjoring, tolkKunngjoring } from '../src/kilder/doffin.js';
import { tolkSakside, utfall } from '../src/kilder/kofa.js';
import { lagIndikatorer } from '../src/indikatorer.js';
import { validerSak } from '../src/saker.js';

test('navn normaliseres likt uansett tegnsetting og æøå', () => {
  assert.equal(normaliser('  Bjørn-Åge  SÆTHER '), 'bjoern aage saether');
  assert.equal(normaliser('José'), 'jose');
});

test('navn er forenlige når mellomnavn mangler, ikke når de motsier hverandre', () => {
  assert.ok(navnForenlig({ fornavn: 'Nora', etternavn: 'Fiktiv' }, { fornavn: 'Nora Elise', etternavn: 'Fiktiv' }));
  assert.ok(!navnForenlig({ fornavn: 'Nora Marie', etternavn: 'Fiktiv' }, { fornavn: 'Nora Elise', etternavn: 'Fiktiv' }));
  assert.ok(!navnForenlig({ fornavn: 'Elise', etternavn: 'Fiktiv' }, { fornavn: 'Nora Elise', etternavn: 'Fiktiv' }));
  assert.ok(!navnForenlig({ fornavn: 'Nora', etternavn: 'Fiktiv' }, { fornavn: 'Nora', etternavn: 'Fiktivsen' }));
});

test('identitet krever samme fødselsår; uten fødselsår er treffet svakt', () => {
  const reg = { fornavn: 'Ola', etternavn: 'Testmann', fodselsdato: '1968-05-04' };
  assert.equal(identitet({ fornavn: 'Ola', etternavn: 'Testmann', fodselsaar: '1968' }, reg), 'sterk');
  assert.equal(identitet({ fornavn: 'Ola', etternavn: 'Testmann', fodselsaar: '1970' }, reg), null);
  assert.equal(identitet({ fornavn: 'Ola', etternavn: 'Testmann', fodselsaar: '' }, reg), 'svak');
});

test('CSV: semikolon, anførselstegn og BOM', () => {
  const r = lesCsv('\uFEFFfornavn;etternavn;verv\r\nKari;Eksempel;"Leder; teknisk ""utvalg"""\n\n');
  assert.deepEqual(r, [{ fornavn: 'Kari', etternavn: 'Eksempel', verv: 'Leder; teknisk "utvalg"' }]);
});

test('roller: avregistrerte roller og feil fødselsår tas ikke med', () => {
  const p = [{ id: 'a', fornavn: 'Ola', etternavn: 'Testmann', fodselsaar: '1968' }];
  const treff = new Map([['a', []]]);
  const rolle = (dato, avregistrert, kode) => ({ avregistrert, person: { erDoed: false, fodselsdato: dato, navn: { fornavn: 'Ola', etternavn: 'Testmann' } }, type: { kode, beskrivelse: kode } });
  behandleEnhet({ organisasjonsnummer: '000000101', rollegrupper: [{ sistEndret: '2021-01-01', type: { kode: 'STYR' }, roller: [rolle('1968-05-04', false, 'LEDE'), rolle('1968-05-04', true, 'MEDL'), rolle('1990-01-01', false, 'VARA')] }] }, p, treff);
  assert.deepEqual(treff.get('a').map((r) => r.rollekode), ['LEDE']);
});

const eform = [{ label: 'Organisasjoner', sections: [
  { label: 'Organisasjon', sections: [{ label: 'Offisielt navn', value: 'Eksempelvik kommune' }, { label: 'Organisasjonsnummer', value: '000 000 000' }] },
  { value: 'ORG-0002', sections: [{ title: 'block060101', label: 'Official name', value: 'Bygg AS' }, { title: 'block060104', label: 'Registration number', value: '000000101' }] }] }];

test('Doffin: vinnere kobles til org.nr. fra kunngjøringen', () => {
  assert.equal(organisasjonerIKunngjoring(eform).get('bygg as'), '000000101');
  const k = tolkKunngjoring({ id: 'x-1', heading: 'Skole', publicationDate: '2025-01-01', noticeType: 'RESULT', buyer: [{}], awardedNames: ['BYGG AS', 'Ukjent AS'], eform, core: { estimatedValue: { amount: 1, code: 'NOK' } } }, { knr: '9999' });
  assert.deepEqual(k.vinnere, [{ navn: 'BYGG AS', orgnr: '000000101', orgnrKilde: 'kunngjoring' }, { navn: 'Ukjent AS', orgnr: null, orgnrKilde: null }]);
  assert.equal(k.verdi, null, 'plassholderverdien 1 kr vises ikke som beløp');
});

test('KOFA: sakside tolkes, og utfall klassifiseres forsiktig', () => {
  const html = '<main><h1>2020/1</h1><div><strong>Innklaget:</strong></div><div>Eksempelvik kommune</div><div>Avgjørelse:</div><div>Vedtak om overtredelsesgebyr</div><div>Type sak:</div><div>Gebyrsak</div><div>Saken gjelder:</div><div>Ulovlig direkte anskaffelse</div><div>Avsluttet:</div><div>27.11.2020</div><div>Status:</div><div>Avgjort</div><a href="https://x.no/v.pdf">v</a></main>';
  const f = tolkSakside(html, 'https://x.no/sak/1');
  assert.equal(f.innklaget, 'Eksempelvik kommune');
  assert.equal(f.avsluttet, '2020-11-27');
  assert.equal(f.dokument, 'https://x.no/v.pdf');
  assert.equal(utfall(f.avgjorelse), 'gebyr');
  assert.equal(utfall('Brudd på regelverket'), 'brudd');
  assert.equal(utfall('Ikke brudd på regelverket'), 'ikke_brudd');
  assert.equal(utfall('Avvist'), 'avvist');
  assert.equal(utfall('Ikke grunnlag for gebyr'), 'annet');
});

test('indikator: rolle hos leverandør, gradert etter rolle og identitet', () => {
  const kontrakter = [{ id: 'k1', knr: '9999', vinnere: [{ navn: 'Bygg AS', orgnr: '1' }, { navn: 'Vask AS', orgnr: '2' }, { navn: 'Bil AS', orgnr: '3' }] }];
  const fv = (id, orgnr, rollekode, identitet, knr = '9999') => ({ id, knr, navn: id, roller: [{ orgnr, rolle: 'Rolle', rollekode, identitet }] });
  const ind = lagIndikatorer({ kontrakter, selskaper: {}, folkevalgte: [fv('c', '3', 'LEDE', 'svak'), fv('b', '2', 'VARA', 'sterk'), fv('a', '1', 'LEDE', 'sterk'), fv('d', '9', 'LEDE', 'sterk'), fv('e', '1', 'LEDE', 'sterk', '1111')] });
  assert.deepEqual(ind.map((i) => [i.personId, i.alvor]), [['a', 'hoy'], ['b', 'middels'], ['c', 'uavklart']]);
});

test('saker uten kilde eller med ukjent status avvises', () => {
  const ok = { knr: '9999', tittel: 'T', kategori: 'inhabilitet', status: 'lovlighetskontroll', dato: '2025-06-17', sammendrag: 'Et sammendrag som er langt nok.', kilder: [{ tittel: 'K', url: 'https://example.org/a' }] };
  assert.ok(validerSak(ok));
  assert.throws(() => validerSak({ ...ok, kilder: [] }), /kilde/);
  assert.throws(() => validerSak({ ...ok, status: 'rykte' }), /status/);
  assert.throws(() => validerSak({ ...ok, kilder: [{ tittel: 'K', url: 'javascript:alert(1)' }] }), /https/);
});

import { perioder, tolkKunngjoring as tolkBrregKunngjoring } from '../src/kilder/kunngjoringer.js';
import { lagSelskapsindikatorer, personerISelskap } from '../src/selskaper.js';

test('kunngjøring: roller og adresse tolkes, adresser på personer tas ikke med', () => {
  const html = 'x Kunngj&oslash;ring for:<p>Organisasjonsform:</p><p>Aksjeselskap</p><p>Ny forretningsadresse</p><p>:</p><p>Eksempelveien 1</p><p>9999 EKSEMPELVIK</p><p>Styre</p><p>:</p><p>Styrets leder:</p><p>Kari Eksempel, Gata 2, 9999 EKSEMPELVIK</p><p>Styremedlem:</p><p>Ola Testmann</p><p>Daglig leder:</p><p>Per Testmann</p><p>Foretaksregisteret 01.02.2020</p><a>Vis alle</a>';
  const t = tolkBrregKunngjoring(html);
  assert.equal(t.adresse, 'Eksempelveien 1');
  assert.deepEqual(t.roller, [{ rollekode: 'LEDE', navn: 'Kari Eksempel' }, { rollekode: 'MEDL', navn: 'Ola Testmann' }, { rollekode: 'DAGL', navn: 'Per Testmann' }]);
});

test('perioder: den som mangler i neste styrekunngjøring, regnes som fratrådt', () => {
  const p = perioder([
    { dato: '2010-01-01', roller: [{ rollekode: 'DAGL', navn: 'A' }], url: 'u1' },
    { dato: '2011-01-01', roller: [{ rollekode: 'LEDE', navn: 'B' }, { rollekode: 'MEDL', navn: 'C' }], url: 'u2' },
    { dato: '2015-01-01', roller: [{ rollekode: 'LEDE', navn: 'B' }], url: 'u3' },
  ], '2020-01-01').roller.map((r) => [r.navn, r.fra, r.til]).sort();
  assert.deepEqual(p, [['A', '2010-01-01', '2020-01-01'], ['B', '2011-01-01', '2020-01-01'], ['C', '2011-01-01', '2015-01-01']]);
});

test('selskapsindikatorer: eget foretak på samme adresse, felles etternavn, og datering', () => {
  const sel = { orgnr: '000000301', knr: '9999', navn: 'Eksempelvik Vann AS', adresse: null, naaRoller: [], historikk: { adresser: [{ fra: '2005-01-01', adresse: 'Eksempelveien 1' }], roller: [
    { rollekode: 'DAGL', navn: 'Per Testmann', fra: '2001-06-01', til: null }, { rollekode: 'MEDL', navn: 'Ola Testmann', fra: '2011-01-01', til: '2020-01-01' },
    { rollekode: 'MEDL', navn: 'Kari Eksempel', fra: '2011-01-01', til: '2014-01-01' }, { rollekode: 'VARA', navn: 'Nora Fiktiv', fra: '2011-01-01', til: null }] } };
  sel.personer = personerISelskap(sel);
  const rolle = (navn, orgnr, rollekode, sistEndret) => { sel.personer.find((p) => p.navn === navn).andreRoller = [{ orgnr, rolle: 'Innehaver', rollekode, sistEndret, identitet: 'svak' }]; };
  rolle('Per Testmann', '1', 'INNH', '2003-01-01');   // samme adresse
  rolle('Ola Testmann', '2', 'INNH', '2000-01-01');   // byggebransje
  rolle('Kari Eksempel', '3', 'INNH', '2016-01-01');  // registrert etter at hun gikk ut av styret
  rolle('Nora Fiktiv', '2', 'INNH', '2000-01-01');    // bare varamedlem
  sel.personer.find((p) => p.navn === 'Per Testmann').andreRoller.push({ orgnr: '4', rolle: 'Styrets leder', rollekode: 'LEDE', sistEndret: '2002-01-01', identitet: 'svak' }); // konsernselskap, ikke eget
  const selskaper = { 1: { navn: 'Service', orgformKode: 'ENK', naeringskode: '96.0', adresse: 'EKSEMPELVEIEN 1' }, 2: { navn: 'Testmann Bygg AS', orgformKode: 'AS', naeringskode: '41.200', adresse: 'X' }, 4: { navn: 'Eksempelvik Vann Datter AS', orgformKode: 'AS', naeringskode: '41.200', adresse: 'Eksempelveien 1' }, 3: { navn: 'Graving', orgformKode: 'ENK', naeringskode: '43.1', adresse: 'Y' } };
  const ind = lagSelskapsindikatorer({ kommunaleSelskaper: [sel], selskaper });
  assert.deepEqual(ind.map((i) => [i.type, i.alvor, i.synligFra]), [['EGET_FORETAK', 'hoy', '2003-01-01'], ['EGET_FORETAK', 'middels', '2011-01-01'], ['FELLES_ETTERNAVN', 'uavklart', '2011-01-01']]);
});

import { writeFile, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { eierIdentitet, finnEierskap, tolkHode } from '../src/kilder/aksjonaerer.js';

test('aksjonærfil: kolonner kjennes igjen med og uten overskrifter', () => {
  const h = tolkHode('Orgnr;Selskap;Aksjeklasse;Navn aksjonær;Fødselsår/orgnr;Postnr/sted;Antall aksjer;Antall aksjer selskap');
  assert.deepEqual([h.skille, h.harHode, h.k.navn, h.k.fodt, h.k.antall, h.k.total], [';', true, 3, 4, 6, 7]);
  const u = tolkHode('000000501;Bygg AS;Ordinære aksjer;TESTMANN OLA;1968;9999 EKSEMPELVIK;NO;50;100');
  assert.deepEqual([u.harHode, u.k.antall, u.k.total], [false, 7, 8]);
  assert.throws(() => tolkHode('a;b;c'), /Kjenner ikke igjen/);
});

test('aksjeeier: navn i vilkårlig rekkefølge, fødselsår må stemme', () => {
  const p = { fornavn: 'Ola', etternavn: 'Testmann', fodselsaar: '1968' };
  assert.equal(eierIdentitet(p, 'TESTMANN OLA', '1968'), 'sterk');
  assert.equal(eierIdentitet(p, 'OLA PETTER TESTMANN', '1968'), 'sterk');
  assert.equal(eierIdentitet(p, 'TESTMANN OLA', '1970'), null);
  assert.equal(eierIdentitet(p, 'TESTMANN KARI', '1968'), null);
  assert.equal(eierIdentitet({ fornavn: 'Ola Petter', etternavn: 'Testmann', fodselsaar: '1968' }, 'OLA JOHAN TESTMANN', '1968'), null);
  assert.equal(eierIdentitet({ fornavn: 'Ola', etternavn: 'Testmann' }, 'TESTMANN OLA', '1968'), 'svak');
});

test('eierskap: direkte og gjennom holdingselskap, over flere år', async () => {
  const dir = await mkdtemp(nodePath.join(os.tmpdir(), 'aksj-'));
  const hode = 'Orgnr;Selskap;Aksjeklasse;Navn aksjonær;Fødselsår/orgnr;Postnr/sted;Antall aksjer;Antall aksjer selskap\n';
  await writeFile(nodePath.join(dir, 'a-2015.csv'), hode + '000000601;Testmann Holding AS;A;TESTMANN OLA;1968;9999 X;50;100\n000000602;Handel AS;A;TESTMANN HOLDING AS;000000601;9999 X;40;100\n');
  await writeFile(nodePath.join(dir, 'a-2016.csv'), hode + '000000601;Testmann Holding AS;A;TESTMANN OLA;1968;9999 X;50;100\n000000601;Testmann Holding AS;B;TESTMANN OLA;1968;9999 X;10;100\n000000602;Handel AS;A;TESTMANN HOLDING AS;000000601;9999 X;40;100\n000000603;Vann AS;A;EKSEMPELVIK KOMMUNE;000000000;9999 X;51;100\n000000602;Handel AS;A;TESTMANN OLA;1990;9999 X;60;100\n');
  const filer = [{ fil: nodePath.join(dir, 'a-2015.csv'), aar: 2015 }, { fil: nodePath.join(dir, 'a-2016.csv'), aar: 2016 }];
  const e = await finnEierskap(filer, { personer: [{ id: 'p', fornavn: 'Ola', etternavn: 'Testmann', fodselsaar: '1968' }], kommuneOrgnr: '000000000' });
  const mine = e.personer.get('p').map((x) => [x.orgnr, Math.round(x.andel * 100), x.fraAar, x.tilAar, x.via?.orgnr ?? null]);
  assert.deepEqual(mine, [['000000601', 60, 2015, 2016, null], ['000000602', 24, 2015, 2016, '000000601']]);
  assert.deepEqual(e.kommunens, [{ orgnr: '000000603', selskap: 'Vann AS', andel: 0.51, fraAar: 2016, tilAar: 2016 }]);
});

test('mulig nærstående: alltid uavklart, bare ledende rolle hos leverandør, uten navn på den nærstående', () => {
  const p = { id: 'p', knr: '9999', navn: 'Ola Testmann', verv: 'Kommunestyremedlem', roller: [], naerstaaende: [{ fellesOrgnr: '000000701', roller: [
    { orgnr: '000000702', rolle: 'Daglig leder', rollekode: 'DAGL', identitet: 'sterk' },
    { orgnr: '000000703', rolle: 'Revisor', rollekode: 'REVI', identitet: 'sterk' }] }] };
  const kontrakter = [{ id: 'k1', knr: '9999', vinnere: [{ orgnr: '000000702' }] }, { id: 'k2', knr: '9999', vinnere: [{ orgnr: '000000703' }] }];
  const ind = lagIndikatorer({ folkevalgte: [p], kontrakter, selskaper: { '000000701': { navn: 'Testmann Holding AS' }, '000000702': { navn: 'Bygg AS' } } });
  assert.equal(ind.length, 1);
  assert.deepEqual([ind[0].type, ind[0].alvor, ind[0].orgnr], ['MULIG_NAERSTAAENDE', 'uavklart', '000000702']);
  assert.match(ind[0].forklaring, /Testmann Holding AS/);
  assert.match(ind[0].forklaring, /ikke bekreftet/);
});

import { analyser, delISaker } from '../src/protokoller.js';
import { lagProtokollindikatorer } from '../src/indikatorer.js';

const PROTOKOLL = `Møteprotokoll
Følgende medlemmer møtte:
Ola Testmann        Medlem   Ap
Kari Eksempel       Medlem   H

PS 1/26      Godkjenning av innkalling
PS 2/26      Tilskudd til Eksempelvik Bygg og Anlegg AS
PS 3/26      Reguleringsplan for Nordlia

PS 1/26 Godkjenning av innkalling
Ordfører forutsatte at alle har vurdert egen habilitet.
Vedtak: Godkjent. Rehabilitering av skolen ble nevnt.

PS 2/26 Tilskudd til Eksempelvik Bygg og Anlegg AS
Saken gjelder tilskudd på 2/3 av kostnaden.
Vedtak: Eksempelvik Bygg og Anlegg AS gis tilskudd.

PS 3/26 Reguleringsplan for Nordlia
Kari Eksempel, H, ba om å få sin habilitet vurdert da hun er grunneier i området.
Eksempel fratrådte møte. Kari Eksempel, H, ble erklært innhabil jfr. fvl. § 6 andre ledd.
Vedtak: Planen vedtas.
`;

test('møteprotokoll: saker, habilitetsvurderinger og sak om virksomhet uten vurdering', () => {
  const { saker, innledning } = delISaker(PROTOKOLL);
  assert.deepEqual(saker.map((s) => s.nr), ['1/26', '2/26', '3/26']);
  assert.match(innledning, /Ola Testmann/);
  assert.match(saker[1].tekst, /2\/3 av kostnaden/); // en brøk er ikke en saksoverskrift
  const folkevalgte = [
    { id: 'ola', knr: '9999', navn: 'Ola Testmann', fornavn: 'Ola', etternavn: 'Testmann', roller: [{ orgnr: '000000801', rolle: 'Styremedlem', rollekode: 'MEDL', identitet: 'sterk' }] },
    { id: 'kari', knr: '9999', navn: 'Kari Eksempel', fornavn: 'Kari', etternavn: 'Eksempel', roller: [] },
    { id: 'per', knr: '9999', navn: 'Per Borte', fornavn: 'Per', etternavn: 'Borte', roller: [{ orgnr: '000000801', rolle: 'Daglig leder', rollekode: 'DAGL', identitet: 'sterk' }] },
  ];
  const selskaper = { '000000801': { navn: 'EKSEMPELVIK BYGG OG ANLEGG AS' } };
  const r = analyser({ protokoller: [{ id: 'm1', utvalg: 'Kommunestyret', dato: '2026-03-01', url: 'https://eksempel.invalid/p.pdf', tekst: PROTOKOLL }], folkevalgte, selskaper });
  // Standardsetningen i sak 1 og ordet «rehabilitering» teller ikke.
  assert.deepEqual(r.vurderinger.map((v) => [v.sak, v.utfall, v.personer]), [['3/26', 'inhabil', [{ id: 'kari', utfall: 'inhabil' }]]]);
  assert.deepEqual(r.sakstreff.map((t) => [t.personId, t.sak, t.tilStede, t.habilitet, t.iTittel]), [['ola', '2/26', true, null, true], ['per', '2/26', false, null, true]]);
  assert.ok(r.sakstreff.every((t) => t.gjelderVirksomheten));
  const ind = lagProtokollindikatorer({ folkevalgte, sakstreff: r.sakstreff });
  assert.equal(ind.length, 1); // bare den som møtte
  assert.deepEqual([ind[0].type, ind[0].alvor, ind[0].personId], ['SAK_UTEN_HABILITETSVURDERING', 'middels', 'ola']);
});

import { kobleProtokoller } from '../src/indikatorer.js';

test('leverandørindikator kobles til møteprotokollene: navnet fra kunngjøringen, frammøte, andres inhabilitet og avstand til kontrakten', () => {
  const tekst = `Møteprotokoll
Følgende medlemmer møtte:
Kari Eksempel       Medlem   H

PS 4/26 Samarbeidsavtale om næringsarbeid
Kari Eksempel, H, ba om å få sin habilitet vurdert da hun er ansatt i Eksempelvik Næringsutvikling.
Ordfører Ola Testmann fremmet forslag om at Kari Eksempel er inhabil. Kari Eksempel, H, ble erklært inhabil jfr. fvl. § 6.
Vedtak: Avtalen med Eksempelvik Næringsutvikling godkjennes.

PS 5/26 Budsjett
Det ble vist til et innspill fra Eksempelvik Næringsutvikling.
Vedtak: Budsjettet vedtas.
`;
  const folkevalgte = [
    // Varamedlem er ikke en rolle som alene gir inhabilitet, men selskapet er leverandør og skal likevel søkes opp.
    { id: 'ola', knr: '9999', navn: 'Ola Testmann', fornavn: 'Ola', etternavn: 'Testmann', roller: [{ orgnr: '000000802', rolle: 'Varamedlem', rollekode: 'VARA', identitet: 'sterk' }] },
    { id: 'kari', knr: '9999', navn: 'Kari Eksempel', fornavn: 'Kari', etternavn: 'Eksempel', roller: [] },
  ];
  const selskaper = { '000000802': { navn: 'EKSEMPELVIK UTVIKLING AS' } };
  const kontrakter = [{ id: 'k1', knr: '9999', dato: '2026-03-06', vinnere: [{ navn: 'Eksempelvik Næringsutvikling', orgnr: '000000802', orgnrKilde: 'kunngjoring' }] }];
  const protokoller = [{ id: 'm1', utvalg: 'Kommunestyret', dato: '2026-03-01', url: 'https://eksempel.invalid/p.pdf', tekst }];
  // Uten kontraktene finnes ingenting: registernavnet står ikke i protokollen, og rollen er ikke ledende.
  assert.equal(analyser({ protokoller, folkevalgte, selskaper }).sakstreff.length, 0);
  const r = analyser({ protokoller, folkevalgte, selskaper, kontrakter });
  assert.deepEqual(r.sakstreff.map((t) => [t.personId, t.sak, t.tilStede, t.gjelderVirksomheten, t.tilknytning]), [['ola', '4/26', false, true, 'annen'], ['ola', '5/26', false, false, 'annen']]);
  assert.equal(lagProtokollindikatorer({ folkevalgte, sakstreff: r.sakstreff }).length, 0);
  // Den som fremmer forslaget om inhabilitet, er ikke selv vurdert.
  assert.deepEqual(r.vurderinger[0].personer, [{ id: 'kari', utfall: 'inhabil' }]);
  const data = { folkevalgte, selskaper, kontrakter, kommuner: [{ knr: '9999', protokoller: { antall: 1, fra: '2026-01-01' } }],
    sakstreff: r.sakstreff.map((t) => ({ ...t, knr: '9999' })), habilitetsvurderinger: r.vurderinger.map((v) => ({ ...v, knr: '9999' })),
    indikatorer: [{ id: 'i1', knr: '9999', type: 'ROLLE_HOS_LEVERANDOR', personId: 'ola', orgnr: '000000802', kontraktIder: ['k1'] }, { id: 'i2', knr: '9999', type: 'EGET_FORETAK', orgnr: '000000802', kontraktIder: [] }] };
  kobleProtokoller(data);
  const f = data.indikatorer[0].protokoll;
  assert.equal(data.indikatorer[1].protokoll, undefined); // bare leverandørindikatorer
  assert.deepEqual(f.saker.map((s) => [s.sak, s.relevant, s.motte, s.dagerFraKontrakt]), [['4/26', true, false, -5], ['5/26', false, false, undefined]]);
  assert.match(f.saker[0].vurdering.tekst, /Kari Eksempel, H, ble erklært inhabil/);
  assert.match(f.oppsummering, /nevnt i 2 saker.*1 gjelder trolig virksomheten.*Ola Testmann står ikke som møtt i saken.*I saken er habiliteten til andre folkevalgte protokollert/);
  // Kommuner der protokollene ikke er lest, får ikke feltet.
  data.kommuner[0].protokoller.antall = 0; kobleProtokoller(data);
  assert.equal(data.indikatorer[0].protokoll, undefined);
});

import { kodekjede, tolkJsonStat } from '../src/kilder/ssb.js';

test('SSB: kommunenummer følges bakover gjennom omnummerering, men ikke gjennom sammenslåing', () => {
  const e = (oldCode, newCode, changeOccurred, oldName = 'x') => ({ oldCode, newCode, changeOccurred, oldName });
  const endringer = [e('0621', '3045', '2020-01-01'), e('3045', '3332', '2024-01-01'),
    e('0226', '3030', '2020-01-01', 'Sørum'), e('0227', '3030', '2020-01-01', 'Fet'), e('3030', '3205', '2024-01-01'),
    e('5001', '5001', '2023-01-01'), e('1601', '5001', '2018-01-01'),
    e('1507', '1508', '2024-01-01'), e('1507', '1580', '2024-01-01')];
  assert.deepEqual(kodekjede(endringer, '3332'), { koder: ['3332', '3045', '0621'], brudd: null });
  const l = kodekjede(endringer, '3205');
  assert.deepEqual(l.koder, ['3205', '3030']);
  assert.deepEqual([l.brudd.aar, l.brudd.type, l.brudd.av], [2020, 'sammenslaaing', ['Sørum', 'Fet']]);
  assert.deepEqual(kodekjede(endringer, '5001').koder, ['5001', '1601'], 'ren navneendring hoppes over');
  assert.equal(kodekjede(endringer, '1508').brudd.type, 'deling');
});

test('SSB: JSON-stat leses etter dimensjonenes indeks, ikke rekkefølgen på nøklene', () => {
  const v = tolkJsonStat({ id: ['R', 'Tid'], size: [2, 2], value: [1, 2, 3, null],
    dimension: { R: { category: { index: { b: 1, a: 0 }, label: { a: 'A', b: 'B' } } }, Tid: { category: { index: { 2024: 0, 2025: 1 } } } } });
  assert.equal(v({ R: 'a', Tid: '2025' }), 2);
  assert.equal(v({ R: 'b', Tid: '2024' }), 3);
  assert.equal(v({ R: 'b', Tid: '2025' }), null);
  assert.equal(v({ R: 'finnes-ikke', Tid: '2025' }), null);
  assert.deepEqual(v.koder('R'), ['a', 'b']);
});

import { robekStatus } from '../src/bygg.js';

test('ROBEK: status følger den innsendte listen, og uten liste vises ingenting', () => {
  const liste = { oppdatert: '2026-10-09', kilde: 'https://x', kommuner: [{ knr: '3334', navn: 'Flesberg', hjemmel: ['a', 'c'] }] };
  assert.deepEqual(robekStatus(liste, '3334'), { oppdatert: '2026-10-09', kilde: 'https://x', registrert: true, hjemmel: ['a', 'c'] });
  assert.equal(robekStatus(liste, '3332').registrert, false);
  assert.equal(robekStatus(null, '3332'), null);
});

import { lovoppfyllelse } from '../src/bygg.js';

test('lovoppfyllelse: finnes på tidligere kommunenummer, med plassering og median', () => {
  const k = (total, a) => ({ total, forventet: 0.8, sektorer: { A: { indeks: a, dekning: 1, verdier: [a, null] } } });
  const liste = { aar: 2020, kilde: {}, sektorer: [{ id: 'A', navn: 'Arkiv', indikatorer: [{ navn: 'x', kilde: 'y' }, { navn: 'z', kilde: 'y' }] }], kommuner: { '3045': k(0.7, 0.5), '0301': k(0.9, 1), '1101': k(0.8, 0) } };
  const l = lovoppfyllelse(liste, ['3332', '3045', '0621']);
  assert.deepEqual([l.total, l.rang, l.antall, l.median], [0.7, 3, 3, 0.8]);
  assert.deepEqual([l.sektorer[0].indeks, l.sektorer[0].median, l.sektorer[0].indikatorer[1].verdi], [0.5, 0.5, null]);
  assert.equal(lovoppfyllelse(liste, ['9999']), null);
});

test('møteprotokoll: en forening med samme navn som en valgliste gir ikke sakstreff', () => {
  const tekst = PROTOKOLL.replaceAll('Eksempelvik Bygg og Anlegg AS', 'Sammen for Eksempelvik');
  const selskaper = { '000000802': { navn: 'SAMMEN FOR EKSEMPELVIK', naeringskode: '94.992' } };
  const ola = { id: 'ola', knr: '9999', navn: 'Ola Testmann', fornavn: 'Ola', etternavn: 'Testmann', roller: [{ orgnr: '000000802', rolle: 'Styrets leder', rollekode: 'LEDE', identitet: 'sterk' }] };
  const protokoller = [{ id: 'm1', utvalg: 'Kommunestyret', dato: '2026-03-01', url: 'https://eksempel.invalid/p.pdf', tekst }];
  assert.equal(analyser({ protokoller, folkevalgte: [{ ...ola, parti: 'Høyre' }], selskaper }).sakstreff.length, 1);
  assert.equal(analyser({ protokoller, folkevalgte: [{ ...ola, parti: 'Sammen for Eksempelvik' }], selskaper }).sakstreff.length, 0);
});
