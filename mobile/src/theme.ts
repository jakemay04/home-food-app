import type { TextStyle } from 'react-native';

/** PantryPulse light palette. Status colors stay reserved for stock and budget state. */
export const colors = {
  accent: '#D97707',
  primary: '#0F5238',
  onPrimary: '#FFFFFF',
  primaryContainer: '#2D6A4F',
  onPrimaryContainer: '#A8E7C5',
  secondary: '#904D00',
  onSecondary: '#FFFFFF',
  secondaryContainer: '#FE932C',
  onSecondaryContainer: '#663500',
  error: '#BA1A1A',
  onError: '#FFFFFF',
  errorContainer: '#FFDAD6',
  onErrorContainer: '#93000A',
  background: '#FCF9F4',
  surface: '#FCF9F4',
  surfaceDim: '#DCDAD5',
  surfaceContainerLowest: '#FFFFFF',
  surfaceContainerLow: '#F6F3EE',
  surfaceContainer: '#F0EDE9',
  surfaceContainerHigh: '#EBE8E3',
  surfaceContainerHighest: '#E5E2DD',
  onSurface: '#1C1C19',
  surfaceVariant: '#DBE5DD',
  onSurfaceVariant: '#404943',
  outline: '#707973',
  outlineVariant: '#BFC9C1',
  inverseSurface: '#31302D',
  inverseOnSurface: '#F3F0EB',
  inversePrimary: '#95D4B3',
  warning: '#B56100',
} as const;

/** Loaded face names from expo-font. Weight lives in the file, not a synthetic fontWeight. */
export const font = {
  display: 'Outfit_600SemiBold',
  displayBold: 'Outfit_700Bold',
  body: 'WorkSans_400Regular',
  bodyMedium: 'WorkSans_500Medium',
  label: 'WorkSans_600SemiBold',
  mono: 'IBMPlexMono_500Medium',
  monoBold: 'IBMPlexMono_600SemiBold',
  icon: 'MaterialSymbols_400Regular',
  iconFilled: 'MaterialSymbols_400Regular_Filled',
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  section: 32,
  page: 16,
} as const;

export const radius = {
  sm: 6,
  control: 10,
  card: 12,
  lg: 16,
  xl: 24,
  full: 9999,
} as const;

/** Phone column. A 390px handset fills it; wider windows keep the same measure. */
export const phoneWidth = 448;

const tabular: TextStyle['fontVariant'] = ['tabular-nums'];

export const type = {
  displayLgMobile: {
    fontFamily: font.displayBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.25,
    fontVariant: tabular,
  },
  headlineMd: {
    fontFamily: font.display,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.1,
  },
  titleLg: {
    fontFamily: font.display,
    fontSize: 18,
    lineHeight: 24,
  },
  titleMd: {
    fontFamily: font.label,
    fontSize: 16,
    lineHeight: 22,
  },
  bodyLg: {
    fontFamily: font.body,
    fontSize: 15,
    lineHeight: 22,
  },
  bodyMd: {
    fontFamily: font.body,
    fontSize: 14,
    lineHeight: 20,
  },
  bodySm: {
    fontFamily: font.bodyMedium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.1,
  },
  labelLg: {
    fontFamily: font.label,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0.1,
  },
  labelMd: {
    fontFamily: font.label,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  labelSm: {
    fontFamily: font.label,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.3,
  },
  monoMd: {
    fontFamily: font.monoBold,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: tabular,
  },
  monoSm: {
    fontFamily: font.mono,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: tabular,
  },
} as const satisfies Record<string, TextStyle>;
