import React, { useState } from 'react';
import {
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Redirect, router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CountryCityPicker,
  formatCityWithCountry,
  splitCityAndCountry,
} from '@/components/CountryCityPicker';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import {
  AppButton,
  Field,
  Notice,
  PageTitle,
  SelectableChip,
} from '@/components/ui';
import { useAuth, type OnboardingProfileInput } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

const intentionOptions = [
  { key: 'relationship', copyKey: 'intentionRelationship' },
  { key: 'dating', copyKey: 'intentionDating' },
  { key: 'friendship', copyKey: 'intentionFriendship' },
  { key: 'companionship', copyKey: 'intentionCompanionship' },
] as const;

export default function OnboardingScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, profile, completeOnboarding } = useAuth();
  const { locale, t } = useLocale();

  const initialLocation = splitCityAndCountry(profile?.city);

  const [displayName, setDisplayName] = useState(
    profile?.displayName ?? '',
  );
  const [bio, setBio] = useState('');
  const [country, setCountry] = useState(initialLocation.country);
  const [city, setCity] = useState(initialLocation.city);
  const [coords, setCoords] = useState<{
    latitude: number | null;
    longitude: number | null;
  }>({
    latitude: profile?.latitude ?? null,
    longitude: profile?.longitude ?? null,
  });
  const [intentions, setIntentions] = useState<
    OnboardingProfileInput['relationshipIntentions']
  >([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const topInset =
    Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset =
    Platform.OS === 'web' ? Math.max(insets.bottom, 34) : insets.bottom;

  if (!user) {
    return <Redirect href="/(auth)/welcome" />;
  }

  const toggleIntention = (
    value: OnboardingProfileInput['relationshipIntentions'][number],
  ) => {
    setIntentions((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  };

  const handleContinue = async () => {
    Keyboard.dismiss();
    setError('');

    const safeName = String(displayName ?? '').trim();
    const safeBio = String(bio ?? '').trim();
    const safeCountry = String(country ?? '').trim();
    const safeCity = String(city ?? '').trim();

    if (!safeName) {
      setError(t('formRequired'));
      return;
    }
    if (!safeCountry || !safeCity) {
      setError(
        locale === 'es'
          ? 'Selecciona tu país y tu ciudad para continuar.'
          : 'Select your country and city to continue.',
      );
      return;
    }
    if (intentions.length === 0) {
      setError(t('selectIntention'));
      return;
    }

    setSaving(true);
    try {
      await completeOnboarding({
        displayName: safeName,
        bio: safeBio,
        country: safeCountry,
        city: formatCityWithCountry(safeCity, safeCountry),
        latitude: coords.latitude,
        longitude: coords.longitude,
        relationshipIntentions: intentions,
      });
      router.replace('/(auth)/verification');
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : t('profileSaved'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollViewCompat
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: topInset + 26, paddingBottom: bottomInset + 28 },
        ]}
        bottomOffset={74}
      >
        <View style={[styles.stepBadge, { backgroundColor: colors.secondary }]}>
          <Feather name="user-check" size={17} color={colors.primary} />
          <Text style={[styles.stepLabel, { color: colors.primary }]}>01 / 03</Text>
        </View>
        <PageTitle title={t('onboardingTitle')} subtitle={t('onboardingDescription')} />
        {error ? (
          <Notice title={t('unavailableTitle')} message={error} tone="danger" />
        ) : null}

        <Field
          label={t('displayName')}
          value={displayName}
          onChangeText={setDisplayName}
          maxLength={40}
          autoCapitalize="words"
          testID="onboarding-display-name"
        />

        <CountryCityPicker
          country={country}
          city={city}
          onChange={(next) => {
            setCountry(next.country);
            setCity(next.city);
            setCoords({
              latitude: next.latitude ?? null,
              longitude: next.longitude ?? null,
            });
          }}
          testIDPrefix="onboarding"
        />

        <Field
          label={t('bio')}
          value={bio}
          onChangeText={setBio}
          placeholder={t('bioPlaceholder')}
          multiline
          maxLength={300}
          style={styles.bioInput}
          testID="onboarding-bio"
        />

        <View style={styles.intentionsBlock}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>
            {t('intentions')}
          </Text>
          <View style={styles.chips}>
            {intentionOptions.map((option) => (
              <SelectableChip
                key={option.key}
                label={t(option.copyKey)}
                selected={intentions.includes(option.key)}
                onPress={() => toggleIntention(option.key)}
                testID={`intention-${option.key}`}
              />
            ))}
          </View>
        </View>

        <Notice
          title={t('publicProfile')}
          message={t('profilePrivacy')}
          tone="info"
        />
        <AppButton
          label={t('finishProfile')}
          onPress={() => void handleContinue()}
          loading={saving}
          testID="onboarding-continue"
        />
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 22, gap: 20 },
  stepBadge: {
    alignSelf: 'flex-start',
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    borderRadius: 12,
  },
  stepLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  bioInput: { minHeight: 116, textAlignVertical: 'top', paddingTop: 15 },
  intentionsBlock: { gap: 12 },
  sectionLabel: { fontSize: 14, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
});