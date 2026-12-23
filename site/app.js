// Klientkode for innsynssiden. All tekst fra datafilen blir escapet før den vises.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s) => document.querySelector(s);
const kr = (v) => (v ? new Intl.NumberFormat('nb-NO', { style: 'currency', currency: v.valuta || 'NOK', maximumFractionDigits: 0 }).format(v.belop) : '–');
const dato = (d) => (!d ? '–' : /^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('nb-NO', { day: 'numeric', month: 'short', year: 'numeric' }) : d);
const lenke = (url, tekst) => (/^https:\/\//.test(url ?? '') ? `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(tekst)}</a>` : esc(tekst));

const ALVOR = { hoy: 'Ledende rolle', middels: 'Annen rolle', uavklart: 'Ubekreftet identitet' };
const UTFALL = { gebyr: 'Overtredelsesgebyr', brudd: 'Brudd fastslått', ikke_brudd: 'Ikke brudd', avvist: 'Avvist / trukket', annet: 'Annet utfall' };
const TYPE = { ANNOUNCEMENT_OF_CONCLUSION_OF_CONTRACT: 'Kontrakt inngått', ANNOUNCEMENT_OF_INTENT: 'Intensjonskunngjøring' };

let data, st = { knr: null, q: '', kat: 'alle' };

const iKommune = (liste) => liste.filter((x) => x.knr === st.knr);
const treff = (...felt) => !st.q || felt.join(' ').toLowerCase().includes(st.q.toLowerCase());
const selskap = (orgnr) => data.selskaper[orgnr] ?? { orgnr, navn: null };
const brreg = (orgnr, navn) => (data.demo || !orgnr ? esc(navn) : lenke(`https://virksomhet.brreg.no/nb/oppslag/enheter/${orgnr}`, navn));
const person = (id) => data.folkevalgte.find((p) => p.id === id);
const tom = (tekst) => `<p class="tom">${esc(tekst)}</p>`;

function indikatorKort(i) {
  const kontr = data.kontrakter.filter((k) => i.kontraktIder.includes(k.id));
  return `<li class="kort ${esc(i.alvor)}">
    <h3><span class="brikke ${esc(i.alvor)}">${esc(ALVOR[i.alvor])}</span> ${esc(i.tittel)}</h3>
    <p>${esc(i.forklaring)}</p>
    <p class="spm">Spørsmål å stille: ${esc(i.sporsmaal)}</p>
    <ul>${kontr.map((k) => `<li>${lenke(k.url, k.tittel)} <span class="meta">(${dato(k.dato)}${k.verdi ? ', ' + kr(k.verdi) : ''})</span></li>`).join('')}</ul>
    <p class="meta"><a href="#/folkevalgt/${encodeURIComponent(i.personId)}">Alle roller for personen</a> · ${brreg(i.orgnr, 'Selskapet i Enhetsregisteret')}</p>
  </li>`;
}

function sakKort(s) {
  return `<li class="kort">
    <h3>${s.utfall ? `<span class="brikke ${esc(s.utfall)}">${esc(UTFALL[s.utfall] ?? s.utfall)}</span>` : ''}<span class="brikke">${esc(data.kategorier[s.kategori] ?? s.kategori)}</span> ${esc(s.tittel)}</h3>
    <p>${esc(s.sammendrag)}</p>
    <p class="meta">${esc(data.statuser[s.status] ?? s.status)} · ${dato(s.dato)} · Kilde: ${(s.kilder ?? []).filter((k) => k.url).map((k) => lenke(k.url, k.tittel)).join(', ') || esc(s.kilde)}</p>
  </li>`;
}

const visninger = {
  oversikt() {
    const ind = iKommune(data.indikatorer), saker = iKommune(data.saker), fv = iKommune(data.folkevalgte), kontr = iKommune(data.kontrakter);
    const k = data.kommuner.find((x) => x.knr === st.knr);
    const brudd = saker.filter((s) => s.kilde !== 'KOFA' || ['gebyr', 'brudd'].includes(s.utfall));
    return `<h1>${esc(k.navn)} kommune</h1>
    <p class="ingress">Siden kobler folkevalgtes registrerte roller i selskaper mot kontrakter kommunen har kunngjort, og samler saker der et tilsyn, en domstol eller revisjonen har konkludert.</p>
    <div class="tall">
      <a href="#/indikatorer"><b>${ind.length}</b><span>indikatorer på mulig interessekonflikt</span></a>
      <a href="#/saker"><b>${brudd.length}</b><span>dokumenterte saker med fastslått brudd</span></a>
      <a href="#/folkevalgte"><b>${fv.filter((p) => p.roller.length).length} av ${fv.length}</b><span>folkevalgte har roller i selskaper</span></a>
      <a href="#/kontrakter"><b>${kontr.length}</b><span>kunngjorte kontraktstildelinger</span></a>
    </div>
    ${k.harFolkevalgtliste ? '' : '<div class="merknad" style="margin-top:1.25rem"><p>Det er ikke lagt inn noen liste over folkevalgte for denne kommunen ennå, så roller og indikatorer kan ikke beregnes.</p></div>'}
    <h2>Indikatorer</h2>
    ${ind.length ? `<ul class="liste">${ind.slice(0, 3).map(indikatorKort).join('')}</ul>${ind.length > 3 ? `<p><a href="#/indikatorer">Se alle ${ind.length} indikatorer</a></p>` : ''}` : tom('Ingen sammenfall mellom folkevalgtes roller og kommunens leverandører.')}
    <h2>Siste dokumenterte saker</h2>
    ${brudd.length ? `<ul class="liste">${brudd.slice(0, 3).map(sakKort).join('')}</ul><p><a href="#/saker">Se alle saker</a></p>` : tom('Ingen registrerte saker med fastslått brudd.')}`;
  },

  indikatorer() {
    const ind = iKommune(data.indikatorer).filter((i) => treff(i.tittel, i.forklaring));
    return `<h1>Indikatorer</h1>
    <div class="merknad"><p><strong>En indikator er ikke en påstand om inhabilitet eller lovbrudd.</strong> Det er lovlig for folkevalgte å ha roller i næringslivet. Indikatoren viser at en folkevalgt har rolle i et selskap som har fått kontrakt med kommunen. Om personen var inhabil, avhenger av om vedkommende deltok i behandlingen av saken.</p></div>
    ${ind.length ? `<ul class="liste">${ind.map(indikatorKort).join('')}</ul>` : tom(st.q ? 'Ingen indikatorer passer med søket.' : 'Ingen indikatorer funnet.')}`;
  },

  folkevalgte() {
    const fv = iKommune(data.folkevalgte).filter((p) => treff(p.navn, p.parti, p.verv, ...p.roller.map((r) => selskap(r.orgnr).navn)));
    const antInd = (p) => data.indikatorer.filter((i) => i.personId === p.id).length;
    fv.sort((a, b) => antInd(b) - antInd(a) || b.roller.length - a.roller.length || a.etternavn.localeCompare(b.etternavn, 'nb'));
    return `<h1>Folkevalgte</h1>
    <p class="ingress">Registrerte roller er hentet fra Enhetsregisteret. Aksjeeierskap og nærståendes interesser er ikke med.</p>
    ${fv.length ? `<div class="tabell"><table><thead><tr><th>Navn</th><th>Parti</th><th>Verv</th><th class="num">Roller</th><th class="num">Indikatorer</th></tr></thead><tbody>
    ${fv.map((p) => `<tr><td><a href="#/folkevalgt/${encodeURIComponent(p.id)}">${esc(p.navn)}</a></td><td>${esc(p.parti ?? '–')}</td><td>${esc(p.verv ?? '–')}</td><td class="num">${p.roller.length}</td><td class="num">${antInd(p) || '–'}</td></tr>`).join('')}
    </tbody></table></div>` : tom(st.q ? 'Ingen folkevalgte passer med søket.' : 'Ingen liste over folkevalgte er lagt inn for denne kommunen.')}`;
  },

  folkevalgt(id) {
    const p = person(id);
    if (!p) return tom('Fant ikke personen.');
    const ind = data.indikatorer.filter((i) => i.personId === p.id);
    return `<p><a href="#/folkevalgte">← Alle folkevalgte</a></p><h1>${esc(p.navn)}</h1>
    <dl class="fakta"><dt>Verv</dt><dd>${esc(p.verv ?? '–')}</dd><dt>Parti</dt><dd>${esc(p.parti ?? '–')}</dd>${p.kilde ? `<dt>Kilde</dt><dd>${lenke(p.kilde, 'Kommunens oversikt')}</dd>` : ''}</dl>
    <h2>Registrerte roller</h2>
    ${p.roller.length ? `<div class="tabell"><table><thead><tr><th>Virksomhet</th><th>Rolle</th><th>Type</th><th>Sist endret</th><th>Identitet</th></tr></thead><tbody>
    ${p.roller.map((r) => { const s = selskap(r.orgnr); return `<tr><td>${brreg(r.orgnr, s.navn ?? r.orgnr)}</td><td>${esc(r.rolle)}</td><td>${esc(s.orgform ?? '–')}</td><td>${dato(r.sistEndret)}</td><td>${r.identitet === 'sterk' ? 'Navn og fødselsår stemmer' : '<span class="brikke">Kun navnetreff</span>'}</td></tr>`; }).join('')}
    </tbody></table></div>` : tom('Ingen registrerte roller funnet i Enhetsregisteret.')}
    <h2>Indikatorer</h2>
    ${ind.length ? `<ul class="liste">${ind.map(indikatorKort).join('')}</ul>` : tom('Ingen av virksomhetene står som vinner av kunngjorte kontrakter med kommunen.')}`;
  },

  kontrakter() {
    const kontr = iKommune(data.kontrakter).filter((k) => treff(k.tittel, ...k.vinnere.map((v) => v.navn)));
    const flagget = new Set(data.indikatorer.flatMap((i) => i.kontraktIder));
    return `<h1>Kontrakter</h1>
    <p class="ingress">Kunngjorte tildelinger fra Doffin. Bare anskaffelser over terskelverdi kunngjøres, og beløpet er kunngjort anslag, ikke det som faktisk er betalt.</p>
    ${kontr.length ? `<div class="tabell"><table><thead><tr><th>Dato</th><th>Kontrakt</th><th>Vinner</th><th class="num">Anslått verdi</th></tr></thead><tbody>
    ${kontr.map((k) => `<tr><td style="white-space:nowrap">${dato(k.dato)}</td><td>${lenke(k.url, k.tittel)}<br><span class="meta" style="color:var(--dempet);font-size:.85rem">${esc(TYPE[k.type] ?? 'Tildeling')}${k.fellesinnkjop ? ' · fellesinnkjøp med andre' : ''}${flagget.has(k.id) ? ' · <a href="#/indikatorer">har indikator</a>' : ''}</span></td><td>${k.vinnere.map((v) => brreg(v.orgnr, v.navn)).join('<br>') || '–'}</td><td class="num">${kr(k.verdi)}</td></tr>`).join('')}
    </tbody></table></div>` : tom(st.q ? 'Ingen kontrakter passer med søket.' : 'Ingen kunngjorte tildelinger funnet.')}`;
  },

  saker() {
    const alle = iKommune(data.saker);
    const kat = [...new Set(alle.map((s) => s.kategori))];
    const saker = alle.filter((s) => (st.kat === 'alle' || s.kategori === st.kat) && treff(s.tittel, s.sammendrag));
    return `<h1>Dokumenterte saker</h1>
    <p class="ingress">Saker der et klageorgan, en domstol, Statsforvalteren eller revisjonen har konkludert. Hver sak har lenke til kilden, og merkelappen viser hva som faktisk er avgjort.</p>
    <div class="filter" role="group" aria-label="Kategori">${['alle', ...kat].map((k) => `<button data-kat="${esc(k)}" aria-pressed="${st.kat === k}">${esc(k === 'alle' ? 'Alle' : data.kategorier[k] ?? k)}</button>`).join('')}</div>
    ${saker.length ? `<ul class="liste">${saker.map(sakKort).join('')}</ul>` : tom('Ingen saker passer med utvalget.')}`;
  },

  metode() {
    return `<div class="prosa"><h1>Metode, feilkilder og tilsvar</h1>
    <h2>Hva siden viser</h2>
    <ul><li><strong>Indikatorer:</strong> en folkevalgt har en registrert rolle i en virksomhet som står som vinner av en kunngjort kontrakt med kommunen.</li>
    <li><strong>Dokumenterte saker:</strong> avgjørelser fra KOFA hentes automatisk. Andre saker (dommer, lovlighetskontroller, revisjonsrapporter) registreres manuelt og må ha kilde.</li></ul>
    <h2>Hva loven sier</h2>
    <p>Etter kommuneloven § 11-10 gjelder forvaltningslovens habilitetsregler for folkevalgte. Forvaltningsloven § 6 første ledd bokstav e sier at den som er leder, har ledende stilling eller er medlem av styret i et selskap som er part i saken, er inhabil. Å ha en slik rolle er lovlig. Feilen oppstår først hvis personen deltar i behandlingen av en sak som gjelder selskapet.</p>
    <p>KOFA kan bare ilegge overtredelsesgebyr for ulovlig direkte anskaffelse når oppdragsgiver har handlet forsettlig eller grovt uaktsomt.</p>
    <h2>Slik kobles personer</h2>
    <p>En folkevalgt kobles til en rolle i Enhetsregisteret når navnet stemmer og fødselsåret er likt. Mangler fødselsår, vises treffet som «ubekreftet identitet» og må kontrolleres før det brukes. To personer kan ha samme navn og fødselsår, så også sterke treff kan være feil.</p>
    <h2>Dette fanger siden ikke opp</h2>
    <ul><li>Aksjeeierskap uten rolle, og interesser hos ektefelle, familie og nære venner.</li>
    <li>Kjøp under terskelverdi og faktiske utbetalinger – Doffin viser bare kunngjorte anskaffelser.</li>
    <li>Om den folkevalgte faktisk fratrådte ved behandlingen. Det står i møteprotokollene.</li>
    <li>Roller som er avsluttet, og ansatte i administrasjonen.</li></ul>
    <h2>Feil og tilsvar</h2>
    <p>Den som er omtalt, har krav på å få rettet feil og komme med tilsvar. Meld fra til den som publiserer siden, så rettes opplysningene og tilsvaret tas inn.</p>
    <h2>Kilder</h2>
    <ul><li>${lenke('https://data.brreg.no/enhetsregisteret/api/docs/index.html', 'Enhetsregisteret, Brønnøysundregistrene')} (NLOD)</li><li>${lenke('https://doffin.no', 'Doffin – database for offentlige innkjøp')}</li><li>${lenke('https://www.klagenemndssekretariatet.no/klagenemda-for-offentlige-anskaffelser-kofa', 'Klagenemnda for offentlige anskaffelser (KOFA)')}</li></ul></div>`;
  },
};

function tegn() {
  const [, navn = 'oversikt', arg] = location.hash.split('/');
  const vis = visninger[navn] ?? visninger.oversikt;
  $('#innhold').innerHTML = vis(arg ? decodeURIComponent(arg) : undefined);
  const ant = { indikatorer: iKommune(data.indikatorer).length, folkevalgte: iKommune(data.folkevalgte).length, kontrakter: iKommune(data.kontrakter).length, saker: iKommune(data.saker).length };
  const aktiv = navn === 'folkevalgt' ? 'folkevalgte' : visninger[navn] ? navn : 'oversikt';
  $('#nav').innerHTML = [['oversikt', 'Oversikt'], ['indikatorer', 'Indikatorer'], ['saker', 'Saker'], ['folkevalgte', 'Folkevalgte'], ['kontrakter', 'Kontrakter'], ['metode', 'Metode']]
    .map(([id, t]) => `<a href="#/${id}"${id === aktiv ? ' aria-current="page"' : ''}>${t}${id in ant ? `<span class="ant">${ant[id]}</span>` : ''}</a>`).join('');
}

async function start() {
  try {
    data = await (await fetch('data/data.json', { cache: 'no-cache' })).json();
  } catch {
    $('#innhold').innerHTML = tom('Fant ingen data. Kjør «npm run demo» eller «npm run hent» og «npm run bygg».');
    return;
  }
  $('#demo').hidden = !data.demo;
  st.knr = data.kommuner[0]?.knr;
  $('#kommune').innerHTML = data.kommuner.map((k) => `<option value="${esc(k.knr)}">${esc(k.navn)}</option>`).join('');
  $('#oppdatert').textContent = `Sist oppdatert ${dato(data.generert)}.`;
  $('#kommune').addEventListener('change', (e) => { st.knr = e.target.value; st.kat = 'alle'; tegn(); });
  $('#sok').addEventListener('input', (e) => {
    st.q = e.target.value.trim();
    if (st.q && !/^#\/(indikatorer|folkevalgte|kontrakter|saker)$/.test(location.hash)) location.hash = '#/folkevalgte'; else tegn();
  });
  $('#innhold').addEventListener('click', (e) => { const k = e.target.closest('[data-kat]')?.dataset.kat; if (k) { st.kat = k; tegn(); } });
  addEventListener('hashchange', () => { tegn(); scrollTo(0, 0); });
  tegn();
}
start();
