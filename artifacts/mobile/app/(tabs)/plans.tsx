import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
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
type PlanTab = 'nearby' | 'mine' | 'joined';

interface PlanParticipant {
  id: string;
  displayName?: string;
  photoUrl?: string | null;
}

interface PlanItem {
  id: string;
  title: string;
  description: string;
  intentMode: string;
  city: string;
  distanceKm?: number | null;
  scheduledFor?: string | null;
  dayLabel?: string | null;
  timeLabel?: string | null;
  imageUrl?: string | null;
  photoUrl?: string | null;
  participants?: PlanParticipant[];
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
  { key: 'friendship', es: 'Amistad', en: 'Friendship' },
  { key: 'plans', es: 'Planes', en: 'Plans' },
  { key: 'dating', es: 'Citas', en: 'Dating' },
  { key: 'open', es: 'Abierto a conocer', en: 'Open to meet' },
];

const PLAN_TABS: Array<{
  key: PlanTab;
  es: string;
  en: string;
}> = [
  { key: 'nearby', es: 'Cerca de ti', en: 'Nearby' },
  { key: 'mine', es: 'Mis planes', en: 'My plans' },
  { key: 'joined', es: 'Participando', en: 'Joined' },
];

function getApiBaseUrl(): string {
  const domain =
    process.env.EXPO_PUBLIC_API_URL?.trim() ||
    process.env.EXPO_PUBLIC_DOMAIN?.trim() ||
    FALLBACK_DOMAIN;
  if (!domain) return '';
  if (domain.startsWith('http://') || domain.startsWith('https://')) {
    return domain.replace(/\/+$/, '');
  }
  return `https://${domain.replace(/\/+$/, '')}`;
}

function normalizeIntentMode(mode?: string): PlanTagMode {
  if (mode === 'friendship' || mode === 'dating' || mode === 'open' || mode === 'plans') {
    return mode;
  }
  return 'plans';
}

function formatPlanSchedule(
  plan: PlanItem,
  locale: 'es' | 'en',
): string {
  if (plan.dayLabel && plan.timeLabel) {
    return `${plan.dayLabel} · ${plan.timeLabel}`;
  }
  if (plan.dayLabel) return plan.dayLabel;
  if (!plan.scheduledFor) {
    return locale === 'es' ? 'Hoy · Por confirmar' : 'Today · TBD';
  }

  const date = new Date(plan.scheduledFor);
  if (Number.isNaN(date.getTime())) {
    return plan.scheduledFor;
  }

  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    date.getFullYear() === tomorrow.getFullYear() &&
    date.getMonth() === tomorrow.getMonth() &&
    date.getDate() === tomorrow.getDate();

  const dayPart = isToday
    ? locale === 'es'
      ? 'Hoy'
      : 'Today'
    : isTomorrow
      ? locale === 'es'
        ? 'Mañana'
        : 'Tomorrow'
      : date.toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
          weekday: 'short',
        });

  const timePart = date.toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return `${dayPart} · ${timePart}`;
}

function buildScheduledIso(dayInput: string, timeInput: string): string | undefined {
  const cleanDay = dayInput.trim();
  const cleanTime = timeInput.trim();
  if (!cleanDay && !cleanTime) return undefined;

  const now = new Date();
  const target = new Date(now);

  const normalizedDay = cleanDay.toLowerCase();
  if (normalizedDay === 'mañana' || normalizedDay === 'manana' || normalizedDay === 'tomorrow') {
    target.setDate(now.getDate() + 1);
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDay)) {
    const [y, m, d] = cleanDay.split('-').map(Number);
    target.setFullYear(y, m - 1, d);
  } else if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(cleanDay)) {
    const parts = cleanDay.split('/').map(Number);
    const day = parts[0];
    const month = parts[1] - 1;
    const year = parts[2] ? (parts[2] < 100 ? 2000 + parts[2] : parts[2]) : now.getFullYear();
    target.setFullYear(year, month, day);
  }

  const timeMatch = cleanTime.match(/^(\d{1,2})[:.](\d{2})$/);
  if (timeMatch) {
    const hours = Math.min(23, Math.max(0, Number(timeMatch[1])));
    const minutes = Math.min(59, Math.max(0, Number(timeMatch[2])));
    target.setHours(hours, minutes, 0, 0);
  }

  return target.toISOString();
}

export default function PlansScreen() {
  const colors = useColors();
  const { locale, t } = useLocale();
  const { configured, user, profile, session } = useAuth();

  const apiBase = getApiBaseUrl();
  const defaultCity = String(profile?.city ?? '').trim();

  const [activeTab, setActiveTab] = useState<PlanTab>('nearby');
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);

  // Estado para crear o editar un plan
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState(defaultCity);
  const [dayText, setDayText] = useState(locale === 'es' ? 'Hoy' : 'Today');
  const [timeText, setTimeText] = useState('18:30');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [intentMode, setIntentMode] = useState<PlanTagMode>('plans');
  const [maxSpots, setMaxSpots] = useState('6');
  const [savingPlan, setSavingPlan] = useState(false);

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

  const isPlanHost = useCallback(
    (plan: PlanItem) =>
      Boolean(plan.isHost || (user?.id && plan.host?.id === user.id)),
    [user?.id],
  );

  const filterPlansByTab = useCallback(
    (items: PlanItem[], tab: PlanTab): PlanItem[] => {
      const currentUserId = user?.id;
      if (tab === 'mine') {
        return items.filter(
          (p) => p.isHost || (currentUserId && p.host?.id === currentUserId),
        );
      }
      if (tab === 'joined') {
        return items.filter((p) => p.isJoined && !p.isHost);
      }
      return items;
    },
    [user?.id],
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
        params.set('tab', activeTab);
        params.set('scope', activeTab);
        const data = await apiRequest<{ plans: PlanItem[] }>(
          `/api/plans?${params.toString()}`,
        );
        const rawList = Array.isArray(data.plans) ? data.plans : [];
        setPlans(filterPlansByTab(rawList, activeTab));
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
    [configured, user, activeTab, apiRequest, filterPlansByTab, t],
  );

  useFocusEffect(
    useCallback(() => {
      void loadPlans(false);
    }, [loadPlans]),
  );

  const resetForm = () => {
    setEditingPlan(null);
    setTitle('');
    setDescription('');
    setCity(defaultCity);
    setDayText(locale === 'es' ? 'Hoy' : 'Today');
    setTimeText('18:30');
    setImageUri(null);
    setIntentMode('plans');
    setMaxSpots('6');
  };

  const openCreateModal = () => {
    resetForm();
    if (!city && defaultCity) {
      setCity(defaultCity);
    }
    setFormModalOpen(true);
  };

  const openEditModal = (plan: PlanItem) => {
    setEditingPlan(plan);
    setTitle(plan.title || '');
    setDescription(plan.description || '');
    setCity(plan.city || defaultCity);
    setDayText(plan.dayLabel || (locale === 'es' ? 'Hoy' : 'Today'));
    setTimeText(plan.timeLabel || '18:30');
    setImageUri(plan.imageUrl || plan.photoUrl || null);
    setIntentMode(normalizeIntentMode(plan.intentMode));
    setMaxSpots(String(plan.maxSpots || 6));
    setFormModalOpen(true);
  };

  const handlePickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        t('unavailableTitle'),
        locale === 'es'
          ? 'Necesitamos permiso para acceder a tus fotos.'
          : 'Permission to access your photo library is required.',
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.7,
      base64: true,
    });

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const rawMime = (asset.mimeType || 'image/jpeg').toLowerCase();
    const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

    if (asset.base64) {
      setImageUri(`data:${mime};base64,${asset.base64}`);
      return;
    }

    if (asset.uri) {
      try {
        const base64Data = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        setImageUri(`data:${mime};base64,${base64Data}`);
      } catch {
        Alert.alert(
          t('unavailableTitle'),
          locale === 'es'
            ? 'No se pudo procesar la imagen seleccionada.'
            : 'Could not process the selected image.',
        );
      }
    }
  };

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
    if (plan.isJoined || isPlanHost(plan)) {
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

  const handleSavePlan = async () => {
    const safeTitle = title.trim();
    const safeCity = (city || defaultCity).trim();
    const safeDesc = description.trim();
    const safeDay = dayText.trim();
    const safeTime = timeText.trim();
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

    const scheduledFor = buildScheduledIso(safeDay, safeTime);
    const isEditing = Boolean(editingPlan);

    setSavingPlan(true);
    try {
      const payload = {
        title: safeTitle,
        description: safeDesc,
        city: safeCity,
        intentMode,
        maxSpots: parsedSpots,
        scheduledFor,
        dayLabel: safeDay || undefined,
        timeLabel: safeTime || undefined,
        imageUrl: imageUri ?? null,
        photoUrl: imageUri ?? null,
      };

      const created = isEditing && editingPlan
        ? await apiRequest<{ plan?: PlanItem }>(`/api/plans/${editingPlan.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await apiRequest<{ plan?: PlanItem }>('/api/plans', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      setFormModalOpen(false);
      resetForm();
      await loadPlans(false);

      if (!isEditing && created?.plan) {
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
      setSavingPlan(false);
    }
  };

  const handleDeletePlan = (plan: PlanItem) => {
    Alert.alert(
      locale === 'es' ? 'Borrar plan' : 'Delete plan',
      locale === 'es'
        ? `¿Seguro que quieres borrar "${plan.title}"? Esta acción no se puede deshacer.`
        : `Are you sure you want to delete "${plan.title}"? This action cannot be undone.`,
      [
        {
          text: locale === 'es' ? 'Cancelar' : 'Cancel',
          style: 'cancel',
        },
        {
          text: locale === 'es' ? 'Borrar' : 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyPlanId(plan.id);
              try {
                await apiRequest<{ deleted?: boolean }>(`/api/plans/${plan.id}`, {
                  method: 'DELETE',
                });
                setPlans((prev) => prev.filter((item) => item.id !== plan.id));
                if (activeChatPlan?.id === plan.id) {
                  setActiveChatPlan(null);
                }
                await loadPlans(false);
              } catch (err) {
                Alert.alert(
                  t('unavailableTitle'),
                  err instanceof Error ? err.message : t('actionFailed'),
                );
              } finally {
                setBusyPlanId(null);
              }
            })();
          },
        },
      ],
    );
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

  const getPlanImage = (plan: PlanItem) => plan.imageUrl || plan.photoUrl || null;

  const getPlanAvatars = (plan: PlanItem): string[] => {
    const list: string[] = [];
    if (Array.isArray(plan.participants)) {
      for (const p of plan.participants) {
        if (p.photoUrl) list.push(p.photoUrl);
      }
    }
    if (list.length === 0 && plan.host?.photoUrl) {
      list.push(plan.host.photoUrl);
    }
    return list.slice(0, 3);
  };

  return (
    <AppScreen
      scroll
      tabbed
      style={styles.screenRoot}
      contentStyle={styles.content}
    >
      {/* Cabecera compacta con botón + arriba a la derecha */}
      <View style={styles.header}>
        <View style={styles.heading}>
          <PageTitle title={locale === 'es' ? 'Planes' : 'Plans'} />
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
          <Pressable
            onPress={openCreateModal}
            accessibilityRole="button"
            accessibilityLabel={locale === 'es' ? 'Crear plan' : 'Create plan'}
            testID="plans-open-create"
            style={({ pressed }) => [
              styles.plusButton,
              {
                borderColor: colors.primary,
                backgroundColor: pressed ? colors.secondary : 'transparent',
              },
            ]}
          >
            <Feather name="plus" size={20} color={colors.primary} />
          </Pressable>
        </View>
      </View>

      {/* Pestañas principales: Cerca de ti | Mis planes | Participando */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabsBar}
      >
        {PLAN_TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={[
                styles.tabPill,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  {
                    color: active
                      ? colors.primaryForeground
                      : colors.foreground,
                  },
                ]}
              >
                {locale === 'es' ? tab.es : tab.en}
              </Text>
            </Pressable>
          );
        })}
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
            activeTab === 'mine'
              ? locale === 'es'
                ? 'Aún no has creado planes'
                : 'You have not created plans yet'
              : activeTab === 'joined'
                ? locale === 'es'
                  ? 'Aún no participas en ningún plan'
                  : 'You are not joined to any plan yet'
                : locale === 'es'
                  ? 'No hay planes cerca de ti aún'
                  : 'No plans near you yet'
          }
          body={
            locale === 'es'
              ? 'Pulsa el botón + arriba a la derecha para crear un plan con foto, día y hora.'
              : 'Tap the + button at the top right to create a plan with photo, day, and time.'
          }
        />
      ) : null}

      {/* Tarjetas horizontales de planes */}
      {plans.map((plan) => {
        const isBusy = busyPlanId === plan.id;
        const canManage = isPlanHost(plan);
        const canJoin = plan.isJoined || canManage || plan.spotsLeft > 0;
        const planImage = getPlanImage(plan);
        const avatars = getPlanAvatars(plan);
        const extraCount = Math.max(0, plan.membersCount - avatars.length);
        const scheduleLabel = formatPlanSchedule(plan, locale);
        const locationLabel =
          typeof plan.distanceKm === 'number'
            ? `${plan.city} · ${plan.distanceKm} km`
            : plan.city;

        return (
          <View
            key={plan.id}
            style={[
              styles.planCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {/* Columna izquierda: Imagen */}
            <View
              style={[
                styles.planMedia,
                { backgroundColor: colors.background },
              ]}
            >
              {planImage ? (
                <Image
                  source={{ uri: planImage }}
                  style={styles.planImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.planImagePlaceholder}>
                  <Feather
                    name="calendar"
                    size={24}
                    color={colors.mutedForeground}
                  />
                </View>
              )}
            </View>

            {/* Columna derecha: Detalles y acción */}
            <View style={styles.planBody}>
              <View style={styles.planTopRow}>
                {canManage ? (
                  <View style={styles.hostActionsRow}>
                    <Pressable
                      disabled={isBusy}
                      onPress={() => openEditModal(plan)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        locale === 'es' ? 'Editar plan' : 'Edit plan'
                      }
                      testID={`plan-edit-${plan.id}`}
                      style={[
                        styles.miniActionBtn,
                        {
                          backgroundColor: colors.background,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Feather
                        name="edit-2"
                        size={12}
                        color={colors.foreground}
                      />
                    </Pressable>
                    <Pressable
                      disabled={isBusy}
                      onPress={() => handleDeletePlan(plan)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        locale === 'es' ? 'Borrar plan' : 'Delete plan'
                      }
                      testID={`plan-delete-${plan.id}`}
                      style={[
                        styles.miniActionBtn,
                        {
                          backgroundColor: colors.background,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Feather
                        name="trash-2"
                        size={12}
                        color={colors.destructive ?? '#EF4444'}
                      />
                    </Pressable>
                  </View>
                ) : null}

                <View
                  style={[
                    styles.modeBadge,
                    { backgroundColor: colors.secondary },
                  ]}
                >
                  <Feather
                    name="users"
                    size={11}
                    color={colors.secondaryForeground}
                  />
                  <Text
                    style={[
                      styles.modeBadgeText,
                      { color: colors.secondaryForeground },
                    ]}
                  >
                    {modeLabel(plan.intentMode)}
                  </Text>
                </View>
              </View>

              <Text
                style={[styles.planTitle, { color: colors.foreground }]}
                numberOfLines={2}
              >
                {plan.title}
              </Text>

              <View style={styles.metaRow}>
                <Feather name="map-pin" size={13} color={colors.primary} />
                <Text
                  style={[styles.metaText, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  {locationLabel}
                </Text>
              </View>

              <View style={styles.metaRow}>
                <Feather name="calendar" size={13} color={colors.primary} />
                <Text
                  style={[styles.metaText, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  {scheduleLabel}
                </Text>
              </View>

              <View style={styles.planBottomRow}>
                <View style={styles.avatarsRow}>
                  {avatars.map((uri, idx) => (
                    <Image
                      key={`${plan.id}-av-${idx}`}
                      source={{ uri }}
                      style={[
                        styles.avatarThumb,
                        {
                          borderColor: colors.card,
                          marginLeft: idx === 0 ? 0 : -8,
                        },
                      ]}
                    />
                  ))}
                  {extraCount > 0 ? (
                    <Text
                      style={[
                        styles.extraCountText,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      +{extraCount}
                    </Text>
                  ) : null}
                </View>

                <Pressable
                  disabled={!canJoin || isBusy}
                  onPress={() => void handleJoinAndOpenChat(plan)}
                  testID={`plan-action-${plan.id}`}
                  style={({ pressed }) => [
                    styles.joinPill,
                    {
                      backgroundColor: !canJoin
                        ? colors.border
                        : pressed
                          ? colors.secondary
                          : colors.primary,
                    },
                  ]}
                >
                  {isBusy ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.primaryForeground}
                    />
                  ) : (
                    <Text
                      style={[
                        styles.joinPillText,
                        {
                          color: !canJoin
                            ? colors.mutedForeground
                            : colors.primaryForeground,
                        },
                      ]}
                    >
                      {plan.isJoined || canManage
                        ? locale === 'es'
                          ? 'Chat'
                          : 'Chat'
                        : plan.spotsLeft <= 0
                          ? locale === 'es'
                            ? 'Completo'
                            : 'Full'
                          : locale === 'es'
                            ? 'Unirme'
                            : 'Join'}
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        );
      })}

      {/* Modal: Crear o Editar Plan */}
      <Modal
        visible={formModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          setFormModalOpen(false);
          resetForm();
        }}
      >
        <View
          style={[
            styles.modalRoot,
            { backgroundColor: colors.background },
          ]}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {editingPlan
                ? locale === 'es'
                  ? 'Editar plan'
                  : 'Edit plan'
                : locale === 'es'
                  ? 'Nuevo plan'
                  : 'New plan'}
            </Text>
            <IconAction
              icon="x"
              label={locale === 'es' ? 'Cerrar' : 'Close'}
              onPress={() => {
                setFormModalOpen(false);
                resetForm();
              }}
            />
          </View>

          <ScrollView contentContainerStyle={styles.modalBody}>
            {/* Selector de imagen */}
            <View style={styles.imagePickerBlock}>
              <Text style={[styles.sectionLabel, { color: colors.foreground }]}>
                {locale === 'es' ? 'Foto del plan' : 'Plan photo'}
              </Text>
              <Pressable
                onPress={() => void handlePickImage()}
                style={[
                  styles.imagePickerBox,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              >
                {imageUri ? (
                  <Image
                    source={{ uri: imageUri }}
                    style={styles.imagePreview}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={styles.imagePlaceholderContent}>
                    <Feather name="image" size={24} color={colors.primary} />
                    <Text
                      style={[
                        styles.imagePlaceholderText,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      {locale === 'es'
                        ? 'Toca para agregar una imagen'
                        : 'Tap to add a photo'}
                    </Text>
                  </View>
                )}
              </Pressable>
              {imageUri ? (
                <Pressable onPress={() => setImageUri(null)}>
                  <Text style={[styles.removePhotoText, { color: colors.primary }]}>
                    {locale === 'es' ? 'Quitar imagen' : 'Remove photo'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Field
              label={locale === 'es' ? 'Título del plan' : 'Plan title'}
              value={title}
              onChangeText={setTitle}
              placeholder={
                locale === 'es'
                  ? 'Ej. Café esta tarde, paseo por la playa...'
                  : 'e.g. Coffee this afternoon, beach walk...'
              }
              maxLength={80}
            />

            <Field
              label={locale === 'es' ? 'Ciudad o zona' : 'City or area'}
              value={city}
              onChangeText={setCity}
              placeholder={
                locale === 'es' ? 'Ej. Benalmádena, Fuengirola...' : 'e.g. Benalmadena'
              }
              maxLength={80}
            />

            {/* Día y hora */}
            <View style={styles.scheduleInputsRow}>
              <View style={styles.scheduleInputCol}>
                <Field
                  label={locale === 'es' ? 'Día' : 'Day'}
                  value={dayText}
                  onChangeText={setDayText}
                  placeholder={locale === 'es' ? 'Hoy, Mañana, Sáb...' : 'Today, Sat...'}
                  maxLength={30}
                />
              </View>
              <View style={styles.scheduleInputCol}>
                <Field
                  label={locale === 'es' ? 'Hora' : 'Time'}
                  value={timeText}
                  onChangeText={setTimeText}
                  placeholder="17:30"
                  maxLength={10}
                />
              </View>
            </View>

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
                editingPlan
                  ? locale === 'es'
                    ? 'Guardar cambios'
                    : 'Save changes'
                  : locale === 'es'
                    ? 'Publicar plan y abrir chat'
                    : 'Publish plan & open chat'
              }
              loading={savingPlan}
              onPress={() => void handleSavePlan()}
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
  screenRoot: { flex: 1 },
  content: { flexGrow: 1, paddingTop: 14, gap: 12, paddingBottom: 108 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heading: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  plusButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsScroll: { flexGrow: 0 },
  tabsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingBottom: 10,
  },
  tabPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tabText: { fontSize: 13, fontWeight: '600' },
  loaderBox: { paddingVertical: 32, alignItems: 'center' },
  planCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 176,
    borderWidth: 1,
    borderRadius: 18,
    overflow: 'hidden',
  },
  planMedia: {
    width: '40%',
    maxWidth: 150,
    height: 176,
  },
  planImage: {
    width: '100%',
    height: '100%',
  },
  planImagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  planBody: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 5,
    justifyContent: 'flex-start',
  },
  planTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  hostActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginRight: 'auto',
  },
  miniActionBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  modeBadgeText: { fontSize: 11, fontWeight: '700' },
  planTitle: { fontSize: 16, fontWeight: '700', lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 12, flex: 1 },
  planBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 'auto',
    paddingTop: 4,
  },
  avatarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarThumb: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  extraCountText: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 6,
  },
  joinPill: {
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 7,
    minWidth: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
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
  imagePickerBlock: { gap: 8 },
  imagePickerBox: {
    height: 150,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePreview: {
    width: '100%',
    height: '100%',
  },
  imagePlaceholderContent: {
    alignItems: 'center',
    gap: 8,
  },
  imagePlaceholderText: {
    fontSize: 13,
    fontWeight: '600',
  },
  removePhotoText: {
    fontSize: 12,
    fontWeight: '700',
  },
  scheduleInputsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  scheduleInputCol: {
    flex: 1,
  },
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