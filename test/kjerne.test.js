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
