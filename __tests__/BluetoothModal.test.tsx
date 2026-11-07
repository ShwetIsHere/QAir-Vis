import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text } from 'react-native';
import BluetoothModal from '../src/components/BluetoothModal';
import { bluetoothService } from '../src/lib/bluetooth';

function containsText(
  app: ReactTestRenderer.ReactTestRenderer,
  expected: string,
) {
  return app.root.findAllByType(Text).some(node => {
    const children = node.props.children;
    const text = Array.isArray(children) ? children.join('') : String(children);
    return text.includes(expected);
  });
}

beforeEach(async () => {
  await bluetoothService.disconnect();
  bluetoothService.setMockDevicesForTesting([
    {
      id: 'BLE-INHALER-4092',
      name: 'Smart Inhaler Pro',
      model: 'Model SI-4092',
      rssi: -48,
      battery: 88,
      type: 'inhaler',
      connected: false,
      dosesRecordedToday: 2,
    },
  ]);
});

afterEach(() => {
  bluetoothService.setMockDevicesForTesting(null);
});

test('renders bluetooth modal, scans and connects to a nearby device', async () => {
  const onClose = jest.fn();
  const onConnected = jest.fn();
  const onDisconnected = jest.fn();
  const onSync = jest.fn();

  let app!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    app = ReactTestRenderer.create(
      <BluetoothModal
        visible={true}
        onClose={onClose}
        onDeviceConnected={onConnected}
        onDeviceDisconnected={onDisconnected}
        onSyncDoses={onSync}
        scanDurationMs={10}
      />,
    );
  });

  await ReactTestRenderer.act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 300));
  });

  expect(containsText(app, 'Bluetooth Devices')).toBe(true);
  expect(containsText(app, 'Smart Inhaler Pro')).toBe(true);
  expect(containsText(app, 'Model SI-4092')).toBe(true);

  // Connect to the first device
  const connectBtn = app.root.findByProps({ testID: 'connect-btn-BLE-INHALER-4092' });
  expect(connectBtn).toBeTruthy();

  await ReactTestRenderer.act(async () => {
    await connectBtn.props.onPress();
    await new Promise<void>(resolve => setTimeout(resolve, 500));
  });

  expect(onConnected).toHaveBeenCalled();
  expect(containsText(app, 'Connected Device')).toBe(true);
  expect(containsText(app, 'Sync Inhaler Doses')).toBe(true);

  // Disconnect
  const disconnectBtn = app.root.findByProps({ testID: 'disconnect-btn' });
  expect(disconnectBtn).toBeTruthy();

  await ReactTestRenderer.act(async () => {
    await disconnectBtn.props.onPress();
  });

  expect(onDisconnected).toHaveBeenCalled();

  // Test authentic Bluetooth power toggle
  const powerSwitch = app.root.findByProps({ testID: 'bluetooth-switch' });
  expect(powerSwitch).toBeTruthy();
  expect(powerSwitch.props.value).toBe(true);

  // Toggle OFF
  await ReactTestRenderer.act(async () => {
    await powerSwitch.props.onValueChange(false);
  });
  expect(containsText(app, 'Bluetooth is Turned Off')).toBe(true);

  // Toggle ON via the Turn On button
  const turnOnBtn = app.root.findByProps({ testID: 'turn-on-bluetooth-btn' });
  expect(turnOnBtn).toBeTruthy();
  await ReactTestRenderer.act(async () => {
    await turnOnBtn.props.onPress();
    await new Promise<void>(resolve => setTimeout(resolve, 600));
  });
  expect(containsText(app, 'Bluetooth Devices')).toBe(true);
});
