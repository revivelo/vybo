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
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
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

type ModeKey = 'DATING' | 'FRIENDSHIP' | 'PLANS';
type FilterKey = 'ALL' | ModeKey;

type ConnectionTagItem = {
  key: ModeKey;
  label: string;
  bg: string;
  border: string;
  text: string;
};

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
  connection: Connection,
  isEs: boolean,
): ConnectionTagItem[] {
  const raw = connection as Connection & {
    modes?: unknown[] | null;
    intents?: unknown[] | null;
    mode?: unknown;
    intent?: unknown;
    connectionMode?: unknown;
    profile?: Connection['profile'] & {
      modes?: unknown[] | null;
      intents?: unknown[] | null;
      intent?: unknown;
    };
  };

  const candidates: string[] = [];

  const arrays = [
    raw.modes,
    raw.intents,
    raw.profile?.modes,
    raw.profile?.intents,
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
    raw.mode,
    raw.connectionMode,
    raw.intent,
    raw.profile?.intent,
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

export default function ConnectionsScreen() {
  const colors = useColors();
  const { locale, t } = useLocale();
  const isEs = locale === 'es';
  const queryClient = useQueryClient();
  const connections = useGetConnections({ query: { staleTime: 30_000 } });
  const removeMutation = useRemoveConnection();

  const [pendingId, setPendingId] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedFilter, setSelectedFilter] = React.useState<FilterKey>('ALL');

  const removeConnection = async (connection: Connection) => {
    setPendingId(connection.matchId);
    try {
      await removeMutation.mutateAsync({ matchId: connection.matchId });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetConnectionsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetConversationsQueryKey() }),
      ]);
      Alert.alert(t('unmatchSuccess'));
    } catch {
      Alert.alert(t('unavailableTitle'), t('actionFailed'));
    } finally {
      setPendingId(null);
    }
  };

  const enrichedConnections = React.useMemo(() => {
    const items = connections.data ?? [];
    return items.map((connection) => ({
      connection,
      tags: getConnectionTags(connection, isEs),
    }));
  }, [connections.data, isEs]);

  const counts = React.useMemo(() => {
    const tally = {
      ALL: enrichedConnections.length,
      DATING: 0,
      FRIENDSHIP: 0,
      PLANS: 0,
    };
    for (const item of enrichedConnections) {
      for (const tag of item.tags) {
        tally[tag.key] += 1;
      }
    }
    return tally;
  }, [enrichedConnections]);

  const filteredConnections = React.useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return enrichedConnections.filter(({ connection, tags }) => {
      const matchesFilter =
        selectedFilter === 'ALL' ||
        tags.some((tag) => tag.key === selectedFilter);

      if (!matchesFilter) return false;
      if (!normalizedQuery) return true;

      const displayName = (connection.profile.displayName ?? '').toLowerCase();
      return displayName.includes(normalizedQuery);
    });
  }, [enrichedConnections, searchQuery, selectedFilter]);

  const filterOptions: { key: FilterKey; label: string; accent: string }[] = [
    { key: 'ALL', label: isEs ? 'Todos' : 'All', accent: colors.primary },
    { key: 'DATING', label: isEs ? 'Citas' : 'Dating', accent: '#C084FC' },
    {
      key: 'FRIENDSHIP',
      label: isEs ? 'Amistad' : 'Friendship',
      accent: '#34D399',
    },
    { key: 'PLANS', label: isEs ? 'Planes' : 'Plans', accent: '#38BDF8' },
  ];

  const hasConnections = (connections.data?.length ?? 0) > 0;
  const hasActiveCriteria =
    selectedFilter !== 'ALL' || searchQuery.trim().length > 0;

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
            {filterOptions.map((option) => {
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
                      {
                        color: active
                          ? '#09090B'
                          : colors.foreground,
                      },
                    ]}
                  >
                    {option.label} ({counts[option.key]})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {connections.isLoading ? (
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

      {connections.isError ? (
        <Notice
          title={t('unavailableTitle')}
          message={t('authError')}
          tone="danger"
        />
      ) : null}

      {connections.isSuccess && !hasConnections ? (
        <View style={styles.empty}>
          <EmptyState
            icon="heart"
            title={t('emptyConnectionsTitle')}
            body={t('emptyConnectionsBody')}
          />
        </View>
      ) : null}

      {connections.isSuccess &&
      hasConnections &&
      filteredConnections.length === 0 &&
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
                ? 'Prueba con otro nombre o cambia la etiqueta seleccionada.'
                : 'Try another name or clear the selected filter.'
            }
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSearchQuery('');
              setSelectedFilter('ALL');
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

      {filteredConnections.map(({ connection, tags }) => (
        <View
          key={connection.matchId}
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {connection.profile.photoUrl ? (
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
              {connection.profile.displayName}
              {connection.profile.age !== null
                ? `, ${connection.profile.age}`
                : ''}
            </Text>

            <View style={styles.tagsRow}>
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

            {connection.profile.city ? (
              <Text style={[styles.city, { color: colors.mutedForeground }]}>
                {connection.profile.city}
              </Text>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('openConversation')} ${connection.profile.displayName}`}
              onPress={() =>
                router.push({
                  pathname: '/conversation/[conversationId]',
                  params: {
                    conversationId: connection.conversationId,
                    matchId: connection.matchId,
                    name: connection.profile.displayName,
                    otherProfileId: connection.profile.id,
                  },
                })
              }
              testID={`open-conversation-${connection.matchId}`}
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
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('unmatch')}
            disabled={pendingId === connection.matchId}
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
            testID={`unmatch-${connection.matchId}`}
            style={({ pressed }) => [
              styles.removeButton,
              pressed && styles.pressed,
            ]}
          >
            {pendingId === connection.matchId ? (
              <ActivityIndicator size="small" color={colors.mutedForeground} />
            ) : (
              <Feather
                name="more-horizontal"
                size={21}
                color={colors.mutedForeground}
              />
            )}
          </Pressable>
        </View>
      ))}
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
  modeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  modeBadgeText: { fontSize: 11, fontWeight: '700' },
  city: { fontSize: 12 },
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