import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { getStoredAccessToken } from '@/lib/token-storage';
import {
  AppButton,
  AppScreen,
  EmptyState,
  Field,
  IconAction,
  Notice,
  PageTitle,
  SelectableChip,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

const FALLBACK_DOMAIN = 'vybo-yyqy.onrender.com';

type PlanTagMode = 'plans' | 'friendship' | 'dating' | 'open';

interface PlanItem {
  id: string;
  title: string;
  description: string;
  intentMode: string;
  city: string;
  scheduledFor?: string | null;
  maxSpots: number;
  membersCount: number;
  spotsLeft: number;
  status: string;
  isJoined: boolean;
  isHost: boolean;
  host: {
    id: string;
    displayName: string;
    photoUrl?: string | null;
  };
}

interface PlanMessageItem {
  id: string;
  planId: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
}

const PLAN_MODE_OPTIONS: Array<{
  key: PlanTagMode;
  es: string;
  en: string;
}> = [
  { key: 'plans', es: 'Planes', en: 'Plans' },
  { key: 'friendship', es: 'Amistad', en: 'Friendship' },
  { key: 'dating', es: 'Citas', en: 'Dating' },
  { key: 'open', es: 'Abierto a conocer', en: 'Open to meet' },
];

function getApiBaseUrl(): string {
  const domain =
    process.env.EXPO_PUBLIC_DOMAIN?.trim() || FALLBACK_DOMAIN;
  if (!domain) return '';
  if (domain.startsWith('http://') || domain.startsWith('https://')) {
    return domain.replace(/\/+$/, '');
  }
  return `https://${domain.replace(/\/+$/, '')}`;
}

export default function PlansScreen() {
  const colors = useColors();
  const { locale, t } = useLocale();
  const { configured, user, profile, session } = useAuth();

  const apiBase = getApiBaseUrl();
  const defaultCity = String(profile?.city ?? '').trim();

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<'all' | PlanTagMode>('all');
  const [onlyMyCity, setOnlyMyCity] = useState(false);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);

  // Estado para crear un plan
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState(defaultCity);
  const [intentMode, setIntentMode] = useState<PlanTagMode>('plans');
  const [maxSpots, setMaxSpots] = useState('6');
  const [creating, setCreating] = useState(false);

  // Estado para chat grupal del plan
  const [activeChatPlan, setActiveChatPlan] = useState<PlanItem | null>(null);
  const [messages, setMessages] = useState<PlanMessageItem[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [messageInput, setMessageInput] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);

  useEffect(() => {
    if (!city && defaultCity) {
      setCity(defaultCity);
    }
  }, [city, defaultCity]);

  const getToken = useCallback(async () => {
    return session?.accessToken ?? (await getStoredAccessToken());
  }, [session?.accessToken]);

  const apiRequest = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      if (!apiBase) throw new Error('API not configured');
      const token = await getToken();
      if (!token) throw new Error('Authentication required');

      const response = await fetch(`${apiBase}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init?.headers ?? {}),
        },
      });

      const payload = (await response.json()) as T & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || 'Request failed');
      }
      return payload;
    },
    [apiBase, getToken],
  );

  const loadPlans = useCallback(
    async (isPullRefresh = false) => {
      if (!configured || !user) return;
      if (isPullRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const params = new URLSearchParams();
        if (selectedFilter !== 'all') {
          params.set('mode', selectedFilter);
        }
        if (onlyMyCity && defaultCity) {
          params.set('city', defaultCity);
        }
        const query = params.toString() ? `?${params.toString()}` : '';
        const data = await apiRequest<{ plans: PlanItem[] }>(`/api/plans${query}`);
        setPlans(Array.isArray(data.plans) ? data.plans : []);
      } catch (err) {
        setError(
          err instanceof Error && err.message
            ? err.message
            : t('authError'),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [configured, user, selectedFilter, onlyMyCity, defaultCity, apiRequest, t],
  );

  useFocusEffect(
    useCallback(() => {
      void loadPlans(false);
    }, [loadPlans]),
  );

  const loadPlanMessages = useCallback(
    async (planId: string) => {
      setLoadingChat(true);
      try {
        const data = await apiRequest<{ messages: PlanMessageItem[] }>(
          `/api/plans/${planId}/messages`,
        );
        setMessages(Array.isArray(data.messages) ? data.messages : []);
      } catch (err) {
        Alert.alert(
          t('unavailableTitle'),
          err instanceof Error ? err.message : t('actionFailed'),
        );
      } finally {
        setLoadingChat(false);
      }
    },
    [apiRequest, t],
  );

  const openGroupChat = async (plan: PlanItem) => {
    setActiveChatPlan(plan);
    setMessages([]);
    await loadPlanMessages(plan.id);
  };

  const handleJoinAndOpenChat = async (plan: PlanItem) => {
    if (plan.isJoined || plan.isHost) {
      await openGroupChat(plan);
      return;
    }

    setBusyPlanId(plan.id);
    try {
      await apiRequest<{ joined: boolean }>(`/api/plans/${plan.id}/join`, {
        method: 'POST',
      });
      await loadPlans(false);
      const updatedPlan: PlanItem = {
        ...plan,
        isJoined: true,
        membersCount: plan.membersCount + 1,
        spotsLeft: Math.max(0, plan.spotsLeft - 1),
      };
      await openGroupChat(updatedPlan);
    } catch (err) {
      Alert.alert(
        t('unavailableTitle'),
        err instanceof Error ? err.message : t('actionFailed'),
      );
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleCreatePlan = async () => {
    const safeTitle = title.trim();
    const safeCity = (city || defaultCity).trim();
    const safeDesc = description.trim();
    const parsedSpots = Math.min(30, Math.max(2, Number(maxSpots) || 6));

    if (!safeTitle || !safeCity) {
      Alert.alert(
        t('unavailableTitle'),
        locale === 'es'
          ? 'Escribe el título del plan y la ciudad.'
          : 'Enter a plan title and city.',
      );
      return;
    }

    setCreating(true);
    try {
      const created = await apiRequest<{ plan: PlanItem }>('/api/plans', {
        method: 'POST',
        body: JSON.stringify({
          title: safeTitle,
          description: safeDesc,
          city: safeCity,
          intentMode,
          maxSpots: parsedSpots,
        }),
      });

      setTitle('');
      setDescription('');
      setMaxSpots('6');
      setCreateModalOpen(false);
      await loadPlans(false);

      if (created?.plan) {
        await openGroupChat({
          ...created.plan,
          host: {
            id: user?.id ?? '',
            displayName: profile?.displayName ?? user?.displayName ?? 'Tú',
          },
        });
      }
    } catch (err) {
      Alert.alert(
        t('unavailableTitle'),
        err instanceof Error ? err.message : t('actionFailed'),
      );
    } finally {
      setCreating(false);
    }
  };

  const handleSendMessage = async () => {
    if (!activeChatPlan) return;
    const text = messageInput.trim();
    if (!text) return;

    setSendingMessage(true);
    try {
      const res = await apiRequest<{ message: PlanMessageItem }>(
        `/api/plans/${activeChatPlan.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ body: text }),
        },
      );
      setMessageInput('');
      if (res.message) {
        setMessages((prev) => [...prev, res.message]);
      } else {
        await loadPlanMessages(activeChatPlan.id);
      }
    } catch (err) {
      Alert.alert(
        t('unavailableTitle'),
        err instanceof Error ? err.message : t('actionFailed'),
      );
    } finally {
      setSendingMessage(false);
    }
  };

  const modeLabel = (mode: string) => {
    if (mode === 'friendship') return locale === 'es' ? 'Amistad' : 'Friendship';
    if (mode === 'dating') return locale === 'es' ? 'Citas' : 'Dating';
    if (mode === 'open') {
      return locale === 'es' ? 'Abierto a conocer' : 'Open to meet';
    }
    return locale === 'es' ? 'Planes' : 'Plans';
  };

  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            {locale === 'es' ? 'ACTIVIDAD LOCAL' : 'LOCAL PLANS'} ·{' '}
            {locale.toUpperCase()}
          </Text>
          <PageTitle
            title={locale === 'es' ? 'Planes' : 'Plans'}
            subtitle={
              locale === 'es'
                ? 'Únete a un plan de tu zona o crea uno para chatear con la gente interesada.'
                : 'Join a local plan or create one to chat with interested people.'
            }
          />
        </View>
        <View style={styles.headerActions}>
          {refreshing ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : null}
          <IconAction
            icon="refresh-cw"
            label={t('retry')}
            disabled={refreshing}
            onPress={() => void loadPlans(true)}
            testID="plans-refresh"
          />
        </View>
      </View>

      <AppButton
        label={locale === 'es' ? '+ Crear un plan' : '+ Create a plan'}
        onPress={() => {
          if (!city && defaultCity) setCity(defaultCity);
          setCreateModalOpen(true);
        }}
        testID="plans-open-create"
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterBar}
      >
        <Pressable
          onPress={() => setSelectedFilter('all')}
          style={[
            styles.filterPill,
            {
              backgroundColor:
                selectedFilter === 'all' ? colors.primary : colors.card,
              borderColor:
                selectedFilter === 'all' ? colors.primary : colors.border,
            },
          ]}
        >
          <Text
            style={[
              styles.filterText,
              {
                color:
                  selectedFilter === 'all'
                    ? colors.primaryForeground
                    : colors.foreground,
              },
            ]}
          >
            {locale === 'es' ? 'Todos' : 'All'}
          </Text>
        </Pressable>

        {PLAN_MODE_OPTIONS.map((opt) => {
          const active = selectedFilter === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => setSelectedFilter(opt.key)}
              style={[
                styles.filterPill,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  {
                    color: active
                      ? colors.primaryForeground
                      : colors.foreground,
                  },
                ]}
              >
                {locale === 'es' ? opt.es : opt.en}
              </Text>
            </Pressable>
          );
        })}

        {defaultCity ? (
          <Pressable
            onPress={() => setOnlyMyCity((prev) => !prev)}
            style={[
              styles.filterPill,
              {
                backgroundColor: onlyMyCity ? colors.secondary : colors.card,
                borderColor: onlyMyCity ? colors.primary : colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.filterText,
                {
                  color: onlyMyCity ? colors.primary : colors.foreground,
                },
              ]}
            >
              {locale === 'es' ? `Zona: ${defaultCity}` : `Area: ${defaultCity}`}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>

      {error ? (
        <Notice title={t('unavailableTitle')} message={error} tone="danger" />
      ) : null}

      {loading && plans.length === 0 ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : null}

      {!loading && !error && plans.length === 0 ? (
        <EmptyState
          icon="calendar"
          title={
            locale === 'es'
              ? 'No hay planes abiertos aún'
              : 'No open plans yet'
          }
          body={
            locale === 'es'
              ? 'Crea el primer plan de tu zona para que otras personas interesadas puedan unirse y chatear.'
              : 'Create the first plan in your area so people nearby can join and chat.'
          }
        />
      ) : null}

      {plans.map((plan) => {
        const isBusy = busyPlanId === plan.id;
        const canJoin = plan.isJoined || plan.isHost || plan.spotsLeft > 0;

        return (
          <View
            key={plan.id}
            style={[
              styles.planCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.planTopRow}>
              <View
                style={[
                  styles.modeBadge,
                  { backgroundColor: colors.secondary },
                ]}
              >
                <Text
                  style={[
                    styles.modeBadgeText,
                    { color: colors.secondaryForeground },
                  ]}
                >
                  {modeLabel(plan.intentMode)}
                </Text>
              </View>
              <Text style={[styles.spotsText, { color: colors.mutedForeground }]}>
                {locale === 'es'
                  ? `${plan.membersCount} unidos · ${plan.spotsLeft} plazas`
                  : `${plan.membersCount} joined · ${plan.spotsLeft} left`}
              </Text>
            </View>

            <Text style={[styles.planTitle, { color: colors.foreground }]}>
              {plan.title}
            </Text>

            <View style={styles.metaRow}>
              <Feather name="map-pin" size={14} color={colors.primary} />
              <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                {plan.city} ·{' '}
                {locale === 'es'
                  ? `Organiza ${plan.host.displayName}`
                  : `Hosted by ${plan.host.displayName}`}
              </Text>
            </View>

            {plan.description ? (
              <Text
                style={[styles.planDesc, { color: colors.foreground }]}
              >
                {plan.description}
              </Text>
            ) : null}

            <View style={styles.planFooter}>
              <AppButton
                label={
                  plan.isJoined || plan.isHost
                    ? locale === 'es'
                      ? 'Abrir chat grupal'
                      : 'Open group chat'
                    : plan.spotsLeft <= 0
                      ? locale === 'es'
                        ? 'Plan completo'
                        : 'Plan full'
                      : locale === 'es'
                        ? 'Unirme y entrar al chat'
                        : 'Join & enter chat'
                }
                disabled={!canJoin || isBusy}
                loading={isBusy}
                onPress={() => void handleJoinAndOpenChat(plan)}
                testID={`plan-action-${plan.id}`}
              />
            </View>
          </View>
        );
      })}

      {/* Modal: Crear Plan */}
      <Modal
        visible={createModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setCreateModalOpen(false)}
      >
        <View
          style={[
            styles.modalRoot,
            { backgroundColor: colors.background },
          ]}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {locale === 'es' ? 'Nuevo plan' : 'New plan'}
            </Text>
            <IconAction
              icon="x"
              label={locale === 'es' ? 'Cerrar' : 'Close'}
              onPress={() => setCreateModalOpen(false)}
            />
          </View>

          <ScrollView contentContainerStyle={styles.modalBody}>
            <Field
              label={locale === 'es' ? 'Título del plan' : 'Plan title'}
              value={title}
              onChangeText={setTitle}
              placeholder={
                locale === 'es'
                  ? 'Ej. Café esta tarde, pádel, paseo...'
                  : 'e.g. Coffee this afternoon, padel, walk...'
              }
              maxLength={80}
            />

            <Field
              label={locale === 'es' ? 'Ciudad o zona' : 'City or area'}
              value={city}
              onChangeText={setCity}
              placeholder={locale === 'es' ? 'Ej. Benalmádena, Málaga' : 'e.g. Malaga'}
              maxLength={80}
            />

            <Field
              label={locale === 'es' ? 'Descripción' : 'Description'}
              value={description}
              onChangeText={setDescription}
              placeholder={
                locale === 'es'
                  ? 'Cuenta brevemente de qué va el plan...'
                  : 'Briefly describe the plan...'
              }
              multiline
              maxLength={500}
            />

            <Field
              label={
                locale === 'es' ? 'Máximo de personas' : 'Max participants'
              }
              value={maxSpots}
              onChangeText={setMaxSpots}
              keyboardType="number-pad"
              maxLength={2}
            />

            <View style={styles.chipsBlock}>
              <Text
                style={[styles.sectionLabel, { color: colors.foreground }]}
              >
                {locale === 'es' ? 'Etiqueta del plan' : 'Plan tag'}
              </Text>
              <View style={styles.chipsRow}>
                {PLAN_MODE_OPTIONS.map((opt) => (
                  <SelectableChip
                    key={opt.key}
                    label={locale === 'es' ? opt.es : opt.en}
                    selected={intentMode === opt.key}
                    onPress={() => setIntentMode(opt.key)}
                  />
                ))}
              </View>
            </View>

            <AppButton
              label={
                locale === 'es'
                  ? 'Publicar plan y abrir chat'
                  : 'Publish plan & open chat'
              }
              loading={creating}
              onPress={() => void handleCreatePlan()}
            />
          </ScrollView>
        </View>
      </Modal>

      {/* Modal: Chat Grupal del Plan */}
      <Modal
        visible={Boolean(activeChatPlan)}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setActiveChatPlan(null)}
      >
        <View
          style={[
            styles.modalRoot,
            { backgroundColor: colors.background },
          ]}
        >
          <View
            style={[
              styles.chatHeader,
              { borderBottomColor: colors.border, backgroundColor: colors.card },
            ]}
          >
            <View style={styles.chatHeaderInfo}>
              <Text
                style={[styles.chatTitle, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {activeChatPlan?.title ?? ''}
              </Text>
              <Text
                style={[styles.chatSubtitle, { color: colors.mutedForeground }]}
              >
                {activeChatPlan?.city ?? ''} ·{' '}
                {locale === 'es' ? 'Chat grupal' : 'Group chat'}
              </Text>
            </View>
            <IconAction
              icon="x"
              label={locale === 'es' ? 'Cerrar' : 'Close'}
              onPress={() => setActiveChatPlan(null)}
            />
          </View>

          <ScrollView contentContainerStyle={styles.messagesList}>
            {loadingChat ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : messages.length === 0 ? (
              <Text
                style={[
                  styles.emptyChatText,
                  { color: colors.mutedForeground },
                ]}
              >
                {locale === 'es'
                  ? 'Aún no hay mensajes. ¡Saluda al grupo para coordinar!'
                  : 'No messages yet. Say hi to coordinate!'}
              </Text>
            ) : (
              messages.map((msg) => {
                const isMine = msg.senderId === user?.id;
                return (
                  <View
                    key={msg.id}
                    style={[
                      styles.bubble,
                      {
                        alignSelf: isMine ? 'flex-end' : 'flex-start',
                        backgroundColor: isMine
                          ? colors.primary
                          : colors.card,
                        borderColor: isMine ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    {!isMine ? (
                      <Text
                        style={[
                          styles.senderName,
                          { color: colors.primary },
                        ]}
                      >
                        {msg.senderName}
                      </Text>
                    ) : null}
                    <Text
                      style={[
                        styles.bubbleText,
                        {
                          color: isMine
                            ? colors.primaryForeground
                            : colors.foreground,
                        },
                      ]}
                    >
                      {msg.body}
                    </Text>
                  </View>
                );
              })
            )}
          </ScrollView>

          <View
            style={[
              styles.composerRow,
              { borderTopColor: colors.border, backgroundColor: colors.card },
            ]}
          >
            <TextInput
              value={messageInput}
              onChangeText={setMessageInput}
              placeholder={
                locale === 'es'
                  ? 'Escribe un mensaje para el grupo...'
                  : 'Write a message to the group...'
              }
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.chatInput,
                {
                  color: colors.foreground,
                  backgroundColor: colors.background,
                  borderColor: colors.border,
                },
              ]}
              maxLength={1000}
            />
            <Pressable
              disabled={sendingMessage || !messageInput.trim()}
              onPress={() => void handleSendMessage()}
              style={[
                styles.sendBtn,
                { backgroundColor: colors.primary },
              ]}
            >
              {sendingMessage ? (
                <ActivityIndicator
                  size="small"
                  color={colors.primaryForeground}
                />
              ) : (
                <Feather
                  name="send"
                  size={18}
                  color={colors.primaryForeground}
                />
              )}
            </Pressable>
          </View>
        </View>
      </Modal>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 16, paddingBottom: 32 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  heading: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.7,
    marginBottom: 8,
  },
  filterBar: { gap: 8, paddingVertical: 2 },
  filterPill: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  filterText: { fontSize: 12, fontWeight: '700' },
  loaderBox: { paddingVertical: 32, alignItems: 'center' },
  planCard: {
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
    gap: 10,
  },
  planTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modeBadge: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modeBadgeText: { fontSize: 11, fontWeight: '700' },
  spotsText: { fontSize: 12, fontWeight: '600' },
  planTitle: { fontSize: 19, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 13 },
  planDesc: { fontSize: 14, lineHeight: 20 },
  planFooter: { paddingTop: 4 },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 12,
  },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  modalBody: { padding: 20, gap: 16, paddingBottom: 40 },
  chipsBlock: { gap: 10 },
  sectionLabel: { fontSize: 14, fontWeight: '700' },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  chatHeaderInfo: { flex: 1, gap: 2 },
  chatTitle: { fontSize: 17, fontWeight: '700' },
  chatSubtitle: { fontSize: 12 },
  messagesList: { padding: 16, gap: 10, flexGrow: 1 },
  emptyChatText: {
    textAlign: 'center',
    marginTop: 40,
    fontSize: 14,
    paddingHorizontal: 24,
  },
  bubble: {
    maxWidth: '80%',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  senderName: { fontSize: 11, fontWeight: '700' },
  bubbleText: { fontSize: 14, lineHeight: 20 },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
  },
  chatInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});