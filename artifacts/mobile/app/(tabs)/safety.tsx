import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { AppScreen, PageTitle } from '@/components/ui';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

const tips = [
  { icon: 'credit-card', titleKey: 'safetyTip1Title', bodyKey: 'safetyTip1Body' },
  { icon: 'map-pin', titleKey: 'safetyTip2Title', bodyKey: 'safetyTip2Body' },
  { icon: 'shield', titleKey: 'safetyTip3Title', bodyKey: 'safetyTip3Body' },
] as const;

export default function SafetyScreen() {
  const colors = useColors();
  const { t } = useLocale();
  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <PageTitle title={t('safetyTitle')} subtitle={t('safetyDescription')} />
      <View style={styles.tips}>
        {tips.map((tip) => (
          <View
            key={tip.titleKey}
            style={[
              styles.tip,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={[styles.tipIcon, { backgroundColor: colors.secondary }]}>
              <Feather name={tip.icon} size={18} color={colors.primary} />
            </View>
            <View style={styles.tipText}>
              <Text style={[styles.tipTitle, { color: colors.foreground }]}>
                {t(tip.titleKey)}
              </Text>
              <Text style={[styles.tipBody, { color: colors.mutedForeground }]}>
                {t(tip.bodyKey)}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
        {t('safetyDisclaimer')}
      </Text>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 20, gap: 18 },
  tips: { gap: 11 },
  tip: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  tipIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipText: { flex: 1, gap: 5 },
  tipTitle: { fontSize: 14, fontWeight: '700' },
  tipBody: { fontSize: 13, lineHeight: 19 },
  disclaimer: { fontSize: 12, lineHeight: 18, marginTop: 2 },
});
