import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getGetConnectionsQueryKey,
  getGetConversationsQueryKey,
  useGetConnections,
  useRemoveConnection,
  type Connection,
} from '@workspace/api-client-react';
import { AppScreen, EmptyState, Notice, PageTitle } from '@/components/ui';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';
import { getStoredAccessToken } from '@/lib/token-storage';

type ModeKey = 'DATING' | 'FRIENDSHIP' | 'PLANS';
type FilterKey = 'ALL' | ModeKey;
type StatusKey = 'ALL' | 'ACTIVE' | 'PENDING' | 'RECEIVED' | 'DECLINED';

type ConnectionStatus = 'ACTIVE' | 'PENDING' | 'RECEIVED' | 'DECLINED';

type ExtendedConnection = Connection & {
  id?: string;
  requestId?: string;
  status?: string | null;
  direction?: 'OUTGOING' | 'INCOMING' | string | null;
  conversationId?: string | null;
  matchId?: string | null;
  modes?: unknown[] | null;
  intents?: unknown[] | null;
  mode?: unknown;
  intent?: unknown;
  connectionMode?: unknown;
  profile: Connection['profile'] & {
    modes?: unknown[] | null;
    intents?: unknown[] | null;
    intent?: unknown;
  };
};

type ConnectionsPayload =
  | ExtendedConnection[]
  | {
      connections?: ExtendedConnection[];
      active?: ExtendedConnection[];
      pending?: ExtendedConnection[];
      outgoing?: ExtendedConnection[];
      incoming?: ExtendedConnection[];
      received?: ExtendedConnection[];
      declined?: ExtendedConnection[];
      rejected?: ExtendedConnection[];
    };

type ConnectionTagItem = {
  key: ModeKey;
  label: string;
  bg: string;
  border: string;
  text: string;
};

const CONNECTION_REQUESTS_QUERY_KEY = ['vybo', 'connections', 'requests'] as const;

function getApiBaseUrl(): string {
  const envUrl =
    process.env.EXPO_PUBLIC_API_URL?.trim() ||
    process.env.EXPO_PUBLIC_DOMAIN?.trim();
  if (envUrl) {
    const withProtocol = /^https?:\/\//i.test(envUrl)
      ? envUrl
      : `https://${envUrl}`;
    return withProtocol.replace(/\/+$/, '').replace(/\/api$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
}

function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

async function fetchConnectionRequests(): Promise<ConnectionsPayload> {
  const token = await getStoredAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(buildApiUrl('/api/connections/requests'), {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return (await response.json()) as ConnectionsPayload;
}

function normalizeStatus(item: ExtendedConnection): ConnectionStatus {
  const rawStatus = String(item.status ?? '').trim().toUpperCase();
  const rawDirection = String(item.direction ?? '').trim().toUpperCase();

  if (
    rawStatus === 'DECLINED' ||
    rawStatus === 'REJECTED' ||
    rawStatus === 'DENIED'
  ) {
    return 'DECLINED';
  }

  if (rawStatus === 'RECEIVED' || rawStatus === 'INCOMING') {
    return 'RECEIVED';
  }

  if (
    rawStatus === 'PENDING' ||
    rawStatus === 'PENDING_OUTGOING' ||
    rawStatus === 'SENT'
  ) {
    return rawDirection === 'INCOMING' ? 'RECEIVED' : 'PENDING';
  }

  if (!item.matchId && rawDirection === 'INCOMING') {
    return 'RECEIVED';
  }

  if (!item.matchId && rawDirection === 'OUTGOING') {
    return 'PENDING';
  }

  return 'ACTIVE';
}

function extractConnectionItems(data: unknown): ExtendedConnection[] {
  if (Array.isArray(data)) {
    return data as ExtendedConnection[];
  }
  if (!data || typeof data !== 'object') {
    return [];
  }

  const payload = data as ConnectionsPayload;
  const bucketed: ExtendedConnection[] = [];
  const seen = new Set<string>();

  const pushBucket = (
    list: ExtendedConnection[] | undefined,
    forcedStatus?: ConnectionStatus,
  ) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      const status = forcedStatus ?? normalizeStatus(entry);
      const key =
        entry.matchId ??
        entry.requestId ??
        entry.id ??
        `${status}-${entry.profile?.id ?? Math.random()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      bucketed.push({
        ...entry,
        status: entry.status ?? status,
      });
    }
  };

  pushBucket(payload.connections);
  pushBucket(payload.active, 'ACTIVE');
  pushBucket(payload.pending, 'PENDING');
  pushBucket(payload.outgoing, 'PENDING');
  pushBucket(payload.incoming, 'RECEIVED');
  pushBucket(payload.received, 'RECEIVED');
  pushBucket(payload.declined, 'DECLINED');
  pushBucket(payload.rejected, 'DECLINED');

  return bucketed;
}

function getItemKey(item: ExtendedConnection, index: number): string {
  return (
    item.matchId ??
    item.requestId ??
    item.id ??
    `${item.profile?.id ?? 'conn'}-${index}`
  );
}

function mapSingleMode(token: string, isEs: boolean): ConnectionTagItem | null {
  const value = token.trim().toUpperCase();
  if (!value) return null;

  if (value === 'DATING' || value === 'CITAS' || value === 'CITA') {
    return {
      key: 'DATING',
      label: isEs ? 'Citas' : 'Dating',
      bg: 'rgba(192, 132, 252, 0.16)',
      border: 'rgba(192, 132, 252, 0.35)',
      text: '#C084FC',
    };
  }

  if (value === 'PLANS' || value === 'PLANES' || value === 'COMPANIONSHIP') {
    return {
      key: 'PLANS',
      label: isEs ? 'Planes' : 'Plans',
      bg: 'rgba(56, 189, 248, 0.16)',
      border: 'rgba(56, 189, 248, 0.35)',
      text: '#38BDF8',
    };
  }

  if (value === 'FRIENDSHIP' || value === 'AMISTAD') {
    return {
      key: 'FRIENDSHIP',
      label: isEs ? 'Amistad' : 'Friendship',
      bg: 'rgba(52, 211, 153, 0.16)',
      border: 'rgba(52, 211, 153, 0.35)',
      text: '#34D399',
    };
  }

  return null;
}

function getConnectionTags(
  connection: ExtendedConnection,
  isEs: boolean,
): ConnectionTagItem[] {
  const candidates: string[] = [];
  const arrays = [
    connection.modes,
    connection.intents,
    connection.profile?.modes,
    connection.profile?.intents,
  ];

  for (const list of arrays) {
    if (Array.isArray(list)) {
      for (const entry of list) {
        if (typeof entry === 'string') {
          candidates.push(...entry.split(/[,|/]+/));
        } else if (entry && typeof entry === 'object') {
          const obj = entry as { mode?: unknown; intent?: unknown; type?: unknown };
          const nested = obj.mode ?? obj.intent ?? obj.type;
          if (typeof nested === 'string') {
            candidates.push(...nested.split(/[,|/]+/));
          }
        }
      }
    }
  }

  const singles = [
    connection.mode,
    connection.connectionMode,
    connection.intent,
    connection.profile?.intent,
  ];

  for (const item of singles) {
    if (typeof item === 'string' && item.trim()) {
      candidates.push(...item.split(/[,|/]+/));
    }
  }

  const unique = new Map<ModeKey, ConnectionTagItem>();
  for (const token of candidates) {
    const mapped = mapSingleMode(token, isEs);
    if (mapped && !unique.has(mapped.key)) {
      unique.set(mapped.key, mapped);
    }
  }

  if (unique.size === 0) {
    return [mapSingleMode('FRIENDSHIP', isEs)!];
  }

  return Array.from(unique.values());
}

function getStatusMeta(status: ConnectionStatus, isEs: boolean) {
  switch (status) {
    case 'PENDING':
      return {
        label: isEs ? 'Pendiente' : 'Pending',
        bg: 'rgba(251, 191, 36, 0.16)',
        border: 'rgba(251, 191, 36, 0.4)',
        text: '#FBBF24',
        icon: 'clock' as const,
      };
    case 'RECEIVED':
      return {
        label: isEs ? 'Por responder' : 'Incoming',
        bg: 'rgba(96, 165, 250, 0.16)',
        border: 'rgba(96, 165, 250, 0.4)',
        text: '#60A5FA',
        icon: 'user-check' as const,
      };
    case 'DECLINED':
      return {
        label: isEs ? 'Rechazada' : 'Declined',
        bg: 'rgba(248, 113, 113, 0.16)',
        border: 'rgba(248, 113, 113, 0.4)',
        text: '#F87171',
        icon: 'x-circle' as const,
      };
    case 'ACTIVE':
    default:
      return {
        label: isEs ? 'Conectada' : 'Connected',
        bg: 'rgba(52, 211, 153, 0.14)',
        border: 'rgba(52, 211, 153, 0.32)',
        text: '#34D399',
        icon: 'check-circle' as const,
      };
  }
}

export default function ConnectionsScreen() {
  const colors = useColors();
  const { locale, t } = useLocale();
  const isEs = locale === 'es';
  const queryClient = useQueryClient();
  const connections = useGetConnections({ query: { staleTime: 15_000 } });
  const requestsQuery = useQuery({
    queryKey: CONNECTION_REQUESTS_QUERY_KEY,
    queryFn: fetchConnectionRequests,
    staleTime: 15_000,
    retry: 1,
  });
  const removeMutation = useRemoveConnection();

  const [pendingId, setPendingId] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedFilter, setSelectedFilter] = React.useState<FilterKey>('ALL');
  const [selectedStatus, setSelectedStatus] = React.useState<StatusKey>('ALL');

  const invalidateLists = React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getGetConnectionsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: CONNECTION_REQUESTS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: getGetConversationsQueryKey() }),
    ]);
  }, [queryClient]);

  useFocusEffect(
    React.useCallback(() => {
      void invalidateLists();
    }, [invalidateLists]),
  );

  const removeConnection = async (connection: ExtendedConnection) => {
    if (!connection.matchId) return;
    setPendingId(connection.matchId);
    try {
      await removeMutation.mutateAsync({ matchId: connection.matchId });
      await invalidateLists();
      Alert.alert(t('unmatchSuccess'));
    } catch {
      Alert.alert(t('unavailableTitle'), t('actionFailed'));
    } finally {
      setPendingId(null);
    }
  };

  const respondToRequest = async (
    connection: ExtendedConnection,
    action: 'ACCEPT' | 'REJECT',
    rowKey: string,
  ) => {
    const requestId = connection.requestId ?? connection.id;
    if (!requestId) {
      Alert.alert(
        isEs ? 'Pendiente de backend' : 'Backend pending',
        isEs
          ? 'Falta el identificador de solicitud en la respuesta de conexiones.'
          : 'Request identifier is missing from connections payload.',
      );
      return;
    }

    setPendingId(rowKey);
    try {
      const token = await getStoredAccessToken();
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const path =
        action === 'ACCEPT'
          ? `/api/connections/requests/${requestId}/accept`
          : `/api/connections/requests/${requestId}/reject`;
      const response = await fetch(buildApiUrl(path), {
        method: 'POST',
        headers,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      await invalidateLists();
      Alert.alert(
        action === 'ACCEPT'
          ? isEs
            ? 'Conexión aprobada'
            : 'Connection approved'
          : isEs
            ? 'Solicitud rechazada'
            : 'Request declined',
      );
    } catch {
      Alert.alert(t('unavailableTitle'), t('actionFailed'));
    } finally {
      setPendingId(null);
    }
  };

  const enrichedItems = React.useMemo(() => {
    const activeItems = extractConnectionItems(connections.data).map(
      (item) => ({ ...item, status: 'ACTIVE' as const }),
    );
    const requestItems = extractConnectionItems(requestsQuery.data);

    const merged: ExtendedConnection[] = [];
    const seen = new Set<string>();

    const addItem = (item: ExtendedConnection) => {
      const status = normalizeStatus(item);
      const key =
        item.matchId ??
        item.requestId ??
        item.id ??
        `${status}-${item.profile?.id ?? ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push({ ...item, status });
    };

    for (const item of activeItems) addItem(item);
    for (const item of requestItems) addItem(item);

    return merged.map((connection, index) => ({
      rowKey: getItemKey(connection, index),
      connection,
      status: normalizeStatus(connection),
      tags: getConnectionTags(connection, isEs),
    }));
  }, [connections.data, requestsQuery.data, isEs]);

  const statusCounts = React.useMemo(() => {
    const tally: Record<StatusKey, number> = {
      ALL: enrichedItems.length,
      ACTIVE: 0,
      PENDING: 0,
      RECEIVED: 0,
      DECLINED: 0,
    };
    for (const item of enrichedItems) {
      tally[item.status] += 1;
    }
    return tally;
  }, [enrichedItems]);

  const modeCounts = React.useMemo(() => {
    const tally = {
      ALL: enrichedItems.length,
      DATING: 0,
      FRIENDSHIP: 0,
      PLANS: 0,
    };
    for (const item of enrichedItems) {
      for (const tag of item.tags) {
        tally[tag.key] += 1;
      }
    }
    return tally;
  }, [enrichedItems]);

  const filteredItems = React.useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return enrichedItems.filter(({ connection, status, tags }) => {
      const matchesStatus =
        selectedStatus === 'ALL' || status === selectedStatus;
      if (!matchesStatus) return false;

      const matchesMode =
        selectedFilter === 'ALL' ||
        tags.some((tag) => tag.key === selectedFilter);
      if (!matchesMode) return false;

      if (!normalizedQuery) return true;
      const displayName = (connection.profile?.displayName ?? '').toLowerCase();
      return displayName.includes(normalizedQuery);
    });
  }, [enrichedItems, searchQuery, selectedFilter, selectedStatus]);

  const statusOptions: { key: StatusKey; label: string }[] = [
    { key: 'ALL', label: isEs ? 'Todas' : 'All' },
    { key: 'ACTIVE', label: isEs ? 'Activas' : 'Active' },
    { key: 'PENDING', label: isEs ? 'Pendientes' : 'Pending' },
    { key: 'RECEIVED', label: isEs ? 'Recibidas' : 'Incoming' },
    { key: 'DECLINED', label: isEs ? 'Rechazadas' : 'Declined' },
  ];

  const modeOptions: { key: FilterKey; label: string; accent: string }[] = [
    { key: 'ALL', label: isEs ? 'Todos' : 'All', accent: colors.primary },
    { key: 'DATING', label: isEs ? 'Citas' : 'Dating', accent: '#C084FC' },
    {
      key: 'FRIENDSHIP',
      label: isEs ? 'Amistad' : 'Friendship',
      accent: '#34D399',
    },
    { key: 'PLANS', label: isEs ? 'Planes' : 'Plans', accent: '#38BDF8' },
  ];

  const isInitialLoading =
    connections.isLoading || (requestsQuery.isLoading && !connections.data);
  const hasFatalError = connections.isError && !requestsQuery.data;
  const hasConnections = enrichedItems.length > 0;
  const hasActiveCriteria =
    selectedFilter !== 'ALL' ||
    selectedStatus !== 'ALL' ||
    searchQuery.trim().length > 0;

  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <PageTitle title={t('connections')} subtitle={t('emptyConnectionsBody')} />

      {hasConnections ? (
        <View style={styles.controls}>
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Feather
              name="search"
              size={16}
              color={colors.mutedForeground}
            />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={isEs ? 'Buscar por nombre...' : 'Search by name...'}
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              style={[styles.searchInput, { color: colors.foreground }]}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isEs ? 'Limpiar búsqueda' : 'Clear search'}
                onPress={() => setSearchQuery('')}
                hitSlop={8}
                style={({ pressed }) => [pressed && styles.pressed]}
              >
                <Feather
                  name="x-circle"
                  size={16}
                  color={colors.mutedForeground}
                />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filtersRow}
          >
            {statusOptions.map((option) => {
              const active = selectedStatus === option.key;
              return (
                <Pressable
                  key={option.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedStatus(option.key)}
                  style={({ pressed }) => [
                    styles.statusChip,
                    {
                      backgroundColor: active ? colors.primary : colors.card,
                      borderColor: active ? colors.primary : colors.border,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusChipText,
                      {
                        color: active
                          ? colors.primaryForeground
                          : colors.foreground,
                      },
                    ]}
                  >
                    {option.label} ({statusCounts[option.key]})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filtersRow}
          >
            {modeOptions.map((option) => {
              const active = selectedFilter === option.key;
              return (
                <Pressable
                  key={option.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedFilter(option.key)}
                  style={({ pressed }) => [
                    styles.filterChip,
                    {
                      backgroundColor: active ? option.accent : colors.card,
                      borderColor: active ? option.accent : colors.border,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      { color: active ? '#09090B' : colors.foreground },
                    ]}
                  >
                    {option.label} ({modeCounts[option.key]})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {isInitialLoading ? (
        <View style={styles.loading}>
          {[0, 1, 2].map((item) => (
            <View
              key={item}
              style={[
                styles.skeletonCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View
                style={[
                  styles.skeletonAvatar,
                  { backgroundColor: colors.secondary },
                ]}
              />
              <View style={styles.skeletonCopy}>
                <View
                  style={[
                    styles.skeletonLine,
                    { width: '68%', backgroundColor: colors.muted },
                  ]}
                />
                <View
                  style={[
                    styles.skeletonLine,
                    { width: '43%', backgroundColor: colors.muted },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {hasFatalError ? (
        <Notice
          title={t('unavailableTitle')}
          message={t('authError')}
          tone="danger"
        />
      ) : null}

      {!isInitialLoading && !hasFatalError && !hasConnections ? (
        <View style={styles.empty}>
          <EmptyState
            icon="users"
            title={t('emptyConnectionsTitle')}
            body={t('emptyConnectionsBody')}
          />
        </View>
      ) : null}

      {!isInitialLoading &&
      !hasFatalError &&
      hasConnections &&
      filteredItems.length === 0 &&
      hasActiveCriteria ? (
        <View style={styles.emptyFiltered}>
          <EmptyState
            icon="search"
            title={
              isEs
                ? 'Sin conexiones con ese filtro'
                : 'No matching connections'
            }
            body={
              isEs
                ? 'Prueba con otro nombre o cambia el estado/etiqueta.'
                : 'Try another name or change the status/tag filter.'
            }
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSearchQuery('');
              setSelectedFilter('ALL');
              setSelectedStatus('ALL');
            }}
            style={({ pressed }) => [
              styles.resetButton,
              { borderColor: colors.border, backgroundColor: colors.card },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.resetButtonText, { color: colors.foreground }]}>
              {isEs ? 'Mostrar todas' : 'Show all'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {filteredItems.map(({ rowKey, connection, status, tags }) => {
        const statusMeta = getStatusMeta(status, isEs);
        const isBusy = pendingId === rowKey;

        return (
          <View
            key={rowKey}
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {connection.profile?.photoUrl ? (
              <Image
                source={{ uri: connection.profile.photoUrl }}
                style={styles.photo}
                accessibilityLabel={t('publicProfile')}
              />
            ) : (
              <View
                style={[
                  styles.photoFallback,
                  { backgroundColor: colors.secondary },
                ]}
              >
                <Feather name="user" size={21} color={colors.primary} />
              </View>
            )}

            <View style={styles.info}>
              <Text style={[styles.name, { color: colors.foreground }]}>
                {connection.profile?.displayName}
                {connection.profile?.age !== null &&
                connection.profile?.age !== undefined
                  ? `, ${connection.profile.age}`
                  : ''}
              </Text>

              <View style={styles.tagsRow}>
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor: statusMeta.bg,
                      borderColor: statusMeta.border,
                    },
                  ]}
                >
                  <Feather
                    name={statusMeta.icon}
                    size={11}
                    color={statusMeta.text}
                  />
                  <Text
                    style={[styles.statusBadgeText, { color: statusMeta.text }]}
                  >
                    {statusMeta.label}
                  </Text>
                </View>

                {tags.map((tag) => (
                  <View
                    key={tag.key}
                    style={[
                      styles.modeBadge,
                      { backgroundColor: tag.bg, borderColor: tag.border },
                    ]}
                  >
                    <Text style={[styles.modeBadgeText, { color: tag.text }]}>
                      {tag.label}
                    </Text>
                  </View>
                ))}
              </View>

              {connection.profile?.city ? (
                <Text
                  style={[styles.city, { color: colors.mutedForeground }]}
                >
                  {connection.profile.city}
                </Text>
              ) : null}

              {status === 'ACTIVE' && connection.conversationId ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t('openConversation')} ${connection.profile.displayName}`}
                  onPress={() =>
                    router.push({
                      pathname: '/conversation/[conversationId]',
                      params: {
                        conversationId: connection.conversationId!,
                        matchId: connection.matchId ?? '',
                        name: connection.profile.displayName,
                        otherProfileId: connection.profile.id,
                      },
                    })
                  }
                  testID={`open-conversation-${rowKey}`}
                  style={({ pressed }) => [
                    styles.messageButton,
                    { backgroundColor: colors.primary },
                    pressed && styles.pressed,
                  ]}
                >
                  <Feather
                    name="message-circle"
                    size={15}
                    color={colors.primaryForeground}
                  />
                  <Text
                    style={[
                      styles.messageText,
                      { color: colors.primaryForeground },
                    ]}
                  >
                    {t('openConversation')}
                  </Text>
                </Pressable>
              ) : null}

              {status === 'RECEIVED' ? (
                <View style={styles.actionsRow}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isBusy}
                    onPress={() =>
                      void respondToRequest(connection, 'ACCEPT', rowKey)
                    }
                    style={({ pressed }) => [
                      styles.acceptButton,
                      { backgroundColor: colors.primary },
                      pressed && styles.pressed,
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
                          styles.acceptText,
                          { color: colors.primaryForeground },
                        ]}
                      >
                        {isEs ? 'Aprobar' : 'Approve'}
                      </Text>
                    )}
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    disabled={isBusy}
                    onPress={() =>
                      void respondToRequest(connection, 'REJECT', rowKey)
                    }
                    style={({ pressed }) => [
                      styles.rejectButton,
                      { borderColor: colors.border },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.rejectText,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      {isEs ? 'Rechazar' : 'Reject'}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {status === 'PENDING' ? (
                <Text
                  style={[styles.helperNote, { color: colors.mutedForeground }]}
                >
                  {isEs
                    ? 'Esperando respuesta para habilitar el chat.'
                    : 'Waiting for response to unlock chat.'}
                </Text>
              ) : null}
            </View>

            {status === 'ACTIVE' && connection.matchId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('unmatch')}
                disabled={isBusy}
                onPress={() =>
                  Alert.alert(t('unmatchTitle'), t('unmatchConfirmation'), [
                    { text: t('cancel'), style: 'cancel' },
                    {
                      text: t('unmatch'),
                      style: 'destructive',
                      onPress: () => void removeConnection(connection),
                    },
                  ])
                }
                testID={`unmatch-${rowKey}`}
                style={({ pressed }) => [
                  styles.removeButton,
                  pressed && styles.pressed,
                ]}
              >
                {isBusy ? (
                  <ActivityIndicator
                    size="small"
                    color={colors.mutedForeground}
                  />
                ) : (
                  <Feather
                    name="more-horizontal"
                    size={21}
                    color={colors.mutedForeground}
                  />
                )}
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 14 },
  controls: { gap: 10 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  filtersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 8,
  },
  statusChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  loading: { gap: 12 },
  skeletonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    borderWidth: 1,
    borderRadius: 19,
    padding: 12,
    minHeight: 106,
  },
  skeletonAvatar: { width: 72, height: 82, borderRadius: 15 },
  skeletonCopy: { flex: 1, gap: 11 },
  skeletonLine: { height: 12, borderRadius: 7 },
  empty: { flex: 1, minHeight: 280 },
  emptyFiltered: { alignItems: 'center', gap: 12, paddingVertical: 16 },
  resetButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  resetButtonText: { fontSize: 13, fontWeight: '700' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    borderWidth: 1,
    borderRadius: 19,
    padding: 12,
  },
  photo: { width: 72, height: 82, borderRadius: 15 },
  photoFallback: {
    width: 72,
    height: 82,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, alignItems: 'flex-start', gap: 5 },
  name: { fontSize: 17, fontWeight: '700', fontFamily: 'Georgia' },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  modeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  modeBadgeText: { fontSize: 11, fontWeight: '700' },
  city: { fontSize: 12 },
  helperNote: { fontSize: 11, marginTop: 2 },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 5,
  },
  acceptButton: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
  },
  acceptText: { fontSize: 12, fontWeight: '700' },
  rejectButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  rejectText: { fontSize: 12, fontWeight: '700' },
  messageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 5,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 13,
  },
  messageText: { fontSize: 11, fontWeight: '700' },
  removeButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
});