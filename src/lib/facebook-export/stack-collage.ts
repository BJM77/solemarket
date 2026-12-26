export interface CollageItem {
  id: string;
  title: string;
  price: number;
  imageUrl: string;
}

async function loadProxiedImage(url: string): Promise<HTMLImageElement> {
  const proxied = `/api/listings/image-proxy?url=${encodeURIComponent(url)}`;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = proxied;
  });
}

/**
 * Generates a 1080px-wide branded collage image (2x2 for 2-4 cards, 3x3 for 5-9 cards)
 * entirely in the browser using HTML5 canvas ($0 server compute, $0 AI tokens).
 */
export async function generateStackCollage(
  items: CollageItem[],
  storeLabel: string
): Promise<Blob> {
  const slice = items.slice(0, 9);
  const cols = slice.length <= 4 ? 2 : 3;
  const rows = Math.ceil(slice.length / cols);

  const W = 1080;
  const headerH = 84;
  const footerH = 72;
  const pad = 20;
  const gap = 16;

  const cellW = Math.floor((W - pad * 2 - gap * (cols - 1)) / cols);
  const cellH = Math.round(cellW * (7 / 5)); // 5:7 trading card aspect ratio
  const H = headerH + pad + rows * cellH + (rows - 1) * gap + pad + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 32px system-ui, -apple-system, sans-serif';
  ctx.fillText(storeLabel.toUpperCase(), pad, 54);
  ctx.fillStyle = '#f26c0d';
  ctx.font = '800 22px system-ui, -apple-system, sans-serif';
  const countText = `${slice.length} LISTINGS · AUD`;
  ctx.fillText(countText, W - pad - ctx.measureText(countText).width, 52);

  // Load & draw each card tile
  const loaded = await Promise.allSettled(slice.map((i) => loadProxiedImage(i.imageUrl)));

  slice.forEach((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * (cellW + gap);
    const y = headerH + pad + row * (cellH + gap);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, cellW, cellH, 16);
    ctx.clip();

    const res = loaded[idx];
    if (res.status === 'fulfilled') {
      const img = res.value;
      const scale = Math.max(cellW / img.width, cellH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, x + (cellW - dw) / 2, y + (cellH - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x, y, cellW, cellH);
    }

    // Price pill (top-right)
    const priceText = `$${Number.isInteger(item.price) ? item.price : item.price.toFixed(2)}`;
    ctx.font = '900 26px system-ui, -apple-system, sans-serif';
    const tw = ctx.measureText(priceText).width;
    const pillW = tw + 24;
    const pillH = 40;
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.beginPath();
    ctx.roundRect(x + cellW - pillW - 10, y + 10, pillW, pillH, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(priceText, x + cellW - pillW + 2, y + 39);

    ctx.restore();
  });

  // Branded footer bar
  ctx.fillStyle = '#f26c0d';
  ctx.fillRect(0, H - footerH, W, footerH);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 24px system-ui, -apple-system, sans-serif';
  const footerText = 'SHOP ALL ON BENCHED.AU  ·  PAYID OR PERTH PICKUP  ·  0% FEES';
  ctx.fillText(footerText, (W - ctx.measureText(footerText).width) / 2, H - 26);

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Export failed'))),
      'image/jpeg',
      0.92
    )
  );
}

export function buildFacebookStackPost(items: CollageItem[], storefrontUrl: string): string {
  const lines = items.slice(0, 9).map((item, i) => {
    const price = Number.isInteger(item.price) ? `$${item.price}` : `$${item.price.toFixed(2)}`;
    return `${i + 1}. ${item.title} — ${price} AUD`;
  });

  return [
    'FS / Basketball Cards & Sneakers (AUD) — PayID or Perth pickup:',
    '',
    ...lines,
    '',
    'Claim directly, check extra photos & bundle deals here:',
    storefrontUrl,
  ].join('\n');
}
