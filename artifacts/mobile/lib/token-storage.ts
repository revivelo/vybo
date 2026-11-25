import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { AuthSession } from '@workspace/api-client-react';

const ACCESS_TOKEN_KEY = 'vinculo.auth.access';
const REFRESH_TOKEN_KEY = 'vinculo.auth.refresh';
const ACCESS_TOKEN_EXPIRY_KEY = 'vinculo.auth.access-expiry';

function getValue(key: string) {
  return Platform.OS === 'web'
    ? AsyncStorage.getItem(key)
    : SecureStore.getItemAsync(key);
}

function setValue(key: string, value: string) {
  return Platform.OS === 'web'
    ? AsyncStorage.setItem(key, value)
    : SecureStore.setItemAsync(key, value);
}

function removeValue(key: string) {
  return Platform.OS === 'web'
    ? AsyncStorage.removeItem(key)
    : SecureStore.deleteItemAsync(key);
}

export function getStoredAccessToken() {
  return getValue(ACCESS_TOKEN_KEY);
}

export function getStoredRefreshToken() {
  return getValue(REFRESH_TOKEN_KEY);
}

export function getStoredAccessTokenExpiry() {
  return getValue(ACCESS_TOKEN_EXPIRY_KEY);
}

export async function storeAuthSession(session: AuthSession) {
  await Promise.all([
    setValue(ACCESS_TOKEN_KEY, session.accessToken),
    setValue(REFRESH_TOKEN_KEY, session.refreshToken),
    setValue(ACCESS_TOKEN_EXPIRY_KEY, session.accessTokenExpiresAt),
  ]);
}

export async function clearStoredAuthSession() {
  await Promise.all([
    removeValue(ACCESS_TOKEN_KEY),
    removeValue(REFRESH_TOKEN_KEY),
    removeValue(ACCESS_TOKEN_EXPIRY_KEY),
  ]);
}
