// HTTP-hjelper: høflig takt per vert, nye forsøk ved feil, og enkel diskcache.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const CACHE = path.resolve('data/cache');
const UA = 'offentlig-pengebruk/0.1 (innsynsverktoy)';
const sist = new Map();
const vent = (ms) => new Promise((r) => setTimeout(r, ms));

async function takt(url, ms = 200) {
  const vert = new URL(url).host;
  const naa = Date.now(), neste = Math.max(naa, (sist.get(vert) ?? 0) + ms);
  sist.set(vert, neste);
  if (neste > naa) await vent(neste - naa);
}

export async function hent(url, { method = 'GET', body, headers = {}, forsok = 4, tillat404 = false, tidsavbrudd = 60_000, takt: taktMs } = {}) {
  let feil;
  for (let i = 0; i < forsok; i++) {
    await takt(url, taktMs);
    try {
      const res = await fetch(url, {
        method, body, headers: { 'user-agent': UA, accept: 'application/json, text/html;q=0.8', ...headers },
        signal: tidsavbrudd ? AbortSignal.timeout(tidsavbrudd) : undefined,
      });
      if (tillat404 && (res.status === 404 || res.status === 410)) return null;
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.permanent = true; throw e; }
      return res;
    } catch (e) {
      feil = e;
      if (e.permanent) break;
      await vent(1000 * 2 ** i);
    }
  }
  throw new Error(`Klarte ikke hente ${url}: ${feil?.message}`);
}

// Elements Publikum skiller kommunene med headeren «Tenant» på samme adresse, så den må være med i cachenøkkelen.
/** Henter tekst med diskcache. Returnerer null ved 404 når tillat404 er satt. */
export async function hentTekst(url, opts = {}, maksAlderTimer = 24 * 7) {
  const nokkel = createHash('sha1').update(`${opts.method ?? 'GET'} ${url} ${opts.body ?? ''}${opts.headers?.Tenant ? ` tenant=${opts.headers.Tenant}` : ''}`).digest('hex');
  const fil = path.join(CACHE, 'http', nokkel.slice(0, 2), nokkel);
  try {
    const { t, v } = JSON.parse(await readFile(fil, 'utf8'));
    if (Date.now() - t < maksAlderTimer * 3600_000) return v;
  } catch { /* ikke i cache */ }
  const res = await hent(url, opts);
  const v = !res ? null : opts.koding ? new TextDecoder(opts.koding).decode(await res.arrayBuffer()) : await res.text();
  await mkdir(path.dirname(fil), { recursive: true });
  await writeFile(fil, JSON.stringify({ t: Date.now(), v }));
  return v;
}

export async function hentJson(url, opts = {}, maksAlderTimer) {
  const t = await hentTekst(url, opts, maksAlderTimer);
  return t == null ? null : JSON.parse(t);
}
