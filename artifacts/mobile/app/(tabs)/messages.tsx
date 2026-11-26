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
import {
  useGetConversations,
  type Conversation,
} from '@workspace/api-client-react';
import { AppScreen, EmptyState, Notice, PageTitle } from '@/components/ui';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

export default function MessagesScreen() {
  const colors = useColors();
  const { t, locale } = useLocale();
  const conversations = useGetConversations({
    query: { staleTime: 20_000 },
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
          {[0, 1, 2, 3].map((item) => (
            <View key={item} style={[styles.skeletonRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.skeletonAvatar, { backgroundColor: colors.secondary }]} />
              <View style={styles.skeletonCopy}>
                <View style={[styles.skeletonLine, { width: '67%', backgroundColor: colors.muted }]} />
                <View style={[styles.skeletonLine, { width: '91%', backgroundColor: colors.muted }]} />
              </View>
            </View>
          ))}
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

      {conversations.data?.map((conversation: Conversation) => (
        <Pressable
          key={conversation.id}
          accessibilityRole="button"
          accessibilityLabel={`${t('openConversation')} ${conversation.otherProfile.displayName}`}
          onPress={() =>
            router.push({
              pathname: '/conversation/[conversationId]',
              params: {
                conversationId: conversation.id,
                matchId: conversation.matchId,
                name: conversation.otherProfile.displayName,
                otherProfileId: conversation.otherProfile.id,
              },
            })
          }
          testID={`conversation-${conversation.id}`}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: colors.card, borderColor: colors.border },
            pressed && styles.pressed,
          ]}
        >
          {conversation.otherProfile.photoUrl ? (
            <Image
              source={{ uri: conversation.otherProfile.photoUrl }}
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
                {conversation.otherProfile.displayName}
                {conversation.otherProfile.age !== null
                  ? `, ${conversation.otherProfile.age}`
                  : ''}
              </Text>
              <Text style={[styles.date, { color: colors.mutedForeground }]}>
                {relativeDate(conversation.lastMessageAt)}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={[styles.preview, { color: colors.mutedForeground }]}
            >
              {conversation.lastMessage ?? t('chatEmpty')}
            </Text>
          </View>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </Pressable>
      ))}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 12 },
  loading: { gap: 11 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, padding: 12, minHeight: 80 },
  skeletonAvatar: { width: 56, height: 56, borderRadius: 19 },
  skeletonCopy: { flex: 1, gap: 10 },
  skeletonLine: { height: 12, borderRadius: 7 },
  empty: { flex: 1, minHeight: 280 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 18,
    padding: 12,
  },
  photo: { width: 56, height: 56, borderRadius: 19 },
  photoFallback: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, gap: 6 },
  rowHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 16, fontWeight: '700', flex: 1, fontFamily: 'Georgia' },
  date: { fontSize: 10 },
  preview: { fontSize: 12 },
  pressed: { opacity: 0.75 },
});
