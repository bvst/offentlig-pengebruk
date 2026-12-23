// Doffin: kunngjorte kontraktstildelinger der kommunen er oppdragsgiver.
// Merk: Doffin viser bare kunngjorte anskaffelser (over terskelverdi). Mindre kjøp
// og faktiske utbetalinger finnes ikke her.
import { hentJson } from '../lib/http.js';
import { normaliser } from '../lib/navn.js';

const API = 'https://api.doffin.no/webclient/api/v2';
const bareSiffer = (s) => String(s ?? '').replace(/\D/g, '');

/** Går gjennom eForms-treet og samler alle organisasjoner (navn -> org.nr). */
export function organisasjonerIKunngjoring(eform) {
  const funnet = new Map();
  const gaa = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(gaa);
    const barn = node.sections ?? [];
    // Blokkodene er like i norske og engelske kunngjøringer; etikettene er reserve.
    const navn = barn.find((b) => /^block060101$/.test(b.title ?? '') || b.label === 'Offisielt navn')?.value;
    const orgnr = bareSiffer(barn.find((b) => /^block060104$/.test(b.title ?? '') || b.label === 'Organisasjonsnummer')?.value);
    if (navn && orgnr.length === 9) funnet.set(normaliser(navn), orgnr);
    gaa(barn);
  };
  gaa(eform);
  return funnet;
}

export function tolkKunngjoring(detalj, kommune) {
  const orgs = organisasjonerIKunngjoring(detalj.eform);
  const vinnere = [...new Set(detalj.awardedNames ?? [])].map((navn) => {
    const orgnr = orgs.get(normaliser(navn)) ?? null;
    return { navn, orgnr, orgnrKilde: orgnr ? 'kunngjoring' : null };
  });
  const verdi = detalj.core?.estimatedValue;
  return {
    id: detalj.id,
    knr: kommune.knr,
    tittel: detalj.heading,
    dato: detalj.publicationDate ?? detalj.issueDate?.slice(0, 10) ?? null,
    type: detalj.noticeType,
    verdi: verdi?.amount > 1 ? { belop: verdi.amount, valuta: verdi.code ?? 'NOK' } : null,
    fellesinnkjop: (detalj.buyer ?? []).length > 1,
    vinnere,
    url: `https://doffin.no/notices/${detalj.id}`,
  };
}

export async function hentKontrakter(kommune, { fra = '2019-01-01', logg = () => {} } = {}) {
  const ut = [];
  // Kommuner som er slått sammen: forgjengernes kunngjøringer hentes også, og merkes med oppdragsgiveren.
  for (const part of [kommune, ...(kommune.forgjengere ?? [])]) {
    const treff = [];
    for (let side = 1; side <= 10; side++) {
      const body = JSON.stringify({
        numHitsPerPage: 100, page: side, searchString: `${part.navn} kommune`,
        sortBy: 'PUBLICATION_DATE_DESC', facets: { type: { checkedItems: ['RESULT'] } },
      });
      const d = await hentJson(`${API}/search-api/search`, { method: 'POST', body, headers: { 'content-type': 'application/json' } }, 24);
      const hits = d?.hits ?? [];
      treff.push(...hits);
      if (hits.length < 100 || hits.at(-1).publicationDate < fra) break;
    }
    const egne = treff.filter((h) => h.publicationDate >= fra
      && h.type !== 'CANCELLED_OR_MISSING_CONCLUSION_OF_CONTRACT'
      && (h.buyer ?? []).some((b) => bareSiffer(b.organizationId) === part.orgnr));
    logg(`Doffin: ${egne.length} tildelingskunngjøringer fra ${part.navn} kommune siden ${fra}`);
    for (const h of egne) {
      if (ut.some((k) => k.id === h.id)) continue;
      const detalj = await hentJson(`${API}/notices-api/notices/${h.id}`, { tillat404: true }, 24 * 90);
      if (detalj) ut.push({ ...tolkKunngjoring(detalj, kommune), ...(part === kommune ? {} : { oppdragsgiver: `${part.navn} kommune` }) });
    }
  }
  return ut;
}
