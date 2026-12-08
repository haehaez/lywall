// Extensões aceitas (iguais às de src-tauri/src/proxy.rs: VIDEO_EXT e IMG_EXT).
// Vídeo que o WebView2 não toca (avi, wmv, mts…) é convertido sozinho pelo ffmpeg.
export const VIDEO_EXT = [
  'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'f4v', 'mpg', 'mpeg', 'm2v', 'ts', 'mts', 'm2ts',
  '3gp', '3g2', 'ogv', 'asf', 'vob', 'divx',
];
export const IMG_EXT = ['jpg', 'jpeg', 'jfif', 'jpe', 'pjpeg', 'pjp', 'png', 'apng', 'webp', 'bmp', 'avif', 'ico'];
export const GIF_EXT = ['gif'];
export const MEDIA_EXT = [...VIDEO_EXT, ...IMG_EXT, ...GIF_EXT];

export const extOf = (name: string) => {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
};

const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  ogv: 'video/ogg', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', ts: 'video/mp2t', mts: 'video/mp2t', m2ts: 'video/mp2t',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', jpe: 'image/jpeg', pjpeg: 'image/jpeg', pjp: 'image/jpeg',
  png: 'image/png', apng: 'image/apng', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon',
};
export const mimeOf = (name: string) => MIME[extOf(name)] || 'application/octet-stream';
