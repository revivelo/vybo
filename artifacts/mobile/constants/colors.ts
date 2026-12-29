/**
 * Semantic design tokens for the mobile app.
 *
 * These tokens mirror the naming conventions used in web artifacts (index.css)
 * so that multi-artifact projects share a cohesive visual identity.
 *
 * Replace the placeholder values below with values that match the project's
 * brand. If a sibling web artifact exists, read its index.css and convert the
 * HSL values to hex so both artifacts use the same palette.
 *
 * Keep matching token names in `light` and `dark`; ThemeContext selects the
 * user's saved mode through useColors().
 */

const colors = {
  light: {
    // Legacy aliases (kept for backward compatibility)
    text: '#0B2330',
    tint: '#239F94',

    // Core surfaces
    background: '#F1F5F9',
    foreground: '#0B2330',

    // Cards / elevated surfaces
    card: '#FFFFFF',
    cardForeground: '#0B2330',

    // Primary action color (buttons, links, active states)
    primary: '#239F94',
    primaryForeground: '#FFFFFF',

    // Secondary / less-emphasis interactive surfaces
    secondary: '#E2ECEF',
    secondaryForeground: '#0B2330',

    // Muted / subdued elements (dividers, timestamps, placeholders)
    muted: '#E6EFF2',
    mutedForeground: '#4E6B7A',

    // Accent highlights (badges, selected items, focus rings)
    accent: '#7655D6',
    accentForeground: '#FFFFFF',

    // Destructive actions (delete, error states)
    destructive: '#FF647C',
    destructiveForeground: '#FFFFFF',

    // Borders and input outlines
    border: '#C8D8DF',
    input: '#C8D8DF',
    success: '#22A86B',
    warning: '#C47A1A',
    overlay: 'rgba(11, 35, 48, 0.52)',
    heroScrim: 'rgba(11, 35, 48, 0.72)',
    welcomeText: '#F1F5F9',
    welcomeMuted: '#A9BBC5',
    welcomeAccent: '#35C6B4',
    welcomeSwitch: 'rgba(11, 35, 48, 0.58)',
    welcomeSwitchSelected: '#F1F5F9',
    welcomeSwitchText: '#0B2330',
    welcomeBorder: 'rgba(255, 255, 255, 0.16)',
    navigation: '#0B2330',
    navigationText: '#F1F5F9',
  },

  dark: {
    // Legacy aliases (kept for backward compatibility)
    text: '#F1F5F9',
    tint: '#35C6B4',

    // Core surfaces
    background: '#0B2330',
    foreground: '#F1F5F9',

    // Cards / elevated surfaces
    card: '#123542',
    cardForeground: '#F1F5F9',

    // Primary action color (buttons, links, active states)
    primary: '#35C6B4',
    primaryForeground: '#0B2330',

    // Secondary / less-emphasis interactive surfaces
    secondary: '#123542',
    secondaryForeground: '#F1F5F9',

    // Muted / subdued elements (dividers, timestamps, placeholders)
    muted: '#123542',
    mutedForeground: '#A9BBC5',

    // Accent highlights (badges, selected items, focus rings)
    accent: '#A78BFA',
    accentForeground: '#0B2330',

    // Destructive actions (delete, error states)
    destructive: '#FF647C',
    destructiveForeground: '#0B2330',

    // Borders and input outlines
    border: '#28505E',
    input: '#28505E',
    success: '#39D98A',
    warning: '#F0B765',
    overlay: 'rgba(11, 35, 48, 0.68)',
    heroScrim: 'rgba(11, 35, 48, 0.78)',
    welcomeText: '#F1F5F9',
    welcomeMuted: '#A9BBC5',
    welcomeAccent: '#35C6B4',
    welcomeSwitch: 'rgba(11, 35, 48, 0.65)',
    welcomeSwitchSelected: '#F1F5F9',
    welcomeSwitchText: '#0B2330',
    welcomeBorder: 'rgba(255, 255, 255, 0.14)',
    navigation: '#0B2330',
    navigationText: '#F1F5F9',
  },

  // Border radius (in px). Sync from the sibling web artifact's --radius
  // CSS variable. This value applies to cards, buttons, inputs, and modals.
  radius: 18,
};

export default colors;