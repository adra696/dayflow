// Dati finti per le schermate del sito (sito/cattura/LEGGIMI.md). Copiare in ../../_mock-supabase.js e avviare npm run dev:mock.
(function () {
  const USER = { id: 'u-demo', email: 'demo@dayflow.local' };
  const T = window.__demoToday || '2026-12-08';
  const off = (n) => { const d = new Date(T + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const at = (ds, hm) => new Date(ds + 'T' + hm + ':00').toISOString();
  const habits = [
    { id: 'h1', nome: 'Acqua', frequenza: 'giornaliera', targetSettimanale: 7, ordine: 0, attiva: true, icona: 'acqua' },
    { id: 'h3', nome: 'Lettura', frequenza: 'giornaliera', targetSettimanale: 7, ordine: 2, attiva: true, icona: 'lettura' },
    { id: 'h4', nome: 'Meditazione', frequenza: 'settimanale', targetSettimanale: 3, ordine: 3, attiva: true, icona: 'meditazione' },
    { id: 'h5', nome: 'Cane fuori', frequenza: 'giornaliera', targetSettimanale: 7, ordine: 4, attiva: true, icona: 'cane' },
  ];
  const S = window.__demoState || 'mattino';
  const done = S === 'sera';
  const day = (ds, o) => ({ user_id: USER.id, data: ds, timestamp: 1, note: '', impegni_ricorrenti_completati: {}, ...o });
  const today = day(T, {
    abitudini: done ? { h1: { completato: true }, h3: { completato: true }, h5: { completato: true }, h4: { completato: false, saltato: true } }
      : (S === 'giorno' ? { h1: { completato: true }, h2: { completato: true } } : {}),
    attivita_del_giorno: {
      compiti: ['Chiamare il commercialista', 'Regalo per Giulia', 'Mandare il preventivo a Marco'],
      altaPriorita: [false, false, false],
      completatiTask: done ? [true, true, false] : (S === 'giorno' ? [true, false, false] : [false, false, false]),
      completato: false, pianificato: true,
    },
    eventi: [
      { id: 'ev1', titolo: 'Dentista', tipo: 'impegno', tuttoIlGiorno: false, ora: '11:30', durata: 60, completato: done },
      { id: 'ev2', titolo: 'Bolletta luce', tipo: 'scadenza', tuttoIlGiorno: true, ora: '', durata: 0, completato: done },
    ],
  });
  const past = [];
  for (let i = 1; i <= 12; i++) {
    const ds = off(-i), k = i % 4;
    past.push(day(ds, {
      abitudini: { h1: { completato: true }, h3: { completato: k === 0 || k === 2 }, h5: { completato: true } },
      attivita_del_giorno: { compiti: ['Spesa', 'Email', ''], altaPriorita: [false, false, false], completatiTask: [true, k !== 3, false], completato: false },
      eventi: [],
    }));
  }
  const tables = {
    profiles: [{ id: USER.id, habits, impegni_ricorrenti: [], feed_topics: [], feed_settings: {} }],
    days: [today, ...past,
      day(off(1), { abitudini: {}, attivita_del_giorno: { compiti: ['Prenotare il treno', '', ''], altaPriorita: [false, false, false], completatiTask: [false, false, false], completato: false }, eventi: [{ id: 'ev3', titolo: 'Cena da Luca', tipo: 'impegno', tuttoIlGiorno: false, ora: '20:30', durata: 120, completato: false }] }),
    ],
    workout_plans: [{
      id: '11111111-1111-4111-8111-111111111111', user_id: USER.id, nome: 'Forza A', giorni: [2, 5], stato: 'attiva', fonte: 'app', nota_coach: null, created_at: at(off(-30), '10:00'),
      esercizi: [
        { id: 'e1', nome: 'Squat', gruppo: 'Gambe', recupero: 120, serie: [{ reps: 8, kg: 60 }, { reps: 8, kg: 60 }, { reps: 8, kg: 60 }] },
        { id: 'e2', nome: 'Panca piana', gruppo: 'Petto', recupero: 120, serie: [{ reps: 8, kg: 50 }, { reps: 8, kg: 50 }, { reps: 8, kg: 50 }] },
        { id: 'e3', nome: 'Rematore', gruppo: 'Schiena', recupero: 90, serie: [{ reps: 10, kg: 22 }, { reps: 10, kg: 22 }, { reps: 10, kg: 22 }] },
        { id: 'e4', nome: 'Plank', gruppo: 'Core', recupero: 60, serie: [{ reps: 40, kg: 0 }, { reps: 40, kg: 0 }] },
      ],
    }],
    workout_sessions: [],
    cardio_logs: [{ id: '22222222-2222-4222-8222-222222222222', user_id: USER.id, data: off(-2), tipo: 'Corsa', min: 30, km: 5, kcal: null, nota: null, fonte: 'app', stato: 'fatto' }],
    coach_messages: [
      { id: 'm1', user_id: USER.id, ruolo: 'utente', testo: 'Oggi devo chiamare il commercialista, prendere il regalo per Giulia e mandare il preventivo a Marco. Alle 11 e mezza ho il dentista.', azioni: [{ tipo: 'vocale', ms: 14000 }], created_at: at(T, '08:12') },
      { id: 'm2', user_id: USER.id, ruolo: 'coach', testo: 'Fatto, ti ho preparato la giornata. Il dentista è alle 11:30, quindi il commercialista lo metterei prima. Il preventivo può aspettare domani se oggi è pieno.', created_at: at(T, '08:12'),
        azioni: [{ tipo: 'proposta_giornata', id: 'p1', data: T, titolo: 'La tua giornata', righe: [
          { op: 'compito_aggiungi', data: T, testo: 'Chiamare il commercialista' },
          { op: 'compito_aggiungi', data: T, testo: 'Regalo per Giulia' },
          { op: 'compito_sposta', da: T, a: off(1), testo: 'Mandare il preventivo a Marco' },
        ] }] },
    ],
    coach_notes: [], feed_items: [], feed_events: [], feed_follows: [], feed_runs: [],
  };
  function query(table) {
    const st = { op: 'select', filters: [], single: false };
    const q = {
      select() { return q; }, insert() { st.op = 'insert'; return q; }, update() { st.op = 'update'; return q; },
      eq(k, v) { st.filters.push(r => r[k] === v); return q; }, is(k, v) { st.filters.push(r => (r[k] ?? null) === v); return q; },
      gte(k, v) { st.filters.push(r => r[k] >= v); return q; }, lte(k, v) { st.filters.push(r => r[k] <= v); return q; },
      in() { return q; }, neq() { return q; }, order() { return q; }, limit() { return q; }, range() { return q; },
      upsert() { st.op = 'upsert'; return q; }, delete() { st.op = 'delete'; return q; },
      maybeSingle() { st.single = true; return run(); }, single() { st.single = true; return run(); },
      then(res, rej) { return run().then(res, rej); },
    };
    async function run() {
      if (st.op !== 'select') return { data: null, error: null };
      const rows = (tables[table] || []).filter(r => st.filters.every(f => f(r)));
      return { data: st.single ? rows[0] || null : rows, error: null };
    }
    return q;
  }
  const session = { user: USER, access_token: 'demo' };
  window.supabase = {
    createClient: () => ({
      from: query,
      rpc: async () => ({ data: null, error: null }),
      functions: { invoke: async () => ({ data: {}, error: null }) },
      auth: {
        onAuthStateChange() { return { data: { subscription: { unsubscribe() { } } } }; },
        async getSession() { return { data: { session }, error: null }; },
        async getUser() { return { data: { user: USER }, error: null }; },
        async signOut() { return { error: null }; },
      },
    }),
  };
  const f0 = window.fetch.bind(window);
  window.fetch = (u, o) => /functions\/v1\//.test(String(u)) ? Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })) : f0(u, o);
})();
