import { Pressable, StyleSheet, Text, View } from 'react-native';

export function KitchenTabs({
  tab,
  restockCount,
  onChange,
}: {
  tab: 'pantry' | 'carts';
  restockCount: number;
  onChange: (tab: 'pantry' | 'carts') => void;
}) {
  const cartsLabel = restockCount > 0 ? `Carts (${restockCount})` : 'Carts';
  return (
    <View accessibilityLabel="Sections" style={styles.row}>
      <TabButton label="Pantry" onPress={() => onChange('pantry')} selected={tab === 'pantry'} />
      <TabButton
        accessibilityLabel={restockCount > 0 ? `Carts, ${restockCount} to restock` : 'Carts'}
        label={cartsLabel}
        onPress={() => onChange('carts')}
        selected={tab === 'carts'}
      />
    </View>
  );
}

function TabButton({
  label,
  accessibilityLabel,
  selected,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.tab, selected && styles.tabSelected]}
    >
      <Text style={[styles.label, selected && styles.labelSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  tab: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderColor: '#c9d4cb',
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 8,
  },
  tabSelected: { backgroundColor: '#2f6b4f', borderColor: '#2f6b4f' },
  label: { color: '#183b2c', fontSize: 15, fontWeight: '700' },
  labelSelected: { color: '#fff' },
});
