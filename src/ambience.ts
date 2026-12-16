// A short mono soundscape keeps the audio thread free of timers and callbacks.
export function startAmbience(
  context: AudioContext,
  weather: "clear" | "rain" | "mist",
): () => void {
  if (context.state === "closed") return () => {};
  const rate = 22050;
  const buffer = context.createBuffer(1, rate * 12, rate);
  const samples = buffer.getChannelData(0);
  const rain = weather === "rain";
  let wind = 0,
    patter = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    wind += (noise - wind) * 0.032;
    patter += (noise - patter) * 0.48;
    const breeze =
      0.65 +
      0.19 * Math.sin((Math.PI * t) / 3) +
      0.12 * Math.sin((Math.PI * t) / 2);
    const edge = Math.min(1, i / 100, (samples.length - 1 - i) / 100);
    samples[i] = edge * breeze * (wind + (rain ? 0.54 * patter : 0));
  }
  // Paired, gently sliding bird notes, more distant in the mist.
  if (!rain) {
    for (const [start, hz, duration] of [
      [1.7, 1800, 0.17],
      [1.94, 2100, 0.11],
      [8.1, 1560, 0.22],
    ]) {
      for (let i = 0; i < duration * rate; i++) {
        const t = i / rate;
        const envelope = Math.sin((Math.PI * t) / duration) ** 2;
        samples[Math.floor(start * rate) + i] +=
          0.048 * envelope * Math.sin(2 * Math.PI * t * (hz + 900 * t));
      }
    }
  }
  const source = context.createBufferSource();
  const level = context.createGain();
  source.buffer = buffer;
  source.loop = true;
  source.connect(level).connect(context.destination);
  const now = context.currentTime;
  level.gain.setValueAtTime(0, now);
  level.gain.linearRampToValueAtTime(
    weather === "mist" ? 0.055 : 0.105,
    now + 0.25,
  );
  source.onended = () => {
    source.disconnect();
    level.disconnect();
  };
  source.start();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    if (context.state !== "running") {
      source.disconnect();
      level.disconnect();
      if (context.state !== "closed") source.stop();
      return;
    }
    const end = context.currentTime;
    const volume = level.gain.value;
    level.gain.cancelScheduledValues(end);
    level.gain.setValueAtTime(volume, end);
    level.gain.linearRampToValueAtTime(0, end + 0.04);
    source.stop(end + 0.05);
  };
}
