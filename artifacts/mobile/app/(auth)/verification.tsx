import React from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Redirect, router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton, Notice, PageTitle } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

const verificationArtwork = require('@/assets/images/discover-artwork.png');

export default function VerificationScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, profile, signOut } = useAuth();
  const { t } = useLocale();
  const topInset =
    Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset =
    Platform.OS === 'web' ? Math.max(insets.bottom, 34) : insets.bottom;
  const statusMessage =
    profile?.verificationStatus === 'PENDING'
      ? t('verificationPending')
      : profile?.verificationStatus === 'FAILED' ||
          profile?.verificationStatus === 'EXPIRED'
        ? t('verificationFailed')
        : t('verificationUnavailable');

  if (!user) {
    return <Redirect href="/(auth)/welcome" />;
  }

  const handleSignOut = async () => {
    await signOut();
    router.replace('/(auth)/welcome');
  };

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: topInset + 20,
          paddingBottom: bottomInset + 18,
        },
      ]}
    >
      <View style={styles.content}>
        <View style={[styles.artworkWrap, { backgroundColor: colors.card }]}>
          <Image source={verificationArtwork} style={styles.artwork} />
          <View style={[styles.shieldBadge, { backgroundColor: colors.secondary }]}>
            <Feather name="shield" size={20} color={colors.primary} />
          </View>
        </View>
        <PageTitle
          eyebrow={t('realPerson')}
          title={t('verificationTitle')}
          subtitle={t('verificationBody')}
        />
        <Notice
          title={t('unavailableTitle')}
          message={statusMessage}
          tone={profile?.verificationStatus === 'FAILED' ? 'warning' : 'info'}
        />
        <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
          {t('verificationNoBadge')}
        </Text>
        <View style={styles.actions}>
          <AppButton
            label={t('signOut')}
            variant="secondary"
            onPress={() => void handleSignOut()}
            testID="verification-sign-out"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24 },
  content: { flex: 1, justifyContent: 'center', gap: 22 },
  artworkWrap: {
    width: 96,
    height: 96,
    borderRadius: 30,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  artwork: { width: 96, height: 96 },
  shieldBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 36,
    height: 36,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disclaimer: { fontSize: 12, lineHeight: 19 },
  actions: { marginTop: 4 },
});
