import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppScreen, EmptyState, IconAction, Notice, PageTitle } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';
import { getSupabaseClient, requireSupabaseClient } from '@/lib/supabase';

interface DiscoverRow {
  profile_id: string;
  display_name: string;
  age: number | null;
  city: string | null;
  bio: string;
  relationship_intentions: string[];
  interest_names: string[];
  photo_paths: string[];
  recommendation_reason: string;
}

interface DiscoverCard extends DiscoverRow {
  photoUrl: string;
}

async function loadRecommendations(): Promise<DiscoverCard[]> {
  const supabase = requireSupabaseClient();
  const { data, error } = await supabase.rpc('discover_profiles', {
    p_limit: 12,
  });
  if (error) throw error;

  const rows = (data ?? []) as DiscoverRow[];
  return Promise.all(
    rows.map(async (row) => {
      const firstPhoto = row.photo_paths[0];
      if (!firstPhoto) {
        throw new Error('APPROVED_PROFILE_PHOTO_MISSING');
      }
      const { data: signedPhoto, error: photoError } = await supabase.storage
        .from('profile-media')
        .createSignedUrl(firstPhoto, 60 * 60);
      if (photoError || !signedPhoto?.signedUrl) {
        throw photoError ?? new Error('PROFILE_PHOTO_UNAVAILABLE');
      }
      return { ...row, photoUrl: signedPhoto.signedUrl };
    }),
  );
}

export default function DiscoverScreen() {
  const colors = useColors();
  const { t, locale } = useLocale();
  const { configured } = useAuth();
  const queryClient = useQueryClient();
  const [pendingId, setPendingId] = React.useState<string | null>(null);
  const recommendations = useQuery({
    queryKey: ['discover-recommendations'],
    queryFn: loadRecommendations,
    enabled: configured,
    staleTime: 30_000,
  });

  const decide = async (profileId: string, interested: boolean) => {
    setPendingId(profileId);
    try {
      const supabase = getSupabaseClient();
      if (!supabase) throw new Error('SUPABASE_NOT_CONFIGURED');
      if (interested) {
        const { data: isMatch, error } = await supabase.rpc('express_interest', {
          p_target_id: profileId,
        });
        if (error) throw error;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
          () => undefined,
        );
        if (isMatch) Alert.alert(t('matchTitle'), t('matchBody'));
      } else {
        const { error } = await supabase.rpc('record_pass', {
          p_target_id: profileId,
        });
        if (error) throw error;
        void Haptics.selectionAsync().catch(() => undefined);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['discover-recommendations'] }),
        queryClient.invalidateQueries({ queryKey: ['my-connections'] }),
        queryClient.invalidateQueries({ queryKey: ['my-conversations'] }),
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
    const keys: Record<string, 'intentionRelationship' | 'intentionDating' | 'intentionFriendship' | 'intentionCompanionship'> = {
      relationship: 'intentionRelationship',
      dating: 'intentionDating',
      friendship: 'intentionFriendship',
      companionship: 'intentionCompanionship',
    };
    return keys[intention] ? t(keys[intention]) : intention;
  };

  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            VÍNCULO / 01 · {locale.toUpperCase()}
          </Text>
          <PageTitle
            title={t('discover')}
            subtitle={t('whyRecommended')}
          />
        </View>
        <IconAction
          icon="refresh-cw"
          label={t('retry')}
          onPress={() => void recommendations.refetch()}
          testID="discover-refresh"
        />
      </View>

      {recommendations.isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={colors.primary} />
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
        </View>
      ) : null}

      {recommendations.data?.map((person) => (
        <View
          key={person.profile_id}
          style={[
            styles.profileCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Image
            source={{ uri: person.photoUrl }}
            contentFit="cover"
            transition={220}
            style={styles.photo}
            accessibilityLabel={t('publicProfile')}
          />
          <View style={styles.cardBody}>
            <View style={styles.nameRow}>
              <View style={styles.nameBlock}>
                <Text style={[styles.name, { color: colors.foreground }]}>
                  {person.display_name}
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

            {person.relationship_intentions.length > 0 ? (
              <View style={styles.chips}>
                {person.relationship_intentions.slice(0, 3).map((intention) => (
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

            {person.interest_names.length > 0 ? (
              <Text style={[styles.interests, { color: colors.mutedForeground }]}>
                {person.interest_names.slice(0, 4).join(' · ')}
              </Text>
            ) : null}

            <View style={[styles.reason, { borderTopColor: colors.border }]}>
              <Feather name="star" size={15} color={colors.primary} />
              <Text style={[styles.reasonText, { color: colors.mutedForeground }]}>
                {reasonText(person.recommendation_reason)}
              </Text>
            </View>

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('pass')}
                disabled={pendingId === person.profile_id}
                onPress={() => void decide(person.profile_id, false)}
                testID={`discover-pass-${person.profile_id}`}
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
                disabled={pendingId === person.profile_id}
                onPress={() => void decide(person.profile_id, true)}
                testID={`discover-like-${person.profile_id}`}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.likeButton,
                  { backgroundColor: colors.primary },
                  pressed && styles.pressed,
                ]}
              >
                {pendingId === person.profile_id ? (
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
  content: { paddingTop: 20, gap: 18 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  heading: { flex: 1 },
  eyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 1.5, marginBottom: 8 },
  loading: { minHeight: 330, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, minHeight: 330 },
  profileCard: { borderWidth: 1, borderRadius: 25, overflow: 'hidden' },
  photo: { width: '100%', height: 370 },
  cardBody: { padding: 17, gap: 14 },
  nameRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  nameBlock: { flex: 1, gap: 4 },
  name: { fontSize: 22, fontWeight: '700' },
  city: { fontSize: 13 },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderRadius: 12,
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
    width: 54,
    height: 54,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  passButton: {},
  likeButton: { borderColor: 'transparent' },
  pressed: { opacity: 0.75, transform: [{ scale: 0.96 }] },
  footer: { fontSize: 12, lineHeight: 18, textAlign: 'center', paddingHorizontal: 12 },
});
