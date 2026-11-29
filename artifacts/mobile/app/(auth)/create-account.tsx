import React, { useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { AppButton, Field, IconAction, Notice } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

function isValidAdultBirthDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const birthDate = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(birthDate.getTime()) ||
    birthDate.toISOString().slice(0, 10) !== value
  ) {
    return false;
  }
  const cutoff = new Date();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 18);
  return birthDate <= cutoff;
}

export default function CreateAccountScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { configured, signUp } = useAuth();
  const { t } = useLocale();
  const [displayName, setDisplayName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ageAccepted, setAgeAccepted] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const topInset =
    Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset =
    Platform.OS === 'web' ? Math.max(insets.bottom, 34) : insets.bottom;

  const handleCreateAccount = async () => {
    Keyboard.dismiss();
    setError('');
    setInfo('');
    if (!displayName.trim() || !dateOfBirth || !email.trim() || !password) {
      setError(t('formRequired'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(t('invalidEmail'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      setError(t('invalidBirthDate'));
      return;
    }
    if (!isValidAdultBirthDate(dateOfBirth)) {
      setError(t('underage'));
      return;
    }
    if (password.length < 10) {
      setError(t('passwordShort'));
      return;
    }
    if (password !== confirmPassword) {
      setError(t('passwordMismatch'));
      return;
    }
    if (!ageAccepted || !termsAccepted) {
      setError(t('consentRequired'));
      return;
    }
    if (!configured) {
      setError(t('authUnavailable'));
      return;
    }

    setIsSubmitting(true);
    try {
      const hasSession = await signUp({
        email: email.trim().toLowerCase(),
        password,
        displayName: displayName.trim(),
        dateOfBirth,
        acceptAdultTerms: ageAccepted,
        acceptTerms: termsAccepted,
      });
      if (hasSession) {
        router.replace('/(auth)/onboarding');
      } else {
        setInfo(t('emailConfirmation'));
      }
    } catch {
      setError(t('authError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollViewCompat
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: topInset + 14, paddingBottom: bottomInset + 28 },
        ]}
        bottomOffset={76}
      >
        <IconAction
          icon="arrow-left"
          label={t('back')}
          onPress={() => router.back()}
          testID="create-account-back"
        />
        <View style={styles.heading}>
          <View style={[styles.mark, { backgroundColor: colors.secondary }]}>
            <Feather name="user-plus" size={19} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {t('accountTitle')}
          </Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {t('accountDescription')}
          </Text>
        </View>

        {!configured ? (
          <Notice
            title={t('backendMissingTitle')}
            message={t('backendMissingBody')}
            tone="warning"
          />
        ) : null}
        {error ? (
          <Notice title={t('unavailableTitle')} message={error} tone="danger" />
        ) : null}
        {info ? (
          <Notice title={t('createAccount')} message={info} tone="success" />
        ) : null}

        <View style={styles.form}>
          <Field
            label={t('displayName')}
            value={displayName}
            onChangeText={setDisplayName}
            autoCapitalize="words"
            autoComplete="name"
            maxLength={40}
            returnKeyType="next"
            testID="create-account-name"
          />
          <Field
            label={`${t('dateOfBirth')} · ${t('dateFormat')}`}
            value={dateOfBirth}
            onChangeText={setDateOfBirth}
            placeholder={t('dateFormat')}
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            returnKeyType="next"
            testID="create-account-dob"
          />
          <Field
            label={t('email')}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="next"
            testID="create-account-email"
          />
          <Field
            label={t('password')}
            value={password}
            onChangeText={setPassword}
            autoCapitalize="none"
            autoComplete="new-password"
            secureTextEntry
            textContentType="newPassword"
            returnKeyType="next"
            testID="create-account-password"
          />
          <Field
            label={t('confirmPassword')}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            autoCapitalize="none"
            secureTextEntry
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={() => void handleCreateAccount()}
            testID="create-account-confirm-password"
          />
          <ConsentRow
            label={t('ageConsent')}
            selected={ageAccepted}
            onPress={() => setAgeAccepted((value) => !value)}
            testID="consent-age"
          />
          <ConsentRow
            label={t('termsConsent')}
            selected={termsAccepted}
            onPress={() => setTermsAccepted((value) => !value)}
            testID="consent-terms"
          />
          <AppButton
            label={t('createAction')}
            onPress={() => void handleCreateAccount()}
            loading={isSubmitting}
            testID="create-account-submit"
          />
        </View>

        <View style={styles.switchRow}>
          <Text style={[styles.switchText, { color: colors.mutedForeground }]}>
            {t('haveAccount')}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace('/(auth)/sign-in')}
            testID="create-account-sign-in"
          >
            <Text style={[styles.switchLink, { color: colors.primary }]}>
              {t('switchToSignIn')}
            </Text>
          </Pressable>
        </View>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

function ConsentRow({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.consentRow,
        { opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <View
        style={[
          styles.checkbox,
          {
            borderColor: selected ? colors.primary : colors.border,
            backgroundColor: selected ? colors.primary : colors.card,
          },
        ]}
      >
        {selected ? (
          <Feather name="check" size={13} color={colors.primaryForeground} />
        ) : null}
      </View>
      <Text style={[styles.consentText, { color: colors.mutedForeground }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 22, gap: 18 },
  heading: { gap: 10, marginTop: 6 },
  mark: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: { fontSize: 33, lineHeight: 39, fontWeight: '700', letterSpacing: -0.8, fontFamily: 'Georgia' },
  subtitle: { fontSize: 14, lineHeight: 21, maxWidth: 320 },
  form: { gap: 16, marginTop: 2 },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 3 },
  checkbox: {
    width: 21,
    height: 21,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  consentText: { flex: 1, fontSize: 13, lineHeight: 18 },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
  },
  switchText: { fontSize: 13 },
  switchLink: { fontSize: 13, fontWeight: '700' },
});