import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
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

type DiscoverFilterMode = 'all' | 'friendship' | 'dating' | 'plans';

const MODE_OPTIONS: Array<{
  key: DiscoverFilterMode;
  es: string;
  en: string;
}> = [
  { key: 'all', es: 'Todo', en: 'All' },
  { key: 'friendship', es: 'Amistad', en: 'Friendship' },
  { key: 'dating', es: 'Citas', en: 'Dating' },
  { key: 'plans', es: 'Planes', en: 'Plans' },
];

export default function DiscoverScreen() {
  const colors = useColors();
  const { t, locale } = useLocale();
  const { configured, user } = useAuth();
  const queryClient = useQueryClient();
  const [selectedMode, setSelectedMode] = useState<DiscoverFilterMode>('all');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [matchedPerson, setMatchedPerson] = useState<DiscoveryProfile | null>(
    null,
  );

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const discoverParams = React.useMemo(
    () => ({
      limit: DISCOVER_LIMIT,
      ...(selectedMode !== 'all' ? { mode: selectedMode } : {}),
    }),
    [selectedMode],
  );

  const discoverQueryKey = React.useMemo(
    () => getGetDiscoverProfilesQueryKey(discoverParams),
    [discoverParams],
  );

  const decisionMutation = useDecideOnProfile();
  const recommendations = useGetDiscoverProfiles(discoverParams, {
    query: {
      enabled: configured && Boolean(user),
      staleTime: 15_000,
    },
  });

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

  const decide = async (person: DiscoveryProfile, interested: boolean) => {
    const profileId = person.id;
    setPendingId(profileId);
    try {
      const effectiveMode = selectedMode === 'all' ? 'friendship' : selectedMode;
      const payload = {
        decision: interested ? ('LIKE' as const) : ('PASS' as const),
        ...(interested ? { intentMode: effectiveMode } : {}),
      } as Parameters<typeof decisionMutation.mutateAsync>[0]['data'];

      const result = await decisionMutation.mutateAsync({
        profileId,
        data: payload,
      });
      if (interested) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
          () => undefined,
        );
        if (result.matched) {
          setMatchedPerson(person);
        } else {
          showToast(
            locale === 'es'
              ? 'Solicitud de conexión enviada — quedará pendiente hasta que responda'
              : 'Connection request sent — it will stay pending until they respond',
          );
        }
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
    if (intention === 'open') {
      return locale === 'es' ? 'Abierto a conocer' : 'Open to meet';
    }
    if (intention === 'plans') {
      return locale === 'es' ? 'Compañía y planes' : 'Plans & company';
    }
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
      {toastMessage ? (
        <View
          style={[
            styles.toast,
            { backgroundColor: colors.card, borderColor: colors.primary },
          ]}
        >
          <Feather name="check-circle" size={16} color={colors.primary} />
          <Text style={[styles.toastText, { color: colors.foreground }]}>
            {toastMessage}
          </Text>
        </View>
      ) : null}

      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={[styles.eyebrow, { color: colors.primary }]} />
          <PageTitle title={t('discover')} subtitle={t('whyRecommended')} />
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

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.modeBar}
      >
        {MODE_OPTIONS.map((option) => {
          const active = selectedMode === option.key;
          return (
            <Pressable
              key={option.key}
              onPress={() => setSelectedMode(option.key)}
              testID={`discover-mode-${option.key}`}
              style={[
                styles.modePill,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.modeText,
                  {
                    color: active
                      ? colors.primaryForeground
                      : colors.foreground,
                  },
                ]}
              >
                {locale === 'es' ? option.es : option.en}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {recommendations.isLoading ? (
        <View
          style={[
            styles.loadingCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View
            style={[styles.skeletonPhoto, { backgroundColor: colors.secondary }]}
          />
          <View style={styles.skeletonBody}>
            <View
              style={[
                styles.skeletonLine,
                styles.skeletonTitle,
                { backgroundColor: colors.muted },
              ]}
            />
            <View
              style={[
                styles.skeletonLine,
                { width: '48%', backgroundColor: colors.muted },
              ]}
            />
            <View
              style={[
                styles.skeletonLine,
                styles.skeletonCopy,
                { backgroundColor: colors.muted },
              ]}
            />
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
            <View
              style={[
                styles.photoFallback,
                { backgroundColor: colors.secondary },
              ]}
            >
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
                  <Text
                    style={[styles.city, { color: colors.mutedForeground }]}
                  >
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
                <Feather
                  name="check-circle"
                  size={13}
                  color={colors.success}
                />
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
                    <Text
                      style={[
                        styles.chipText,
                        { color: colors.secondaryForeground },
                      ]}
                    >
                      {intentionText(intention)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {person.interests.length > 0 ? (
              <Text
                style={[styles.interests, { color: colors.mutedForeground }]}
              >
                {person.interests.slice(0, 4).join(' · ')}
              </Text>
            ) : null}

            <View style={[styles.reason, { borderTopColor: colors.border }]}>
              <Feather name="star" size={15} color={colors.primary} />
              <Text
                style={[styles.reasonText, { color: colors.mutedForeground }]}
              >
                {reasonText(person.recommendationReason)}
              </Text>
            </View>

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('pass')}
                disabled={pendingId === person.id}
                onPress={() => void decide(person, false)}
                testID={`discover-pass-${person.id}`}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.passButton,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.background,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('like')}
                disabled={pendingId === person.id}
                onPress={() => void decide(person, true)}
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
                  <Feather
                    name="user-plus"
                    size={20}
                    color={colors.primaryForeground}
                    style={styles.connectIcon}
                  />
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

      <Modal
        visible={Boolean(matchedPerson)}
        transparent
        animationType="fade"
        onRequestClose={() => setMatchedPerson(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View
              style={[
                styles.modalIconCircle,
                { backgroundColor: colors.secondary },
              ]}
            >
              <Feather name="user-plus" size={24} color={colors.primary} />
            </View>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {locale === 'es' ? '¡Nueva conexión!' : 'New connection!'}
            </Text>
            <Text
              style={[styles.modalBody, { color: colors.mutedForeground }]}
            >
              {locale === 'es'
                ? `Tú y ${matchedPerson?.displayName ?? ''} ahora están conectados.`
                : `You and ${matchedPerson?.displayName ?? ''} are now connected.`}
            </Text>
            <View style={styles.modalActions}>
              <AppButton
                label={
                  locale === 'es' ? 'Ir a Conexiones' : 'Go to Connections'
                }
                onPress={() => {
                  setMatchedPerson(null);
                  router.push('/(tabs)/connections');
                }}
              />
              <AppButton
                label={locale === 'es' ? 'Seguir explorando' : 'Keep exploring'}
                variant="secondary"
                onPress={() => setMatchedPerson(null)}
              />
            </View>
          </View>
        </View>
      </Modal>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 14 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  toastText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heading: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.7,
    marginBottom: 8,
  },
  modeBar: {
    gap: 8,
    paddingVertical: 2,
  },
  modePill: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  modeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  loading: { minHeight: 330, alignItems: 'center', justifyContent: 'center', paddingTop: 16 },
  loadingCard: { borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  skeletonPhoto: { height: 330 },
  skeletonBody: { padding: 18, gap: 12 },
  skeletonLine: { height: 12, borderRadius: 7, width: '72%' },
  skeletonTitle: { width: '56%', height: 19 },
  skeletonCopy: { width: '92%', marginTop: 5 },
  empty: { flex: 1, minHeight: 330, gap: 14 },
  emptyActions: { paddingHorizontal: 16 },
  profileCard: {
    borderWidth: 1,
    borderRadius: 24,
    overflow: 'hidden',
    shadowColor: '#153D48',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 3,
  },
  photo: { width: '100%', height: 390 },
  photoFallback: {
    width: '100%',
    height: 330,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: { padding: 18, gap: 14 },
  nameRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  nameBlock: { flex: 1, gap: 4 },
  name: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontFamily: 'Georgia',
  },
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
  actions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    paddingTop: 2,
  },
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
  connectIcon: { marginLeft: 2 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.96 }] },
  footer: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 24,
    padding: 22,
    alignItems: 'center',
    gap: 12,
  },
  modalIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 21,
    fontWeight: '700',
    fontFamily: 'Georgia',
    textAlign: 'center',
  },
  modalBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  modalActions: {
    width: '100%',
    gap: 10,
    marginTop: 6,
  },
});