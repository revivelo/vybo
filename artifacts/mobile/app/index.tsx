import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { AppButton, AppScreen, Notice } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

export default function IndexRoute() {
  const colors = useColors();
  const {
    loading,
    profileLoading,
    session,
    profile,
    profileError,
    refreshProfile,
  } = useAuth();
  const { t } = useLocale();

  if (loading || (session && profileLoading)) {
    return (
      <AppScreen contentStyle={styles.loading}>
        <ActivityIndicator size="large" color={colors.primary} />
      </AppScreen>
    );
  }

  if (!session) {
    return <Redirect href="/(auth)/welcome" />;
  }

  if (profileError) {
    return (
      <AppScreen contentStyle={styles.problem}>
        <Notice
          title={t('unavailableTitle')}
          message={t('profileSaved')}
          tone="danger"
        />
        <AppButton
          label={t('retry')}
          onPress={() => void refreshProfile()}
          variant="secondary"
          testID="profile-load-retry"
        />
      </AppScreen>
    );
  }

  if (!profile?.onboardingCompleted) {
    return <Redirect href="/(auth)/onboarding" />;
  }

  if (profile.verificationStatus !== 'VERIFIED') {
    return <Redirect href="/(auth)/verification" />;
  }

  return <Redirect href="/(tabs)" />;
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', justifyContent: 'center' },
  problem: { justifyContent: 'center', gap: 14, paddingHorizontal: 24 },
});
