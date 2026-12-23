// KOFA (Klagenemnda for offentlige anskaffelser): avgjorte klagesaker der kommunen er innklaget.
// Overtredelsesgebyr for ulovlig direkte anskaffelse forutsetter at oppdragsgiver har
// handlet forsettlig eller grovt uaktsomt (anskaffelsesloven § 12).
import { hentJson, hentTekst } from '../lib/http.js';
import { normaliser } from '../lib/navn.js';

const BASE = 'https://www.klagenemndssekretariatet.no';

const avkod = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export function tolkSakside(html, url) {
  const start = html.indexOf('<main');
  const hoved = (start >= 0 ? html.slice(start, html.indexOf('</main>', start)) : html)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
  const flat = avkod(hoved.replace(/<[^>]+>/g, '|')).replace(/\s+/g, ' ');
  const felt = (etikett) => {
    const m = flat.match(new RegExp(`\\|\\s*${etikett}:\\s*\\|[\\s|]*([^|]*)`));
    const v = m?.[1].trim();
    return v && !/:$/.test(v) ? v : null;
  };
  const norskDato = (s) => s?.match(/(\d{2})\.(\d{2})\.(\d{4})/)?.slice(1).reverse().join('-') ?? null;
  const pdf = hoved.match(/href="([^"]+\.pdf)"/i)?.[1] ?? null;
  return {
    innklaget: felt('Innklaget'),
    avgjorelse: felt('Avgjørelse'),
    typeSak: felt('Type sak'),
    gjelder: felt('Saken gjelder'),
    status: felt('Status'),
    avsluttet: norskDato(felt('Avsluttet')),
    dokument: pdf,
    url,
  };
}

/** Klassifiserer utfallet. Bare det nemnda faktisk har konkludert med regnes som brudd. */
export function utfall(avgjorelse) {
  const a = (avgjorelse ?? '').toLowerCase();
  if (/gebyr/.test(a) && !/ikke|avvist|henlagt/.test(a)) return 'gebyr';
  if (/brudd/.test(a) && !/ikke brudd/.test(a)) return 'brudd';
  if (/ikke brudd/.test(a)) return 'ikke_brudd';
  if (/avvis|trukket|henlagt/.test(a)) return 'avvist';
  return 'annet';
}

async function hentSakerFor(kommune, { logg = () => {} } = {}) {
  const ut = [];
  for (let side = 1; side <= 20; side++) {
    const url = `${BASE}/wp-json/wp/v2/sak?per_page=100&page=${side}&search=${encodeURIComponent(kommune.navn + ' kommune')}&_fields=id,slug,link,title,content`;
    const liste = await hentJson(url, { tillat404: true }, 24).catch(() => null);
    if (!Array.isArray(liste) || !liste.length) break;
    for (const s of liste) {
      const html = await hentTekst(s.link, { tillat404: true }, 24 * 30);
      if (!html) continue;
      const f = tolkSakside(html, s.link);
      // Bare saker der kommunen selv er innklaget (ikke saker som bare nevner kommunen).
      if (!f.innklaget || !normaliser(f.innklaget).startsWith(normaliser(kommune.navn + ' kommune'))) continue;
      if (f.status && !/avgjort/i.test(f.status)) continue;
      ut.push({
        id: `kofa-${s.slug}`,
        knr: kommune.knr,
        kilde: 'KOFA',
        saksnummer: avkod(s.title?.rendered ?? s.slug),
        sammendrag: avkod((s.content?.rendered ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(),
        utfall: utfall(f.avgjorelse),
        ...f,
      });
    }
    if (liste.length < 100) break;
  }
  logg(`KOFA: ${ut.length} avgjorte saker med ${kommune.navn} kommune som innklaget`);
  return ut;
}

/** Saker der kommunen, eller en kommune den er slått sammen av, er innklaget. */
export async function hentSaker(kommune, valg = {}) {
  const ut = await hentSakerFor(kommune, valg);
  for (const f of kommune.forgjengere ?? []) {
    for (const s of await hentSakerFor({ ...kommune, navn: f.navn }, valg)) if (!ut.some((x) => x.url === s.url)) ut.push({ ...s, tidligereKommune: `${f.navn} kommune` });
  }
  return ut;
}
