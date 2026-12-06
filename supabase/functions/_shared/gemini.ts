// DayFlow · Gemini comune alle Edge Function: thinking per modello e cambio automatico del modello ritirato.

import { ADMIN, API, GEMINI_KEY, MODEL_RE, THINKING, waitUntil } from './base.ts';

// ── Gemini ─────────────────────────────────────────────────────────────────
export function thinkingConfig(model: string, ignoreEnv = false) {
  if (THINKING === 'model' && !ignoreEnv) return undefined;
  const m = model.toLowerCase();
  if (/^gemini-2\.5-flash(-lite)?(-|$)/.test(m)) return { thinkingBudget: 0 };
  if (m.startsWith('gemini-3')) return { thinkingLevel: 'low' };
  return undefined;
}
// ── Modello ritirato → sostituto automatico ────────────────────────────────
// Se Google toglie il modello (404, o 400 "not found / not supported"), si sceglie il migliore
// tra quelli disponibili per la chiave: stabile > preview, stessa famiglia (flash → flash),
// poi versione più alta. La scelta resta in memoria per REPLACE_TTL (a ogni avvio a freddo
// si rifà: costa una chiamata all'elenco modelli) e viene registrata in feed_runs
// (kind 'model-fallback'). Per renderla definitiva: segreto GEMINI_MODEL nella dashboard.
const replaced = new Map<string, { to: string; at: number }>();
const REPLACE_TTL = 6 * 3600_000;
const MODEL_EXCLUDE = /embed|tts|image|imagen|live|audio|veo|aqa|native|robotics|computer-use|learnlm|gemma/i;
export function effectiveModel(m: string) {
  const r = replaced.get(m);
  return r && Date.now() - r.at < REPLACE_TTL ? r.to : m;
}
function modelGone(status: number, msg: string) {
  return status === 404 || (status === 400 && /not found|not supported|no longer|deprecated|unsupported model|is not available/i.test(msg));
}
function modelFamily(id: string) { return /flash-lite/.test(id) ? 'flash-lite' : /flash/.test(id) ? 'flash' : /pro/.test(id) ? 'pro' : 'other'; }
function modelScore(id: string, fam: string) {
  const v = parseFloat((id.match(/^gemini-(\d+(?:\.\d+)?)/) ?? [])[1] ?? '0');
  const f = modelFamily(id);
  return (/preview|exp/i.test(id) ? 0 : 1e6) + (f === fam ? 1e5 : 0)
    + ({ flash: 3e4, pro: 2e4, 'flash-lite': 1e4, other: 0 } as Record<string, number>)[f] + v * 100;
}
async function pickReplacement(gone: string): Promise<string | null> {
  const res = await fetch(`${API}models?pageSize=200`, { headers: { 'x-goog-api-key': GEMINI_KEY }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res || !res.ok) return null;
  const j = await res.json().catch(() => null);
  const fam = modelFamily(gone);
  const ids: string[] = (j?.models ?? [])
    // deno-lint-ignore no-explicit-any
    .filter((m: any) => /^models\/gemini/.test(m?.name ?? '') && (m.supportedGenerationMethods ?? []).includes('generateContent'))
    // deno-lint-ignore no-explicit-any
    .map((m: any) => String(m.name).slice(7))
    .filter((id: string) => id !== gone && MODEL_RE.test(id) && !MODEL_EXCLUDE.test(id));
  ids.sort((a, b) => modelScore(b, fam) - modelScore(a, fam));
  return ids[0] ?? null;
}
// Chiama Gemini con il modello richiesto (o il suo sostituto già noto); se risulta ritirato,
// sceglie un sostituto e riprova una volta. build(m) prepara URL e body per il modello m.
export async function callGemini(requested: string, build: (m: string) => { url: string; body: string }, timeoutMs: number) {
  const send = (m: string) => {
    const { url, body } = build(m);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY }, body, signal: AbortSignal.timeout(timeoutMs) });
  };
  const model = effectiveModel(requested);
  const res = await send(model);
  if (res.ok) return { res, model };
  const msg = await res.clone().json().then(j => String(j?.error?.message ?? ''), () => '');
  if (!modelGone(res.status, msg)) return { res, model };
  const to = await pickReplacement(model);
  if (!to) return { res, model };
  const at = Date.now();
  replaced.set(requested, { to, at }); replaced.set(model, { to, at });
  console.warn(`modello ${model} non disponibile (${res.status}: ${msg}) → ${to}`);
  waitUntil(Promise.resolve(ADMIN.from('feed_runs').insert({ user_id: null, kind: 'model-fallback', ms: 0, ok: true, inserted: 0, detail: { from: model, to, status: res.status, error: msg } })));
  return { res: await send(to), model: to };
}
