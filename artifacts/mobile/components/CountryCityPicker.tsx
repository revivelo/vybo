import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { Feather } from '@expo/vector-icons';
import { Field, SelectableChip } from '@/components/ui';
import { useLocale } from '@/contexts/LocaleContext';
import { useColors } from '@/hooks/useColors';

export interface CountryCityValue {
  country: string;
  city: string;
  latitude?: number | null;
  longitude?: number | null;
}

interface CountryCityPickerProps {
  country?: string | null;
  city?: string | null;
  onChange: (next: CountryCityValue) => void;
  testIDPrefix?: string;
}

const COUNTRY_OPTIONS = [
  { key: 'España', es: 'España', en: 'Spain' },
  { key: 'Argentina', es: 'Argentina', en: 'Argentina' },
  { key: 'México', es: 'México', en: 'Mexico' },
  { key: 'Colombia', es: 'Colombia', en: 'Colombia' },
  { key: 'Chile', es: 'Chile', en: 'Chile' },
  { key: 'Estados Unidos', es: 'Estados Unidos', en: 'United States' },
  { key: 'Reino Unido', es: 'Reino Unido', en: 'United Kingdom' },
  { key: 'Francia', es: 'Francia', en: 'France' },
  { key: 'Italia', es: 'Italia', en: 'Italy' },
  { key: 'Alemania', es: 'Alemania', en: 'Germany' },
  { key: 'Portugal', es: 'Portugal', en: 'Portugal' },
] as const;

const CITIES_BY_COUNTRY: Record<string, readonly string[]> = {
  España: [
    'Málaga',
    'Benalmádena',
    'Marbella',
    'Madrid',
    'Barcelona',
    'Valencia',
    'Sevilla',
    'Bilbao',
    'Granada',
    'Alicante',
  ],
  Argentina: [
    'Buenos Aires',
    'Córdoba',
    'Rosario',
    'Mendoza',
    'Mar del Plata',
    'La Plata',
    'Salta',
  ],
  México: [
    'Ciudad de México',
    'Guadalajara',
    'Monterrey',
    'Puebla',
    'Mérida',
    'Cancún',
  ],
  Colombia: ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena'],
  Chile: ['Santiago', 'Valparaíso', 'Concepción', 'Viña del Mar'],
  'Estados Unidos': [
    'Miami',
    'New York',
    'Los Angeles',
    'Houston',
    'Chicago',
    'San Francisco',
  ],
  'Reino Unido': ['London', 'Manchester', 'Edinburgh', 'Bristol'],
  Francia: ['Paris', 'Lyon', 'Marseille', 'Nice'],
  Italia: ['Rome', 'Milan', 'Florence', 'Naples'],
  Alemania: ['Berlin', 'Munich', 'Hamburg', 'Frankfurt'],
  Portugal: ['Lisbon', 'Porto', 'Faro'],
};

export function splitCityAndCountry(rawValue?: string | null): {
  city: string;
  country: string;
} {
  const safe = String(rawValue ?? '').trim();
  if (!safe) {
    return { city: '', country: 'España' };
  }

  const parts = safe
    .split(',')
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const countryPart = parts[parts.length - 1] ?? 'España';
    const cityPart = parts.slice(0, -1).join(', ');
    return {
      city: cityPart,
      country: countryPart || 'España',
    };
  }

  return {
    city: safe,
    country: 'España',
  };
}

export function formatCityWithCountry(
  city?: string | null,
  country?: string | null,
): string {
  const safeCity = String(city ?? '').trim();
  const safeCountry = String(country ?? '').trim();

  if (!safeCity) return '';
  if (!safeCountry) return safeCity;

  const lowerCity = safeCity.toLowerCase();
  const lowerCountry = safeCountry.toLowerCase();
  if (lowerCity.includes(lowerCountry)) {
    return safeCity;
  }

  return `${safeCity}, ${safeCountry}`;
}

export function CountryCityPicker({
  country,
  city,
  onChange,
  testIDPrefix = 'location',
}: CountryCityPickerProps) {
  const colors = useColors();
  const { locale } = useLocale();
  const [detecting, setDetecting] = useState(false);

  const currentCountry = String(country ?? '').trim() || 'España';
  const currentCity = String(city ?? '').trim();

  const suggestedCities = useMemo(() => {
    const matchedKey = Object.keys(CITIES_BY_COUNTRY).find(
      (k) => k.toLowerCase() === currentCountry.toLowerCase(),
    );
    return matchedKey ? CITIES_BY_COUNTRY[matchedKey] : [];
  }, [currentCountry]);

  const handleCountrySelect = (nextCountry: string) => {
    const safeCountry = String(nextCountry ?? '').trim();
    onChange({
      country: safeCountry,
      city: currentCity,
      latitude: null,
      longitude: null,
    });
  };

  const handleCityChange = (nextCity: string) => {
    onChange({
      country: currentCountry,
      city: nextCity,
      latitude: null,
      longitude: null,
    });
  };

  const handleDetectLocation = async () => {
    setDetecting(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          locale === 'es' ? 'Permiso denegado' : 'Permission denied',
          locale === 'es'
            ? 'Permite el acceso a la ubicación o elige país y ciudad manualmente.'
            : 'Allow location access or choose country and city manually.',
        );
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const latitude = position?.coords?.latitude ?? null;
      const longitude = position?.coords?.longitude ?? null;

      let detectedCity = currentCity;
      let detectedCountry = currentCountry;

      if (typeof latitude === 'number' && typeof longitude === 'number') {
        const places = await Location.reverseGeocodeAsync({
          latitude,
          longitude,
        });
        const place = Array.isArray(places) ? places[0] : undefined;
        const placeCity = String(
          place?.city ?? place?.subregion ?? place?.region ?? '',
        ).trim();
        const placeCountry = String(place?.country ?? '').trim();

        if (placeCity) detectedCity = placeCity;
        if (placeCountry) detectedCountry = placeCountry;
      }

      onChange({
        country: detectedCountry || 'España',
        city: detectedCity,
        latitude,
        longitude,
      });
    } catch {
      Alert.alert(
        locale === 'es' ? 'Error de ubicación' : 'Location error',
        locale === 'es'
          ? 'No se pudo detectar tu ubicación actual.'
          : 'Could not detect your current location.',
      );
    } finally {
      setDetecting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          {locale === 'es' ? 'País y ciudad' : 'Country & city'}
        </Text>
        <Pressable
          onPress={() => void handleDetectLocation()}
          disabled={detecting}
          style={[styles.detectButton, { backgroundColor: colors.secondary }]}
          testID={`${testIDPrefix}-detect-location`}
        >
          {detecting ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Feather name="map-pin" size={13} color={colors.primary} />
          )}
          <Text style={[styles.detectText, { color: colors.primary }]}>
            {locale === 'es' ? 'Detectar' : 'Detect'}
          </Text>
        </Pressable>
      </View>

      <Field
        label={locale === 'es' ? 'País' : 'Country'}
        value={currentCountry}
        onChangeText={handleCountrySelect}
        placeholder={locale === 'es' ? 'Ej. España' : 'e.g. Spain'}
        maxLength={60}
        autoCapitalize="words"
        testID={`${testIDPrefix}-country`}
      />

      <View style={styles.chipsRow}>
        {COUNTRY_OPTIONS.map((item) => {
          const label = locale === 'es' ? item.es : item.en;
          const isSelected =
            currentCountry.toLowerCase() === item.key.toLowerCase() ||
            currentCountry.toLowerCase() === label.toLowerCase();
          return (
            <SelectableChip
              key={item.key}
              label={label}
              selected={isSelected}
              onPress={() => handleCountrySelect(label)}
              testID={`${testIDPrefix}-country-${item.key}`}
            />
          );
        })}
      </View>

      <Field
        label={locale === 'es' ? 'Ciudad' : 'City'}
        value={city ?? ''}
        onChangeText={handleCityChange}
        placeholder={
          locale === 'es'
            ? 'Ej. Málaga, Madrid, Buenos Aires'
            : 'e.g. Malaga, Madrid, Buenos Aires'
        }
        maxLength={80}
        autoCapitalize="words"
        testID={`${testIDPrefix}-city`}
      />

      {suggestedCities.length > 0 ? (
        <View style={styles.chipsRow}>
          {suggestedCities.map((cityName) => (
            <SelectableChip
              key={cityName}
              label={cityName}
              selected={currentCity.toLowerCase() === cityName.toLowerCase()}
              onPress={() => handleCityChange(cityName)}
              testID={`${testIDPrefix}-city-${cityName}`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  detectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  detectText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});