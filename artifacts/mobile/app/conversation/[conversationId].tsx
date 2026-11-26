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

type CallPhase = 'IDLE' | 'OUTGOING' | 'INCOMING' | 'CONNECTED';

export default function ConversationScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { t, locale } = useLocale();
  const { user, loading: authLoading } = useAuth();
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

  // Estado base de videollamada (listo para conectar con señalización y WebRTC/SDK)
  const [callPhase, setCallPhase] = React.useState<CallPhase>('IDLE');
  const [micMuted, setMicMuted] = React.useState(false);
  const [cameraOff, setCameraOff] = React.useState(false);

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

  const requestMediaPermissions = async (): Promise<boolean> => {
    try {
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

      const audioMod = await import('expo-audio').catch(() => null);
      if (audioMod?.requestRecordingPermissionsAsync) {
        const micStatus = await audioMod.requestRecordingPermissionsAsync();
        if (!micStatus.granted) {
          Alert.alert(
            locale === 'es' ? 'Permiso de micrófono' : 'Microphone permission',
            locale === 'es'
              ? 'Activa el permiso de micrófono para hablar en la videollamada.'
              : 'Enable microphone permission to speak on video calls.',
          );
          return false;
        }
      }
      return true;
    } catch {
      return true;
    }
  };

  const startVideoCall = async () => {
    if (!conversationId || !resolvedOtherProfileId || actionPending) return;
    const ok = await requestMediaPermissions();
    if (!ok) return;
    setMicMuted(false);
    setCameraOff(false);
    // Aquí puedes llamar a POST /conversations/:conversationId/calls para crear la sesión
    setCallPhase('OUTGOING');
  };

  const acceptIncomingCall = async () => {
    const ok = await requestMediaPermissions();
    if (!ok) return;
    // Aquí puedes llamar a PATCH /calls/:callId con status: 'ACCEPTED'
    setCallPhase('CONNECTED');
  };

  const endOrDeclineCall = () => {
    // Aquí puedes llamar a PATCH /calls/:callId con status: 'ENDED' / 'DECLINED'
    setCallPhase('IDLE');
    setMicMuted(false);
    setCameraOff(false);
  };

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
            locale === 'es' ? 'Iniciar videollamada' : 'Start video call'
          }
          disabled={actionPending || !resolvedOtherProfileId}
          onPress={() => void startVideoCall()}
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
        onRequestClose={endOrDeclineCall}
      >
        <View style={[styles.callScreen, { backgroundColor: '#0B1318' }]}>
          <View style={[styles.callTopBar, { paddingTop: topInset + 16 }]}>
            <Text style={styles.callBadge}>
              {callPhase === 'OUTGOING'
                ? locale === 'es'
                  ? 'Llamando...'
                  : 'Calling...'
                : callPhase === 'INCOMING'
                  ? locale === 'es'
                    ? 'Videollamada entrante'
                    : 'Incoming video call'
                  : locale === 'es'
                    ? 'En videollamada'
                    : 'On video call'}
            </Text>
          </View>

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
                  ? 'Conecta aquí tu stream remoto de WebRTC / SDK RTC'
                  : 'Connect your remote WebRTC / RTC SDK stream here'
                : locale === 'es'
                  ? 'Señalización lista para conectar con el backend'
                  : 'Signaling ready to connect with your backend'}
            </Text>
          </View>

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
                  onPress={endOrDeclineCall}
                  style={[styles.callActionBtn, styles.hangupBtn]}
                >
                  <Feather name="x" size={24} color="#FFFFFF" />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void acceptIncomingCall()}
                  style={[styles.callActionBtn, styles.acceptBtn]}
                >
                  <Feather name="video" size={24} color="#FFFFFF" />
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMicMuted((prev) => !prev)}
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

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setCameraOff((prev) => !prev)}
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

                <Pressable
                  accessibilityRole="button"
                  onPress={endOrDeclineCall}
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
    width: 36,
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
  callTopBar: {
    alignItems: 'center',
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
