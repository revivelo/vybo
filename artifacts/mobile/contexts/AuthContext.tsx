import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetCurrentUserQueryKey,
  useCompleteOnboarding,
  useGetCurrentUser,
  useLoginUser,
  useLogoutUser,
  useRefreshSession,
  useRegisterUser,
  type AuthSession,
  type OnboardingInput,
  type Profile,
  type RegistrationInput,
} from '@workspace/api-client-react';
import { copy } from '@/constants/copy';
import { clearStoredAuthSession, getStoredAccessTokenExpiry, getStoredRefreshToken, storeAuthSession } from '@/lib/token-storage';

export type VerificationStatus = Profile['verificationStatus'];

export type AccountProfileSummary = Profile;

export type OnboardingProfileInput = OnboardingInput;

interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  profileLoading: boolean;
  user: { id: string; email: string } | null;
  session: AuthSession | null;
  profile: AccountProfileSummary | null;
  profileError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    displayName: string,
    dateOfBirth: string,
    acceptAdultTerms: boolean,
    acceptTerms: boolean,
  ) => Promise<boolean>;
  completeOnboarding: (input: OnboardingProfileInput) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const apiConfigured = Boolean(process.env.EXPO_PUBLIC_DOMAIN);

function errorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object' || !('status' in error)) return null;
  const status = error.status;
  return typeof status === 'number' ? status : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const registerMutation = useRegisterUser();
  const loginMutation = useLoginUser();
  const refreshMutation = useRefreshSession();
  const logoutMutation = useLogoutUser();
  const onboardingMutation = useCompleteOnboarding();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const refreshInFlight = useRef(false);
  const currentProfileQuery = useGetCurrentUser({
    query: {
      enabled: Boolean(session),
      retry: false,
      staleTime: 60_000,
    },
  });
  const profile = currentProfileQuery.data ?? session?.profile ?? null;

  const refreshStoredSession = useCallback(async () => {
    if (refreshInFlight.current || !apiConfigured) return;
    refreshInFlight.current = true;
    try {
      const refreshToken = await getStoredRefreshToken();
      if (!refreshToken) {
        setSession(null);
        return;
      }
      const nextSession = await refreshMutation.mutateAsync({
        data: { refreshToken },
      });
      await storeAuthSession(nextSession);
      setProfileError(null);
      setSession(nextSession);
      queryClient.setQueryData(getGetCurrentUserQueryKey(), nextSession.profile);
    } catch (error) {
      if (errorStatus(error) === 401) {
        await clearStoredAuthSession();
        queryClient.clear();
        setSession(null);
        setProfileError(null);
      } else {
        setProfileError('API_UNAVAILABLE');
      }
    } finally {
      refreshInFlight.current = false;
    }
  }, [queryClient, refreshMutation.mutateAsync]);

  useEffect(() => {
    let active = true;
    const restore = async () => {
      if (!apiConfigured) {
        setLoading(false);
        return;
      }
      try {
        const refreshToken = await getStoredRefreshToken();
        if (!refreshToken) {
          if (active) setLoading(false);
          return;
        }
        const saved = await refreshMutation.mutateAsync({
          data: { refreshToken },
        });
        if (!active) return;
        await storeAuthSession(saved);
        setSession(saved);
        setProfileError(null);
        queryClient.setQueryData(getGetCurrentUserQueryKey(), saved.profile);
      } catch (error) {
        if (!active) return;
        if (errorStatus(error) === 401) {
          await clearStoredAuthSession();
          queryClient.clear();
          setSession(null);
        } else {
          setProfileError('API_UNAVAILABLE');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }, [queryClient, refreshMutation.mutateAsync]);

  useEffect(() => {
    if (!session) return;
    const refreshIfExpiring = async (state?: AppStateStatus) => {
      if (state && state !== 'active') return;
      const expiry = await getStoredAccessTokenExpiry();
      if (!expiry || Date.parse(expiry) - Date.now() < 2 * 60 * 1000) {
        await refreshStoredSession();
      }
    };
    const subscription = AppState.addEventListener('change', (state) => {
      void refreshIfExpiring(state);
    });
    const interval = setInterval(() => {
      void refreshStoredSession();
    }, 10 * 60 * 1000);
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [refreshStoredSession, session]);

  const applySession = useCallback(
    async (nextSession: AuthSession) => {
      await storeAuthSession(nextSession);
      setProfileError(null);
      queryClient.clear();
      queryClient.setQueryData(getGetCurrentUserQueryKey(), nextSession.profile);
      setSession(nextSession);
      setLoading(false);
    },
    [queryClient],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!apiConfigured) throw new Error('API_NOT_CONFIGURED');
      const nextSession = await loginMutation.mutateAsync({
        data: { email: email.trim().toLowerCase(), password },
      });
      await applySession(nextSession);
    },
    [applySession, loginMutation.mutateAsync],
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      dateOfBirth: string,
      acceptAdultTerms: boolean,
      acceptTerms: boolean,
    ) => {
      if (!apiConfigured) throw new Error('API_NOT_CONFIGURED');
      const data: RegistrationInput = {
        email: email.trim().toLowerCase(),
        password,
        displayName: displayName.trim(),
        dateOfBirth,
        acceptAdultTerms,
        acceptTerms,
      };
      const nextSession = await registerMutation.mutateAsync({ data });
      await applySession(nextSession);
      return true;
    },
    [applySession, registerMutation.mutateAsync],
  );

  const completeOnboarding = useCallback(
    async (input: OnboardingProfileInput) => {
      const updated = await onboardingMutation.mutateAsync({ data: input });
      queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
      setSession((current) =>
        current ? { ...current, profile: updated } : current,
      );
    },
    [onboardingMutation.mutateAsync, queryClient],
  );

  const refreshProfile = useCallback(async () => {
    const result = await currentProfileQuery.refetch();
    if (result.data) {
      setSession((current) =>
        current ? { ...current, profile: result.data } : current,
      );
      setProfileError(null);
    } else if (result.error) {
      setProfileError('API_UNAVAILABLE');
    }
  }, [currentProfileQuery.refetch]);

  const signOut = useCallback(async () => {
    const refreshToken = await getStoredRefreshToken();
    try {
      if (refreshToken) {
        await logoutMutation.mutateAsync({ data: { refreshToken } });
      }
    } catch {
      // Always clear local credentials, even when the API is unavailable.
    } finally {
      await clearStoredAuthSession();
      queryClient.clear();
      setSession(null);
      setProfileError(null);
    }
  }, [logoutMutation.mutateAsync, queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured: apiConfigured,
      loading,
      profileLoading: loading || currentProfileQuery.isLoading,
      user: profile ? { id: profile.id, email: profile.email } : null,
      session,
      profile,
      profileError:
        profileError ??
        (currentProfileQuery.isError && !session?.profile
          ? copy.es.authError
          : null),
      signIn,
      signUp,
      completeOnboarding,
      refreshProfile,
      signOut,
    }),
    [
      completeOnboarding,
      currentProfileQuery.isError,
      currentProfileQuery.isLoading,
      loading,
      profile,
      profileError,
      refreshProfile,
      session,
      signIn,
      signOut,
      signUp,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
