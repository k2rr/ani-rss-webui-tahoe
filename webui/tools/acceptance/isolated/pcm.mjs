/** 从测试视频的音频轨道取样。无需麦克风权限，不访问或改变系统音量。 */
import assert from 'node:assert/strict'

export async function channelProbe(frame, expected) {
  const pcm = await frame.evaluate(async () => {
    const video = document.querySelector('video')
    const stream = video.captureStream()
    const audio = stream.getAudioTracks()
    const ctx = new AudioContext({ sinkId: { type: 'none' } })
    const data = []
    try {
      if (ctx.sinkId?.type !== 'none') throw Error('需要支持无声输出的 Chromium')
      if (audio.length !== 1) throw Error('需捕获一条音轨')
      const source = ctx.createMediaStreamSource(new MediaStream(audio))
      const split = ctx.createChannelSplitter(2)
      const sink = ctx.createGain()
      sink.gain.value = 0
      sink.connect(ctx.destination)
      source.connect(split)
      const meters = [0, 1].map((index) => {
        const meter = ctx.createAnalyser()
        meter.fftSize = 2048
        split.connect(meter, index)
        meter.connect(sink)
        return meter
      })
      const samples = new Float32Array(2048)
      await ctx.resume()
      for (let n = 0; n < 8; n++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        data.push(
          meters.map((meter) => {
            meter.getFloatTimeDomainData(samples)
            return Math.sqrt(samples.reduce((energy, f) => energy + f * f, 0) / samples.length)
          }),
        )
      }
      return {
        rate: ctx.sampleRate,
        channels: audio[0].getSettings().channelCount,
        sink: ctx.sinkId.type,
        rms: data,
      }
    } finally {
      stream.getTracks().forEach((track) => track.stop())
      await ctx.close()
    }
  })
  const clean = pcm.rms.filter(
    (pair) => pair[expected] > 0.005 && pair[expected] > pair[1 - expected] * 12,
  ).length
  console.log('PCM', expected ? 'right' : 'left', clean, 'of', pcm.rms.length, pcm.rms.at(-1))
  assert(clean >= 5, '实际解码后的声道与所选轨道不一致')
  return { ...pcm, expected: expected ? 'right' : 'left', clean }
}
