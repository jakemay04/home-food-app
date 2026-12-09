import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';

const FOOD_BARCODES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39'];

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

  function handleScan(data: string) {
    if (locked.current) return;
    const digits = data.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 14) return;
    locked.current = true;
    onScanned(digits);
    onClose();
  }

  const waitingForCamera = permission?.granted && cameraReady === null;
  const showCamera = permission?.granted && cameraReady === true;

  return (
    <Modal animationType="slide" onRequestClose={onClose} visible>
      <View style={styles.screen}>
        {!permission || waitingForCamera ? (
          <ActivityIndicator color="#d7efe3" size="large" />
        ) : null}
        {permission && !permission.granted ? (
          <View style={styles.panel}>
            <Text style={styles.title}>Camera access is off</Text>
            <Text style={styles.copy}>
              Allow the camera to scan a food barcode, or go back and type the number.
            </Text>
            {permission.canAskAgain ? (
              <Pressable onPress={() => void requestPermission()} style={styles.primary}>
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
            <CameraView
              barcodeScannerSettings={{ barcodeTypes: FOOD_BARCODES }}
              facing="back"
              onBarcodeScanned={({ data }) => handleScan(data)}
              style={styles.camera}
            />
            <View pointerEvents="none" style={styles.frame} />
            <Text style={styles.hint}>Point the camera at the barcode</Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
          <Text style={styles.closeLabel}>Type the barcode instead</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: '#10241c',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  panel: { alignItems: 'center', gap: 12 },
  title: { color: '#fff', fontSize: 22, fontWeight: '700', textAlign: 'center' },
  copy: { color: '#d7efe3', fontSize: 16, lineHeight: 22, textAlign: 'center' },
  primary: {
    backgroundColor: '#2f6b4f',
    borderRadius: 12,
    marginTop: 8,
    minHeight: 48,
    paddingHorizontal: 18,
    justifyContent: 'center',
  },
  primaryLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  cameraWrap: { flex: 1, overflow: 'hidden', borderRadius: 18 },
  camera: { flex: 1 },
  frame: {
    borderColor: '#d7efe3',
    borderRadius: 16,
    borderWidth: 3,
    height: 180,
    left: '8%',
    position: 'absolute',
    right: '8%',
    top: '30%',
  },
  hint: { color: '#fff', fontSize: 15, fontWeight: '600', marginTop: 14, textAlign: 'center' },
  close: { alignItems: 'center', paddingVertical: 18 },
  closeLabel: { color: '#d7efe3', fontSize: 16, fontWeight: '700' },
});
