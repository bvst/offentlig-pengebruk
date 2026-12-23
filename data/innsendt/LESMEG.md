# Innsendte data

Her ligger det som ikke kan hentes automatisk.

## Folkevalgte: `<kommunenummer>/folkevalgte.csv`

Det finnes ingen nasjonal åpen liste over kommunestyremedlemmer, så listen må lages
per kommune (fra valgprotokollen eller kommunens egne sider).

```csv
fornavn;etternavn;fodselsaar;parti;verv;kilde
```

- `fodselsaar` er sterkt anbefalt. Uten fødselsår kan en person bare kobles på navn,
  og treffet merkes som «ubekreftet identitet».
- `kilde` er lenken der opplysningen er hentet fra.

## Kommunalt eide selskaper: `<kommunenummer>/selskaper.csv`

Aktive kommunalt eide selskaper finnes automatisk. Legg inn dem som mangler, for eksempel
selskaper som er slettet eller fusjonert.

```csv
orgnr;navn;eierandel;kilde
```

## Dokumenterte saker: `saker/<valgfritt-navn>.json`

```json
{
  "knr": "5001",
  "tittel": "Kort, nøytral tittel",
  "kategori": "inhabilitet | korrupsjon | grov_uaktsomhet | anskaffelsesbrudd | okonomisk_utroskap | annet",
  "status": "rettskraftig_dom | dom_ikke_rettskraftig | forelegg_vedtatt | tilsynsavgjorelse | lovlighetskontroll | revisjonsrapport | kontrollutvalg | under_etterforskning | frifunnet_henlagt",
  "dato": "2025-06-17",
  "orgnr": ["valgfritt: org.nr. til selskapet saken gjelder, for etterprøving"],
  "sammendrag": "Hva som er slått fast, og av hvem.",
  "kilder": [{ "tittel": "Dom, rapport eller vedtak", "url": "https://…" }]
}
```

Byggingen stopper hvis en sak mangler kilde. Skriv bare det kilden dekker, og velg
statusen som sier hva som faktisk er avgjort.

## ROBEK: `robek.json`

Listen over kommuner i ROBEK, skrevet av fra regjeringen.no. Oppdater `kommuner` og `oppdatert`
når departementet endrer registeret. `hjemmel` er bokstavene i kommuneloven § 28-1 første ledd.

## Lovoppfyllelse: `lovoppfyllelse.json`

Trukket ut av Excel-modellen Menon laget for Kommunal- og distriktsdepartementet etter kartleggingen
«Ståa i norske kommuner» (arket «Data»): totalindeks,
forventet indeks, og indeks og indikatorverdier per område for alle kommuner. Gjelder 2020 og
kommunenumrene fra 2020. Engangsuttrekk; rapporten oppdateres ikke.
