import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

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
        <Text style={styles.scanLabel}>Scan barcode</Text>
      </Pressable>
      <View style={styles.row}>
        <TextInput
          autoCapitalize="none"
          keyboardType="number-pad"
          onChangeText={(text) => onChangeText(text.replace(/\D/g, '').slice(0, 14))}
          onSubmitEditing={onLookup}
          placeholder="Or type a barcode"
          placeholderTextColor="#7d857e"
          returnKeyType="search"
          style={[styles.input, styles.barcodeInput]}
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
    backgroundColor: '#2f6b4f',
    borderRadius: 12,
    justifyContent: 'center',
    marginBottom: 12,
    minHeight: 50,
  },
  scanLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  input: {
    backgroundColor: '#fff',
    borderColor: '#e1e6dc',
    borderRadius: 12,
    borderWidth: 1,
    color: '#183b2c',
    fontSize: 16,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  barcodeInput: { flex: 1, minWidth: 0 },
  lookupButton: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderColor: '#2f6b4f',
    borderRadius: 12,
    borderWidth: 1.5,
    height: 50,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  lookupLabel: { color: '#2f6b4f', fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.6 },
});
