import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, radius, space, type } from '../theme';
import { Icon } from './Icon';

export function BarcodeEntry({
  value,
  onChangeText,
  onLookup,
  onScan,
  lookingUp,
}: {
  value: string;
  onChangeText: (value: string) => void;
  onLookup: () => void;
  onScan: () => void;
  lookingUp: boolean;
}) {
  return (
    <View>
      <Pressable
        accessibilityLabel="Scan a barcode with the camera"
        accessibilityRole="button"
        onPress={onScan}
        style={({ pressed }) => [styles.scanButton, pressed && styles.pressed]}
      >
        <Icon color={colors.onPrimary} name="barcode_scanner" size={20} />
        <Text style={styles.scanLabel}>Scan barcode</Text>
      </Pressable>
      <View style={styles.row}>
        <TextInput
          autoCapitalize="none"
          keyboardType="number-pad"
          onChangeText={(text) => onChangeText(text.replace(/\D/g, '').slice(0, 14))}
          onSubmitEditing={onLookup}
          placeholder="Or type a barcode"
          placeholderTextColor={colors.outline}
          returnKeyType="search"
          style={styles.input}
          value={value}
        />
        <Pressable
          accessibilityRole="button"
          disabled={lookingUp}
          onPress={onLookup}
          style={({ pressed }) => [styles.lookupButton, pressed && styles.pressed, lookingUp && styles.disabled]}
        >
          <Text style={styles.lookupLabel}>{lookingUp ? '…' : 'Look up'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scanButton: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.control,
    flexDirection: 'row',
    gap: space.sm,
    justifyContent: 'center',
    marginBottom: space.md,
    minHeight: 48,
  },
  scanLabel: { ...type.labelLg, color: colors.onPrimary },
  row: { flexDirection: 'row', gap: space.sm },
  input: {
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    color: colors.onSurface,
    flex: 1,
    fontFamily: type.monoMd.fontFamily,
    fontSize: 14,
    marginBottom: space.md,
    minHeight: 48,
    minWidth: 0,
    paddingHorizontal: 12,
  },
  lookupButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    height: 48,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  lookupLabel: { ...type.labelMd, color: colors.primary },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.5 },
});
