import { StyleSheet } from 'react-native';
import { CameraView, type BarcodeType } from 'expo-camera';

const FOOD_BARCODES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39'];

export function BarcodeScannerView({ onScanned }: { onScanned: (data: string) => void }) {
  return (
    <CameraView
      barcodeScannerSettings={{ barcodeTypes: FOOD_BARCODES }}
      facing="back"
      onBarcodeScanned={({ data }) => onScanned(data)}
      style={styles.camera}
    />
  );
}

const styles = StyleSheet.create({
  camera: { flex: 1 },
});
