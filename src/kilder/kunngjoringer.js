// Brønnøysundregistrenes kunngjøringer: daterte endringer i styre, daglig leder og adresse.
// Dette er den åpne kilden til historikk, og den finnes også for selskaper som er slettet.
import { hentTekst } from '../lib/http.js';

const BASE = 'https://w2.brreg.no/kunngjoring';
const ROLLER = { 'styrets leder': 'LEDE', 'nestleder': 'NEST', 'styremedlem': 'MEDL', 'varamedlem': 'VARA', 'daglig leder': 'DAGL', 'innehaver': 'INNH', 'observatør': 'OBS' };
const avkod = (s) => s.replace(/&nbsp;/g, ' ').replace(/&aring;/g, 'å').replace(/&oslash;/g, 'ø').replace(/&aelig;/g, 'æ').replace(/&Aring;/g, 'Å').replace(/&Oslash;/g, 'Ø').replace(/&AElig;/g, 'Æ').replace(/&eacute;/g, 'é').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const isoDato = (s) => s.match(/(\d{2})\.(\d{2})\.(\d{4})/)?.slice(1).reverse().join('-') ?? null;

export function tolkListe(html) {
  const ut = [];
  for (const m of html.matchAll(/(\d\d\.\d\d\.\d{4})[\s\S]{0,400}?hent_en\.jsp\?kid=(\d+)[^>]*>\s*([^<]+)/g)) {
    ut.push({ dato: isoDato(m[1]), kid: m[2], type: avkod(m[3]).trim(), url: `${BASE}/hent_en.jsp?kid=${m[2]}` });
  }
  return ut;
}

/** Tolker én kunngjøring til roller (navn uten adresse) og eventuell forretningsadresse. */
export function tolkKunngjoring(html) {
  const t = avkod(html);
  const fra = t.indexOf('Kunngjøring for:');
  const til = t.indexOf('Vis alle', fra);
  const linjer = (fra < 0 ? '' : t.slice(fra, til < 0 ? undefined : til)).replace(/<[^>]+>/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const roller = [];
  let adresse = null, kode = null, iAdresse = false;
  for (let i = 0; i < linjer.length; i++) {
    const l = linjer[i];
    if (/^Foretaksregisteret|^Enhetsregisteret/.test(l)) break;
    if (l === ':') continue;
    const etikett = l.replace(/:$/, '').toLowerCase();
    if (/^(ny )?forretningsadresse$/.test(etikett)) { iAdresse = true; kode = null; continue; }
    if (iAdresse) { if (!/^\d{4} /.test(l) && !/^(c\/o|v\/)/i.test(l)) adresse = l; if (/^\d{4} /.test(l)) iAdresse = false; continue; }
    if (etikett in ROLLER) { kode = ROLLER[etikett]; continue; }
    if (l.endsWith(':') || /^(Kommune|Organisasjonsform|Styre|Foretaksnavn|Organisasjonsnummer)$/.test(l)) { kode = null; continue; }
    if (kode) roller.push({ rollekode: kode, navn: l.split(',')[0].trim() });
  }
  return { roller, adresse };
}

const ROLLETYPER = /styre|daglig leder|nyregistrering|innehaver|forretningsadresse/i;

/** Henter og sammenstiller historikken for én enhet: rolleperioder og adresser. */
export async function hentHistorikk(orgnr, slettedato = null, takt = 400) {
  const liste = tolkListe(await hentTekst(`${BASE}/hent_nr.jsp?orgnr=${orgnr}`, { koding: 'latin1', takt }, slettedato ? 24 * 365 : 24 * 7) ?? '');
  const hendelser = [];
  for (const k of liste.filter((k) => ROLLETYPER.test(k.type)).slice(0, 40)) {
    const html = await hentTekst(`${k.url}&sokeverdi=${orgnr}&spraak=nb`, { koding: 'latin1', takt }, 24 * 365);
    if (html) hendelser.push({ ...k, ...tolkKunngjoring(html) });
  }
  hendelser.sort((a, b) => a.dato.localeCompare(b.dato));
  return { kunngjoringer: liste, ...perioder(hendelser, slettedato) };
}

/**
 * Gjør daterte øyeblikksbilder om til perioder. En kunngjøring om styret viser hele det nye
 * styret; den som ikke lenger står der, regnes som fratrådt fra den datoen.
 */
export function perioder(hendelser, slutt = null) {
  const aapne = new Map(), ferdige = [], adresser = [];
  const erStyre = (k) => k !== 'DAGL' && k !== 'INNH';
  for (const h of hendelser) {
    if (h.adresse) adresser.push({ fra: h.dato, adresse: h.adresse });
    for (const gruppe of [erStyre, (k) => !erStyre(k)]) {
      const naa = h.roller.filter((r) => gruppe(r.rollekode));
      if (!naa.length) continue;
      const nokler = new Set(naa.map((r) => `${r.rollekode}|${r.navn}`));
      for (const [n, p] of aapne) if (gruppe(p.rollekode) && !nokler.has(n)) { ferdige.push({ ...p, til: h.dato }); aapne.delete(n); }
      for (const r of naa) if (!aapne.has(`${r.rollekode}|${r.navn}`)) aapne.set(`${r.rollekode}|${r.navn}`, { ...r, fra: h.dato, til: null, url: h.url });
    }
  }
  for (const p of aapne.values()) ferdige.push({ ...p, til: slutt });
  return { roller: ferdige.sort((a, b) => a.fra.localeCompare(b.fra)), adresser };
}

/** Selskaper i kommunen som er kunngjort oppløst eller slettet siden år 2000 (org.nr., navn og dato). */
export async function finnSlettedeIKommune(knr) {
  const no = (d) => d.toLocaleDateString('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const ut = new Map();
  // Søket gir høyst 5000 treff, så store kommuner hentes år for år.
  const hentPeriode = async (fra, til, ferskt) => {
    const html = avkod(await hentTekst(`${BASE}/kombisok.jsp?datoFra=${fra}&datoTil=${til}&id_region=0&id_fylke=0&id_kommune=${knr}&id_niva1=3&id_bransje1=0`, { koding: 'latin1', takt: 400 }, ferskt ? 24 * 7 : 24 * 365) ?? '');
    if (/overstiger\s+5000/i.test(html)) return false;
    for (const m of html.matchAll(/<td><p>([^<]+?)\s*<\/p><\/td>\s*<td>[^<]*<\/td>\s*<td nowrap>\s*([\d ]{9,12})[\s\S]{0,700}?<p>(\d\d\.\d\d\.\d{4})<\/p>[\s\S]{0,400}?hent_en\.jsp[^>]*>\s*([^<]+)/g)) {
      const orgnr = m[2].replace(/\D/g, '');
      const e = ut.get(orgnr) ?? { orgnr, navn: m[1].trim(), slettet: null };
      if (/sletting/i.test(m[4]) && (!e.slettet || isoDato(m[3]) > e.slettet)) e.slettet = isoDato(m[3]);
      ut.set(orgnr, e);
    }
    return true;
  };
  const iaar = new Date().getFullYear();
  if (!(await hentPeriode('01.01.2000', no(new Date()), true))) {
    for (let aar = 2000; aar <= iaar; aar++) {
      if (!(await hentPeriode(`01.01.${aar}`, aar === iaar ? no(new Date()) : `31.12.${aar}`, aar === iaar))) throw new Error(`Over 5000 slettinger i ${knr} i ${aar}; søket må deles finere.`);
    }
  }
  return [...ut.values()];
}
