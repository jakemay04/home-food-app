import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius, type } from '../theme';

export function PrimaryButton({
  disabled,
  label,
  onPress,
  testID,
  style,
}: {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [ui.primaryButton, pressed && ui.pressed, disabled && ui.disabled, style]}
      testID={testID}
    >
      <Text style={ui.primaryLabel}>{label}</Text>
    </Pressable>
  );
}

export function SecondaryButton({
  disabled,
  label,
  onPress,
  style,
}: {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [ui.secondaryButton, pressed && ui.pressed, disabled && ui.disabled, style]}
    >
      <Text style={ui.secondaryLabel}>{label}</Text>
    </Pressable>
  );
}

export function QuietButton({
  disabled,
  label,
  onPress,
  tone = 'primary',
}: {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'error';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [ui.quiet, pressed && ui.pressed, disabled && ui.disabled]}
    >
      <Text style={tone === 'error' ? ui.quietError : ui.quietLabel}>{label}</Text>
    </Pressable>
  );
}

export const inputStyle = {
  backgroundColor: colors.surfaceContainerLow,
  borderColor: colors.outlineVariant,
  borderRadius: radius.control,
  borderWidth: 1,
  color: colors.onSurface,
  fontFamily: type.bodyMd.fontFamily,
  fontSize: 14,
  marginBottom: 12,
  minHeight: 44,
  paddingHorizontal: 12,
  paddingVertical: 10,
} as const;

export const ui = StyleSheet.create({
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.control,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  primaryLabel: {
    ...type.labelLg,
    color: colors.onPrimary,
    textAlign: 'center',
  },
  secondaryButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  secondaryLabel: {
    ...type.labelMd,
    color: colors.primary,
    textAlign: 'center',
  },
  quiet: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 8,
  },
  quietLabel: {
    ...type.labelLg,
    color: colors.primary,
  },
  quietError: {
    ...type.labelLg,
    color: colors.error,
  },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.5 },
  input: inputStyle,
  card: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    marginBottom: 12,
    padding: 16,
  },
  hint: {
    ...type.bodyMd,
    color: colors.onSurfaceVariant,
    marginBottom: 8,
  },
  error: {
    ...type.bodyMd,
    color: colors.error,
    marginBottom: 8,
  },
  fieldLabel: {
    ...type.labelMd,
    color: colors.onSurface,
    marginBottom: 6,
  },
});
