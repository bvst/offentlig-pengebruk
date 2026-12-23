# Offentlig pengebruk

Innsynsløsning som viser mulige interessekonflikter og dokumenterte regelbrudd i kommunene.

1. **Indikatorer:** kobler folkevalgtes registrerte roller (Brønnøysund) mot selskaper som har
   vunnet kunngjorte kontrakter med kommunen (Doffin).
2. **Kommunalt eide selskaper:** henter styre og ledelse over tid fra Brønnøysunds kunngjøringer og
   flagger personer med eget foretak på selskapets adresse eller i nærliggende bransje, og samme
   etternavn i ledelse og styre. Hver indikator er datert, slik at den kan etterprøves mot kjente saker.
3. **Dokumenterte saker:** KOFA-avgjørelser hentes automatisk. Dommer, lovlighetskontroller og
   revisjonsrapporter registreres manuelt, alltid med kilde.
4. **Kommuneøkonomi:** regnskapstall fra SSB (KOSTRA) per kommune: netto driftsresultat, disposisjonsfond,
   lånegjeld, investeringer og utgifter per tjenesteområde, sammenlignet med landet og KOSTRA-gruppen.
5. **Lovpålagte oppgaver:** Menons kartlegging av hvor godt kommunene oppfylte et utvalg lovkrav i 2020.

Kommuner som er lagt inn: pilotene Sigdal (3332), Lillestrøm (3205) og Rælingen (3224), og de førti minste
kommunene etter folketall: Utsira (1151), Modalen (4629), Røyrvik (5043), Træna (1835), Røst (1856),
Vevelstad (1816), Fedje (4633), Kvitsøy (1144), Leka (5052), Værøy (1857), Solund (4636), Tydal (5033),
Namsskogan (5044), Loppa (5614), Berlevåg (5630), Nesseby (5636), Åseral (4224), Bokn (1145), Osen (5020),
Moskenes (1874), Eidfjord (4619), Hasvik (5616), Lavangen (5518), Gamvik (5626), Beiarn (1839), Bykle (4222),
Gratangen (5516), Dyrøy (5528), Måsøy (5618), Flatanger (5049), Ulvik (4620), Flå (3320), Kvænangen (5546), Rødøy (1836), Bygland (4220),
Vega (1815), Valle (4221), Høylandet (5046), Flakstad (1859) og Lebesby (5624). Nye kommuner legges inn fra de minste og oppover, se «Legge inn en ny kommune».

## Bruk

Krever Node 22 eller nyere. Ingen avhengigheter å installere.

```bash
npm run hent -- --kommune 3332,3205,3224   # henter kontrakter, KOFA-saker og roller
npm run hent -- --kommune 3332 --slettede   # tar også med roller i oppløste/slettede selskaper (tregt i store kommuner)
npm run bygg                               # lager site/data/data.json
npm run hent -- --kommune 3332 --bare-okonomi   # henter bare regnskapstallene fra SSB
npm run bygg -- --bare-okonomi             # bytter ut økonomitallene i en ferdig bygget data.json
npm start                                  # http://localhost:8080
npm test
npm run demo                               # bygger siden med oppdiktede demodata i stedet
```

`site/` er en ren statisk nettside og kan legges ut hvor som helst.

## Data som må legges inn for hånd

Se `data/innsendt/LESMEG.md`.

- `data/innsendt/<knr>/folkevalgte.csv` – liste over folkevalgte. KS' styrevervregister ble lagt
  ned i 2025, og det finnes ingen nasjonal åpen liste, så denne må lages per kommune. Uten listen
  vises kontrakter og saker, men ingen roller for folkevalgte. Valgdirektoratet publiserer
  kandidatlister og valgte kandidater med fødselsdato for 2023 på valg.no, som brukes som kilde for fødselsår.
- `data/innsendt/<knr>/selskaper.csv` – kommunalt eide selskaper som ikke finnes automatisk, for
  eksempel slettede selskaper (`orgnr;navn;eierandel;kilde`).
  Samme fil fører eierskapet: `eierandel` er kommunens direkte andel i prosent, `eier` er fritekst om
  øvrige eller indirekte eiere, og `kilde` er lenken som dokumenterer det. Uten rad står selskapet som
  «ikke dokumentert».
- `data/innsendt/aksjonaerer/*.csv` – uttrekk fra Skatteetatens aksjonærregister (bestilles, se
  `LESMEG.md` i mappen). Gir eierskap direkte og gjennom holdingselskap. Filene sjekkes ikke inn.
  Importen er skrevet etter Skatteetatens feltbeskrivelse og er ikke prøvd mot en ekte fil ennå.
- `data/innsendt/saker/*.json` – dokumenterte saker. Byggingen stopper hvis en sak mangler kilde.

## Legge inn en ny kommune

1. Lag `data/innsendt/<knr>/folkevalgte.csv` med dagens kommunestyre fra kommunens side eller
   innsynsløsningens medlemsliste, og kontroller mot frammøtelisten i den nyeste protokollen.
   Fødselsår hentes fra Valgdirektoratets regneark over godkjente lister og valgte kandidater for 2023
   (<https://www.valg.no/om-valg/valgdata/data/valglister-og-kandidater/kommunestyre---og-fylkestingsvalget-2023/>).
   Regnearkene bruker kommunenumrene fra 2023 og navnene fra valget, så de som har byttet navn
   eller rykket opp fra varaplass, må kobles for hånd.
2. Bruker kommunen Elements Publikum eller 360 opengov, legg den inn i `data/protokollkilder.json`.
3. Kjør `npm run hent -- --kommune <knr>` og `npm run bygg`. Rådataene i `data/raa/` sjekkes ikke inn,
   så byggingen trenger rådata for alle kommunene som skal være med.

Kjente hull i de tjue minste kommunene (desember 2026):

- Møteprotokollene er ikke med for Værøy, Solund, Bokn, Osen og Moskenes (ACOS Innsyn) og Berlevåg
  (PDF-er på kommunens nettside). Løsningen leser bare Elements Publikum og 360 opengov.
- Utsira har 10 av 11 medlemmer; det er ikke protokollert hvem som rykket opp etter Lyndsay Patricia Nilsen.
- Værøy: hvem som er varaordfører nå, er ikke funnet.
- Røyrvik: Lars Arne Krukhaug er ført som fast medlem etter sak PS 105/26 (fritak for Hege Grøndal).
  Vedtaket er unntatt offentlighet, så det er uklart om fritaket er varig.
- Moskenes: fire medlemmer har fritak til april/mai 2027 (sak 087–090/26). De står fortsatt i listen,
  fordi vedtakene ikke navngir varamedlemmene som møter i stedet.
- Solund: varaordfører John Sigfred Hugøy søkte i 2026 fritak ut perioden. Utfallet er ikke lest.
- Leka: Otto Husby Larsen står som uavhengig i protokollen 10.12.2026, men under Senterpartiet på
  kommunens side. Han er ført under Senterpartiet.
- Parti er ført slik kommunen oppgir det nå. I Bokn står de seks som ble valgt for Høyre, som
  uavhengige fra juni 2026; det samme gjelder enkeltmedlemmer i Kvitsøy, Loppa og Moskenes.
- Fødselsår bygger på navnebytte for Nathalia Yndestad Helland (Modalen), Heidrun Evjen (Røst),
  Hege-Anita Roska (Nesseby), Cecilie Berntsen (Moskenes) og Kaisa Moe Blengsli og Brita Stein Hopen (Osen).

Kjente hull i kommune nummer 21–30 (desember 2026):

- Møteprotokollene er ikke med for Eidfjord, Lavangen, Gamvik, Beiarn og Måsøy (ACOS Innsyn).
  For disse fem er listen heller ikke kontrollert mot frammøtelisten i en protokoll.
- Parti er ført som «Uavhengig» der kommunen gjør det: to i Eidfjord (valgt for Høyre) og én hver i
  Lavangen (Høyre), Bykle (Arbeiderpartiet), Gratangen (Arbeiderpartiet, fra 21.12.2026) og Dyrøy (Høyre).
- Hasvik: Heidi Helene Engfelt står som fast medlem, men vara møtte for henne 17.12.2026 etter at
  permisjonen etter kommunens side var utløpt.
- Måsøy: tre varamedlemmer står som faste. Det er ikke lest om vedtakene gjelder fritak eller
  midlertidig permisjon.
- Lavangen: Stine-Marie F Pettersen står som fast medlem selv om to sto foran henne i vararekken.
- Fødselsår bygger på navnebytte for Raymond Sæther Sjursen (Hasvik, «Limstrand» ved valget) og
  Marte Stabell-Brochmann (Måsøy, «Stabell» ved valget).

Kjente hull i kommune nummer 31–40 (desember 2026):

- Møteprotokollene er ikke med for Ulvik, Kvænangen, Flakstad og Lebesby (ACOS Innsyn). Flakstad og
  Lebesby er heller ikke kontrollert mot en frammøteliste; Kvænangen er kontrollert mot frammøtet
  17.12.2026 i innsynsløsningen, og Ulvik mot protokollen 21.10.2026.
- Rødøy: 15 møter fra 2025 ga serverfeil hos Elements og er hoppet over, så bare 29 protokoller er lest.
- Flå er ikke kontrollert mot en frammøteliste, bare mot kommunens side og medlemslisten i Elements.
- Parti er ført som «Uavhengig» der kommunen gjør det: fire i Vega (valgt for Industri- og
  Næringspartiet), tre i Ulvik (Høyre, fra oktober 2026), to i Valle (ordføreren, valgt for
  Senterpartiet, og én valgt for Arbeiderpartiet) og én i Lebesby (Arbeiderpartiet).
- Partibytter: Kjell Rune Heia (Bygland) og Ronald Jenssen (Kvænangen) ble valgt for Høyre, men er
  ført under Fremskrittspartiet slik kommunene gjør nå.
- Rødøy: Henriette B. Blix er ført som varaordfører etter protokollen 15.12.2026. Kommunens nettside
  oppgir fortsatt Sara Jørgine Lorentzen.
- Ulvik: Stig Yngve Røkenes er ført som varaordfører etter valget 18.10.2023 (sak 078/23).
  Medlemslisten merker ikke vervet.
- Høylandet: «Jon Arne Grongstad» hos kommunen er regnet som «John Arne Grongstad» i valglistene.
- Fødselsår bygger på navnebytte for Ingvild Breien Vambheim (Ulvik, «Sygnestveit» ved valget) og
  Trude H. Risvik Fredriksen (Rødøy, «Trude Helen Pedersen» ved valget).

## Prinsipper

- En indikator er et sammenfall i offentlige registre, ikke en påstand om inhabilitet eller lovbrudd.
- Personer kobles på navn **og** fødselsår. Treff på bare navn merkes «ubekreftet identitet».
- Alt som vises har lenke til kilden. Siden har en egen side om metode, feilkilder og tilsvar.

## Kjente begrensninger

- Aksjeeierskap uten rolle og nærståendes interesser fanges ikke opp. Aksjeselskaper regnes bare som
  «eget foretak» når personen er både daglig leder og styreleder, eller selskapet bærer etternavnet.
- Kunngjøringer har navn uten fødselsdato. Slike personer kobles på navn og kommune, og merkes som ubekreftet.
- Doffin viser bare kunngjorte anskaffelser, ikke faktiske utbetalinger eller kjøp under terskelverdi.
- KOFA-saker finnes ved tekstsøk på kommunenavnet; saker der sammendraget ikke nevner kommunen, kan mangle.
- Økonomitallene er kommunenes egne KOSTRA-tall for konsernet. For sammenslåtte kommuner vises bare tall
  fra og med sammenslåingen. ROBEK-listen kan ikke hentes automatisk (regjeringen.no slipper ikke inn
  automatiske oppslag) og ligger i `data/innsendt/robek.json`. Den må oppdateres for hånd.
- Om en folkevalgt faktisk fratrådte i en sak, står bare i møteprotokollene.

## Oppbygging

```
src/kilder/      brreg.js, doffin.js, kofa.js, kunngjoringer.js, ssb.js – innhenting
src/selskaper.js    indikatorer for kommunalt eide selskaper
src/indikatorer.js  koblingslogikk
src/saker.js     validering av manuelt registrerte saker
src/bygg.js      setter sammen site/data/data.json
site/            nettsiden (HTML, CSS, JS uten byggesteg)
data/demo/       oppdiktede demodata
```

## Møteprotokoller

`npm run hent` leser også møteprotokollene for kommuner som står i `data/protokollkilder.json`
(Elements Publikum og 360 opengov). Det krever programmet `pdftotext` (poppler-utils). Bruk
`--uten-protokoller` for å hoppe over, og `--protokoller-fra 2023-10-01` for å endre startdato.
Løsningen henter ut protokollerte habilitetsvurderinger og saker som nevner en virksomhet der en
folkevalgt har rolle. Dette er tekstsøk i PDF-er og må alltid kontrolleres mot protokollen.

Indikatorer om leverandører (rolle, eierskap eller mulig nærstående hos en virksomhet med kontrakt) blir
koblet til protokollene: kortet viser sakene som nevner virksomheten, om den folkevalgte står som møtt,
hva som er protokollert om habilitet – også for andre folkevalgte – og hvor nær i tid saken ligger
kunngjøringen av kontrakten. Søket bruker både navnet i Enhetsregisteret og navnet leverandøren har i
kunngjøringen. `npm run hent -- --kommune 3332 --bare-protokoller` leser bare protokollene på nytt (roller
og kontrakter tas fra den byggede datafilen), og `npm run bygg -- --bare-protokoller` legger resultatet inn.

Medlemmer av utvalg som ikke sitter i kommunestyret, ligger i
`data/innsendt/<knr>/utvalgsmedlemmer.csv` (samme kolonner som `folkevalgte.csv`). De er hentet fra
innsynsløsningenes medlemslister, med fødselsår fra kandidatlistene for 2023 der navnet er entydig.

Tidligere kommunestyrer (f.eks. før en sammenslåing) legges i
`data/innsendt/<knr>/folkevalgte-tidligere.csv` med kolonnene `kommune` og `periode` i tillegg.
Listene for Skedsmo og Fet 2015–2019 er ufullstendige og bygger på sekundære kilder.

## Publisering på GitHub Pages

`.github/workflows/pages.yml` publiserer mappen `site/` når `main` endres. Slå på Pages under
Settings → Pages med kilde «GitHub Actions». Dataene bygges ikke i arbeidsflyten: kjør
`npm run hent` og `npm run bygg` lokalt og sjekk inn `site/data/data.json`.

Siden navngir virkelige personer. Få gjort en juridisk vurdering (personvern og ærekrenkelse)
før den publiseres åpent. `npm run demo` bygger en versjon med oppdiktede data.
