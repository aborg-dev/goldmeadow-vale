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
# dependencies = ["kokoro-onnx>=0.4", "soundfile", "numpy"]
# ///
import hashlib, json, os, re, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'audio', 'voice')
TTS = os.path.join(ROOT, 'tools', '.tts')


def clip_name(line):
    key = f"{line['voice']}|{line.get('speed', 1)}|{line.get('pitch', 1)}|{line['text']}"
    return hashlib.sha1(key.encode()).hexdigest()[:12] + '.ogg'


def speakable(text):
    """Small text tweaks that help the model: no music notes, ellipses become pauses."""
    t = re.sub(r'[♪*_]', '', text)
    t = t.replace('...', '…').replace('\n\n', ' \n ').strip()
    return t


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

        def render(i_line):
            i, l = i_line
            lang = 'en-gb' if l['voice'][:2] in ('bf', 'bm') else 'en-us'
            samples, sr = kokoro.create(speakable(l['text']), voice=l['voice'], speed=l.get('speed', 1.0), lang=lang)
            with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
                sf.write(tmp.name, samples, sr)
            pitch = l.get('pitch', 1.0)
            # pitch up without changing pace (children); then a gentle fade, loudness normalisation and Opus
            filt = (f'asetrate={int(sr * pitch)},aresample={sr},atempo={1 / pitch:.4f},' if pitch != 1 else '') + \
                'afade=t=in:d=0.02,loudnorm=I=-18:TP=-2:LRA=11'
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
