import { Pressable, StyleSheet, Text, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { colors, radius, space, type } from '../theme';
import { Icon } from './Icon';

type Tone = 'primary' | 'error';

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

export function OutlineButton({
  accessibilityLabel,
  disabled,
  icon,
  label,
  onPress,
  style,
  tone = 'primary',
}: {
  accessibilityLabel?: string;
  disabled?: boolean;
  icon?: string;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  tone?: Tone;
}) {
  const color = tone === 'error' ? colors.error : colors.primary;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        ui.outlineButton,
        tone === 'error' && ui.outlineError,
        pressed && ui.pressed,
        disabled && ui.disabled,
        style,
      ]}
    >
      <ViewRow icon={icon} iconColor={color} label={label} labelStyle={[ui.outlineLabel, tone === 'error' && ui.outlineErrorLabel]} />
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
  tone?: Tone;
}) {
  return <OutlineButton disabled={disabled} label={label} onPress={onPress} style={ui.stacked} tone={tone} />;
}

export function DangerButton({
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
      style={({ pressed }) => [ui.dangerButton, pressed && ui.pressed, disabled && ui.disabled, style]}
    >
      <Text style={ui.dangerLabel}>{label}</Text>
    </Pressable>
  );
}

export function BackButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [ui.backButton, pressed && ui.pressed]}
    >
      <Icon color={colors.primary} name="arrow_back" size={20} />
      <Text style={ui.backLabel}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({
  accessibilityLabel,
  disabled,
  name,
  onPress,
  tone = 'neutral',
}: {
  accessibilityLabel: string;
  disabled?: boolean;
  name: string;
  onPress: () => void;
  tone?: 'neutral' | 'danger' | 'primary';
}) {
  const iconColor = tone === 'danger' ? colors.error : tone === 'primary' ? colors.onPrimary : colors.onSurface;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        ui.iconButton,
        tone === 'danger' && ui.iconButtonDanger,
        tone === 'primary' && ui.iconButtonPrimary,
        pressed && ui.pressed,
        disabled && ui.disabled,
      ]}
    >
      <Icon color={iconColor} name={name} size={22} />
    </Pressable>
  );
}

export function LinkButton({
  icon = 'open_in_new',
  label,
  onPress,
  style,
}: {
  icon?: string;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={({ pressed }) => [ui.linkButton, pressed && ui.pressed, style]}>
      <ViewRow icon={icon} iconColor={colors.primary} label={label} labelStyle={ui.linkLabel} />
    </Pressable>
  );
}

function ViewRow({
  icon,
  iconColor,
  label,
  labelStyle,
}: {
  icon?: string;
  iconColor: string;
  label: string;
  labelStyle: StyleProp<TextStyle>;
}) {
  return (
    <>
      {icon ? <Icon color={iconColor} name={icon} size={18} /> : null}
      <Text style={labelStyle}>{label}</Text>
    </>
  );
}

export const inputStyle = {
  backgroundColor: colors.surfaceContainerLow,
  borderColor: colors.outlineVariant,
  borderRadius: radius.control,
  borderWidth: 1,
  color: colors.onSurface,
  fontFamily: type.bodyMd.fontFamily,
  fontSize: 16,
  marginBottom: 12,
  minHeight: 48,
  paddingHorizontal: 12,
  paddingVertical: 10,
} as const;

export const stepperUi = StyleSheet.create({
  stepper: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outline,
    borderRadius: radius.full,
    borderWidth: 1.5,
    flexDirection: 'row',
    gap: 4,
    padding: 4,
  },
  step: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.primary,
    borderRadius: radius.full,
    borderWidth: 1.5,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  stepPlus: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  value: {
    ...type.monoMd,
    color: colors.onSurface,
    minWidth: 36,
    textAlign: 'center',
  },
});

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
    alignSelf: 'stretch',
    color: colors.onPrimary,
    textAlign: 'center',
  },
  secondaryButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outline,
    borderRadius: radius.control,
    borderWidth: 1.5,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  secondaryLabel: {
    ...type.labelLg,
    alignSelf: 'stretch',
    color: colors.primary,
    textAlign: 'center',
  },
  outlineButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.primary,
    borderRadius: radius.control,
    borderWidth: 1.5,
    flexDirection: 'row',
    gap: space.sm,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  outlineError: {
    backgroundColor: colors.errorContainer,
    borderColor: colors.error,
  },
  outlineLabel: {
    ...type.labelLg,
    color: colors.primary,
    flexShrink: 1,
    textAlign: 'center',
  },
  outlineErrorLabel: {
    color: colors.error,
  },
  stacked: { marginTop: space.md },
  dangerButton: {
    alignItems: 'center',
    backgroundColor: colors.error,
    borderRadius: radius.control,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  dangerLabel: {
    ...type.labelLg,
    alignSelf: 'stretch',
    color: colors.onError,
    textAlign: 'center',
  },
  backButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.primary,
    borderRadius: radius.control,
    borderWidth: 1.5,
    flexDirection: 'row',
    gap: space.sm,
    marginBottom: space.md,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  backLabel: {
    ...type.labelLg,
    color: colors.primary,
  },
  iconButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outline,
    borderRadius: radius.control,
    borderWidth: 1.5,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  iconButtonDanger: {
    backgroundColor: colors.errorContainer,
    borderColor: colors.error,
  },
  iconButtonPrimary: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  linkButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.primary,
    borderRadius: radius.control,
    borderWidth: 1.5,
    flexDirection: 'row',
    gap: space.sm,
    justifyContent: 'center',
    marginTop: space.md,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  linkLabel: {
    ...type.labelLg,
    color: colors.primary,
    flexShrink: 1,
    textAlign: 'center',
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
