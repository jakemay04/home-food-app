import { StyleSheet } from 'react-native';
import { CameraView, type BarcodeType } from 'expo-camera';

// Code 128 and Code 39 are not the UPC printed under a food barcode.
const FOOD_BARCODES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];

export function BarcodeScannerView({ onScanned }: { onScanned: (data: string, format?: string) => void }) {
  return (
    <CameraView
      barcodeScannerSettings={{ barcodeTypes: FOOD_BARCODES }}
      facing="back"
      onBarcodeScanned={({ data, type }) => onScanned(data, type)}
      style={styles.camera}
    />
  );
}

const styles = StyleSheet.create({
  camera: { flex: 1 },
});
