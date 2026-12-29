import React, { useEffect, useRef, useState } from 'react';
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

const COLD_START_HINT_MS = 2500;

export default function SignInScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { configured, signIn } = useAuth();
  const { locale, t } = useLocale();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showWakeHint, setShowWakeHint] = useState(false);
  const wakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const topInset =
    Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset =
    Platform.OS === 'web' ? Math.max(insets.bottom, 34) : insets.bottom;

  useEffect(() => {
    if (!isSubmitting) {
      if (wakeTimerRef.current) {
        clearTimeout(wakeTimerRef.current);
        wakeTimerRef.current = null;
      }
      setShowWakeHint(false);
      return;
    }

    wakeTimerRef.current = setTimeout(() => {
      setShowWakeHint(true);
    }, COLD_START_HINT_MS);

    return () => {
      if (wakeTimerRef.current) {
        clearTimeout(wakeTimerRef.current);
        wakeTimerRef.current = null;
      }
    };
  }, [isSubmitting]);

  const handleSignIn = async () => {
    if (isSubmitting) return;
    Keyboard.dismiss();
    setError('');
    if (!configured) {
      setError(t('authUnavailable'));
      return;
    }
    if (!email.trim() || !password) {
      setError(t('formRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      await signIn(email.trim().toLowerCase(), password);
      router.replace('/');
    } catch {
      setError(t('authError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const wakeTitle =
    locale === 'es' ? 'Despertando servidor' : 'Waking up server';
  const wakeMessage =
    locale === 'es'
      ? 'El backend estaba en reposo. En unos segundos entramos.'
      : 'The backend was sleeping. Entering in a few seconds.';

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollViewCompat
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: topInset + 14, paddingBottom: bottomInset + 28 },
        ]}
        bottomOffset={70}
      >
        <IconAction
          icon="arrow-left"
          label={t('back')}
          onPress={() => router.back()}
          testID="sign-in-back"
        />
        <View style={styles.heading}>
          <View style={[styles.mark, { backgroundColor: colors.secondary }]}>
            <Feather name="lock" size={19} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {t('signInTitle')}
          </Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {t('signInDescription')}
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
        {showWakeHint && !error ? (
          <Notice title={wakeTitle} message={wakeMessage} tone="warning" />
        ) : null}

        <View style={styles.form}>
          <Field
            label={t('email')}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            returnKeyType="next"
            textContentType="emailAddress"
            testID="sign-in-email"
          />
          <Field
            label={t('password')}
            value={password}
            onChangeText={setPassword}
            autoCapitalize="none"
            autoComplete="current-password"
            secureTextEntry
            textContentType="password"
            returnKeyType="done"
            onSubmitEditing={() => void handleSignIn()}
            testID="sign-in-password"
          />
          <AppButton
            label={t('signInAction')}
            onPress={() => void handleSignIn()}
            loading={isSubmitting}
            disabled={isSubmitting}
            testID="sign-in-submit"
          />
        </View>

        <View style={styles.switchRow}>
          <Text style={[styles.switchText, { color: colors.mutedForeground }]}>
            {t('noAccount')}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace('/(auth)/create-account')}
            testID="sign-in-create-account"
          >
            <Text style={[styles.switchLink, { color: colors.primary }]}>
              {t('switchToSignUp')}
            </Text>
          </Pressable>
        </View>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 22, gap: 20 },
  heading: { gap: 10, marginTop: 9 },
  mark: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 33,
    lineHeight: 39,
    fontWeight: '700',
    letterSpacing: -0.8,
    fontFamily: 'Georgia',
  },
  subtitle: { fontSize: 15, lineHeight: 22, maxWidth: 310 },
  form: { gap: 17, marginTop: 4 },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 14,
  },
  switchText: { fontSize: 13 },
  switchLink: { fontSize: 13, fontWeight: '700' },
});