import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthSessionResponse, Me } from '@comfyremote/shared';
import { create } from 'zustand';

const STORAGE_KEY = 'comfyremote.auth.v2';

interface PersistedAuth {
  accessToken: string;
  refreshToken: string;
  me: Me;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  me: Me | null;
  /** `true` until AsyncStorage hydration has finished on app start. */
  hydrating: boolean;
  setSession: (session: AuthSessionResponse) => Promise<void>;
  setMe: (me: Me) => Promise<void>;
  clear: () => Promise<void>;
  hydrate: () => Promise<void>;
}

/**
 * Auth state, persisted to AsyncStorage so a logged-in user doesn't have
 * to re-authenticate every cold start. Persistence is a simple read +
 * write of the whole blob �� the token volume is tiny and this avoids a
 * dependency on `zustand/middleware/persist` which has some quirks with
 * AsyncStorage's Promise-based API.
 */
export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  refreshToken: null,
  me: null,
  hydrating: true,
  setSession: async (session) => {
    const payload: PersistedAuth = {
      accessToken: session.session.accessToken,
      refreshToken: session.session.refreshToken,
      me: session.user,
    };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    set({
      accessToken: payload.accessToken,
      refreshToken: payload.refreshToken,
      me: payload.me,
      hydrating: false,
    });
  },
  setMe: async (me) => {
    set((state) => {
      if (!state.accessToken || !state.refreshToken) return state;
      const payload: PersistedAuth = {
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        me,
      };
      void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return { ...state, me };
    });
  },
  clear: async () => {
    await AsyncStorage.removeItem(STORAGE_KEY);
    set({ accessToken: null, refreshToken: null, me: null, hydrating: false });
  },
  hydrate: async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedAuth;
        set({
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken ?? null,
          me: parsed.me,
        });
      }
    } catch {
      // Corrupt blob �� treat as logged out.
    } finally {
      set({ hydrating: false });
    }
  },
}));
