// Klientkode for innsynssiden. All tekst fra datafilen blir escapet før den vises.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s) => document.querySelector(s);
const kr = (v) => (v ? new Intl.NumberFormat('nb-NO', { style: 'currency', currency: v.valuta || 'NOK', maximumFractionDigits: 0 }).format(v.belop) : '–');
const dato = (d) => (!d ? '–' : /^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('nb-NO', { day: 'numeric', month: 'short', year: 'numeric' }) : d);
const lenke = (url, tekst) => (/^https:\/\//.test(url ?? '') ? `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(tekst)}</a>` : esc(tekst));

const ALVOR = {
  ROLLE_HOS_LEVERANDOR: { hoy: 'Ledende rolle hos leverandør', middels: 'Rolle hos leverandør', uavklart: 'Ubekreftet identitet' },
  EGET_FORETAK: { hoy: 'Annet foretak, samme adresse', middels: 'Annet foretak', uavklart: 'Ubekreftet' },
  SAK_UTEN_HABILITETSVURDERING: { uavklart: 'Fra møteprotokoll, må kontrolleres' },
  MULIG_NAERSTAAENDE: { uavklart: 'Mulig nærstående, ubekreftet' },
  EIER_HOS_LEVERANDOR: { hoy: 'Eier hos leverandør', middels: 'Mindre eierandel hos leverandør' },
  FELLES_ETTERNAVN: { uavklart: 'Mulig slektskap' },
};
const ROLLE = { LEDE: 'Styrets leder', NEST: 'Nestleder', MEDL: 'Styremedlem', VARA: 'Varamedlem', DAGL: 'Daglig leder', INNH: 'Innehaver', OBS: 'Observatør' };
const aar = (d) => (d ? d.slice(0, 4) : 'i dag');
const UTFALL = { gebyr: 'Overtredelsesgebyr', brudd: 'Brudd fastslått', ikke_brudd: 'Ikke brudd', avvist: 'Avvist / trukket', annet: 'Annet utfall' };
const TYPE = { ANNOUNCEMENT_OF_CONCLUSION_OF_CONTRACT: 'Kontrakt inngått', ANNOUNCEMENT_OF_INTENT: 'Intensjonskunngjøring' };

let data, st = { knr: null, q: '', kat: 'alle' };

const iKommune = (liste) => liste.filter((x) => x.knr === st.knr);
const treff = (...felt) => !st.q || felt.join(' ').toLowerCase().includes(st.q.toLowerCase());
const selskap = (orgnr) => data.selskaper[orgnr] ?? { orgnr, navn: null };
const brreg = (orgnr, navn) => (data.demo || !orgnr ? esc(navn) : lenke(`https://virksomhet.brreg.no/nb/oppslag/enheter/${orgnr}`, navn));
const person = (id) => data.folkevalgte.find((p) => p.id === id);
const HJEMMEL = { INNH: 'innehaver, og dermed selv part (fvl. § 6 første ledd a)', DAGL: 'daglig leder (fvl. § 6 første ledd e)', LEDE: 'styreleder (fvl. § 6 første ledd e)', NEST: 'nestleder i styret (fvl. § 6 første ledd e)', MEDL: 'styremedlem (fvl. § 6 første ledd e)' };
function habilitet(p) {
  const kontrakterMed = (orgnr) => data.kontrakter.filter((k) => k.knr === p.knr && (p.tidligere ? k.oppdragsgiver === `${p.tidligereKommune} kommune` : !k.oppdragsgiver) && k.vinnere.some((v) => v.orgnr === orgnr));
  const per = new Map();
  const legg = (orgnr, navn, x) => { if (!per.has(orgnr)) per.set(orgnr, { orgnr, navn, lov: [], vurderes: [], ubekreftet: [], kontrakter: kontrakterMed(orgnr) }); const e = per.get(orgnr); e[x.gruppe].push(x.tekst); };
  for (const r of p.roller ?? []) {
    const s = selskap(r.orgnr);
    if (s.slettet || s.slettedato) continue;
    legg(r.orgnr, s.navn ?? r.orgnr, r.identitet !== 'sterk' ? { gruppe: 'ubekreftet', tekst: r.rolle.toLowerCase() } : HJEMMEL[r.rollekode] ? { gruppe: 'lov', tekst: HJEMMEL[r.rollekode] } : { gruppe: 'vurderes', tekst: r.rolle.toLowerCase() });
  }
  for (const e of p.eierskap ?? []) legg(e.orgnr, e.selskap, { gruppe: e.identitet === 'sterk' ? 'vurderes' : 'ubekreftet', tekst: `eier ${e.andel == null ? '' : (e.andel * 100).toFixed(1).replace('.', ',') + ' %'}${e.via ? ' gjennom ' + e.via.navn : ''}`.trim() });
  const alle = [...per.values()].sort((a, b) => b.kontrakter.length - a.kontrakter.length || String(a.navn).localeCompare(String(b.navn), 'nb'));
  return { lov: alle.filter((e) => e.lov.length), vurderes: alle.filter((e) => !e.lov.length && e.vurderes.length), ubekreftet: alle.filter((e) => !e.lov.length && !e.vurderes.length) };
}
function habilitetsliste(liste, felt) {
  return `<ul class="liste">${liste.map((e) => `<li class="kort"><strong>${brreg(e.orgnr, e.navn)}</strong> <span class="meta">– ${esc(e[felt].join('; '))}</span>${e.kontrakter.length ? `<br><span class="brikke">${e.kontrakter.length} kunngjort${e.kontrakter.length > 1 ? 'e' : ''} kontrakt${e.kontrakter.length > 1 ? 'er' : ''} med kommunen</span> ${e.kontrakter.map((k) => `${lenke(k.url, k.tittel)} (${dato(k.dato)})`).join(', ')}` : ''}</li>`).join('')}</ul>`;
}
const tom = (tekst) => `<p class="tom">${esc(tekst)}</p>`;

function indikatorKort(i) {
  const kontr = data.kontrakter.filter((k) => i.kontraktIder.includes(k.id));
  const lenker = [
    i.personId ? `<a href="#/folkevalgt/${encodeURIComponent(i.personId)}">Alle roller for personen</a>` : '',
    i.selskapOrgnr ? `<a href="#/selskap/${esc(i.selskapOrgnr)}">Styrehistorikk for selskapet</a>` : '',
    ...(i.kilder ?? []).map((k) => (data.demo ? esc(k.tittel) : lenke(k.url, k.tittel))),
    i.type === 'ROLLE_HOS_LEVERANDOR' ? brreg(i.orgnr, 'Selskapet i Enhetsregisteret') : '',
  ].filter(Boolean).join(' · ');
  return `<li class="kort ${esc(i.alvor)}">
    <h3><span class="brikke ${esc(i.alvor)}">${esc(ALVOR[i.type]?.[i.alvor] ?? i.alvor)}</span> ${esc(i.tittel)}</h3>
    <p>${esc(i.forklaring)}</p>
    <p class="spm">Spørsmål å stille: ${esc(i.sporsmaal)}</p>
    ${kontr.length ? `<ul>${kontr.map((k) => `<li>${lenke(k.url, k.tittel)} <span class="meta">(${dato(k.dato)}${k.verdi ? ', ' + kr(k.verdi) : ''})</span></li>`).join('')}</ul>` : ''}
    <p class="meta">${i.synligFra ? `Synlig i åpne registre siden ${dato(i.synligFra)} · ` : ''}${lenker}</p>
  </li>`;
}

function sakKort(s) {
  return `<li class="kort">
    <h3>${s.utfall ? `<span class="brikke ${esc(s.utfall)}">${esc(UTFALL[s.utfall] ?? s.utfall)}</span>` : ''}<span class="brikke">${esc(data.kategorier[s.kategori] ?? s.kategori)}</span> ${esc(s.tittel)}</h3>
    <p>${esc(s.sammendrag)}</p>
    <p class="meta">${esc(data.statuser[s.status] ?? s.status)} · ${dato(s.dato)} · Kilde: ${(s.kilder ?? []).filter((k) => k.url).map((k) => lenke(k.url, k.tittel)).join(', ') || esc(s.kilde)}</p>
    ${forSaken(s)}
  </li>`;
}

// Etterprøving: hvilke indikatorer var synlige i åpne registre før saken ble kjent?
function forSaken(s) {
  const ind = data.indikatorer.filter((i) => (i.selskapOrgnre ?? [i.selskapOrgnr]).some((o) => (s.orgnr ?? []).includes(o)) && i.synligFra && i.synligFra < s.dato);
  if (!ind.length) return '';
  return `<details class="for"><summary>${ind.length} indikator${ind.length > 1 ? 'er' : ''} var synlig${ind.length > 1 ? 'e' : ''} i åpne registre før saken ble kjent</summary>
    <ul>${ind.map((i) => `<li><span class="brikke ${esc(i.alvor)}">${esc(ALVOR[i.type]?.[i.alvor] ?? i.alvor)}</span> ${esc(i.tittel)} <span class="meta">– synlig siden ${dato(i.synligFra)}</span></li>`).join('')}</ul>
    <p class="meta"><a href="#/selskap/${esc(s.orgnr[0])}">Se styrehistorikk og indikatorer for selskapet</a></p></details>`;
}

const visninger = {
  oversikt() {
    const ind = iKommune(data.indikatorer), saker = iKommune(data.saker), fv = iKommune(data.folkevalgte).filter((p) => !p.tidligere), kontr = iKommune(data.kontrakter);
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
    <div class="merknad"><p><strong>En indikator er ikke en påstand om inhabilitet eller lovbrudd.</strong> Det er lovlig å ha roller og egne foretak ved siden av et verv. Indikatoren viser et sammenfall i offentlige registre som gir grunn til å spørre. Om noen var inhabile, avhenger av hva som faktisk ble behandlet, og om vedkommende deltok.</p></div>
    ${ind.length ? `<ul class="liste">${ind.map(indikatorKort).join('')}</ul>` : tom(st.q ? 'Ingen indikatorer passer med søket.' : 'Ingen indikatorer funnet.')}`;
  },

  folkevalgte() {
    const fv = iKommune(data.folkevalgte).filter((p) => treff(p.navn, p.parti, p.verv, ...p.roller.map((r) => selskap(r.orgnr).navn)));
    const antInd = (p) => data.indikatorer.filter((i) => i.personId === p.id).length;
    fv.sort((a, b) => antInd(b) - antInd(a) || b.roller.length - a.roller.length || a.etternavn.localeCompare(b.etternavn, 'nb'));
    return `<h1>Folkevalgte</h1>
    <p class="ingress">Registrerte roller er hentet fra Enhetsregisteret. «Inhabil overfor» teller virksomheter der rollen etter forvaltningsloven § 6 første ledd gjør vedkommende inhabil når virksomheten er part i en sak. Åpne en person for å se hvilke.</p>
    ${fv.length ? `<div class="tabell"><table><thead><tr><th>Navn</th><th>Parti</th><th>Verv</th><th class="num">Roller</th><th class="num" title="Virksomheter der vedkommende etter loven er inhabil når virksomheten er part">Inhabil overfor</th><th class="num">Indikatorer</th></tr></thead><tbody>
    ${fv.map((p) => `<tr><td><a href="#/folkevalgt/${encodeURIComponent(p.id)}">${esc(p.navn)}</a></td><td>${esc(p.parti ?? '–')}</td><td>${esc(p.verv ?? '–')}</td><td class="num">${p.roller.length}</td><td class="num">${habilitet(p).lov.length || '–'}</td><td class="num">${antInd(p) || '–'}</td></tr>`).join('')}
    </tbody></table></div>` : tom(st.q ? 'Ingen folkevalgte passer med søket.' : 'Ingen liste over folkevalgte er lagt inn for denne kommunen.')}`;
  },

  // Habilitetskart: virksomheter der loven selv gjør personen inhabil når virksomheten er part i en sak.
  // Bygger bare på registrerte roller; om personen faktisk deltok i en sak, står i møteprotokollene.
  folkevalgt(id) {
    const p = person(id);
    if (!p) return tom('Fant ikke personen.');
    const ind = data.indikatorer.filter((i) => i.personId === p.id), hab = habilitet(p);
    return `<p><a href="#/folkevalgte">← Alle folkevalgte</a></p><h1>${esc(p.navn)}</h1>
    <dl class="fakta"><dt>Verv</dt><dd>${esc(p.verv ?? '–')}</dd><dt>Parti</dt><dd>${esc(p.parti ?? '–')}</dd>${p.kilde ? `<dt>Kilde</dt><dd>${lenke(p.kilde, 'Kommunens oversikt')}</dd>` : ''}</dl>
    <h2>Habilitet</h2>
    ${hab.lov.length ? `<p>${esc(p.navn)} er etter forvaltningsloven § 6 første ledd inhabil i saker der disse virksomhetene er part. Det følger av rollen alene, uten noen skjønnsmessig vurdering:</p>${habilitetsliste(hab.lov, 'lov')}` : '<p>Ingen registrerte roller som etter loven alene gjør vedkommende inhabil.</p>'}
    ${hab.vurderes.length ? `<p>Må vurderes konkret etter § 6 annet ledd (særegne forhold) hvis virksomheten er part i en sak:</p>${habilitetsliste(hab.vurderes, 'vurderes')}` : ''}
    ${hab.ubekreftet.length ? `<p>Ubekreftet. Treffet bygger bare på navn og må kontrolleres:</p>${habilitetsliste(hab.ubekreftet, 'ubekreftet')}` : ''}
    <p class="liten">Oversikten viser hvor vedkommende vil være inhabil, ikke at vedkommende har deltatt i en sak. Nærståendes interesser (ektefelle, slekt, nære venner) er ikke med. Kommuneloven § 11-10 gjør reglene gjeldende for folkevalgte.</p>
    ${(() => { const mine = (data.sakstreff ?? []).filter((t) => t.personId === p.id), vv = (data.habilitetsvurderinger ?? []).filter((v) => (v.personer ?? []).some((x) => x.id === p.id));
      return mine.length || vv.length ? `<h2>I møteprotokollene</h2>${mine.length ? `<div class="tabell"><table><thead><tr><th>Dato</th><th>Møte og sak</th><th>Folkevalgt</th><th>Virksomhet</th><th>Habilitet i protokollen</th></tr></thead><tbody>${mine.map(sakstreffRad).join('')}</tbody></table></div>` : ''}${vv.length ? `<ul class="liste">${vv.map(vurderingKort).join('')}</ul>` : ''}` : ''; })()}
    <h2>Registrerte roller</h2>
    ${p.roller.length ? `<div class="tabell"><table><thead><tr><th>Virksomhet</th><th>Rolle</th><th>Type</th><th>Sist endret</th><th>Identitet</th></tr></thead><tbody>
    ${p.roller.map((r) => { const s = selskap(r.orgnr); return `<tr><td>${brreg(r.orgnr, s.navn ?? r.orgnr)}</td><td>${esc(r.rolle)}</td><td>${esc(s.orgform ?? '–')}</td><td>${dato(r.sistEndret)}</td><td>${r.identitet === 'sterk' ? 'Navn og fødselsår stemmer' : '<span class="brikke">Kun navnetreff</span>'}</td></tr>`; }).join('')}
    </tbody></table></div>` : tom('Ingen registrerte roller funnet i Enhetsregisteret.')}
    ${(p.eierskap ?? []).length ? `<h2>Aksjeeierskap</h2><div class="tabell"><table><thead><tr><th>Selskap</th><th class="num">Andel</th><th>Eid gjennom</th><th>Registrert</th></tr></thead><tbody>
    ${p.eierskap.map((e) => `<tr><td>${brreg(e.orgnr, e.selskap)}</td><td class="num">${e.andel == null ? '–' : (e.andel * 100).toFixed(1).replace('.', ',') + ' %'}</td><td>${esc(e.via?.navn ?? 'Direkte')}</td><td>${e.fraAar === e.tilAar ? e.tilAar : `${e.fraAar}–${e.tilAar}`}</td></tr>`).join('')}
    </tbody></table></div><p class="liten">Fra Skatteetatens aksjonærregister per 31. desember hvert år. Koblet på navn og fødselsår.</p>` : ''}
    <h2>Indikatorer</h2>
    ${ind.length ? `<ul class="liste">${ind.map(indikatorKort).join('')}</ul>` : tom('Ingen av virksomhetene står som vinner av kunngjorte kontrakter med kommunen.')}`;
  },

  selskaper() {
    const sel = iKommune(data.kommunaleSelskaper).filter((x) => treff(x.navn, x.naering, ...x.personer.map((p) => p.navn)));
    const ant = (x) => data.indikatorer.filter((i) => (i.selskapOrgnre ?? [i.selskapOrgnr]).includes(x.orgnr)).length;
    sel.sort((a, b) => ant(b) - ant(a) || a.navn.localeCompare(b.navn, 'nb'));
    return `<h1>Kommunalt eide selskaper</h1>
    <p class="ingress">Selskaper i kommunen som Enhetsregisteret fører som kommunalt eide, pluss selskaper som er lagt inn for hånd. Eieren kan være en annen kommune eller fylkeskommunen. Styrehistorikken er hentet fra Brønnøysundregistrenes kunngjøringer.</p>
    ${sel.length ? `<div class="tabell"><table><thead><tr><th>Selskap</th><th>Virksomhet</th><th>Status</th><th class="num">Personer over tid</th><th class="num">Indikatorer</th></tr></thead><tbody>
    ${sel.map((x) => `<tr><td><a href="#/selskap/${esc(x.orgnr)}">${esc(x.navn)}</a>${x.eierandel ? `<br><span class="liten">Kommunens eierandel: ${esc(x.eierandel)}</span>` : ''}</td><td>${esc(x.naering ?? '–')}</td><td>${x.slettedato ? 'Slettet ' + dato(x.slettedato) : 'Aktivt'}</td><td class="num">${x.personer.length}</td><td class="num">${ant(x) || '–'}</td></tr>`).join('')}
    </tbody></table></div>` : tom(st.q ? 'Ingen selskaper passer med søket.' : 'Ingen kommunalt eide selskaper funnet.')}`;
  },

  selskap(orgnr) {
    const x = data.kommunaleSelskaper.find((k) => k.orgnr === orgnr);
    if (!x) return tom('Fant ikke selskapet.');
    const ind = data.indikatorer.filter((i) => (i.selskapOrgnre ?? [i.selskapOrgnr]).includes(orgnr));
    const saker = data.saker.filter((s) => (s.orgnr ?? []).includes(orgnr));
    const rader = x.personer.flatMap((p) => p.perioder.map((q) => ({ navn: p.navn, ...q }))).sort((a, b) => String(a.fra).localeCompare(String(b.fra)) || a.navn.localeCompare(b.navn, 'nb'));
    return `<p><a href="#/selskaper">← Alle selskaper</a></p><h1>${esc(x.navn)}</h1>
    <dl class="fakta"><dt>Org.nr.</dt><dd>${brreg(x.orgnr, x.orgnr)}</dd><dt>Status</dt><dd>${x.slettedato ? 'Slettet ' + dato(x.slettedato) : 'Aktivt'}</dd>${x.eierandel ? `<dt>Kommunens eierandel</dt><dd>${esc(x.eierandel)}${x.kildeUrl ? ' (' + lenke(x.kildeUrl, 'kilde') + ')' : ''}</dd>` : ''}<dt>Historikk</dt><dd>${data.demo ? 'Kunngjøringer' : lenke(`https://w2.brreg.no/kunngjoring/hent_nr.jsp?orgnr=${x.orgnr}`, 'Kunngjøringer i Brønnøysundregistrene')}</dd></dl>
    ${saker.length ? `<h2>Dokumenterte saker</h2><ul class="liste">${saker.map(sakKort).join('')}</ul>` : ''}
    <h2>Indikatorer</h2>
    ${ind.length ? `<ul class="liste">${ind.map(indikatorKort).join('')}</ul>` : tom('Ingen indikatorer for dette selskapet.')}
    <h2>Styre og ledelse over tid</h2>
    ${rader.length ? `<div class="tabell"><table><thead><tr><th>Navn</th><th>Rolle</th><th>Fra</th><th>Til</th></tr></thead><tbody>
    ${rader.map((r) => `<tr><td>${esc(r.navn)}</td><td>${esc(ROLLE[r.rollekode] ?? r.rollekode)}</td><td>${esc(aar(r.fra))}</td><td>${esc(aar(r.til))}</td></tr>`).join('')}
    </tbody></table></div><p class="liten">Årstallene viser når endringen ble kunngjort. Kunngjøringene går tilbake til rundt år 2000.</p>` : tom('Ingen kunngjorte roller funnet.')}`;
  },

  kontrakter() {
    const kontr = iKommune(data.kontrakter).filter((k) => treff(k.tittel, ...k.vinnere.map((v) => v.navn)));
    const flagget = new Set(data.indikatorer.flatMap((i) => i.kontraktIder));
    return `<h1>Kontrakter</h1>
    <p class="ingress">Kunngjorte tildelinger fra Doffin. Bare anskaffelser over terskelverdi kunngjøres, og beløpet er kunngjort anslag, ikke det som faktisk er betalt.</p>
    ${kontr.length ? `<div class="tabell"><table><thead><tr><th>Dato</th><th>Kontrakt</th><th>Vinner</th><th class="num">Anslått verdi</th></tr></thead><tbody>
    ${kontr.map((k) => `<tr><td style="white-space:nowrap">${dato(k.dato)}</td><td>${lenke(k.url, k.tittel)}<br><span class="meta" style="color:var(--dempet);font-size:.85rem">${esc(TYPE[k.type] ?? 'Tildeling')}${k.oppdragsgiver ? ' · ' + esc(k.oppdragsgiver) : ''}${k.fellesinnkjop ? ' · fellesinnkjøp med andre' : ''}${flagget.has(k.id) ? ' · <a href="#/indikatorer">har indikator</a>' : ''}</span></td><td>${k.vinnere.map((v) => brreg(v.orgnr, v.navn)).join('<br>') || '–'}</td><td class="num">${kr(k.verdi)}</td></tr>`).join('')}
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
    <ul><li><strong>Rolle hos leverandør:</strong> en folkevalgt har en registrert rolle i en virksomhet som står som vinner av en kunngjort kontrakt med kommunen.</li>
    <li><strong>Annet foretak:</strong> en person i styret eller ledelsen i et kommunalt eid selskap har i samme tidsrom vært innehaver, leder eller eier i et privat foretak som er registrert på selskapets adresse, eller som driver med utbygging, anlegg, håndverk eller eiendomsdrift. Leder- og styreverv som en daglig leder har i private selskaper, tas alltid med. Slettede selskaper er med der historikken er hentet.</li>
    <li><strong>Mulig nærstående:</strong> en person med samme etternavn som en folkevalgt, og med rolle i samme private foretak som den folkevalgte, har en ledende rolle hos en leverandør. Slektskap og ekteskap står ikke i åpne registre, så dette er bare et holdepunkt og er alltid merket ubekreftet. Personen navngis ikke her; styret kan slås opp i Brønnøysundregistrene.</li>
    <li><strong>Eier hos leverandør:</strong> en folkevalgt eier minst 5 prosent av en leverandør, direkte eller gjennom et holdingselskap. Krever at aksjonærregisteret er lagt inn.</li>
    <li><strong>Mulig slektskap:</strong> daglig leder eller styreleder og et annet styremedlem i et kommunalt eid selskap har samme etternavn i samme periode.</li>
    <li><strong>Dokumenterte saker:</strong> avgjørelser fra KOFA hentes automatisk. Andre saker (dommer, lovlighetskontroller, revisjonsrapporter) registreres manuelt og må ha kilde.</li></ul>
    <h2>Hva loven sier</h2>
    <p>Etter kommuneloven § 11-10 gjelder forvaltningslovens habilitetsregler for folkevalgte. Forvaltningsloven § 6 første ledd bokstav e sier at den som er leder, har ledende stilling eller er medlem av styret i et selskap som er part i saken, er inhabil. Å ha en slik rolle er lovlig. Feilen oppstår først hvis personen deltar i behandlingen av en sak som gjelder selskapet.</p>
    <p>KOFA kan bare ilegge overtredelsesgebyr for ulovlig direkte anskaffelse når oppdragsgiver har handlet forsettlig eller grovt uaktsomt.</p>
    <h2>Etterprøving mot kjente saker</h2>
    <p>Hver indikator har en dato for når opplysningene ble synlige i registrene. For dokumenterte saker som gjelder et bestemt selskap, viser siden hvilke indikatorer som var synlige før saken ble kjent. Rolledataene er hentet i dag, men datoene kommer fra registrenes egne kunngjørings- og endringsdatoer.</p>
    <h2>Slik kobles personer</h2>
    <p>Kunngjøringer om styreendringer inneholder navn, men ikke fødselsdato. Personer som bare er kjent derfra, kobles til foretak med samme navn i samme kommune, og treffet merkes som ubekreftet.</p>
    <p>En folkevalgt kobles til en rolle i Enhetsregisteret når navnet stemmer og fødselsåret er likt. Mangler fødselsår, vises treffet som «ubekreftet identitet» og må kontrolleres før det brukes. To personer kan ha samme navn og fødselsår, så også sterke treff kan være feil.</p>
    ${data.kommuner.filter((k) => (k.forgjengere ?? []).length).map((k) => `<p><strong>Kommunesammenslåing:</strong> ${esc(k.navn)} kommune ble opprettet ${dato(k.opprettet)} av ${k.forgjengere.map((f) => esc(f.navn)).join(', ')}. Kontrakter og klagesaker fra de tidligere kommunene er tatt med og merket med oppdragsgiveren. Selskaper og kunngjøringer er i Brønnøysundregistrene flyttet til den nye kommunen. Folkevalgte i de tidligere kommunestyrene er ikke med.</p>`).join('')}
    <h2>Habilitetsoversikten</h2>
    <p>For hver folkevalgt viser siden hvilke virksomheter vedkommende etter loven er inhabil overfor. Den som er innehaver, daglig leder eller medlem av styret i en virksomhet, er inhabil i saker der virksomheten er part. Det følger direkte av forvaltningsloven § 6 første ledd og krever ingen vurdering. Andre roller og aksjeeierskap må vurderes konkret etter § 6 annet ledd. Siden gjengir opplysninger fra offentlige registre og sier ikke at noen har deltatt i en sak de var inhabile i.</p>
    <h2>Møteprotokollene</h2>
    <p>Protokollene fra kommunestyret, formannskapet og utvalgene hentes fra kommunens innsynsløsning og leses maskinelt. Siden henter ut setninger om habilitet, og saker der en virksomhet er nevnt ved navn og en folkevalgt har en rolle i virksomheten. Det siste er et tekstsøk: virksomheten kan være nevnt uten å være part, forkortelser fanges ikke, og saker der virksomheten ikke er nevnt ved navn, oppdages ikke. Frammøte leses fra listen først i protokollen og fanger ikke opp at noen kom senere eller gikk tidligere.</p>
    <h2>Dette fanger siden ikke opp</h2>
    <ul><li>${data.kommuner.some((k) => (k.aksjonaeraar ?? []).length) ? 'Eierskap gjennom mer enn ett ledd, og interesser' : 'Aksjeeierskap uten rolle (aksjonærregisteret er ikke lagt inn), og interesser'} hos ektefelle, familie og nære venner.</li>
    <li>Kjøp under terskelverdi og faktiske utbetalinger – Doffin viser bare kunngjorte anskaffelser.</li>
    <li>Saker der virksomheten ikke er nevnt ved navn i protokollen, og vurderinger som bare står i saksframlegget.</li>
    <li>Roller som er avsluttet, og ansatte i administrasjonen.</li></ul>
    <h2>Feil og tilsvar</h2>
    <p>Den som er omtalt, har krav på å få rettet feil og komme med tilsvar. Meld fra til den som publiserer siden, så rettes opplysningene og tilsvaret tas inn.</p>
    <h2>Kilder</h2>
    <ul><li>${lenke('https://data.brreg.no/enhetsregisteret/api/docs/index.html', 'Enhetsregisteret, Brønnøysundregistrene')} (NLOD)</li><li>${lenke('https://doffin.no', 'Doffin – database for offentlige innkjøp')}</li><li>${lenke('https://www.klagenemndssekretariatet.no/klagenemda-for-offentlige-anskaffelser-kofa', 'Klagenemnda for offentlige anskaffelser (KOFA)')}</li></ul></div>`;
  },
};

// ---------- Forbindelser: nettverk av kommunen, personer og virksomheter ----------
const nokkel = (n) => 'p:' + String(n).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zæøå]+/g, ' ').trim();
function lagNett() {
  const k = data.kommuner.find((x) => x.knr === st.knr);
  const noder = new Map(), kanter = new Map();
  const node = (id, x) => { if (!noder.has(id)) noder.set(id, { id, ...x }); else if (x.type === 'folkevalgt') Object.assign(noder.get(id), x); return noder.get(id); };
  const kant = (a, b, tekst, svak = false) => { const n = `${a}|${b}`; const e = kanter.get(n) ?? { a, b, tekster: [], svak }; if (!e.tekster.includes(tekst)) e.tekster.push(tekst); e.svak = e.svak && svak; kanter.set(n, e); };
  node('k', { type: 'kommune', navn: `${k.navn} kommune` });
  const kommunale = new Set(iKommune(data.kommunaleSelskaper).map((x) => x.orgnr));
  const leverandor = new Map();
  for (const c of iKommune(data.kontrakter)) for (const v of c.vinnere) if (v.orgnr) leverandor.set(v.orgnr, (leverandor.get(v.orgnr) ?? 0) + 1);
  const foretak = (orgnr) => node('o:' + orgnr, { type: kommunale.has(orgnr) ? 'kommunalt' : leverandor.has(orgnr) ? 'leverandor' : 'annet', orgnr, navn: selskap(orgnr).navn ?? iKommune(data.kommunaleSelskaper).find((x) => x.orgnr === orgnr)?.navn ?? orgnr });
  for (const x of iKommune(data.kommunaleSelskaper)) { foretak(x.orgnr); kant('k', 'o:' + x.orgnr, x.eierandel ? `eier ${x.eierandel} %` : 'kommunalt eid'); }
  for (const p of iKommune(data.folkevalgte)) {
    const id = nokkel(p.navn);
    node(id, { type: 'folkevalgt', navn: p.navn, personId: p.id });
    kant('k', id, (p.verv ?? 'folkevalgt').toLowerCase());
    for (const r of p.roller) { foretak(r.orgnr); kant(id, 'o:' + r.orgnr, r.rolle.toLowerCase(), r.identitet !== 'sterk'); }
    for (const e of p.eierskap ?? []) { foretak(e.orgnr); kant(id, 'o:' + e.orgnr, 'eier', e.identitet !== 'sterk'); }
  }
  for (const x of iKommune(data.kommunaleSelskaper)) for (const p of x.personer) {
    if (/\d|^(representant|fratr|signatur|revisor|prokura|org\b)/i.test(p.navn)) continue; // rester fra kunngjøringstekst, ikke personnavn
    const roller = [...new Set(p.perioder.filter((q) => q.rollekode !== 'VARA').map((q) => ROLLENAVN[q.rollekode] ?? q.rollekode))];
    if (!roller.length) continue;
    const id = nokkel(p.navn);
    node(id, { type: 'person', navn: p.navn });
    kant(id, 'o:' + x.orgnr, roller.join(', ').toLowerCase() + (p.perioder.some((q) => !q.til) ? '' : ' (tidligere)'));
    for (const r of p.andre ?? []) { if (kommunale.has(r.orgnr)) continue; foretak(r.orgnr); kant(id, 'o:' + r.orgnr, r.rolle.toLowerCase(), r.identitet !== 'sterk'); }
  }
  for (const [orgnr, n] of leverandor) if (noder.has('o:' + orgnr)) kant('k', 'o:' + orgnr, `${n} kunngjort${n > 1 ? 'e' : ''} kontrakt${n > 1 ? 'er' : ''}`);
  // Beskjær: behold bare noder som binder noe sammen (ellers blir bildet en liste over alle roller).
  let endret = true;
  const grad = () => { const g = new Map(); for (const e of kanter.values()) { g.set(e.a, (g.get(e.a) ?? 0) + 1); g.set(e.b, (g.get(e.b) ?? 0) + 1); } return g; };
  while (endret) {
    endret = false;
    const g = grad();
    for (const n of [...noder.values()]) {
      const d = g.get(n.id) ?? 0;
      const behold = n.type === 'kommune' || n.type === 'kommunalt' || d >= 2;
      if (!behold) { noder.delete(n.id); for (const [key, e] of kanter) if (e.a === n.id || e.b === n.id) kanter.delete(key); endret = true; }
    }
  }
  return { noder: [...noder.values()], kanter: [...kanter.values()] };
}
const ROLLENAVN = { DAGL: 'Daglig leder', LEDE: 'Styreleder', NEST: 'Nestleder', MEDL: 'Styremedlem', INNH: 'Innehaver' };
const NODETYPE = { kommune: 'Kommunen', folkevalgt: 'Folkevalgt', person: 'Person i kommunalt eid selskap', kommunalt: 'Kommunalt eid selskap', leverandor: 'Leverandør til kommunen', annet: 'Annen virksomhet' };
function plasser(nett) {
  const { noder, kanter } = nett, n = noder.length, B = n > 90 ? 1500 : 1000, H = n > 90 ? 1150 : 720, ix = new Map(noder.map((x, i) => [x.id, i]));
  noder.forEach((x, i) => { const v = (i / n) * 2 * Math.PI, r = x.type === 'kommune' ? 0 : 200 + (i % 7) * 25; x.x = Math.cos(v) * r; x.y = Math.sin(v) * r; });
  const ideal = 90;
  for (let it = 0; it < 500; it++) {
    const t = 40 * (1 - it / 500) + 1, dx = new Float64Array(n), dy = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let ax = noder[i].x - noder[j].x, ay = noder[i].y - noder[j].y; const d2 = ax * ax + ay * ay || 0.01, d = Math.sqrt(d2), f = (ideal * ideal) / d2;
      ax *= f; ay *= f; dx[i] += ax; dy[i] += ay; dx[j] -= ax; dy[j] -= ay;
    }
    for (const e of kanter) {
      const i = ix.get(e.a), j = ix.get(e.b); const ax = noder[i].x - noder[j].x, ay = noder[i].y - noder[j].y, d = Math.sqrt(ax * ax + ay * ay) || 0.01, f = d / ideal * (e.a === 'k' || e.b === 'k' ? 0.35 : 1);
      dx[i] -= (ax / d) * f * d * 0.5; dy[i] -= (ay / d) * f * d * 0.5; dx[j] += (ax / d) * f * d * 0.5; dy[j] += (ay / d) * f * d * 0.5;
    }
    for (let i = 0; i < n; i++) {
      dx[i] -= noder[i].x * 0.006; dy[i] -= noder[i].y * 0.009;
      const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 0.01, s = Math.min(d, t) / d;
      noder[i].x += dx[i] * s; noder[i].y += dy[i] * s;
    }
  }
  const xs = noder.map((x) => x.x), ys = noder.map((x) => x.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const m = 60, sk = Math.min((B - 2 * m) / (x1 - x0 || 1), (H - 2 * m) / (y1 - y0 || 1));
  for (const x of noder) { x.x = m + (x.x - x0) * sk + (B - 2 * m - (x1 - x0) * sk) / 2; x.y = m + (x.y - y0) * sk + (H - 2 * m - (y1 - y0) * sk) / 2; }
  return { B, H };
}
let nett = null;
function nodeLenke(x) {
  if (x.type === 'folkevalgt') return `<a href="#/folkevalgt/${encodeURIComponent(x.personId)}">${esc(x.navn)}</a>`;
  if (x.type === 'kommunalt') return `<a href="#/selskap/${x.orgnr}">${esc(x.navn)}</a>`;
  return x.orgnr ? brreg(x.orgnr, x.navn) : esc(x.navn);
}
function nodeDetalj(id) {
  const x = nett.noder.find((n) => n.id === id);
  const naboer = nett.kanter.filter((e) => e.a === id || e.b === id).map((e) => ({ e, y: nett.noder.find((n) => n.id === (e.a === id ? e.b : e.a)) })).sort((a, b) => a.y.navn.localeCompare(b.y.navn, 'nb'));
  return `<h2>${nodeLenke(x)}</h2><p class="meta">${esc(NODETYPE[x.type])} · ${naboer.length} forbindelse${naboer.length === 1 ? '' : 'r'}</p>
  <ul>${naboer.map(({ e, y }) => `<li>${nodeLenke(y)} <span class="meta">– ${esc(e.tekster.join(', '))}${e.svak ? ' · kun navnetreff' : ''}</span></li>`).join('')}</ul>`;
}
visninger.forbindelser = () => {
  nett = lagNett();
  const { B, H } = plasser(nett);
  const pos = new Map(nett.noder.map((x) => [x.id, x]));
  const grad = new Map(); for (const e of nett.kanter) { grad.set(e.a, (grad.get(e.a) ?? 0) + 1); grad.set(e.b, (grad.get(e.b) ?? 0) + 1); }
  const sok = st.q ? st.q.toLowerCase() : null;
  const merk = (x) => nett.noder.length <= 30 || x.type === 'kommune' || (x.type === 'kommunalt' && nett.noder.length <= 90) || (sok && x.navn.toLowerCase().includes(sok));
  const kort = (t) => (t.length > 26 ? t.slice(0, 24) + '…' : t);
  const form = (x) => { const r = x.type === 'kommune' ? 13 : 7; return x.type === 'folkevalgt' || x.type === 'person' || x.type === 'kommune' ? `<circle r="${r}"/>` : `<rect x="-7" y="-7" width="14" height="14" rx="2"/>`; };
  const typer = ['folkevalgt', 'person', 'kommunalt', 'leverandor', 'annet'].filter((t) => nett.noder.some((x) => x.type === t));
  return `<h1>Forbindelser</h1>
  <p class="ingress">Kommunen, personene og virksomhetene som er knyttet sammen gjennom verv, roller, eierskap og kontrakter. Bare det som binder minst to andre sammen, er tegnet inn. Velg en node for å se navn og forbindelser, eller bruk søkefeltet for å finne en person eller virksomhet.</p>
  <div class="graf-tegn">${typer.map((t) => `<span><svg width="16" height="16" viewBox="-9 -9 18 18" class="n-${t}" aria-hidden="true">${form({ type: t })}</svg>${esc(NODETYPE[t])}</span>`).join('')}<span><svg width="26" height="16" aria-hidden="true"><line x1="1" y1="8" x2="25" y2="8" class="kant svak"/></svg>Kun navnetreff</span></div>
  <div class="graf"><svg id="graf" viewBox="0 0 ${B} ${H}" role="img" aria-label="Nettverk av forbindelser. Samme innhold finnes i tabellen under.">
    <g>${nett.kanter.map((e) => { const a = pos.get(e.a), b = pos.get(e.b); return `<line class="kant${e.svak ? ' svak' : ''}${e.a === 'k' ? ' fra-k' : ''}" data-a="${esc(e.a)}" data-b="${esc(e.b)}" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/>`; }).join('')}</g>
    <g>${nett.noder.map((x) => `<g class="node n-${x.type}${sok && !x.navn.toLowerCase().includes(sok) ? ' dempet' : ''}" data-id="${esc(x.id)}" transform="translate(${x.x.toFixed(1)},${x.y.toFixed(1)})" tabindex="0" role="button" aria-label="${esc(x.navn)}, ${esc(NODETYPE[x.type])}"><title>${esc(x.navn)} (${esc(NODETYPE[x.type])})</title><circle class="treffflate" r="14"/>${form(x)}<text class="${merk(x) ? 'fast' : ''}" y="${x.type === 'kommune' ? -18 : -11}" text-anchor="middle">${esc(kort(x.navn))}</text></g>`).join('')}</g>
  </svg></div>
  <div id="graf-detalj" class="kort" aria-live="polite"><p class="meta">Ingen node er valgt.</p></div>
  <details class="graf-tabell"><summary>Vis forbindelsene som tabell (${nett.kanter.length})</summary><div class="tabell"><table><thead><tr><th>Fra</th><th>Til</th><th>Forbindelse</th></tr></thead><tbody>
  ${nett.kanter.map((e) => `<tr><td>${nodeLenke(pos.get(e.a))}</td><td>${nodeLenke(pos.get(e.b))}</td><td>${esc(e.tekster.join(', '))}${e.svak ? ' <span class="brikke">Kun navnetreff</span>' : ''}</td></tr>`).join('')}
  </tbody></table></div></details>
  <p class="liten">En forbindelse er en registrert opplysning, ikke en påstand om noe ulovlig. Personer i kommunalt eide selskaper er koblet på navn, og kan i enkelte tilfeller være forvekslet med andre med samme navn.</p>`;
};
function velgNode(id) {
  const svg = $('#graf'); if (!svg || !nett) return;
  const naboer = new Set([id]);
  for (const l of svg.querySelectorAll('.kant')) { const paa = l.dataset.a === id || l.dataset.b === id; l.classList.toggle('aktiv', paa); if (paa) { naboer.add(l.dataset.a); naboer.add(l.dataset.b); } }
  for (const g of svg.querySelectorAll('.node')) { g.classList.toggle('valgt', g.dataset.id === id); g.classList.toggle('utenfor', !naboer.has(g.dataset.id)); }
  svg.classList.add('har-valg');
  $('#graf-detalj').innerHTML = nodeDetalj(id);
}
document.addEventListener('click', (h) => { const g = h.target.closest?.('#graf .node'); if (g) velgNode(g.dataset.id); });
document.addEventListener('keydown', (h) => { const g = h.target.closest?.('#graf .node'); if (g && (h.key === 'Enter' || h.key === ' ')) { h.preventDefault(); velgNode(g.dataset.id); } });

// ---------- Møter: habilitet slik den står i møteprotokollene ----------
const PROTUTFALL = { inhabil: 'Erklært inhabil eller fratrådte', habil: 'Erklært habil', vurdert: 'Habilitet omtalt' };
function vurderingKort(v) {
  const navn = (v.personer ?? []).map((x) => { const p = person(x.id); return p ? `<a href="#/folkevalgt/${encodeURIComponent(p.id)}">${esc(p.navn)}</a> <span class="meta">(${esc((PROTUTFALL[x.utfall] ?? x.utfall).toLowerCase())})</span>` : ''; }).filter(Boolean);
  return `<li class="kort"><span class="brikke">${esc(PROTUTFALL[v.utfall] ?? v.utfall)}</span>
    <h3>${esc(v.utvalg)} ${dato(v.dato)}${v.sak ? ` · sak ${esc(v.sak)}` : ''}</h3>
    ${v.tittel ? `<p><strong>${esc(v.tittel)}</strong></p>` : ''}
    <p>«${esc(v.tekst)}»</p>
    ${navn.length ? `<p class="meta">Folkevalgte som er nevnt: ${navn.join(', ')}</p>` : ''}
    <p class="meta">Kilde: ${lenke(v.url, 'Møteprotokollen (PDF)')}</p></li>`;
}
function sakstreffRad(t) {
  const p = person(t.personId);
  const status = t.habilitet === 'inhabil' ? 'Erklært inhabil eller fratrådte' : t.habilitet ? PROTUTFALL[t.habilitet] : t.tilStede ? '<span class="brikke">Møtte, ingen vurdering protokollert</span>' : 'Står ikke som møtt';
  return `<tr><td style="white-space:nowrap">${dato(t.dato)}</td><td>${esc(t.utvalg)}<br><span class="meta">Sak ${esc(t.sak)}: ${lenke(t.url, t.tittel || 'protokoll')}</span></td><td>${p ? `<a href="#/folkevalgt/${encodeURIComponent(p.id)}">${esc(p.navn)}</a>` : ''}</td><td>${brreg(t.orgnr, t.selskap)}<br><span class="meta">${esc(String(t.rolle).toLowerCase())}</span></td><td>${status}</td></tr>`;
}
visninger.moter = () => {
  const k = data.kommuner.find((x) => x.knr === st.knr);
  const v = iKommune(data.habilitetsvurderinger ?? []).filter((x) => treff(x.utvalg, x.tittel, x.tekst, ...(x.personer ?? []).map((y) => person(y.id)?.navn))).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  const s = iKommune(data.sakstreff ?? []).filter((x) => treff(x.utvalg, x.tittel, x.selskap, person(x.personId)?.navn)).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  if (!k.protokoller?.antall) return `<h1>Møter</h1>${tom('Møteprotokollene er ikke lest for denne kommunen ennå.')}`;
  return `<h1>Møter</h1>
  <p class="ingress">${k.protokoller.antall} møteprotokoller siden ${dato(k.protokoller.fra)} er lest maskinelt. Her står det som er protokollert om habilitet, og saker som nevner en virksomhet der en folkevalgt har en rolle som gjør vedkommende inhabil når virksomheten er part.</p>
  <h2>Saker som nevner en virksomhet der en folkevalgt har rolle (${s.length})</h2>
  ${s.length ? `<div class="tabell"><table><thead><tr><th>Dato</th><th>Møte og sak</th><th>Folkevalgt</th><th>Virksomhet</th><th>Habilitet i protokollen</th></tr></thead><tbody>${s.map(sakstreffRad).join('')}</tbody></table></div>
  <p class="liten">At en virksomhet er nevnt i en sak, betyr ikke at den er part. «Møtte» betyr at navnet står i frammøtelisten først i protokollen.</p>` : tom('Ingen slike saker funnet.')}
  <h2>Protokollerte habilitetsvurderinger (${v.length})</h2>
  ${v.length ? `<ul class="liste">${v.map(vurderingKort).join('')}</ul>` : tom('Ingen habilitetsvurderinger funnet i protokollene.')}
  <p class="liten">Utvalg som er lest: ${esc((k.protokoller.utvalg ?? []).join(', '))}. Kontrollutvalget og protokoller unntatt offentlighet er ikke med. Teksten er hentet automatisk fra PDF-filer og kan være feil delt opp; les alltid protokollen.</p>`;
};

function tegn() {
  const [, navn = 'oversikt', arg] = location.hash.split('/');
  const vis = visninger[navn] ?? visninger.oversikt;
  $('#innhold').innerHTML = vis(arg ? decodeURIComponent(arg) : undefined);
  const ant = { indikatorer: iKommune(data.indikatorer).length, folkevalgte: iKommune(data.folkevalgte).length, selskaper: iKommune(data.kommunaleSelskaper).length, kontrakter: iKommune(data.kontrakter).length, saker: iKommune(data.saker).length };
  const aktiv = navn === 'folkevalgt' ? 'folkevalgte' : navn === 'selskap' ? 'selskaper' : visninger[navn] ? navn : 'oversikt';
  $('#nav').innerHTML = [['oversikt', 'Oversikt'], ['indikatorer', 'Indikatorer'], ['saker', 'Saker'], ['folkevalgte', 'Folkevalgte'], ['selskaper', 'Selskaper'], ['moter', 'Møter'], ['forbindelser', 'Forbindelser'], ['kontrakter', 'Kontrakter'], ['metode', 'Metode']]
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
    if (st.q && !/^#\/(indikatorer|folkevalgte|selskaper|kontrakter|saker|forbindelser|moter)$/.test(location.hash)) location.hash = '#/folkevalgte'; else tegn();
  });
  $('#innhold').addEventListener('click', (e) => { const k = e.target.closest('[data-kat]')?.dataset.kat; if (k) { st.kat = k; tegn(); } });
  addEventListener('hashchange', () => { tegn(); scrollTo(0, 0); });
  tegn();
}
start();
