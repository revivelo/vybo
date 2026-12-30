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

export interface AuthProfile {
  id: string;
  email: string;
  displayName: string;
  dateOfBirth?: string | null;
  bio?: string | null;
  relationshipIntentions?: string[];
  interests?: string[];
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  maxDistanceKm?: number | null;
  strictDistance?: boolean | null;
  showAge?: boolean;
  showCity?: boolean;
  onboardingCompleted?: boolean;
  verificationStatus?:
    | 'UNVERIFIED'
    | 'PENDING'
    | 'VERIFIED'
    | 'FAILED'
    | 'EXPIRED'
    | string;
  visibility?: string;
}

export type AuthUser = AuthProfile;

export interface AuthSession {
  accessToken: string;
  refreshToken?: string;
  accessTokenExpiresAt?: string;
}

export interface OnboardingProfileInput {
  displayName: string;
  bio: string;
  country?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  maxDistanceKm?: number;
  strictDistance?: boolean;
  showCity?: boolean;
  relationshipIntentions: Array<
    'relationship' | 'dating' | 'friendship' | 'companionship'
  >;
}

interface AuthContextValue {
  configured: boolean;
  user: AuthUser | null;
  session: AuthSession | null;
  profile: AuthProfile | null;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (payload: Record<string, unknown>) => Promise<boolean>;
  completeOnboarding: (input: OnboardingProfileInput) => Promise<void>;
  setSessionData: (
    nextSession: AuthSession | null,
    nextProfile?: AuthProfile | null,
  ) => Promise<void>;
  refreshProfile: () => Promise<AuthProfile | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const FALLBACK_DOMAIN = 'vybo-yyqy.onrender.com';

function getApiBaseUrl(): string {
  const domain =
    process.env.EXPO_PUBLIC_DOMAIN?.trim() || FALLBACK_DOMAIN;
  if (!domain) return '';
  if (domain.startsWith('http://') || domain.startsWith('https://')) {
    return domain.replace(/\/+$/, '');
  }
  return `https://${domain.replace(/\/+$/, '')}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const apiBase = getApiBaseUrl();
  const configured = Boolean(apiBase);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchCurrentState = useCallback(
    async (accessToken: string | null) => {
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
          if (response.status === 401) {
            await clearStoredAuthSession();
            setSession(null);
            setUser(null);
            setProfile(null);
          }
          return null;
        }

        // GET /api/auth/me devuelve directamente publicProfile(user)
        const data = (await response.json()) as AuthProfile & {
          profile?: AuthProfile | null;
        };

        const resolvedProfile = data?.id ? data : data?.profile ?? null;
        setUser(resolvedProfile);
        setProfile(resolvedProfile);
        return resolvedProfile;
      } catch {
        return null;
      }
    },
    [apiBase],
  );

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
        } else if (apiBase) {
          // Despierta el contenedor de Render en segundo plano antes del login
          void fetch(`${apiBase}/api/healthz`, { method: 'GET' }).catch(
            () => undefined,
          );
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
  }, [apiBase, fetchCurrentState]);

  const setSessionData = useCallback(
    async (
      nextSession: AuthSession | null,
      nextProfile?: AuthProfile | null,
    ) => {
      if (nextSession?.accessToken) {
        setSession(nextSession);

        if (nextProfile) {
          setUser(nextProfile);
          setProfile(nextProfile);
        }

        const persistPromise = storeAuthSession({
          accessToken: nextSession.accessToken,
          refreshToken: nextSession.refreshToken ?? '',
          accessTokenExpiresAt:
            nextSession.accessTokenExpiresAt ??
            new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        });

        if (!nextProfile) {
          await Promise.all([
            persistPromise,
            fetchCurrentState(nextSession.accessToken),
          ]);
        } else {
          await persistPromise;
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

  const handleAuthResponse = useCallback(
    async (response: Response) => {
      const payload = (await response.json()) as {
        error?: string;
        accessToken?: string;
        refreshToken?: string;
        accessTokenExpiresAt?: string;
        profile?: AuthProfile | null;
      };

      if (!response.ok) {
        throw new Error(payload.error || 'Authentication failed');
      }

      if (!payload.accessToken) {
        throw new Error('Missing access token in auth response');
      }

      await setSessionData(
        {
          accessToken: payload.accessToken,
          refreshToken: payload.refreshToken,
          accessTokenExpiresAt: payload.accessTokenExpiresAt,
        },
        payload.profile ?? null,
      );
    },
    [setSessionData],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!apiBase) {
        throw new Error('API not configured');
      }
      const response = await fetch(`${apiBase}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      await handleAuthResponse(response);
    },
    [apiBase, handleAuthResponse],
  );

  const signUp = useCallback(
    async (body: Record<string, unknown>): Promise<boolean> => {
      if (!apiBase) {
        throw new Error('API not configured');
      }
      const response = await fetch(`${apiBase}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      await handleAuthResponse(response);
      return true;
    },
    [apiBase, handleAuthResponse],
  );

  const completeOnboarding = useCallback(
    async (input: OnboardingProfileInput) => {
      if (!apiBase) {
        throw new Error('API not configured');
      }
      const token = session?.accessToken ?? (await getStoredAccessToken());
      if (!token) {
        throw new Error('Authentication required');
      }

      const normalizedCity = String(input.city ?? '').trim();
      const normalizedCountry = String(input.country ?? '').trim();

      const normalizedInput: OnboardingProfileInput = {
        ...input,
        displayName: String(input.displayName ?? '').trim(),
        bio: String(input.bio ?? '').trim(),
        country: normalizedCountry,
        city: normalizedCity,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        maxDistanceKm: input.maxDistanceKm ?? 50,
        strictDistance: input.strictDistance ?? false,
        showCity: input.showCity ?? true,
      };

      const response = await fetch(`${apiBase}/api/profile/onboarding`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(normalizedInput),
      });

      const payload = (await response.json()) as AuthProfile & {
        error?: string;
        profile?: AuthProfile | null;
      };

      if (!response.ok) {
        throw new Error(payload.error || 'Failed to save profile');
      }

      const updatedProfile = payload?.id ? payload : payload?.profile ?? null;
      if (updatedProfile) {
        const mergedProfile: AuthProfile = {
          ...updatedProfile,
          city: updatedProfile.city ?? normalizedInput.city,
          latitude: updatedProfile.latitude ?? normalizedInput.latitude,
          longitude: updatedProfile.longitude ?? normalizedInput.longitude,
          maxDistanceKm:
            updatedProfile.maxDistanceKm ?? normalizedInput.maxDistanceKm,
          strictDistance:
            updatedProfile.strictDistance ?? normalizedInput.strictDistance,
          showCity: updatedProfile.showCity ?? normalizedInput.showCity,
        };
        setUser(mergedProfile);
        setProfile(mergedProfile);
      } else {
        await fetchCurrentState(token);
      }
    },
    [apiBase, fetchCurrentState, session?.accessToken],
  );

  const refreshProfile = useCallback(async () => {
    const token = session?.accessToken ?? (await getStoredAccessToken());
    return fetchCurrentState(token ?? null);
  }, [fetchCurrentState, session?.accessToken]);

  const signOut = useCallback(async () => {
    try {
      const refreshToken =
        session?.refreshToken ?? (await getStoredRefreshToken());
      if (apiBase && refreshToken) {
        await fetch(`${apiBase}/api/auth/logout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
      }
    } catch {
      // Ignoramos fallos de red al cerrar sesión local
    } finally {
      await clearStoredAuthSession();
      setSession(null);
      setUser(null);
      setProfile(null);
    }
  }, [apiBase, session?.refreshToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured,
      user,
      session,
      profile,
      isLoading,
      signIn,
      signUp,
      completeOnboarding,
      setSessionData,
      refreshProfile,
      signOut,
    }),
    [
      configured,
      user,
      session,
      profile,
      isLoading,
      signIn,
      signUp,
      completeOnboarding,
      setSessionData,
      refreshProfile,
      signOut,
    ],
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