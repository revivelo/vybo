import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetConnectionsQueryKey,
  getGetConversationsQueryKey,
  getGetDiscoverProfilesQueryKey,
  useDecideOnProfile,
  useGetDiscoverProfiles,
  type DiscoveryProfile,
} from '@workspace/api-client-react';
import {
  AppButton,
  AppScreen,
  EmptyState,
  IconAction,
  Notice,
  PageTitle,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

const DISCOVER_LIMIT = 12;

export default function DiscoverScreen() {
  const colors = useColors();
  const { t, locale } = useLocale();
  const { configured, user } = useAuth();
  const queryClient = useQueryClient();
  const [pendingId, setPendingId] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  const discoverQueryKey = React.useMemo(
    () => getGetDiscoverProfilesQueryKey({ limit: DISCOVER_LIMIT }),
    [],
  );

  const decisionMutation = useDecideOnProfile();
  const recommendations = useGetDiscoverProfiles(
    { limit: DISCOVER_LIMIT },
    {
      query: {
        enabled: configured && Boolean(user),
        staleTime: 15_000,
      },
    },
  );

  const refetchRecommendations = recommendations.refetch;

  const handleRefresh = useCallback(async () => {
    if (!configured || !user || refreshing) return;
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: discoverQueryKey });
      await refetchRecommendations({ cancelRefetch: false });
    } finally {
      setRefreshing(false);
    }
  }, [
    configured,
    user,
    refreshing,
    queryClient,
    discoverQueryKey,
    refetchRecommendations,
  ]);

  useFocusEffect(
    useCallback(() => {
      if (!configured || !user) return;
      void queryClient.invalidateQueries({ queryKey: discoverQueryKey });
      void refetchRecommendations({ cancelRefetch: false });
    }, [configured, user, queryClient, discoverQueryKey, refetchRecommendations]),
  );

  const decide = async (profileId: string, interested: boolean) => {
    setPendingId(profileId);
    try {
      const result = await decisionMutation.mutateAsync({
        profileId,
        data: { decision: interested ? 'LIKE' : 'PASS' },
      });
      if (interested) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
          () => undefined,
        );
        if (result.matched) Alert.alert(t('matchTitle'), t('matchBody'));
      } else {
        void Haptics.selectionAsync().catch(() => undefined);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: discoverQueryKey }),
        queryClient.invalidateQueries({ queryKey: getGetConnectionsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetConversationsQueryKey() }),
      ]);
    } catch {
      Alert.alert(t('unavailableTitle'), t('actionFailed'));
    } finally {
      setPendingId(null);
    }
  };

  const reasonText = (reason: string) => {
    if (reason === 'SIMILAR_INTENTIONS') return t('reasonIntentions');
    if (reason === 'SHARED_INTERESTS') return t('reasonInterests');
    return t('reasonPreferences');
  };

  const intentionText = (intention: string) => {
    const keys: Record<
      string,
      | 'intentionRelationship'
      | 'intentionDating'
      | 'intentionFriendship'
      | 'intentionCompanionship'
    > = {
      relationship: 'intentionRelationship',
      dating: 'intentionDating',
      friendship: 'intentionFriendship',
      companionship: 'intentionCompanionship',
    };
    return keys[intention] ? t(keys[intention]) : intention;
  };

  const isBusyRefreshing = refreshing || recommendations.isFetching;

  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            SEVEN / 01 · {locale.toUpperCase()}
          </Text>
          <PageTitle
            title={t('discover')}
            subtitle={t('whyRecommended')}
          />
        </View>
        <View style={styles.headerActions}>
          {isBusyRefreshing ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : null}
          <IconAction
            icon="refresh-cw"
            label={t('retry')}
            disabled={isBusyRefreshing}
            onPress={() => void handleRefresh()}
            testID="discover-refresh"
          />
        </View>
      </View>

      {recommendations.isLoading ? (
        <View style={[styles.loadingCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.skeletonPhoto, { backgroundColor: colors.secondary }]} />
          <View style={styles.skeletonBody}>
            <View style={[styles.skeletonLine, styles.skeletonTitle, { backgroundColor: colors.muted }]} />
            <View style={[styles.skeletonLine, { width: '48%', backgroundColor: colors.muted }]} />
            <View style={[styles.skeletonLine, styles.skeletonCopy, { backgroundColor: colors.muted }]} />
          </View>
        </View>
      ) : null}

      {recommendations.isError ? (
        <Notice
          title={t('unavailableTitle')}
          message={t('authError')}
          tone="danger"
        />
      ) : null}

      {recommendations.isSuccess && recommendations.data.length === 0 ? (
        <View style={styles.empty}>
          <EmptyState
            icon="compass"
            title={t('emptyDiscoverTitle')}
            body={t('emptyDiscoverBody')}
          />
          <View style={styles.emptyActions}>
            <AppButton
              label={
                locale === 'es'
                  ? 'Ajustar distancia y ciudad'
                  : 'Adjust distance & city'
              }
              variant="secondary"
              onPress={() => router.push('/(tabs)/profile')}
              testID="discover-empty-profile"
            />
          </View>
        </View>
      ) : null}

      {recommendations.data?.map((person: DiscoveryProfile) => (
        <View
          key={person.id}
          style={[
            styles.profileCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {person.photoUrl ? (
            <Image
              source={{ uri: person.photoUrl }}
              contentFit="cover"
              transition={220}
              style={styles.photo}
              accessibilityLabel={t('publicProfile')}
            />
          ) : (
            <View style={[styles.photoFallback, { backgroundColor: colors.secondary }]}>
              <Feather name="user" size={48} color={colors.primary} />
            </View>
          )}
          <View style={styles.cardBody}>
            <View style={styles.nameRow}>
              <View style={styles.nameBlock}>
                <Text style={[styles.name, { color: colors.foreground }]}>
                  {person.displayName}
                  {person.age !== null ? `, ${person.age}` : ''}
                </Text>
                {person.city ? (
                  <Text style={[styles.city, { color: colors.mutedForeground }]}>
                    {person.city}
                  </Text>
                ) : null}
              </View>
              <View
                style={[
                  styles.verifiedPill,
                  { backgroundColor: colors.secondary },
                ]}
              >
                <Feather name="check-circle" size={13} color={colors.success} />
                <Text style={[styles.verifiedText, { color: colors.success }]}>
                  {t('realPerson')}
                </Text>
              </View>
            </View>

            {person.bio ? (
              <Text style={[styles.bio, { color: colors.foreground }]}>
                {person.bio}
              </Text>
            ) : null}

            {person.relationshipIntentions.length > 0 ? (
              <View style={styles.chips}>
                {person.relationshipIntentions.slice(0, 3).map((intention) => (
                  <View
                    key={intention}
                    style={[styles.chip, { backgroundColor: colors.secondary }]}
                  >
                    <Text style={[styles.chipText, { color: colors.secondaryForeground }]}>
                      {intentionText(intention)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {person.interests.length > 0 ? (
              <Text style={[styles.interests, { color: colors.mutedForeground }]}>
                {person.interests.slice(0, 4).join(' · ')}
              </Text>
            ) : null}

            <View style={[styles.reason, { borderTopColor: colors.border }]}>
              <Feather name="star" size={15} color={colors.primary} />
              <Text style={[styles.reasonText, { color: colors.mutedForeground }]}>
                {reasonText(person.recommendationReason)}
              </Text>
            </View>

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('pass')}
                disabled={pendingId === person.id}
                onPress={() => void decide(person.id, false)}
                testID={`discover-pass-${person.id}`}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.passButton,
                  { borderColor: colors.border, backgroundColor: colors.background },
                  pressed && styles.pressed,
                ]}
              >
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('like')}
                disabled={pendingId === person.id}
                onPress={() => void decide(person.id, true)}
                testID={`discover-like-${person.id}`}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.likeButton,
                  { backgroundColor: colors.primary },
                  pressed && styles.pressed,
                ]}
              >
                {pendingId === person.id ? (
                  <ActivityIndicator color={colors.primaryForeground} />
                ) : (
                  <Feather name="heart" size={21} color={colors.primaryForeground} />
                )}
              </Pressable>
            </View>
          </View>
        </View>
      ))}

      {recommendations.data && recommendations.data.length > 0 ? (
        <Text style={[styles.footer, { color: colors.mutedForeground }]}>
          {t('discoverBody')}
        </Text>
      ) : null}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 17 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  heading: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 1.7, marginBottom: 8 },
  loading: { minHeight: 330, alignItems: 'center', justifyContent: 'center' },
  loadingCard: { borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  skeletonPhoto: { height: 330 },
  skeletonBody: { padding: 18, gap: 12 },
  skeletonLine: { height: 12, borderRadius: 7, width: '72%' },
  skeletonTitle: { width: '56%', height: 19 },
  skeletonCopy: { width: '92%', marginTop: 5 },
  empty: { flex: 1, minHeight: 330, gap: 14 },
  emptyActions: { paddingHorizontal: 16 },
  profileCard: { borderWidth: 1, borderRadius: 24, overflow: 'hidden', shadowColor: '#153D48', shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  photo: { width: '100%', height: 390 },
  photoFallback: { width: '100%', height: 330, alignItems: 'center', justifyContent: 'center' },
  cardBody: { padding: 18, gap: 14 },
  nameRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  nameBlock: { flex: 1, gap: 4 },
  name: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5, fontFamily: 'Georgia' },
  city: { fontSize: 13 },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderRadius: 13,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  verifiedText: { fontSize: 10, fontWeight: '700' },
  bio: { fontSize: 14, lineHeight: 21 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { borderRadius: 11, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { fontSize: 11, fontWeight: '600' },
  interests: { fontSize: 12, lineHeight: 18 },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 13,
  },
  reasonText: { fontSize: 12, fontWeight: '600' },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: 14, paddingTop: 2 },
  actionButton: {
    width: 58,
    height: 58,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  passButton: {},
  likeButton: { borderColor: 'transparent' },
  pressed: { opacity: 0.75, transform: [{ scale: 0.96 }] },
  footer: { fontSize: 12, lineHeight: 18, textAlign: 'center', paddingHorizontal: 12 },
});