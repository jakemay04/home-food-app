import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeBarcode, normalizeScannedBarcode } from '../../../shared/prices/barcode.ts';
import {
  HAVE_CURRENT_DATA,
  applyContinuousFocus,
  continuousFocusConstraint,
  firstFoodBarcode,
  openFocusedRearCamera,
  preferredRearDeviceId,
  rearCameraConstraints,
  videoHasDecodableFrame,
  type CameraStream,
  type FocusTrack,
} from './focusCamera.ts';

const HAVE_FUTURE_DATA = 3;
const HAVE_ENOUGH_DATA = 4;

describe('continuous focus', () => {
  it('asks for continuous focus and never manual', () => {
    assert.deepEqual(
      continuousFocusConstraint({ focusMode: ['manual', 'single-shot', 'continuous'] }),
      { focusMode: 'continuous' },
    );
    assert.equal(continuousFocusConstraint({ focusMode: ['manual'] }), null);
    assert.equal(continuousFocusConstraint({ focusMode: ['single-shot'] }), null);
    assert.equal(continuousFocusConstraint(undefined), null);
    assert.equal(continuousFocusConstraint({}), null);
  });

  it('applies continuous focus when the track supports it', async () => {
    const applied: { advanced?: { focusMode?: string }[] }[] = [];
    const track: FocusTrack = {
      readyState: 'live',
      getCapabilities: () => ({ focusMode: ['manual', 'continuous'] }),
      applyConstraints: async (constraints) => {
        applied.push(constraints);
      },
    };

    assert.equal(await applyContinuousFocus(track), true);
    assert.deepEqual(applied, [{ advanced: [{ focusMode: 'continuous' }] }]);
  });

  it('does not lock a camera that cannot focus continuously', async () => {
    let applied = 0;
    const track: FocusTrack = {
      getCapabilities: () => ({ focusMode: ['manual'] }),
      applyConstraints: async () => {
        applied += 1;
      },
    };

    assert.equal(await applyContinuousFocus(track), false);
    assert.equal(await applyContinuousFocus({}), false);
    assert.equal(applied, 0);
  });
});

describe('rear camera choice', () => {
  it('requests the back camera at a resolution that can read a barcode', () => {
    assert.deepEqual(rearCameraConstraints(), {
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    assert.deepEqual(rearCameraConstraints('main'), {
      audio: false,
      video: {
        deviceId: { exact: 'main' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
  });

  it('leaves the current camera unless it is labeled ultra-wide', () => {
    const devices = [
      { deviceId: 'ultra', kind: 'videoinput', label: 'camera2 2, facing back ultra-wide' },
      { deviceId: 'main', kind: 'videoinput', label: 'camera2 0, facing back' },
      { deviceId: 'front', kind: 'videoinput', label: 'camera2 1, facing front' },
    ];

    assert.equal(preferredRearDeviceId(devices, 'ultra'), 'main');
    assert.equal(preferredRearDeviceId(devices, 'main'), null);
    assert.equal(preferredRearDeviceId(devices, 'front'), null);
    assert.equal(
      preferredRearDeviceId(
        devices.map((device) => ({ ...device, label: '' })),
        'ultra',
      ),
      null,
    );
  });

  it('opens the main rear camera and focuses it', async () => {
    const applied: string[] = [];
    const stopped: string[] = [];

    function track(id: string): FocusTrack {
      return {
        readyState: 'live',
        getSettings: () => ({ deviceId: id }),
        getCapabilities: () => ({ focusMode: ['manual', 'continuous'] }),
        applyConstraints: async (constraints) => {
          applied.push(`${id}:${constraints.advanced?.[0]?.focusMode ?? ''}`);
        },
        stop: () => stopped.push(id),
      };
    }

    function stream(id: string): CameraStream {
      const video = track(id);
      return { getVideoTracks: () => [video], getTracks: () => [video] };
    }

    const requests: MediaStreamConstraints[] = [];
    const result = await openFocusedRearCamera({
      async getUserMedia(constraints) {
        requests.push(constraints);
        const video = constraints.video;
        const id =
          video && typeof video === 'object' && 'deviceId' in video && video.deviceId && typeof video.deviceId === 'object'
            ? String(video.deviceId.exact)
            : 'ultra';
        return stream(id);
      },
      async enumerateDevices() {
        return [
          { deviceId: 'ultra', kind: 'videoinput', label: 'back ultra-wide 0.5' },
          { deviceId: 'main', kind: 'videoinput', label: 'back camera' },
        ];
      },
    });

    assert.equal(requests.length, 2);
    assert.equal(result.getVideoTracks()[0]?.getSettings?.().deviceId, 'main');
    assert.deepEqual(stopped, ['ultra']);
    assert.deepEqual(applied, ['main:continuous']);
  });
});

describe('frames a phone browser can scan', () => {
  it('accepts a WebKit live stream that never reaches HAVE_ENOUGH_DATA', () => {
    assert.equal(videoHasDecodableFrame({ readyState: HAVE_FUTURE_DATA, videoWidth: 1280 }), true);
    assert.equal(videoHasDecodableFrame({ readyState: HAVE_CURRENT_DATA, videoWidth: 1280 }), true);
    assert.equal(videoHasDecodableFrame({ readyState: HAVE_ENOUGH_DATA, videoWidth: 1920 }), true);
    assert.equal(videoHasDecodableFrame({ readyState: 1, videoWidth: 1280 }), false);
    assert.equal(videoHasDecodableFrame({ readyState: HAVE_ENOUGH_DATA, videoWidth: 0 }), false);
  });

  it('keeps the printed barcode and skips a partial or non-UPC read', () => {
    assert.equal(firstFoodBarcode([' 30176-20422-003 ']), normalizeBarcode('30176-20422-003'));
    assert.equal(firstFoodBarcode([{ rawValue: '0011110417008', format: 'ean_13' }]), '011110417008');
    assert.equal(
      firstFoodBarcode([
        { rawValue: '011110417008', format: 'code_128' },
        { rawValue: '0011110609038', format: 'ean_13' },
      ]),
      '011110609038',
    );
    assert.equal(firstFoodBarcode(['https://example.test/not-a-barcode', '01234567']), null);
    assert.equal(firstFoodBarcode(['1234567']), null);
    assert.equal(firstFoodBarcode(['123456789012345']), null);
    assert.equal(firstFoodBarcode([{ rawValue: '0012345000065', format: 'upc_e' }]), normalizeScannedBarcode('0012345000065', 'upc_e'));
  });
});
