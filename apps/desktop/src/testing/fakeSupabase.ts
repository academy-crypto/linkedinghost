/**
 * Fake de `@supabase/supabase-js` partilhado pelos testes de boot do App
 * (App.authEvents.test.tsx / App.preAuth.test.tsx). Cliente 100 % local —
 * nenhum pedido de rede sai daqui — com auth sintética e um query builder
 * compatível com os selects do arranque (`.select().eq().limit()` /
 * `.maybeSingle()`). Os estado (sessão atual, listeners, tabela de linhas)
 * vive no `state` criado por cada teste, que a fábrica fecha em closures.
 */
export interface FakeSessionUser {
  id: string;
  email: string;
  user_metadata: Record<string, unknown>;
  app_metadata: Record<string, unknown>;
}

export interface FakeSession {
  access_token: string;
  user: FakeSessionUser;
}

export interface FakeSupabaseState {
  listeners: Array<(event: string, session: FakeSession | null) => void>;
  session: FakeSession | null;
  /** nº de createClient feitos — os testes H4/CLIENT-01 dependem dele. */
  createClientCalls: number;
  /** Linhas devolvidas por `from(table).select()… .limit(n)`. */
  rowsFor: (table: string) => unknown[];
  /** Emite um evento para os listeners onAuthStateChange registados. */
  emit: (event: string, session: FakeSession | null) => void;
}

export function createFakeSupabaseState(): FakeSupabaseState {
  const state: FakeSupabaseState = {
    listeners: [],
    session: null,
    createClientCalls: 0,
    rowsFor: () => [],
    emit: (event, session) => {
      for (const l of [...state.listeners]) l(event, session);
    },
  };
  return state;
}

/** Fábrica do módulo mockado: `vi.mock("@supabase/supabase-js", () => fakeSupabaseModule(state))`. */
export function fakeSupabaseModule(state: FakeSupabaseState) {
  return {
    createClient: () => {
      state.createClientCalls += 1;
      return {
        auth: {
          getSession: async () => ({ data: { session: state.session } }),
          onAuthStateChange: (cb: (event: string, session: FakeSession | null) => void) => {
            state.listeners.push(cb);
            return {
              data: { subscription: { unsubscribe: () => { state.listeners = []; } } },
            };
          },
          signOut: async () => {
            state.session = null;
            state.emit("SIGNED_OUT", null);
          },
          signInWithPassword: async () => ({
            data: { session: state.session, user: state.session?.user ?? null },
            error: null,
          }),
          signUp: async () => ({
            data: { session: state.session, user: state.session?.user ?? null },
            error: null,
          }),
        },
        from: (table: string) => {
          const resolve = () => Promise.resolve({ data: state.rowsFor(table), error: null });
          const qb: Record<string, unknown> = {};
          qb.select = () => qb;
          qb.eq = () => qb;
          qb.order = () => qb;
          qb.limit = resolve;
          qb.maybeSingle = () => Promise.resolve({ data: null, error: null });
          qb.insert = () => qb;
          qb.update = () => qb;
          qb.delete = () => qb;
          return qb;
        },
        rpc: async () => ({ data: null, error: null }),
        channel: (_name: string) => {
          return {
            on: (_event: string, _filter: Record<string, unknown>, _callback: () => void) => ({ subscribe: () => ({}) }),
          };
        },
        removeChannel: (_channel: Record<string, unknown>) => {
          // no-op in tests
        },
      };
    },
  };
}
