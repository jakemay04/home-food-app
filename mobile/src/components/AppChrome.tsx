import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, phoneWidth, radius, space, type } from '../theme';
import { Icon } from './Icon';

export type AppTab = 'pantry' | 'shopping' | 'settings';

export function PhoneFrame({ children }: { children: ReactNode }) {
  return (
    <View style={styles.outer}>
      <View style={styles.phone}>{children}</View>
    </View>
  );
}

export function AppHeader({
  subtitle,
  onSync,
  syncing = false,
}: {
  subtitle: string;
  onSync?: () => void;
  syncing?: boolean;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.brand}>
        <View style={styles.mark}>
          <Icon color={colors.onPrimary} name="kitchen" size={22} />
        </View>
        <View style={styles.brandText}>
          <Text style={styles.brandName}>PantryPulse</Text>
          <View style={styles.subtitleRow}>
            <Icon color={colors.primary} name="storefront" size={14} />
            <Text numberOfLines={1} style={styles.subtitle}>
              {subtitle}
            </Text>
          </View>
        </View>
      </View>
      {onSync ? (
        <Pressable
          accessibilityLabel="Sync Kroger prices"
          accessibilityRole="button"
          disabled={syncing}
          onPress={onSync}
          style={({ pressed }) => [styles.sync, pressed && styles.pressed, syncing && styles.disabled]}
        >
          {syncing ? (
            <ActivityIndicator color={colors.onSurface} size="small" />
          ) : (
            <Icon color={colors.onSurface} name="sync" size={22} />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

export function BottomNav({
  tab,
  restockCount,
  onChange,
}: {
  tab: AppTab;
  restockCount: number;
  onChange: (tab: AppTab) => void;
}) {
  return (
    <View accessibilityLabel="Main navigation" style={styles.nav}>
      <NavItem
        icon="kitchen"
        label="Pantry"
        onPress={() => onChange('pantry')}
        selected={tab === 'pantry'}
      />
      <NavItem
        badge={restockCount > 0 ? String(restockCount) : null}
        icon="shopping_cart"
        label="Shopping"
        onPress={() => onChange('shopping')}
        selected={tab === 'shopping'}
        accessibilityLabel={restockCount > 0 ? `Shopping, ${restockCount} to restock` : 'Shopping'}
      />
      <NavItem
        icon="settings"
        label="Settings"
        onPress={() => onChange('settings')}
        selected={tab === 'settings'}
      />
    </View>
  );
}

function NavItem({
  icon,
  label,
  selected,
  badge,
  accessibilityLabel,
  onPress,
}: {
  icon: string;
  label: string;
  selected: boolean;
  badge?: string | null;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const color = selected ? colors.primary : colors.onSurfaceVariant;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={styles.navItem}
    >
      <View>
        <Icon color={color} filled={selected} name={icon} size={24} />
        {badge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeLabel}>{badge}</Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.navLabel, { color }]}>{label}</Text>
    </Pressable>
  );
}

export function AppShell({
  tab,
  restockCount,
  subtitle,
  onChange,
  onSync,
  syncing,
  fab,
  children,
}: {
  tab: AppTab;
  restockCount: number;
  subtitle: string;
  onChange: (tab: AppTab) => void;
  onSync?: () => void;
  syncing?: boolean;
  fab?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={styles.shell}>
      <AppHeader onSync={onSync} subtitle={subtitle} syncing={syncing} />
      <View style={styles.body}>
        {children}
        {fab}
      </View>
      <BottomNav onChange={onChange} restockCount={restockCount} tab={tab} />
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainer,
    flex: 1,
  },
  phone: {
    backgroundColor: colors.surface,
    flex: 1,
    maxWidth: phoneWidth,
    width: '100%',
  },
  shell: { backgroundColor: colors.surface, flex: 1 },
  header: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderBottomColor: colors.outlineVariant,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: space.sm,
    justifyContent: 'space-between',
    paddingHorizontal: space.page,
    paddingVertical: space.md,
  },
  brand: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: space.sm, minWidth: 0 },
  brandText: { flex: 1, minWidth: 0 },
  mark: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.control,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  brandName: { ...type.headlineMd, color: colors.onSurface },
  subtitleRow: { alignItems: 'center', flexDirection: 'row', gap: 4, marginTop: 2 },
  subtitle: { ...type.bodySm, color: colors.onSurfaceVariant, flexShrink: 1 },
  sync: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outline,
    borderRadius: radius.control,
    borderWidth: 1.5,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.6 },
  body: { flex: 1, overflow: 'hidden', position: 'relative' },
  nav: {
    backgroundColor: colors.surfaceContainerLowest,
    borderTopColor: colors.outlineVariant,
    borderTopWidth: 1,
    flexDirection: 'row',
    shadowColor: '#1C1C19',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
  },
  navItem: {
    alignItems: 'center',
    flex: 1,
    gap: 2,
    justifyContent: 'center',
    minHeight: 56,
    paddingVertical: 8,
  },
  navLabel: { ...type.labelMd },
  badge: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: 9999,
    minWidth: 16,
    paddingHorizontal: 4,
    position: 'absolute',
    right: -10,
    top: -4,
  },
  badgeLabel: {
    ...type.labelSm,
    color: colors.onSecondary,
    fontSize: 10,
    lineHeight: 14,
  },
});
