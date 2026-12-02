import type { BoardDrawingStroke } from '../types/classroom';

export const estimateDataUrlBytes = (dataUrl: string): number => {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
};

export const formatBytesFr = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
};

const drawScaledToJpeg = (
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  quality: number
): string => {
  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight, 1));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossible de traiter l’image sur ce navigateur.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  // If still large (> 550 KB), compress slightly harder to keep WebSocket fast on mobile
  if (estimateDataUrlBytes(dataUrl) > 550 * 1024) {
    dataUrl = canvas.toDataURL('image/jpeg', Math.max(0.58, quality - 0.16));
  }
  return dataUrl;
};

export const compressImageFile = (
  file: File,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<string> => {
  const { maxDimension = 1360, quality = 0.78 } = options;

  const looksLikeImage =
    file.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(file.name);
  if (!looksLikeImage) {
    return Promise.reject(new Error('Le fichier choisi n’est pas une image.'));
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const result = drawScaledToJpeg(
          img,
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          maxDimension,
          quality
        );
        resolve(result);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Échec de compression de l’image.'));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Impossible de lire ce format d’image. Essaie en JPEG ou PNG.'));
    };
    img.src = objectUrl;
  });
};

export const compressVideoFrame = (
  video: HTMLVideoElement,
  options: { maxDimension?: number; quality?: number } = {}
): string => {
  const { maxDimension = 1360, quality = 0.8 } = options;
  const width = video.videoWidth || 1280;
  const height = video.videoHeight || 720;
  return drawScaledToJpeg(video, width, height, maxDimension, quality);
};

export const compositeAnnotatedImage = (
  imageSrc: string,
  drawings: BoardDrawingStroke[],
  options: { maxDimension?: number; quality?: number } = {}
): Promise<string> => {
  const { maxDimension = 1360, quality = 0.84 } = options;

  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(imageSrc)) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      try {
        const srcWidth = img.naturalWidth || img.width || 1200;
        const srcHeight = img.naturalHeight || img.height || 800;
        const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight, 1));
        const targetWidth = Math.max(1, Math.round(srcWidth * scale));
        const targetHeight = Math.max(1, Math.round(srcHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Impossible de générer l’image annotée.');
        }

        // Match the dark board lightbox backdrop for transparent PNGs
        ctx.fillStyle = '#0B1120';
        ctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        if (drawings.length > 0) {
          const widthRatio = Math.max(0.75, targetWidth / 540);
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          for (const stroke of drawings) {
            const pts = stroke.points;
            if (!pts || pts.length === 0) continue;

            const pxPts = pts.map((pt) => ({
              x: (pt.x / 100) * targetWidth,
              y: (pt.y / 100) * targetHeight,
            }));
            const sw = Math.max(2, (stroke.width || 3.5) * widthRatio);
            const haloWidth = sw + 2.2 * widthRatio;
            const strokeColor = stroke.color || '#38BDF8';

            if (pxPts.length === 1) {
              const p0 = pxPts[0];
              ctx.fillStyle = 'rgba(6, 12, 26, 0.5)';
              ctx.beginPath();
              ctx.arc(p0.x, p0.y, haloWidth / 2, 0, Math.PI * 2);
              ctx.fill();

              ctx.fillStyle = strokeColor;
              ctx.beginPath();
              ctx.arc(p0.x, p0.y, sw / 2, 0, Math.PI * 2);
              ctx.fill();
              continue;
            }

            const traceStrokePath = () => {
              const p0 = pxPts[0];
              const pLast = pxPts[pxPts.length - 1];
              const kind = stroke.kind || 'freehand';
              ctx.beginPath();
              if (kind === 'line') {
                ctx.moveTo(p0.x, p0.y);
                ctx.lineTo(pLast.x, pLast.y);
              } else if (kind === 'arrow') {
                ctx.moveTo(p0.x, p0.y);
                ctx.lineTo(pLast.x, pLast.y);
                const dx = pLast.x - p0.x;
                const dy = pLast.y - p0.y;
                if (Math.hypot(dx, dy) >= 10) {
                  const ang = Math.atan2(dy, dx);
                  const head = Math.min(28, Math.max(12, sw * 3.2));
                  ctx.moveTo(pLast.x - head * Math.cos(ang - Math.PI / 6), pLast.y - head * Math.sin(ang - Math.PI / 6));
                  ctx.lineTo(pLast.x, pLast.y);
                  ctx.lineTo(pLast.x - head * Math.cos(ang + Math.PI / 6), pLast.y - head * Math.sin(ang + Math.PI / 6));
                }
              } else if (kind === 'rect') {
                const rx = Math.min(p0.x, pLast.x);
                const ry = Math.min(p0.y, pLast.y);
                ctx.rect(rx, ry, Math.abs(pLast.x - p0.x), Math.abs(pLast.y - p0.y));
              } else if (kind === 'circle') {
                const cx = (p0.x + pLast.x) / 2;
                const cy = (p0.y + pLast.y) / 2;
                const rx = Math.max(2, Math.abs(pLast.x - p0.x) / 2);
                const ry = Math.max(2, Math.abs(pLast.y - p0.y) / 2);
                ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
              } else if (kind === 'triangle') {
                const minX = Math.min(p0.x, pLast.x);
                const maxX = Math.max(p0.x, pLast.x);
                const topY = Math.min(p0.y, pLast.y);
                const botY = Math.max(p0.y, pLast.y);
                ctx.moveTo((minX + maxX) / 2, topY);
                ctx.lineTo(maxX, botY);
                ctx.lineTo(minX, botY);
                ctx.closePath();
              } else {
                ctx.moveTo(p0.x, p0.y);
                if (pxPts.length === 2) {
                  ctx.lineTo(pxPts[1].x, pxPts[1].y);
                } else {
                  for (let i = 1; i < pxPts.length - 1; i += 1) {
                    const cur = pxPts[i];
                    const nxt = pxPts[i + 1];
                    const midX = (cur.x + nxt.x) / 2;
                    const midY = (cur.y + nxt.y) / 2;
                    ctx.quadraticCurveTo(cur.x, cur.y, midX, midY);
                  }
                  ctx.lineTo(pLast.x, pLast.y);
                }
              }
            };

            traceStrokePath();
            ctx.strokeStyle = 'rgba(6, 12, 26, 0.5)';
            ctx.lineWidth = haloWidth;
            ctx.stroke();

            traceStrokePath();
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = sw;
            ctx.stroke();
          }
          ctx.restore();
        }

        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (estimateDataUrlBytes(dataUrl) > 750 * 1024) {
          dataUrl = canvas.toDataURL('image/jpeg', Math.max(0.62, quality - 0.16));
        }
        if (estimateDataUrlBytes(dataUrl) > 900 * 1024) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.52);
        }
        resolve(dataUrl);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Impossible d’exporter l’image annotée.'));
      }
    };

    img.onerror = () => {
      reject(new Error('Impossible de charger l’image à annoter.'));
    };
    img.src = imageSrc;
  });
};
