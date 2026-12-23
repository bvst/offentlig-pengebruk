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

Kommuner som er lagt inn: pilotene Sigdal (3332), Lillestrøm (3205) og Rælingen (3224), og de ti minste
kommunene etter folketall: Utsira (1151), Modalen (4629), Røyrvik (5043), Træna (1835), Røst (1856),
Vevelstad (1816), Fedje (4633), Kvitsøy (1144), Leka (5052) og Værøy (1857). Nye kommuner legges inn
fra de minste og oppover, se «Legge inn en ny kommune».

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
  kandidatlister med fødselsår for 2023 på valg.no, som kan brukes som kilde.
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
   innsynsløsningens medlemsliste. Fødselsår hentes fra valgstyrets møtebok for 2023 (punkt E2.2
   «Valgte representanter») eller de godkjente listeforslagene. De ligger som regel som vedlegg til
   det konstituerende kommunestyremøtet eller valgstyrets møter.
2. Bruker kommunen Elements Publikum eller 360 opengov, legg den inn i `data/protokollkilder.json`.
3. Kjør `npm run hent -- --kommune <knr>` og `npm run bygg`. Rådataene i `data/raa/` sjekkes ikke inn,
   så byggingen trenger rådata for alle kommunene som skal være med.

Kjente hull i de ti minste kommunene (desember 2026):

- Utsira og Fedje: fødselsår er ikke funnet i åpne valgdokumenter, så roller kobles bare på navn.
  Utsira har 10 av 11 medlemmer; det er ikke protokollert hvem som rykket opp etter Lyndsay Patricia Nilsen.
- Værøy: bruker ACOS Innsyn, som løsningen ikke leser, så møteprotokollene er ikke med. Hvem som er
  varaordfører nå, er ikke funnet.
- Røyrvik: Lars Arne Krukhaug er ført som fast medlem etter sak PS 105/26 (fritak for Hege Grøndal).
  Vedtaket er unntatt offentlighet, så det er uklart om fritaket er varig.
- Leka: Otto Husby Larsen står som uavhengig i protokollen 10.12.2026, men under Senterpartiet på
  kommunens side. Han er ført under Senterpartiet.
- Røyrvik, Røst, Leka, Værøy, Kvitsøy og Træna: fødselsårene er lest for hånd fra skannede dokumenter.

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
