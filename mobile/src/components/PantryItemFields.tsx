import { createElement, type ChangeEvent, type CSSProperties } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  EXPIRATION_DAY_CHOICES,
  STORAGE_LOCATIONS,
  expirationChoiceFor,
  isExpirationDayChoice,
  localDatePlusDays,
  normalizeStorageLocation,
} from '../pantryItem';

type Choice = { value: string; label: string; accessibilityLabel?: string; wide?: boolean };

export function PantryItemFields({
  name,
  quantity,
  unit,
  location,
  expiresOn,
  lowStockAt,
  onNameChange,
  onQuantityChange,
  onUnitChange,
  onLocationChange,
  onExpiresOnChange,
  onLowStockAtChange,
}: {
  name: string;
  quantity: string;
  unit: string;
  location: string;
  expiresOn: string;
  lowStockAt: string;
  onNameChange: (value: string) => void;
  onQuantityChange: (value: string) => void;
  onUnitChange: (value: string) => void;
  onLocationChange: (value: string) => void;
  onExpiresOnChange: (value: string) => void;
  onLowStockAtChange: (value: string) => void;
}) {
  const selectedLocation = normalizeStorageLocation(location);
  const knownLocation = STORAGE_LOCATIONS.some((item) => item.value === selectedLocation);
  const storageChoices: Choice[] = STORAGE_LOCATIONS.map((item) => ({
    value: item.value,
    label: item.label,
  }));
  if (selectedLocation && !knownLocation) {
    storageChoices.push({ value: selectedLocation, label: selectedLocation, wide: true });
  }

  const expirationChoice = expirationChoiceFor(expiresOn);
  const expirationChoices: Choice[] = EXPIRATION_DAY_CHOICES.map((days) => ({
    value: String(days),
    label: `${days} days`,
    accessibilityLabel: `${days} days from today`,
  }));

  return (
    <>
      <TextInput
        accessibilityLabel="Food name"
        onChangeText={onNameChange}
        placeholder="Food name"
        placeholderTextColor="#7d857e"
        style={styles.input}
        value={name}
      />
      <View style={styles.row}>
        <TextInput
          accessibilityLabel="Quantity"
          keyboardType="decimal-pad"
          onChangeText={onQuantityChange}
          placeholder="Quantity"
          placeholderTextColor="#7d857e"
          style={[styles.input, styles.quantityInput]}
          value={quantity}
        />
        <TextInput
          accessibilityLabel="Unit"
          onChangeText={onUnitChange}
          placeholder="Unit (e.g. cans)"
          placeholderTextColor="#7d857e"
          style={[styles.input, styles.unitInput]}
          value={unit}
        />
      </View>

      <Text style={styles.fieldLabel}>Low stock at</Text>
      <Text style={styles.fieldHint}>Restock when the quantity is this number or lower. Out of stock is 0. Blank uses 1.</Text>
      <TextInput
        accessibilityLabel="Low stock at"
        keyboardType="decimal-pad"
        onChangeText={onLowStockAtChange}
        placeholder="1"
        placeholderTextColor="#7d857e"
        style={styles.input}
        value={lowStockAt}
      />

      <Text style={styles.fieldLabel}>Storage (optional)</Text>
      <ChoiceButtons
        choices={storageChoices}
        groupLabel="Storage location"
        onSelect={onLocationChange}
        selected={selectedLocation || null}
      />

      <Text style={styles.fieldLabel}>Expiration (optional)</Text>
      <Text style={styles.fieldHint}>Choose 7, 14, or 30 days from today, or set a date.</Text>
      <ChoiceButtons
        choices={expirationChoices}
        groupLabel="Expiration from today"
        onSelect={(value) => {
          const days = Number(value);
          if (!isExpirationDayChoice(days)) return;
          onExpiresOnChange(localDatePlusDays(days));
        }}
        selected={expirationChoice == null ? null : String(expirationChoice)}
      />
      <ExpirationDateField onChangeText={onExpiresOnChange} value={expiresOn} />
    </>
  );
}

function ChoiceButtons({
  choices,
  selected,
  onSelect,
  groupLabel,
}: {
  choices: readonly Choice[];
  selected: string | null;
  onSelect: (value: string) => void;
  groupLabel: string;
}) {
  return (
    <View accessibilityLabel={groupLabel} accessibilityRole="radiogroup" style={styles.choiceRow}>
      {choices.map((choice) => {
        const isSelected = choice.value === selected;
        return (
          <Pressable
            accessibilityLabel={choice.accessibilityLabel ?? choice.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: isSelected, selected: isSelected }}
            aria-checked={isSelected}
            key={choice.value}
            onPress={() => onSelect(choice.value)}
            style={[styles.choice, isSelected && styles.choiceSelected, choice.wide && styles.choiceWide]}
          >
            <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
              {isSelected ? <View style={styles.radioInner} /> : null}
            </View>
            <Text style={[styles.choiceLabel, isSelected && styles.choiceLabelSelected]}>{choice.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function ExpirationDateField({
  value,
  onChangeText,
}: {
  value: string;
  onChangeText: (value: string) => void;
}) {
  if (Platform.OS === 'web') {
    const dateValue = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
    return createElement('input', {
      'aria-label': 'Expiration date',
      onChange: (event: ChangeEvent<HTMLInputElement>) => onChangeText(event.currentTarget.value),
      style: webDateInput,
      type: 'date',
      value: dateValue,
    });
  }

  return (
    <TextInput
      accessibilityLabel="Expiration date"
      autoCapitalize="none"
      autoCorrect={false}
      onChangeText={onChangeText}
      placeholder="YYYY-MM-DD"
      placeholderTextColor="#7d857e"
      style={styles.input}
      value={value}
    />
  );
}

const webDateInput: CSSProperties = {
  backgroundColor: '#fff',
  borderColor: '#e1e6dc',
  borderRadius: 12,
  borderStyle: 'solid',
  borderWidth: 1,
  boxSizing: 'border-box',
  color: '#183b2c',
  fontSize: 16,
  marginBottom: 12,
  minHeight: 48,
  paddingBottom: 13,
  paddingLeft: 14,
  paddingRight: 14,
  paddingTop: 13,
  width: '100%',
};

const styles = StyleSheet.create({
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
  row: { flexDirection: 'row', gap: 10, width: '100%' },
  quantityInput: { flex: 1, minWidth: 0 },
  unitInput: { flex: 2, minWidth: 0 },
  fieldLabel: { color: '#183b2c', fontSize: 13, fontWeight: '700', marginBottom: 8 },
  fieldHint: { color: '#68746c', fontSize: 13, lineHeight: 18, marginBottom: 8, marginTop: -2 },
  choiceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  choice: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderColor: '#c9d4cb',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    flexGrow: 1,
    gap: 8,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: '30%',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  choiceWide: { flexBasis: '100%' },
  choiceSelected: { backgroundColor: '#e7f2eb', borderColor: '#2f6b4f' },
  radioOuter: {
    alignItems: 'center',
    borderColor: '#8aa394',
    borderRadius: 9,
    borderWidth: 2,
    height: 18,
    justifyContent: 'center',
    width: 18,
  },
  radioOuterSelected: { borderColor: '#2f6b4f' },
  radioInner: { backgroundColor: '#2f6b4f', borderRadius: 5, height: 10, width: 10 },
  choiceLabel: { color: '#183b2c', fontSize: 15, fontWeight: '600' },
  choiceLabelSelected: { fontWeight: '700' },
});
