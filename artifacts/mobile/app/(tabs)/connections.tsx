import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  StyleSheet,
  Text,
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

export default function ConnectionsScreen() {
  const colors = useColors();
  const { t } = useLocale();
  const queryClient = useQueryClient();
  const connections = useGetConnections({ query: { staleTime: 30_000 } });
  const removeMutation = useRemoveConnection();
  const [pendingId, setPendingId] = React.useState<string | null>(null);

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

  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <PageTitle title={t('connections')} subtitle={t('emptyConnectionsBody')} />

      {connections.isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : null}

      {connections.isError ? (
        <Notice
          title={t('unavailableTitle')}
          message={t('authError')}
          tone="danger"
        />
      ) : null}

      {connections.isSuccess && connections.data.length === 0 ? (
        <View style={styles.empty}>
          <EmptyState
            icon="heart"
            title={t('emptyConnectionsTitle')}
            body={t('emptyConnectionsBody')}
          />
        </View>
      ) : null}

      {connections.data?.map((connection: Connection) => (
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
            <View style={[styles.photoFallback, { backgroundColor: colors.secondary }]}>
              <Feather name="user" size={21} color={colors.primary} />
            </View>
          )}

          <View style={styles.info}>
            <Text style={[styles.name, { color: colors.foreground }]}>
              {connection.profile.displayName}
              {connection.profile.age !== null ? `, ${connection.profile.age}` : ''}
            </Text>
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
              <Feather name="message-circle" size={15} color={colors.primaryForeground} />
              <Text style={[styles.messageText, { color: colors.primaryForeground }]}>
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
              <Feather name="more-horizontal" size={21} color={colors.mutedForeground} />
            )}
          </Pressable>
        </View>
      ))}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 20, gap: 16 },
  loading: { minHeight: 280, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, minHeight: 280 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    borderWidth: 1,
    borderRadius: 21,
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
  name: { fontSize: 16, fontWeight: '700' },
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
  removeButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
});
