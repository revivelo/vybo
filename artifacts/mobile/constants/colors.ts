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
    text: '#102B3A',
    tint: '#087F83',

    // Core surfaces
    background: '#F3F7F6',
    foreground: '#102B3A',

    // Cards / elevated surfaces
    card: '#FCFEFD',
    cardForeground: '#102B3A',

    // Primary action color (buttons, links, active states)
    primary: '#087F83',
    primaryForeground: '#FFFFFF',

    // Secondary / less-emphasis interactive surfaces
    secondary: '#DCEFED',
    secondaryForeground: '#16434B',

    // Muted / subdued elements (dividers, timestamps, placeholders)
    muted: '#E9F0EF',
    mutedForeground: '#60777C',

    // Accent highlights (badges, selected items, focus rings)
    accent: '#B7E8E1',
    accentForeground: '#16434B',

    // Destructive actions (delete, error states)
    destructive: '#C84E61',
    destructiveForeground: '#FFFFFF',

    // Borders and input outlines
    border: '#D6E3E1',
    input: '#D6E3E1',
    success: '#087F83',
    warning: '#A96514',
    overlay: 'rgba(12, 13, 18, 0.52)',
    heroScrim: 'rgba(5, 29, 42, 0.72)',
    welcomeText: '#F3F8F7',
    welcomeMuted: '#D2E0E2',
    welcomeAccent: '#43D5C4',
    welcomeSwitch: 'rgba(5, 29, 42, 0.58)',
    welcomeSwitchSelected: '#F3F8F7',
    welcomeSwitchText: '#102B3A',
    welcomeBorder: 'rgba(255, 255, 255, 0.14)',
    navigation: '#0B2432',
    navigationText: '#D5E2E2',
  },

  dark: {
    text: '#EAF4F2',
    tint: '#42D1C2',
    background: '#0B2230',
    foreground: '#EAF4F2',
    card: '#123140',
    cardForeground: '#EAF4F2',
    primary: '#36C8B9',
    primaryForeground: '#07252F',
    secondary: '#1A3E4B',
    secondaryForeground: '#DDEDEB',
    muted: '#173541',
    mutedForeground: '#A4BEC2',
    accent: '#24515B',
    accentForeground: '#E1F5F1',
    destructive: '#F07B83',
    destructiveForeground: '#251217',
    border: '#294754',
    input: '#315260',
    success: '#51D6C8',
    warning: '#F0B765',
    overlay: 'rgba(0, 0, 0, 0.62)',
    heroScrim: 'rgba(5, 26, 38, 0.76)',
    welcomeText: '#F3F8F7',
    welcomeMuted: '#C7D9DD',
    welcomeAccent: '#51D6C8',
    welcomeSwitch: 'rgba(5, 26, 38, 0.58)',
    welcomeSwitchSelected: '#F3F8F7',
    welcomeSwitchText: '#102B3A',
    welcomeBorder: 'rgba(255, 255, 255, 0.14)',
    navigation: '#091D2A',
    navigationText: '#C7D9DD',
  },

  // Border radius (in px). Sync from the sibling web artifact's --radius
  // CSS variable. This value applies to cards, buttons, inputs, and modals.
  radius: 18,
};

export default colors;
