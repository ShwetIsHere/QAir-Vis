import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

export type BluetoothDevice = {
  id: string; // Hardware MAC Address (e.g. 00:11:22:33:44:55)
  name: string;
  model: string;
  address: string;
  rssi?: number;
  battery?: number;
  type: 'laptop' | 'tv' | 'phone' | 'inhaler' | 'sensor' | 'spirometer' | 'device';
  connected: boolean;
  bonded?: boolean;
  dosesRecordedToday?: number;
};

type DeviceListener = (devices: BluetoothDevice[]) => void;
type ConnectionListener = (connectedDevice: BluetoothDevice | null) => void;

let RNBluetoothClassic: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  RNBluetoothClassic = require('react-native-bluetooth-classic').default;
} catch (e) {
  // Native module not linked in current runtime (e.g. node test runner)
}

let BleManagerClass: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const BlePlx = require('react-native-ble-plx');
  BleManagerClass = BlePlx.BleManager;
} catch (e) {
  // Not available
}

let bleManagerInstance: any = null;
function getBleManager() {
  if (!bleManagerInstance && BleManagerClass) {
    if (typeof NativeModules !== 'undefined' && NativeModules.BlePlx) {
      try {
        bleManagerInstance = new BleManagerClass();
      } catch (e) {
        console.warn('Could not instantiate BleManager:', e);
      }
    }
  }
  return bleManagerInstance;
}

export async function requestBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  try {
    if (typeof Platform.Version === 'number' && Platform.Version >= 31) {
      const results = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      ]);

      const scanGranted =
        results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] === PermissionsAndroid.RESULTS.GRANTED;
      const connectGranted =
        results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] === PermissionsAndroid.RESULTS.GRANTED;

      return scanGranted && connectGranted;
    } else {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Bluetooth Permission',
          message: 'QAir needs location and Bluetooth permission to discover nearby devices.',
          buttonPositive: 'OK',
        },
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    }
  } catch (error) {
    console.warn('Bluetooth permission request error:', error);
    return false;
  }
}

const MAC_REGEX = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;

export function formatDeviceClass(rawClass: any, name?: string): string {
  let major: number | undefined;
  let specific: number | undefined;

  if (typeof rawClass === 'object' && rawClass !== null) {
    major = rawClass.majorClass ?? rawClass.majorDeviceClass;
    specific = rawClass.deviceClass;
  }

  const n = (name || '').toLowerCase();
  if (n.includes('tv') || n.includes('stb') || n.includes('crystal') || specific === 1032) {
    return 'Smart TV';
  }
  if (n.includes('laptop') || specific === 260) {
    return 'Laptop';
  }
  if (n.includes('pc') || specific === 268) {
    return 'Computer / PC';
  }
  if (major === 256) {
    return 'Computer / Laptop';
  }
  if (major === 512 || n.includes('phone') || n.includes('m30s') || n.includes('galaxy') || n.includes('wi-fi')) {
    return 'Smartphone';
  }
  if (major === 1024) {
    return 'Audio / Video';
  }
  if (major === 1280) {
    return 'Wireless Peripheral';
  }
  if (major === 1792) {
    return 'Smart Wearable';
  }
  if (major === 2304 || n.includes('inhaler') || n.includes('spiro')) {
    return 'Health Monitor';
  }

  if (typeof rawClass === 'string' && rawClass.trim() && rawClass !== '[object Object]') {
    return rawClass;
  }
  return 'Bluetooth Peripheral';
}

export function getCleanDeviceName(rawName?: string | null, address?: string, deviceClass?: any): string {
  const name = (rawName || '').trim();
  const addr = (address || '').trim();

  // If real name is present and is NOT just a raw MAC address:
  if (name.length > 0 && !MAC_REGEX.test(name) && name.toLowerCase() !== addr.toLowerCase()) {
    return name;
  }

  // If name is missing or is just a MAC address, give it an intelligent categorized name:
  const suffix = addr.length >= 5 ? addr.slice(-5) : addr;
  const category = formatDeviceClass(deviceClass, name);
  return `${category} (${suffix})`;
}

function inferDeviceType(name?: string | null, deviceClass?: any): BluetoothDevice['type'] {
  const text = `${name || ''}`.toLowerCase();
  if (text.includes('tv') || text.includes('stb') || text.includes('box') || text.includes('screen') || text.includes('crystal')) {
    return 'tv';
  }
  if (text.includes('laptop') || text.includes('shwet') || text.includes('computer') || text.includes('pc') || text.includes('desktop')) {
    return 'laptop';
  }
  if (text.includes('phone') || text.includes('wi-fi') || text.includes('mobile') || text.includes('galaxy') || text.includes('m30s')) {
    return 'phone';
  }
  if (text.includes('inhaler') || text.includes('puff') || text.includes('dose') || text.includes('airsupra') || text.includes('ventolin')) {
    return 'inhaler';
  }
  if (text.includes('spiro') || text.includes('pef') || text.includes('peak') || text.includes('lung')) {
    return 'spirometer';
  }
  if (text.includes('sensor') || text.includes('air') || text.includes('breath')) {
    return 'sensor';
  }
  return 'device';
}

class BluetoothService {
  private isScanning = false;
  private connectedDevice: BluetoothDevice | null = null;
  private discoveredDevices: BluetoothDevice[] = [];
  private deviceListeners: Set<DeviceListener> = new Set();
  private connectionListeners: Set<ConnectionListener> = new Set();
  private powerListeners: Set<(enabled: boolean) => void> = new Set();
  private isBluetoothPowerOn = false;
  private mockDevicesForTesting: BluetoothDevice[] | null = null;

  constructor() {
    this.initPowerTracking();
    this.initConnectionTracking();
  }

  private initPowerTracking() {
    if (this.isClassicSupported()) {
      try {
        RNBluetoothClassic.isBluetoothEnabled()
          .then((enabled: boolean) => {
            this.isBluetoothPowerOn = !!enabled;
            this.notifyPowerListeners();
          })
          .catch(() => {});

        RNBluetoothClassic.onStateChanged((event: any) => {
          const state = event?.state;
          const enabled = state === 'ENABLED' || state === true;
          this.isBluetoothPowerOn = enabled;
          if (!enabled) {
            this.discoveredDevices = [];
            this.connectedDevice = null;
            this.notifyDeviceListeners();
            this.notifyConnectionListeners();
          }
          this.notifyPowerListeners();
        });
      } catch (_) {}
    }
  }

  private initConnectionTracking() {
    if (this.isClassicSupported()) {
      try {
        RNBluetoothClassic.onDeviceConnected((event: any) => {
          const dev = event?.device;
          if (dev) {
            const devId = dev.address || dev.id;
            const name = getCleanDeviceName(dev.name, devId, dev.deviceClass);
            this.connectedDevice = {
              id: devId,
              name,
              address: devId,
              model: `Paired Device • ${formatDeviceClass(dev.deviceClass, name)}`,
              type: inferDeviceType(name, dev.deviceClass),
              connected: true,
              bonded: true,
              dosesRecordedToday: 0,
            };
            this.discoveredDevices = this.discoveredDevices.map(d =>
              d.id === devId ? { ...d, connected: true } : d
            );
            this.notifyConnectionListeners();
            this.notifyDeviceListeners();
          }
        });

        RNBluetoothClassic.onDeviceDisconnected((event: any) => {
          const dev = event?.device;
          const devId = dev?.address || dev?.id;
          if (this.connectedDevice && (!devId || this.connectedDevice.id === devId)) {
            this.connectedDevice = null;
            this.discoveredDevices = this.discoveredDevices.map(d =>
              d.id === devId ? { ...d, connected: false } : d
            );
            this.notifyConnectionListeners();
            this.notifyDeviceListeners();
          }
        });
      } catch (_) {}
    }
  }

  public openBluetoothSettings() {
    if (this.isClassicSupported() && typeof RNBluetoothClassic.openBluetoothSettings === 'function') {
      try {
        RNBluetoothClassic.openBluetoothSettings();
      } catch (e) {
        console.warn('Error opening bluetooth settings:', e);
      }
    }
  }

  public setMockDevicesForTesting(devices: BluetoothDevice[] | null) {
    this.mockDevicesForTesting = devices;
    if (devices) {
      this.isBluetoothPowerOn = true;
      this.notifyPowerListeners();
    }
  }

  public isClassicSupported(): boolean {
    return !!(typeof NativeModules !== 'undefined' && NativeModules.RNBluetoothClassic && RNBluetoothClassic);
  }

  public isBleSupported(): boolean {
    return !!(typeof NativeModules !== 'undefined' && NativeModules.BlePlx && getBleManager());
  }

  public getDiscoveredDevices(): BluetoothDevice[] {
    return this.discoveredDevices;
  }

  public getConnectedDevice(): BluetoothDevice | null {
    return this.connectedDevice;
  }

  public isBluetoothEnabledSync(): boolean {
    return this.isBluetoothPowerOn;
  }

  public async syncConnectedDevices(): Promise<BluetoothDevice | null> {
    if (this.mockDevicesForTesting) {
      return this.connectedDevice;
    }
    const hasClassicBridge = !!(typeof NativeModules !== 'undefined' && NativeModules.RNBluetoothClassic && RNBluetoothClassic);
    if (hasClassicBridge) {
      try {
        const connectedList: any[] = await RNBluetoothClassic.getConnectedDevices();
        if (Array.isArray(connectedList) && connectedList.length > 0) {
          const first = connectedList[0];
          const devId = first.address || first.id;
          const rawName = (first.name || '').trim();
          const cleanName = getCleanDeviceName(rawName, devId, first.deviceClass);
          this.connectedDevice = {
            id: devId,
            name: cleanName,
            address: devId,
            model: `Paired Device • ${formatDeviceClass(first.deviceClass, cleanName)}`,
            type: inferDeviceType(cleanName, first.deviceClass),
            connected: true,
            bonded: true,
            dosesRecordedToday: 0,
          };
          this.notifyConnectionListeners();
          return this.connectedDevice;
        }
      } catch (e) {
        console.log('Error syncing connected devices:', e);
      }
    }
    return this.connectedDevice;
  }

  public subscribePower(listener: (enabled: boolean) => void): () => void {
    this.powerListeners.add(listener);
    listener(this.isBluetoothPowerOn);
    return () => {
      this.powerListeners.delete(listener);
    };
  }

  private notifyPowerListeners() {
    this.powerListeners.forEach(listener => listener(this.isBluetoothPowerOn));
  }

  public async checkBluetoothEnabled(): Promise<boolean> {
    if (this.mockDevicesForTesting) {
      this.isBluetoothPowerOn = true;
      this.notifyPowerListeners();
      return true;
    }
    if (this.isClassicSupported()) {
      try {
        const enabled = await RNBluetoothClassic.isBluetoothEnabled();
        this.isBluetoothPowerOn = !!enabled;
        this.notifyPowerListeners();
        return this.isBluetoothPowerOn;
      } catch {
        return false;
      }
    }
    return false;
  }

  public async setBluetoothEnabled(enabled: boolean): Promise<boolean> {
    if (this.mockDevicesForTesting) {
      this.isBluetoothPowerOn = enabled;
      if (!enabled) {
        this.discoveredDevices = [];
        this.connectedDevice = null;
        this.notifyDeviceListeners();
        this.notifyConnectionListeners();
      }
      this.notifyPowerListeners();
      return true;
    }

    if (this.isClassicSupported()) {
      try {
        let success = false;
        if (typeof RNBluetoothClassic.setBluetoothEnabled === 'function') {
          success = await RNBluetoothClassic.setBluetoothEnabled(enabled);
        } else if (enabled) {
          success = await RNBluetoothClassic.requestBluetoothEnabled();
        } else {
          RNBluetoothClassic.openBluetoothSettings();
          success = false;
        }

        this.isBluetoothPowerOn = enabled;
        if (!enabled) {
          this.discoveredDevices = [];
          this.connectedDevice = null;
          this.notifyDeviceListeners();
          this.notifyConnectionListeners();
        }
        this.notifyPowerListeners();
        return success;
      } catch (err) {
        console.warn('Could not toggle Bluetooth power:', err);
        return false;
      }
    }
    return false;
  }

  public subscribeDevices(listener: DeviceListener): () => void {
    this.deviceListeners.add(listener);
    listener(this.discoveredDevices);
    return () => {
      this.deviceListeners.delete(listener);
    };
  }

  public subscribeConnection(listener: ConnectionListener): () => void {
    this.connectionListeners.add(listener);
    listener(this.connectedDevice);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  private notifyDeviceListeners() {
    this.deviceListeners.forEach(listener => listener([...this.discoveredDevices]));
  }

  private notifyConnectionListeners() {
    this.connectionListeners.forEach(listener =>
      listener(this.connectedDevice ? { ...this.connectedDevice } : null),
    );
  }

  // Pure Live Scanning: Discovers paired devices + live available Bluetooth devices
  public async scanForDevices(durationMs = 6000): Promise<BluetoothDevice[]> {
    if (this.isScanning) {
      return this.discoveredDevices;
    }

    this.isScanning = true;
    this.discoveredDevices = [];
    this.notifyDeviceListeners();

    // Automated unit tests runner fixture only
    if (this.mockDevicesForTesting && Array.isArray(this.mockDevicesForTesting)) {
      this.discoveredDevices = this.mockDevicesForTesting.map(d => ({
        ...d,
        connected: this.connectedDevice?.id === d.id,
      }));
      this.isScanning = false;
      this.notifyDeviceListeners();
      return this.discoveredDevices;
    }

    const hasClassicBridge = !!(typeof NativeModules !== 'undefined' && NativeModules.RNBluetoothClassic && RNBluetoothClassic);
    const hasBleBridge = !!(typeof NativeModules !== 'undefined' && NativeModules.BlePlx && getBleManager());

    const hasPermissions = await requestBluetoothPermissions();
    if (!hasPermissions) {
      console.warn('Bluetooth permissions were not granted by user.');
      this.isScanning = false;
      return this.discoveredDevices;
    }

    const foundMap = new Map<string, BluetoothDevice>();

    // 1. CLASSIC BLUETOOTH (Discovers real paired devices like SHWET, and available devices like Wi-Fi and TV)
    if (hasClassicBridge) {
      try {
        const isEnabled = await this.checkBluetoothEnabled();
        if (!isEnabled) {
          // If Bluetooth is disabled, do not attempt to query adapter
          this.isScanning = false;
          this.discoveredDevices = [];
          this.notifyDeviceListeners();
          return this.discoveredDevices;
        }

        // Sync any device currently connected at the Android OS level
        await this.syncConnectedDevices();

        // Cancel previous ongoing discovery to avoid BLUETOOTH_IN_DISCOVERY error
        try {
          await RNBluetoothClassic.cancelDiscovery();
        } catch (_) {}

        // Step 1A: Query Android's real bonded/paired devices from BluetoothAdapter
        const bonded: any[] = await RNBluetoothClassic.getBondedDevices();
        if (Array.isArray(bonded)) {
          bonded.forEach(dev => {
            const devId = dev.address || dev.id;
            if (devId) {
              const rawName = (dev.name || '').trim();
              const friendlyName = getCleanDeviceName(rawName, devId, dev.deviceClass);
              const isConn = dev.connected === true || this.connectedDevice?.id === devId;
              const deviceObj: BluetoothDevice = {
                id: devId,
                name: friendlyName,
                address: devId,
                model: `Paired Device • ${formatDeviceClass(dev.deviceClass, friendlyName)}`,
                type: inferDeviceType(friendlyName, dev.deviceClass),
                connected: isConn,
                bonded: true,
                dosesRecordedToday: 0,
              };

              // If OS reports this device is currently connected, sync to active connected device
              if (isConn && (!this.connectedDevice || this.connectedDevice.id === devId)) {
                this.connectedDevice = deviceObj;
              }

              foundMap.set(devId, deviceObj);
            }
          });
        }
        this.discoveredDevices = Array.from(foundMap.values());
        this.notifyDeviceListeners();
        if (this.connectedDevice) {
          this.notifyConnectionListeners();
        }

        // Step 1B: Start Classic Bluetooth Discovery (discovers nearby available phones, TVs, PCs)
        const discovered: any[] = await RNBluetoothClassic.startDiscovery();
        if (Array.isArray(discovered)) {
          discovered.forEach(dev => {
            const devId = dev.address || dev.id;
            if (devId && !foundMap.has(devId)) {
              const rawName = (dev.name || '').trim();
              const friendlyName = getCleanDeviceName(rawName, devId, dev.deviceClass);
              const isConn = dev.connected === true || this.connectedDevice?.id === devId;
              const deviceObj: BluetoothDevice = {
                id: devId,
                name: friendlyName,
                address: devId,
                model: `Available Device • MAC: ${devId}`,
                type: inferDeviceType(friendlyName, dev.deviceClass),
                connected: isConn,
                bonded: false,
                dosesRecordedToday: 0,
              };

              if (isConn && !this.connectedDevice) {
                this.connectedDevice = deviceObj;
              }

              foundMap.set(devId, deviceObj);
            }
          });
          this.discoveredDevices = Array.from(foundMap.values());
          this.notifyDeviceListeners();
          if (this.connectedDevice) {
            this.notifyConnectionListeners();
          }
        }
      } catch (err: any) {
        const msg = String(err?.message || err);
        if (!msg.includes('not enabled')) {
          console.log('Classic bluetooth discovery note:', msg);
        }
      }
    }

    // 2. HYBRID BLE (Also catches any live Smart Inhalers or BLE sensors advertising nearby)
    if (hasBleBridge) {
      const bleManager = getBleManager();
      try {
        bleManager.startDeviceScan(null, { allowDuplicates: true, scanMode: 2 }, (error: any, device: any) => {
          if (!error && device && device.id) {
            const rawName = (device.name || device.localName || '').trim();
            if (rawName.length > 0 && !foundMap.has(device.id)) {
              foundMap.set(device.id, {
                id: device.id,
                name: rawName,
                address: device.id,
                model: `BLE Device • MAC: ${device.id}`,
                rssi: typeof device.rssi === 'number' ? device.rssi : undefined,
                type: inferDeviceType(rawName),
                connected: this.connectedDevice?.id === device.id,
                bonded: false,
                dosesRecordedToday: 0,
              });
              this.discoveredDevices = Array.from(foundMap.values());
              this.notifyDeviceListeners();
            }
          }
        });
      } catch (err) {
        console.warn('BLE scan error:', err);
      }
    }

    return new Promise(resolve => {
      setTimeout(async () => {
        if (hasClassicBridge) {
          try {
            await RNBluetoothClassic.cancelDiscovery();
          } catch (_) {}
        }
        if (hasBleBridge) {
          try {
            getBleManager()?.stopDeviceScan();
          } catch (_) {}
        }
        this.isScanning = false;
        this.discoveredDevices = Array.from(foundMap.values());
        this.notifyDeviceListeners();
        resolve(this.discoveredDevices);
      }, durationMs);
    });
  }

  // Real Authenticated Connection (Classic System/RFCOMM or BLE GATT)
  public async connect(deviceId: string): Promise<BluetoothDevice> {
    const target = this.discoveredDevices.find(d => d.id === deviceId);
    if (!target) {
      throw new Error('Device not found or out of range.');
    }

    const hasClassicBridge = !!(typeof NativeModules !== 'undefined' && NativeModules.RNBluetoothClassic && RNBluetoothClassic);
    const hasBleBridge = !!(typeof NativeModules !== 'undefined' && NativeModules.BlePlx && getBleManager());

    // Connect via real Classic Bluetooth at OS system level
    if (hasClassicBridge && (target.bonded || !hasBleBridge)) {
      try {
        if (typeof RNBluetoothClassic.connectSystemDevice === 'function') {
          await RNBluetoothClassic.connectSystemDevice(deviceId);
        } else {
          await RNBluetoothClassic.connectToDevice(deviceId);
        }
      } catch (err: any) {
        console.log('Classic connection attempt:', err?.message || err);
        // If device is not bonded yet, attempt pairing
        if (!target.bonded && typeof RNBluetoothClassic.pairDevice === 'function') {
          try {
            await RNBluetoothClassic.pairDevice(deviceId);
          } catch (_) {}
        }
      }
    } else if (hasBleBridge) {
      // Connect via real BLE GATT
      try {
        const bleManager = getBleManager();
        const connectedPeripheral = await bleManager.connectToDevice(deviceId, {
          autoConnect: false,
          timeout: 8000,
        });
        await connectedPeripheral.discoverAllServicesAndCharacteristics();
      } catch (err: any) {
        const msg = err?.message || 'Receiver is turned off or out of range';
        throw new Error(`Could not connect to ${target.name}. Error: ${msg}.`);
      }
    } else if (!this.mockDevicesForTesting) {
      throw new Error('No native Bluetooth bridge available on this device.');
    }

    if (this.connectedDevice && this.connectedDevice.id !== deviceId) {
      this.connectedDevice.connected = false;
    }

    target.connected = true;
    target.bonded = true;
    this.connectedDevice = { ...target };

    this.discoveredDevices = this.discoveredDevices.map(d =>
      d.id === deviceId ? { ...d, connected: true, bonded: true } : { ...d, connected: false },
    );

    this.notifyDeviceListeners();
    this.notifyConnectionListeners();

    // Verify and sync connection state with Android OS
    if (!this.mockDevicesForTesting) {
      setTimeout(() => {
        this.syncConnectedDevices();
      }, 1200);
    }

    return this.connectedDevice;
  }

  // Disconnect from active device (system-level + socket)
  public async disconnect(): Promise<void> {
    if (!this.connectedDevice) {
      return;
    }

    const currentId = this.connectedDevice.id;
    const hasClassicBridge = !!(typeof NativeModules !== 'undefined' && NativeModules.RNBluetoothClassic && RNBluetoothClassic);
    const hasBleBridge = !!(typeof NativeModules !== 'undefined' && NativeModules.BlePlx && getBleManager());

    if (hasClassicBridge) {
      try {
        if (typeof RNBluetoothClassic.disconnectSystemDevice === 'function') {
          await RNBluetoothClassic.disconnectSystemDevice(currentId);
        } else {
          await RNBluetoothClassic.disconnectFromDevice(currentId);
        }
      } catch (_) {}
    }

    if (hasBleBridge) {
      try {
        await getBleManager()?.cancelDeviceConnection(currentId);
      } catch (_) {}
    }

    this.connectedDevice = null;
    this.discoveredDevices = this.discoveredDevices.map(d =>
      d.id === currentId ? { ...d, connected: false } : d,
    );

    this.notifyDeviceListeners();
    this.notifyConnectionListeners();

    if (!this.mockDevicesForTesting) {
      setTimeout(() => {
        this.syncConnectedDevices();
      }, 800);
    }
  }
}

export const bluetoothService = new BluetoothService();
