/**
 * Exact OpenCV-compatible ArUco Marker Generator (DICT_4X4_50 & DICT_5X5_50).
 *
 * Bit tables extracted directly from `cv2.aruco.getPredefinedDictionary` so
 * markers generated client-side (SVG preview, A4 1:1 print sheet, 300 DPI PNG)
 * are 100% bit-for-bit identical to OpenCV's detector — with zero backend
 * dependency (works seamlessly on Vercel, localhost, and offline).
 */

export type PrintableArucoDict = 'DICT_4X4_50' | 'DICT_5X5_50';

// Row-major packed bits (1 = white, 0 = black) for inner NxN data cells
export const ARUCO_BITS: Record<PrintableArucoDict, readonly number[]> = {
  DICT_4X4_50: [
    46386, 3994, 13101, 39238, 21662, 31181, 40494, 50418, 65242, 53078,
    63889, 4519, 3767, 10767, 9393, 9790, 18021, 26112, 27742, 30383,
    34443, 45099, 52437, 56706, 65095, 38001, 44260, 42324, 8483, 13423,
    17429, 22450, 40655, 61643, 2222, 2345, 6261, 1279, 3574, 7258,
    5912, 10792, 12940, 14514, 9448, 12011, 11583, 19300, 20526, 20499,
  ],
  DICT_5X5_50: [
    21344956, 1836774, 28249821, 17012215, 28226852, 30672941, 13883372, 14816363, 17654066, 20004773,
    20770307, 27450048, 31861521, 6189414, 33356968, 5366655, 9938776, 12493423, 16141764, 17178088,
    19782261, 22078528, 23792801, 12194526, 27054115, 27629938, 29609611, 2245190, 3905138, 2368059,
    2570094, 3573875, 4247758, 4893384, 4604858, 8024042, 10062508, 8573185, 10136861, 8797298,
    11348005, 10825630, 14174711, 12782041, 14319153, 15295098, 15317399, 16336902, 16093477, 16168919,
  ],
};

/**
 * Returns full `(side + 2) x (side + 2)` matrix including the 1-cell solid black border.
 * Cell value: `0` = black, `1` = white.
 */
export function getArucoMatrix(
  dictionary: PrintableArucoDict,
  markerId: number
): (0 | 1)[][] {
  const safeId = Math.max(0, Math.min(49, Math.floor(markerId || 0)));
  const side = dictionary === 'DICT_5X5_50' ? 5 : 4;
  const total = side + 2;
  const packed = ARUCO_BITS[dictionary][safeId];
  const totalBits = side * side;

  const grid: (0 | 1)[][] = [];
  for (let r = 0; r < total; r++) {
    const row: (0 | 1)[] = [];
    for (let c = 0; c < total; c++) {
      if (r === 0 || c === 0 || r === total - 1 || c === total - 1) {
        row.push(0); // Solid black outer border required by ArUco
      } else {
        const bitIdx = (r - 1) * side + (c - 1);
        const shift = totalBits - 1 - bitIdx;
        row.push(((packed >>> shift) & 1) as 0 | 1);
      }
    }
    grid.push(row);
  }
  return grid;
}

/**
 * Build a crisp, print-exact SVG markup string where the BLACK square has
 * exact physical size `sizeMm x sizeMm` surrounded by a clean white quiet zone.
 */
export function buildArucoSvgString(
  dictionary: PrintableArucoDict,
  markerId: number,
  sizeMm: number
): string {
  const grid = getArucoMatrix(dictionary, markerId);
  const cells = grid.length; // 6 for 4x4, 7 for 5x5
  const quietCells = 1.25; // generous white quiet zone for reliable detection
  const vbSize = cells + quietCells * 2;
  const totalMm = Number((sizeMm * (vbSize / cells)).toFixed(3));

  const whiteRects: string[] = [];
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      if (grid[r][c] === 1) {
        // Overlap by 0.015 to avoid hairline anti-alias seams between adjacent white cells
        whiteRects.push(
          `<rect x="${(quietCells + c - 0.008).toFixed(3)}" y="${(quietCells + r - 0.008).toFixed(3)}" width="1.016" height="1.016" fill="#ffffff"/>`
        );
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbSize} ${vbSize}" width="${totalMm}mm" height="${totalMm}mm" shape-rendering="crispEdges">
  <rect x="0" y="0" width="${vbSize}" height="${vbSize}" fill="#ffffff"/>
  <rect x="${quietCells}" y="${quietCells}" width="${cells}" height="${cells}" fill="#000000"/>
  ${whiteRects.join('\n  ')}
</svg>`;
}

/**
 * Render a pixel-perfect 300 DPI PNG in the browser and trigger download.
 * Works completely client-side (no backend required).
 */
export function downloadArucoPngClient(
  dictionary: PrintableArucoDict,
  markerId: number,
  sizeMm: number,
  dpi = 300
): void {
  const safeId = Math.max(0, Math.min(49, Math.floor(markerId || 0)));
  const grid = getArucoMatrix(dictionary, safeId);
  const cells = grid.length;

  const rawSquarePx = Math.max(240, Math.round((sizeMm / 25.4) * dpi));
  const cellPx = Math.max(40, Math.round(rawSquarePx / cells));
  const squarePx = cellPx * cells;
  const borderPx = Math.round(squarePx * 0.22);
  const totalPx = squarePx + borderPx * 2;

  const canvas = document.createElement('canvas');
  canvas.width = totalPx;
  canvas.height = totalPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // White background & quiet zone
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, totalPx, totalPx);

  // Subtle outer cut frame
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = 2;
  ctx.strokeRect(3, 3, totalPx - 6, totalPx - 6);

  // Solid black marker square
  ctx.fillStyle = '#000000';
  ctx.fillRect(borderPx, borderPx, squarePx, squarePx);

  // White data cells
  ctx.fillStyle = '#ffffff';
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      if (grid[r][c] === 1) {
        ctx.fillRect(borderPx + c * cellPx, borderPx + r * cellPx, cellPx, cellPx);
      }
    }
  }

  // Footer caption inside bottom margin (outside quiet zone)
  ctx.fillStyle = '#52525b';
  const fontSize = Math.max(12, Math.round(squarePx * 0.042));
  ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `${dictionary} ID:${safeId} | ${sizeMm}x${sizeMm}mm (Black Square)`,
    totalPx / 2,
    totalPx - Math.round(borderPx * 0.42)
  );

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `crystal-aruco-${dictionary.toLowerCase()}-id${safeId}-${Math.round(sizeMm)}mm.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }, 'image/png');
}
