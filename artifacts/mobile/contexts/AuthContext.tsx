import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  requireSupabaseClient,
} from '@/lib/supabase';

export type VerificationStatus =
  | 'NOT_STARTED'
  | 'PENDING'
  | 'VERIFIED'
  | 'FAILED'
  | 'EXPIRED'
  | 'MANUAL_REVIEW';

export interface AccountProfileSummary {
  displayName: string;
  onboardingCompleted: boolean;
  verificationStatus: VerificationStatus;
}

export interface OnboardingProfileInput {
  displayName: string;
  bio: string;
  relationshipIntentions: string[];
}

interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  profileLoading: boolean;
  user: User | null;
  session: Session | null;
  profile: AccountProfileSummary | null;
  profileError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    displayName: string,
    dateOfBirth: string,
  ) => Promise<boolean>;
  completeOnboarding: (input: OnboardingProfileInput) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isVerificationStatus(value: unknown): value is VerificationStatus {
  return (
    value === 'NOT_STARTED' ||
    value === 'PENDING' ||
    value === 'VERIFIED' ||
    value === 'FAILED' ||
    value === 'EXPIRED' ||
    value === 'MANUAL_REVIEW'
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AccountProfileSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadProfile = useCallback(async (userId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setProfile(null);
      setProfileError('SUPABASE_NOT_CONFIGURED');
      return;
    }

    setProfileLoading(true);
    setProfileError(null);
    try {
      const { data: profileData, error: profileFetchError } = await supabase
        .from('profiles')
        .select('display_name, onboarding_completed')
        .eq('id', userId)
        .maybeSingle();

      if (profileFetchError) {
        throw profileFetchError;
      }

      if (!profileData) {
        setProfile(null);
        return;
      }

      const { data: verificationData, error: verificationFetchError } =
        await supabase
          .from('verification_results')
          .select('status')
          .eq('user_id', userId)
          .eq('verification_type', 'REAL_PERSON')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

      if (verificationFetchError) {
        throw verificationFetchError;
      }

      setProfile({
        displayName: profileData.display_name,
        onboardingCompleted: profileData.onboarding_completed,
        verificationStatus: isVerificationStatus(verificationData?.status)
          ? verificationData.status
          : 'NOT_STARTED',
      });
    } catch (error) {
      setProfileError(
        error instanceof Error ? error.message : 'PROFILE_LOAD_FAILED',
      );
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setProfileError(error.message);
        }
        setSession(data.session);
        setLoading(false);
        if (data.session?.user) {
          void loadProfile(data.session.user.id);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setProfileError(
          error instanceof Error ? error.message : 'SESSION_LOAD_FAILED',
        );
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setProfile(null);
      setProfileError(null);
      if (nextSession?.user) {
        void loadProfile(nextSession.user.id);
      } else {
        setProfileLoading(false);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    const supabase = requireSupabaseClient();
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
  }, []);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      dateOfBirth: string,
    ) => {
      const supabase = requireSupabaseClient();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: displayName,
            date_of_birth: dateOfBirth,
          },
        },
      });
      if (error) throw error;
      return Boolean(data.session);
    },
    [],
  );

  const completeOnboarding = useCallback(
    async (input: OnboardingProfileInput) => {
      if (!session?.user) {
        throw new Error('AUTH_REQUIRED');
      }
      const supabase = requireSupabaseClient();
      const { data, error } = await supabase
        .from('profiles')
        .update({
          display_name: input.displayName.trim(),
          bio: input.bio.trim(),
          relationship_intentions: input.relationshipIntentions,
          onboarding_completed: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', session.user.id)
        .select('id')
        .single();

      if (error) throw error;
      if (!data) throw new Error('PROFILE_NOT_FOUND');
      await loadProfile(session.user.id);
    },
    [loadProfile, session],
  );

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await loadProfile(session.user.id);
    } else {
      setProfile(null);
    }
  }, [loadProfile, session]);

  const signOut = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured: isSupabaseConfigured,
      loading,
      profileLoading,
      user: session?.user ?? null,
      session,
      profile,
      profileError,
      signIn,
      signUp,
      completeOnboarding,
      refreshProfile,
      signOut,
    }),
    [
      loading,
      profile,
      profileError,
      profileLoading,
      refreshProfile,
      session,
      signIn,
      signOut,
      signUp,
      completeOnboarding,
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
