import React from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetConnectionsQueryKey,
  getGetConversationMessagesQueryKey,
  getGetConversationsQueryKey,
  useBlockConversationParticipant,
  useGetConversationMessages,
  useGetConversations,
  useRemoveConnection,
  useReportConversationParticipant,
  useSendConversationMessage,
  type ReportInput,
} from '@workspace/api-client-react';
import { Notice } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';
import { getStoredAccessToken } from '@/lib/token-storage';

type CallPhase = 'IDLE' | 'OUTGOING' | 'INCOMING' | 'CONNECTED';
type CallKind = 'VIDEO' | 'AUDIO';
type SignalKind = 'OFFER' | 'ANSWER' | 'ICE';

interface CallSessionDto {
  callId: string;
  conversationId: string;
  callerId: string;
  calleeId: string;
  direction: 'OUTGOING' | 'INCOMING';
  kind: CallKind;
  status: 'RINGING' | 'ACCEPTED' | 'DECLINED' | 'ENDED';
  updatedAt: string;
  expiresAt: string;
  latestSeq: number;
}

interface CallSignalDto {
  seq: number;
  senderId: string;
  kind: SignalKind;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface WebRTCModule {
  RTCPeerConnection: any;
  RTCIceCandidate: any;
  RTCSessionDescription: any;
  RTCView: React.ComponentType<any>;
  mediaDevices: {
    getUserMedia: (constraints: Record<string, unknown>) => Promise<any>;
  };
}

const FALLBACK_DOMAIN = 'vybo-yyqy.onrender.com';

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function getApiBaseUrl(): string {
  const domain =
    process.env.EXPO_PUBLIC_DOMAIN?.trim() || FALLBACK_DOMAIN;
  const base =
    domain.startsWith('http://') || domain.startsWith('https://')
      ? domain.replace(/\/+$/, '')
      : `https://${domain.replace(/\/+$/, '')}`;
  return `${base}/api`;
}

async function loadWebRTC(): Promise<WebRTCModule | null> {
  if (Platform.OS === 'web') return null;
  try {
    const mod = await import('react-native-webrtc');
    if (mod?.RTCPeerConnection && mod?.mediaDevices?.getUserMedia) {
      return mod as unknown as WebRTCModule;
    }
    return null;
  } catch {
    return null;
  }
}

export default function ConversationScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { t, locale } = useLocale();
  const { user, session, isLoading: authLoading } = useAuth();
  const params = useLocalSearchParams<{
    conversationId: string;
    matchId?: string;
    name?: string;
    otherProfileId?: string;
  }>();
  const conversationId = Array.isArray(params.conversationId)
    ? params.conversationId[0]
    : params.conversationId;
  const otherProfileId = Array.isArray(params.otherProfileId)
    ? params.otherProfileId[0]
    : params.otherProfileId;
  const displayName = Array.isArray(params.name) ? params.name[0] : params.name;
  const matchIdParam = Array.isArray(params.matchId)
    ? params.matchId[0]
    : params.matchId;

  const conversations = useGetConversations({
    query: {
      enabled: Boolean(user),
      staleTime: 30_000,
    },
  });
  const conversationDetails = conversations.data?.find(
    (item) => item.id === conversationId,
  );
  const matchId = matchIdParam ?? conversationDetails?.matchId;
  const resolvedOtherProfileId =
    conversationDetails?.otherProfile.id ?? otherProfileId;
  const resolvedDisplayName =
    conversationDetails?.otherProfile.displayName ?? displayName;
  const resolvedPhotoUrl = conversationDetails?.otherProfile.photoUrl ?? null;

  const [draft, setDraft] = React.useState('');
  const [reportDescription, setReportDescription] = React.useState('');
  const [reportVisible, setReportVisible] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [actionPending, setActionPending] = React.useState(false);

  // Estado de llamada WebRTC P2P
  const [callPhase, setCallPhase] = React.useState<CallPhase>('IDLE');
  const [callKind, setCallKind] = React.useState<CallKind>('VIDEO');
  const [activeCallId, setActiveCallId] = React.useState<string | null>(null);
  const [micMuted, setMicMuted] = React.useState(false);
  const [cameraOff, setCameraOff] = React.useState(false);
  const [localStreamUrl, setLocalStreamUrl] = React.useState<string | null>(null);
  const [remoteStreamUrl, setRemoteStreamUrl] = React.useState<string | null>(null);
  const [webrtcComponent, setWebrtcComponent] = React.useState<{
    RTCView: React.ComponentType<any>;
  } | null>(null);

  const callIdRef = React.useRef<string | null>(null);
  const callPhaseRef = React.useRef<CallPhase>('IDLE');
  const lastSeqRef = React.useRef<number>(0);
  const pcRef = React.useRef<any>(null);
  const localStreamRef = React.useRef<any>(null);
  const webrtcRef = React.useRef<WebRTCModule | null>(null);
  const pendingIceRef = React.useRef<Array<Record<string, unknown>>>([]);
  const handledOfferRef = React.useRef<boolean>(false);
  const authBlockedRef = React.useRef<boolean>(false);

  const accessToken = session?.accessToken ?? null;

  React.useEffect(() => {
    callIdRef.current = activeCallId;
  }, [activeCallId]);

  React.useEffect(() => {
    callPhaseRef.current = callPhase;
  }, [callPhase]);

  React.useEffect(() => {
    authBlockedRef.current = false;
  }, [accessToken]);

  const callApi = React.useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const token = accessToken ?? (await getStoredAccessToken());
      if (!token) {
        authBlockedRef.current = true;
        throw new Error('AUTH_MISSING');
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init?.headers as Record<string, string> | undefined),
      };

      const res = await fetch(`${getApiBaseUrl()}${path}`, {
        ...init,
        headers,
      });

      if (res.status === 401) {
        authBlockedRef.current = true;
        throw new Error('AUTH_401');
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `HTTP ${res.status}`);
      }
      return (await res.json()) as T;
    },
    [accessToken],
  );

  const cleanupPeerConnection = React.useCallback(() => {
    if (localStreamRef.current) {
      try {
        localStreamRef.current.getTracks?.().forEach((track: any) => track.stop?.());
      } catch {
        // noop
      }
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onaddstream = null;
        pcRef.current.close?.();
      } catch {
        // noop
      }
      pcRef.current = null;
    }
    pendingIceRef.current = [];
    handledOfferRef.current = false;
    setLocalStreamUrl(null);
    setRemoteStreamUrl(null);
  }, []);

  const resetCallState = React.useCallback(() => {
    cleanupPeerConnection();
    lastSeqRef.current = 0;
    callIdRef.current = null;
    setActiveCallId(null);
    setCallPhase('IDLE');
    setMicMuted(false);
    setCameraOff(false);
  }, [cleanupPeerConnection]);

  React.useEffect(() => {
    return () => {
      cleanupPeerConnection();
    };
  }, [cleanupPeerConnection]);

  const sendSignal = React.useCallback(
    async (kind: SignalKind, payload: Record<string, unknown>, callId: string) => {
      if (!conversationId) return;
      await callApi(`/conversations/${conversationId}/call/signal`, {
        method: 'POST',
        body: JSON.stringify({ callId, kind, payload }),
      });
    },
    [callApi, conversationId],
  );

  const ensureWebRTC = React.useCallback(async (): Promise<WebRTCModule | null> => {
    if (webrtcRef.current) return webrtcRef.current;
    const mod = await loadWebRTC();
    if (mod) {
      webrtcRef.current = mod;
      setWebrtcComponent({ RTCView: mod.RTCView });
      return mod;
    }
    return null;
  }, []);

  const createPeerConnection = React.useCallback(
    async (kind: CallKind, callId: string) => {
      const webrtc = await ensureWebRTC();
      if (!webrtc) {
        Alert.alert(
          locale === 'es' ? 'Build nativo requerido' : 'Native build required',
          locale === 'es'
            ? 'Para audio/vídeo P2P instala react-native-webrtc y prueba en un dev build o APK (no Expo Go).'
            : 'For P2P audio/video install react-native-webrtc and test in a dev build or APK (not Expo Go).',
        );
        return null;
      }

      cleanupPeerConnection();

      const stream = await webrtc.mediaDevices.getUserMedia({
        audio: true,
        video:
          kind === 'VIDEO'
            ? { facingMode: 'user', width: 640, height: 480, frameRate: 24 }
            : false,
      });
      localStreamRef.current = stream;
      if (typeof stream.toURL === 'function') {
        setLocalStreamUrl(stream.toURL());
      }

      const pc = new webrtc.RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;

      stream.getTracks?.().forEach((track: any) => {
        pc.addTrack?.(track, stream);
      });

      pc.onicecandidate = (event: any) => {
        if (event?.candidate && callIdRef.current === callId) {
          const candidateJson =
            typeof event.candidate.toJSON === 'function'
              ? event.candidate.toJSON()
              : event.candidate;
          void sendSignal('ICE', candidateJson, callId).catch(() => undefined);
        }
      };

      pc.ontrack = (event: any) => {
        const remote = event?.streams?.[0];
        if (remote && typeof remote.toURL === 'function') {
          setRemoteStreamUrl(remote.toURL());
        }
      };

      pc.onaddstream = (event: any) => {
        const remote = event?.stream;
        if (remote && typeof remote.toURL === 'function') {
          setRemoteStreamUrl(remote.toURL());
        }
      };

      return { pc, webrtc };
    },
    [cleanupPeerConnection, ensureWebRTC, locale, sendSignal],
  );

  const flushPendingIce = React.useCallback(async () => {
    const pc = pcRef.current;
    const webrtc = webrtcRef.current;
    if (!pc || !webrtc || !pc.remoteDescription) return;
    const queue = pendingIceRef.current.splice(0);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new webrtc.RTCIceCandidate(candidate));
      } catch {
        // noop
      }
    }
  }, []);

  const requestMediaPermissions = async (kind: CallKind): Promise<boolean> => {
    try {
      if (kind === 'VIDEO') {
        const cameraMod = await import('expo-camera').catch(() => null);
        if (cameraMod?.Camera?.requestCameraPermissionsAsync) {
          const camStatus = await cameraMod.Camera.requestCameraPermissionsAsync();
          if (!camStatus.granted) {
            Alert.alert(
              locale === 'es' ? 'Permiso de cámara' : 'Camera permission',
              locale === 'es'
                ? 'Activa el permiso de cámara para iniciar videollamadas.'
                : 'Enable camera permission to start video calls.',
            );
            return false;
          }
        }
      }

      const audioMod = await import('expo-audio').catch(() => null);
      if (audioMod?.requestRecordingPermissionsAsync) {
        const micStatus = await audioMod.requestRecordingPermissionsAsync();
        if (!micStatus.granted) {
          Alert.alert(
            locale === 'es' ? 'Permiso de micrófono' : 'Microphone permission',
            locale === 'es'
              ? 'Activa el permiso de micrófono para hablar en la llamada.'
              : 'Enable microphone permission to speak on calls.',
          );
          return false;
        }
      }
      return true;
    } catch {
      return true;
    }
  };

  const startCall = async (kind: CallKind) => {
    if (!conversationId || !resolvedOtherProfileId || actionPending) return;
    const ok = await requestMediaPermissions(kind);
    if (!ok) return;

    try {
      authBlockedRef.current = false;
      setCallKind(kind);
      setMicMuted(false);
      setCameraOff(kind === 'AUDIO');

      const { call } = await callApi<{ call: CallSessionDto }>(
        `/conversations/${conversationId}/call`,
        {
          method: 'POST',
          body: JSON.stringify({ kind }),
        },
      );

      setActiveCallId(call.callId);
      callIdRef.current = call.callId;
      lastSeqRef.current = call.latestSeq ?? 0;
      setCallPhase('OUTGOING');

      const setup = await createPeerConnection(kind, call.callId);
      if (!setup) {
        await callApi(`/conversations/${conversationId}/call/end`, {
          method: 'POST',
        }).catch(() => undefined);
        resetCallState();
        return;
      }

      const offer = await setup.pc.createOffer();
      await setup.pc.setLocalDescription(offer);
      await sendSignal(
        'OFFER',
        { sdp: offer.sdp, type: offer.type },
        call.callId,
      );
    } catch (error) {
      resetCallState();
      const isAuth =
        error instanceof Error &&
        (error.message === 'AUTH_401' || error.message === 'AUTH_MISSING');
      Alert.alert(
        t('unavailableTitle'),
        isAuth
          ? locale === 'es'
            ? 'Tu sesión expiró. Vuelve a iniciar sesión para llamar.'
            : 'Your session expired. Sign in again to place calls.'
          : locale === 'es'
            ? 'No se pudo iniciar la llamada. Inténtalo de nuevo.'
            : 'Could not start the call. Please try again.',
      );
    }
  };

  const acceptIncomingCall = async () => {
    const currentCallId = callIdRef.current;
    if (!conversationId || !currentCallId) return;
    const ok = await requestMediaPermissions(callKind);
    if (!ok) return;

    try {
      const setup = await createPeerConnection(callKind, currentCallId);
      if (!setup) {
        await callApi(`/conversations/${conversationId}/call/status`, {
          method: 'POST',
          body: JSON.stringify({ callId: currentCallId, status: 'DECLINED' }),
        }).catch(() => undefined);
        resetCallState();
        return;
      }

      await callApi(`/conversations/${conversationId}/call/status`, {
        method: 'POST',
        body: JSON.stringify({ callId: currentCallId, status: 'ACCEPTED' }),
      });
      setCallPhase('CONNECTED');
    } catch {
      resetCallState();
      Alert.alert(
        t('unavailableTitle'),
        locale === 'es'
          ? 'No se pudo aceptar la llamada.'
          : 'Could not accept the call.',
      );
    }
  };

  const endOrDeclineCall = async () => {
    const currentCallId = callIdRef.current;
    const phase = callPhaseRef.current;
    resetCallState();
    if (!conversationId || !currentCallId) return;
    try {
      if (phase === 'INCOMING') {
        await callApi(`/conversations/${conversationId}/call/status`, {
          method: 'POST',
          body: JSON.stringify({ callId: currentCallId, status: 'DECLINED' }),
        });
      } else {
        await callApi(`/conversations/${conversationId}/call/end`, {
          method: 'POST',
        });
      }
    } catch {
      // noop
    }
  };

  const toggleMic = () => {
    setMicMuted((prev) => {
      const next = !prev;
      localStreamRef.current?.getAudioTracks?.().forEach((track: any) => {
        track.enabled = !next;
      });
      return next;
    });
  };

  const toggleCamera = () => {
    setCameraOff((prev) => {
      const next = !prev;
      localStreamRef.current?.getVideoTracks?.().forEach((track: any) => {
        track.enabled = !next;
      });
      return next;
    });
  };

  // Polling de estado de llamada + señales SDP/ICE
  React.useEffect(() => {
    if (!user || !conversationId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const pollCall = async () => {
      if (cancelled) return;
      if (authBlockedRef.current) {
        timer = setTimeout(() => void pollCall(), 10_000);
        return;
      }
      try {
        const data = await callApi<{
          call: CallSessionDto | null;
          signals: CallSignalDto[];
        }>(
          `/conversations/${conversationId}/call?afterSeq=${lastSeqRef.current}`,
        );
        if (cancelled) return;

        const call = data.call;
        if (!call) {
          if (callPhaseRef.current !== 'IDLE') {
            resetCallState();
          }
        } else if (call.status === 'ENDED' || call.status === 'DECLINED') {
          if (callPhaseRef.current !== 'IDLE') {
            resetCallState();
          }
        } else {
          if (callIdRef.current !== call.callId) {
            setActiveCallId(call.callId);
            callIdRef.current = call.callId;
            setCallKind(call.kind);
            setCameraOff(call.kind === 'AUDIO');
            lastSeqRef.current = 0;
            handledOfferRef.current = false;
          }

          if (call.status === 'RINGING') {
            if (call.direction === 'INCOMING' && callPhaseRef.current === 'IDLE') {
              setCallPhase('INCOMING');
            } else if (
              call.direction === 'OUTGOING' &&
              callPhaseRef.current === 'IDLE'
            ) {
              setCallPhase('OUTGOING');
            }
          } else if (call.status === 'ACCEPTED') {
            if (callPhaseRef.current !== 'CONNECTED') {
              setCallPhase('CONNECTED');
            }
          }

          for (const signal of data.signals ?? []) {
            if (signal.seq > lastSeqRef.current) {
              lastSeqRef.current = signal.seq;
            }
            const pc = pcRef.current;
            const webrtc = webrtcRef.current;

            if (signal.kind === 'OFFER' && pc && webrtc && !handledOfferRef.current) {
              handledOfferRef.current = true;
              await pc.setRemoteDescription(
                new webrtc.RTCSessionDescription(signal.payload),
              );
              await flushPendingIce();
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await sendSignal(
                'ANSWER',
                { sdp: answer.sdp, type: answer.type },
                call.callId,
              );
            } else if (signal.kind === 'ANSWER' && pc && webrtc) {
              if (!pc.remoteDescription) {
                await pc.setRemoteDescription(
                  new webrtc.RTCSessionDescription(signal.payload),
                );
                await flushPendingIce();
              }
            } else if (signal.kind === 'ICE') {
              if (pc && webrtc && pc.remoteDescription) {
                await pc
                  .addIceCandidate(new webrtc.RTCIceCandidate(signal.payload))
                  .catch(() => undefined);
              } else {
                pendingIceRef.current.push(signal.payload);
              }
            }
          }
        }
      } catch {
        // Silencioso para no interrumpir el chat si falla un tick de polling
      } finally {
        if (!cancelled) {
          const delay = authBlockedRef.current
            ? 10_000
            : callPhaseRef.current === 'IDLE'
              ? 4_000
              : 1_200;
          timer = setTimeout(() => void pollCall(), delay);
        }
      }
    };

    void pollCall();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    callApi,
    conversationId,
    flushPendingIce,
    resetCallState,
    sendSignal,
    user,
  ]);

  const messages = useGetConversationMessages(conversationId ?? '', {
    query: {
      enabled: Boolean(user && conversationId),
      refetchInterval: 5_000,
      staleTime: 0,
    },
  });
  const sendMutation = useSendConversationMessage();
  const blockMutation = useBlockConversationParticipant();
  const reportMutation = useReportConversationParticipant();
  const unmatchMutation = useRemoveConnection();

  const sendMessage = async () => {
    const body = draft.trim();
    if (!body || !user || !conversationId || sending) return;
    setSending(true);
    try {
      await sendMutation.mutateAsync({
        conversationId,
        data: { body },
      });
      setDraft('');
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: getGetConversationMessagesQueryKey(conversationId),
        }),
        queryClient.invalidateQueries({
          queryKey: getGetConversationsQueryKey(),
        }),
      ]);
    } catch {
      Alert.alert(t('unavailableTitle'), t('messageFailed'));
    } finally {
      setSending(false);
    }
  };

  const submitReport = async (category: ReportInput['category']) => {
    if (!conversationId) {
      Alert.alert(t('unavailableTitle'), t('actionFailed'));
      return;
    }
    setActionPending(true);
    try {
      await reportMutation.mutateAsync({
        conversationId,
        data: {
          category,
          description: reportDescription.trim() || undefined,
        },
      });
      setReportVisible(false);
      setReportDescription('');
      Alert.alert(t('reportSubmitted'));
    } catch {
      Alert.alert(t('unavailableTitle'), t('actionFailed'));
    } finally {
      setActionPending(false);
    }
  };

  const showReportOptions = () => setReportVisible(true);

  const blockPerson = async () => {
    if (!user || !conversationId) return;
    setActionPending(true);
    try {
      await blockMutation.mutateAsync({ conversationId });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetConnectionsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetConversationsQueryKey() }),
        queryClient.invalidateQueries({
          queryKey: getGetConversationMessagesQueryKey(conversationId),
        }),
      ]);
      router.replace('/(tabs)/messages');
    } catch {
      Alert.alert(t('unavailableTitle'), t('actionFailed'));
    } finally {
      setActionPending(false);
    }
  };

  const unmatch = async () => {
    setActionPending(true);
    try {
      if (!matchId) throw new Error('MATCH_NOT_FOUND');
      await unmatchMutation.mutateAsync({ matchId });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetConnectionsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetConversationsQueryKey() }),
      ]);
      router.replace('/(tabs)/messages');
    } catch {
      Alert.alert(t('unavailableTitle'), t('actionFailed'));
    } finally {
      setActionPending(false);
    }
  };

  if (authLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }
  if (!user) return <Redirect href="/(auth)/welcome" />;

  const topInset = Platform.OS === 'web' ? Math.max(insets.top, 10) : insets.top;
  const bottomInset =
    Platform.OS === 'web' ? Math.max(insets.bottom, 22) : insets.bottom;
  const RTCView = webrtcComponent?.RTCView ?? null;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? topInset : 0}
    >
      <View
        style={[
          styles.header,
          {
            borderBottomColor: colors.border,
            paddingTop: topInset + 8,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('back')}
          onPress={() => router.back()}
          style={styles.headerButton}
        >
          <Feather name="arrow-left" size={21} color={colors.foreground} />
        </Pressable>

        {resolvedPhotoUrl ? (
          <Image source={{ uri: resolvedPhotoUrl }} style={styles.headerAvatar} />
        ) : null}

        <View style={styles.headerCopy}>
          <Text
            numberOfLines={1}
            style={[styles.headerTitle, { color: colors.foreground }]}
          >
            {resolvedDisplayName || t('chatTitle')}
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.success }]}>
            {t('realPerson')}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            locale === 'es' ? 'Iniciar llamada de voz' : 'Start voice call'
          }
          disabled={actionPending || !resolvedOtherProfileId}
          onPress={() => void startCall('AUDIO')}
          testID="start-audio-call"
          style={styles.headerButton}
        >
          <Feather name="phone" size={18} color={colors.primary} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            locale === 'es' ? 'Iniciar videollamada' : 'Start video call'
          }
          disabled={actionPending || !resolvedOtherProfileId}
          onPress={() => void startCall('VIDEO')}
          testID="start-video-call"
          style={styles.headerButton}
        >
          <Feather name="video" size={19} color={colors.primary} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('report')}
          disabled={actionPending || !resolvedOtherProfileId}
          onPress={showReportOptions}
          style={styles.headerButton}
        >
          <Feather name="flag" size={18} color={colors.mutedForeground} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('block')}
          disabled={actionPending || !resolvedOtherProfileId}
          onPress={() =>
            Alert.alert(t('blockTitle'), t('blockConfirmation'), [
              { text: t('cancel'), style: 'cancel' },
              {
                text: t('block'),
                style: 'destructive',
                onPress: () => void blockPerson(),
              },
            ])
          }
          style={styles.headerButton}
        >
          <Feather name="slash" size={18} color={colors.mutedForeground} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('unmatch')}
          disabled={actionPending}
          onPress={() =>
            Alert.alert(t('unmatchTitle'), t('unmatchConfirmation'), [
              { text: t('cancel'), style: 'cancel' },
              {
                text: t('unmatch'),
                style: 'destructive',
                onPress: () => void unmatch(),
              },
            ])
          }
          style={[styles.headerButton, { paddingRight: 0 }]}
        >
          <Feather name="user-x" size={18} color={colors.mutedForeground} />
        </Pressable>
      </View>

      <Modal
        visible={callPhase !== 'IDLE'}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => void endOrDeclineCall()}
      >
        <View style={[styles.callScreen, { backgroundColor: '#0B1318' }]}>
          {RTCView && callKind === 'VIDEO' && remoteStreamUrl ? (
            <RTCView
              streamURL={remoteStreamUrl}
              style={StyleSheet.absoluteFillObject}
              objectFit="cover"
            />
          ) : null}

          {RTCView && callKind === 'VIDEO' && localStreamUrl && !cameraOff ? (
            <View style={[styles.localPreviewWrap, { top: topInset + 56 }]}>
              <RTCView
                streamURL={localStreamUrl}
                style={styles.localPreview}
                objectFit="cover"
                mirror
              />
            </View>
          ) : null}

          <View style={[styles.callTopBar, { paddingTop: topInset + 16 }]}>
            <Text style={styles.callBadge}>
              {callPhase === 'OUTGOING'
                ? locale === 'es'
                  ? callKind === 'VIDEO'
                    ? 'Llamando (vídeo)...'
                    : 'Llamando...'
                  : callKind === 'VIDEO'
                    ? 'Video calling...'
                    : 'Calling...'
                : callPhase === 'INCOMING'
                  ? locale === 'es'
                    ? callKind === 'VIDEO'
                      ? 'Videollamada entrante'
                      : 'Llamada entrante'
                    : callKind === 'VIDEO'
                      ? 'Incoming video call'
                      : 'Incoming call'
                  : locale === 'es'
                    ? callKind === 'VIDEO'
                      ? 'En videollamada'
                      : 'En llamada'
                    : callKind === 'VIDEO'
                      ? 'On video call'
                      : 'On call'}
            </Text>
          </View>

          {!remoteStreamUrl || callKind === 'AUDIO' ? (
            <View style={styles.callCenter}>
              {resolvedPhotoUrl ? (
                <Image source={{ uri: resolvedPhotoUrl }} style={styles.callAvatar} />
              ) : (
                <View style={styles.callAvatarFallback}>
                  <Feather name="user" size={42} color="#FFFFFF" />
                </View>
              )}
              <Text style={styles.callName}>
                {resolvedDisplayName || t('chatTitle')}
              </Text>
              <Text style={styles.callHint}>
                {callPhase === 'CONNECTED'
                  ? locale === 'es'
                    ? 'Conectando audio/vídeo WebRTC P2P...'
                    : 'Connecting WebRTC P2P media...'
                  : callPhase === 'OUTGOING'
                    ? locale === 'es'
                      ? 'Esperando que responda...'
                      : 'Waiting for answer...'
                    : locale === 'es'
                      ? 'Toca aceptar para unirte a la llamada'
                      : 'Tap accept to join the call'}
              </Text>
            </View>
          ) : (
            <View />
          )}

          <View
            style={[
              styles.callControls,
              { paddingBottom: Math.max(bottomInset, 24) },
            ]}
          >
            {callPhase === 'INCOMING' ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void endOrDeclineCall()}
                  style={[styles.callActionBtn, styles.hangupBtn]}
                >
                  <Feather name="x" size={24} color="#FFFFFF" />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void acceptIncomingCall()}
                  style={[styles.callActionBtn, styles.acceptBtn]}
                >
                  <Feather
                    name={callKind === 'VIDEO' ? 'video' : 'phone'}
                    size={24}
                    color="#FFFFFF"
                  />
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={toggleMic}
                  style={[
                    styles.callActionBtn,
                    micMuted ? styles.activeToggleBtn : styles.neutralBtn,
                  ]}
                >
                  <Feather
                    name={micMuted ? 'mic-off' : 'mic'}
                    size={22}
                    color="#FFFFFF"
                  />
                </Pressable>

                {callKind === 'VIDEO' ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={toggleCamera}
                    style={[
                      styles.callActionBtn,
                      cameraOff ? styles.activeToggleBtn : styles.neutralBtn,
                    ]}
                  >
                    <Feather
                      name={cameraOff ? 'video-off' : 'video'}
                      size={22}
                      color="#FFFFFF"
                    />
                  </Pressable>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void endOrDeclineCall()}
                  style={[styles.callActionBtn, styles.hangupBtn]}
                >
                  <Feather name="phone-off" size={22} color="#FFFFFF" />
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>

      <Modal
        visible={reportVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setReportVisible(false)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
          <View
            style={[
              styles.reportCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.reportHeading}>
              <Text style={[styles.reportTitle, { color: colors.foreground }]}>
                {t('reportTitle')}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('cancel')}
                onPress={() => setReportVisible(false)}
                style={styles.closeReport}
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <Text style={[styles.reportPrompt, { color: colors.mutedForeground }]}>
              {t('reportPrompt')}
            </Text>
            <TextInput
              value={reportDescription}
              onChangeText={setReportDescription}
              placeholder={t('reportDescription')}
              placeholderTextColor={colors.mutedForeground}
              multiline
              maxLength={2000}
              style={[
                styles.reportInput,
                {
                  color: colors.foreground,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                },
              ]}
              accessibilityLabel={t('reportDescription')}
            />
            {[
              { label: t('reportScam'), category: 'SCAM' },
              { label: t('reportHarassment'), category: 'HARASSMENT' },
              { label: t('reportImpersonation'), category: 'IMPERSONATION' },
              { label: t('reportOther'), category: 'OTHER' },
            ].map((option) => (
              <Pressable
                key={option.category}
                accessibilityRole="button"
                disabled={actionPending}
                onPress={() =>
                  void submitReport(option.category as ReportInput['category'])
                }
                style={({ pressed }) => [
                  styles.reportOption,
                  { borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                {actionPending ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={[styles.reportOptionText, { color: colors.foreground }]}>
                    {option.label}
                  </Text>
                )}
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>

      {messages.isError ? (
        <View style={styles.error}>
          <Notice
            title={t('unavailableTitle')}
            message={t('authError')}
            tone="danger"
          />
        </View>
      ) : null}

      {messages.isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          inverted
          data={[...(messages.data ?? [])].reverse()}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.messageList,
            { paddingBottom: 18, flexGrow: messages.data?.length ? undefined : 1 },
          ]}
          renderItem={({ item }) => {
            const mine = item.senderId === user.id;
            return (
              <View
                style={[
                  styles.messageRow,
                  mine ? styles.messageMine : styles.messageTheirs,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    mine
                      ? { backgroundColor: colors.primary }
                      : {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                  ]}
                >
                  <Text
                    style={[
                      styles.messageText,
                      { color: mine ? colors.primaryForeground : colors.foreground },
                    ]}
                  >
                    {item.body}
                  </Text>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyChat}>
              <Feather name="message-circle" size={23} color={colors.primary} />
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                {t('chatEmpty')}
              </Text>
            </View>
          }
        />
      )}

      <View
        style={[
          styles.composer,
          {
            borderTopColor: colors.border,
            paddingBottom: Math.max(bottomInset, 10),
            backgroundColor: colors.background,
          },
        ]}
      >
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder={t('chatPlaceholder')}
          placeholderTextColor={colors.mutedForeground}
          maxLength={4000}
          multiline
          accessibilityLabel={t('chatPlaceholder')}
          returnKeyType="send"
          onSubmitEditing={() => void sendMessage()}
          style={[
            styles.input,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              color: colors.foreground,
            },
          ]}
          testID="message-input"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('sendMessage')}
          disabled={!draft.trim() || sending}
          onPress={() => void sendMessage()}
          testID="send-message"
          style={({ pressed }) => [
            styles.sendButton,
            { backgroundColor: colors.primary },
            (!draft.trim() || sending) && styles.sendDisabled,
            pressed && styles.pressed,
          ]}
        >
          {sending ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Feather name="send" size={18} color={colors.primaryForeground} />
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', padding: 24 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 70,
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 3,
  },
  headerButton: {
    width: 34,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 12,
  },
  headerCopy: { flex: 1, paddingHorizontal: 6, gap: 2 },
  headerTitle: { fontSize: 16, fontWeight: '700', fontFamily: 'Georgia' },
  headerSubtitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  callScreen: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },
  localPreviewWrap: {
    position: 'absolute',
    right: 18,
    width: 108,
    height: 152,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    zIndex: 10,
    backgroundColor: '#111',
  },
  localPreview: {
    width: '100%',
    height: '100%',
  },
  callTopBar: {
    alignItems: 'center',
    zIndex: 5,
  },
  callBadge: {
    color: '#D8E6ED',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  callCenter: {
    alignItems: 'center',
    gap: 14,
    zIndex: 5,
  },
  callAvatar: {
    width: 112,
    height: 112,
    borderRadius: 36,
  },
  callAvatarFallback: {
    width: 112,
    height: 112,
    borderRadius: 36,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callName: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '700',
    fontFamily: 'Georgia',
  },
  callHint: {
    color: '#9CB2BE',
    fontSize: 13,
    textAlign: 'center',
    maxWidth: 260,
    lineHeight: 19,
  },
  callControls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 20,
    zIndex: 5,
  },
  callActionBtn: {
    width: 58,
    height: 58,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  neutralBtn: {
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  activeToggleBtn: {
    backgroundColor: '#C97A16',
  },
  acceptBtn: {
    backgroundColor: '#1E8E5A',
  },
  hangupBtn: {
    backgroundColor: '#C93434',
  },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  error: { padding: 18 },
  messageList: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 18, gap: 10 },
  messageRow: { width: '100%', flexDirection: 'row' },
  messageMine: { justifyContent: 'flex-end' },
  messageTheirs: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '82%',
    borderRadius: 19,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
  },
  messageText: { fontSize: 14, lineHeight: 20 },
  emptyChat: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 11 },
  emptyText: { fontSize: 13, textAlign: 'center', maxWidth: 220, lineHeight: 20 },
  composer: {
    borderTopWidth: 1,
    paddingTop: 10,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 9,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 17,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    fontSize: 14,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { opacity: 0.5 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.97 }] },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end' },
  reportCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    padding: 22,
    paddingBottom: 32,
    gap: 10,
  },
  reportHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reportTitle: { fontSize: 18, fontWeight: '700' },
  closeReport: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  reportPrompt: { fontSize: 12, lineHeight: 18, marginBottom: 2 },
  reportInput: {
    minHeight: 74,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 15,
    padding: 11,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  reportOption: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 13,
  },
  reportOptionText: { fontSize: 13, fontWeight: '600' },
});
