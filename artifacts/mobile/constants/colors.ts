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
 * To add dark mode, add a `dark` key with the same token names.
 * The useColors() hook will automatically pick it up.
 */

const colors = {
  light: {
    // Legacy aliases (kept for backward compatibility)
    text: '#22232B',
    tint: '#6758D7',

    // Core surfaces
    background: '#F5F3EF',
    foreground: '#22232B',

    // Cards / elevated surfaces
    card: '#FFFFFF',
    cardForeground: '#22232B',

    // Primary action color (buttons, links, active states)
    primary: '#6758D7',
    primaryForeground: '#FFFFFF',

    // Secondary / less-emphasis interactive surfaces
    secondary: '#EAE7F2',
    secondaryForeground: '#302D3A',

    // Muted / subdued elements (dividers, timestamps, placeholders)
    muted: '#EEECF1',
    mutedForeground: '#777681',

    // Accent highlights (badges, selected items, focus rings)
    accent: '#DCD6FF',
    accentForeground: '#302D3A',

    // Destructive actions (delete, error states)
    destructive: '#C84E61',
    destructiveForeground: '#FFFFFF',

    // Borders and input outlines
    border: '#E2DFE8',
    input: '#E2DFE8',
    success: '#268A67',
    warning: '#A96514',
    overlay: 'rgba(12, 13, 18, 0.52)',
    heroScrim: 'rgba(15, 16, 22, 0.70)',
    welcomeText: '#F6F2EA',
    welcomeMuted: '#D2D0D7',
    welcomeAccent: '#C5B8FF',
    welcomeSwitch: 'rgba(15, 16, 22, 0.58)',
    welcomeSwitchSelected: '#F6F2EA',
    welcomeSwitchText: '#20202A',
    welcomeBorder: 'rgba(255, 255, 255, 0.14)',
  },

  dark: {
    text: '#F7F4EF',
    tint: '#B2A7FF',
    background: '#14151B',
    foreground: '#F7F4EF',
    card: '#1F2029',
    cardForeground: '#F7F4EF',
    primary: '#B2A7FF',
    primaryForeground: '#191822',
    secondary: '#2A2B36',
    secondaryForeground: '#F7F4EF',
    muted: '#282933',
    mutedForeground: '#AAA9B4',
    accent: '#353149',
    accentForeground: '#E0DAFF',
    destructive: '#FF7C8E',
    destructiveForeground: '#251217',
    border: '#363742',
    input: '#393A46',
    success: '#66C99C',
    warning: '#F0B765',
    overlay: 'rgba(0, 0, 0, 0.62)',
    heroScrim: 'rgba(15, 16, 22, 0.70)',
    welcomeText: '#F6F2EA',
    welcomeMuted: '#D2D0D7',
    welcomeAccent: '#C5B8FF',
    welcomeSwitch: 'rgba(15, 16, 22, 0.58)',
    welcomeSwitchSelected: '#F6F2EA',
    welcomeSwitchText: '#20202A',
    welcomeBorder: 'rgba(255, 255, 255, 0.14)',
  },

  // Border radius (in px). Sync from the sibling web artifact's --radius
  // CSS variable. This value applies to cards, buttons, inputs, and modals.
  radius: 18,
};

export default colors;
