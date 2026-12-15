// Device monitor reads aggregate sample counts only.
export const roleCounts = {self: 0, other: 0, unknown: 0}
export type GlassesRole = 'me' | 'other'

// Audio time, not wall time: transcripts may arrive seconds after the speaker changes.
// Keep only tags and boundaries, never samples.
export function glassesRoles() {
  const frames: { from: number; to: number; who: GlassesRole }[] = []
  let samples = 0
  function vote(from: number, to: number): GlassesRole | undefined {
    let me = 0, other = 0
    for (let i = frames.length - 1; i >= 0; i--) {
      const f = frames[i]
      if (f.to <= from) break
      const overlap = Math.max(0, Math.min(f.to, to) - Math.max(f.from, from))
      if (f.who === 'me') me += overlap
      else other += overlap
    }
    const known = me + other
    if (known < 1280 || known < (to - from) * 0.2 || Math.max(me, other) < known * 0.68) return
    return me > other ? 'me' : 'other'
  }
  return {
    reset() { samples = 0; frames.length = 0 },
    push(length: number, role: string | undefined, rms: number) {
      const from = samples
      samples += length
      while (frames.length && frames[0].to < samples - 16000 * 30) frames.shift()
      if (rms < 50) return
      if (role !== 'self' && role !== 'other') { roleCounts.unknown += length; return }
      roleCounts[role] += length
      const who = role === 'self' ? 'me' : 'other'
      const last = frames.at(-1)
      if (last?.who === who && last.to === from) last.to = samples
      else frames.push({ from, to: samples, who })
    },
    recent(length = 9600) { return vote(Math.max(0, samples - length), samples) },
    at(start: number, end: number) {
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return
      return vote(Math.round(start * 16000), Math.round(end * 16000))
    },
  }
}
