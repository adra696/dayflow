// DayFlow · base comune delle Edge Function (generate-feed, flow): segreti, client admin, CORS, risposte JSON,
// autenticazione dell'utente, limite orario e date di Roma. Nessuna logica di prodotto qui.

import { createClient } from 'jsr:@supabase/supabase-js@2';

// Runtime delle Edge Function di Supabase: lavoro che continua dopo la risposta.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
export const waitUntil = (p: Promise<unknown>) => EdgeRuntime.waitUntil(p);

export const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
export const MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash';
export const THINKING = Deno.env.get('GEMINI_THINKING') || 'off';
export const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
export const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? ''; // client del Coach e di Flow con il JWT dell'utente
export const API = 'https://generativelanguage.googleapis.com/v1beta/';
export const ADMIN = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
export const MODEL_RE = /^[a-z0-9][a-z0-9.\-]*$/i;

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'x-dayflow-model',
};

export type Usage = { prompt: number; output: number; thinking: number; tool: number; total: number };
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// ── chiamate dall'app ──
// Utente dal JWT dell'header Authorization (verificato con auth.getUser: Verify JWT del gateway è spento).
// Errori in forma Gemini ({ error: { message } }): 'dayflow-auth' / 'dayflow-rate' li riconosce il client.
export async function authUser(req: Request): Promise<{ id: string; token: string } | null> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data, error } = await ADMIN.auth.getUser(token);
  if (error || !data?.user) return null;
  return { id: data.user.id, token };
}
export const authError = () => json({ error: { message: 'dayflow-auth' } }, 401);
export const rateError = () => json({ error: { message: 'dayflow-rate' } }, 429);
// true se l'utente ha già fatto `limit` richieste di questo tipo nell'ultima ora (righe di feed_runs con kind).
export async function overHourLimit(userId: string, kind: string, limit: number) {
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await ADMIN.from('feed_runs').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('kind', kind).gte('started_at', since);
  return (count ?? 0) >= limit;
}

// ── tetto di spesa per l'AI (versione tester) ──
// Richieste che costano (Gemini) contate in feed_runs nelle ultime 24 ore. Due limiti, modificabili dai segreti:
//   DAILY_USER_<KIND> (per utente: flow 80, proxy 60, more 20, profile 5) e DAILY_TOTAL (tutti gli utenti, tutti
//   i tipi insieme: 800). Il cron del mattino non passa di qui. Superato un limite: 429 'dayflow-cap'.
// Con ~0,5 centesimi a richiesta (gemini-2.5-flash a pagamento) DAILY_TOTAL = 800 vale al massimo ~4 $ al giorno.
const CAP_KINDS = ['flow', 'coach', 'proxy', 'more', 'profile'];
const DAILY_USER: Record<string, number> = { flow: 80, coach: 80, proxy: 60, more: 20, profile: 5 };
const envNum = (k: string, d: number) => { const n = Number(Deno.env.get(k)); return Number.isFinite(n) && n > 0 ? n : d; };
export const capError = () => json({ error: { message: 'dayflow-cap' } }, 429);
export async function overDailyCap(userId: string, kind: string) {
  if (!CAP_KINDS.includes(kind)) return false;
  const since = new Date(Date.now() - 86400_000).toISOString();
  const [mine, all] = await Promise.all([
    ADMIN.from('feed_runs').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).eq('kind', kind).gte('started_at', since),
    ADMIN.from('feed_runs').select('id', { count: 'exact', head: true })
      .in('kind', CAP_KINDS).gte('started_at', since),
  ]);
  if ((mine.count ?? 0) >= envNum('DAILY_USER_' + kind.toUpperCase(), DAILY_USER[kind])) return true;
  return (all.count ?? 0) >= envNum('DAILY_TOTAL', 800);
}

// ── testo e date di Roma ──
export function clean(v: unknown, max: number) { return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max); }
export function romeParts(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hour: +p.hour };
}
// Oggi a Roma: ISO, giorno della settimana (1 = lun … 7 = dom) e una data N giorni prima.
export function romeDay() {
  const { y, m, d } = romeParts();
  const base = Date.UTC(y, m - 1, d);
  return {
    iso: new Date(base).toISOString().slice(0, 10),
    weekday: ((new Date(base).getUTCDay() + 6) % 7) + 1,
    minus: (n: number) => new Date(base - n * 86400_000).toISOString().slice(0, 10),
  };
}
export function romeToday() {
  return new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
}
// Mezzanotte di oggi a Roma, in UTC ISO (per "già generato oggi").
export function romeMidnightUtc() {
  const { y, m, d, hour } = romeParts();
  const nowUtcH = new Date().getUTCHours();
  const offset = ((hour - nowUtcH) + 24) % 24; // 1 o 2 ore
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - offset * 3600_000).toISOString();
}
