export async function captureVideoFrameAsJpegBlob(
  video: HTMLVideoElement,
  maxWidth = 480,
  quality = 0.72,
): Promise<Blob | null> {
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }

  const targetWidth = Math.min(maxWidth, video.videoWidth);
  const scale = targetWidth / video.videoWidth;
  const targetHeight = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, targetWidth, targetHeight);

  return await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}
