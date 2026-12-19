// Direct Web Bluetooth & Web Serial printing for NIIMBOT B2 Pro (and compatible NIIMBOT thermal printers)
// Allows 1-click printing directly from the browser without downloading files or opening the NIIMBOT app.
// Protocol reverse-engineered directly from NIIMBOT macOS SDK (libjcPrinterSdk.dylib: JCBleControl, cPrinterV5, cPrinterV6, packageOneColorData).

import { Product } from '@/types';
import { BarcodeLabelConfig, buildPrintSheets, encodeCode128B, encodeQrCode } from './barcodeGenerator';

// BLE Service UUIDs in exact priority order from JCBleControl (libjcPrinterSdk.dylib)
const NIIMBOT_BLE_SERVICES = [
    'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
    '0000e0ff-3c17-d293-8e48-14fe2e4da212',
    '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    '0000ff00-0000-1000-8000-00805f9b34fb',
    '0000ffe0-0000-1000-8000-00805f9b34fb',
    '0000ae30-0000-1000-8000-00805f9b34fb',
];

// Combined Write+Notify Characteristic UUIDs prioritized by JCBleControl
const NIIMBOT_COMBINED_CHAR_UUIDS = [
    'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
    '0000ffe1-0000-1000-8000-00805f9b34fb',
    '49535343-8841-43f4-a8d4-ecbe34729bb3',
];

const NIIMBOT_WRITE_CHARACTERISTICS = [
    'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
    '0000ffe1-0000-1000-8000-00805f9b34fb',
    '49535343-8841-43f4-a8d4-ecbe34729bb3',
    '0000ffe2-0000-1000-8000-00805f9b34fb',
    '0000ff02-0000-1000-8000-00805f9b34fb',
    '0000ae01-0000-1000-8000-00805f9b34fb',
];

export type NiimbotTransportType = 'bluetooth' | 'serial';

export interface NiimbotRfidInfo {
    uuid?: string;
    barcode?: string;
    serial?: string;
    totalCount?: number;
    usedCount?: number;
    remainingCount?: number;
    paperType?: number; // 1 = Gap, 2 = BlackMark, 3 = Continuous, 4 = Transparent
    paperBackground?: 'white' | 'transparent';
    widthMm?: number;
    heightMm?: number;
    description?: string;
    source?: 'regex' | 'lookup' | 'cloud' | 'memory';
    rawHex?: string;
}

export interface NiimbotConnectionInfo {
    connected: boolean;
    deviceName: string;
    transport: NiimbotTransportType | null;
    dpi: 203 | 300;
    detectedDpi?: 203 | 300;
    modelId?: number;
    protocolVersion?: number;
    rfidInfo?: NiimbotRfidInfo | null;
}

export interface NiimbotPrintQueueItem {
    product: Product;
    copies: number;
}

interface ParsedNiimbotPacket {
    cmd: number;
    data: Uint8Array;
}

interface ActiveBleConnection {
    device: any;
    server: any;
    writeChar: any;
    notifyChar?: any;
    notifyTargets?: Array<{ char: any; handler: (event: any) => void }>;
    onDisconnected?: () => void;
}

interface ActiveSerialConnection {
    port: any;
    writer: any;
    reader?: any;
}

let activeBle: ActiveBleConnection | null = null;
let activeSerial: ActiveSerialConnection | null = null;
let currentDeviceName = '';
let currentTransport: NiimbotTransportType | null = null;
let currentDpi: 203 | 300 = 300; // Default to 300 DPI as configured

// Detected hardware capabilities from printer handshake
let detectedProtocolVersion: number | undefined = undefined;
let detectedModelId: number | undefined = undefined;
let detectedDpi: 203 | 300 | undefined = undefined;
let detectedPrintheadDots: number | undefined = undefined;
let detectedRfidInfo: NiimbotRfidInfo | null = null;

type ConnectionChangeListener = (info: NiimbotConnectionInfo) => void;
let connectionListeners: ConnectionChangeListener[] = [];

function notifyConnectionListeners() {
    const info = getNiimbotConnectionInfo();
    for (const fn of [...connectionListeners]) {
        try {
            fn(info);
        } catch {
            // ignore listener error
        }
    }
}

export function onNiimbotConnectionChange(listener: ConnectionChangeListener): () => void {
    connectionListeners.push(listener);
    return () => {
        connectionListeners = connectionListeners.filter((l) => l !== listener);
    };
}

function resetDetectedHardwareState() {
    detectedProtocolVersion = undefined;
    detectedModelId = undefined;
    detectedDpi = undefined;
    detectedPrintheadDots = undefined;
    detectedRfidInfo = null;
}

function formatNiimbotConnectionError(err: any, transport: NiimbotTransportType): Error {
    const name = String(err?.name || '');
    const msg = String(err?.message || '');

    if (name === 'NotFoundError') {
        return new Error(
            transport === 'bluetooth'
                ? 'ยกเลิกการเลือกเครื่องปริ้นหรือไม่พบเครื่อง NIIMBOT ที่เปิด Bluetooth อยู่'
                : 'ยกเลิกการเลือกพอร์ต USB หรือไม่พบสายเครื่องปริ้น NIIMBOT ที่เชื่อมต่อ'
        );
    }
    if (name === 'NotAllowedError' || name === 'SecurityError') {
        return new Error(
            transport === 'bluetooth'
                ? 'ไม่ได้รับอนุญาตให้ใช้งาน Bluetooth (กรุณากดอนุญาตสิทธิ์และเปิดเว็บผ่าน HTTPS หรือ localhost)'
                : 'ไม่ได้รับอนุญาตให้ใช้งานพอร์ต USB (กรุณากดอนุญาตสิทธิ์และเปิดเว็บผ่าน HTTPS หรือ localhost)'
        );
    }
    if (name === 'NetworkError' || msg.toLowerCase().includes('gatt')) {
        return new Error(
            'การเชื่อมต่อ Bluetooth หลุดหรือไม่สามารถสื่อสารกับเครื่องปริ้นได้ (หากเปิดแอป NIIMBOT บนคอม/มือถืออยู่ กรุณาปิดหรือตัดการเชื่อมต่อในแอปก่อน)'
        );
    }
    if (name === 'InvalidStateError') {
        return new Error(
            transport === 'serial'
                ? 'พอร์ต USB ถูกเปิดใช้งานค้างอยู่ กรุณาถอดสายแล้วเสียบใหม่หรือรีเฟรชหน้าเว็บ'
                : 'สถานะ Bluetooth ไม่พร้อมใช้งาน กรุณาปิดแล้วเปิดเครื่องปริ้นใหม่อีกครั้ง'
        );
    }
    return err instanceof Error ? err : new Error(msg || 'ไม่สามารถเชื่อมต่อเครื่องปริ้น NIIMBOT ได้');
}

const MAX_TRACE_LOGS = 80;
function logTrace(msg: string) {
    if (typeof window !== 'undefined') {
        const win = window as any;
        if (!win.__niimbotLastTrace) {
            win.__niimbotLastTrace = [];
        }
        win.__niimbotLastTrace.push(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
        if (win.__niimbotLastTrace.length > MAX_TRACE_LOGS) {
            win.__niimbotLastTrace.shift();
        }
    }
}

function isV4Protocol(): boolean {
    const nameLower = (currentDeviceName || '').toLowerCase();
    return (
        (detectedProtocolVersion !== undefined && detectedProtocolVersion >= 300) ||
        detectedModelId === 785 || // B21 Pro
        detectedModelId === 6912 || // B2 Pro
        detectedModelId === 4097 || // B1 Pro
        detectedModelId === 528 || // D11_H
        detectedModelId === 2560 || // M2_H
        nameLower.includes('pro') ||
        nameLower.includes('b21') ||
        nameLower.includes('b2')
    );
}

// Incoming packet buffer and resolvers for BLE / Serial notifications
let rxBuffer: number[] = [];
let packetListeners: Array<(pkt: ParsedNiimbotPacket) => void> = [];
let lastReceivedPackets = new Map<number, ParsedNiimbotPacket>();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Feed incoming raw bytes from BLE Notification or Web Serial into the NIIMBOT frame parser
 */
function handleIncomingBytes(bytes: Uint8Array) {
    for (let i = 0; i < bytes.length; i++) {
        rxBuffer.push(bytes[i] & 0xff);
    }

    // Parse all complete [0x55, 0x55, cmd, len, ...data, chk, 0xAA, 0xAA] packets
    while (rxBuffer.length >= 7) {
        // Find 0x55 0x55 header
        let startIdx = -1;
        for (let i = 0; i <= rxBuffer.length - 2; i++) {
            if (rxBuffer[i] === 0x55 && rxBuffer[i + 1] === 0x55) {
                startIdx = i;
                break;
            }
        }

        if (startIdx === -1) {
            rxBuffer = rxBuffer.slice(-1);
            break;
        }
        if (startIdx > 0) {
            rxBuffer.splice(0, startIdx);
        }
        if (rxBuffer.length < 7) break;

        const cmd = rxBuffer[2];
        const len = rxBuffer[3];
        const totalLen = len + 7;

        if (rxBuffer.length < totalLen) {
            break; // Wait for more bytes
        }

        if (rxBuffer[totalLen - 2] === 0xaa && rxBuffer[totalLen - 1] === 0xaa) {
            const data = new Uint8Array(rxBuffer.slice(4, 4 + len));
            rxBuffer.splice(0, totalLen);

            const pkt: ParsedNiimbotPacket = { cmd, data };
            lastReceivedPackets.set(cmd, pkt);
            if (cmd !== 0x86 && cmd !== 0xdc) {
                logTrace(`RX: cmd=0x${cmd.toString(16)} len=${len} data=[${Array.from(data.slice(0, 8)).map((b) => '0x' + b.toString(16)).join(',')}]`);
            }
            const listeners = [...packetListeners];
            for (const fn of listeners) {
                try {
                    fn(pkt);
                } catch {
                    // ignore listener error
                }
            }
        } else {
            // Invalid tail, advance past first 0x55
            rxBuffer.splice(0, 1);
        }
    }

    if (rxBuffer.length > 2048) {
        rxBuffer = rxBuffer.slice(-256);
    }
}

function waitForPacket(expectedCmd: number | number[], timeoutMs: number): Promise<ParsedNiimbotPacket | null> {
    const cmdSet = new Set(Array.isArray(expectedCmd) ? expectedCmd : [expectedCmd]);
    return new Promise((resolve) => {
        let settled = false;
        const onPacket = (pkt: ParsedNiimbotPacket) => {
            if (cmdSet.has(pkt.cmd) && !settled) {
                settled = true;
                packetListeners = packetListeners.filter((l) => l !== onPacket);
                clearTimeout(timer);
                resolve(pkt);
            }
        };
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                packetListeners = packetListeners.filter((l) => l !== onPacket);
                resolve(null);
            }
        }, timeoutMs);

        packetListeners.push(onPacket);
    });
}

/**
 * Build a framed NIIMBOT command packet:
 * [0x55, 0x55, cmd, len, ...data, checksum, 0xAA, 0xAA]
 */
export function buildNiimbotPacket(cmd: number, data: number[] | Uint8Array): Uint8Array {
    const len = data.length;
    const packet = new Uint8Array(len + 7);
    packet[0] = 0x55;
    packet[1] = 0x55;
    packet[2] = cmd & 0xff;
    packet[3] = len & 0xff;

    let checksum = packet[2] ^ packet[3];
    for (let i = 0; i < len; i++) {
        const b = data[i] & 0xff;
        packet[4 + i] = b;
        checksum ^= b;
    }

    packet[4 + len] = checksum & 0xff;
    packet[5 + len] = 0xaa;
    packet[6 + len] = 0xaa;
    return packet;
}

function popcount8(byte: number): number {
    let b = byte & 0xff;
    b = b - ((b >> 1) & 0x55);
    b = (b & 0x33) + ((b >> 2) & 0x33);
    return (((b + (b >> 4)) & 0x0f) * 0x01) & 0xff;
}

/**
 * Check if browser supports Web Bluetooth or Web Serial
 */
export function getDirectPrintCapabilities(): {
    bluetoothSupported: boolean;
    serialSupported: boolean;
} {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        return { bluetoothSupported: false, serialSupported: false };
    }
    return {
        bluetoothSupported: 'bluetooth' in navigator,
        serialSupported: 'serial' in navigator,
    };
}

/**
 * Get current NIIMBOT connection status
 */
export function getNiimbotConnectionInfo(): NiimbotConnectionInfo {
    const isBleAlive = Boolean(activeBle?.device?.gatt?.connected && activeBle?.writeChar);
    const isSerialAlive = Boolean(activeSerial?.port && activeSerial?.writer);

    if (!isBleAlive && currentTransport === 'bluetooth') {
        activeBle = null;
        currentTransport = null;
    }
    if (!isSerialAlive && currentTransport === 'serial') {
        activeSerial = null;
        currentTransport = null;
    }

    return {
        connected: isBleAlive || isSerialAlive,
        deviceName: isBleAlive || isSerialAlive ? currentDeviceName : '',
        transport: currentTransport,
        dpi: currentDpi,
        detectedDpi: isBleAlive || isSerialAlive ? detectedDpi : undefined,
        modelId: isBleAlive || isSerialAlive ? detectedModelId : undefined,
        protocolVersion: isBleAlive || isSerialAlive ? detectedProtocolVersion : undefined,
        rfidInfo: isBleAlive || isSerialAlive ? detectedRfidInfo : null,
    };
}

export function setNiimbotDpi(dpi: 203 | 300) {
    currentDpi = dpi;
}

/**
 * Connect to NIIMBOT B2 Pro via Web Bluetooth (BLE)
 * Uses exact service & characteristic discovery logic from JCBleControl in libjcPrinterSdk.dylib
 */
export async function connectNiimbotBluetooth(): Promise<NiimbotConnectionInfo> {
    const nav = navigator as any;
    if (!nav.bluetooth) {
        throw new Error(
            'เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth กรุณาเปิดผ่าน Google Chrome หรือ Microsoft Edge บนคอมพิวเตอร์'
        );
    }

    let device: any;
    try {
        device = await nav.bluetooth.requestDevice({
            filters: [
                { namePrefix: 'B2' },
                { namePrefix: 'NIIMBOT' },
                { namePrefix: 'B21' },
                { namePrefix: 'B1' },
                { namePrefix: 'B3' },
                { namePrefix: 'D1' },
            ],
            optionalServices: NIIMBOT_BLE_SERVICES,
        });
    } catch (err: any) {
        throw formatNiimbotConnectionError(err, 'bluetooth');
    }

    if (!device?.gatt) {
        throw new Error('ไม่พบ GATT Server บนเครื่องปริ้น Bluetooth นี้');
    }

    // Close any previous connection before establishing a new one
    await disconnectNiimbot();
    resetDetectedHardwareState();

    const notifyCleanups: Array<{ char: any; handler: (event: any) => void }> = [];
    const onDisconnected = () => {
        for (const item of notifyCleanups) {
            try {
                item.char.removeEventListener('characteristicvaluechanged', item.handler);
            } catch {
                // ignore
            }
        }
        activeBle = null;
        if (currentTransport === 'bluetooth') {
            currentTransport = null;
            currentDeviceName = '';
        }
        resetDetectedHardwareState();
        notifyConnectionListeners();
    };
    device.addEventListener('gattserverdisconnected', onDisconnected);

    let server: any = null;
    try {
        server = await device.gatt.connect();
        const discoveredServices = await server.getPrimaryServices();

        // Sort discovered services according to JCBleControl priority order
        const sortedServices = [...discoveredServices].sort((a, b) => {
            const idxA = NIIMBOT_BLE_SERVICES.indexOf(String(a.uuid).toLowerCase());
            const idxB = NIIMBOT_BLE_SERVICES.indexOf(String(b.uuid).toLowerCase());
            const prioA = idxA === -1 ? 999 : idxA;
            const prioB = idxB === -1 ? 999 : idxB;
            return prioA - prioB;
        });

        let foundWriteChar: any = null;
        let foundNotifyChar: any = null;
        const allNotifyChars: any[] = [];

        // 1. Scan services in priority order following JCBleControl's didDiscoverCharacteristicsForService
        for (const service of sortedServices) {
            try {
                const chars = await service.getCharacteristics();
                let serviceWrite: any = null;
                let serviceNotify: any = null;

                // Check combined Write+Notify UUIDs first (bef8d6c9..., ffe1, 49535343-8841...)
                for (const c of chars) {
                    const uuid = String(c.uuid).toLowerCase();
                    const props = c.properties;
                    if (props.notify || props.indicate) {
                        allNotifyChars.push(c);
                    }
                    if (NIIMBOT_COMBINED_CHAR_UUIDS.some((u) => uuid === u)) {
                        if (props.write || props.writeWithoutResponse) {
                            serviceWrite = c;
                        }
                        if (props.notify || props.indicate) {
                            serviceNotify = c;
                        }
                    }
                }

                // Check known write UUIDs before falling back to any generic write characteristic
                if (!serviceWrite) {
                    for (const c of chars) {
                        const uuid = String(c.uuid).toLowerCase();
                        const props = c.properties;
                        if ((props.writeWithoutResponse || props.write) && NIIMBOT_WRITE_CHARACTERISTICS.includes(uuid)) {
                            serviceWrite = c;
                            break;
                        }
                    }
                }

                // Otherwise inspect all characteristics in this service for notify & fallback write
                for (const c of chars) {
                    const props = c.properties;
                    if (!serviceNotify && (props.notify || props.indicate)) {
                        serviceNotify = c;
                    }
                    if (!serviceWrite && !foundWriteChar && (props.writeWithoutResponse || props.write)) {
                        serviceWrite = c;
                    }
                }

                if (serviceWrite && !foundWriteChar) {
                    foundWriteChar = serviceWrite;
                    if (serviceNotify) {
                        foundNotifyChar = serviceNotify;
                    }
                }
                if (serviceNotify && !foundNotifyChar) {
                    foundNotifyChar = serviceNotify;
                }
            } catch {
                // Continue scanning remaining services
            }
        }

        if (!foundWriteChar) {
            throw new Error(
                'เชื่อมต่อ Bluetooth สำเร็จแต่ไม่พบช่องส่งข้อมูลพิมพ์ (หากเปิดแอป NIIMBOT บนคอมอยู่ กรุณากดตัดการเชื่อมต่อหรือปิดแอป NIIMBOT ก่อน เพื่อให้หน้าเว็บเชื่อมต่อตรงได้)'
            );
        }

        rxBuffer = [];
        lastReceivedPackets.clear();

        // Subscribe to BLE notifications on all notify characteristics so we never miss printer ACKs
        const notifyTargets = Array.from(new Set([foundNotifyChar, ...allNotifyChars].filter(Boolean)));
        for (const nChar of notifyTargets) {
            try {
                const handler = (event: any) => {
                    const val = event?.target?.value;
                    if (val && val.buffer) {
                        handleIncomingBytes(new Uint8Array(val.buffer, val.byteOffset, val.byteLength));
                    }
                };
                nChar.addEventListener('characteristicvaluechanged', handler);
                notifyCleanups.push({ char: nChar, handler });
                await nChar.startNotifications();
            } catch {
                // Ignore if a secondary notify characteristic fails
            }
        }

        activeBle = {
            device,
            server,
            writeChar: foundWriteChar,
            notifyChar: foundNotifyChar,
            notifyTargets: notifyCleanups,
            onDisconnected,
        };
        currentDeviceName = device.name || 'NIIMBOT B21 (Bluetooth)';
        currentTransport = 'bluetooth';

        const nameLower = currentDeviceName.toLowerCase();
        if (nameLower.includes('pro')) {
            currentDpi = 300;
        }

        await performNiimbotHandshake();

        const info = getNiimbotConnectionInfo();
        notifyConnectionListeners();
        return info;
    } catch (err: any) {
        try {
            device.removeEventListener('gattserverdisconnected', onDisconnected);
        } catch {
            // ignore
        }
        for (const item of notifyCleanups) {
            try {
                item.char.removeEventListener('characteristicvaluechanged', item.handler);
            } catch {
                // ignore
            }
        }
        try {
            if (device?.gatt?.connected) {
                device.gatt.disconnect();
            }
        } catch {
            // ignore
        }
        activeBle = null;
        if (currentTransport === 'bluetooth') {
            currentTransport = null;
            currentDeviceName = '';
        }
        resetDetectedHardwareState();
        notifyConnectionListeners();
        throw formatNiimbotConnectionError(err, 'bluetooth');
    }
}

function decodeAsciiSlice(bytes: Uint8Array, start: number, len: number): string {
    if (len <= 0 || start < 0 || start + len > bytes.length) return '';
    let out = '';
    for (let i = 0; i < len; i++) {
        const ch = bytes[start + i];
        if (ch >= 32 && ch <= 126) {
            out += String.fromCharCode(ch);
        }
    }
    return out.trim();
}

// Common NIIMBOT roll template codes & known SKU mappings
const NIIMBOT_ROLL_LOOKUP: Array<{
    pattern: RegExp;
    widthMm: number;
    heightMm: number;
    paperType?: 1 | 2 | 3;
    paperBackground?: 'white' | 'transparent';
    description?: string;
}> = [
    {
        pattern: /(?:^|[^0-9])10262260(?:[^0-9]|$)/,
        widthMm: 50,
        heightMm: 30,
        paperType: 1,
        paperBackground: 'white',
        description: 'สติกเกอร์ขาวทึบ 50×30 มม. (NIIMBOT B1/B21 • Gap)',
    },
    { pattern: /(?:B21|B2|B1)[-_]?5030/i, widthMm: 50, heightMm: 30, paperType: 1, paperBackground: 'white', description: 'สติกเกอร์มาตรฐาน 50×30 มม. (Gap)' },
    { pattern: /(?:B21|B2|B1)[-_]?4030/i, widthMm: 40, heightMm: 30, paperType: 1, paperBackground: 'white', description: 'สติกเกอร์มาตรฐาน 40×30 มม. (Gap)' },
    { pattern: /(?:B21|B2|B1)[-_]?4020/i, widthMm: 40, heightMm: 20, paperType: 1, paperBackground: 'white', description: 'สติกเกอร์ทรงแคบ 40×20 มม. (Gap)' },
    { pattern: /(?:B21|B2|B1)[-_]?3020/i, widthMm: 30, heightMm: 20, paperType: 1, paperBackground: 'white', description: 'สติกเกอร์ขนาดเล็ก 30×20 มม. (Gap)' },
    { pattern: /(?:B21|B2|B1)[-_]?3015/i, widthMm: 30, heightMm: 15, paperType: 1, paperBackground: 'white', description: 'สติกเกอร์จิ๋ว 30×15 มม. (Gap)' },
    { pattern: /(?:B21|B2|B1)[-_]?5050/i, widthMm: 50, heightMm: 50, paperType: 1, paperBackground: 'white', description: 'สติกเกอร์จัตุรัส 50×50 มม. (Gap)' },
    { pattern: /(?:D11|D110)[-_]?1240/i, widthMm: 12, heightMm: 40, paperType: 1, paperBackground: 'white', description: 'สติกเกอร์ซีรีส์ D 12×40 มม. (Gap)' },
    { pattern: /(?:D11|D110)[-_]?1530/i, widthMm: 15, heightMm: 30, paperType: 1, paperBackground: 'white', description: 'สติกเกอร์ซีรีส์ D 15×30 มม. (Gap)' },
    { pattern: /(?:^|[^0-9])(5030|4030|4020|3020|3015|5050)(?:[^0-9]|$)/, widthMm: 0, heightMm: 0 },
];

function formatNiimbotPaperDesc(w: number, h: number, pt?: number, bg?: 'white' | 'transparent'): string {
    const ptName = pt === 2 ? 'Black Mark' : pt === 3 ? 'Continuous' : 'Gap';
    const bgName = bg === 'transparent' ? 'พื้นหลังใส' : 'พื้นหลังขาว';
    return `สติกเกอร์ ${w}×${h} มม. (${bgName} • ${ptName})`;
}

function resolveNiimbotPaperType(preferred?: number): 1 | 2 | 3 {
    if (preferred === 1 || preferred === 2 || preferred === 3) {
        return preferred;
    }
    return 1; // Default: Gap Paper
}

function parseNiimbotRfidPacket(data: Uint8Array): NiimbotRfidInfo | null {
    // Empty or single-byte 0x00 indicates no RFID tag detected
    if (!data || data.length < 10 || (data.length === 1 && data[0] === 0)) {
        return null;
    }

    const rawHex = Array.from(data)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

    const uuid = Array.from(data.slice(0, 8))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();

    let offset = 8;
    const barcodeLen = data[offset++];
    if (barcodeLen > 64 || offset + barcodeLen > data.length) {
        return { uuid, rawHex };
    }
    const barcode = decodeAsciiSlice(data, offset, barcodeLen);
    offset += barcodeLen;

    let serial: string | undefined;
    if (offset < data.length) {
        const serialLen = data[offset++];
        if (serialLen <= 64 && offset + serialLen <= data.length) {
            const parsedSerial = decodeAsciiSlice(data, offset, serialLen);
            if (parsedSerial) serial = parsedSerial;
            offset += serialLen;
        } else {
            offset = data.length;
        }
    }

    let totalCount: number | undefined;
    let usedCount: number | undefined;
    let remainingCount: number | undefined;
    let paperType: number | undefined;

    if (offset + 2 <= data.length) {
        totalCount = (data[offset] << 8) | data[offset + 1];
        offset += 2;
    }
    if (offset + 2 <= data.length) {
        usedCount = (data[offset] << 8) | data[offset + 1];
        offset += 2;
    }
    if (totalCount !== undefined && usedCount !== undefined) {
        remainingCount = Math.max(0, totalCount - usedCount);
    }
    if (offset < data.length) {
        paperType = data[offset];
    }

    // Extract label dimensions (mm) from barcode/serial:
    // 1. Supports decimals (e.g. "32.5*25", "T40*30-230", "50x30")
    // 2. Falls back to NIIMBOT_ROLL_LOOKUP if no WxH delimiter is present
    let widthMm: number | undefined;
    let heightMm: number | undefined;
    let paperBackground: 'white' | 'transparent' | undefined;
    let description: string | undefined;
    let source: NiimbotRfidInfo['source'];
    const dimSource = `${barcode} ${serial || ''}`.trim();
    const dimMatch = dimSource.match(/(\d+(?:\.\d+)?)\s*[*xX×]\s*(\d+(?:\.\d+)?)/);
    if (dimMatch) {
        let w = Number(dimMatch[1]);
        let h = Number(dimMatch[2]);
        // Guard against rotated H*W encoding when width exceeds 50mm printhead but height fits
        if (w > 50 && h >= 10 && h <= 50) {
            [w, h] = [h, w];
        }
        if (Number.isFinite(w) && Number.isFinite(h) && w >= 10 && w <= 120 && h >= 10 && h <= 150) {
            widthMm = Math.round(w * 10) / 10;
            heightMm = Math.round(h * 10) / 10;
            source = 'regex';
            description = formatNiimbotPaperDesc(widthMm, heightMm, paperType, paperBackground);
        }
    } else if (dimSource) {
        for (const entry of NIIMBOT_ROLL_LOOKUP) {
            const m = dimSource.match(entry.pattern);
            if (m) {
                if (entry.widthMm > 0 && entry.heightMm > 0) {
                    widthMm = entry.widthMm;
                    heightMm = entry.heightMm;
                    if (paperType === undefined && entry.paperType) {
                        paperType = entry.paperType;
                    }
                    paperBackground = entry.paperBackground;
                    description = entry.description || formatNiimbotPaperDesc(widthMm, heightMm, paperType, paperBackground);
                    source = 'lookup';
                } else if (m[1] && m[1].length === 4) {
                    const w = Number(m[1].slice(0, 2));
                    const h = Number(m[1].slice(2, 4));
                    if (w >= 10 && w <= 60 && h >= 10 && h <= 150) {
                        widthMm = w;
                        heightMm = h;
                        source = 'lookup';
                        description = formatNiimbotPaperDesc(widthMm, heightMm, paperType, paperBackground);
                    }
                }
                break;
            }
        }
    }

    return {
        uuid,
        barcode: barcode || undefined,
        serial,
        totalCount,
        usedCount,
        remainingCount,
        paperType,
        paperBackground,
        widthMm,
        heightMm,
        description,
        source,
        rawHex,
    };
}

async function enrichRfidFromCloud(info: NiimbotRfidInfo): Promise<NiimbotRfidInfo> {
    if (typeof window === 'undefined' || !info.barcode) return info;
    // Skip cloud lookup if local regex/lookup already resolved dimensions & description
    if (info.widthMm && info.heightMm && info.description) return info;

    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2000);
        try {
            const res = await fetch(`/api/niimbot/template?oneCode=${encodeURIComponent(info.barcode)}`, {
                signal: controller.signal,
            });
            if (!res.ok) return info;
            const cloud = (await res.json()) as {
                found?: boolean;
                widthMm?: number;
                heightMm?: number;
                paperType?: 1 | 2 | 3;
                paperBackground?: 'white' | 'transparent';
                description?: string;
            };
            if (!cloud?.found) return info;

            let w = cloud.widthMm;
            let h = cloud.heightMm;
            if (w && h && w > 50 && h >= 10 && h <= 50) {
                [w, h] = [h, w];
            }

            const mergedPaperType = info.paperType ?? cloud.paperType;
            const mergedBg = cloud.paperBackground ?? info.paperBackground;
            const mergedW = info.widthMm ?? w;
            const mergedH = info.heightMm ?? h;
            const mergedDesc =
                cloud.description ||
                info.description ||
                (mergedW && mergedH ? formatNiimbotPaperDesc(mergedW, mergedH, mergedPaperType, mergedBg) : undefined);

            return {
                ...info,
                widthMm: mergedW,
                heightMm: mergedH,
                paperType: mergedPaperType,
                paperBackground: mergedBg,
                description: mergedDesc,
                source: mergedW && mergedH ? 'cloud' : info.source,
            };
        } finally {
            clearTimeout(timer);
        }
    } catch {
        return info;
    }
}

/**
 * Query NIIMBOT RFID roll info (0x1A [0x01] -> 0x1B).
 * Never throws; returns null if unsupported, timed out, or no RFID tag is present.
 */
export async function readNiimbotRfid(options?: { silent?: boolean }): Promise<NiimbotRfidInfo | null> {
    if (!getNiimbotConnectionInfo().connected) {
        return null;
    }
    try {
        const rfidPkt = await sendCommandWaitAck(0x1a, [0x01], [0x1b, 0xdb], 450);
        if (!rfidPkt || rfidPkt.cmd === 0xdb) {
            detectedRfidInfo = null;
            if (!options?.silent) notifyConnectionListeners();
            return null;
        }
        const parsedRaw = parseNiimbotRfidPacket(rfidPkt.data);
        const parsed = parsedRaw ? await enrichRfidFromCloud(parsedRaw) : null;
        detectedRfidInfo = parsed;
        logTrace(
            parsed
                ? `RFID: barcode=${parsed.barcode || '-'} size=${parsed.widthMm || '?'}x${parsed.heightMm || '?'}mm rem=${parsed.remainingCount ?? '?'}`
                : 'RFID: none/empty'
        );
        if (!options?.silent) notifyConnectionListeners();
        return parsed;
    } catch {
        detectedRfidInfo = null;
        if (!options?.silent) notifyConnectionListeners();
        return null;
    }
}

export function getLastNiimbotRfidInfo(): NiimbotRfidInfo | null {
    return detectedRfidInfo;
}

/**
 * Handshake sequence from cPrinterControl::connectBluetoothPrinter & cPrinterV6:
 * Queries protocol version, model ID, printhead geometry, and optional RFID roll info.
 */
async function performNiimbotHandshake(): Promise<void> {
    resetDetectedHardwareState();
    logTrace(`performNiimbotHandshake: start (${currentTransport}, name=${currentDeviceName})`);

    // 1. openConnect (0xC1 [0x01]) -> expects 0xC2 (printer beeps!)
    try {
        const connAck = await sendCommandWaitAck(0xc1, [0x01], 0xc2, 500);
        logTrace(`openConnect 0xC1 ACK: ${connAck ? '0x' + connAck.cmd.toString(16) : 'timeout'}`);
    } catch {
        // ignore
    }

    // 2. Protocol version query (0xA5 [0x01] -> 0xB5)
    // Byte 11 * 100 + Byte 12 gives protocol version (>= 300 = V4/V5)
    try {
        const protoPkt = await sendCommandWaitAck(0xa5, [0x01], 0xb5, 350);
        if (protoPkt && protoPkt.data.length >= 13) {
            const protoVer = protoPkt.data[11] * 100 + protoPkt.data[12];
            if (protoVer > 0) {
                detectedProtocolVersion = protoVer;
                logTrace(`detectedProtocolVersion: ${protoVer}`);
            }
        }
    } catch {
        // ignore
    }

    // 3. Model ID query (0x40 [0x08] -> 0x48)
    // 785 = B21 Pro, 6912 = B2 Pro, 4097 = B1 Pro, 4096 = B1, 768 = B21
    try {
        const modelPkt = await sendCommandWaitAck(0x40, [0x08], 0x48, 350);
        if (modelPkt && modelPkt.data.length >= 2) {
            const modelId = (modelPkt.data[0] << 8) | modelPkt.data[1];
            if (modelId > 0) {
                detectedModelId = modelId;
                logTrace(`detectedModelId: ${modelId}`);
            }
        }
    } catch {
        // ignore
    }

    // 4. Printhead info query (0xDC [0x03] -> 0xDE)
    // Bytes 4..5 = printhead dot width, Byte 6 = DPI flag (0x03 = 300 DPI, 0x02 = 203 DPI)
    try {
        const headPkt = await sendCommandWaitAck(0xdc, [0x03], 0xde, 350);
        if (headPkt && headPkt.data.length >= 7) {
            const widthDots = (headPkt.data[4] << 8) | headPkt.data[5];
            const dpiFlag = headPkt.data[6];
            if (widthDots > 0) detectedPrintheadDots = widthDots;
            if (dpiFlag === 0x03) {
                detectedDpi = 300;
                currentDpi = 300;
            } else if (dpiFlag === 0x02) {
                detectedDpi = 203;
                currentDpi = 203;
            }
            logTrace(`printhead: width=${widthDots}, dpiFlag=${dpiFlag}`);
        }
    } catch {
        // ignore
    }

    // 5. Optional RFID sticker roll query (0x1A [0x01] -> 0x1B)
    // Silently falls back to null if roll has no RFID tag or printer times out
    await readNiimbotRfid({ silent: true });
}

/**
 * Connect to NIIMBOT B2 Pro via USB Cable / Virtual Serial Port (Web Serial)
 */
export async function connectNiimbotSerial(): Promise<NiimbotConnectionInfo> {
    const nav = navigator as any;
    if (!nav.serial) {
        throw new Error(
            'เบราว์เซอร์นี้ไม่รองรับการเชื่อมต่อสาย USB (Web Serial) กรุณาใช้ Google Chrome บนคอมพิวเตอร์'
        );
    }

    let port: any;
    try {
        port = await nav.serial.requestPort();
    } catch (err: any) {
        throw formatNiimbotConnectionError(err, 'serial');
    }

    await disconnectNiimbot();
    resetDetectedHardwareState();

    let writer: any = null;
    let reader: any = null;

    try {
        await port.open({ baudRate: 115200 });
        writer = port.writable.getWriter();
        rxBuffer = [];
        lastReceivedPackets.clear();

        activeSerial = { port, writer, reader: null };
        currentDeviceName = 'NIIMBOT B21 (USB)';
        currentTransport = 'serial';

        // Start background reader for serial ACKs
        if (port.readable) {
            try {
                reader = port.readable.getReader();
                activeSerial.reader = reader;
                (async () => {
                    try {
                        while (true) {
                            const { value, done } = await reader.read();
                            if (done) break;
                            if (value) {
                                handleIncomingBytes(value);
                            }
                        }
                    } catch {
                        // Serial port closed or unplugged
                    } finally {
                        if (activeSerial?.port === port) {
                            await disconnectNiimbot();
                        }
                    }
                })();
            } catch {
                // ignore reader error
            }
        }

        await performNiimbotHandshake();

        const info = getNiimbotConnectionInfo();
        notifyConnectionListeners();
        return info;
    } catch (err: any) {
        try {
            if (reader) {
                await reader.cancel();
                reader.releaseLock();
            }
        } catch {
            // ignore
        }
        try {
            if (writer) {
                writer.releaseLock();
            }
        } catch {
            // ignore
        }
        try {
            await port.close();
        } catch {
            // ignore
        }
        activeSerial = null;
        if (currentTransport === 'serial') {
            currentTransport = null;
            currentDeviceName = '';
        }
        resetDetectedHardwareState();
        notifyConnectionListeners();
        throw formatNiimbotConnectionError(err, 'serial');
    }
}

/**
 * Disconnect active printer connection
 */
export async function disconnectNiimbot(): Promise<void> {
    if (activeBle) {
        if (activeBle.onDisconnected && activeBle.device) {
            try {
                activeBle.device.removeEventListener('gattserverdisconnected', activeBle.onDisconnected);
            } catch {
                // ignore
            }
        }
        if (activeBle.notifyTargets) {
            for (const item of activeBle.notifyTargets) {
                try {
                    item.char.removeEventListener('characteristicvaluechanged', item.handler);
                } catch {
                    // ignore
                }
            }
        }
        try {
            if (activeBle.device?.gatt?.connected) {
                activeBle.device.gatt.disconnect();
            }
        } catch {
            // ignore
        }
    }
    try {
        if (activeSerial?.reader) {
            await activeSerial.reader.cancel();
            activeSerial.reader.releaseLock();
        }
    } catch {
        // ignore
    }
    try {
        if (activeSerial?.writer) {
            activeSerial.writer.releaseLock();
        }
        if (activeSerial?.port) {
            await activeSerial.port.close();
        }
    } catch {
        // ignore
    }
    activeBle = null;
    activeSerial = null;
    currentTransport = null;
    currentDeviceName = '';
    resetDetectedHardwareState();
    notifyConnectionListeners();
}

async function sendRawPacket(packet: Uint8Array): Promise<void> {
    const cmd = packet[2];
    if (cmd !== 0x85 && cmd !== 0x84) {
        logTrace(`TX: cmd=0x${cmd.toString(16)} len=${packet[3]}`);
    }

    if (currentTransport === 'serial' && activeSerial?.writer) {
        await activeSerial.writer.write(packet);
        return;
    }

    if (currentTransport === 'bluetooth' && activeBle?.writeChar) {
        const char = activeBle.writeChar;
        // JCBleControl sends packets up to MTU (typically 180 bytes on macOS BLE)
        const maxChunk = 150;
        for (let offset = 0; offset < packet.length; offset += maxChunk) {
            const slice = packet.subarray(offset, Math.min(offset + maxChunk, packet.length));
            if (char.properties.writeWithoutResponse && char.writeValueWithoutResponse) {
                await char.writeValueWithoutResponse(slice);
            } else {
                await char.writeValue(slice);
            }
            if (packet.length > maxChunk) {
                await sleep(5);
            }
        }
        return;
    }

    throw new Error('ยังไม่ได้เชื่อมต่อเครื่องปริ้น NIIMBOT B2 Pro');
}

/**
 * Send a command packet and wait for expected ACK command from printer (or timeout gracefully)
 */
async function sendCommandWaitAck(
    cmd: number,
    data: number[] | Uint8Array,
    expectedAckCmd: number | number[],
    timeoutMs = 350
): Promise<ParsedNiimbotPacket | null> {
    const waitPromise = waitForPacket(expectedAckCmd, timeoutMs);
    await sendRawPacket(buildNiimbotPacket(cmd, data));
    return waitPromise;
}

/**
 * Render a product barcode label directly at the exact dot-matrix resolution of NIIMBOT B2 Pro
 * and pack into 1-bit monochrome rows.
 */
function drawNiimbotLabelRegion(
    ctx: CanvasRenderingContext2D,
    product: Product,
    config: BarcodeLabelConfig,
    wCm: number,
    hCm: number,
    widthDots: number,
    heightDots: number,
    dotsPerMm: number
): void {
    const dotsPerCm = dotsPerMm * 10;

    const scaleFactor = config.fontScale === 'sm' ? 0.85 : config.fontScale === 'lg' ? 1.15 : 1.0;
    const minDim = Math.min(wCm, hCm);
    const isTiny = hCm <= 1.8 || wCm <= 2.8;

    // Proportional metrics tuned to fill the entire sticker fully
    // without leaving an empty bottom void
    const storeFontPt = Math.max(4.8, Math.round(minDim * (isTiny ? 2.4 : 2.7) * scaleFactor * 10) / 10);
    const nameFontPt = Math.max(6.0, Math.round(minDim * (isTiny ? 3.4 : 3.6) * scaleFactor * 10) / 10);
    const skuFontPt = Math.max(5.6, Math.round(minDim * (isTiny ? 3.0 : 3.5) * scaleFactor * 10) / 10);
    const metaFontPt = Math.max(5.0, Math.round(minDim * (isTiny ? 2.5 : 2.6) * scaleFactor * 10) / 10);
    const priceFontPt = Math.max(5.8, Math.round(minDim * (isTiny ? 3.2 : 3.6) * scaleFactor * 10) / 10);

    const ptToPx = (pt: number) => Math.max(8, Math.round(pt * 0.0352778 * dotsPerCm));
    const storeFontPx = ptToPx(storeFontPt);
    const skuFontPx = ptToPx(skuFontPt);
    const nameFontPx = ptToPx(nameFontPt);
    const metaFontPx = ptToPx(metaFontPt);
    const priceFontPx = ptToPx(priceFontPt);

    const weightText = product.weight_grams ? `${product.weight_grams}g` : '';
    const dimText = product.dimensions || '';
    const specsLine = [weightText, dimText].filter(Boolean).join(' • ');
    const priceText =
        product.selling_price && product.selling_price > 0
            ? `฿${product.selling_price.toLocaleString()}`
            : '';
    const hasBottomLine = Boolean(
        (config.showWeightAndDim && specsLine) || (config.showPrice && priceText)
    );

    // Padding calibrated to fill the physical sticker while preserving a ~1.1mm bottom safety margin
    const sidePadDots = Math.round((isTiny ? 0.08 : 0.12) * dotsPerCm);
    const topPadDots = Math.round((isTiny ? 0.025 : 0.06) * dotsPerCm);
    const bottomMarginDots = Math.max(isTiny ? 8 : 12, Math.round(0.11 * dotsPerCm));
    const printableBottomDots = Math.max(topPadDots + 20, heightDots - bottomMarginDots);

    const rawBottomRowFontH = Math.max(
        config.showPrice && priceText ? priceFontPx : 0,
        config.showWeightAndDim && specsLine ? metaFontPx : 0
    );
    const bottomRowFontH = rawBottomRowFontH > 0 ? Math.round(rawBottomRowFontH * 1.2) : 0;
    const dividerGap = Math.max(2, Math.round((isTiny ? 0.02 : 0.03) * dotsPerCm));
    const barcodeGapDots = Math.max(2, Math.round((isTiny ? 0.025 : 0.04) * dotsPerCm));

    const storeLineH = config.showStoreName ? Math.round(storeFontPx * 1.15) : 0;
    const skuLineH = config.showSkuText ? Math.round(skuFontPx * 1.15) : 0;
    const nameLineH = config.showStoneName ? Math.round(nameFontPx * 1.15) : 0;

    let barcodeH = 0;
    let barcodeY = 0;
    let skuY = 0;
    let dividerY = 0;
    let bottomY = 0;

    let curY = topPadDots;
    if (config.showStoreName) curY += storeLineH;
    if (config.showStoneName) curY += nameLineH;
    barcodeY = curY + (curY > topPadDots ? barcodeGapDots : 0);

    if (hasBottomLine) {
        bottomY = printableBottomDots - bottomRowFontH;
        dividerY = bottomY - dividerGap;
        skuY = config.showSkuText ? dividerY - dividerGap - skuLineH : dividerY - dividerGap;
        const maxBarcodeEnd = skuY - (config.showSkuText ? barcodeGapDots : 0);
        barcodeH = Math.max(12, maxBarcodeEnd - barcodeY);
    } else {
        skuY = config.showSkuText ? printableBottomDots - skuLineH : printableBottomDots;
        const maxBarcodeEnd = skuY - (config.showSkuText ? barcodeGapDots : 0);
        barcodeH = Math.max(12, maxBarcodeEnd - barcodeY);
    }

    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'top';

    const innerW = widthDots - sidePadDots * 2;
    const innerH = printableBottomDots - topPadDots;

    // QR-Left + Info-Right Layout
    if (config.codeFormat !== 'barcode') {
        const encodedQr = encodeQrCode(product.sku);
        const colGapDots = Math.max(6, Math.round((isTiny ? 0.08 : 0.14) * dotsPerCm));
        const maxQrSide = Math.max(24, Math.min(innerH, Math.round(innerW * 0.42)));
        const quiet = 1;
        const totalCells = encodedQr.size + quiet * 2;
        const cellPx = Math.max(1, Math.floor(maxQrSide / totalCells));
        const actualSide = cellPx * totalCells;
        const qrStartX = sidePadDots;
        const qrStartY = Math.round(topPadDots + (innerH - actualSide) / 2);

        for (let r = 0; r < encodedQr.size; r++) {
            for (let c = 0; c < encodedQr.size; c++) {
                if (encodedQr.modules[r][c]) {
                    ctx.fillRect(
                        qrStartX + (c + quiet) * cellPx,
                        qrStartY + (r + quiet) * cellPx,
                        cellPx,
                        cellPx
                    );
                }
            }
        }

        const rightX = qrStartX + actualSide + colGapDots;
        const rightW = Math.max(20, widthDots - sidePadDots - rightX);
        const displayName = product.stone_type || product.name;
        const lineGap = Math.max(2, Math.round((isTiny ? 0.02 : 0.04) * dotsPerCm));

        const wrapCanvasLines = (text: string, font: string, maxW: number): string[] => {
            ctx.font = font;
            const words = text.split(/\s+/).filter(Boolean);
            const lines: string[] = [];
            let current = '';
            for (const w of words) {
                const candidate = current ? `${current} ${w}` : w;
                if (ctx.measureText(candidate).width <= maxW || !current) {
                    current = candidate;
                } else {
                    lines.push(current);
                    current = w;
                }
            }
            if (current) lines.push(current);
            return lines.length > 0 ? lines : [text];
        };

        const items: Array<{ lines: string[]; font: string; lineH: number; dividerBefore?: boolean }> = [];
        const labelStoreName = (config.storeName || 'VIVIDA CRYSTAL').toUpperCase();
        if (config.showStoreName) {
            const f = `900 ${storeFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            items.push({ lines: [labelStoreName], font: f, lineH: storeLineH });
        }
        if (config.showStoneName && displayName) {
            const f = `800 ${nameFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            items.push({ lines: wrapCanvasLines(displayName, f, rightW), font: f, lineH: nameLineH });
        }
        if (config.showSkuText) {
            const f = `900 ${skuFontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            items.push({ lines: [product.sku], font: f, lineH: skuLineH });
        }
        if (config.showWeightAndDim && specsLine) {
            const f = `700 ${metaFontPx}px -apple-system, BlinkMacSystemFont, sans-serif`;
            ctx.font = f;
            const specLines =
                weightText && dimText && ctx.measureText(specsLine).width > rightW
                    ? [`${weightText} •`, ...wrapCanvasLines(dimText, f, rightW)]
                    : wrapCanvasLines(specsLine, f, rightW);
            items.push({
                lines: specLines,
                font: f,
                lineH: Math.round(metaFontPx * 1.15),
                dividerBefore: items.length > 0,
            });
        }
        if (config.showPrice && priceText) {
            const f = `900 ${priceFontPx}px -apple-system, BlinkMacSystemFont, sans-serif`;
            items.push({
                lines: [priceText],
                font: f,
                lineH: Math.round(priceFontPx * 1.15),
                dividerBefore: !(config.showWeightAndDim && specsLine) && items.length > 0,
            });
        }

        const totalBlockH = items.reduce(
            (sum, it, idx) =>
                sum + it.lines.length * it.lineH + (idx > 0 ? lineGap : 0) + (it.dividerBefore ? dividerGap * 2 : 0),
            0
        );
        let curRightY = Math.round(topPadDots + Math.max(0, (innerH - totalBlockH) / 2));

        ctx.textAlign = 'left';
        items.forEach((it, idx) => {
            if (idx > 0) curRightY += lineGap;
            if (it.dividerBefore) {
                curRightY += dividerGap;
                ctx.strokeStyle = '#000000';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(rightX, curRightY);
                ctx.lineTo(rightX + rightW, curRightY);
                ctx.stroke();
                curRightY += dividerGap;
            }
            ctx.font = it.font;
            it.lines.forEach((ln) => {
                ctx.fillText(ln, rightX, curRightY, rightW);
                curRightY += it.lineH;
            });
        });
        return;
    }

    ctx.textAlign = 'center';
    let textY = topPadDots;

    // Optional: Store Name (only if explicitly checked by user, placed above stone name)
    if (config.showStoreName) {
        ctx.font = `900 ${storeFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillText((config.storeName || 'VIVIDA CRYSTAL').toUpperCase(), widthDots / 2, textY, innerW);
        textY += storeLineH;
    }

    // 1. Stone Name (Primary header at the very top of label)
    if (config.showStoneName) {
        ctx.font = `800 ${nameFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillText(product.stone_type || product.name, widthDots / 2, textY, innerW);
        textY += nameLineH;
    }

    // 2. Crisp QR Code (default) or Code 128 Barcode Bars
    ctx.fillStyle = '#000000';
    if (config.codeFormat !== 'barcode') {
        const encodedQr = encodeQrCode(product.sku);
        const qrSide = Math.max(24, Math.min(barcodeH, Math.round(innerW * 0.96)));
        const quiet = 1;
        const totalCells = encodedQr.size + quiet * 2;
        const cellPx = Math.max(1, Math.floor(qrSide / totalCells));
        const actualSide = cellPx * totalCells;
        const qrStartX = Math.round((widthDots - actualSide) / 2);
        const qrStartY = Math.round(barcodeY + (barcodeH - actualSide) / 2);

        for (let r = 0; r < encodedQr.size; r++) {
            for (let c = 0; c < encodedQr.size; c++) {
                if (encodedQr.modules[r][c]) {
                    ctx.fillRect(
                        qrStartX + (c + quiet) * cellPx,
                        qrStartY + (r + quiet) * cellPx,
                        cellPx,
                        cellPx
                    );
                }
            }
        }
    } else {
        const encoded = encodeCode128B(product.sku);
        const barcodeW = Math.round(innerW * 0.96);
        const moduleW = barcodeW / encoded.totalModules;
        const barcodeStartX = Math.round((widthDots - barcodeW) / 2);

        encoded.bars.forEach((bar) => {
            const x1 = Math.round(barcodeStartX + bar.x * moduleW);
            const x2 = Math.round(barcodeStartX + (bar.x + bar.width) * moduleW);
            ctx.fillRect(x1, barcodeY, Math.max(1, x2 - x1), barcodeH);
        });
    }

    // 3. SKU Line
    if (config.showSkuText) {
        ctx.font = `900 ${skuFontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillText(product.sku, widthDots / 2, skuY, innerW);
    }

    // 4. Weight / Dimensions & Selling Price with Divider Line
    if (hasBottomLine) {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sidePadDots, dividerY);
        ctx.lineTo(widthDots - sidePadDots, dividerY);
        ctx.stroke();

        if (config.showWeightAndDim && config.showPrice && specsLine && priceText) {
            ctx.textAlign = 'left';
            ctx.font = `700 ${metaFontPx}px -apple-system, BlinkMacSystemFont, sans-serif`;
            ctx.fillText(specsLine, sidePadDots, bottomY, innerW * 0.62);

            ctx.textAlign = 'right';
            ctx.font = `900 ${priceFontPx}px -apple-system, BlinkMacSystemFont, sans-serif`;
            ctx.fillText(
                priceText,
                widthDots - sidePadDots,
                bottomY - Math.round((priceFontPx - metaFontPx) * 0.25)
            );
        } else {
            ctx.textAlign = 'center';
            const textToDraw = config.showPrice && priceText ? priceText : specsLine;
            const fPx = config.showPrice && priceText ? priceFontPx : metaFontPx;
            ctx.font = `800 ${fPx}px -apple-system, BlinkMacSystemFont, sans-serif`;
            ctx.fillText(textToDraw, widthDots / 2, bottomY, innerW);
        }
    }

}

/**
 * Render one physical sheet (widthCm × heightCm) to 1-bit rows.
 * `slots` = [product] for a normal label, or [top, bottom] for split-sheet mode (null = blank half).
 */
function encodeSheetToNiimbotRows(
    slots: (Product | null)[],
    config: BarcodeLabelConfig,
    dpi: 203 | 300
): {
    widthDots: number;
    heightDots: number;
    bytesPerRow: number;
    rows: Uint8Array[];
} {
    const dotsPerMm = dpi === 300 ? 300 / 25.4 : 8; // 11.8110236 dots/mm for 300 DPI
    const dotsPerCm = dotsPerMm * 10;
    const maxPrintheadMm = 48; // B2 Pro widthSetEnd = 48mm

    const wCm = Math.min(5.0, Math.max(1.5, Number(config.widthCm) || 5.0));
    const hCm = Math.min(15.0, Math.max(1.0, Number(config.heightCm) || 3.0));

    const labelWidthMm = Math.min(maxPrintheadMm, wCm * 10);
    const effectiveWCm = labelWidthMm / 10;
    const labelHeightMm = hCm * 10;

    const rawLabelDotsW = Math.round(labelWidthMm * dotsPerMm);
    const widthDots = Math.ceil(rawLabelDotsW / 8) * 8;
    const heightDots = Math.round(labelHeightMm * dotsPerMm);
    const bytesPerRow = widthDots / 8;

    const canvas = document.createElement('canvas');
    canvas.width = widthDots;
    canvas.height = heightDots;
    const ctx = canvas.getContext('2d')!;

    // Pure white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthDots, heightDots);

    // Offset calibration in dots (applied to the whole sheet)
    const offsetXDots = Math.round((Number(config.offsetXMm) || 0) * dotsPerMm);
    const offsetYDots = Math.round((Number(config.offsetYMm) || 0) * dotsPerMm);
    ctx.save();
    ctx.translate(offsetXDots, offsetYDots);

    const slotCount = Math.max(1, slots.length);
    const slotDots = Math.floor(heightDots / slotCount);
    const slotHCm = hCm / slotCount;

    slots.forEach((product, i) => {
        if (!product) return;
        ctx.save();

        if (slotCount === 2) {
            // Dynamic split-sheet layout:
            // Top sticker starts at 0.1 mm; bottom sticker starts at half sheet height (hCm / 2)
            const slotTopY = i === 0
                ? Math.round(0.01 * dotsPerCm)
                : Math.round((hCm / 2) * dotsPerCm);
            const slotHDots = Math.max(20, Math.round((slotHCm - 0.02) * dotsPerCm));
            const slotHCmEffective = slotHDots / dotsPerCm;

            ctx.translate(0, slotTopY);
            ctx.beginPath();
            ctx.rect(0, 0, widthDots, slotHDots);
            ctx.clip();
            drawNiimbotLabelRegion(ctx, product, config, effectiveWCm, slotHCmEffective, widthDots, slotHDots, dotsPerMm);
        } else {
            ctx.translate(0, i * slotDots);
            ctx.beginPath();
            ctx.rect(0, 0, widthDots, slotDots);
            ctx.clip();
            drawNiimbotLabelRegion(ctx, product, config, effectiveWCm, slotHCm, widthDots, slotDots, dotsPerMm);
        }

        ctx.restore();
    });

    ctx.restore();

    // Extract 1-bit packed monochrome rows
    const imgData = ctx.getImageData(0, 0, widthDots, heightDots).data;
    const rows: Uint8Array[] = [];

    for (let y = 0; y < heightDots; y++) {
        const rowBytes = new Uint8Array(bytesPerRow);
        for (let x = 0; x < widthDots; x++) {
            const idx = (y * widthDots + x) * 4;
            const r = imgData[idx];
            const g = imgData[idx + 1];
            const b = imgData[idx + 2];
            const a = imgData[idx + 3];

            const lum = a < 128 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b;
            if (lum < 175) {
                const byteIdx = x >> 3;
                const bitPos = 7 - (x & 7);
                rowBytes[byteIdx] |= 1 << bitPos;
            }
        }
        rows.push(rowBytes);
    }

    return { widthDots, heightDots, bytesPerRow, rows };
}

/**
 * Send StartPrint / jcSetPrintAllTime (0x01) with automatic protocol adaptation (V5 -> V6 -> V4 -> V3)
 * In libjcPrinterSdk.dylib:
 * - cPrinterV5::jcSetPrintAllTime sends 8 bytes: [pages_hi, pages_lo, 0, 0, 0, 0, pageColor(0), quality(0)]
 * - cPrinterV6::jcSetPrintAllTime sends 9 bytes: [pages_hi, pages_lo, 0, 0, 0, 0, pageColor(0), quality(0), flag(0)]
 * - cPrinterV4::jcSetPrintAllTime sends 7 bytes: [pages_hi, pages_lo, 0, 0, 0, 0, 0]
 * - cPrinterV3::jcSetPrintAllTime sends 1 byte:  [0x01]
 */
async function startNiimbotPrintJob(totalPages: number): Promise<void> {
    const hi = (totalPages >> 8) & 0xff;
    const lo = totalPages & 0xff;

    // cPrinterV6 / V4 / D110M_V4 (B21 Pro, B2 Pro, B1 Pro):
    // 9 bytes: [pages_hi, pages_lo, 0, 0, 0, 0, 0 (singleColor), speed=1, 0]
    // V5: 8 bytes: [pages_hi, pages_lo, 0, 0, 0, 0, 0, 0]
    // V4 legacy: 7 bytes: [pages_hi, pages_lo, 0, 0, 0, 0, 0]
    // V3: 1 byte: [0x01]
    const candidatePayloads: number[][] = isV4Protocol()
        ? [
              [hi, lo, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00],
              [hi, lo, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
              [hi, lo, 0x00, 0x00, 0x00, 0x00, 0x00],
              [0x01],
          ]
        : [
              [hi, lo, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
              [hi, lo, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00],
              [hi, lo, 0x00, 0x00, 0x00, 0x00, 0x00],
              [0x01],
          ];

    for (const payload of candidatePayloads) {
        const ack = await sendCommandWaitAck(0x01, payload, [0x02, 0xdb], 400);
        if (ack && ack.cmd === 0x02 && ack.data.length > 0 && ack.data[0] !== 0) {
            logTrace(`startNiimbotPrintJob accepted: len=${payload.length}`);
            return;
        }
    }

    // If notifications were not received (e.g. write-only characteristic), send first candidate payload and wait briefly
    logTrace(`startNiimbotPrintJob fallback send len=${candidatePayloads[0].length}`);
    await sendRawPacket(buildNiimbotPacket(0x01, candidatePayloads[0]));
    await sleep(80);
}

/**
 * Stream a single encoded page to the NIIMBOT B2 Pro printer
 * Matches cPrinterV6/V5 + packageOneColorData
 */
async function sendNiimbotPage(
    encoded: {
        widthDots: number;
        heightDots: number;
        bytesPerRow: number;
        rows: Uint8Array[];
    },
    quantity: number
): Promise<void> {
    const { widthDots, heightDots, bytesPerRow, rows } = encoded;
    const copies = Math.max(1, quantity);

    // 1. Strip trailing empty white rows at bottom of page (exact match to cPrinterV5::commitJob @ 0xff674)
    let effectiveHeight = heightDots;
    while (effectiveHeight > 0) {
        const r = rows[effectiveHeight - 1];
        let hasBlack = false;
        for (let i = 0; i < bytesPerRow; i++) {
            if (r[i] !== 0) {
                hasBlack = true;
                break;
            }
        }
        if (hasBlack) break;
        effectiveHeight--;
    }
    if (effectiveHeight === 0) {
        effectiveHeight = Math.min(30, heightDots);
    }

    // Report full physical label height in SetPageSize (0x13) and pad trailing blank rows with 0x84
    // so the final sheet always feeds completely to the bottom edge before PrintEnd (0xF3).
    const reportedPageHeight = Math.max(1, heightDots);
    const useV4 = isV4Protocol();
    logTrace(`sendNiimbotPage: w=${widthDots}, h=${heightDots}, eff=${effectiveHeight}, v4=${useV4}, copies=${copies}`);

    if (useV4) {
        // B21 Pro Workaround:
        // 1. The B21 Pro drops the first BLE packet after PrintStart (0x01).
        // Send a one-way PrintStatus (0xA3 [0x01]) packet to safely absorb the hardware drop, then pause 35ms.
        // DO NOT send PageStart (0x03) as V4 / D110M_V4 firmware does not use 0x03.
        await sendRawPacket(buildNiimbotPacket(0xa3, [0x01]));
        await sleep(35);

        // 2. SetPageSize / jcSetPageInfo (0x13):
        // 13 bytes for V4 / D110M_V4 / B21 Pro:
        // [rows_hi, rows_lo, cols_hi, cols_lo, copies_hi, copies_lo, 0, 0, 0, 0, 0, 0, 0]
        const basePageInfo = [
            (reportedPageHeight >> 8) & 0xff,
            reportedPageHeight & 0xff,
            (widthDots >> 8) & 0xff,
            widthDots & 0xff,
            (copies >> 8) & 0xff,
            copies & 0xff,
        ];
        const payload13 = [...basePageInfo, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
        let pageAck = await sendCommandWaitAck(0x13, payload13, [0x14, 0xdb], 450);
        logTrace(`SetPageSize 13-byte ACK: ${pageAck ? '0x' + pageAck.cmd.toString(16) + ' [' + Array.from(pageAck.data) + ']' : 'timeout'}`);

        // Fallback: If 13-byte was rejected or timed out, try 45-byte (official PC SDK cPrinterV6 with 32 zero bytes) or 6-byte (V5)
        if (!pageAck || pageAck.cmd === 0xdb || (pageAck.data.length > 0 && pageAck.data[0] === 0)) {
            const payload45 = new Uint8Array(45);
            payload45.set(payload13, 0);
            pageAck = await sendCommandWaitAck(0x13, payload45, [0x14, 0xdb], 400);
            logTrace(`SetPageSize 45-byte ACK: ${pageAck ? '0x' + pageAck.cmd.toString(16) : 'timeout'}`);

            if (!pageAck || pageAck.cmd === 0xdb || (pageAck.data.length > 0 && pageAck.data[0] === 0)) {
                pageAck = await sendCommandWaitAck(0x13, basePageInfo, [0x14, 0xdb], 350);
                logTrace(`SetPageSize 6-byte ACK: ${pageAck ? '0x' + pageAck.cmd.toString(16) : 'timeout'}`);
            }
        }
    } else {
        // 2. Legacy PageStart / jcSetPagePrint (0x03, [0x01]) -> expects 0x04
        await sendCommandWaitAck(0x03, [0x01], 0x04, 300);

        // 3. SetPageSize / jcSetPageInfo (0x13, 6-byte)
        const pageInfoAck = await sendCommandWaitAck(
            0x13,
            [
                (reportedPageHeight >> 8) & 0xff,
                reportedPageHeight & 0xff,
                (widthDots >> 8) & 0xff,
                widthDots & 0xff,
                (copies >> 8) & 0xff,
                copies & 0xff,
            ],
            0x14,
            350
        );

        // Fallback to 4-byte SetPageSize if printer NACKed 6-byte payload
        if (pageInfoAck && pageInfoAck.data.length > 0 && pageInfoAck.data[0] === 0) {
            await sendCommandWaitAck(
                0x13,
                [
                    (reportedPageHeight >> 8) & 0xff,
                    reportedPageHeight & 0xff,
                    (widthDots >> 8) & 0xff,
                    widthDots & 0xff,
                ],
                0x14,
                300
            );
        }
    }

    // 4. Package bitmap rows into run-length packets (exact match to Cb21Printer::commitJob in libjcPrinterSdk.dylib)
    // Run-length encoding collapses blank lines (0x84) and repeated lines (0x85)
    // - cnt0 = black pixels in x = 0..191   (bytes 0..23)
    // - cnt1 = black pixels in x = 192..383 (bytes 24..47)
    // - cnt2 = black pixels in x >= 384     (bytes 48..)
    const packets: Uint8Array[] = [];
    let y = 0;

    while (y < effectiveHeight) {
        const row = rows[y];
        let totalBits = 0;
        for (let i = 0; i < bytesPerRow; i++) {
            totalBits += popcount8(row[i]);
        }

        if (totalBits === 0) {
            let blankCount = 1;
            while (y + blankCount < effectiveHeight && blankCount < 250) {
                const nextRow = rows[y + blankCount];
                let nextHasBits = false;
                for (let i = 0; i < bytesPerRow; i++) {
                    if (nextRow[i] !== 0) {
                        nextHasBits = true;
                        break;
                    }
                }
                if (nextHasBits) break;
                blankCount++;
            }

            packets.push(
                buildNiimbotPacket(0x84, [
                    (y >> 8) & 0xff,
                    y & 0xff,
                    blankCount & 0xff,
                ])
            );
            y += blankCount;
        } else {
            let repeatCount = 1;
            while (y + repeatCount < effectiveHeight && repeatCount < 250) {
                const nextRow = rows[y + repeatCount];
                let identical = true;
                for (let i = 0; i < bytesPerRow; i++) {
                    if (nextRow[i] !== row[i]) {
                        identical = false;
                        break;
                    }
                }
                if (!identical) break;
                repeatCount++;
            }

            let cnt0 = 0;
            let cnt1 = 0;
            let cnt2 = 0;
            for (let i = 0; i < bytesPerRow; i++) {
                const bits = popcount8(row[i]);
                if (i < 24) cnt0 += bits;
                else if (i < 48) cnt1 += bits;
                else cnt2 += bits;
            }

            const payload = new Uint8Array(6 + bytesPerRow);
            payload[0] = (y >> 8) & 0xff;
            payload[1] = y & 0xff;
            payload[2] = cnt0 & 0xff;
            payload[3] = cnt1 & 0xff;
            payload[4] = cnt2 & 0xff;
            payload[5] = repeatCount & 0xff;
            payload.set(row, 6);

            packets.push(buildNiimbotPacket(0x85, payload));
            y += repeatCount;
        }
    }

    // Pad remaining trailing blank rows (effectiveHeight .. heightDots - 1) with 0x84 packets
    // so transmitted row count matches reportedPageHeight 100% and the last sheet feeds completely.
    while (y < reportedPageHeight) {
        const blankCount = Math.min(250, reportedPageHeight - y);
        packets.push(
            buildNiimbotPacket(0x84, [
                (y >> 8) & 0xff,
                y & 0xff,
                blankCount & 0xff,
            ])
        );
        y += blankCount;
    }

    logTrace(`sendNiimbotPage: packaged ${packets.length} packets for rows 0..${reportedPageHeight - 1} (content=${effectiveHeight})`);

    // 5. Send packets sequentially with paced delay & periodic BLE breather
    const paceMs = currentTransport === 'bluetooth' ? 12 : 2;
    for (let idx = 0; idx < packets.length; idx++) {
        await sendRawPacket(packets[idx]);
        await sleep(paceMs);
        if (currentTransport === 'bluetooth' && (idx + 1) % 40 === 0) {
            await sleep(25);
        }
    }

    // 6. PageEnd / jcSetPageTerminal (0xE3, [0x01]) -> expects 0xE4
    // Allow printhead line-buffer to finish burning bottom rows before sending page terminal
    await sleep(220);
    // V4 hardware feed and burn can take up to 2-3 seconds, allow up to 10000ms
    const pageEndAck = await sendCommandWaitAck(0xe3, [0x01], [0xe4, 0xdb], 10000);
    logTrace(`PageEnd 0xE3 ACK: ${pageEndAck ? '0x' + pageEndAck.cmd.toString(16) : 'timeout'}`);

    // 7. Wait for physical printhead to finish feeding/printing all copies (poll 0xA3 -> 0xB3)
    // Scale timeout proportionally with copies and require 2 consecutive confirmations
    // plus a short settle delay so PrintEnd (0xF3) never cuts off the bottom ~1cm of the last sheet.
    const maxWaitIterations = Math.max(18, Math.min(200, 14 * copies));
    let consecutiveDone = 0;
    for (let poll = 0; poll < maxWaitIterations; poll++) {
        await sleep(200);
        const statusPkt = await sendCommandWaitAck(0xa3, [0x01], [0xb3, 0xdb], 300);
        if (statusPkt && statusPkt.cmd === 0xb3 && statusPkt.data.length >= 2) {
            const printedCopies = (statusPkt.data[0] << 8) | statusPkt.data[1];
            if (printedCopies >= copies) {
                consecutiveDone++;
                if (consecutiveDone >= 2) {
                    break;
                }
            } else {
                consecutiveDone = 0;
            }
        }
    }
    await sleep(Math.min(1000, 400 + copies * 60));
}

/**
 * Print all selected barcode labels directly to NIIMBOT B2 Pro
 */
export async function printDirectToNiimbotB2Pro(
    items: NiimbotPrintQueueItem[],
    config: BarcodeLabelConfig,
    options?: {
        density?: number; // 1..5 (default 1)
        dpi?: 203 | 300;
        paperType?: 1 | 2 | 3;
        onProgress?: (current: number, total: number, statusText: string) => void;
    }
): Promise<void> {
    const validItems = items.filter((item) => item.copies > 0);
    if (validItems.length === 0) {
        throw new Error('กรุณาเลือกรายการที่ต้องการพิมพ์อย่างน้อย 1 ดวง');
    }

    const info = getNiimbotConnectionInfo();
    if (!info.connected) {
        await connectNiimbotBluetooth();
    }

    const density = Math.min(5, Math.max(1, options?.density ?? 1));
    const dpi = options?.dpi ?? currentDpi;

    // Lay out labels onto physical sheets (split mode packs 2 labels per sheet: top / bottom)
    const sheets = buildPrintSheets(validItems, config);

    // Group consecutive identical sheets so the printer can repeat them as copies
    const sheetGroups: { slots: (Product | null)[]; copies: number }[] = [];
    const sheetKey = (slots: (Product | null)[]) => slots.map((p) => (p ? p.id : '-')).join('|');
    sheets.forEach((slots) => {
        const last = sheetGroups[sheetGroups.length - 1];
        if (last && sheetKey(last.slots) === sheetKey(slots)) {
            last.copies += 1;
        } else {
            sheetGroups.push({ slots, copies: 1 });
        }
    });

    const totalPages = sheets.length;
    const unitLabel = config.splitSheet ? 'แผ่น' : 'ดวง';

    options?.onProgress?.(0, totalPages, 'กำลังเตรียมหัวพิมพ์ NIIMBOT B2 Pro...');

    // 1. Set Print Density (0x21 -> 0x31/0x22) & Label/Paper Type (0x23: 1=Gap, 2=BlackMark, 3=Continuous -> 0x33/0x24)
    const paperTypeByte = resolveNiimbotPaperType(
        options?.paperType ?? detectedRfidInfo?.paperType ?? config.paperType
    );
    await sendCommandWaitAck(0x21, [density], [0x31, 0x22], 350);
    await sendCommandWaitAck(0x23, [paperTypeByte], [0x33, 0x24], 350);

    // 2. StartJob / jcSetPrintAllTime (0x01 -> 0x02) with V4 9-byte / V5 8-byte payload
    await startNiimbotPrintJob(totalPages);

    let printedSoFar = 0;

    for (let i = 0; i < sheetGroups.length; i++) {
        const group = sheetGroups[i];
        const skuText = group.slots.map((p) => (p ? p.sku : 'ว่าง')).join(' / ');
        options?.onProgress?.(
            printedSoFar + 1,
            totalPages,
            `กำลังส่งพิมพ์ ${skuText} (${group.copies} ${unitLabel})...`
        );

        const encoded = encodeSheetToNiimbotRows(group.slots, config, dpi);
        await sendNiimbotPage(encoded, group.copies);
        printedSoFar += group.copies;

        options?.onProgress?.(
            printedSoFar,
            totalPages,
            `พิมพ์แล้ว ${printedSoFar}/${totalPages} ${unitLabel}`
        );
        await sleep(180);
    }

    // 3. PrintEnd / jcSetPrintTerminal (0xF3, [0x01] -> expects 0xF4)
    // Wait briefly so the final sheet completes physical feed/burn before closing the job
    await sleep(450);
    const printEndAck = await sendCommandWaitAck(0xf3, [0x01], [0xf4, 0xdb], 2500);
    logTrace(`PrintEnd 0xF3 ACK: ${printEndAck ? '0x' + printEndAck.cmd.toString(16) : 'timeout'}`);

    // B21 Pro post-print guard: send one-way Heartbeat (0xDC, [0x01]) to absorb trailing BLE drop
    try {
        await sendRawPacket(buildNiimbotPacket(0xdc, [0x01]));
        await sleep(40);
    } catch {
        // ignore
    }
}

/**
 * Print a physical calibration ruler (0 to 30 mm) directly to NIIMBOT B21
 * Allows the user to see the exact millimeter mark where thermal cutoff occurs on their machine.
 */
export async function printNiimbotRulerTest(options?: {
    dpi?: 203 | 300;
    density?: number;
    paperType?: 1 | 2 | 3;
    onProgress?: (msg: string) => void;
}): Promise<void> {
    const info = getNiimbotConnectionInfo();
    if (!info.connected) {
        await connectNiimbotBluetooth();
    }

    const dpi = options?.dpi ?? currentDpi;
    const density = Math.min(5, Math.max(1, options?.density ?? 1));
    const dotsPerMm = dpi === 300 ? 300 / 25.4 : 8;
    const widthMm = 40;
    const heightMm = 30;

    const rawLabelDotsW = Math.round(widthMm * dotsPerMm);
    const widthDots = Math.ceil(rawLabelDotsW / 8) * 8;
    const heightDots = Math.round(heightMm * dotsPerMm);
    const bytesPerRow = widthDots / 8;

    const canvas = document.createElement('canvas');
    canvas.width = widthDots;
    canvas.height = heightDots;
    const ctx = canvas.getContext('2d')!;

    // Pure white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthDots, heightDots);

    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(1, Math.round(dotsPerMm * 0.12));

    // Draw millimeter ruler tick marks down left & right edges
    for (let mm = 0; mm <= 30; mm++) {
        const y = Math.round(mm * dotsPerMm);
        if (y >= heightDots) break;

        const isMajor = mm % 5 === 0;
        const isCritical = mm >= 22;
        const tickLen = isMajor ? Math.round(dotsPerMm * 4.0) : Math.round(dotsPerMm * 2.0);

        // Left ticks
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(tickLen, y);
        ctx.stroke();

        // Right ticks
        ctx.beginPath();
        ctx.moveTo(widthDots - tickLen, y);
        ctx.lineTo(widthDots, y);
        ctx.stroke();

        if (isMajor || isCritical) {
            ctx.font = `bold ${Math.round(dotsPerMm * 1.7)}px sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(`${mm}`, tickLen + 3, y);

            ctx.textAlign = 'right';
            ctx.fillText(`${mm}`, widthDots - tickLen - 3, y);
        }
    }

    // Mid die-cut marker at 15.0 mm (matches split-sheet bottom slot start)
    const midY = Math.round(15.0 * dotsPerMm);
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(widthDots, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `bold ${Math.round(dotsPerMm * 1.8)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('---- รอยตัดกึ่งกลาง (15.0 mm) ----', widthDots / 2, midY);

    // Center content for Slot 1 (Top)
    ctx.textBaseline = 'top';
    ctx.font = `bold ${Math.round(dotsPerMm * 2.2)}px sans-serif`;
    ctx.fillText('ไม้บรรทัดวัดระยะพิมพ์ (ดวงบน)', widthDots / 2, Math.round(1.5 * dotsPerMm));
    ctx.font = `600 ${Math.round(dotsPerMm * 1.8)}px sans-serif`;
    ctx.fillText('Azurite • CAB-AZU-001', widthDots / 2, Math.round(5.5 * dotsPerMm));
    ctx.fillText('11g • 3.3x2.2 cm • ฿1,500', widthDots / 2, Math.round(9 * dotsPerMm));

    // Center content for Slot 2 (Bottom)
    ctx.font = `bold ${Math.round(dotsPerMm * 2.2)}px sans-serif`;
    ctx.fillText('ไม้บรรทัดวัดระยะพิมพ์ (ดวงล่าง)', widthDots / 2, Math.round(16.0 * dotsPerMm));
    ctx.font = `600 ${Math.round(dotsPerMm * 1.8)}px sans-serif`;
    ctx.fillText('Seraphinite • CAB-SER-002', widthDots / 2, Math.round(19.5 * dotsPerMm));
    ctx.fillText('5g • 3.3x2 cm • ฿850', widthDots / 2, Math.round(22.8 * dotsPerMm));

    ctx.font = `bold ${Math.round(dotsPerMm * 1.5)}px sans-serif`;
    ctx.fillText('▲ สังเกตตัวเลขสุดท้ายที่ยิงติด ▲', widthDots / 2, Math.round(25.5 * dotsPerMm));

    // Extract rows and send
    const imgData = ctx.getImageData(0, 0, widthDots, heightDots).data;
    const rows: Uint8Array[] = [];
    for (let y = 0; y < heightDots; y++) {
        const rowBytes = new Uint8Array(bytesPerRow);
        for (let x = 0; x < widthDots; x++) {
            const idx = (y * widthDots + x) * 4;
            const r = imgData[idx];
            const g = imgData[idx + 1];
            const b = imgData[idx + 2];
            const a = imgData[idx + 3];
            const lum = a < 128 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b;
            if (lum < 175) {
                rowBytes[x >> 3] |= 1 << (7 - (x & 7));
            }
        }
        rows.push(rowBytes);
    }

    options?.onProgress?.('กำลังส่งพิมพ์ไม้บรรทัดวัดระยะ (300 DPI)...');
    const paperTypeByte = resolveNiimbotPaperType(options?.paperType ?? detectedRfidInfo?.paperType);
    await sendCommandWaitAck(0x21, [density], [0x31, 0x22], 350);
    await sendCommandWaitAck(0x23, [paperTypeByte], [0x33, 0x24], 350);
    await startNiimbotPrintJob(1);
    await sendNiimbotPage({ widthDots, heightDots, bytesPerRow, rows }, 1);
    await sleep(100);
    const rulerEndAck = await sendCommandWaitAck(0xf3, [0x01], [0xf4, 0xdb], 600);
    logTrace(`Ruler PrintEnd 0xF3 ACK: ${rulerEndAck ? '0x' + rulerEndAck.cmd.toString(16) : 'timeout'}`);
    try {
        await sendRawPacket(buildNiimbotPacket(0xdc, [0x01]));
        await sleep(40);
    } catch {
        // ignore
    }
    options?.onProgress?.('พิมพ์ไม้บรรทัดสำเร็จ!');
}
