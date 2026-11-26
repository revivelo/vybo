import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Redirect, router } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton, Notice, PageTitle } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

const verificationArtwork = require('@/assets/images/discover-artwork.png');

type VerificationAction = 'BLINK' | 'TURN_LEFT' | 'TURN_RIGHT' | 'SMILE';

interface ChallengeResponse {
  challengeId: string;
  action: VerificationAction;
  expiresAt: string;
}

interface SubmitResponse {
  verified: boolean;
  verificationStatus: 'VERIFIED' | 'FAILED' | 'EXPIRED';
  reason: string | null;
  verifiedAt: string | null;
}

const ACTION_INSTRUCTIONS: Record<VerificationAction, string> = {
  BLINK: 'Parpadea despacio dos veces mirando a la cámara',
  TURN_LEFT: 'Gira ligeramente la cabeza hacia la izquierda',
  TURN_RIGHT: 'Gira ligeramente la cabeza hacia la derecha',
  SMILE: 'Sonríe de forma natural frente a la cámara',
};

const FAILURE_MESSAGES: Record<string, string> = {
  STATIC_DUPLICATE_FRAME:
    'No detectamos movimiento entre las capturas. Inténtalo de nuevo realizando el gesto.',
  INSUFFICIENT_MOTION:
    'El movimiento fue muy leve. Acércate un poco, busca buena luz y repite el gesto.',
  CHALLENGE_EXPIRED:
    'El tiempo del reto ha caducado. Solicita uno nuevo para continuar.',
  INVALID_CHALLENGE:
    'La sesión de comprobación no es válida. Inténtalo de nuevo.',
};

function getApiBaseUrl(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN?.trim() ?? '';
  if (!domain) return '';
  if (domain.startsWith('http://') || domain.startsWith('https://')) {
    return domain.replace(/\/+$/, '');
  }
  return `https://${domain.replace(/\/+$/, '')}`;
}

function getAccessTokenFromSession(session: unknown): string | null {
  if (!session || typeof session !== 'object') return null;
  const record = session as Record<string, unknown>;
  if (typeof record.accessToken === 'string') return record.accessToken;
  if (typeof record.token === 'string') return record.token;
  return null;
}

export default function VerificationScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, session, profile, refreshProfile, signOut } = useAuth();
  const { t } = useLocale();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);

  const [step, setStep] = useState<'IDLE' | 'CHALLENGE' | 'SUBMITTING'>('IDLE');
  const [challenge, setChallenge] = useState<ChallengeResponse | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const topInset =
    Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset =
    Platform.OS === 'web' ? Math.max(insets.bottom, 34) : insets.bottom;

  useEffect(() => {
    if (profile?.verificationStatus === 'VERIFIED') {
      router.replace('/(tabs)');
    }
  }, [profile?.verificationStatus]);

  if (!user) {
    return <Redirect href="/(auth)/welcome" />;
  }

  if (profile?.verificationStatus === 'VERIFIED') {
    return <Redirect href="/(tabs)" />;
  }

  const startRealCheck = useCallback(async () => {
    setErrorMessage(null);

    const apiBase = getApiBaseUrl();
    const token = getAccessTokenFromSession(session);
    if (!apiBase || !token) {
      setErrorMessage('No hay conexión activa con el servidor. Inicia sesión de nuevo.');
      return;
    }

    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        setErrorMessage('Necesitamos permiso de cámara para comprobar que eres una persona real.');
        return;
      }
    }

    try {
      setStep('SUBMITTING');
      const response = await fetch(`${apiBase}/api/verification/challenge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });

      const payload = (await response.json()) as ChallengeResponse & { error?: string };
      if (!response.ok || !payload.challengeId) {
        throw new Error(payload.error || 'No se pudo iniciar la comprobación.');
      }

      setChallenge(payload);
      setCameraReady(false);
      setStep('CHALLENGE');
    } catch (error) {
      setStep('IDLE');
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo iniciar SEVEN Real Check.',
      );
    }
  }, [permission?.granted, requestPermission, session]);

  const captureAndVerify = useCallback(async () => {
    if (!challenge || !cameraRef.current || !cameraReady) return;

    const apiBase = getApiBaseUrl();
    const token = getAccessTokenFromSession(session);
    if (!apiBase || !token) {
      setErrorMessage('Sesión expirada. Vuelve a iniciar sesión.');
      setStep('IDLE');
      return;
    }

    setErrorMessage(null);
    setStep('SUBMITTING');

    try {
      // Frame 1: posición inicial
      const beforePhoto = await cameraRef.current.takePictureAsync({
        base64: true,
        quality: 0.45,
        skipProcessing: true,
      });

      // Breve pausa para capturar el gesto realizado por el usuario
      await new Promise((resolve) => setTimeout(resolve, 950));

      // Frame 2: tras ejecutar el gesto pedido
      const afterPhoto = await cameraRef.current.takePictureAsync({
        base64: true,
        quality: 0.45,
        skipProcessing: true,
      });

      if (!beforePhoto?.base64 || !afterPhoto?.base64) {
        throw new Error('No se pudieron capturar las imágenes de la cámara.');
      }

      const response = await fetch(`${apiBase}/api/verification/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          beforeImageBase64: beforePhoto.base64,
          afterImageBase64: afterPhoto.base64,
        }),
      });

      const result = (await response.json()) as SubmitResponse & { error?: string };

      if (!response.ok && !result.reason) {
        throw new Error(result.error || 'Error al validar la comprobación.');
      }

      if (result.verified) {
        await refreshProfile();
        setChallenge(null);
        setStep('IDLE');
        router.replace('/(tabs)');
        return;
      }

      await refreshProfile();
      setChallenge(null);
      setStep('IDLE');
      setErrorMessage(
        (result.reason && FAILURE_MESSAGES[result.reason]) ||
          'No pudimos confirmar el gesto en directo. Inténtalo de nuevo con buena iluminación.',
      );
    } catch (error) {
      setChallenge(null);
      setStep('IDLE');
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Ocurrió un error durante la comprobación.',
      );
    }
  }, [cameraReady, challenge, refreshProfile, session]);

  const handleSignOut = async () => {
    await signOut();
    router.replace('/(auth)/welcome');
  };

  const defaultStatusMessage =
    profile?.verificationStatus === 'PENDING'
      ? t('verificationPending')
      : profile?.verificationStatus === 'FAILED' ||
          profile?.verificationStatus === 'EXPIRED'
        ? t('verificationFailed')
        : 'Completa una comprobación rápida de cámara en directo para activar tu cuenta.';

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
        {step === 'CHALLENGE' && challenge ? (
          <>
            <PageTitle
              eyebrow="SEVEN Real Check"
              title="Comprobación en directo"
              subtitle={ACTION_INSTRUCTIONS[challenge.action]}
            />

            <View style={[styles.cameraContainer, { borderColor: colors.primary }]}>
              <CameraView
                ref={cameraRef}
                style={styles.camera}
                facing="front"
                onCameraReady={() => setCameraReady(true)}
              />
              <View pointerEvents="none" style={styles.faceGuide} />
            </View>

            <Notice
              title="Instrucción"
              message={`${ACTION_INSTRUCTIONS[challenge.action]} y pulsa "Comprobar ahora".`}
              tone="info"
            />

            <View style={styles.actions}>
              <AppButton
                label="Comprobar ahora"
                onPress={() => void captureAndVerify()}
                disabled={!cameraReady}
                testID="verification-capture-submit"
              />
              <AppButton
                label="Cancelar"
                variant="secondary"
                onPress={() => {
                  setChallenge(null);
                  setStep('IDLE');
                }}
                testID="verification-cancel"
              />
            </View>
          </>
        ) : (
          <>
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
              title={errorMessage ? 'No se pudo completar' : 'SEVEN Real Check'}
              message={errorMessage ?? defaultStatusMessage}
              tone={
                errorMessage ||
                profile?.verificationStatus === 'FAILED' ||
                profile?.verificationStatus === 'EXPIRED'
                  ? 'warning'
                  : 'info'
              }
            />

            <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
              No guardamos vídeos ni datos biométricos: solo comprobamos presencia humana en directo.
            </Text>

            <View style={styles.actions}>
              {step === 'SUBMITTING' ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>
                    Comprobando en directo...
                  </Text>
                </View>
              ) : (
                <AppButton
                  label="Iniciar Real Check"
                  onPress={() => void startRealCheck()}
                  testID="verification-start-real-check"
                />
              )}

              <AppButton
                label={t('signOut')}
                variant="secondary"
                onPress={() => void handleSignOut()}
                testID="verification-sign-out"
              />
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24 },
  content: { flex: 1, justifyContent: 'center', gap: 18 },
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
  cameraContainer: {
    width: '100%',
    height: 290,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  camera: {
    width: '100%',
    height: '100%',
  },
  faceGuide: {
    position: 'absolute',
    width: 180,
    height: 230,
    borderRadius: 100,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.7)',
    borderStyle: 'dashed',
  },
  disclaimer: { fontSize: 12, lineHeight: 19 },
  actions: { marginTop: 4, gap: 12 },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
  },
  loadingText: {
    fontSize: 14,
  },
});