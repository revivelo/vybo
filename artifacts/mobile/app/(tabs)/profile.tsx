import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import {
  CountryCityPicker,
  formatCityWithCountry,
  splitCityAndCountry,
} from '@/components/CountryCityPicker';
import {
  AppButton,
  AppScreen,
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

const FALLBACK_DOMAIN = 'vybo-yyqy.onrender.com';
const distancePresetsKm = [10, 25, 50, 100] as const;

const INTENTION_OPTIONS = [
  { key: 'friendship', es: 'Amistad', en: 'Friendship', icon: 'users' as const },
  { key: 'companionship', es: 'Compañía', en: 'Companionship', icon: 'coffee' as const },
  { key: 'dating', es: 'Citas', en: 'Dating', icon: 'heart' as const },
  { key: 'relationship', es: 'Relación', en: 'Relationship', icon: 'award' as const },
] as const;

const INTEREST_OPTIONS = [
  { key: 'travel', es: 'Viajes', en: 'Travel', icon: 'compass' as const },
  { key: 'food', es: 'Gastronomía', en: 'Food', icon: 'coffee' as const },
  { key: 'sports', es: 'Deporte', en: 'Sports', icon: 'activity' as const },
  { key: 'music', es: 'Música', en: 'Music', icon: 'music' as const },
  { key: 'beach', es: 'Playa', en: 'Beach', icon: 'sun' as const },
  { key: 'movies', es: 'Cine', en: 'Movies', icon: 'film' as const },
  { key: 'padel', es: 'Pádel', en: 'Padel', icon: 'target' as const },
  { key: 'outdoors', es: 'Aire libre', en: 'Outdoors', icon: 'map' as const },
] as const;

function resolveApiBaseUrl(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN?.trim() || FALLBACK_DOMAIN;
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

  const initialLocation = splitCityAndCountry(profile?.city);

  const [photos, setPhotos] = useState<UserPhotoItem[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Ubicación compacta
  const [locationExpanded, setLocationExpanded] = useState(false);
  const [country, setCountry] = useState(initialLocation.country);
  const [city, setCity] = useState(initialLocation.city);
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
  const [savingLocation, setSavingLocation] = useState(false);

  // Datos de perfil (bio, intenciones, intereses)
  const rawProfile = profile as unknown as Record<string, unknown> | null;
  const currentBio = (profile?.bio ?? (rawProfile?.bio as string) ?? '').trim();
  const currentIntentions: string[] = Array.isArray(
    rawProfile?.relationshipIntentions ?? rawProfile?.relationship_intentions,
  )
    ? ((rawProfile?.relationshipIntentions ??
        rawProfile?.relationship_intentions) as string[])
    : [];
  const currentInterests: string[] = Array.isArray(rawProfile?.interests)
    ? (rawProfile?.interests as string[])
    : [];

  // Modal de edición de perfil
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [draftBio, setDraftBio] = useState(currentBio);
  const [draftIntentions, setDraftIntentions] =
    useState<string[]>(currentIntentions);
  const [draftInterests, setDraftInterests] =
    useState<string[]>(currentInterests);
  const [savingProfileDetails, setSavingProfileDetails] = useState(false);

  useEffect(() => {
    const parsed = splitCityAndCountry(profile?.city);
    setCountry(parsed.country);
    setCity(parsed.city);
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

  const openEditModal = () => {
    setDraftBio(currentBio);
    setDraftIntentions(currentIntentions);
    setDraftInterests(currentInterests);
    setEditModalVisible(true);
  };

  const toggleDraftIntention = (key: string) => {
    setDraftIntentions((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const toggleDraftInterest = (key: string) => {
    setDraftInterests((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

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
      // Evita romper la pantalla en la carga inicial
    } finally {
      setLoadingPhotos(false);
    }
  }, [getAuthHeaders, user?.id]);

  useEffect(() => {
    void loadPhotos();
  }, [loadPhotos]);

  const handleSaveLocationPreferences = async () => {
    Keyboard.dismiss();
    const trimmedCity = city.trim();
    const trimmedCountry = country.trim();
    if (!trimmedCountry || !trimmedCity) {
      Alert.alert(
        locale === 'es' ? 'País y ciudad requeridos' : 'Country and city required',
        locale === 'es'
          ? 'Selecciona o detecta tu país y ciudad antes de guardar.'
          : 'Select or detect your country and city before saving.',
      );
      return;
    }

    const formattedCity = formatCityWithCountry(trimmedCity, trimmedCountry);

    setSavingLocation(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/profile`, {
        method: 'PATCH',
        headers,
        credentials: 'omit',
        body: JSON.stringify({
          city: formattedCity,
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
      setLocationExpanded(false);
      Alert.alert(
        locale === 'es' ? 'Guardado' : 'Saved',
        locale === 'es'
          ? 'Tu país, ciudad y rango de distancia se actualizaron.'
          : 'Your country, city, and distance range were updated.',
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

  const handleSaveProfileDetails = async () => {
    Keyboard.dismiss();
    setSavingProfileDetails(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/profile`, {
        method: 'PATCH',
        headers,
        credentials: 'omit',
        body: JSON.stringify({
          bio: draftBio.trim(),
          relationshipIntentions: draftIntentions,
          interests: draftInterests,
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok) {
        Alert.alert(
          locale === 'es' ? `Error (${res.status})` : `Save error (${res.status})`,
          data?.error ||
            (locale === 'es'
              ? 'No se pudo actualizar tu perfil.'
              : 'Could not update your profile.'),
        );
        return;
      }

      await refreshProfile();
      setEditModalVisible(false);
    } catch {
      Alert.alert(
        locale === 'es' ? 'Error de conexión' : 'Connection error',
        locale === 'es'
          ? 'No se pudo conectar con el servidor.'
          : 'Could not reach the server.',
      );
    } finally {
      setSavingProfileDetails(false);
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

      {/* Tarjeta principal de perfil */}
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

      {/* Filtro compacto de País / Ciudad / Radio */}
      <View
        style={[
          styles.compactCard,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Pressable
          onPress={() => setLocationExpanded((prev) => !prev)}
          style={styles.compactRow}
          testID="profile-location-toggle"
        >
          <View
            style={[
              styles.compactIconBox,
              { backgroundColor: colors.secondary },
            ]}
          >
            <Feather name="map-pin" size={16} color={colors.primary} />
          </View>
          <View style={styles.compactTextCol}>
            <Text style={[styles.compactTitle, { color: colors.foreground }]}>
              {profile?.city ||
                (locale === 'es' ? 'Seleccionar ubicación' : 'Select location')}
            </Text>
            <Text
              style={[styles.compactSubtitle, { color: colors.mutedForeground }]}
            >
              {locale === 'es'
                ? `Radio: ${maxDistanceKm} km${strictDistance ? ' · Estricto' : ''}`
                : `Radius: ${maxDistanceKm} km${strictDistance ? ' · Strict' : ''}`}
            </Text>
          </View>
          <View style={styles.compactAction}>
            <Text style={[styles.editLink, { color: colors.primary }]}>
              {locationExpanded
                ? locale === 'es'
                  ? 'Cerrar'
                  : 'Close'
                : locale === 'es'
                  ? 'Filtrar'
                  : 'Filter'}
            </Text>
            <Feather
              name={locationExpanded ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={colors.primary}
            />
          </View>
        </Pressable>

        {locationExpanded && (
          <View
            style={[styles.expandedBody, { borderTopColor: colors.border }]}
          >
            <CountryCityPicker
              country={country}
              city={city}
              onChange={(next) => {
                setCountry(next.country);
                setCity(next.city);
                setCoords({
                  latitude: next.latitude ?? null,
                  longitude: next.longitude ?? null,
                });
              }}
              testIDPrefix="profile"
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
                locale === 'es'
                  ? 'Guardar ubicación y rango'
                  : 'Save location & range'
              }
              onPress={() => void handleSaveLocationPreferences()}
              loading={savingLocation}
              testID="profile-save-location"
            />
          </View>
        )}
      </View>

      {/* Bloque: Mis intenciones, Sobre mí, Mis intereses */}
      <View
        style={[
          styles.settings,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitleLarge, { color: colors.foreground }]}>
            {locale === 'es' ? 'Mis intenciones' : 'My intentions'}
          </Text>
          <Pressable onPress={openEditModal} style={styles.editButton}>
            <Feather name="edit-2" size={14} color={colors.primary} />
            <Text style={[styles.editLink, { color: colors.primary }]}>
              {locale === 'es' ? 'Editar' : 'Edit'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.intentionsRow}>
          {INTENTION_OPTIONS.map((opt) => {
            const active = currentIntentions.includes(opt.key);
            return (
              <Pressable
                key={opt.key}
                onPress={openEditModal}
                style={[
                  styles.intentionCard,
                  {
                    backgroundColor: active
                      ? colors.secondary
                      : 'transparent',
                    borderColor: active ? colors.primary : colors.border,
                    opacity: active ? 1 : 0.55,
                  },
                ]}
              >
                <Feather
                  name={opt.icon}
                  size={20}
                  color={active ? colors.primary : colors.mutedForeground}
                />
                <Text
                  style={[
                    styles.intentionLabel,
                    { color: active ? colors.foreground : colors.mutedForeground },
                  ]}
                  numberOfLines={1}
                >
                  {locale === 'es' ? opt.es : opt.en}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.dividerBlock}>
          <Text style={[styles.sectionTitleLarge, { color: colors.foreground }]}>
            {locale === 'es' ? 'Sobre mí' : 'About me'}
          </Text>
          <Text
            style={[
              styles.bioText,
              {
                color: currentBio ? colors.foreground : colors.mutedForeground,
              },
            ]}
          >
            {currentBio ||
              (locale === 'es'
                ? 'Aún no escribiste tu bio. Toca "Editar" para contar un poco sobre ti.'
                : 'No bio yet. Tap "Edit" to share a bit about yourself.')}
          </Text>
        </View>

        <View style={styles.dividerBlock}>
          <Text style={[styles.sectionTitleLarge, { color: colors.foreground }]}>
            {locale === 'es' ? 'Mis intereses' : 'My interests'}
          </Text>
          {currentInterests.length > 0 ? (
            <View style={styles.chips}>
              {currentInterests.map((interestKey) => {
                const matched = INTEREST_OPTIONS.find(
                  (i) => i.key === interestKey,
                );
                return (
                  <View
                    key={interestKey}
                    style={[
                      styles.interestPill,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Feather
                      name={matched?.icon ?? 'tag'}
                      size={13}
                      color={colors.primary}
                    />
                    <Text
                      style={[
                        styles.interestPillText,
                        { color: colors.foreground },
                      ]}
                    >
                      {matched
                        ? locale === 'es'
                          ? matched.es
                          : matched.en
                        : interestKey}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : (
            <Pressable onPress={openEditModal}>
              <Text style={[styles.hint, { color: colors.primary }]}>
                {locale === 'es'
                  ? '+ Añadir intereses'
                  : '+ Add interests'}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      <Notice
        title={t('realPerson')}
        message={t('verificationNoBadge')}
        tone="warning"
      />

      {/* Galería de fotos */}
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
          {uploading && (
            <ActivityIndicator size="small" color={colors.primary} />
          )}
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
                <Text
                  style={[styles.addPhotoText, { color: colors.foreground }]}
                >
                  {locale === 'es' ? 'Añadir' : 'Add'}
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      {/* Tema e idioma */}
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

      {/* Modal de edición de Intenciones, Bio e Intereses */}
        <Modal
        visible={editModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setEditModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text
                style={[styles.sectionTitleLarge, { color: colors.foreground }]}
              >
                {locale === 'es' ? 'Editar perfil' : 'Edit profile'}
              </Text>
              <Pressable onPress={() => setEditModalVisible(false)}>
                <Feather name="x" size={22} color={colors.mutedForeground} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}
            >
              <Text style={[styles.subLabel, { color: colors.foreground }]}>
                {locale === 'es' ? 'Mis intenciones' : 'My intentions'}
              </Text>
              <View style={styles.chips}>
                {INTENTION_OPTIONS.map((opt) => (
                  <SelectableChip
                    key={opt.key}
                    label={locale === 'es' ? opt.es : opt.en}
                    selected={draftIntentions.includes(opt.key)}
                    onPress={() => toggleDraftIntention(opt.key)}
                  />
                ))}
              </View>

              <Text style={[styles.subLabel, { color: colors.foreground }]}>
                {locale === 'es' ? 'Sobre mí' : 'About me'}
              </Text>
              <TextInput
                value={draftBio}
                onChangeText={setDraftBio}
                multiline
                maxLength={300}
                placeholder={
                  locale === 'es'
                    ? 'Escribe algo sobre ti...'
                    : 'Write something about yourself...'
                }
                placeholderTextColor={colors.mutedForeground}
                style={[
                  styles.bioInput,
                  {
                    color: colors.foreground,
                    backgroundColor: colors.secondary,
                    borderColor: colors.border,
                  },
                ]}
              />

              <Text style={[styles.subLabel, { color: colors.foreground }]}>
                {locale === 'es' ? 'Mis intereses' : 'My interests'}
              </Text>
              <View style={styles.chips}>
                {INTEREST_OPTIONS.map((opt) => (
                  <SelectableChip
                    key={opt.key}
                    label={locale === 'es' ? opt.es : opt.en}
                    selected={draftInterests.includes(opt.key)}
                    onPress={() => toggleDraftInterest(opt.key)}
                  />
                ))}
              </View>
            </ScrollView>

            <AppButton
              label={locale === 'es' ? 'Guardar cambios' : 'Save changes'}
              onPress={() => void handleSaveProfileDetails()}
              loading={savingProfileDetails}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 14, gap: 16, paddingBottom: 108 },
  profileCard: {
    borderWidth: 1,
    borderRadius: 21,
    padding: 16,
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
  profileText: { flex: 1, gap: 3 },
  name: { fontSize: 19, fontWeight: '700', fontFamily: 'Georgia' },
  email: { fontSize: 12 },
  hint: { fontSize: 12, marginTop: 2 },
  compactCard: {
    borderWidth: 1,
    borderRadius: 18,
    overflow: 'hidden',
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  compactIconBox: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactTextCol: { flex: 1, gap: 1 },
  compactTitle: { fontSize: 14, fontWeight: '700' },
  compactSubtitle: { fontSize: 12 },
  compactAction: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  expandedBody: {
    borderTopWidth: 1,
    padding: 14,
    gap: 12,
  },
  settings: { gap: 13, padding: 16, borderRadius: 20, borderWidth: 1 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitleLarge: { fontSize: 16, fontWeight: '700' },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  editLink: { fontSize: 13, fontWeight: '700' },
  intentionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  intentionCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  intentionLabel: { fontSize: 11, fontWeight: '700' },
  dividerBlock: { gap: 8, marginTop: 4 },
  bioText: { fontSize: 14, lineHeight: 20 },
  interestPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  interestPillText: { fontSize: 13, fontWeight: '600' },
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    padding: 18,
    maxHeight: '85%',
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalScrollContent: {
    gap: 12,
    paddingBottom: 8,
  },
  bioInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 84,
    textAlignVertical: 'top',
    fontSize: 14,
  },
});