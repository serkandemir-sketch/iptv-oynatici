// Derleme öncesi denetim: paketlenecek FFmpeg bu işletim sisteminde canlı yayın motorunun işlemlerini yapabiliyor mu?
'use strict';
const bin = require('ffmpeg-static');
if (!require('../server.js').ffmpegWorks(bin)) {
  console.error('FFmpeg testi başarısız: ' + bin);
  process.exit(1);
}
console.log('FFmpeg testi geçti: ' + bin);
