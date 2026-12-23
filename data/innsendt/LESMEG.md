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

## Dokumenterte saker: `saker/<valgfritt-navn>.json`

```json
{
  "knr": "5001",
  "tittel": "Kort, nøytral tittel",
  "kategori": "inhabilitet | korrupsjon | grov_uaktsomhet | anskaffelsesbrudd | okonomisk_utroskap | annet",
  "status": "rettskraftig_dom | dom_ikke_rettskraftig | forelegg_vedtatt | tilsynsavgjorelse | lovlighetskontroll | revisjonsrapport | kontrollutvalg | under_etterforskning | frifunnet_henlagt",
  "dato": "2025-06-17",
  "sammendrag": "Hva som er slått fast, og av hvem.",
  "kilder": [{ "tittel": "Dom, rapport eller vedtak", "url": "https://…" }]
}
```

Byggingen stopper hvis en sak mangler kilde. Skriv bare det kilden dekker, og velg
statusen som sier hva som faktisk er avgjort.
