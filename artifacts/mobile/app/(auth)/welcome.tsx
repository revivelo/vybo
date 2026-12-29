import React from 'react';
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton, Notice } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';
import type { Locale } from '@/constants/copy';

const welcomeBackground = require('@/assets/images/welcome-bg.png');

const PILLARS = [
  { key: 'friends', es: 'Amigos', en: 'Friends', icon: 'users' as const },
  { key: 'plans', es: 'Planes', en: 'Plans', icon: 'calendar' as const },
  { key: 'dates', es: 'Citas', en: 'Dates', icon: 'heart' as const },
] as const;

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
    <View style={styles.screen}>
      <StatusBar style="light" />

      <View
        style={[
          styles.content,
          {
            paddingTop: topInset + 12,
            paddingBottom: bottomInset + 22,
          },
        ]}
      >
        <View style={styles.topRow}>
          <View style={styles.localeSwitch}>
            {(['es', 'en'] as const).map((choice) => {
              const selected = locale === choice;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    choice === 'es'
                      ? t('languageSpanish')
                      : t('languageEnglish')
                  }
                  accessibilityState={{ selected }}
                  key={choice}
                  onPress={() => switchLocale(choice)}
                  style={[
                    styles.localeButton,
                    selected && { backgroundColor: colors.primary },
                  ]}
                  testID={`locale-${choice}`}
                >
                  <Text
                    style={[
                      styles.localeText,
                      { color: selected ? '#06131A' : colors.welcomeMuted },
                      selected && styles.localeTextSelected,
                    ]}
                  >
                    {choice.toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Imagen centrada con aire arriba y abajo */}
        <View style={styles.artworkWrap}>
          <Image
            source={welcomeBackground}
            resizeMode="contain"
            style={styles.heroImage}
          />
        </View>

        <View style={styles.bottomGroup}>
          <Text style={[styles.title, { color: colors.welcomeText }]}>
            {t('welcomeTitle')}
          </Text>

          <View style={styles.pillarsRow}>
            {PILLARS.map((pillar) => (
              <View key={pillar.key} style={styles.pillarCard}>
                <Feather name={pillar.icon} size={18} color={colors.primary} />
                <Text
                  style={[styles.pillarLabel, { color: colors.welcomeText }]}
                >
                  {locale === 'es' ? pillar.es : pillar.en}
                </Text>
              </View>
            ))}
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
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#060C18',
  },
  content: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  localeSwitch: {
    flexDirection: 'row',
    borderRadius: 16,
    padding: 3,
    backgroundColor: 'rgba(10, 22, 36, 0.72)',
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
  artworkWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  heroImage: {
    width: '100%',
    height: '100%',
    maxHeight: 360,
  },
  bottomGroup: {
    gap: 18,
  },
  title: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700',
    letterSpacing: -0.6,
    textAlign: 'center',
    fontFamily: 'Georgia',
  },
  pillarsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  pillarCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(12, 26, 42, 0.78)',
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  pillarLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  actions: {
    gap: 8,
  },
});