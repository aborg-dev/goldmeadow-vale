#!/usr/bin/env python3
"""Pre-renders every spoken line with Kokoro-82M (offline neural TTS) into small Opus clips.

  npm run voices        # = node tools/voice-lines.mjs | uv run tools/gen-voices.py

Clips are named by a hash of (voice, speed, pitch, text), so re-running only renders lines that
changed. Writes audio/voice/<hash>.ogg and audio/voice/manifest.json (clip id -> file + text);
the game loads a clip the first time a line is spoken and falls back to browser speech for any
line that has no clip (or whose text has changed since the last render).

Model files (not in git) go in tools/.tts/: kokoro-v1.0.onnx and voices-v1.0.bin from
https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
"""
# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["kokoro-onnx>=0.4", "soundfile", "numpy", "praat-parselmouth"]
# ///
import hashlib, json, os, re, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'audio', 'voice')
TTS = os.path.join(ROOT, 'tools', '.tts')


GEN_VERSION = 5  # bump to re-render everything after changing how lines are synthesised

# pauses (seconds) inserted between separately synthesised pieces
PAUSE_AFTER_TITLE = 0.85
PAUSE_PARAGRAPH = 0.65
PAUSE_SENTENCE = {'.': 0.36, '!': 0.34, '?': 0.42, '…': 0.5, ':': 0.3, ';': 0.28}


def clip_name(line):
    key = f"v{GEN_VERSION}|{line['voice']}|{line.get('speed', 1)}|{line.get('pitch', 1)}|{line['text']}"
    return hashlib.sha1(key.encode()).hexdigest()[:12] + '.ogg'


def speakable(text):
    """Small text tweaks that help the model: no music notes, a single ellipsis character."""
    return re.sub(r'[♪*_]', '', text).replace('...', '…').strip()


WH = {'what', "what's", 'where', "where's", 'who', "who's", 'whom', 'whose', 'why', 'how', "how's", 'when', 'which'}


def rises(sentence):
    """Yes/no questions rise at the end in English; wh-questions ("Where's Whiskers?") fall."""
    if not sentence.rstrip('"\')').endswith('?'):
        return False
    first = re.sub(r'[^a-z\']', '', sentence.split()[0].lower()) if sentence.split() else ''
    return first not in WH


def question_rise(x, sr, rise=0.48, from_frac=0.42):
    """Give a yes/no question its rising ending. Kokoro reads "?" exactly like ".", so the pitch
    curve over the last part of the sentence is redrawn with Praat (PSOLA resynthesis): timing and
    voice quality stay the same, only the melody changes. The rise ends ~half again above the
    speaker's normal pitch, which reads clearly as a question without sounding sung."""
    import numpy as np
    import parselmouth
    from parselmouth.praat import call
    snd = parselmouth.Sound(x.astype(np.float64), sampling_frequency=sr)
    manip = call(snd, 'To Manipulation', 0.01, 45, 500)  # low floor so deep, creaky endings are caught too
    tier = call(manip, 'Extract pitch tier')
    n = call(tier, 'Get number of points')
    if n < 4:
        return x
    pts = [(call(tier, 'Get time from index', i), call(tier, 'Get value at index', i)) for i in range(1, n + 1)]
    times = np.array([p[0] for p in pts]); vals = np.array([p[1] for p in pts])
    dur, start = snd.duration, snd.duration * from_frac
    base = float(np.median(vals[times < start])) if np.any(times < start) else float(np.median(vals))
    if base < 140:
        rise *= 1.7  # deep voices need a bigger lift before it reads as a question
    call(tier, 'Remove points between', start, dur)
    for t in np.arange(start, dur, 0.01):
        k = (t - start) / max(1e-3, dur - start)
        own = float(np.interp(t, times, vals))
        target = base * (1 + rise * k ** 1.6)
        w = min(1.0, k * 1.6)  # glide from the voice's own contour into the rise
        call(tier, 'Add point', float(t), own * (1 - w) + target * w)
    call([manip, tier], 'Replace pitch tier')
    return call(manip, 'Get resynthesis (overlap-add)').values[0].astype(np.float32)


def pieces(line):
    """Split a line into (text, pause-after) pieces: the quest title, then each sentence, with
    longer pauses at paragraph breaks. Each sentence is synthesised on its own so it gets a proper
    ending (falling for statements, rising for questions) instead of running into the next one."""
    out = []
    if line.get('title'):
        title = speakable(line['title'])
        out.append((title if title[-1:] in '.!?…' else title + '.', PAUSE_AFTER_TITLE))
        body = line['body']
    else:
        body = line['text']
    paras = [p for p in re.split(r'\n\s*\n', speakable(body)) if p.strip()]
    for pi, para in enumerate(paras):
        sents = [x.strip() for x in re.split(r'(?<=[.!?…])\s+(?=[A-Z"\'(])', para.replace('\n', ' ')) if x.strip()]
        for si, sent in enumerate(sents):
            last = sent.rstrip('"\')')[-1:]
            pause = PAUSE_SENTENCE.get(last, 0.3)
            if si == len(sents) - 1 and pi < len(paras) - 1:
                pause = PAUSE_PARAGRAPH
            out.append((sent, pause))
    if out:
        out[-1] = (out[-1][0], 0.0)
    return out


def main():
    lines = json.load(sys.stdin)
    os.makedirs(OUT, exist_ok=True)
    todo = [l for l in lines if not os.path.exists(os.path.join(OUT, clip_name(l)))]
    print(f'{len(lines)} lines, {len(todo)} to render', flush=True)
    if todo:
        import soundfile as sf
        from kokoro_onnx import Kokoro
        kokoro = Kokoro(os.path.join(TTS, 'kokoro-v1.0.onnx'), os.path.join(TTS, 'voices-v1.0.bin'))
        t0 = time.time()

        import numpy as np

        def render(i_line):
            i, l = i_line
            lang = 'en-gb' if l['voice'][:2] in ('bf', 'bm') else 'en-us'
            chunks, sr = [], 24000
            for text, pause in pieces(l):
                samples, sr = kokoro.create(text, voice=l['voice'], speed=l.get('speed', 1.0), lang=lang)
                samples = samples.astype(np.float32)
                if rises(text):
                    samples = question_rise(samples, sr)
                chunks.append(samples)
                if pause:
                    chunks.append(np.zeros(int(sr * pause / l.get('speed', 1.0)), dtype=np.float32))
            audio = np.concatenate(chunks) if chunks else np.zeros(sr // 10, dtype=np.float32)
            # plain gain to a common speech level (no compression, so the intonation stays intact), peaks kept below clipping
            rms = float(np.sqrt(np.mean(audio[np.abs(audio) > 0.01] ** 2))) if np.any(np.abs(audio) > 0.01) else 0.1
            gain = min(10 ** (-19 / 20) / max(rms, 1e-4), 0.89 / max(float(np.max(np.abs(audio))), 1e-4))
            audio *= gain
            with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
                sf.write(tmp.name, audio, sr)
            pitch = l.get('pitch', 1.0)
            # pitch up without changing pace (children); a tiny fade-in, then Opus
            filt = (f'asetrate={int(sr * pitch)},aresample={sr},atempo={1 / pitch:.4f},' if pitch != 1 else '') + \
                'afade=t=in:d=0.02'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp.name, '-af', filt, '-ac', '1', '-ar', '48000',
                            '-c:a', 'libopus', '-b:a', '28k', '-application', 'voip', os.path.join(OUT, clip_name(l))], check=True)
            os.unlink(tmp.name)
            print(f'  [{i + 1}/{len(todo)}] {l["id"]} ({l["voice"]})', flush=True)

        with ThreadPoolExecutor(max_workers=4) as ex:
            list(ex.map(render, enumerate(todo)))
        print(f'rendered in {time.time() - t0:.0f}s', flush=True)
    manifest = {l['id']: {'f': clip_name(l), 't': l['text']} for l in lines}
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, separators=(',', ':'), ensure_ascii=False)
    # remove clips no line uses any more
    used = {v['f'] for v in manifest.values()}
    stale = [f for f in os.listdir(OUT) if f.endswith('.ogg') and f not in used]
    for f in stale:
        os.unlink(os.path.join(OUT, f))
    size = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f'manifest: {len(manifest)} clips, {size / 1e6:.1f} MB, removed {len(stale)} stale', flush=True)


if __name__ == '__main__':
    main()
