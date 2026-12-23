// Normalisering og sammenligning av personnavn.
// Navnetreff alene er ALDRI nok til å si at to oppføringer er samme person;
// se identitet() som krever fødselsår for «sterk» identitet.

export function normaliser(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[æ]/g, 'ae').replace(/[ø]/g, 'oe').replace(/[å]/g, 'aa')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const deler = (s) => normaliser(s).split(' ').filter(Boolean);

/** Er navnene forenlige? Likt etternavn, likt første fornavn, og øvrige fornavn må ikke motsi hverandre. */
export function navnForenlig(a, b) {
  if (normaliser(a.etternavn) !== normaliser(b.etternavn) || !normaliser(a.etternavn)) return false;
  const fa = deler(a.fornavn), fb = deler(b.fornavn);
  if (!fa.length || !fb.length || fa[0] !== fb[0]) return false;
  const [kort, lang] = fa.length <= fb.length ? [fa, fb] : [fb, fa];
  return kort.every((d) => lang.includes(d));
}

/**
 * Vurderer om en folkevalgt og en rolleinnehaver i Enhetsregisteret er samme person.
 * Returnerer 'sterk' (navn + fødselsår stemmer), 'svak' (kun navn, fødselsår mangler) eller null.
 */
export function identitet(folkevalgt, rolleperson) {
  if (!navnForenlig(folkevalgt, rolleperson)) return null;
  if (folkevalgt.fodselsdato && rolleperson.fodselsdato) return folkevalgt.fodselsdato === rolleperson.fodselsdato ? 'sterk' : null;
  const aar = String(folkevalgt.fodselsaar ?? '').trim();
  const regAar = String(rolleperson.fodselsdato ?? '').slice(0, 4);
  if (!aar || !regAar) return 'svak';
  return aar === regAar ? 'sterk' : null;
}
