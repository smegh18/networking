import { create } from 'zustand';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isNewUser: boolean;
  /** True when the user explicitly logged in via the Admin Login screen. */
  adminSession: boolean;
  /** A Firebase user exists but their profile could not be loaded (offline, auth sync failed). */
  profileLoadFailed: boolean;
}

interface AuthActions {
  setUser: (user: User | null) => void;
  setLoading: (isLoading: boolean) => void;
  setNewUser: (isNewUser: boolean) => void;
  setAdminSession: (adminSession: boolean) => void;
  setProfileLoadFailed: (failed: boolean) => void;
  clearAuth: () => void;
}

type AuthStore = AuthState & AuthActions;

const initialState: AuthState = {
  user: null,
  isAuthenticated: false,
  isLoading: true,
  isNewUser: false,
  adminSession: false,
  profileLoadFailed: false,
};

export const useAuthStore = create<AuthStore>((set) => ({
  ...initialState,

  setUser: (user) => {
    const isAuthenticated = !!user && user.profileComplete !== false;
    set({
      user,
      isAuthenticated,
      isLoading: false,
      profileLoadFailed: false,
    });
  },

  setLoading: (isLoading) => set({ isLoading }),

  setNewUser: (isNewUser) => set({ isNewUser }),

  setAdminSession: (adminSession) => set({ adminSession }),

  // A failed load never keeps another member's profile on screen.
  setProfileLoadFailed: (failed) =>
    set(failed ? { profileLoadFailed: true, isLoading: false, user: null, isAuthenticated: false } : { profileLoadFailed: false, isLoading: false }),

  clearAuth: () => set({ ...initialState, isLoading: false }),
}));
