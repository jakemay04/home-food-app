import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { normalizeScannedBarcode } from '../../../shared/prices/barcode';
import { colors, phoneWidth, radius, space, type } from '../theme';
import { BarcodeScannerView } from './BarcodeScannerView';
import { IconButton, OutlineButton } from './ui';

export function BarcodeScannerModal({
  onClose,
  onScanned,
}: {
  onClose: () => void;
  onScanned: (barcode: string) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraReady, setCameraReady] = useState<boolean | null>(null);
  const asked = useRef(false);
  const locked = useRef(false);

  useEffect(() => {
    if (!permission || permission.granted || asked.current || permission.canAskAgain === false) return;
    asked.current = true;
    void requestPermission();
  }, [permission, requestPermission]);

  useEffect(() => {
    if (!permission?.granted) return;
    let cancelled = false;
    CameraView.isAvailableAsync()
      .then((available) => {
        if (!cancelled) setCameraReady(available);
      })
      .catch(() => {
        if (!cancelled) setCameraReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, [permission?.granted]);

  function handleScan(data: string, format?: string) {
    if (locked.current) return;
    const digits = normalizeScannedBarcode(data, format);
    if (!digits) return;
    locked.current = true;
    onScanned(digits);
    onClose();
  }

  const waitingForCamera = permission?.granted && cameraReady === null;
  const showCamera = permission?.granted && cameraReady === true;

  return (
    <Modal animationType="slide" onRequestClose={onClose} visible>
      <View style={styles.screen}>
        <View style={styles.column}>
        <View style={styles.header}>
          <IconButton accessibilityLabel="Back" name="arrow_back" onPress={onClose} tone="primary" />
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>Scan barcode</Text>
            <Text style={styles.headerSub}>Live UPC lookup</Text>
          </View>
        </View>
        <View style={styles.body}>
          {!permission || waitingForCamera ? <ActivityIndicator color={colors.primary} size="large" /> : null}
          {permission && !permission.granted ? (
            <View style={styles.panel}>
              <Text style={styles.title}>Camera access is off</Text>
              <Text style={styles.copy}>Allow the camera to scan a food barcode, or go back and type the number.</Text>
              {permission.canAskAgain ? (
                <Pressable accessibilityRole="button" onPress={() => void requestPermission()} style={styles.primary}>
                  <Text style={styles.primaryLabel}>Allow camera</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {permission?.granted && cameraReady === false ? (
            <View style={styles.panel}>
              <Text style={styles.title}>No camera on this device</Text>
              <Text style={styles.copy}>Type the barcode instead. The lookup is the same.</Text>
            </View>
          ) : null}
          {showCamera ? (
            <View style={styles.cameraWrap}>
              <View style={styles.preview}>
                <BarcodeScannerView onScanned={handleScan} />
                <View pointerEvents="none" style={styles.frame} />
                <View pointerEvents="none" style={styles.badgeRow}>
                  <Text style={styles.modeBadge}>UPC / EAN</Text>
                </View>
                <Text pointerEvents="none" style={styles.frameHint}>
                  Align the barcode inside the frame.
                </Text>
              </View>
              <Text style={styles.hint}>Hold the barcode steady until it is sharp</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.footer}>
          <OutlineButton label="Type the barcode instead" onPress={onClose} />
        </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { alignItems: 'center', backgroundColor: colors.surfaceContainer, flex: 1 },
  column: { backgroundColor: colors.surface, flex: 1, maxWidth: phoneWidth, width: '100%' },
  header: {
    alignItems: 'center',
    borderBottomColor: colors.outlineVariant,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: space.md,
    paddingHorizontal: space.page,
    paddingVertical: space.md,
  },
  headerText: { flex: 1 },
  headerTitle: { ...type.headlineMd, color: colors.onSurface },
  headerSub: { ...type.bodySm, color: colors.onSurfaceVariant },
  body: { flex: 1, justifyContent: 'center', padding: space.lg },
  panel: { alignItems: 'center', gap: space.md },
  title: { ...type.titleLg, color: colors.onSurface, textAlign: 'center' },
  copy: { ...type.bodyLg, color: colors.onSurfaceVariant, textAlign: 'center' },
  primary: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.control,
    justifyContent: 'center',
    marginTop: space.sm,
    minHeight: 48,
    paddingHorizontal: 18,
  },
  primaryLabel: { ...type.labelLg, color: colors.onPrimary },
  cameraWrap: { flex: 1, minHeight: 0 },
  preview: {
    backgroundColor: colors.inverseSurface,
    borderColor: colors.outline,
    borderRadius: radius.lg,
    borderWidth: 1,
    flex: 1,
    minHeight: 240,
    overflow: 'hidden',
    position: 'relative',
  },
  badgeRow: { left: space.md, position: 'absolute', top: space.md, zIndex: 3 },
  modeBadge: {
    ...type.labelSm,
    backgroundColor: colors.primaryContainer,
    borderRadius: radius.full,
    color: colors.onPrimaryContainer,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  frame: {
    borderColor: colors.inversePrimary,
    borderRadius: radius.card,
    borderStyle: 'dashed',
    borderWidth: 2,
    height: 112,
    left: '12%',
    position: 'absolute',
    right: '12%',
    top: '38%',
    zIndex: 2,
  },
  frameHint: {
    ...type.bodySm,
    bottom: space.md,
    color: colors.inverseOnSurface,
    left: space.md,
    position: 'absolute',
    right: space.md,
    textAlign: 'center',
    zIndex: 2,
  },
  hint: { ...type.bodySm, color: colors.onSurface, marginTop: space.md, textAlign: 'center' },
  footer: { paddingBottom: space.lg, paddingHorizontal: space.page, paddingTop: space.sm },
});
