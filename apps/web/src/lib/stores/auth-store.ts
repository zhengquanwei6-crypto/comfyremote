import type { Me, Session } from '@comfyremote/shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AuthState {
  accessToken: string | null;
  accessTokenExpiresAt: string | null;
  refreshToken: string | null;
  refreshTokenExpiresAt: string | null;
  me: Me | null;
  hydrated: boolean;
  setSession: (session: Session, me: Me) => void;
  setMe: (me: Me) => void;
  clear: () => void;
  markHydrated: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      accessTokenExpiresAt: null,
      refreshToken: null,
      refreshTokenExpiresAt: null,
      me: null,
      hydrated: false,
      setSession: (session, me) =>
        set({
          accessToken: session.accessToken,
          accessTokenExpiresAt: session.accessTokenExpiresAt,
          refreshToken: session.refreshToken,
          refreshTokenExpiresAt: session.refreshTokenExpiresAt,
          me,
        }),
      setMe: (me) => set({ me }),
      clear: () =>
        set({
          accessToken: null,
          accessTokenExpiresAt: null,
          refreshToken: null,
          refreshTokenExpiresAt: null,
          me: null,
        }),
      markHydrated: () => set({ hydrated: true }),
    }),
    {
      name: 'comfyremote-auth-v2',
      partialize: (s) => ({
        accessToken: s.accessToken,
        accessTokenExpiresAt: s.accessTokenExpiresAt,
        refreshToken: s.refreshToken,
        refreshTokenExpiresAt: s.refreshTokenExpiresAt,
        me: s.me,
      }),
      onRehydrateStorage: () => (state) => {
        state?.markHydrated();
      },
    },
  ),
);
