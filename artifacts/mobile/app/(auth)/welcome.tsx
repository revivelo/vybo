import React from 'react';
import {
  ImageBackground,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton, Notice } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';
import type { Locale } from '@/constants/copy';

const welcomeArtwork = require('@/assets/images/connection-artwork.png');
const brandIcon = require('@/assets/images/icon.png');

export default function WelcomeScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { configured } = useAuth();
  const { locale, setLocale, t } = useLocale();
  const topInset =
    Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset =
    Platform.OS === 'web' ? Math.max(insets.bottom, 34) : insets.bottom;

  const switchLocale = (nextLocale: Locale) => setLocale(nextLocale);

  return (
    <ImageBackground
      source={welcomeArtwork}
      resizeMode="cover"
      style={styles.background}
    >
      <StatusBar style="light" />
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: colors.heroScrim },
        ]}
      />
      <View
        style={[
          styles.content,
          {
            paddingTop: topInset + 18,
            paddingBottom: bottomInset + 18,
            backgroundColor: colors.heroScrim,
          },
        ]}
      >
        <View style={styles.topRow}>
          <View style={styles.brandGroup}>
            <ImageBackground source={brandIcon} style={styles.brandIcon} />
            <Text style={[styles.brand, { color: colors.welcomeText }]}>
              {t('brand')}
            </Text>
          </View>
          <View style={styles.localeSwitch}>
            {(['es', 'en'] as const).map((choice) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  choice === 'es' ? t('languageSpanish') : t('languageEnglish')
                }
                accessibilityState={{ selected: locale === choice }}
                key={choice}
                onPress={() => switchLocale(choice)}
                style={[
                  styles.localeButton,
                  { backgroundColor: colors.welcomeSwitch },
                  locale === choice && {
                    backgroundColor: colors.welcomeSwitchSelected,
                    borderColor: colors.welcomeBorder,
                  },
                ]}
                testID={`locale-${choice}`}
              >
                <Text
                  style={[
                    styles.localeText,
                    { color: colors.welcomeMuted },
                    locale === choice && styles.localeTextSelected,
                    locale === choice && {
                      color: colors.welcomeSwitchText,
                    },
                  ]}
                >
                  {choice.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.hero}>
          <Text style={[styles.eyebrow, { color: colors.welcomeAccent }]}>
            {t('welcomeEyebrow')}
          </Text>
          <Text style={[styles.title, { color: colors.welcomeText }]}>
            {t('welcomeTitle')}
          </Text>
          <Text style={[styles.body, { color: colors.welcomeMuted }]}>
            {t('welcomeBody')}
          </Text>
          <View style={styles.promise}>
            <View style={[styles.promiseRule, { backgroundColor: colors.primary }]} />
            <Text style={[styles.promiseText, { color: colors.welcomeText }]}>
              {t('trustPromise')}
            </Text>
          </View>
        </View>

        <View style={styles.actions}>
          {!configured ? (
            <Notice
              title={t('backendMissingTitle')}
              message={t('backendMissingBody')}
              tone="warning"
            />
          ) : null}
          <AppButton
            label={t('createAccount')}
            onPress={() => router.push('/(auth)/create-account')}
            testID="welcome-create-account"
          />
          <AppButton
            label={t('signIn')}
            onPress={() => router.push('/(auth)/sign-in')}
            variant="ghost"
            testID="welcome-sign-in"
          />
          <Text style={[styles.footer, { color: colors.welcomeMuted }]}>
            {t('tagline')}
          </Text>
        </View>
      </View>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1 },
  content: {
    flex: 1,
    paddingHorizontal: 23,
    justifyContent: 'space-between',
  },
  brandGroup: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandIcon: { width: 27, height: 27, borderRadius: 9, overflow: 'hidden' },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brand: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 2.6,
  },
  localeSwitch: {
    flexDirection: 'row',
    borderRadius: 16,
    padding: 3,
  },
  localeButton: {
    minWidth: 40,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  localeText: { fontSize: 11, fontWeight: '700' },
  localeTextSelected: { fontWeight: '800' },
  hero: { gap: 15, paddingVertical: 26 },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.7,
  },
  title: {
    fontSize: 49,
    lineHeight: 55,
    fontWeight: '700',
    letterSpacing: -1.4,
    maxWidth: 350,
    fontFamily: 'Georgia',
  },
  body: { fontSize: 16, lineHeight: 24, maxWidth: 320 },
  promise: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  promiseRule: { width: 28, height: 2 },
  promiseText: { fontSize: 13, fontWeight: '600' },
  actions: { gap: 11, paddingBottom: 4 },
  footer: {
    textAlign: 'center',
    fontSize: 12,
    marginTop: 6,
  },
});
