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

let data, st = { knr: null, q: '', kat: 'alle', node: null, modus: 'fokus', zoom: 1 };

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

// Det møteprotokollene viser om virksomheten i en leverandørindikator: sakene, frammøtet og protokollert habilitet.
function protokollSak(s, navn) {
  const om = s.habilitet ? `${navn}: ${(PROTUTFALL[s.habilitet] ?? s.habilitet).toLowerCase()}` : s.motte === true ? `${navn} står som møtt, ingen habilitetsvurdering protokollert` : s.motte === false ? `${navn} står ikke som møtt` : '';
  const tid = s.dagerFraKontrakt === undefined ? '' : s.dagerFraKontrakt === 0 ? 'samme dag som kontrakten ble kunngjort' : `${Math.abs(s.dagerFraKontrakt)} dag${Math.abs(s.dagerFraKontrakt) === 1 ? '' : 'er'} ${s.dagerFraKontrakt < 0 ? 'før' : 'etter'} kontrakten ble kunngjort`;
  return `<li>${dato(s.dato)} · ${esc(s.utvalg)}, sak ${esc(s.sak ?? '–')}: ${lenke(s.url, s.tittel || 'protokoll')}${tid ? ` <span class="brikke">${esc(tid)}</span>` : ''}
    ${om ? `<br><span class="meta">${esc(om)}</span>` : ''}
    ${s.vurdering ? `<br><span class="meta">Habilitet i protokollen: «${esc(s.vurdering.tekst)}»</span>` : s.relevant || !s.omtale ? '' : `<br><span class="meta">«… ${esc(s.omtale)} …»</span>`}</li>`;
}
function protokollFunn(i) {
  const f = i.protokoll; if (!f) return '';
  const navn = person(i.personId)?.navn ?? 'Den folkevalgte', rel = f.saker.filter((s) => s.relevant), rest = f.saker.filter((s) => !s.relevant);
  return `<div class="protfunn"><h4>I møteprotokollene</h4><p>${esc(f.oppsummering)}</p>
    ${rel.length ? `<ul>${rel.map((s) => protokollSak(s, navn)).join('')}</ul>` : ''}
    ${rest.length ? `<details><summary>${rel.length ? 'Andre saker' : 'Saker'} der virksomheten bare er omtalt (${rest.length})</summary><ul>${rest.map((s) => protokollSak(s, navn)).join('')}</ul></details>` : ''}
    <p class="liten">Maskinelt søk i ${f.antallLest} protokoller${f.fra ? ` siden ${dato(f.fra)}` : ''}. Saker der virksomheten ikke er nevnt ved navn, fanges ikke opp. <a href="#/moter">Alle funn fra møteprotokollene</a></p></div>`;
}
// Hvem som eier et kommunalt eid selskap. Uten dokumentasjon sies det rett ut at eierandelen ikke er kjent.
const eierPst = (n) => `${String(Math.round(n * 10) / 10).replace('.', ',')} %`;
function eierskap(x) {
  if (x.eierandel > 0) return { kort: `Kommunen eier ${eierPst(x.eierandel)}`, kjent: true };
  if (x.eier) return { kort: `Eies av ${x.eier}`, kjent: true };
  return { kort: 'Eierandel ikke dokumentert', kjent: false };
}
function eierVisning(x, stor = false) {
  const e = eierskap(x), kilde = x.kildeUrl && !data.demo ? ` <span class="liten">(${lenke(x.kildeUrl, 'kilde')})</span>` : '';
  if (x.eierandel > 0) return `<div class="eier${stor ? ' stor' : ''}"><strong>${eierPst(x.eierandel)}</strong><span class="eierbar" role="img" aria-label="Kommunen eier ${eierPst(x.eierandel)}"><span style="width:${x.eierandel}%"></span></span><span class="liten">${stor ? 'eies direkte av kommunen' : 'kommunen'}</span>${x.eier ? `<span class="liten eiernote">${esc(x.eier[0].toUpperCase() + x.eier.slice(1))}</span>` : ''}${kilde}</div>`;
  return `<div class="eier${stor ? ' stor' : ''}">${e.kjent ? `<span><span class="brikke">Indirekte / annen eier</span><br>${esc(e.kort)}</span>${kilde}` : `<span class="brikke">Ikke dokumentert</span>${stor ? '<span class="liten">Enhetsregisteret fører selskapet som kommunalt eid, men sier ikke hvem som eier eller hvor mye.</span>' : ''}`}</div>`;
}
// Personen en indikator gjelder: navn slik det vises, og nøkkelen til noden i Forbindelser.
const enkeltNavn = (n) => String(n).toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, ' ').trim();
function indikatorPerson(i) {
  const navn = i.personId ? person(i.personId)?.navn
    : i.personnavn ? data.kommunaleSelskaper.filter((x) => (i.selskapOrgnre ?? [i.selskapOrgnr]).includes(x.orgnr)).flatMap((x) => x.personer).find((p) => enkeltNavn(p.navn) === i.personnavn)?.navn : null;
  return navn ? { navn, href: `#/forbindelser/${encodeURIComponent(nokkel(navn))}` } : null;
}
function indikatorKort(i) {
  const ip = indikatorPerson(i);
  const tittel = ip && i.tittel.startsWith(ip.navn) ? `<a href="${esc(ip.href)}" title="Se forbindelsene til ${esc(ip.navn)}">${esc(ip.navn)}</a>${esc(i.tittel.slice(ip.navn.length))}` : esc(i.tittel);
  const kontr = data.kontrakter.filter((k) => i.kontraktIder.includes(k.id));
  const lenker = [
    ip ? `<a href="${esc(ip.href)}">Forbindelser for personen</a>` : '',
    i.personId ? `<a href="#/folkevalgt/${encodeURIComponent(i.personId)}">Alle roller for personen</a>` : '',
    i.selskapOrgnr ? `<a href="#/selskap/${esc(i.selskapOrgnr)}">Styrehistorikk for selskapet</a>` : '',
    ...(i.kilder ?? []).map((k) => (data.demo ? esc(k.tittel) : lenke(k.url, k.tittel))),
    i.type === 'ROLLE_HOS_LEVERANDOR' ? brreg(i.orgnr, 'Selskapet i Enhetsregisteret') : '',
  ].filter(Boolean).join(' · ');
  return `<li class="kort ${esc(i.alvor)}">
    <h3><span class="brikke ${esc(i.alvor)}">${esc(ALVOR[i.type]?.[i.alvor] ?? i.alvor)}</span> ${tittel}</h3>
    <p>${esc(i.forklaring)}</p>
    <p class="spm">Spørsmål å stille: ${esc(i.sporsmaal)}</p>
    ${kontr.length ? `<ul>${kontr.map((k) => `<li>${lenke(k.url, k.tittel)} <span class="meta">(${dato(k.dato)}${k.verdi ? ', ' + kr(k.verdi) : ''})</span></li>`).join('')}</ul>` : ''}
    ${protokollFunn(i)}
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
    const saker = iKommune(data.saker), fv = iKommune(data.folkevalgte).filter((p) => !p.tidligere && !p.utvalgsmedlem), kontr = iKommune(data.kontrakter);
    const k = data.kommuner.find((x) => x.knr === st.knr), o = k.okonomi;
    const brudd = saker.filter((s) => s.kilde !== 'KOFA' || ['gebyr', 'brudd'].includes(s.utfall));
    return `<h1>${esc(k.navn)} kommune</h1>
    <p class="ingress">Siden viser kommunens økonomi, hvem kommunen har kunngjort kontrakter med, folkevalgtes registrerte roller i selskaper, og saker der et tilsyn, en domstol eller revisjonen har konkludert.</p>
    ${o ? `<h2 class="forst">Økonomi</h2>
    ${okonomiFliser(k, true)}
    ${robekBoks(k)}
    ${okonomiTegnforklaring(k)}
    <div class="diagrammer">${o.nokkeltall.map((n) => linjediagram(n, o, k.navn)).join('')}</div>
    <p><a href="#/okonomi">Se alle økonomitallene, og hva pengene går til</a></p>` : robekBoks(k)}
    <h2>Kontrakter, folkevalgte, saker og lovkrav</h2>
    <div class="tall">
      <a href="#/kontrakter"><b>${kontr.length}</b><span>kunngjorte kontraktstildelinger</span></a>
      <a href="#/folkevalgte"><b>${fv.filter((p) => p.roller.length).length} av ${fv.length}</b><span>folkevalgte har roller i selskaper</span></a>
      <a href="#/saker"><b>${brudd.length}</b><span>dokumenterte saker med fastslått brudd</span></a>
      ${k.lovoppfyllelse?.total != null ? `<a href="#/lovkrav"><b>${andel(k.lovoppfyllelse.total)}</b><span>lovoppfyllelse i ${k.lovoppfyllelse.aar}, etter Menons kartlegging</span></a>` : ''}
    </div>
    ${k.harFolkevalgtliste ? '' : '<div class="merknad" style="margin-top:1.25rem"><p>Det er ikke lagt inn noen liste over folkevalgte for denne kommunen ennå, så roller og indikatorer kan ikke beregnes.</p></div>'}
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
    <p class="ingress">Registrerte roller er hentet fra Enhetsregisteret. «Inhabil overfor» teller virksomheter der rollen etter forvaltningsloven § 6 første ledd gjør vedkommende inhabil når virksomheten er part i en sak. Åpne en person for å se hvilke. Listen omfatter kommunestyret, medlemmer av utvalg som ikke sitter i kommunestyret, og tidligere kommunestyrer der de er lagt inn.</p>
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
    <p class="ingress">Selskaper i kommunen som Enhetsregisteret fører som kommunalt eide, pluss selskaper som er lagt inn for hånd. Eieren kan være en annen kommune eller fylkeskommunen, og eierandelen står bare der den er dokumentert i en åpen kilde. Styrehistorikken er hentet fra Brønnøysundregistrenes kunngjøringer.</p>
    ${sel.length ? `<div class="tabell"><table><thead><tr><th>Selskap</th><th>Kommunens eierandel</th><th>Virksomhet</th><th>Status</th><th class="num">Personer over tid</th><th class="num">Indikatorer</th></tr></thead><tbody>
    ${sel.map((x) => `<tr><td><a href="#/selskap/${esc(x.orgnr)}">${esc(x.navn)}</a></td><td>${eierVisning(x)}</td><td>${esc(x.naering ?? '–')}</td><td>${x.slettedato ? 'Slettet ' + dato(x.slettedato) : 'Aktivt'}</td><td class="num">${x.personer.length}</td><td class="num">${ant(x) || '–'}</td></tr>`).join('')}
    </tbody></table></div>` : tom(st.q ? 'Ingen selskaper passer med søket.' : 'Ingen kommunalt eide selskaper funnet.')}`;
  },

  selskap(orgnr) {
    const x = data.kommunaleSelskaper.find((k) => k.orgnr === orgnr);
    if (!x) return tom('Fant ikke selskapet.');
    const ind = data.indikatorer.filter((i) => (i.selskapOrgnre ?? [i.selskapOrgnr]).includes(orgnr));
    const saker = data.saker.filter((s) => (s.orgnr ?? []).includes(orgnr));
    const rader = x.personer.flatMap((p) => p.perioder.map((q) => ({ navn: p.navn, ...q }))).sort((a, b) => String(a.fra).localeCompare(String(b.fra)) || a.navn.localeCompare(b.navn, 'nb'));
    return `<p><a href="#/selskaper">← Alle selskaper</a></p><h1>${esc(x.navn)}</h1>
    <div class="eierboks"><h2>Kommunens eierandel</h2>${eierVisning(x, true)}</div>
    <dl class="fakta"><dt>Org.nr.</dt><dd>${brreg(x.orgnr, x.orgnr)}</dd><dt>Status</dt><dd>${x.slettedato ? 'Slettet ' + dato(x.slettedato) : 'Aktivt'}</dd><dt>Historikk</dt><dd>${data.demo ? 'Kunngjøringer' : lenke(`https://w2.brreg.no/kunngjoring/hent_nr.jsp?orgnr=${x.orgnr}`, 'Kunngjøringer i Brønnøysundregistrene')}</dd></dl>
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
    <h2>Kommuneøkonomi</h2>
    <p>Regnskapstallene er hentet fra Statistisk sentralbyrås KOSTRA-tabeller og gjelder kommunekonsernet. Det er kommunens egne innrapporterte tall. Kommunen sammenlignes med landet uten Oslo og med sin KOSTRA-gruppe. Kommunenumre som er endret i fylkesreformene, følges bakover i tid. For kommuner som er slått sammen eller delt, vises bare tall fra og med endringen. Tallene sier ikke noe om enkeltutbetalinger eller hvem som har fått pengene. ROBEK-status er skrevet av for hånd fra departementets liste og gjelder datoen som står oppgitt.</p>
    <h2>Lovpålagte oppgaver</h2>
    <p>Tallene er hentet fra Menon Economics' kartlegging «Ståa i norske kommuner», som lå til grunn for Generalistkommuneutvalgets arbeid, og fra Excel-modellen Menon laget for Kommunal- og distriktsdepartementet. Utvalgets analyser viste at lovoppfyllelsen henger sammen med sentralitet og innbyggertall: jo mindre og mer perifer kommune, desto lavere. God økonomi veier bare delvis opp. Derfor vises også hva som var forventet ut fra kommunens kjennetegn. Menon har satt en terskel for hver indikator og regnet ut en indeks per område og samlet. Indeksen dekker bare lovkrav som kan måles med tilgjengelig statistikk, gjelder 2020, og oppdateres ikke.</p>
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
  const foretak = (orgnr) => node('o:' + orgnr, { type: kommunale.has(orgnr) ? 'kommunalt' : leverandor.has(orgnr) ? 'leverandor' : 'annet', orgnr, navn: selskap(orgnr).navn ?? iKommune(data.kommunaleSelskaper).find((x) => x.orgnr === orgnr)?.navn ?? orgnr, eier: kommunale.has(orgnr) ? eierskap(iKommune(data.kommunaleSelskaper).find((x) => x.orgnr === orgnr)).kort : null });
  for (const x of iKommune(data.kommunaleSelskaper)) { foretak(x.orgnr); kant('k', 'o:' + x.orgnr, x.eierandel > 0 ? `eier ${eierPst(x.eierandel)}` : 'kommunalt eid'); }
  for (const p of iKommune(data.folkevalgte)) {
    const id = nokkel(p.navn);
    node(id, { type: 'folkevalgt', navn: p.navn, personId: p.id });
    kant('k', id, (p.verv ?? 'folkevalgt').toLowerCase());
    for (const r of p.roller) { foretak(r.orgnr); kant(id, 'o:' + r.orgnr, r.rolle.toLowerCase(), r.identitet !== 'sterk'); }
    for (const e of p.eierskap ?? []) { foretak(e.orgnr); kant(id, 'o:' + e.orgnr, 'eier', e.identitet !== 'sterk'); }
  }
  for (const x of iKommune(data.kommunaleSelskaper)) for (const p of x.personer) {
    if (/\d|^(representant|fratr|signatur|revisor|prokura|styre|daglig leder|org\b)/i.test(p.navn)) continue; // rester fra kunngjøringstekst, ikke personnavn
    const roller = [...new Set(p.perioder.filter((q) => q.rollekode !== 'VARA').map((q) => ROLLENAVN[q.rollekode] ?? q.rollekode))];
    if (!roller.length) continue;
    const id = nokkel(p.navn);
    node(id, { type: 'person', navn: p.navn });
    kant(id, 'o:' + x.orgnr, roller.join(', ').toLowerCase() + (p.perioder.some((q) => !q.til) ? '' : ' (tidligere)'));
    for (const r of p.andre ?? []) { if (kommunale.has(r.orgnr)) continue; foretak(r.orgnr); kant(id, 'o:' + r.orgnr, r.rolle.toLowerCase(), r.identitet !== 'sterk'); }
  }
  for (const [orgnr, n] of leverandor) if (noder.has('o:' + orgnr)) kant('k', 'o:' + orgnr, `${n} kunngjort${n > 1 ? 'e' : ''} kontrakt${n > 1 ? 'er' : ''}`);
  // Foretak som en indikator peker på, skal alltid vises, også når bare én person er knyttet til dem.
  const flagget = new Set(iKommune(data.indikatorer).map((i) => i.orgnr).filter(Boolean));
  const flaggetPerson = new Set(iKommune(data.indikatorer).map((i) => indikatorPerson(i)?.navn).filter(Boolean).map(nokkel));
  // Beskjær: behold bare noder som binder noe sammen (ellers blir bildet en liste over alle roller).
  let endret = true;
  const grad = () => { const g = new Map(); for (const e of kanter.values()) { g.set(e.a, (g.get(e.a) ?? 0) + 1); g.set(e.b, (g.get(e.b) ?? 0) + 1); } return g; };
  while (endret) {
    endret = false;
    const g = grad();
    for (const n of [...noder.values()]) {
      const d = g.get(n.id) ?? 0;
      const behold = n.type === 'kommune' || n.type === 'kommunalt' || d >= 2 || (n.orgnr && flagget.has(n.orgnr)) || flaggetPerson.has(n.id);
      if (!behold) { noder.delete(n.id); for (const [key, e] of kanter) if (e.a === n.id || e.b === n.id) kanter.delete(key); endret = true; }
    }
  }
  // Kommunen selv tegnes ikke: alle folkevalgte, kommunale selskaper og leverandører er knyttet til den,
  // så den gir bare streker. Tilknytningen vises i stedet som farge og tekst på hver node.
  const alle = [...noder.values()], alleKanter = [...kanter.values()], id = new Map(alle.map((x) => [x.id, x])), nb = new Map();
  for (const x of alle) x.kommune = kanter.get(`k|${x.id}`)?.tekster.join(', ') ?? '';
  const mellom = alleKanter.filter((e) => e.a !== 'k');
  for (const e of mellom) for (const [fra, til] of [[e.a, e.b], [e.b, e.a]]) { if (!nb.has(fra)) nb.set(fra, []); nb.get(fra).push({ e, y: id.get(til) }); }
  const synlige = alle.filter((x) => nb.has(x.id));
  return { noder: alle, kanter: alleKanter, id, nb, synlige, mellom, grad: (i) => nb.get(i)?.length ?? 0 };
}
const ROLLENAVN = { DAGL: 'Daglig leder', LEDE: 'Styreleder', NEST: 'Nestleder', MEDL: 'Styremedlem', INNH: 'Innehaver' };
const NODETYPE = { kommune: 'Kommunen', folkevalgt: 'Folkevalgt', person: 'Person i kommunalt eid selskap', kommunalt: 'Kommunalt eid selskap', leverandor: 'Leverandør til kommunen', annet: 'Annen virksomhet' };
const NODEGRUPPE = { folkevalgt: 'Folkevalgte', kommunalt: 'Kommunalt eide selskaper', leverandor: 'Leverandører', person: 'Personer i kommunale selskaper', annet: 'Andre virksomheter' };
const TYPER = Object.keys(NODEGRUPPE);
const form = (x, r = 7) => (x.type === 'folkevalgt' || x.type === 'person' ? `<circle class="tegn" r="${r}"/>` : `<rect class="tegn" x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" rx="2"/>`);
const ikon = (x) => `<svg class="ikon n-${x.type}" width="16" height="16" viewBox="-9 -9 18 18" aria-hidden="true">${form(x)}</svg>`;
const etterNavn = (a, b) => a.navn.localeCompare(b.navn, 'nb');
// Kraftbasert plassering av én sammenhengende gruppe. Gir bredde og høyde, med øvre venstre hjørne i origo.
function plasserGruppe(noder, kanter) {
  const n = noder.length, ix = new Map(noder.map((x, i) => [x.id, i])), ideal = 60, r0 = 20 * Math.sqrt(n);
  noder.forEach((x, i) => { const v = (i / n) * 2 * Math.PI, r = r0 * (0.6 + (i % 7) * 0.08); x.x = Math.cos(v) * r; x.y = Math.sin(v) * r; });
  for (let it = 0; it < 500; it++) {
    const t = 40 * (1 - it / 500) + 1, dx = new Float64Array(n), dy = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let ax = noder[i].x - noder[j].x, ay = noder[i].y - noder[j].y; const d2 = ax * ax + ay * ay || 0.01, f = (ideal * ideal) / d2;
      ax *= f; ay *= f; dx[i] += ax; dy[i] += ay; dx[j] -= ax; dy[j] -= ay;
    }
    for (const e of kanter) {
      const i = ix.get(e.a), j = ix.get(e.b); const ax = noder[i].x - noder[j].x, ay = noder[i].y - noder[j].y, d = Math.sqrt(ax * ax + ay * ay) || 0.01, f = (d / ideal) * 0.5;
      dx[i] -= ax * f; dy[i] -= ay * f; dx[j] += ax * f; dy[j] += ay * f;
    }
    for (let i = 0; i < n; i++) {
      dx[i] -= noder[i].x * 0.012; dy[i] -= noder[i].y * 0.016;
      const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 0.01, s = Math.min(d, t) / d;
      noder[i].x += dx[i] * s; noder[i].y += dy[i] * s;
    }
  }
  const x0 = Math.min(...noder.map((x) => x.x)), y0 = Math.min(...noder.map((x) => x.y));
  for (const x of noder) { x.x -= x0; x.y -= y0; }
  return { noder, b: Math.max(...noder.map((x) => x.x)), h: Math.max(...noder.map((x) => x.y)) };
}
// Hver sammenhengende gruppe plasseres for seg: den største øverst, de mindre på rekke under.
function plasser(noder, kanter) {
  const rot = new Map(noder.map((x) => [x.id, x.id])), finn = (i) => (rot.get(i) === i ? i : (rot.set(i, finn(rot.get(i))), rot.get(i)));
  for (const e of kanter) rot.set(finn(e.a), finn(e.b));
  const grupper = new Map(); for (const x of noder) { const r = finn(x.id); if (!grupper.has(r)) grupper.set(r, []); grupper.get(r).push(x); }
  const lagt = [...grupper.entries()].map(([r, l]) => plasserGruppe(l, kanter.filter((e) => finn(e.a) === r))).sort((a, b) => b.noder.length - a.noder.length);
  const m = 60, B = Math.max(700, lagt[0].b) + 2 * m; let x = m, y = m, radH = 0;
  for (const g of lagt) {
    if (x > m && x + g.b > B - m) { x = m; y += radH + m; radH = 0; }
    for (const n of g.noder) { n.x += x; n.y += y; }
    x += g.b + m; radH = Math.max(radH, g.h);
    if (g === lagt[0]) { x = m; y += radH + m; radH = 0; }
  }
  return { B, H: y + radH + (radH ? m : 0) };
}
let nett = null;
function nodeLenke(x) {
  if (x.type === 'folkevalgt') return `<a href="#/folkevalgt/${encodeURIComponent(x.personId)}">${esc(x.navn)}</a>`;
  if (x.type === 'kommunalt') return `<a href="#/selskap/${x.orgnr}">${esc(x.navn)}</a>`;
  return x.orgnr ? brreg(x.orgnr, x.navn) : esc(x.navn);
}
const kantTekst = (e) => e.tekster.join(', ') + (e.svak ? ' · kun navnetreff' : '');
function nodeDetalj(id) {
  const x = nett.id.get(id), naboer = [...nett.nb.get(id)].sort((a, b) => etterNavn(a.y, b.y));
  return `<h2>${nodeLenke(x)}</h2><p class="meta">${esc([NODETYPE[x.type], x.eier, x.kommune, `${naboer.length} forbindelse${naboer.length === 1 ? '' : 'r'}`].filter(Boolean).join(' · '))}</p>
  <ul>${naboer.map(({ e, y }) => `<li>${nodeLenke(y)} <span class="meta">– ${esc(kantTekst(e))}${y.type === 'leverandor' ? ` · ${esc(y.kommune)}` : ''}</span></li>`).join('')}</ul>`;
}
const nodeTreff = (x) => !st.q || x.navn.toLowerCase().includes(st.q.toLowerCase());
function nodeListe() {
  const grupper = TYPER.map((t) => [t, nett.synlige.filter((x) => x.type === t && nodeTreff(x)).sort((a, b) => nett.grad(b.id) - nett.grad(a.id) || etterNavn(a, b))]).filter(([, l]) => l.length);
  if (!grupper.length) return '<p class="meta">Ingen treff på søket.</p>';
  return grupper.map(([t, l]) => `<h2>${NODEGRUPPE[t]} <span>${l.length}</span></h2><ul>${l.map((x) => `<li><button type="button" class="velg" data-node="${esc(x.id)}"${x.id === st.node ? ' aria-current="true"' : ''}>${ikon(x)}<span class="nv">${esc(x.navn)}</span><span class="ant" title="Antall forbindelser">${nett.grad(x.id)}</span></button></li>`).join('')}</ul>`).join('');
}
// Én om gangen: den valgte til venstre, det den er knyttet til i midten, og hvem andre som er knyttet dit, til høyre.
const MAKS_ENE = 6;
function tegnFokus() {
  const felt = $('#fokus'); if (!felt || !nett) return;
  const x = nett.id.get(st.node);
  const midt = [...nett.nb.get(x.id)].sort((a, b) => TYPER.indexOf(a.y.type) - TYPER.indexOf(b.y.type) || etterNavn(a.y, b.y));
  const ytre = new Map();
  midt.forEach(({ y }, i) => { for (const { e, y: z } of nett.nb.get(y.id)) if (z.id !== x.id) { if (!ytre.has(z.id)) ytre.set(z.id, { y: z, fra: [] }); ytre.get(z.id).fra.push({ i, e }); } });
  // De som bare er knyttet til én i midten, begrenses, så store styrer ikke fyller hele bildet.
  const hoyre = [...ytre.values()].filter((c) => c.fra.length > 1);
  midt.forEach(({ y }, i) => {
    const ene = [...ytre.values()].filter((c) => c.fra.length === 1 && c.fra[0].i === i).sort((a, b) => (b.y.type === 'folkevalgt') - (a.y.type === 'folkevalgt') || nett.grad(b.y.id) - nett.grad(a.y.id) || etterNavn(a.y, b.y));
    const vis = ene.length > MAKS_ENE + 1 ? MAKS_ENE : ene.length;
    hoyre.push(...ene.slice(0, vis));
    if (ene.length > vis) hoyre.push({ mer: ene.length - vis, y, fra: [{ i, e: {} }] });
  });
  const snitt = (l) => l.reduce((s, v) => s + v, 0) / l.length;
  for (const c of hoyre) c.tyngde = snitt(c.fra.map((f) => f.i)) + (c.mer ? 0.49 : 0);
  hoyre.sort((a, b) => a.tyngde - b.tyngde || etterNavn(a.y, b.y));
  // På smale skjermer står den valgte øverst, med de to andre kolonnene under.
  const B = felt.clientWidth, smal = B < 620, g = smal ? 20 : Math.max(30, Math.min(84, B * 0.075)), fri = smal ? B - 14 - g : B - 2 * g;
  const bA = smal ? B : fri * 0.28, bB = fri * (smal ? 0.52 : 0.38), bC = fri * (smal ? 0.48 : 0.34), xB = smal ? 14 : bA + g, xC = xB + bB + g;
  const stil = (v, b) => `style="left:${v.toFixed(1)}px;width:${b.toFixed(1)}px"`;
  const inni = (n, under) => `${ikon(n)}<span class="nv">${esc(n.navn)}</span><span class="un">${esc(under)}</span>${n.eier ? `<span class="un eierlinje">${esc(n.eier)}</span>` : ''}`;
  const medKontrakt = (n, t) => (n.type === 'leverandor' ? `${t} · ${n.kommune}` : t);
  const knapp = (n, under, v, b) => `<button type="button" class="boks" data-node="${esc(n.id)}" ${stil(v, b)} title="${esc(n.navn)} (${esc(NODETYPE[n.type])})">${inni(n, under)}</button>`;
  felt.innerHTML = `<svg class="buer" aria-hidden="true"></svg>
    <div class="boks valgt" tabindex="-1" data-node="${esc(x.id)}" ${stil(0, bA)}>${inni(x, [NODETYPE[x.type], x.kommune].filter(Boolean).join(' · '))}</div>
    ${midt.map(({ e, y }) => knapp(y, medKontrakt(y, kantTekst(e)), xB, bB)).join('')}
    ${hoyre.map((c) => (c.mer ? `<button type="button" class="boks mer" data-node="${esc(c.y.id)}" ${stil(xC, bC)} title="Vis alle forbindelsene til ${esc(c.y.navn)}">+ ${c.mer} til</button>` : knapp(c.y, medKontrakt(c.y, [...new Set(c.fra.flatMap((f) => f.e.tekster))].join(', ') + (c.fra.every((f) => f.e.svak) ? ' · kun navnetreff' : '')), xC, bC))).join('')}`;
  // Høydene avhenger av tekstbrytingen, så de måles før boksene plasseres.
  const el = [...felt.querySelectorAll('.boks')], elA = el[0], elB = el.slice(1, 1 + midt.length), elC = el.slice(1 + midt.length), luft = 8;
  const y0 = smal ? elA.offsetHeight + 14 : 0;
  let y = y0; const mC = elC.map((k) => { const m = y + k.offsetHeight / 2; k.style.top = `${y}px`; y += k.offsetHeight + luft; return m; });
  const hB = elB.reduce((s, k) => s + k.offsetHeight + luft, 0);
  let bunn = smal ? y0 : Math.max(0, (y - hB) / 2); const toppB = bunn, mB = elB.map((k) => { const m = bunn + k.offsetHeight / 2; k.style.top = `${bunn}px`; bunn += k.offsetHeight + luft; return m; });
  const mA = smal ? elA.offsetHeight / 2 : Math.max(elA.offsetHeight / 2, Math.min(snitt(mB), toppB + 110)); elA.style.top = `${mA - elA.offsetHeight / 2}px`;
  const H = Math.max(y, bunn, mA + elA.offsetHeight / 2 + luft) - luft;
  felt.style.height = `${H}px`;
  const bue = (x1, y1, x2, y2, e, a, b) => { const m = (x1 + x2) / 2; return `<path class="kant${e.svak ? ' svak' : ''}" data-a="${esc(a)}" data-b="${esc(b)}" d="M${x1.toFixed(1)} ${y1.toFixed(1)}C${m.toFixed(1)} ${y1.toFixed(1)} ${m.toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`; };
  const svg = felt.querySelector('.buer'); svg.setAttribute('width', B); svg.setAttribute('height', H); svg.style.width = `${B}px`;
  svg.innerHTML = midt.map(({ e, y: n }, i) => (smal ? `<path class="kant${e.svak ? ' svak' : ''}" data-a="${esc(x.id)}" data-b="${esc(n.id)}" d="M5 ${y0 - 14}V${(mB[i] - 6).toFixed(1)}q0 6 6 6H${xB}"/>` : bue(bA, mA, xB, mB[i], e, x.id, n.id))).join('') + hoyre.map((c, j) => c.fra.map((f) => bue(xB + bB, mB[f.i], xC, mC[j], f.e, midt[f.i].y.id, c.mer ? '' : c.y.id)).join('')).join('');
  $('#graf-detalj').innerHTML = nodeDetalj(x.id);
}
function tegnAlle() {
  const noder = nett.synlige, { B, H } = plasser(noder, nett.mellom);
  const merk = (x) => x.type === 'kommunalt' || (st.q && nodeTreff(x));
  const kort = (t) => (t.length > 26 ? t.slice(0, 24) + '…' : t);
  return `<div class="zoom"><button type="button" data-zoom="-1" aria-label="Zoom ut">−</button><button type="button" data-zoom="1" aria-label="Zoom inn">+</button><span class="meta">Velg en node for å se den alene.</span></div>
  <div class="graf"><svg id="graf" viewBox="0 0 ${B} ${H}" role="img" aria-label="Nettverk av forbindelser. Samme innhold finnes i tabellen under.">
    <g>${nett.mellom.map((e) => { const a = nett.id.get(e.a), b = nett.id.get(e.b); return `<line class="kant${e.svak ? ' svak' : ''}" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/>`; }).join('')}</g>
    <g>${noder.map((x) => `<g class="node n-${x.type}${nodeTreff(x) ? '' : ' dempet'}" data-node="${esc(x.id)}" style="transform:translate(${x.x.toFixed(1)}px,${x.y.toFixed(1)}px) scale(var(--ns,1))" tabindex="0" role="button" aria-label="${esc(x.navn)}, ${esc(NODETYPE[x.type])}"><title>${esc(x.navn)} (${esc(NODETYPE[x.type])})</title><circle class="treffflate" r="14"/>${form(x)}<text class="${merk(x) ? 'fast' : ''}" y="-11" text-anchor="middle">${esc(kort(x.navn))}</text></g>`).join('')}</g>
  </svg></div>`;
}
function settZoom(steg = 0) {
  const svg = $('#graf'); if (!svg) return;
  const boks = svg.parentElement, fx = (boks.scrollLeft + boks.clientWidth / 2) / boks.scrollWidth, fy = (boks.scrollTop + boks.clientHeight / 2) / boks.scrollHeight;
  st.zoom = Math.max(1, Math.min(5, st.zoom * 1.5 ** steg));
  svg.style.width = `${st.zoom * 100}%`;
  // Tegnene holdes omtrent like store på skjermen uansett hvor stort nettet er, og navnene vises når det er plass.
  const skala = svg.viewBox.baseVal.width / svg.getBoundingClientRect().width; svg.style.setProperty('--ns', Math.min(skala, 3).toFixed(2)); svg.classList.toggle('naer', skala < 2);
  if (steg) { boks.scrollLeft = fx * boks.scrollWidth - boks.clientWidth / 2; boks.scrollTop = fy * boks.scrollHeight - boks.clientHeight / 2; }
}
visninger.forbindelser = (valgt) => {
  nett = lagNett();
  // Lenker fra indikatorene peker rett på én person. Adressen ryddes etterpå, så senere valg i visningen ikke overstyres.
  if (valgt) { if (nett.nb.has(valgt)) { st.node = valgt; st.modus = 'fokus'; } history.replaceState(null, '', '#/forbindelser'); }
  if (!nett.synlige.length) return `<h1>Forbindelser</h1>${tom('Ingen forbindelser binder flere personer eller virksomheter sammen i denne kommunen.')}`;
  if (!nett.nb.has(st.node)) st.node = [...nett.synlige].sort((a, b) => (b.type === 'folkevalgt') - (a.type === 'folkevalgt') || nett.grad(b.id) - nett.grad(a.id) || etterNavn(a, b))[0].id;
  const fokus = st.modus !== 'alle';
  return `<h1>Forbindelser</h1>
  <p class="ingress">Personer og virksomheter som er knyttet sammen gjennom verv, roller og eierskap. Bare det som binder minst to andre sammen, eller som en indikator peker på, er tatt med. Velg et navn for å se hva det er knyttet til, og hvem andre som er knyttet til det samme.</p>
  <div class="filter" role="group" aria-label="Visning"><button type="button" data-modus="fokus" aria-pressed="${fokus}">Én om gangen</button><button type="button" data-modus="alle" aria-pressed="${!fokus}">Hele nettet (${nett.synlige.length})</button></div>
  <div class="graf-tegn">${TYPER.filter((t) => nett.synlige.some((x) => x.type === t)).map((t) => `<span>${ikon({ type: t })}${esc(NODETYPE[t])}</span>`).join('')}<span><svg width="26" height="16" aria-hidden="true"><line x1="1" y1="8" x2="25" y2="8" class="kant svak"/></svg>Kun navnetreff</span></div>
  ${fokus ? `<div class="forb"><div class="forb-liste" id="forb-liste" aria-label="Personer og virksomheter">${nodeListe()}</div>
    <div class="forb-felt"><div id="fokus" class="fokus"></div><div id="graf-detalj" class="kort" aria-live="polite"></div></div></div>` : tegnAlle()}
  <details class="graf-tabell"><summary>Vis alle forbindelsene som tabell (${nett.kanter.length})</summary><div class="tabell"><table><thead><tr><th>Fra</th><th>Til</th><th>Forbindelse</th></tr></thead><tbody>
  ${nett.kanter.map((e) => `<tr><td>${nodeLenke(nett.id.get(e.a))}</td><td>${nodeLenke(nett.id.get(e.b))}</td><td>${esc(e.tekster.join(', '))}${e.svak ? ' <span class="brikke">Kun navnetreff</span>' : ''}</td></tr>`).join('')}
  </tbody></table></div></details>
  <p class="liten">En forbindelse er en registrert opplysning, ikke en påstand om noe ulovlig. Personer i kommunalt eide selskaper er koblet på navn, og kan i enkelte tilfeller være forvekslet med andre med samme navn.</p>`;
};
function velgNode(id, fraFelt) {
  if (!nett?.nb.has(id)) return;
  st.node = id;
  if (st.modus === 'alle') { st.modus = 'fokus'; tegn(); $('#fokus')?.scrollIntoView({ block: 'nearest' }); return; }
  tegnFokus();
  for (const k of document.querySelectorAll('#forb-liste .velg')) { if (k.dataset.node === id) k.setAttribute('aria-current', 'true'); else k.removeAttribute('aria-current'); }
  if (fraFelt) $('#fokus .valgt').focus({ preventScroll: true }); else $('.forb-felt').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
document.addEventListener('click', (h) => {
  const m = h.target.closest?.('[data-modus]'); if (m) { st.modus = m.dataset.modus; tegn(); return; }
  const z = h.target.closest?.('[data-zoom]'); if (z) { settZoom(+z.dataset.zoom); return; }
  const g = h.target.closest?.('button[data-node], #graf .node'); if (g) velgNode(g.dataset.node, !!g.closest('#fokus'));
});
document.addEventListener('keydown', (h) => { const g = h.target.closest?.('#graf .node'); if (g && (h.key === 'Enter' || h.key === ' ')) { h.preventDefault(); velgNode(g.dataset.node); } });
// Fremhev strekene til boksen pekeren eller tastaturfokus står på.
const fremhev = (h) => {
  const felt = $('#fokus'), id = h.type.endsWith('out') ? null : h.target.closest?.('#fokus .boks[data-node]')?.dataset.node;
  if (felt) for (const p of felt.querySelectorAll('.kant')) p.classList.toggle('aktiv', !!id && (p.dataset.a === id || p.dataset.b === id));
};
for (const t of ['pointerover', 'pointerout', 'focusin', 'focusout']) document.addEventListener(t, fremhev);
let breddeVent; addEventListener('resize', () => { clearTimeout(breddeVent); breddeVent = setTimeout(tegnFokus, 150); });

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
function sakstreffRad(t, holdepunkt = false) {
  const p = person(t.personId);
  let status = t.habilitet === 'inhabil' ? 'Erklært inhabil eller fratrådte' : t.habilitet ? PROTUTFALL[t.habilitet] : t.tilStede ? (t.gjelderVirksomheten ? '<span class="brikke">Møtte, ingen vurdering protokollert</span>' : 'Møtte; virksomheten bare omtalt') : 'Står ikke som møtt';
  if (holdepunkt) status = [t.iTittel ? 'Virksomheten står i sakstittelen' : `Virksomheten er nevnt ${t.antallOmtaler} ganger`, t.inhabilIAndreSaker ? `<strong>protokollert inhabil i ${t.inhabilIAndreSaker} andre sak${t.inhabilIAndreSaker > 1 ? 'er' : ''} om samme virksomhet</strong>` : null].filter(Boolean).join('; ') + (t.omtale ? `<br><span class="meta">«… ${esc(t.omtale)} …»</span>` : '');
  return `<tr><td style="white-space:nowrap">${dato(t.dato)}</td><td>${esc(t.utvalg)}<br><span class="meta">Sak ${esc(t.sak)}: ${lenke(t.url, t.tittel || 'protokoll')}</span></td><td>${p ? `<a href="#/folkevalgt/${encodeURIComponent(p.id)}">${esc(p.navn)}</a>` : ''}</td><td>${brreg(t.orgnr, t.selskap)}<br><span class="meta">${esc(String(t.rolle).toLowerCase())}</span></td><td>${status}</td></tr>`;
}
visninger.moter = () => {
  const k = data.kommuner.find((x) => x.knr === st.knr);
  const v = iKommune(data.habilitetsvurderinger ?? []).filter((x) => treff(x.utvalg, x.tittel, x.tekst, ...(x.personer ?? []).map((y) => person(y.id)?.navn))).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  const s = iKommune(data.sakstreff ?? []).filter((x) => treff(x.utvalg, x.tittel, x.selskap, person(x.personId)?.navn)).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  if (!k.protokoller?.antall) return `<h1>Møter</h1>${tom('Møteprotokollene er ikke lest for denne kommunen ennå.')}`;
  return `<h1>Møter</h1>
  <p class="ingress">${k.protokoller.antall} møteprotokoller siden ${dato(k.protokoller.fra)} er lest maskinelt. Her står det som er protokollert om habilitet, og saker som nevner en virksomhet der en folkevalgt har en rolle som gjør vedkommende inhabil når virksomheten er part.</p>
  ${(() => { const u = s.filter((t) => t.tilStede && !t.habilitet && t.gjelderVirksomheten && !t.tilknytning);
    return `<h2>Møtte i sak om virksomhet de har rolle i, uten protokollert habilitetsvurdering (${u.length})</h2>
    ${u.length ? `<div class="tabell"><table><thead><tr><th>Dato</th><th>Møte og sak</th><th>Folkevalgt</th><th>Virksomhet</th><th>Holdepunkt</th></tr></thead><tbody>${u.map((t) => sakstreffRad(t, true)).join('')}</tbody></table></div>
    <p class="liten">Her burde habiliteten trolig vært vurdert: saken ser ut til å gjelde virksomheten, den folkevalgte står som møtt, og protokollen sier ingenting om habilitet for vedkommende. Det er et maskinelt treff. Les protokollen før du konkluderer.</p>` : tom('Ingen slike saker funnet i protokollene som er lest.')}`; })()}
  <h2>Alle saker som nevner en virksomhet der en folkevalgt har rolle (${s.length})</h2>
  ${s.length ? `<div class="tabell"><table><thead><tr><th>Dato</th><th>Møte og sak</th><th>Folkevalgt</th><th>Virksomhet</th><th>Habilitet i protokollen</th></tr></thead><tbody>${s.map(sakstreffRad).join('')}</tbody></table></div>
  <p class="liten">At en virksomhet er nevnt i en sak, betyr ikke at den er part. «Møtte» betyr at navnet står i frammøtelisten først i protokollen.</p>` : tom('Ingen slike saker funnet.')}
  <h2>Protokollerte habilitetsvurderinger (${v.length})</h2>
  ${v.length ? `<ul class="liste">${v.map(vurderingKort).join('')}</ul>` : tom('Ingen habilitetsvurderinger funnet i protokollene.')}
  <p class="liten">Utvalg som er lest: ${esc((k.protokoller.utvalg ?? []).join(', '))}. Kontrollutvalget og protokoller unntatt offentlighet er ikke med. Teksten er hentet automatisk fra PDF-filer og kan være feil delt opp; les alltid protokollen.</p>`;
};

// ---------- Økonomi: kommunens regnskapstall fra SSB (KOSTRA) ----------
const tall = (v, des = 0) => (v == null ? '–' : new Intl.NumberFormat('nb-NO', { minimumFractionDigits: des, maximumFractionDigits: des }).format(v).replace('-', '−'));
const pst = (v) => (v == null ? '–' : `${tall(v, 1)} %`);
const mill = (v) => (v == null ? '–' : Math.abs(v) >= 1e6 ? `${tall(v / 1e6, 2)} mrd. kr` : `${tall(v / 1e3, Math.abs(v) < 1e5 ? 1 : 0)} mill. kr`); // v er i 1000 kr
const pene = (min, maks, n = 4) => { const r = (maks - min) / n || 1, p = 10 ** Math.floor(Math.log10(r)), s = [1, 2, 2.5, 5, 10].find((m) => m * p >= r) * p; const ut = []; for (let v = Math.floor(min / s) * s; v < maks + s - 1e-9; v += s) ut.push(+v.toFixed(6)); return ut; };
const tips = (linjer) => esc(linjer.filter(Boolean).join('\n'));

function linjediagram(n, o, navn) {
  const B = 340, H = 190, v = 34, h = 46, t = 12, b = 24, N = o.aar.length;
  const serier = [['landet', 'Landet uten Oslo', n.landet], ['gruppe', o.gruppe?.navn, n.gruppe], ['kommune', navn, n.kommune]].filter((x) => x[2]?.some((y) => y != null));
  const alle = serier.flatMap((x) => x[2]).filter((y) => y != null);
  const ticks = pene(Math.min(0, ...alle), Math.max(0, ...alle, n.anbefalt ?? 0)), y0 = ticks[0], y1 = ticks.at(-1);
  const x = (i) => v + (N > 1 ? (i * (B - v - h)) / (N - 1) : (B - v - h) / 2), y = (w) => t + ((y1 - w) * (H - t - b)) / (y1 - y0);
  const sti = (d) => { let ut = '', penn = false; d.forEach((w, i) => { if (w == null) { penn = false; return; } ut += `${penn ? 'L' : 'M'}${x(i).toFixed(1)} ${y(w).toFixed(1)}`; penn = true; }); return ut; };
  const sist = n.kommune.findLastIndex((w) => w != null), kol = (B - v - h) / Math.max(N - 1, 1);
  return `<figure class="dia"><figcaption><strong>${esc(n.navn)}</strong><span class="meta"> i prosent av brutto driftsinntekter</span></figcaption>
  <svg viewBox="0 0 ${B} ${H}" role="img" aria-label="${esc(`${n.navn} for ${navn}, ${o.aar[0]} til ${o.aar.at(-1)}. Tallene står i tabellen under diagrammene.`)}">
    ${ticks.map((w) => `<line class="rutenett${w === 0 ? ' null' : ''}" x1="${v}" x2="${B - h}" y1="${y(w).toFixed(1)}" y2="${y(w).toFixed(1)}"/><text class="akse" x="${v - 6}" y="${(y(w) + 3.5).toFixed(1)}" text-anchor="end">${tall(w, Number.isInteger(w) ? 0 : 1)}</text>`).join('')}
    ${n.anbefalt != null ? `<line class="anbefalt" x1="${v}" x2="${B - h}" y1="${y(n.anbefalt).toFixed(1)}" y2="${y(n.anbefalt).toFixed(1)}"/>` : ''}
    ${o.aar.map((a, i) => (i === 0 || i === N - 1 || (N > 6 && i % 5 === 0 && N - 1 - i > 2) ? `<text class="akse" x="${x(i).toFixed(1)}" y="${H - 7}" text-anchor="middle">${esc(a)}</text>` : '')).join('')}
    ${serier.map(([id, , d]) => `<path class="serie s-${id}" d="${sti(d)}"/>`).join('')}
    ${sist >= 0 ? `<circle class="punkt s-kommune" cx="${x(sist).toFixed(1)}" cy="${y(n.kommune[sist]).toFixed(1)}" r="4.5"/><text class="verdi" x="${(x(sist) + 8).toFixed(1)}" y="${(y(n.kommune[sist]) + 4).toFixed(1)}">${tall(n.kommune[sist], 1)}</text>` : ''}
    ${o.aar.map((a, i) => `<g class="kol" data-tips="${tips([a, ...[...serier].reverse().map(([, nv, d]) => (d[i] == null ? '' : `${nv}: ${pst(d[i])}`)), n.anbefalt != null ? `Anbefalt minst: ${tall(n.anbefalt, 2)} %` : ''])}"><rect x="${(x(i) - kol / 2).toFixed(1)}" y="0" width="${kol.toFixed(1)}" height="${H}"/><line class="sikt" x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${t}" y2="${H - b}"/>${serier.map(([id, , d]) => (d[i] == null ? '' : `<circle class="punkt s-${id}" cx="${x(i).toFixed(1)}" cy="${y(d[i]).toFixed(1)}" r="4"/>`)).join('')}</g>`).join('')}
  </svg><p class="liten">${esc(n.forklaring)}</p></figure>`;
}

function tjenestediagram(tj, o, navn) {
  const alle = tj.rader.flatMap((r) => [r.perInnbygger, r.landetPerInnbygger, r.gruppePerInnbygger]).filter((w) => w != null);
  const min = Math.min(0, ...alle), maks = Math.max(0, ...alle), pos = (w) => ((w - min) / (maks - min)) * 100;
  return `<div class="stolper" role="img" aria-label="Netto driftsutgifter per innbygger etter tjenesteområde. Tallene står i tabellen under.">${tj.rader.map((r) => {
    const a = pos(Math.min(0, r.perInnbygger)), bredde = Math.abs(pos(r.perInnbygger) - pos(0));
    return `<div class="rad" data-tips="${tips([r.navn, `${navn}: ${tall(r.perInnbygger)} kr per innbygger (${mill(r.belop)})`, r.gruppePerInnbygger == null ? '' : `${o.gruppe.navn}: ${tall(r.gruppePerInnbygger)} kr`, r.landetPerInnbygger == null ? '' : `Landet uten Oslo: ${tall(r.landetPerInnbygger)} kr`])}">
      <span class="nv">${esc(r.navn)}</span>
      <span class="spor"><i class="null" style="left:${pos(0).toFixed(2)}%"></i><i class="stolpe${r.perInnbygger < 0 ? ' neg' : ''}" style="left:${a.toFixed(2)}%;width:${bredde.toFixed(2)}%"></i>${r.landetPerInnbygger == null ? '' : `<i class="m-landet" style="left:${pos(r.landetPerInnbygger).toFixed(2)}%"></i>`}${r.gruppePerInnbygger == null ? '' : `<i class="m-gruppe" style="left:${pos(r.gruppePerInnbygger).toFixed(2)}%"></i>`}</span>
      <span class="vd">${tall(r.perInnbygger)} kr</span></div>`; }).join('')}</div>`;
}

// Kommuneloven § 28-1 første ledd: grunnlagene for å bli ført i ROBEK.
const ROBEK = { a: 'driftsbudsjettet er vedtatt med merforbruk', b: 'driftsdelen i økonomiplanen er vedtatt med merforbruk', c: 'et merforbruk skal dekkes inn over flere enn to år etter at det oppsto', d: 'oppsamlet merforbruk er større enn tre prosent av driftsinntektene', e: 'økonomiplanen eller årsbudsjettet ikke er vedtatt innen fristen', f: 'årsregnskapet ikke er vedtatt innen fristen', g: 'departementet har fattet vedtak etter inndelingslova § 16 a' };
function robekBoks(k) {
  const r = k.robek;
  if (!r) return '';
  const grunn = r.hjemmel.map((b) => (ROBEK[b] ? `${ROBEK[b]} (bokstav ${b})` : `bokstav ${b}`)).join('; ');
  return `<div class="merknad"><p><strong>${r.registrert ? 'Står i ROBEK.' : 'Står ikke i ROBEK.'}</strong> ${r.registrert
    ? `${esc(k.navn)} kommune er ført i registeret over kommuner i økonomisk ubalanse${grunn ? `, fordi ${esc(grunn)}` : ''}. Kommunen må da ha statlig godkjenning for å ta opp lån og inngå langsiktige leieavtaler.`
    : `${esc(k.navn)} kommune er ikke blant kommunene i registeret over kommuner i økonomisk ubalanse.`}
    <span class="meta">Etter ${lenke(r.kilde, 'departementets liste')} per ${dato(r.oppdatert)}, lagt inn for hånd. Grunnlagene står i ${lenke('https://lovdata.no/lov/2018-06-22-83/§28-1', 'kommuneloven § 28-1')}.</span></p></div>`;
}
function okonomiFliser(k, lenket) {
  const o = k.okonomi, i = o.aar.length - 1, aaret = o.aar[i], nt = (id) => o.nokkeltall.find((x) => x.id === id), ht = (id) => o.hovedtall.find((x) => x.id === id);
  const flis = (verdi, tekst, under) => `<${lenket ? 'a href="#/okonomi"' : 'div'}><b>${verdi}</b><span>${esc(tekst)}${under ? `<br>${esc(under)}` : ''}</span></${lenket ? 'a' : 'div'}>`;
  return `<div class="tall">
    ${flis(mill(ht('driftsinntekter')?.belop[i]), `brutto driftsinntekter i ${aaret}`, `${tall(ht('driftsinntekter')?.perInnbygger[i])} kr per innbygger`)}
    ${flis(pst(nt('netto_driftsresultat')?.kommune[i]), 'netto driftsresultat', `landet uten Oslo: ${pst(nt('netto_driftsresultat')?.landet[i])}`)}
    ${flis(pst(nt('disposisjonsfond')?.kommune[i]), 'disposisjonsfond, av driftsinntektene', `landet uten Oslo: ${pst(nt('disposisjonsfond')?.landet[i])}`)}
    ${flis(`${tall(ht('netto_laanegjeld')?.perInnbygger[i])} kr`, 'netto lånegjeld per innbygger', `landet uten Oslo: ${tall(ht('netto_laanegjeld')?.landetPerInnbygger[i])} kr`)}
  </div>`;
}
function okonomiTegnforklaring(k) {
  const o = k.okonomi, strek = (kl) => `<svg width="26" height="12" aria-hidden="true"><line x1="1" y1="6" x2="25" y2="6" class="${kl}"/></svg>`;
  return `<div class="graf-tegn"><span>${strek('serie s-kommune')}${esc(k.navn)}</span>${o.gruppe ? `<span>${strek('serie s-gruppe')}${esc(o.gruppe.navn)}</span>` : ''}<span>${strek('serie s-landet')}Landet uten Oslo</span>${o.nokkeltall.some((n) => n.anbefalt != null) ? `<span>${strek('anbefalt')}Anbefalt nivå</span>` : ''}</div>`;
}
visninger.okonomi = () => {
  const k = data.kommuner.find((x) => x.knr === st.knr), o = k.okonomi;
  if (!o) return `<h1>Økonomi</h1>${robekBoks(k)}${tom('Regnskapstall er ikke hentet for denne kommunen ennå.')}`;
  const i = o.aar.length - 1, aaret = o.aar[i];
  const vis = o.aar.map((_, j) => j).slice(-6);
  const tj = o.tjenester;
  return `<h1>Økonomi</h1>
  <p class="ingress">Regnskapstallene ${esc(k.navn)} kommune har rapportert til Statistisk sentralbyrå (KOSTRA) for ${esc(o.aar[0])}–${esc(aaret)}. Tallene gjelder kommunekonsernet, altså kommunen medregnet kommunale foretak og kommunens andel av interkommunale selskaper.</p>
  ${o.brudd ? `<div class="merknad"><p>${o.brudd.type === 'sammenslaaing' ? `${esc(k.navn)} kommune ble slått sammen av ${esc(o.brudd.av.join(', ').replace(/, ([^,]*)$/, ' og $1'))} i ${o.brudd.aar}.` : `Kommunegrensene ble endret i ${o.brudd.aar}.`} Tall fra før ${o.brudd.aar} er ikke sammenlignbare og er utelatt.</p></div>` : ''}
  ${robekBoks(k)}
  ${okonomiFliser(k)}
  <h2>Utvikling i nøkkeltallene</h2>
  ${okonomiTegnforklaring(k)}
  <div class="diagrammer">${o.nokkeltall.map((n) => linjediagram(n, o, k.navn)).join('')}</div>
  <details class="graf-tabell"><summary>Vis nøkkeltallene som tabell</summary><div class="tabell"><table><thead><tr><th>Prosent av brutto driftsinntekter</th>${o.aar.map((a) => `<th class="num">${esc(a)}</th>`).join('')}</tr></thead><tbody>
  ${o.nokkeltall.map((n) => [[k.navn, n.kommune], [o.gruppe?.navn, n.gruppe], ['Landet uten Oslo', n.landet]].filter((x) => x[1]).map(([nv, d], j) => `<tr><td>${j ? `<span class="meta">${esc(nv)}</span>` : `<strong>${esc(n.navn)}</strong>, ${esc(nv)}`}</td>${d.map((w) => `<td class="num">${tall(w, 1)}</td>`).join('')}</tr>`).join('')).join('')}
  </tbody></table></div></details>
  ${o.gruppe ? `<p class="liten">${esc(o.gruppe.navn)} er SSBs gruppe av kommuner med omtrent samme folketall og økonomiske rammebetingelser. Gruppeinndelingen ble lagt om i 2020, så gruppetallene før og etter er ikke helt sammenlignbare.</p>` : ''}
  <h2>Hovedtall</h2>
  <div class="tabell"><table><thead><tr><th>Mill. kr</th>${vis.map((j) => `<th class="num">${esc(o.aar[j])}</th>`).join('')}<th class="num">Kr per innbygger ${esc(aaret)}</th><th class="num">Landet uten Oslo</th></tr></thead><tbody>
  ${o.hovedtall.filter((x) => x.belop.some((w) => w != null)).map((x) => `<tr><td>${esc(x.navn)}</td>${vis.map((j) => `<td class="num">${x.belop[j] == null ? '–' : tall(x.belop[j] / 1000, 1)}</td>`).join('')}<td class="num">${tall(x.perInnbygger[i])}</td><td class="num">${tall(x.landetPerInnbygger[i])}</td></tr>`).join('')}
  </tbody></table></div>
  ${tj ? `<h2>Hva pengene går til (${esc(tj.aar)})</h2>
  <p class="ingress">Netto driftsutgifter per innbygger etter tjenesteområde, altså utgiftene fratrukket inntektene som hører til tjenesten, som brukerbetaling og øremerkede tilskudd. Selvkostområder som vann og avløp kan derfor bli negative.</p>
  <div class="graf-tegn"><span><i class="tegn-stolpe"></i>${esc(k.navn)}</span>${o.gruppe ? `<span><i class="m-gruppe tegn-m"></i>${esc(o.gruppe.navn)}</span>` : ''}<span><i class="m-landet tegn-m"></i>Landet uten Oslo</span></div>
  ${tjenestediagram(tj, o, k.navn)}
  <details class="graf-tabell"><summary>Vis tjenesteområdene som tabell</summary><div class="tabell"><table><thead><tr><th>Tjenesteområde</th><th class="num">Mill. kr</th><th class="num">Kr per innbygger</th>${o.gruppe ? `<th class="num">${esc(o.gruppe.navn)}</th>` : ''}<th class="num">Landet uten Oslo</th></tr></thead><tbody>
  ${tj.rader.map((r) => `<tr><td>${esc(r.navn)}</td><td class="num">${tall(r.belop / 1000, 1)}</td><td class="num">${tall(r.perInnbygger)}</td>${o.gruppe ? `<td class="num">${tall(r.gruppePerInnbygger)}</td>` : ''}<td class="num">${tall(r.landetPerInnbygger)}</td></tr>`).join('')}
  </tbody></table></div></details>` : ''}
  <p class="liten">Kilde: ${data.demo ? esc(o.kilde.navn) : `${esc(o.kilde.navn)}, tabell ${o.kilde.tabeller.map((nr) => lenke(`https://www.ssb.no/statbank/table/${nr}`, nr)).join(', ')}`}${o.kilde.oppdatert ? `, sist oppdatert av SSB ${dato(o.kilde.oppdatert)}` : ''}. Tallene er kommunens egne innrapporterte regnskapstall og kan avvike fra årsregnskapet kommunestyret har vedtatt.</p>`;
};
// Svevende forklaring for diagrammene. Innholdet settes som ren tekst.
const tipsEl = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'tips', hidden: true }));
document.addEventListener('pointermove', (h) => {
  const el = h.target.closest?.('[data-tips]');
  if (!el) { tipsEl.hidden = true; return; }
  const [tittel, ...rest] = el.dataset.tips.split('\n');
  tipsEl.replaceChildren(Object.assign(document.createElement('strong'), { textContent: tittel }), ...rest.map((r) => Object.assign(document.createElement('span'), { textContent: r })));
  tipsEl.hidden = false;
  const b = tipsEl.offsetWidth, x = h.clientX + 14 + b > innerWidth ? h.clientX - 14 - b : h.clientX + 14;
  tipsEl.style.transform = `translate(${Math.max(4, x)}px, ${Math.max(4, h.clientY - tipsEl.offsetHeight - 10)}px)`;
});
document.addEventListener('pointerleave', () => { tipsEl.hidden = true; });

// ---------- Lovkrav: Menons kartlegging av lovpålagte oppgaver ----------
const andel = (v) => (v == null ? '–' : `${tall(v * 100)} %`);
visninger.lovkrav = () => {
  const k = data.kommuner.find((x) => x.knr === st.knr), l = k.lovoppfyllelse;
  if (!l) return `<h1>Lovpålagte oppgaver</h1>${tom('Kartleggingen av lovpålagte oppgaver er ikke lagt inn for denne kommunen.')}`;
  const vurdering = (v) => (v == null ? '<span class="meta">Mangler data</span>' : v >= 0.9995 ? 'Oppfylt' : v <= 0.0005 ? '<span class="brikke">Ikke oppfylt</span>' : `Delvis, ${andel(v)}`);
  return `<h1>Lovpålagte oppgaver</h1>
  <p class="ingress">Hvor godt ${esc(k.navn)} kommune oppfylte et utvalg lovkrav i ${l.aar}, slik Menon Economics målte det i kartleggingen som lå til grunn for Generalistkommuneutvalgets arbeid. Kartleggingen bygger på indikatorer fra offentlig statistikk på ${l.sektorer.length} områder.</p>
  <div class="merknad"><p><strong>Indeksen er ikke en dom over kommunen.</strong> Den viser hvordan kommunen kom ut på de lovkravene som lar seg måle med statistikk, ikke alle lovkrav. Tallene er fra ${l.aar} og kan være endret siden.</p></div>
  <div class="tall">
    <div><b>${andel(l.total)}</b><span>samlet lovoppfyllelse i ${l.aar}${l.total == null ? '<br>for lite data til en samlet indeks' : ''}</span></div>
    <div><b>${l.rang ? `${l.rang} av ${l.antall}` : '–'}</b><span>plassering blant kommunene med nok data til en samlet indeks<br>medianen er ${andel(l.median)}</span></div>
    <div><b>${andel(l.forventet)}</b><span>forventet ut fra kommunens kjennetegn<br>folketall, sentralitet, inntekter med mer</span></div>
  </div>
  <h2>Etter område</h2>
  <div class="graf-tegn"><span><i class="tegn-stolpe"></i>${esc(k.navn)}</span><span><i class="m-landet tegn-m"></i>Medianen blant kommunene</span></div>
  <div class="stolper" role="img" aria-label="Lovoppfyllelse etter område. Tallene står i tabellene under.">${l.sektorer.map((s) => `<div class="rad" data-tips="${tips([s.navn, `${k.navn}: ${andel(s.indeks)}`, `Medianen blant kommunene: ${andel(s.median)}`, s.dekning != null && s.dekning < 0.9995 ? `Kommunen har data for ${andel(s.dekning)} av indikatorene` : ''])}">
      <span class="nv">${esc(s.navn)}</span>
      <span class="spor"><i class="null" style="left:0"></i>${s.indeks == null ? '' : `<i class="stolpe" style="left:0;width:${(s.indeks * 100).toFixed(1)}%"></i>`}${s.median == null ? '' : `<i class="m-landet" style="left:${(s.median * 100).toFixed(1)}%"></i>`}</span>
      <span class="vd">${andel(s.indeks)}</span></div>`).join('')}</div>
  <h2>Indikatorene</h2>
  ${l.sektorer.map((s) => `<details class="graf-tabell"${s.indeks != null && s.indeks < 0.9995 ? ' open' : ''}><summary>${esc(s.navn)} (${andel(s.indeks)})</summary><div class="tabell"><table><thead><tr><th>Indikator</th><th>Menons vurdering</th><th>Datakilde</th></tr></thead><tbody>
  ${s.indikatorer.map((i) => `<tr><td>${esc(i.navn)}</td><td style="white-space:nowrap">${vurdering(i.verdi)}</td><td class="meta">${esc(i.kilde ?? '–')}</td></tr>`).join('')}
  </tbody></table></div></details>`).join('')}
  <p class="liten">«Oppfylt» betyr at kommunen nådde terskelen Menon satte for indikatoren, også når indikatoren er formulert som et brudd. Kilde: ${lenke(l.kilde.url, l.kilde.tittel)}, laget som grunnlag for ${lenke(l.kilde.nou, 'Generalistkommuneutvalget (NOU 2023: 9)')}. Tallene er hentet fra Excel-modellen Menon laget for Kommunal- og distriktsdepartementet. Der er en kodefeil rettet, så totalindeksen for 19 kommuner avviker marginalt fra vedlegg 4 i utvalgets rapport. Kartleggingen bruker kommuneinndelingen fra 2020.</p>`;
};

function tegn() {
  const [, navn = 'oversikt', arg] = location.hash.split('/');
  const vis = visninger[navn] ?? visninger.oversikt;
  $('#innhold').innerHTML = vis(arg ? decodeURIComponent(arg) : undefined);
  tegnFokus(); settZoom();
  const ant = { indikatorer: iKommune(data.indikatorer).length, folkevalgte: iKommune(data.folkevalgte).length, selskaper: iKommune(data.kommunaleSelskaper).length, kontrakter: iKommune(data.kontrakter).length, saker: iKommune(data.saker).length };
  const aktiv = navn === 'folkevalgt' ? 'folkevalgte' : navn === 'selskap' ? 'selskaper' : visninger[navn] ? navn : 'oversikt';
  $('#nav').innerHTML = [['oversikt', 'Oversikt'], ['indikatorer', 'Indikatorer'], ['saker', 'Saker'], ['folkevalgte', 'Folkevalgte'], ['selskaper', 'Selskaper'], ['moter', 'Møter'], ['forbindelser', 'Forbindelser'], ['kontrakter', 'Kontrakter'], ['okonomi', 'Økonomi'], ['lovkrav', 'Lovkrav'], ['metode', 'Metode']]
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
