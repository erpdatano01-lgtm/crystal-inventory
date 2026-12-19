import QRCode from 'qrcode';

// Standard Code 128 patterns (widths of alternating bars and spaces: B S B S B S, sum = 11; stop = 13)
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export interface BarcodeBar {
  x: number;
  width: number;
}

export interface EncodedBarcode {
  bars: BarcodeBar[];
  totalModules: number;
  cleanText: string;
}

/**
 * Encode an ASCII string into Code 128 Set B bar coordinates.
 * Automatically strips unsupported non-ASCII characters and falls back to 'CRY-001' if empty.
 */
export function encodeCode128B(rawText: string): EncodedBarcode {
  const cleanText =
    (rawText || '')
      .trim()
      .split('')
      .filter((ch) => {
        const code = ch.charCodeAt(0);
        return code >= 32 && code <= 126;
      })
      .join('') || 'CRY-001';

  const codes: number[] = [104]; // Start Code B
  let checksum = 104;

  for (let i = 0; i < cleanText.length; i++) {
    const val = cleanText.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }

  codes.push(checksum % 103);
  codes.push(106); // Stop Code

  const quietZone = 8;
  let cursor = quietZone;
  const bars: BarcodeBar[] = [];

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] || CODE128_PATTERNS[0];
    for (let i = 0; i < pattern.length; i++) {
      const w = Number(pattern[i]);
      if (i % 2 === 0) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
  }

  const totalModules = cursor + quietZone;
  return { bars, totalModules, cleanText };
}

/**
 * Generate a self-contained SVG string for HTML print windows
 */
export function generateBarcodeSvgString(text: string): string {
  const { bars, totalModules } = encodeCode128B(text);
  const rects = bars
    .map((b) => `<rect x="${b.x}" y="0" width="${b.width}" height="100" fill="#000000" />`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} 100" preserveAspectRatio="none" style="width:100%;height:100%;display:block;shape-rendering:crispEdges;">${rects}</svg>`;
}

export interface EncodedQrCode {
  size: number;
  modules: boolean[][];
  cleanText: string;
}

/**
 * Encode text into a synchronous QR Code module matrix (with Error Correction M).
 */
export function encodeQrCode(rawText: string): EncodedQrCode {
  const cleanText = (rawText || '').trim() || 'CRY-001';
  const qr = QRCode.create(cleanText, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const modules: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(Boolean(data[r * size + c]));
    }
    modules.push(row);
  }
  return { size, modules, cleanText };
}

/**
 * Generate a self-contained square QR Code SVG string for HTML print windows.
 */
export function generateQrSvgString(text: string): string {
  const { size, modules } = encodeQrCode(text);
  const quiet = 1;
  const viewSize = size + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" fill="#000000" />`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%;display:block;shape-rendering:crispEdges;">${rects.join('')}</svg>`;
}

export type CodeFormatType = 'qr' | 'barcode';
export type PrinterModelProfile = 'niimbot_b21_pro' | 'easyprint_es9920ew' | 'a4_sheet';
export type NiimbotPaperType = 1 | 2 | 3; // 1 = Gap, 2 = Black Mark, 3 = Continuous
export type StickerBackgroundType = 'white' | 'transparent';

export interface BarcodeLabelConfig {
  storeName?: string;
  codeFormat?: CodeFormatType;
  printerProfile: PrinterModelProfile;
  paperType: NiimbotPaperType;
  paperBackground: StickerBackgroundType;
  widthCm: number;
  heightCm: number;
  paperMode: 'roll' | 'a4';
  columnsPerRow: 1 | 2 | 3; // For EasyPrint multi-column sticker rolls
  columnGapCm: number; // Horizontal gap between columns in cm (default 0.2 cm = 2mm)
  offsetXMm: number; // Fine horizontal shift in mm (-5 to +5)
  offsetYMm: number; // Fine vertical shift in mm (-5 to +5)
  showStoreName: boolean;
  showStoneName: boolean;
  showWeightAndDim: boolean;
  showPrice: boolean;
  showSkuText: boolean;
  fontScale: 'sm' | 'md' | 'lg';
  /**
   * Split-sheet mode: 1 physical sticker (widthCm × heightCm, e.g. 4×3 cm) is die-cut
   * into 2 stacked labels (top / bottom), each widthCm × heightCm/2 (e.g. 4×1.5 cm).
   */
  splitSheet: boolean;
  /** 'both' = 2 codes per sheet (top then bottom), 'top' / 'bottom' = 1 code per sheet in that slot */
  splitMode: SplitSheetMode;
}

export type SplitSheetMode = 'both' | 'top' | 'bottom';

export const DEFAULT_BARCODE_CONFIG: BarcodeLabelConfig = {
  codeFormat: 'qr',
  printerProfile: 'niimbot_b21_pro',
  paperType: 1,
  paperBackground: 'white',
  widthCm: 5.0,
  heightCm: 3.0,
  paperMode: 'roll',
  columnsPerRow: 1,
  columnGapCm: 0.2,
  offsetXMm: 0,
  offsetYMm: 0,
  showStoreName: false,
  showStoneName: true,
  showWeightAndDim: true,
  showPrice: true,
  showSkuText: true,
  fontScale: 'md',
  splitSheet: false,
  splitMode: 'both',
};

export interface BarcodePresetItem {
  label: string;
  desc: string;
  widthCm: number;
  heightCm: number;
  printer: PrinterModelProfile | 'both';
  columnsPerRow?: 1 | 2 | 3;
  splitSheet?: boolean;
}

/** Height (cm) of a single printed label slot (half of the sheet when split mode is on) */
export function getLabelSlotHeightCm(config: Pick<BarcodeLabelConfig, 'heightCm' | 'splitSheet'>): number {
  const h = Number(config.heightCm) || 3.0;
  return config.splitSheet ? Math.round((h / 2) * 100) / 100 : h;
}

/**
 * Lay out the print queue onto physical sheets.
 * - Normal mode: every label = 1 sheet → [product]
 * - Split mode:  every sheet = [top, bottom] (null = leave that half blank)
 */
export function buildPrintSheets<P>(
  items: { product: P; copies: number }[],
  config: Pick<BarcodeLabelConfig, 'splitSheet' | 'splitMode'>
): (P | null)[][] {
  const flat: P[] = [];
  items.forEach(({ product, copies }) => {
    for (let c = 0; c < copies; c++) flat.push(product);
  });

  if (!config.splitSheet) return flat.map((p) => [p]);

  if (config.splitMode === 'top') return flat.map((p) => [p, null]);
  if (config.splitMode === 'bottom') return flat.map((p) => [null, p]);

  const sheets: (P | null)[][] = [];
  for (let i = 0; i < flat.length; i += 2) {
    sheets.push([flat[i], flat[i + 1] ?? null]);
  }
  return sheets;
}

export const BARCODE_SIZE_PRESETS: BarcodePresetItem[] = [
  {
    label: '4.0 × 3.0 cm แบ่ง 2 ดวง',
    desc: 'แผ่นเดียวแบ่งบน/ล่าง ดวงละ 4×1.5 cm',
    widthCm: 4.0,
    heightCm: 3.0,
    printer: 'both',
    columnsPerRow: 1,
    splitSheet: true,
  },
  // NIIMBOT B2 Pro Presets (Max width 5.0 cm, 300 DPI)
  {
    label: '5.0 × 3.0 cm',
    desc: 'ม้วนมาตรฐานคู่ตัว NIIMBOT B2 Pro (50×30 mm)',
    widthCm: 5.0,
    heightCm: 3.0,
    printer: 'both',
    columnsPerRow: 1,
  },
  {
    label: '4.0 × 3.0 cm',
    desc: 'สติกเกอร์ขนาดกลาง ยอดนิยม (40×30 mm)',
    widthCm: 4.0,
    heightCm: 3.0,
    printer: 'both',
    columnsPerRow: 1,
  },
  {
    label: '4.0 × 2.0 cm',
    desc: 'สติกเกอร์ทรงแคบติดถุงซิป/ตลับ (40×20 mm)',
    widthCm: 4.0,
    heightCm: 2.0,
    printer: 'niimbot_b21_pro',
    columnsPerRow: 1,
  },
  {
    label: '3.0 × 2.0 cm',
    desc: 'สติกเกอร์จิ๋วติดหินชิ้นเล็ก (30×20 mm)',
    widthCm: 3.0,
    heightCm: 2.0,
    printer: 'both',
    columnsPerRow: 1,
  },
  {
    label: '3.0 × 2.5 cm',
    desc: 'ป้ายห้อยจิวเวลรี่ / T-Tag (30×25 mm)',
    widthCm: 3.0,
    heightCm: 2.5,
    printer: 'niimbot_b21_pro',
    columnsPerRow: 1,
  },
  {
    label: '5.0 × 5.0 cm',
    desc: 'สติกเกอร์ทรงจัตุรัส NIIMBOT B2 Pro (50×50 mm)',
    widthCm: 5.0,
    heightCm: 5.0,
    printer: 'niimbot_b21_pro',
    columnsPerRow: 1,
  },

  // EasyPrint ES-9920EW Specific Presets (Supports up to 10.8 cm width & Multi-column)
  {
    label: '3.2 × 2.5 cm (1 ตอน)',
    desc: 'สติกเกอร์บาร์โค้ดมาตรฐาน 1 แถว (32×25 mm)',
    widthCm: 3.2,
    heightCm: 2.5,
    printer: 'easyprint_es9920ew',
    columnsPerRow: 1,
  },
  {
    label: '3.2 × 2.5 cm (3 ตอนเรียง)',
    desc: 'สติกเกอร์บาร์โค้ด 3 ดวงเรียงต่อแถว (ES-9920EW)',
    widthCm: 3.2,
    heightCm: 2.5,
    printer: 'easyprint_es9920ew',
    columnsPerRow: 3,
  },
  {
    label: '4.0 × 2.5 cm (2 ตอนคู่)',
    desc: 'สติกเกอร์บาร์โค้ด 2 ดวงคู่ต่อแถว (ES-9920EW)',
    widthCm: 4.0,
    heightCm: 2.5,
    printer: 'easyprint_es9920ew',
    columnsPerRow: 2,
  },
  {
    label: '6.0 × 4.0 cm',
    desc: 'สติกเกอร์ป้ายใหญ่ติดกล่องหิน (60×40 mm)',
    widthCm: 6.0,
    heightCm: 4.0,
    printer: 'easyprint_es9920ew',
    columnsPerRow: 1,
  },
  {
    label: '10.0 × 7.5 cm',
    desc: 'ป้ายขนาดใหญ่พิเศษ EasyPrint (100×75 mm)',
    widthCm: 10.0,
    heightCm: 7.5,
    printer: 'easyprint_es9920ew',
    columnsPerRow: 1,
  },
];

const LS_BARCODE_CONFIG_KEY = 'vivida_barcode_config_v2';

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function getSavedBarcodeConfig(): BarcodeLabelConfig {
  if (typeof window === 'undefined') return DEFAULT_BARCODE_CONFIG;
  try {
    const raw = localStorage.getItem(LS_BARCODE_CONFIG_KEY);
    if (!raw) return DEFAULT_BARCODE_CONFIG;
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return DEFAULT_BARCODE_CONFIG;
    }

    const validProfiles: PrinterModelProfile[] = ['niimbot_b21_pro', 'easyprint_es9920ew', 'a4_sheet'];
    const printerProfile = validProfiles.includes(parsed.printerProfile)
      ? (parsed.printerProfile as PrinterModelProfile)
      : DEFAULT_BARCODE_CONFIG.printerProfile;

    const paperMode: 'roll' | 'a4' =
      parsed.paperMode === 'roll' || parsed.paperMode === 'a4'
        ? parsed.paperMode
        : DEFAULT_BARCODE_CONFIG.paperMode;

    const fontScale: 'sm' | 'md' | 'lg' =
      parsed.fontScale === 'sm' || parsed.fontScale === 'md' || parsed.fontScale === 'lg'
        ? parsed.fontScale
        : DEFAULT_BARCODE_CONFIG.fontScale;

    const paperType: NiimbotPaperType =
      parsed.paperType === 1 || parsed.paperType === 2 || parsed.paperType === 3
        ? parsed.paperType
        : DEFAULT_BARCODE_CONFIG.paperType;

    const paperBackground: StickerBackgroundType =
      parsed.paperBackground === 'transparent' || parsed.paperBackground === 'white'
        ? parsed.paperBackground
        : DEFAULT_BARCODE_CONFIG.paperBackground;

    return {
      printerProfile,
      paperType,
      paperBackground,
      widthCm: clampNumber(parsed.widthCm, 1.5, 12, DEFAULT_BARCODE_CONFIG.widthCm),
      heightCm: clampNumber(parsed.heightCm, 1.0, 15, DEFAULT_BARCODE_CONFIG.heightCm),
      paperMode,
      columnsPerRow:
        parsed.columnsPerRow === 2 || parsed.columnsPerRow === 3 ? parsed.columnsPerRow : 1,
      columnGapCm: clampNumber(parsed.columnGapCm, 0, 2, DEFAULT_BARCODE_CONFIG.columnGapCm),
      offsetXMm: clampNumber(parsed.offsetXMm, -5, 5, DEFAULT_BARCODE_CONFIG.offsetXMm),
      offsetYMm: clampNumber(parsed.offsetYMm, -5, 5, DEFAULT_BARCODE_CONFIG.offsetYMm),
      showStoreName:
        typeof parsed.showStoreName === 'boolean'
          ? parsed.showStoreName
          : DEFAULT_BARCODE_CONFIG.showStoreName,
      showStoneName:
        typeof parsed.showStoneName === 'boolean'
          ? parsed.showStoneName
          : DEFAULT_BARCODE_CONFIG.showStoneName,
      showWeightAndDim:
        typeof parsed.showWeightAndDim === 'boolean'
          ? parsed.showWeightAndDim
          : DEFAULT_BARCODE_CONFIG.showWeightAndDim,
      showPrice:
        typeof parsed.showPrice === 'boolean' ? parsed.showPrice : DEFAULT_BARCODE_CONFIG.showPrice,
      showSkuText:
        typeof parsed.showSkuText === 'boolean'
          ? parsed.showSkuText
          : DEFAULT_BARCODE_CONFIG.showSkuText,
      fontScale,
      splitSheet: Boolean(parsed.splitSheet),
      splitMode:
        parsed.splitMode === 'top' || parsed.splitMode === 'bottom' ? parsed.splitMode : 'both',
    };
  } catch {
    return DEFAULT_BARCODE_CONFIG;
  }
}

export function saveBarcodeConfig(config: BarcodeLabelConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LS_BARCODE_CONFIG_KEY, JSON.stringify(config));
  } catch (e) {
    console.warn('Failed to save barcode config:', e);
  }
}

const LS_NIIMBOT_DENSITY_KEY = 'vivida_niimbot_density';
const LS_NIIMBOT_DPI_KEY = 'vivida_niimbot_dpi';

export function getSavedNiimbotDensity(): number {
  if (typeof window === 'undefined') return 1;
  try {
    const saved = localStorage.getItem(LS_NIIMBOT_DENSITY_KEY);
    if (saved) {
      const val = Number(saved);
      if (Number.isInteger(val) && val >= 1 && val <= 5) return val;
    }
  } catch {}
  return 1;
}

export function saveNiimbotDensity(density: number): void {
  if (typeof window === 'undefined') return;
  const clamped = Math.min(5, Math.max(1, Math.round(density)));
  try {
    localStorage.setItem(LS_NIIMBOT_DENSITY_KEY, String(clamped));
  } catch {}
}

export function getSavedNiimbotDpi(): 203 | 300 {
  if (typeof window === 'undefined') return 300;
  try {
    const saved = localStorage.getItem(LS_NIIMBOT_DPI_KEY);
    if (saved === '203' || saved === '300') {
      return Number(saved) as 203 | 300;
    }
  } catch {}
  return 300;
}

export function saveNiimbotDpi(dpi: 203 | 300): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LS_NIIMBOT_DPI_KEY, String(dpi));
  } catch {}
}

const LS_NIIMBOT_ROLL_MEMORY_KEY = 'vivida_niimbot_roll_memory_v1';

export type RememberedNiimbotRoll = Partial<
  Pick<BarcodeLabelConfig, 'widthCm' | 'heightCm' | 'splitSheet' | 'paperType' | 'paperBackground'>
>;

export function getNiimbotRollMemoryKey(rfid?: { uuid?: string; barcode?: string } | null): string {
  if (rfid?.uuid) return `rfid:${rfid.uuid}`;
  if (rfid?.barcode) return `barcode:${rfid.barcode}`;
  return 'no_rfid_default';
}

export function hasConfiguredNiimbotRoll(rollKey: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(LS_NIIMBOT_ROLL_MEMORY_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed && typeof parsed === 'object' && parsed[rollKey]);
  } catch {
    return false;
  }
}

export function getRememberedNiimbotRollConfig(rollKey: string): RememberedNiimbotRoll | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LS_NIIMBOT_ROLL_MEMORY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const entry = parsed && typeof parsed === 'object' ? parsed[rollKey] : null;
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      return entry as RememberedNiimbotRoll;
    }
  } catch {}
  return null;
}

export function markNiimbotRollConfigured(rollKey: string, savedPatch?: RememberedNiimbotRoll): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(LS_NIIMBOT_ROLL_MEMORY_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const next = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    next[rollKey] = savedPatch ? { ...savedPatch } : true;
    localStorage.setItem(LS_NIIMBOT_ROLL_MEMORY_KEY, JSON.stringify(next));
  } catch {}
}
