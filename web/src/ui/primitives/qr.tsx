type VersionSpec = {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
};

// ISO/IEC 18004 Table 9 — ECC Level L, Versions 1–6 (up to 134 UTF-8 bytes in byte mode).
const VERSIONS: readonly VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecPerBlock: 7, blocks: 1 },
  { version: 2, size: 25, dataCodewords: 34, ecPerBlock: 10, blocks: 1 },
  { version: 3, size: 29, dataCodewords: 55, ecPerBlock: 15, blocks: 1 },
  { version: 4, size: 33, dataCodewords: 80, ecPerBlock: 20, blocks: 1 },
  { version: 5, size: 37, dataCodewords: 108, ecPerBlock: 26, blocks: 1 },
  { version: 6, size: 41, dataCodewords: 136, ecPerBlock: 18, blocks: 2 },
];

// BCH(15, 5) format info for ECC-L (01) + Mask 0 (000), XORed with 0x5412.
const FORMAT_L_MASK0 = 0x77c4;
const QUIET_ZONE = 4;

function gfMul(a: number, b: number): number {
  let result = 0;
  let x = a;
  let y = b;
  while (y > 0) {
    if (y & 1) result ^= x;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
    y >>= 1;
  }
  return result;
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
    root = gfMul(root, 2);
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function encodeCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8); // 8-bit character count for versions 1–9
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

  const capacityBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < terminator; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    data[byteIdx] = b;
    byteIdx += 1;
  }
  const padBytes = [0xec, 0x11];
  for (let p = 0; byteIdx < spec.dataCodewords; p += 1, byteIdx += 1) {
    data[byteIdx] = padBytes[p & 1];
  }

  const blockSize = spec.dataCodewords / spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = data.subarray(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
  }

  const total = new Uint8Array(spec.dataCodewords + spec.ecPerBlock * spec.blocks);
  let out = 0;
  for (let i = 0; i < blockSize; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) total[out++] = dataBlocks[b][i];
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) total[out++] = ecBlocks[b][i];
  }
  return total;
}

function buildMatrix(value: string): { size: number; modules: Uint8Array } | null {
  const bytes = new TextEncoder().encode(value);
  const spec = VERSIONS.find((entry) => bytes.length <= entry.dataCodewords - 2);
  if (!spec) return null;

  const n = spec.size;
  const modules = new Uint8Array(n * n);
  const reserved = new Uint8Array(n * n);

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    modules[r * n + c] = dark ? 1 : 0;
    reserved[r * n + c] = 1;
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const inBounds = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        setFn(top + dr, left + dc, inBounds && (dist === 0 || dist === 1 || dist === 3));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  for (let i = 8; i < n - 8; i += 1) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  if (spec.version >= 2) {
    const center = n - 7;
    for (let dr = -2; dr <= 2; dr += 1) {
      for (let dc = -2; dc <= 2; dc += 1) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFn(center + dr, center + dc, dist !== 1);
      }
    }
  }

  // Dark module and format information copies (bits 14..0).
  setFn(n - 8, 8, true);
  const formatBit = (bit: number) => ((FORMAT_L_MASK0 >> bit) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) setFn(8, i, formatBit(14 - i));
  setFn(8, 7, formatBit(8));
  setFn(8, 8, formatBit(7));
  setFn(7, 8, formatBit(6));
  for (let i = 0; i <= 5; i += 1) setFn(5 - i, 8, formatBit(5 - i));
  for (let i = 0; i <= 6; i += 1) setFn(n - 1 - i, 8, formatBit(14 - i));
  for (let i = 0; i <= 7; i += 1) setFn(8, n - 8 + i, formatBit(7 - i));

  const codewords = encodeCodewords(bytes, spec);
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step += 1) {
      const r = upward ? n - 1 - step : step;
      for (let offset = 0; offset < 2; offset += 1) {
        const c = right - offset;
        const pos = r * n + c;
        if (reserved[pos]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
        if ((r + c) % 2 === 0) dark = !dark;
        modules[pos] = dark ? 1 : 0;
      }
    }
    upward = !upward;
  }

  return { size: n, modules };
}

export function QrCode({
  value,
  size = 168,
  label = 'Pairing QR code',
}: {
  value: string;
  size?: number;
  label?: string;
}): React.JSX.Element {
  const matrix = buildMatrix(value);
  if (!matrix) {
    return (
      <div
        role="img"
        aria-label={`${label} unavailable`}
        style={{ width: size, height: size }}
        className="grid place-items-center rounded-md border border-line bg-paper p-3 text-center text-xs text-muted"
      >
        Link too long for compact QR code. Enter the 8-digit code instead.
      </div>
    );
  }

  const total = matrix.size + QUIET_ZONE * 2;
  const segments: string[] = [];
  for (let r = 0; r < matrix.size; r += 1) {
    let runStart = -1;
    for (let c = 0; c <= matrix.size; c += 1) {
      const dark = c < matrix.size && matrix.modules[r * matrix.size + c] === 1;
      if (dark && runStart === -1) {
        runStart = c;
      } else if (!dark && runStart !== -1) {
        segments.push(
          `M${runStart + QUIET_ZONE},${r + QUIET_ZONE}h${c - runStart}v1h-${c - runStart}z`,
        );
        runStart = -1;
      }
    }
  }

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className="block rounded-md border border-line"
    >
      <rect width={total} height={total} fill="#ffffff" />
      <path d={segments.join('')} fill="#173b50" />
    </svg>
  );
}
