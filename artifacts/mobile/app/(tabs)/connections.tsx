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
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppScreen, EmptyState, Notice, PageTitle } from '@/components/ui';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';
import { requireSupabaseClient } from '@/lib/supabase';

interface ConnectionRow {
  match_id: string;
  conversation_id: string;
  profile_id: string;
  display_name: string;
  age: number | null;
  city: string | null;
  bio: string;
  photo_paths: string[];
  connected_at: string;
}

interface Connection extends ConnectionRow {
  photoUrl: string | null;
}

async function loadConnections(): Promise<Connection[]> {
  const supabase = requireSupabaseClient();
  const { data, error } = await supabase.rpc('get_my_connections');
  if (error) throw error;
  const rows = (data ?? []) as ConnectionRow[];

  return Promise.all(
    rows.map(async (row) => {
      const photoPath = row.photo_paths?.[0];
      if (!photoPath) return { ...row, photoUrl: null };
      const { data: signedPhoto, error: photoError } = await supabase.storage
        .from('profile-media')
        .createSignedUrl(photoPath, 60 * 60);
      if (photoError || !signedPhoto?.signedUrl) {
        throw photoError ?? new Error('PROFILE_PHOTO_UNAVAILABLE');
      }
      return { ...row, photoUrl: signedPhoto.signedUrl };
    }),
  );
}

export default function ConnectionsScreen() {
  const colors = useColors();
  const { t } = useLocale();
  const queryClient = useQueryClient();
  const connections = useQuery({
    queryKey: ['my-connections'],
    queryFn: loadConnections,
    staleTime: 30_000,
  });
  const [pendingId, setPendingId] = React.useState<string | null>(null);

  const removeConnection = async (connection: Connection) => {
    setPendingId(connection.match_id);
    try {
      const supabase = requireSupabaseClient();
      const { error } = await supabase.rpc('end_match', {
        p_match_id: connection.match_id,
      });
      if (error) throw error;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-connections'] }),
        queryClient.invalidateQueries({ queryKey: ['my-conversations'] }),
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

      {connections.data?.map((connection) => (
        <View
          key={connection.match_id}
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {connection.photoUrl ? (
            <Image
              source={{ uri: connection.photoUrl }}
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
              {connection.display_name}
              {connection.age !== null ? `, ${connection.age}` : ''}
            </Text>
            {connection.city ? (
              <Text style={[styles.city, { color: colors.mutedForeground }]}>
                {connection.city}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('openConversation')} ${connection.display_name}`}
              onPress={() =>
                router.push({
                  pathname: '/conversation/[conversationId]',
                  params: {
                    conversationId: connection.conversation_id,
                    name: connection.display_name,
                    otherProfileId: connection.profile_id,
                  },
                })
              }
              testID={`open-conversation-${connection.match_id}`}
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
            disabled={pendingId === connection.match_id}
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
            testID={`unmatch-${connection.match_id}`}
            style={({ pressed }) => [
              styles.removeButton,
              pressed && styles.pressed,
            ]}
          >
            {pendingId === connection.match_id ? (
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
