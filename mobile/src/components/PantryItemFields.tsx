import { createElement, type ChangeEvent, type CSSProperties } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, radius, type as textType } from '../theme';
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
      <Text style={styles.fieldLabel}>Item name</Text>
      <TextInput
        accessibilityLabel="Food name"
        onChangeText={onNameChange}
        placeholder="Food name"
        placeholderTextColor={colors.outline}
        style={styles.input}
        value={name}
      />
      <View style={styles.row}>
        <TextInput
          accessibilityLabel="Quantity"
          keyboardType="decimal-pad"
          onChangeText={onQuantityChange}
          placeholder="Quantity"
          placeholderTextColor={colors.outline}
          style={[styles.input, styles.quantityInput]}
          value={quantity}
        />
        <TextInput
          accessibilityLabel="Unit"
          onChangeText={onUnitChange}
          placeholder="Unit (e.g. cans)"
          placeholderTextColor={colors.outline}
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
        placeholderTextColor={colors.outline}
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
      placeholderTextColor={colors.outline}
      style={styles.input}
      value={value}
    />
  );
}

const webDateInput: CSSProperties = {
  backgroundColor: colors.surfaceContainerLow,
  borderColor: colors.outlineVariant,
  borderRadius: radius.control,
  borderStyle: 'solid',
  borderWidth: 1,
  boxSizing: 'border-box',
  color: colors.onSurface,
  fontFamily: textType.bodyMd.fontFamily,
  fontSize: 16,
  marginBottom: 12,
  minHeight: 48,
  paddingBottom: 10,
  paddingLeft: 12,
  paddingRight: 12,
  paddingTop: 10,
  width: '100%',
};

const styles = StyleSheet.create({
  input: {
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    color: colors.onSurface,
    fontFamily: textType.bodyMd.fontFamily,
    fontSize: 16,
    marginBottom: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  row: { flexDirection: 'row', gap: 10, width: '100%' },
  quantityInput: { flex: 1, minWidth: 0 },
  unitInput: { flex: 2, minWidth: 0 },
  fieldLabel: { ...textType.labelMd, color: colors.onSurface, marginBottom: 8 },
  fieldHint: { ...textType.bodySm, color: colors.onSurfaceVariant, marginBottom: 8 },
  choiceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  choice: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.full,
    borderWidth: 1,
    flexDirection: 'row',
    flexGrow: 1,
    gap: 8,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: '30%',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  choiceWide: { flexBasis: '100%' },
  choiceSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  radioOuter: {
    alignItems: 'center',
    borderColor: colors.outline,
    borderRadius: 9,
    borderWidth: 2,
    height: 18,
    justifyContent: 'center',
    width: 18,
  },
  radioOuterSelected: { borderColor: colors.onPrimary },
  radioInner: { backgroundColor: colors.onPrimary, borderRadius: 5, height: 10, width: 10 },
  choiceLabel: { ...textType.labelMd, color: colors.onSurface },
  choiceLabelSelected: { color: colors.onPrimary },
});
