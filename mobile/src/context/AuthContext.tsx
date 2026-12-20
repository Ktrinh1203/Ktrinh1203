import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, setCsrfToken } from '../api/client';
import { authApi } from '../api/endpoints';
import type { AuthResponse, SelfUser } from '../api/types';

const SESSION_HINT_KEY = 'nl_session_hint';

function hasSessionHint(): boolean {
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function markSessionHint() {
  try {
    window.localStorage.setItem(SESSION_HINT_KEY, '1');
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function clearSessionHint() {
  try {
    window.localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function isPublicGuestRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const rawBase = import.meta.env.BASE_URL || '/';
  const basePrefix = rawBase === '/' ? '' : rawBase.replace(/\/+$/, '');
  let pathname = window.location.pathname;
  if (basePrefix && pathname.startsWith(basePrefix)) {
    pathname = pathname.slice(basePrefix.length) || '/';
  }
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return normalized === '/' || normalized === '/login' || normalized === '/register';
}

interface AuthContextValue {
  user: SelfUser | null;
  isLoading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  register: (data: {
    email: string;
    username: string;
    displayName: string;
    password: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: SelfUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
export const ME_QUERY_KEY = ['auth', 'me'] as const;

// Deduplicates concurrent mount-time /api/auth/me calls (e.g. React <StrictMode> double-effect)
let inFlightMePromise: Promise<AuthResponse> | null = null;

function fetchMeDeduplicated(): Promise<AuthResponse> {
  if (!inFlightMePromise) {
    inFlightMePromise = authApi.me().finally(() => {
      inFlightMePromise = null;
    });
  }
  return inFlightMePromise;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUserState] = useState<SelfUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (isPublicGuestRoute() && !hasSessionHint()) {
      setCsrfToken(null);
      setUserState(null);
      queryClient.setQueryData(ME_QUERY_KEY, null);
      setIsLoading(false);
      return;
    }

    let active = true;
    fetchMeDeduplicated()
      .then((data) => {
        if (!active) return;
        markSessionHint();
        setCsrfToken(data.csrfToken);
        setUserState(data.user);
        queryClient.setQueryData(ME_QUERY_KEY, data);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          clearSessionHint();
        }
        setCsrfToken(null);
        setUserState(null);
        queryClient.setQueryData(ME_QUERY_KEY, null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [queryClient]);

  const login = useCallback<AuthContextValue['login']>(
    async (identifier, password) => {
      const data = await authApi.login({ identifier, password });
      markSessionHint();
      setCsrfToken(data.csrfToken);
      setUserState(data.user);
      queryClient.setQueryData(ME_QUERY_KEY, data);
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
    },
    [queryClient],
  );

  const register = useCallback<AuthContextValue['register']>(
    async (input) => {
      const data = await authApi.register(input);
      markSessionHint();
      setCsrfToken(data.csrfToken);
      setUserState(data.user);
      queryClient.setQueryData(ME_QUERY_KEY, data);
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      clearSessionHint();
      setCsrfToken(null);
      setUserState(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const setUser = useCallback(
    (updatedUser: SelfUser) => {
      setUserState(updatedUser);
      queryClient.setQueryData<AuthResponse | null>(ME_QUERY_KEY, (prev) =>
        prev ? { ...prev, user: updatedUser } : prev,
      );
    },
    [queryClient],
  );

  const value = useMemo(
    () => ({ user, isLoading, login, register, logout, setUser }),
    [user, isLoading, login, register, logout, setUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
