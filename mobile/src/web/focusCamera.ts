import { normalizeScannedBarcode } from '../../../shared/prices/barcode.ts';

/**
 * Phone-browser camera setup for barcode scanning.
 *
 * expo-camera's web preview defaults `autofocus` to `"off"`, then maps that
 * to `focusMode: "manual"`. Browsers that support the constraint (Chrome on
 * Android) leave the lens parked, so a barcode held up to the phone stays
 * blurry. Its scanner also waits for `readyState === HAVE_ENOUGH_DATA`, which
 * a live camera on iPhone browsers often never reaches.
 */

export const HAVE_CURRENT_DATA = 2;

const ULTRA_WIDE = /ultra[\s-]?wide|0\.5/i;
const REAR = /back|rear|environment/i;

export type CameraDeviceInfo = {
  deviceId: string;
  kind: string;
  label: string;
};

export type FocusCapabilities = {
  focusMode?: string[];
};

export type FocusTrack = {
  readyState?: string;
  getSettings?: () => { deviceId?: string };
  getCapabilities?: () => FocusCapabilities;
  applyConstraints?: (constraints: { advanced?: { focusMode?: string }[] }) => Promise<void>;
  stop?: () => void;
};

export type CameraStream = {
  getVideoTracks: () => FocusTrack[];
  getTracks: () => { stop?: () => void }[];
};

export type CameraDevices = {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<CameraStream>;
  enumerateDevices: () => Promise<CameraDeviceInfo[]>;
};

export function rearCameraConstraints(deviceId?: string): MediaStreamConstraints {
  const video: MediaTrackConstraints = {
    width: { ideal: 1920 },
    height: { ideal: 1080 },
  };
  if (deviceId) {
    video.deviceId = { exact: deviceId };
  } else {
    video.facingMode = { ideal: 'environment' };
  }
  return { audio: false, video };
}

/** Continuous autofocus when the phone supports it. Never force manual focus. */
export function continuousFocusConstraint(
  capabilities: FocusCapabilities | undefined,
): { focusMode: 'continuous' } | null {
  if (!capabilities?.focusMode?.includes('continuous')) return null;
  return { focusMode: 'continuous' };
}

export async function applyContinuousFocus(track: FocusTrack | undefined): Promise<boolean> {
  if (!track || track.readyState === 'ended' || !track.applyConstraints) return false;
  let capabilities: FocusCapabilities | undefined;
  try {
    capabilities = track.getCapabilities?.();
  } catch {
    return false;
  }
  const focusMode = continuousFocusConstraint(capabilities);
  if (!focusMode) return false;
  try {
    await track.applyConstraints({ advanced: [focusMode] });
    return true;
  } catch {
    return false;
  }
}

/**
 * If the open camera is a fixed-focus ultra-wide, switch to the main rear
 * camera. Labels are empty until permission is granted, and many phones do
 * not name the ultra-wide, so this only switches on an explicit label.
 */
export function preferredRearDeviceId(
  devices: CameraDeviceInfo[],
  currentDeviceId: string | undefined,
): string | null {
  if (!currentDeviceId) return null;
  const cameras = devices.filter((device) => device.kind === 'videoinput' && device.label);
  const current = cameras.find((device) => device.deviceId === currentDeviceId);
  if (!current || !ULTRA_WIDE.test(current.label)) return null;
  const main = cameras.find(
    (device) => device.deviceId !== current.deviceId && REAR.test(device.label) && !ULTRA_WIDE.test(device.label),
  );
  return main?.deviceId ?? null;
}

export function videoHasDecodableFrame(video: { readyState: number; videoWidth: number }): boolean {
  return video.readyState >= HAVE_CURRENT_DATA && video.videoWidth > 0;
}

/**
 * First retail barcode in a frame, as the digits printed under the bars.
 * A partial read, a failed check digit, or a Code 128 / Code 39 value is skipped.
 */
export function firstFoodBarcode(
  values: readonly (string | { rawValue?: string | null; format?: string | null })[],
): string | null {
  for (const value of values) {
    const raw = typeof value === 'string' ? value : (value.rawValue ?? '');
    const format = typeof value === 'string' ? undefined : value.format;
    const printed = normalizeScannedBarcode(raw, format);
    if (printed) return printed;
  }
  return null;
}

export function stopStream(stream: CameraStream | null | undefined): void {
  stream?.getTracks().forEach((track) => track.stop?.());
}

export async function openFocusedRearCamera(mediaDevices: CameraDevices): Promise<CameraStream> {
  let stream: CameraStream;
  try {
    stream = await mediaDevices.getUserMedia(rearCameraConstraints());
  } catch {
    stream = await mediaDevices.getUserMedia({ audio: false, video: true });
  }

  let active = stream;
  try {
    const currentId = active.getVideoTracks()[0]?.getSettings?.().deviceId;
    const betterId = preferredRearDeviceId(await mediaDevices.enumerateDevices(), currentId);
    if (betterId && betterId !== currentId) {
      try {
        const next = await mediaDevices.getUserMedia(rearCameraConstraints(betterId));
        stopStream(active);
        active = next;
      } catch {
        // Keep the camera that already opened.
      }
    }
  } catch {
    // Device labels are optional. The stream above is still usable.
  }

  await applyContinuousFocus(active.getVideoTracks()[0]);
  return active;
}
