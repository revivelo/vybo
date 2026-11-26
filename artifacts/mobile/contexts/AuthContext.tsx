import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  clearStoredAuthSession,
  getStoredAccessToken,
  getStoredRefreshToken,
  storeAuthSession,
} from '@/lib/token-storage';

export interface AuthUser {
  id: string;
  email?: string | null;
  displayName?: string | null;
}

export interface AuthProfile {
  id?: string;
  userId?: string;
  displayName?: string | null;
  bio?: string | null;
  intentions?: string[];
  verificationStatus?:
    | 'UNVERIFIED'
    | 'PENDING'
    | 'VERIFIED'
    | 'FAILED'
    | 'EXPIRED'
    | string;
}

export interface AuthSession {
  accessToken: string;
  refreshToken?: string;
  accessTokenExpiresAt?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  session: AuthSession | null;
  profile: AuthProfile | null;
  isLoading: boolean;
  setSessionData: (
    nextSession: AuthSession | null,
    nextUser?: AuthUser | null,
    nextProfile?: AuthProfile | null,
  ) => Promise<void>;
  refreshProfile: () => Promise<AuthProfile | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getApiBaseUrl(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN?.trim() ?? '';
  if (!domain) return '';
  if (domain.startsWith('http://') || domain.startsWith('https://')) {
    return domain.replace(/\/+$/, '');
  }
  return `https://${domain.replace(/\/+$/, '')}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchCurrentState = useCallback(async (accessToken: string | null) => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || !accessToken) {
      setUser(null);
      setProfile(null);
      return null;
    }

    try {
      const response = await fetch(`${apiBase}/api/auth/me`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
      });

      if (!response.ok) {
        return null;
      }

      const data = (await response.json()) as {
        user?: AuthUser | null;
        profile?: AuthProfile | null;
      };

      const nextUser = data.user ?? null;
      const nextProfile = data.profile ?? null;
      setUser(nextUser);
      setProfile(nextProfile);
      return nextProfile;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const [storedAccess, storedRefresh] = await Promise.all([
          getStoredAccessToken(),
          getStoredRefreshToken(),
        ]);

        if (!active) return;

        if (storedAccess) {
          const currentSession: AuthSession = {
            accessToken: storedAccess,
            refreshToken: storedRefresh ?? undefined,
          };
          setSession(currentSession);
          await fetchCurrentState(storedAccess);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void bootstrap();

    return () => {
      active = false;
    };
  }, [fetchCurrentState]);

  const setSessionData = useCallback(
    async (
      nextSession: AuthSession | null,
      nextUser?: AuthUser | null,
      nextProfile?: AuthProfile | null,
    ) => {
      if (nextSession?.accessToken) {
        await storeAuthSession({
          accessToken: nextSession.accessToken,
          refreshToken: nextSession.refreshToken ?? '',
          accessTokenExpiresAt:
            nextSession.accessTokenExpiresAt ??
            new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        });
        setSession(nextSession);
        if (nextUser !== undefined) setUser(nextUser);
        if (nextProfile !== undefined) setProfile(nextProfile);
        if (nextUser === undefined || nextProfile === undefined) {
          await fetchCurrentState(nextSession.accessToken);
        }
      } else {
        await clearStoredAuthSession();
        setSession(null);
        setUser(null);
        setProfile(null);
      }
    },
    [fetchCurrentState],
  );

  const refreshProfile = useCallback(async () => {
    const token = session?.accessToken ?? (await getStoredAccessToken());
    return fetchCurrentState(token ?? null);
  }, [fetchCurrentState, session?.accessToken]);

  const signOut = useCallback(async () => {
    await clearStoredAuthSession();
    setSession(null);
    setUser(null);
    setProfile(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      profile,
      isLoading,
      setSessionData,
      refreshProfile,
      signOut,
    }),
    [user, session, profile, isLoading, setSessionData, refreshProfile, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}