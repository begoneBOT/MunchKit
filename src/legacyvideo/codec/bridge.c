// SPDX-License-Identifier: LGPL-2.1-or-later
// Single-use instance, no file or network callbacks. Free by dropping the
// worker.
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define API(x) __attribute__((export_name(#x)))
#define LIMIT (32 * 1024 * 1024)
static uint8_t *input, *planes;
static float audio[65536];
static int size, offset, initialW, initialH, initialRate, initialChannels;
static AVFormatContext *fmt;
static AVCodecContext *dec[2];
static int stream[2] = {-1, -1};
static AVPacket *packet;
static AVFrame *frame;
static int active = -1, drained = 0, flush = 0, full = 0;
static double ts;
static int read_buf(void *unused, uint8_t *out, int len) {
  if (len < 1)
    return AVERROR(EINVAL);
  int left = size - offset;
  if (left <= 0)
    return AVERROR_EOF;
  if (len > left)
    len = left;
  memcpy(out, input + offset, len);
  offset += len;
  return len;
}
static int64_t seek_buf(void *unused, int64_t pos, int dest) {
  dest &= ~AVSEEK_FORCE;
  if (dest == AVSEEK_SIZE)
    return size;
  if (pos < -size || pos > size)
    return AVERROR(EINVAL);
  if (dest == SEEK_CUR)
    pos += offset;
  else if (dest == SEEK_END)
    pos += size;
  else if (dest != SEEK_SET)
    return AVERROR(EINVAL);
  if (pos < 0 || pos > size)
    return AVERROR(EINVAL);
  offset = (int)pos;
  return pos;
}
API(reserve) uint8_t *reserve(int n) {
  if (input || n < 8 || n > LIMIT)
    return NULL;
  av_log_set_level(AV_LOG_QUIET);
  av_max_alloc(40 * 1024 * 1024);
  size = n;
  input = av_mallocz(n + AV_INPUT_BUFFER_PADDING_SIZE);
  return input;
}
API(open_input) int open_input(void) {
  if (!input || fmt)
    return -1;
  fmt = avformat_alloc_context();
  unsigned char *io = av_malloc(16384);
  if (!fmt || !io)
    return -2;
  fmt->pb = avio_alloc_context(io, 16384, 0, NULL, read_buf, NULL, seek_buf);
  if (!fmt->pb)
    return -3;
  fmt->flags |= AVFMT_FLAG_CUSTOM_IO;
  fmt->max_streams = 4;
  fmt->max_analyze_duration = 4000000;
  fmt->probesize = 2 * 1024 * 1024;
  if (avformat_open_input(&fmt, NULL, NULL, NULL) < 0)
    return -4;
  AVDictionary *options[4] = {NULL};
  if (fmt->nb_streams > 4)
    return -6;
  for (unsigned i = 0; i < fmt->nb_streams; i++)
    av_dict_set(&options[i], "max_pixels", "2088960", 0);
  int probe = avformat_find_stream_info(fmt, options);
  for (int i = 0; i < 4; i++)
    av_dict_free(&options[i]);
  if (probe < 0)
    return -5;
  if (fmt->nb_streams > 2 || fmt->duration > 300000000)
    return -6;
  for (unsigned i = 0; i < fmt->nb_streams; i++) {
    AVCodecParameters *p = fmt->streams[i]->codecpar;
    int k = p->codec_type;
    if (k < 0 || k > 1 || dec[k])
      return -7;
    stream[k] = i;
    const AVCodec *codec = avcodec_find_decoder(p->codec_id);
    if (!codec)
      return -(20 + k);
    dec[k] = avcodec_alloc_context3(codec);
    if (!dec[k] || avcodec_parameters_to_context(dec[k], p) < 0)
      return -9;
    dec[k]->max_pixels = 1920 * 1088;
    dec[k]->thread_count = 1;
    dec[k]->err_recognition = AV_EF_EXPLODE;
    if (avcodec_open2(dec[k], codec, NULL) < 0)
      return -10;
  }
  if (!dec[0])
    return -11;
  int w = dec[0]->width, h = dec[0]->height;
  if (w < 16 || h < 16 || w > 1920 || h > 1080 || (w | h) & 1)
    return -12;
  if (dec[1] &&
      (dec[1]->ch_layout.nb_channels < 1 || dec[1]->ch_layout.nb_channels > 2 ||
       dec[1]->sample_rate < 8000 || dec[1]->sample_rate > 48000))
    return -13;
  AVRational aspect =
      av_guess_sample_aspect_ratio(fmt, fmt->streams[stream[0]], NULL);
  if (aspect.num > 0 && aspect.den > 0 && aspect.num != aspect.den)
    return -15;
  if (dec[1]) {
    initialChannels = dec[1]->ch_layout.nb_channels;
    initialRate = dec[1]->sample_rate;
  }
  packet = av_packet_alloc();
  frame = av_frame_alloc();
  initialW = w;
  initialH = h;
  planes = av_malloc(w * h * 3 / 2);
  return packet && frame && planes ? 0 : -14;
}
API(meta) double meta(int k) {
  switch (k) {
  case 0:
    return dec[0]->width;
  case 1:
    return dec[0]->height;
  case 2:
    return dec[1] ? dec[1]->sample_rate : 0;
  case 3:
    return dec[1] ? dec[1]->ch_layout.nb_channels : 0;
  case 4:
    return fmt->duration;
  case 5:
    return av_q2d(av_guess_frame_rate(fmt, fmt->streams[stream[0]], NULL));
  case 6:
    return frame->nb_samples;
  case 7:
    return ts;
  case 8:
    return (uintptr_t)planes;
  case 9:
    return (uintptr_t)audio;
  case 10:
    return full;
  case 11:
    return (uintptr_t)dec[0]->codec->name;
  case 12:
    return dec[1] ? (uintptr_t)dec[1]->codec->name : 0;
  }
  return -1;
}
static int video_frame(void) {
  int w = frame->width, h = frame->height, f = frame->format;
  if (w != initialW || h != initialH)
    return -30;
  if (frame->flags & AV_FRAME_FLAG_INTERLACED)
    return -34;
  if (f != AV_PIX_FMT_YUV420P && f != AV_PIX_FMT_YUVJ420P &&
      f != AV_PIX_FMT_YUV422P && f != AV_PIX_FMT_YUVJ422P)
    return -31;
  full = frame->color_range == AVCOL_RANGE_JPEG || f == AV_PIX_FMT_YUVJ420P ||
         f == AV_PIX_FMT_YUVJ422P;
  int skip = f == AV_PIX_FMT_YUV422P || f == AV_PIX_FMT_YUVJ422P;
  uint8_t *dst = planes;
  for (int p = 0; p < 3; p++) {
    int cols = p ? w / 2 : w, rows = p ? h / 2 : h;
    for (int y = 0; y < rows; y++) {
      uint8_t *src =
          frame->data[p] + y * (p && skip ? 2 : 1) * frame->linesize[p];
      if (p && skip)
        for (int x = 0; x < cols; x++)
          dst[x] = (src[x] + src[x + frame->linesize[p]] + 1) / 2;
      else
        memcpy(dst, src, cols);
      dst += cols;
    }
  }
  return 1;
}
static int audio_frame(void) {
  int n = frame->nb_samples, ch = frame->ch_layout.nb_channels;
  if (n < 1 || ch < 1 || ch > 2 || n > 65536 / ch || ch != initialChannels ||
      frame->sample_rate != initialRate)
    return -32;
  int planar = av_sample_fmt_is_planar(frame->format),
      f = av_get_packed_sample_fmt(frame->format);
  for (int i = 0; i < n * ch; i++) {
    const uint8_t *src = frame->extended_data[planar ? i % ch : 0];
    int k = planar ? i / ch : i;
    if (f == AV_SAMPLE_FMT_FLT)
      audio[i] = ((const float *)src)[k];
    else if (f == AV_SAMPLE_FMT_S16)
      audio[i] = ((const int16_t *)src)[k] / 32768.0f;
    else if (f == AV_SAMPLE_FMT_U8)
      audio[i] = (src[k] - 128) / 128.0f;
    else
      return -33;
  }
  return 2;
}
API(step) int step(void) {
  for (;;) {
    if (active >= 0) {
      int r = avcodec_receive_frame(dec[active], frame);
      if (!r) {
        if (frame->flags & AV_FRAME_FLAG_CORRUPT)
          return -42;
        int64_t pts = frame->best_effort_timestamp;
        ts = pts == AV_NOPTS_VALUE
                 ? NAN
                 : av_rescale_q(pts, fmt->streams[stream[active]]->time_base,
                                AV_TIME_BASE_Q);
        return active == 0 ? video_frame() : audio_frame();
      }
      if (r != AVERROR(EAGAIN) && r != AVERROR_EOF)
        return -41;
      active = -1;
    }
    if (!drained) {
      int r = av_read_frame(fmt, packet);
      if (r == AVERROR_EOF) {
        drained = 1;
        continue;
      }
      if (r < 0 || packet->flags & AV_PKT_FLAG_CORRUPT ||
          packet->size > 8 * 1024 * 1024)
        return -42;
      active = packet->stream_index == stream[0]   ? 0
               : packet->stream_index == stream[1] ? 1
                                                   : -1;
      if (active < 0)
        return -43;
      r = avcodec_send_packet(dec[active], packet);
      av_packet_unref(packet);
      if (r < 0)
        return -44;
    } else {
      if (flush > 1 || !dec[flush])
        return 0;
      active = flush++;
      if (avcodec_send_packet(dec[active], NULL) < 0)
        return -45;
    }
  }
}
