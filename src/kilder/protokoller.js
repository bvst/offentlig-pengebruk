// Møteprotokoller fra kommunenes innsynsløsninger. Krever programmet «pdftotext» (poppler-utils).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { hent, hentJson, hentTekst } from '../lib/http.js';

const kjor = promisify(execFile);
const MAPPE = 'data/cache/protokoller';

/** Laster ned en PDF (med diskcache) og returnerer teksten. */
export async function pdfTekst(url, headers = {}) {
  const n = createHash('sha1').update(url + (headers.Tenant ? ` tenant=${headers.Tenant}` : '')).digest('hex');
  const pdf = path.join(MAPPE, `${n}.pdf`), txt = path.join(MAPPE, `${n}.txt`);
  try { return await readFile(txt, 'utf8'); } catch { /* hent */ }
  await mkdir(MAPPE, { recursive: true });
  const res = await hent(url, { headers: { accept: 'application/pdf', ...headers }, takt: 400, tidsavbrudd: 120_000 });
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.subarray(0, 5).toString() !== '%PDF-') throw new Error(`Ikke en PDF: ${url}`);
  await writeFile(pdf, buf);
  try { await kjor('pdftotext', ['-layout', pdf, txt]); } catch (e) { throw new Error(e.code === 'ENOENT' ? 'Fant ikke «pdftotext». Installer poppler-utils for å lese møteprotokoller.' : `pdftotext feilet for ${url}: ${e.message}`); }
  return readFile(txt, 'utf8');
}

async function elements(kilde, fra, logg) {
  const h = { headers: { Tenant: kilde.tenant, accept: 'application/json' }, takt: 400 };
  const ut = [], idag = new Date().toISOString().slice(0, 10);
  for (let aar = Number(fra.slice(0, 4)); aar <= new Date().getFullYear(); aar++) {
    const moter = await hentJson(`${kilde.base}/api/PredefinedQuery/DmbMeetings?year=${aar}`, h, 24);
    for (const m of moter ?? []) {
      const dato = String(m.MO_START).slice(0, 10);
      if (dato < fra || dato > idag) continue;
      // Enkelte møter gir serverfeil hos leverandøren. Da hoppes møtet over, ikke hele kommunen.
      let d;
      try { d = await hentJson(`${kilde.base}/api/Meetings/${m.MO_ID}`, h, dato < idag.slice(0, 4) ? 24 * 30 : 24); } catch (e) { logg(`  hopper over møte ${m.UT_NAVN} ${dato}: ${e.message}`); continue; }
      const mp = (d?.MeetingDocuments ?? []).find((x) => x.DmbDocumentTypeId === 'MP' && !x.IsRestricted);
      if (!mp) continue;
      const url = `${kilde.base}/Documents/ShowMeetingDocument/${d.Database ?? m.Database}/${m.MO_ID}/MP/${mp.Id}`;
      try { ut.push({ id: `${kilde.tenant}-${m.MO_ID}`, utvalg: m.UT_NAVN, dato, url, side: `${kilde.base}/${kilde.tenant}/DmbMeeting/${m.MO_ID}`, tekst: await pdfTekst(url, { Tenant: kilde.tenant }) }); } catch (e) { logg(`  hopper over protokoll ${m.UT_NAVN} ${dato}: ${e.message}`); }
    }
  }
  return ut;
}

const avkod = (s) => s.replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&oslash;/g, 'ø').replace(/&aring;/g, 'å').replace(/&aelig;/g, 'æ');

async function opengov(kilde, fra, logg) {
  const rot = kilde.base + kilde.sti, ut = [], idag = new Date().toISOString().slice(0, 10);
  const forside = await hentTekst(`${rot}/Boards`, { takt: 400 }, 24 * 7);
  const utvalg = [...forside.matchAll(/href="[^"]*\/Boards\/Details\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g)]
    .map((m) => ({ id: m[1], navn: avkod(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) }))
    .filter((u) => !kilde.periode || u.navn.includes(kilde.periode));
  for (const u of utvalg) {
    const navn = u.navn.replace(kilde.periode ?? '', '').replace(/[\s(–-]+$/, '').trim();
    for (let aar = Number(fra.slice(0, 4)); aar <= new Date().getFullYear(); aar++) {
      const liste = await hentTekst(`${rot}/Boards/Details/${u.id}?Year=${aar}&Month=-1&focus=true`, { takt: 400 }, 24);
      for (const m of liste.matchAll(/\/Meetings\/Details\/(\d+)"[\s\S]{0,400}?\((\d\d)\.(\d\d)\.(\d{4})\)/g)) {
        const dato = `${m[4]}-${m[3]}-${m[2]}`;
        if (dato < fra || dato > idag || ut.some((x) => x.id === `og-${m[1]}`)) continue;
        const side = `${rot}/Meetings/Details/${m[1]}`;
        const html = await hentTekst(side, { takt: 400 }, dato < idag.slice(0, 4) ? 24 * 30 : 24);
        const fil = [...html.matchAll(/href="([^"]*\/File\/Details\/\d+\.pdf)\?fileName=([^&"]+)/gi)].find((f) => /^protokoll/i.test(decodeURIComponent(f[2]).replace(/\+/g, ' ')));
        if (!fil) continue;
        const url = fil[1].startsWith('http') ? fil[1] : kilde.base + fil[1];
        try { ut.push({ id: `og-${m[1]}`, utvalg: navn, dato, url, side, tekst: await pdfTekst(url) }); } catch (e) { logg(`  hopper over protokoll ${navn} ${dato}: ${e.message}`); }
      }
    }
  }
  return ut;
}

export async function hentProtokoller(kilde, { fra = '2023-10-01', logg = () => {} } = {}) {
  if (kilde.type === 'elements') return elements(kilde, fra, logg);
  if (kilde.type === 'opengov') return opengov(kilde, fra, logg);
  throw new Error(`Ukjent protokollkilde: ${kilde.type}`);
}
