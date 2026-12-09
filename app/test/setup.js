// Ambiente per importare src/lib/data.js in Node: stessi stub di test/setup.js di root (localStorage in memoria,
// window/document inerti) + un client Supabase finto con tabelle in memoria e un utente, al posto di quello inerte.
// Va importato per primo (prima di data.js): state.js crea il client `sb` al primo import.
import '../../test/setup.js';

const USER = { id: 'u-test-1', email: 'prova@test.local' };
const FAKE = {
  USER,
  password: 'segreta1',
  signedIn: false,
  offline: false,
  tables: { profiles: [], days: [] },
  log: [],            // { table, op, payload }
  listeners: [],
  invoked: [],        // { name, body } delle Edge Function chiamate (sb.functions.invoke)
  fnError: null,      // errore restituito da invoke
  reset() {
    this.signedIn = false; this.offline = false; this.log.length = 0;
    this.tables = { profiles: [], days: [] };
  },
};

function query(table) {
  const st = { op: 'select', filters: [], where: [], cols: '', single: false, payload: null };
  const q = {
    select(cols) { st.cols = String(cols || ''); return q; },
    eq(k, v) { st.where.push(['eq', k, v]); st.filters.push(r => r[k] === v); return q; },
    is(k, v) { st.where.push(['is', k, v]); st.filters.push(r => (r[k] ?? null) === v); return q; },
    gte(k, v) { st.filters.push(r => r[k] >= v); return q; },
    lte(k, v) { st.filters.push(r => r[k] <= v); return q; },
    order() { return q; },
    limit() { return q; },
    upsert(p, opts) { st.op = 'upsert'; st.payload = p; st.opts = opts; return q; },
    insert(p) { st.op = 'insert'; st.payload = p; return q; },
    delete() { st.op = 'delete'; return q; },
    maybeSingle() { st.single = true; return run(); },
    single() { st.single = true; return run(); },
    then(res, rej) { return run().then(res, rej); },
  };
  async function run() {
    await new Promise(r => setTimeout(r, 1));
    if (FAKE.offline) return { data: null, error: { message: 'Failed to fetch' } };
    // SQL 09 mancante: coach_messages senza la colonna conversazione
    if (globalThis.__noConv && table === 'coach_messages'
      && (st.where.some(w => w[1] === 'conversazione') || /conversazione/.test(st.cols) || /conversazione/.test(JSON.stringify(st.payload || '')))) {
      FAKE.log.push({ table, op: st.op, where: st.where, error: '42703' });
      return { data: null, error: { code: '42703', message: 'column coach_messages.conversazione does not exist' } };
    }
    const rows = FAKE.tables[table] || (FAKE.tables[table] = []);
    if (st.op === 'upsert') {
      const p = JSON.parse(JSON.stringify(st.payload));
      FAKE.log.push({ table, op: 'upsert', payload: p });
      const key = table === 'days' ? r => r.user_id === p.user_id && r.data === p.data : r => r.id === p.id;
      const i = rows.findIndex(key);
      if (i >= 0) rows[i] = { ...rows[i], ...p }; else rows.push(p);
      return { data: null, error: null };
    }
    if (st.op === 'insert') {
      const p = JSON.parse(JSON.stringify(st.payload));
      FAKE.log.push({ table, op: 'insert', payload: p });
      rows.push(...(Array.isArray(p) ? p : [p]));
      return { data: null, error: null };
    }
    const out = rows.filter(r => st.filters.every(f => f(r)));
    FAKE.log.push({ table, op: st.op, where: st.where });
    return { data: st.single ? out[0] || null : out, error: null };
  }
  return q;
}

const session = () => ({ user: USER, access_token: 'fake' });
globalThis.supabase = {
  createClient: () => ({
    from: query,
    rpc: async () => ({ data: null, error: null }),
    auth: {
      onAuthStateChange(cb) { FAKE.listeners.push(cb); return { data: { subscription: { unsubscribe() { } } } }; },
      async getSession() { return { data: { session: FAKE.signedIn ? session() : null }, error: null }; },
      async signInWithPassword({ email, password }) {
        if (email !== USER.email || password !== FAKE.password) return { data: { session: null }, error: { message: 'Invalid login credentials' } };
        FAKE.signedIn = true;
        return { data: { session: session() }, error: null };
      },
      async signUp() { return { data: {}, error: null }; },
      async resetPasswordForEmail(email, opts) { FAKE.lastReset = { email, opts }; return { error: null }; },
      async updateUser({ password }) {
        FAKE.lastUpdate = { password };
        if (password === 'stessa123') return { data: null, error: { message: 'New password should be different from the old password.' } };
        if (!FAKE.recoverySession) return { data: null, error: { message: 'Auth session missing!' } };
        FAKE.password = password;
        return { data: { user: USER }, error: null };
      },
      async signOut() { FAKE.signedIn = false; FAKE.listeners.forEach(cb => cb('SIGNED_OUT', null)); return { error: null }; },
    },
    functions: {
      async invoke(name, opts) {
        FAKE.invoked.push({ name, body: opts && opts.body });
        if (FAKE.fnError) return { data: null, error: FAKE.fnError };
        return { data: { ok: true }, error: null };
      },
    },
  }),
};
globalThis.navigator.onLine = true;

export { FAKE };
