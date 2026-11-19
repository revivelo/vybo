import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { AppScreen, EmptyState, Notice, PageTitle } from '@/components/ui';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';
import { requireSupabaseClient } from '@/lib/supabase';

interface ConversationRow {
  conversation_id: string;
  match_id: string;
  other_profile_id: string;
  display_name: string;
  age: number | null;
  city: string | null;
  photo_path: string | null;
  last_message: string | null;
  last_message_at: string | null;
}

interface Conversation extends ConversationRow {
  photoUrl: string | null;
}

async function loadConversations(): Promise<Conversation[]> {
  const supabase = requireSupabaseClient();
  const { data, error } = await supabase.rpc('get_my_conversations');
  if (error) throw error;
  const rows = (data ?? []) as ConversationRow[];
  return Promise.all(
    rows.map(async (row) => {
      if (!row.photo_path) return { ...row, photoUrl: null };
      const { data: signedPhoto, error: photoError } = await supabase.storage
        .from('profile-media')
        .createSignedUrl(row.photo_path, 60 * 60);
      if (photoError || !signedPhoto?.signedUrl) {
        throw photoError ?? new Error('PROFILE_PHOTO_UNAVAILABLE');
      }
      return { ...row, photoUrl: signedPhoto.signedUrl };
    }),
  );
}

export default function MessagesScreen() {
  const colors = useColors();
  const { t, locale } = useLocale();
  const conversations = useQuery({
    queryKey: ['my-conversations'],
    queryFn: loadConversations,
    staleTime: 20_000,
  });

  const relativeDate = (value: string | null) => {
    if (!value) return '';
    const date = new Date(value);
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
    }).format(date);
  };

  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <PageTitle title={t('messages')} subtitle={t('emptyMessagesBody')} />

      {conversations.isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : null}

      {conversations.isError ? (
        <Notice
          title={t('unavailableTitle')}
          message={t('authError')}
          tone="danger"
        />
      ) : null}

      {conversations.isSuccess && conversations.data.length === 0 ? (
        <View style={styles.empty}>
          <EmptyState
            icon="message-circle"
            title={t('emptyMessagesTitle')}
            body={t('emptyMessagesBody')}
          />
        </View>
      ) : null}

      {conversations.data?.map((conversation) => (
        <Pressable
          key={conversation.conversation_id}
          accessibilityRole="button"
          accessibilityLabel={`${t('openConversation')} ${conversation.display_name}`}
          onPress={() =>
            router.push({
              pathname: '/conversation/[conversationId]',
              params: {
                conversationId: conversation.conversation_id,
                name: conversation.display_name,
                otherProfileId: conversation.other_profile_id,
              },
            })
          }
          testID={`conversation-${conversation.conversation_id}`}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: colors.card, borderColor: colors.border },
            pressed && styles.pressed,
          ]}
        >
          {conversation.photoUrl ? (
            <Image
              source={{ uri: conversation.photoUrl }}
              style={styles.photo}
              accessibilityLabel={t('publicProfile')}
            />
          ) : (
            <View style={[styles.photoFallback, { backgroundColor: colors.secondary }]}>
              <Feather name="user" size={20} color={colors.primary} />
            </View>
          )}
          <View style={styles.copy}>
            <View style={styles.rowHeader}>
              <Text style={[styles.name, { color: colors.foreground }]}>
                {conversation.display_name}
                {conversation.age !== null ? `, ${conversation.age}` : ''}
              </Text>
              <Text style={[styles.date, { color: colors.mutedForeground }]}>
                {relativeDate(conversation.last_message_at)}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={[styles.preview, { color: colors.mutedForeground }]}
            >
              {conversation.last_message ?? t('chatEmpty')}
            </Text>
          </View>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </Pressable>
      ))}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 20, gap: 14 },
  loading: { minHeight: 280, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, minHeight: 280 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 19,
    padding: 12,
  },
  photo: { width: 54, height: 54, borderRadius: 18 },
  photoFallback: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, gap: 6 },
  rowHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 15, fontWeight: '700', flex: 1 },
  date: { fontSize: 10 },
  preview: { fontSize: 12 },
  pressed: { opacity: 0.75 },
});
