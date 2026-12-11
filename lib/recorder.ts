// Records the microphone and returns a 16 kHz WAV file. Uses the Web Audio API instead of MediaRecorder,
// so it also works on iPhones running iOS 13 and 14, and the server needs no format conversion.
import { downsample, encodeWav } from "./audio.ts";

export const MAX_RECORD_SECONDS = 110; // keeps the file under the 4 MB upload limit

export type Recording = {
  /** Stops recording and returns the audio. */
  stop(): Promise<File>;
  /** Stops recording and throws the audio away. */
  cancel(): void;
};

type AudioCtor = typeof AudioContext;

export function canRecord(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return typeof navigator.mediaDevices?.getUserMedia === "function" && !!(w.AudioContext || w.webkitAudioContext);
}

export async function startRecording(): Promise<Recording> {
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  const Ctx = (w.AudioContext || w.webkitAudioContext) as AudioCtor;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const ctx = new Ctx();
  // iOS starts the audio context paused until a tap; this call runs inside the tap.
  if (ctx.state === "suspended") await ctx.resume();

  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0; // some browsers only run the processor when it is connected to the output
  const chunks: Float32Array[] = [];
  processor.onaudioprocess = (e) => {
    chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  };
  source.connect(processor);
  processor.connect(mute);
  mute.connect(ctx.destination);

  const sampleRate = ctx.sampleRate;
  let closed = false;
  const release = () => {
    if (closed) return;
    closed = true;
    processor.onaudioprocess = null;
    try {
      source.disconnect();
      processor.disconnect();
      mute.disconnect();
    } catch {
      /* ignore */
    }
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => null);
  };

  return {
    async stop() {
      release();
      let total = 0;
      for (const c of chunks) total += c.length;
      const all = new Float32Array(total);
      let offset = 0;
      for (const c of chunks) {
        all.set(c, offset);
        offset += c.length;
      }
      const wav = encodeWav(downsample(all, sampleRate, 16000), Math.min(16000, sampleRate));
      return new File([wav], "voice.wav", { type: "audio/wav" });
    },
    cancel() {
      release();
    },
  };
}
