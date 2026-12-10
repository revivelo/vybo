import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import {
  AppButton,
  AppScreen,
  Field,
  Notice,
  PageTitle,
  SelectableChip,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useColors } from '@/hooks/useColors';
import { getStoredAccessToken } from '@/lib/token-storage';

interface UserPhotoItem {
  id: string;
  userId: string;
  dataUri: string;
  mimeType: string;
  isAvatar: boolean;
  sortOrder: number;
}

interface PhotosApiResponse {
  photos?: UserPhotoItem[];
  error?: string;
}

const FALLBACK_DOMAIN = 'trust-dating-platform--felomanooficial.replit.app';
const distancePresetsKm = [10, 25, 50, 100] as const;

function resolveApiBaseUrl(): string {
  const domain =
    process.env.EXPO_PUBLIC_DOMAIN?.trim() || FALLBACK_DOMAIN;
  if (!domain) return '/api';
  const normalized = domain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return `https://${normalized}/api`;
}

const API_BASE_URL = resolveApiBaseUrl();
const MAX_PHOTOS = 6;

async function parseApiJson(res: Response): Promise<PhotosApiResponse> {
  const rawText = await res.text();
  if (!rawText) return {};
  try {
    return JSON.parse(rawText) as PhotosApiResponse;
  } catch {
    return { error: rawText };
  }
}

export default function ProfileScreen() {
  const colors = useColors();
  const { user, session, profile, refreshProfile, signOut } = useAuth();
  const { locale, setLocale, t } = useLocale();
  const { mode, toggleMode } = useThemeMode();

  const [photos, setPhotos] = useState<UserPhotoItem[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [city, setCity] = useState(profile?.city ?? '');
  const [coords, setCoords] = useState<{
    latitude: number | null;
    longitude: number | null;
  }>({
    latitude: profile?.latitude ?? null,
    longitude: profile?.longitude ?? null,
  });
  const [maxDistanceKm, setMaxDistanceKm] = useState<number>(
    profile?.maxDistanceKm ?? 50,
  );
  const [strictDistance, setStrictDistance] = useState<boolean>(
    Boolean(profile?.strictDistance),
  );
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);

  useEffect(() => {
    setCity(profile?.city ?? '');
    setCoords({
      latitude: profile?.latitude ?? null,
      longitude: profile?.longitude ?? null,
    });
    setMaxDistanceKm(profile?.maxDistanceKm ?? 50);
    setStrictDistance(Boolean(profile?.strictDistance));
  }, [
    profile?.city,
    profile?.latitude,
    profile?.longitude,
    profile?.maxDistanceKm,
    profile?.strictDistance,
  ]);

  const isVerified = profile?.verificationStatus === 'VERIFIED';
  const avatarPhoto = photos.find((p) => p.isAvatar) ?? photos[0] ?? null;
  const sessionAccessToken = session?.accessToken ?? null;

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const token = sessionAccessToken ?? (await getStoredAccessToken());

    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [sessionAccessToken]);

  const loadPhotos = useCallback(async () => {
    if (!user?.id) return;
    setLoadingPhotos(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/profile/photos`, {
        headers,
        credentials: 'omit',
      });
      const data = await parseApiJson(res);
      if (!res.ok) return;
      setPhotos(Array.isArray(data.photos) ? data.photos : []);
    } catch {
      // Evita que un error de red en la carga inicial rompa la pantalla
    } finally {
      setLoadingPhotos(false);
    }
  }, [getAuthHeaders, user?.id]);

  useEffect(() => {
    void loadPhotos();
  }, [loadPhotos]);

  const handleDetectLocation = async () => {
    Keyboard.dismiss();
    setDetectingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          locale === 'es' ? 'Permiso denegado' : 'Permission denied',
          locale === 'es'
            ? 'Permite el acceso a la ubicación o escribe tu ciudad manualmente.'
            : 'Allow location access or enter your city manually.',
        );
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const { latitude, longitude } = position.coords;
      setCoords({ latitude, longitude });

      const [place] = await Location.reverseGeocodeAsync({
        latitude,
        longitude,
      });
      const detectedCity =
        place?.city || place?.subregion || place?.region || '';
      if (detectedCity) {
        setCity(detectedCity);
      }
    } catch {
      Alert.alert(
        locale === 'es' ? 'Error de ubicación' : 'Location error',
        locale === 'es'
          ? 'No se pudo detectar tu ubicación actual.'
          : 'Could not detect your current location.',
      );
    } finally {
      setDetectingLocation(false);
    }
  };

  const handleSaveLocationPreferences = async () => {
    Keyboard.dismiss();
    const trimmedCity = city.trim();
    if (!trimmedCity) {
      Alert.alert(
        locale === 'es' ? 'Ciudad requerida' : 'City required',
        locale === 'es'
          ? 'Indica o detecta tu ciudad antes de guardar.'
          : 'Enter or detect your city before saving.',
      );
      return;
    }

    setSavingLocation(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/profile`, {
        method: 'PATCH',
        headers,
        credentials: 'omit',
        body: JSON.stringify({
          city: trimmedCity,
          showCity: true,
          latitude: coords.latitude,
          longitude: coords.longitude,
          maxDistanceKm,
          strictDistance,
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok) {
        Alert.alert(
          locale === 'es' ? `Error (${res.status})` : `Save error (${res.status})`,
          data?.error ||
            (locale === 'es'
              ? 'No se pudieron guardar los cambios de ubicación.'
              : 'Could not save location settings.'),
        );
        return;
      }

      await refreshProfile();
      Alert.alert(
        locale === 'es' ? 'Guardado' : 'Saved',
        locale === 'es'
          ? 'Tu ciudad y rango de distancia se actualizaron.'
          : 'Your city and distance range were updated.',
      );
    } catch {
      Alert.alert(
        locale === 'es' ? 'Error de conexión' : 'Connection error',
        locale === 'es'
          ? 'No se pudo conectar con el servidor.'
          : 'Could not reach the server.',
      );
    } finally {
      setSavingLocation(false);
    }
  };

  const pickAndUploadPhoto = async (asAvatar: boolean) => {
    if (!isVerified) {
      Alert.alert(
        locale === 'es' ? 'Verificación requerida' : 'Verification required',
        locale === 'es'
          ? 'Primero verifica tu perfil y luego podrás subir o cambiar tus fotos.'
          : 'Verify your profile first before uploading or changing photos.',
      );
      return;
    }

    if (!asAvatar && photos.length >= MAX_PHOTOS) {
      Alert.alert(
        locale === 'es' ? 'Límite alcanzado' : 'Limit reached',
        locale === 'es'
          ? `Puedes tener hasta ${MAX_PHOTOS} fotos en tu perfil.`
          : `You can have up to ${MAX_PHOTOS} photos on your profile.`,
      );
      return;
    }

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        locale === 'es' ? 'Permiso necesario' : 'Permission needed',
        locale === 'es'
          ? 'Permite el acceso a la galería para seleccionar una foto.'
          : 'Allow photo library access to choose an image.',
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: asAvatar ? [1, 1] : [4, 5],
      quality: 0.75,
      base64: true,
    });

    if (result.canceled || !result.assets[0]?.base64) return;

    const asset = result.assets[0];
    const mimeType = asset.mimeType || 'image/jpeg';
    const dataUri = `data:${mimeType};base64,${asset.base64}`;

    setUploading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/profile/photos`, {
        method: 'POST',
        headers,
        credentials: 'omit',
        body: JSON.stringify({
          dataUri,
          mimeType,
          isAvatar: asAvatar,
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok) {
        Alert.alert(
          locale === 'es' ? `Error (${res.status})` : `Upload error (${res.status})`,
          data?.error ||
            (locale === 'es'
              ? 'No se pudo guardar la foto.'
              : 'Could not save photo.'),
        );
        return;
      }
      if (Array.isArray(data.photos)) {
        setPhotos(data.photos);
      } else {
        await loadPhotos();
      }
    } catch {
      Alert.alert(
        locale === 'es' ? 'Error de conexión' : 'Connection error',
        locale === 'es'
          ? 'No se pudo conectar con el servidor.'
          : 'Could not reach the server.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSetAvatar = async (photoId: string) => {
    if (!isVerified) return;
    setUploading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `${API_BASE_URL}/profile/photos/${photoId}/avatar`,
        {
          method: 'PATCH',
          headers,
          credentials: 'omit',
        },
      );
      const data = await parseApiJson(res);
      if (res.ok && Array.isArray(data.photos)) {
        setPhotos(data.photos);
      }
    } catch {
      // Sin error no capturado
    } finally {
      setUploading(false);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    if (!isVerified) return;
    setUploading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/profile/photos/${photoId}`, {
        method: 'DELETE',
        headers,
        credentials: 'omit',
      });
      const data = await parseApiJson(res);
      if (res.ok && Array.isArray(data.photos)) {
        setPhotos(data.photos);
      }
    } catch {
      // Sin error no capturado
    } finally {
      setUploading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace('/(auth)/welcome');
  };

  return (
    <AppScreen scroll tabbed contentStyle={styles.content}>
      <PageTitle title={t('profile')} subtitle={t('profilePrivacy')} />

      <View
        style={[
          styles.profileCard,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Pressable
          onPress={() => void pickAndUploadPhoto(true)}
          style={[styles.avatar, { backgroundColor: colors.secondary }]}
          testID="profile-avatar-button"
        >
          {avatarPhoto ? (
            <Image
              source={{ uri: avatarPhoto.dataUri }}
              style={styles.avatarImage}
            />
          ) : (
            <Feather name="user" size={24} color={colors.primary} />
          )}
          <View
            style={[
              styles.cameraBadge,
              { backgroundColor: colors.primary, borderColor: colors.card },
            ]}
          >
            <Feather name="camera" size={12} color="#FFFFFF" />
          </View>
        </Pressable>

        <View style={styles.profileText}>
          <Text style={[styles.name, { color: colors.foreground }]}>
            {profile?.displayName ?? ''}
          </Text>
          <Text style={[styles.email, { color: colors.mutedForeground }]}>
            {user?.email}
          </Text>
          {profile?.city ? (
            <Text style={[styles.cityBadgeText, { color: colors.primary }]}>
              {profile.city} · {maxDistanceKm} km
            </Text>
          ) : null}
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            {isVerified
              ? locale === 'es'
                ? 'Toca tu foto para cambiarla'
                : 'Tap your photo to change it'
              : locale === 'es'
                ? 'Verifica tu perfil para personalizar fotos'
                : 'Verify your profile to customize photos'}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.settings,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.locationHeader}>
          <Text style={[styles.section, { color: colors.foreground }]}>
            {locale === 'es' ? 'Ubicación y distancia' : 'Location & distance'}
          </Text>
          <Pressable
            onPress={() => void handleDetectLocation()}
            disabled={detectingLocation}
            style={[
              styles.detectBtn,
              { backgroundColor: colors.secondary },
            ]}
            testID="profile-detect-city"
          >
            {detectingLocation ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Feather name="map-pin" size={13} color={colors.primary} />
            )}
            <Text style={[styles.detectBtnText, { color: colors.primary }]}>
              {locale === 'es' ? 'Usar ubicación' : 'Use location'}
            </Text>
          </Pressable>
        </View>

        <Field
          label={locale === 'es' ? 'Ciudad' : 'City'}
          value={city}
          onChangeText={(value) => {
            setCity(value);
            setCoords({ latitude: null, longitude: null });
          }}
          placeholder={
            locale === 'es'
              ? 'Ej. Málaga, Madrid, Buenos Aires'
              : 'e.g. Malaga, Madrid, Buenos Aires'
          }
          maxLength={80}
          autoCapitalize="words"
          testID="profile-city"
        />

        <View style={styles.radiusHeader}>
          <Text style={[styles.subLabel, { color: colors.foreground }]}>
            {locale === 'es' ? 'Radio de búsqueda' : 'Search radius'}
          </Text>
          <Text style={[styles.radiusValue, { color: colors.primary }]}>
            {maxDistanceKm} km
          </Text>
        </View>

        <View style={styles.chips}>
          {distancePresetsKm.map((km) => (
            <SelectableChip
              key={km}
              label={`${km} km`}
              selected={maxDistanceKm === km}
              onPress={() => setMaxDistanceKm(km)}
              testID={`profile-distance-${km}`}
            />
          ))}
        </View>

        <View style={styles.switchRow}>
          <View style={styles.switchTextCol}>
            <Text style={[styles.switchTitle, { color: colors.foreground }]}>
              {locale === 'es'
                ? 'Solo mostrar dentro de este rango'
                : 'Only show within this range'}
            </Text>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>
              {locale === 'es'
                ? 'Si está activo, se ocultan perfiles más lejos de tu radio.'
                : 'When enabled, profiles beyond your radius are hidden.'}
            </Text>
          </View>
          <Switch
            value={strictDistance}
            onValueChange={setStrictDistance}
            trackColor={{
              false: colors.border,
              true: colors.primary,
            }}
            testID="profile-strict-distance"
          />
        </View>

        <AppButton
          label={
            locale === 'es' ? 'Guardar ubicación y rango' : 'Save location & range'
          }
          onPress={() => void handleSaveLocationPreferences()}
          loading={savingLocation}
          testID="profile-save-location"
        />
      </View>

      <Notice
        title={t('realPerson')}
        message={t('verificationNoBadge')}
        tone="warning"
      />

      <View
        style={[
          styles.settings,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.galleryHeader}>
          <Text style={[styles.section, { color: colors.foreground }]}>
            {locale === 'es' ? 'Fotos para las cards' : 'Card photos'}
          </Text>
          {uploading && <ActivityIndicator size="small" color={colors.primary} />}
        </View>

        {!isVerified ? (
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            {locale === 'es'
              ? 'Completa primero la verificación para añadir o gestionar las fotos de tus cards.'
              : 'Complete verification first to add or manage your card photos.'}
          </Text>
        ) : loadingPhotos ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <View style={styles.photoGrid}>
            {photos.map((photo) => (
              <View
                key={photo.id}
                style={[styles.photoTile, { borderColor: colors.border }]}
              >
                <Image
                  source={{ uri: photo.dataUri }}
                  style={styles.photoTileImage}
                />
                {photo.isAvatar && (
                  <View
                    style={[
                      styles.mainBadge,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Text style={styles.mainBadgeText}>
                      {locale === 'es' ? 'Principal' : 'Main'}
                    </Text>
                  </View>
                )}
                <View style={styles.photoActions}>
                  {!photo.isAvatar && (
                    <Pressable
                      onPress={() => void handleSetAvatar(photo.id)}
                      style={[
                        styles.actionChip,
                        { backgroundColor: 'rgba(0,0,0,0.65)' },
                      ]}
                    >
                      <Text style={styles.actionChipText}>
                        {locale === 'es' ? 'Principal' : 'Set main'}
                      </Text>
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() => void handleDeletePhoto(photo.id)}
                    style={[
                      styles.iconChip,
                      { backgroundColor: 'rgba(180,30,30,0.85)' },
                    ]}
                  >
                    <Feather name="trash-2" size={12} color="#FFFFFF" />
                  </Pressable>
                </View>
              </View>
            ))}

            {photos.length < MAX_PHOTOS && (
              <Pressable
                onPress={() => void pickAndUploadPhoto(photos.length === 0)}
                style={[
                  styles.addPhotoTile,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: colors.border,
                  },
                ]}
                testID="profile-add-photo"
              >
                <Feather name="plus" size={24} color={colors.primary} />
                <Text style={[styles.addPhotoText, { color: colors.foreground }]}>
                  {locale === 'es' ? 'Añadir' : 'Add'}
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      <View
        style={[
          styles.settings,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.section, { color: colors.foreground }]}>
          {t('theme')}
        </Text>
        <AppButton
          label={mode === 'dark' ? t('lightMode') : t('darkMode')}
          onPress={toggleMode}
          variant="secondary"
          testID="profile-toggle-theme"
        />
        <Text style={[styles.section, { color: colors.foreground }]}>
          {t('language')}
        </Text>
        <View style={styles.languageRow}>
          <AppButton
            label={t('languageSpanish')}
            onPress={() => setLocale('es')}
            variant={locale === 'es' ? 'primary' : 'secondary'}
            testID="profile-language-es"
          />
          <AppButton
            label={t('languageEnglish')}
            onPress={() => setLocale('en')}
            variant={locale === 'en' ? 'primary' : 'secondary'}
            testID="profile-language-en"
          />
        </View>
      </View>

      <AppButton
        label={t('signOut')}
        onPress={() => void handleSignOut()}
        variant="ghost"
        testID="profile-sign-out"
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 19 },
  profileCard: {
    borderWidth: 1,
    borderRadius: 21,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 22,
  },
  cameraBadge: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileText: { flex: 1, gap: 4 },
  name: { fontSize: 19, fontWeight: '700', fontFamily: 'Georgia' },
  email: { fontSize: 12 },
  cityBadgeText: { fontSize: 12, fontWeight: '700' },
  hint: { fontSize: 12, marginTop: 2 },
  settings: { gap: 13, padding: 16, borderRadius: 20, borderWidth: 1 },
  locationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  detectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  detectBtnText: { fontSize: 12, fontWeight: '700' },
  radiusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  subLabel: { fontSize: 13, fontWeight: '700' },
  radiusValue: { fontSize: 14, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 2,
  },
  switchTextCol: { flex: 1, gap: 2 },
  switchTitle: { fontSize: 13, fontWeight: '700' },
  galleryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  section: { fontSize: 14, fontWeight: '700', marginTop: 3, letterSpacing: 0.2 },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  photoTile: {
    width: '31%',
    aspectRatio: 0.8,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  photoTileImage: {
    width: '100%',
    height: '100%',
  },
  mainBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  mainBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  photoActions: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    right: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  actionChip: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 8,
  },
  actionChipText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '600',
  },
  iconChip: {
    padding: 5,
    borderRadius: 8,
    marginLeft: 'auto',
  },
  addPhotoTile: {
    width: '31%',
    aspectRatio: 0.8,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  addPhotoText: {
    fontSize: 12,
    fontWeight: '600',
  },
  languageRow: { flexDirection: 'row', gap: 10 },
});