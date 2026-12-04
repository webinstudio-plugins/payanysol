/* QR Model 2, byte mode, error correction M. No network or DOM required. */
(() => {
  'use strict';
  // ISO block layout for versions 1–12: total codewords, block count, parity per block.
  const layouts = [
    [26, 1, 10], [44, 1, 16], [70, 1, 26], [100, 2, 18],
    [134, 2, 24], [172, 4, 16], [196, 4, 18], [242, 4, 22],
    [292, 5, 22], [346, 5, 26], [404, 5, 30], [466, 8, 22],
  ];
  const bit = (value, index) => (value >>> index) & 1;

  function multiply(a, b) {
    let result = 0;
    while (b) {
      if (b & 1) result ^= a;
      a = (a << 1) ^ (a & 128 ? 0x11d : 0);
      b >>>= 1;
    }
    return result;
  }

  function divisor(degree) {
    let coefficients = [1];
    let root = 1;
    for (let i = 0; i < degree; i++) {
      const next = [...coefficients, 0];
      coefficients.forEach((c, j) => { next[j + 1] ^= multiply(c, root); });
      coefficients = next;
      root = multiply(root, 2);
    }
    return coefficients;
  }

  function encode(text) {
    const bytes = new TextEncoder().encode(text);
    const utf8 = bytes.some(b => b >= 128);
    const index = layouts.findIndex(([total, blocks, parity], i) =>
      bytes.length * 8 + (utf8 ? 12 : 0) + 4 + (i < 9 ? 8 : 16) <= (total - blocks * parity) * 8);
    if (index === -1) throw new RangeError('This payment link is too long for a QR code.');
    const [total, count, parity] = layouts[index];
    const capacity = total - count * parity;
    const bits = [];
    function append(value, width) {
      for (let i = width - 1; i >= 0; i--) bits.push(bit(value, i));
    }
    if (utf8) { append(7, 4); append(26, 8); } // UTF-8 ECI
    append(4, 4);
    append(bytes.length, index < 9 ? 8 : 16);
    bytes.forEach(b => append(b, 8));
    append(0, Math.min(4, capacity * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      data.push(bits.slice(i, i + 8).reduce((value, b) => value * 2 + b, 0));
    }
    for (let i = 0; data.length < capacity; i++) data.push(i % 2 ? 0x11 : 0xec);
    const generator = divisor(parity);
    let offset = 0;
    const blocks = Array.from({ length: count }, (_, block) => {
      const length = Math.floor(capacity / count) + Number(block >= count - capacity % count);
      const chunk = data.slice(offset, offset += length);
      const remainder = [...chunk, ...Array(parity).fill(0)];
      for (let i = 0; i < length; i++) {
        const factor = remainder[i];
        generator.forEach((c, j) => { remainder[i + j] ^= multiply(c, factor); });
      }
      return { chunk, check: remainder.slice(length) };
    });
    const words = [];
    for (let i = 0; i < Math.ceil(capacity / count); i++) {
      for (const { chunk } of blocks) if (i < chunk.length) words.push(chunk[i]);
    }
    for (let i = 0; i < parity; i++) for (const b of blocks) words.push(b.check[i]);
    return { version: index + 1, words };
  }

  function format(matrix, mask) {
    const n = matrix.length;
    let rem = mask; // M has level bits 00.
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (bit(rem, 9) * 0x537);
    const info = ((mask << 10) | rem) ^ 0x5412;
    for (let i = 0; i < 8; i++) {
      matrix[i < 6 ? i : i + 1][8] = bit(info, i);
      matrix[8][n - 1 - i] = bit(info, i);
    }
    for (let i = 8; i < 15; i++) {
      matrix[8][i === 8 ? 7 : 14 - i] = bit(info, i);
      matrix[n - 15 + i][8] = bit(info, i);
    }
    matrix[n - 8][8] = 1;
  }

  function template(version) {
    const n = 17 + version * 4;
    const matrix = Array.from({ length: n }, () => Array(n).fill(-1));
    for (let i = 0; i < n; i++) matrix[6][i] = matrix[i][6] = 1 - (i % 2);
    function square(cx, cy, radius, dark) {
      for (let y = Math.max(0, cy - radius); y <= Math.min(n - 1, cy + radius); y++) {
        for (let x = Math.max(0, cx - radius); x <= Math.min(n - 1, cx + radius); x++) {
          matrix[y][x] = Number(dark(Math.max(Math.abs(cx - x), Math.abs(cy - y))));
        }
      }
    }
    for (const [x, y] of [[3, 3], [n - 4, 3], [3, n - 4]]) square(x, y, 4, d => d !== 2 && d !== 4);
    const centers = version < 7 ? [6, n - 7] : [6, (n - 1) / 2, n - 7];
    if (version > 1) for (const y of centers) for (const x of centers) {
      if ((y === 6 && (x === 6 || x === n - 7)) || (x === 6 && y === n - 7)) continue;
      square(x, y, 2, d => d !== 1);
    }
    format(matrix, 0);
    if (version >= 7) {
      let rem = version;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ (bit(rem, 11) * 0x1f25);
      const info = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const a = n - 11 + i % 3, b = Math.floor(i / 3);
        matrix[a][b] = matrix[b][a] = bit(info, i);
      }
    }
    return matrix;
  }

  const masks = [
    (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2,
    (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2,
    (x, y) => ((x + y) % 2 + x * y % 3) % 2,
  ];

  function penalty(matrix) {
    const n = matrix.length;
    let score = 0, dark = 0;
    function lineScore(line) {
      const runs = [n]; // Include the white quiet zone when checking finder-like ratios.
      let color = 0, length = 0;
      for (const module of line) {
        if (module !== color) { runs.push(0); length = 0; color = module; }
        runs[runs.length - 1]++;
        length++;
        if (length >= 5) score += length === 5 ? 3 : 1;
      }
      if (color === 1) runs.push(0);
      runs[runs.length - 1] += n;
      for (let i = 1; i + 5 < runs.length; i += 2) {
        const k = runs[i];
        if (runs[i + 1] !== k || runs[i + 2] !== 3 * k || runs[i + 3] !== k || runs[i + 4] !== k) continue;
        if (runs[i - 1] >= 4 * k && runs[i + 5] >= k) score += 40;
        if (runs[i + 5] >= 4 * k && runs[i - 1] >= k) score += 40;
      }
    }
    for (let y = 0; y < n; y++) {
      lineScore(matrix[y]);
      lineScore(matrix.map(row => row[y]));
      for (let x = 0; x < n; x++) {
        const c = matrix[y][x];
        dark += c;
        if (x && y && c === matrix[y][x - 1] && c === matrix[y - 1][x] && c === matrix[y - 1][x - 1]) score += 3;
      }
    }
    return score + Math.floor(Math.abs(dark * 20 / (n * n) - 10)) * 10;
  }

  window.renderQrSvg = function renderQrSvg(text, size = 216) {
    const { version, words } = encode(String(text));
    const base = template(version), n = base.length;
    let best, lowest = Infinity;
    masks.forEach((mask, id) => {
      const matrix = base.map(row => row.slice());
      let index = 0, upward = true;
      for (let right = n - 1; right > 0; right -= 2) {
        if (right === 6) right--;
        for (let step = 0; step < n; step++) {
          const y = upward ? n - 1 - step : step;
          for (let x = right; x >= right - 1; x--) {
            if (matrix[y][x] !== -1) continue;
            matrix[y][x] = bit(words[index >>> 3] || 0, 7 - index % 8) ^ Number(mask(x, y) === 0);
            index++;
          }
        }
        upward = !upward;
      }
      format(matrix, id);
      const score = penalty(matrix);
      if (score < lowest) { lowest = score; best = matrix; }
    });
    let path = '';
    best.forEach((row, y) => {
      for (let x = 0; x < n;) {
        if (!row[x]) { x++; continue; }
        const start = x;
        while (x < n && row[x]) x++;
        path += `M${start + 4} ${y + 4}h${x - start}v1h-${x - start}z`;
      }
    });
    const edge = Number.isFinite(size) && size > 0 ? size : 216;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${edge}" height="${edge}" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="Scannable Solana Pay QR code" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#0b1220" d="${path}"/></svg>`;
  };
})();
