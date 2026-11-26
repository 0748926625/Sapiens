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
