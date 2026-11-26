import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import {
  AppButton,
  AppScreen,
  Notice,
  PageTitle,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useColors } from '@/hooks/useColors';

export default function ProfileScreen() {
  const colors = useColors();
  const { user, profile, signOut } = useAuth();
  const { locale, setLocale, t } = useLocale();
  const { mode, toggleMode } = useThemeMode();

  const handleSignOut = async () => {
    await signOut();
    router.replace('/(auth)/welcome');
  };

  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <PageTitle title={t('profile')} subtitle={t('profilePrivacy')} />
      <View style={[styles.profileCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.avatar, { backgroundColor: colors.secondary }]}>
          <Feather name="user" size={24} color={colors.primary} />
        </View>
        <View style={styles.profileText}>
          <Text style={[styles.name, { color: colors.foreground }]}>
            {profile?.displayName ?? ''}
          </Text>
          <Text style={[styles.email, { color: colors.mutedForeground }]}>
            {user?.email}
          </Text>
        </View>
      </View>
      <Notice
        title={t('realPerson')}
        message={t('verificationNoBadge')}
        tone="warning"
      />
      <View style={[styles.settings, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.section, { color: colors.foreground }]}>
          {t('theme')}
        </Text>
        <AppButton
          label={mode === 'dark' ? t('lightMode') : t('darkMode')}
          onPress={toggleMode}
          variant="secondary"
          testID="profile-toggle-theme"
        />
        <Text style={[styles.section, { color: colors.foreground }]}>
          {t('language')}
        </Text>
        <View style={styles.languageRow}>
          <AppButton
            label={t('languageSpanish')}
            onPress={() => setLocale('es')}
            variant={locale === 'es' ? 'primary' : 'secondary'}
            testID="profile-language-es"
          />
          <AppButton
            label={t('languageEnglish')}
            onPress={() => setLocale('en')}
            variant={locale === 'en' ? 'primary' : 'secondary'}
            testID="profile-language-en"
          />
        </View>
      </View>
      <AppButton
        label={t('signOut')}
        onPress={() => void handleSignOut()}
        variant="ghost"
        testID="profile-sign-out"
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 19 },
  profileCard: {
    borderWidth: 1,
    borderRadius: 21,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatar: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileText: { flex: 1, gap: 4 },
  name: { fontSize: 19, fontWeight: '700', fontFamily: 'Georgia' },
  email: { fontSize: 12 },
  settings: { gap: 13, padding: 16, borderRadius: 20, borderWidth: 1 },
  section: { fontSize: 14, fontWeight: '700', marginTop: 3, letterSpacing: 0.2 },
  languageRow: { flexDirection: 'row', gap: 10 },
});
