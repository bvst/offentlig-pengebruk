// Leser møteprotokoller: hvem som møtte, hvilke habilitetsvurderinger som er protokollert, og
// saker som nevner en virksomhet der en folkevalgt har en rolle som gjør vedkommende inhabil.
import { normaliser } from './lib/navn.js';

const OVERSKRIFT = /^\s*(?:(?:PS|RS|FO|DS|OS|BS)\s+)?(\d{1,3})\/(\d{2,3})\b[ \t]*(.*)$/;
const HABIL = /\b(inn?habil\w*|habilitet\w*|habil)\b/i;
const STANDARD = /forutsatte at alle har vurdert|vurdert egen habilitet|eventuell inhabilitet meldes|habilitetsreglene|spørsmål om habilitet meldes/i;
const PARTROLLER = new Set(['INNH', 'DAGL', 'LEDE', 'NEST', 'MEDL']);

/**
 * Deler protokollen i innledning (frammøte m.m.) og saker. En sak står gjerne to ganger: i saklisten og i
 * behandlingen. Bare den lengste blokken brukes, fordi titlene i saklisten brytes over linjer og kan havne på nabosaken.
 */
export function delISaker(tekst) {
  const linjer = tekst.split('\n'), saker = new Map();
  let innledning = [], naa = null;
  for (const l of linjer) {
    const m = l.match(OVERSKRIFT);
    // En overskrift har saksnummer med årstall som passer (to sifre) og er ikke en brøk midt i en setning.
    if (m && (/^\s*(PS|RS|FO|DS|OS|BS)\s/.test(l) || /^\s*\d{1,3}\/\d{2}\s+(\S|$)/.test(l)) && !/^[a-zæøå]/.test(m[3])) {
      const nr = /^\s*(PS|RS|FO|DS|OS|BS)\s/.test(l) ? `${m[1]}/${m[2]}` : `${m[1]}/${m[2]}`;
      if (!saker.has(nr)) saker.set(nr, { nr, tittel: '', blokker: [] });
      naa = saker.get(nr);
      naa.blokker.push(naa.linjer = []);
      const t = m[3].replace(/\s{2,}.*$/, '').replace(/^\d{2,4}\/\d+(-\d+)?\s*/, '').trim();
      if (t.length > naa.tittel.length && !/^\d+$/.test(t)) naa.tittel = t;
      continue;
    }
    (naa ? naa.linjer : innledning).push(l);
  }
  return { innledning: innledning.join('\n'), saker: [...saker.values()].map((s) => ({ nr: s.nr, tittel: s.tittel, tekst: s.blokker.reduce((a, b) => (b.join('\n').length > a.length ? b.join('\n') : a), '') })) };
}

const setninger = (t) => t.replace(/[ \t]+/g, ' ').replace(/\n(?!\n)/g, ' ').split(/(?<=[.!?])\s+(?=[A-ZÆØÅ"«])|\n{2,}/).map((s) => s.trim()).filter(Boolean);

function nevnt(tekstNorm, p, etternavnUnikt) {
  const e = normaliser(p.etternavn), f = normaliser(p.fornavn).split(' ')[0];
  const har = (ord) => new RegExp(`(^| )${ord}( |$)`).test(tekstNorm);
  if (!har(e.split(' ').at(-1))) return false;
  return har(f) || etternavnUnikt.has(e.split(' ').at(-1));
}

const utfallAv = (t) => (/(erklært|vedtok[^.]*\bvar|kjent|funnet|ansett som|meldte seg|var)\s+(?:enstemmig\s+)?inn?habil|fratrådte|inn?habil (?:jf|med hjemmel|etter)/i.test(t) && !/ikke\s+(?:var\s+|er\s+|ble\s+erklært\s+)?inn?habil/i.test(t) ? 'inhabil'
  : /(erklært|kjent|funnet|ansett som|var|er)\s+(?:enstemmig\s+)?habil\b|ikke\s+(?:var\s+|er\s+|ble\s+erklært\s+)?inn?habil/i.test(t) ? 'habil' : 'vurdert');

const firmanavn = (n) => normaliser(n).replace(/ (as|asa|sa|ans|da|ba|ks|if|kf|iks)$/, '');

/**
 * @param protokoller [{ id, utvalg, dato, url, side, tekst }]
 * @param folkevalgte nåværende folkevalgte med roller
 * @param selskaper   oppslag orgnr -> { navn, slettedato }
 */
// Ord som tyder på at virksomheten er part i saken eller at saken gjelder virksomheten direkte.
const PARTSORD = /søknad|søker|tiltakshaver|forslagsstiller|klage|avtale|tilskudd|garanti|\blån\b|kjøp|salg|leie|vedtekt|eierskap|eiermelding|generalforsamling|fusjon|kapital|aksje|utbytte|dispensasjon|reguleringsplan|anbud|kontrakt|oppdrag|festeavtale|selvkost/i;

/**
 * @param alias valgfritt: { orgnr: ['EVAS', …] } – kortnavn som brukes i protokollene (skilles på store og små bokstaver)
 */
export function analyser({ protokoller, folkevalgte, selskaper, alias = {} }) {
  const telling = new Map();
  for (const p of folkevalgte) { const e = normaliser(p.etternavn).split(' ').at(-1); telling.set(e, (telling.get(e) ?? 0) + 1); }
  const unike = new Set([...telling].filter(([, n]) => n === 1).map(([e]) => e));
  // Virksomheter der rollen alene gjør den folkevalgte inhabil. Korte og allmenne navn utelates for å unngå falske treff.
  const roller = [];
  for (const p of folkevalgte) for (const r of p.roller ?? []) {
    const s = selskaper[r.orgnr];
    if (r.identitet !== 'sterk' || !PARTROLLER.has(r.rollekode) || !s?.navn || s.slettedato || s.slettet) continue;
    const navn = firmanavn(s.navn);
    // Partilag står som underskrift på forslag og interpellasjoner, og personnavn som foretaksnavn gir falske treff.
    if (navn.length < 9 || navn.split(' ').length < 2 || navn.includes(normaliser(p.etternavn)) || /parti|bygdeliste|hoeyre$|venstre$|senterungdom| (frp|sv|ap|krf|mdg|sp|h|v|r)$/.test(navn) || String(s.naeringskode ?? '').startsWith('94.92')) continue;
    roller.push({ p, r, navn, visningsnavn: s.navn });
  }
  const vurderinger = [], sakstreff = [];
  for (const prot of protokoller) {
    const { innledning, saker } = delISaker(prot.tekst);
    const innNorm = normaliser(innledning);
    const tilStede = new Set(folkevalgte.filter((p) => nevnt(innNorm, p, new Set())).map((p) => p.id));
    const felles = { protokollId: prot.id, utvalg: prot.utvalg, dato: prot.dato, url: prot.url, side: prot.side ?? null };
    // Én oppføring per sak: alle setninger om habilitet, og utfallet for hver folkevalgt som er nevnt i dem.
    const perSak = new Map();
    const registrer = (sak, setning, naboer = '') => {
      const n = sak?.nr ?? '';
      if (!perSak.has(n)) perSak.set(n, { ...felles, sak: sak?.nr ?? null, tittel: sak?.tittel ?? null, setninger: [], personer: new Map() });
      const v = perSak.get(n);
      if (!v.setninger.includes(setning)) v.setninger.push(setning);
      const norm = normaliser(setning);
      for (const p of folkevalgte) {
        if (!nevnt(norm, p, unike)) continue;
        // «Fratrådte» står gjerne i setningen ved siden av; regn den med bare når den navngir samme person.
        const fratraadte = setninger(naboer).some((x) => /fratr/i.test(x) && nevnt(normaliser(x), p, unike));
        const u = utfallAv(setning) === 'vurdert' && fratraadte ? 'inhabil' : utfallAv(setning);
        const rang = { inhabil: 3, habil: 2, vurdert: 1 };
        if ((rang[u] ?? 0) > (rang[v.personer.get(p.id)] ?? 0)) v.personer.set(p.id, u);
      }
    };
    // Habilitet omtalt i innledningen viser til saken med nummer («i sak 23»).
    for (const s of setninger(innledning)) {
      if (!HABIL.test(s) || STANDARD.test(s)) continue;
      const nr = s.match(/\bsak(?:ene)?\s+(?:PS\s+)?(\d{1,3})/i)?.[1];
      registrer(nr ? saker.find((x) => x.nr.split('/').includes(nr)) : null, s);
    }
    for (const sak of saker) {
      const ss = setninger(sak.tekst);
      ss.forEach((s, i) => { if (HABIL.test(s) && !STANDARD.test(s) && s.length < 700) registrer(sak, s, [ss[i - 1], ss[i + 1]].filter(Boolean).join(' ')); });
    }
    for (const v of perSak.values()) {
      const tekst = v.setninger.join(' ').replace(/\s+/g, ' ');
      vurderinger.push({ ...felles, sak: v.sak, tittel: v.tittel, tekst: tekst.length > 900 ? tekst.slice(0, 900) + ' …' : tekst, utfall: utfallAv(tekst),
        personer: [...v.personer].map(([id, utfall]) => ({ id, utfall })) });
    }
    for (const sak of saker) {
      const flat = `${sak.tittel}. ${sak.tekst}`.replace(/\s+/g, ' ');
      // Valg og oppnevninger er ikke omfattet av habilitetsreglene på samme måte (kommuneloven § 11-10 andre ledd).
      // Interpellasjoner, spørsmål og orienteringer har ingen part og holdes også utenfor.
      if (/^(valg|suppleringsvalg|oppnevn|nyvalg|interpellasjon|spørsmål|grunngitt|begrunnet|orientering|referat|godkjenning av (innkalling|protokoll|møte))/i.test(sak.tittel)) continue;
      for (const { p, r, navn, visningsnavn } of roller) {
        const fullt = navn.split(' ').map((d) => d.replace(/ae/g, '(?:ae|æ)').replace(/oe/g, '(?:oe|ø)').replace(/aa/g, '(?:aa|å)')).join('[^\\p{L}\\d]+');
        const kort = (alias[r.orgnr] ?? []).map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        // Fullt navn søkes uten hensyn til store og små bokstaver; kortnavn (EVAS) må stå nøyaktig slik.
        const reNavn = new RegExp(`(?<![\\p{L}\\d])(?:${fullt})(?![\\p{L}\\d])`, 'giu');
        const reKort = kort.length ? new RegExp(`(?<![\\p{L}\\d])(?:${kort.join('|')})(?![\\p{L}\\d])`, 'gu') : null;
        const finn = (t) => [...t.matchAll(reNavn), ...(reKort ? t.matchAll(reKort) : [])].sort((a, b) => a.index - b.index);
        const funn = finn(flat);
        if (!funn.length) continue;
        const iTittel = finn(sak.tittel).length > 0;
        // Står et partsord like ved omtalen, eller står virksomheten i tittelen, gjelder saken trolig virksomheten.
        const vedPartsord = funn.some((m) => PARTSORD.test(flat.slice(Math.max(0, m.index - 120), m.index + m[0].length + 120)));
        const m0 = funn.find((m) => PARTSORD.test(flat.slice(Math.max(0, m.index - 120), m.index + m[0].length + 120))) ?? funn[0];
        sakstreff.push({ ...felles, sak: sak.nr, tittel: sak.tittel, personId: p.id, orgnr: r.orgnr, selskap: visningsnavn, rolle: r.rolle, tilStede: tilStede.has(p.id),
          habilitet: perSak.get(sak.nr)?.personer.get(p.id) ?? null, omtale: flat.slice(Math.max(0, m0.index - 160), m0.index + m0[0].length + 140).trim(),
          iTittel, antallOmtaler: funn.length, gjelderVirksomheten: iTittel || (vedPartsord && funn.length >= 2) });
      }
    }
  }
  // Er personen erklært inhabil overfor samme virksomhet i andre saker, er det et holdepunkt for at det samme burde skjedd her.
  for (const t of sakstreff) t.inhabilIAndreSaker = sakstreff.filter((x) => x.personId === t.personId && x.orgnr === t.orgnr && x.habilitet === 'inhabil').length;
  return { vurderinger, sakstreff };
}
