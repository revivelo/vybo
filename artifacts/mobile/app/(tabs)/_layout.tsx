import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { Feather } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { Redirect, Tabs } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';

function NativeTabLayout() {
  const { locale, t } = useLocale();
  const plansLabel = locale === 'es' ? 'Planes' : 'Plans';

  return (
    <NativeTabs>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon
          sf={{ default: 'sparkles', selected: 'sparkles' }}
        />
        <NativeTabs.Trigger.Label>{t('discover')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="plans">
        <NativeTabs.Trigger.Icon
          sf={{ default: 'calendar', selected: 'calendar.fill' }}
        />
        <NativeTabs.Trigger.Label>{plansLabel}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="connections">
        <NativeTabs.Trigger.Icon
          sf={{ default: 'heart', selected: 'heart.fill' }}
        />
        <NativeTabs.Trigger.Label>{t('connections')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="messages">
        <NativeTabs.Trigger.Icon
          sf={{
            default: 'bubble.left.and.bubble.right',
            selected: 'bubble.left.and.bubble.right.fill',
          }}
        />
        <NativeTabs.Trigger.Label>{t('messages')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Icon
          sf={{
            default: 'person.crop.circle',
            selected: 'person.crop.circle.fill',
          }}
        />
        <NativeTabs.Trigger.Label>{t('profile')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="safety">
        <NativeTabs.Trigger.Icon
          sf={{ default: 'shield', selected: 'shield.fill' }}
        />
        <NativeTabs.Trigger.Label>{t('safety')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

function ClassicTabLayout() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isIOS = Platform.OS === 'ios';
  const isWeb = Platform.OS === 'web';
  const { locale, t } = useLocale();
  const plansLabel = locale === 'es' ? 'Planes' : 'Plans';

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.success,
        tabBarInactiveTintColor: colors.navigationText,
        headerShown: false,
        tabBarStyle: {
          position: 'absolute',
          backgroundColor: isIOS ? 'transparent' : colors.navigation,
          borderTopWidth: isWeb ? 1 : 0,
          borderTopColor: colors.border,
          elevation: 0,
          paddingBottom: isWeb ? 0 : insets.bottom,
          ...(isWeb ? { height: 84 } : {}),
        },
        tabBarBackground: () =>
          isIOS ? (
            <BlurView
              intensity={100}
              tint="dark"
              style={StyleSheet.absoluteFill}
            />
          ) : isWeb ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors.navigation },
              ]}
            />
          ) : null,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('discover'),
          tabBarIcon: ({ color, focused }) =>
            isIOS ? (
              <SymbolView name="sparkles" tintColor={color} size={24} />
            ) : (
              <Feather
                name="compass"
                size={22}
                color={focused ? colors.success : colors.navigationText}
              />
            ),
        }}
      />
      <Tabs.Screen
        name="plans"
        options={{
          title: plansLabel,
          tabBarIcon: ({ focused }) => (
            <Feather
              name="calendar"
              size={21}
              color={focused ? colors.success : colors.navigationText}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="connections"
        options={{
          title: t('connections'),
          tabBarIcon: ({ focused }) => (
            <Feather
              name="heart"
              size={21}
              color={focused ? colors.success : colors.navigationText}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: t('messages'),
          tabBarIcon: ({ focused }) => (
            <Feather
              name="message-circle"
              size={21}
              color={focused ? colors.success : colors.navigationText}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('profile'),
          tabBarIcon: ({ focused }) => (
            <Feather
              name="user"
              size={21}
              color={focused ? colors.success : colors.navigationText}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="safety"
        options={{
          title: t('safety'),
          tabBarIcon: ({ focused }) => (
            <Feather
              name="shield"
              size={21}
              color={focused ? colors.success : colors.navigationText}
            />
          ),
        }}
      />
    </Tabs>
  );
}

export default function TabLayout() {
  const {
    loading,
    profileLoading,
    session,
    profile,
  } = useAuth();

  if (loading || (session && profileLoading)) return null;
  if (!session) return <Redirect href="/(auth)/welcome" />;
  if (!profile?.onboardingCompleted) {
    return <Redirect href="/(auth)/onboarding" />;
  }
  if (profile.verificationStatus !== 'VERIFIED') {
    return <Redirect href="/(auth)/verification" />;
  }

  if (isLiquidGlassAvailable()) {
    return <NativeTabLayout />;
  }
  return <ClassicTabLayout />;
}