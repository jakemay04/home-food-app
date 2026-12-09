import { createElement, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  applyContinuousFocus,
  firstFoodBarcode,
  openFocusedRearCamera,
  stopStream,
  videoHasDecodableFrame,
  type CameraDevices,
  type CameraStream,
} from '../web/focusCamera';

// Code 128 and Code 39 are not the UPC printed under a food barcode.
const WEB_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

type Detector = {
  detect: (source: CanvasImageSource) => Promise<{ rawValue?: string; format?: string }[]>;
};

function prepareVideo(video: HTMLVideoElement) {
  video.autoplay = true;
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', 'true');
  video.setAttribute('webkit-playsinline', 'true');
}

async function createDetector(): Promise<Detector> {
  const NativeDetector = (globalThis as { BarcodeDetector?: new (options: { formats: string[] }) => Detector })
    .BarcodeDetector;
  if (NativeDetector) {
    try {
      return new NativeDetector({ formats: [...WEB_FORMATS] });
    } catch {
      // The built-in detector rejected a format. The polyfill covers Safari.
    }
  }
  const { BarcodeDetector } = await import('barcode-detector');
  return new BarcodeDetector({ formats: [...WEB_FORMATS] });
}

export function BarcodeScannerView({ onScanned }: { onScanned: (data: string, format?: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onScannedRef = useRef(onScanned);
  const [error, setError] = useState('');

  useEffect(() => {
    onScannedRef.current = onScanned;
  }, [onScanned]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;

    let stopped = false;
    let stream: CameraStream | null = null;
    let timer = 0;
    let focusTimer = 0;

    const shutdown = () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(focusTimer);
      stopStream(stream);
      stream = null;
      if (video.srcObject) video.srcObject = null;
    };

    const scan = (detector: Detector) => {
      if (stopped) return;
      timer = window.setTimeout(async () => {
        if (stopped) return;
        try {
          if (videoHasDecodableFrame(video)) {
            const codes = await detector.detect(video);
            if (stopped) return;
            const digits = firstFoodBarcode(codes);
            if (digits) {
              onScannedRef.current(digits);
              return;
            }
          }
        } catch {
          // One bad frame should not turn the camera off.
        }
        scan(detector);
      }, 250);
    };

    void (async () => {
      try {
        prepareVideo(video);
        // DOM typings omit focusMode, which this helper reads at runtime.
        const next = await openFocusedRearCamera(navigator.mediaDevices as unknown as CameraDevices);
        if (stopped) {
          stopStream(next);
          return;
        }
        stream = next;
        video.srcObject = next as unknown as MediaStream;
        const track = () => stream?.getVideoTracks()[0];
        video.onloadedmetadata = () => {
          void applyContinuousFocus(track());
        };
        await video.play();
        await applyContinuousFocus(track());
        // Some phone browsers ignore focus until the track is actually live.
        focusTimer = window.setTimeout(() => {
          if (!stopped) void applyContinuousFocus(track());
        }, 600);
        scan(await createDetector());
      } catch {
        if (!stopped) setError('The camera could not start. Type the barcode instead.');
      }
    })();

    return shutdown;
  }, []);

  return (
    <View style={styles.fill}>
      {createElement('video', {
        ref: videoRef,
        autoPlay: true,
        muted: true,
        playsInline: true,
        style: {
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          backgroundColor: '#000',
        },
      })}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { backgroundColor: '#000', flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' },
  error: {
    color: '#d7efe3',
    fontSize: 16,
    lineHeight: 22,
    padding: 16,
    textAlign: 'center',
  },
});
