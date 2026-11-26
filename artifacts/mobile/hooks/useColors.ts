import colors from '@/constants/colors';
import { useThemeMode } from '@/contexts/ThemeContext';

/** Returns the design tokens for the saved app theme. */
export function useColors() {
  const { mode } = useThemeMode();
  const palette = mode === 'dark' ? colors.dark : colors.light;
  return { ...palette, radius: colors.radius };
}
