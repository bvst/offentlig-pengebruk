# Offentlig pengebruk

Innsynsløsning som viser mulige interessekonflikter og dokumenterte regelbrudd i kommunene.

1. **Indikatorer:** kobler folkevalgtes registrerte roller (Brønnøysund) mot selskaper som har
   vunnet kunngjorte kontrakter med kommunen (Doffin).
2. **Dokumenterte saker:** KOFA-avgjørelser hentes automatisk. Dommer, lovlighetskontroller og
   revisjonsrapporter registreres manuelt, alltid med kilde.

Pilotkommuner: Sigdal (3332), Lillestrøm (3205) og Rælingen (3224).

## Bruk

Krever Node 22 eller nyere. Ingen avhengigheter å installere.

```bash
npm run hent -- --kommune 3332,3205,3224   # henter kontrakter, KOFA-saker og roller
npm run bygg                               # lager site/data/data.json
npm start                                  # http://localhost:8080
npm test
npm run demo                               # bygger siden med oppdiktede demodata i stedet
```

`site/` er en ren statisk nettside og kan legges ut hvor som helst.

## Data som må legges inn for hånd

Se `data/innsendt/LESMEG.md`.

- `data/innsendt/<knr>/folkevalgte.csv` – liste over folkevalgte. KS' styrevervregister ble lagt
  ned i 2025, og det finnes ingen nasjonal åpen liste, så denne må lages per kommune. Uten listen
  vises kontrakter og saker, men ingen roller eller indikatorer.
- `data/innsendt/saker/*.json` – dokumenterte saker. Byggingen stopper hvis en sak mangler kilde.

## Prinsipper

- En indikator er et sammenfall i offentlige registre, ikke en påstand om inhabilitet eller lovbrudd.
- Personer kobles på navn **og** fødselsår. Treff på bare navn merkes «ubekreftet identitet».
- Alt som vises har lenke til kilden. Siden har en egen side om metode, feilkilder og tilsvar.

## Kjente begrensninger

- Aksjeeierskap uten rolle og nærståendes interesser fanges ikke opp.
- Doffin viser bare kunngjorte anskaffelser, ikke faktiske utbetalinger eller kjøp under terskelverdi.
- KOFA-saker finnes ved tekstsøk på kommunenavnet; saker der sammendraget ikke nevner kommunen, kan mangle.
- Om en folkevalgt faktisk fratrådte i en sak, står bare i møteprotokollene.

## Oppbygging

```
src/kilder/      brreg.js, doffin.js, kofa.js – innhenting
src/indikatorer.js  koblingslogikk
src/saker.js     validering av manuelt registrerte saker
src/bygg.js      setter sammen site/data/data.json
site/            nettsiden (HTML, CSS, JS uten byggesteg)
data/demo/       oppdiktede demodata
```
