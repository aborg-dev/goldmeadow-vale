#!/usr/bin/env python3
"""Pre-renders every spoken line with Qwen3-TTS (offline, on the GPU) into small Opus clips.

  npm run voices          # = node tools/voice-lines.mjs | tools/.tts/qwen-venv/bin/python tools/gen-voices-qwen.py
  npm run voices:kokoro   # the old, fast Kokoro-82M voices (tools/gen-voices.py)

Every speaker is described in words (DESIGN in tools/voice-lines.mjs). The VoiceDesign model voices
that description once, into a reference clip per speaker (kept in tools/.tts/qwen-refs/), and the Base
model clones that clip for every one of their lines, so each character keeps one voice. QWEN_MODE:
  clone   (default) design each voice once, then clone it for every line
  design  voice each line straight from the description (faster, but a speaker can drift between lines)

Clips are named by a hash of (mode, description, text), so re-running renders only new or changed
lines, and the game's manifest (audio/voice/manifest.json, clip id -> file + text) is written in the
same format as tools/gen-voices.py's. One-time setup of the GPU environment: tools/setup-qwen.sh.

Speed on a Radeon RX 6800 XT (fp32, ROCm, through faster-qwen3-tts's captured GPU graphs): designing
a voice takes about 20-30 s; cloning about 5 seconds per second of speech. (Batching lines didn't help
on this card, and bf16 is much slower than fp32.)
"""
import gc, hashlib, json, os, re, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'audio', 'voice')
REFS = os.path.join(ROOT, 'tools', '.tts', 'qwen-refs')
GEN_VERSION = 1  # bump to re-render everything after changing how lines are synthesised
MODE = os.environ.get('QWEN_MODE', 'clone')
REF_SENTENCE = "I've lived in this vale all my life, and I've seen a good deal of it, the good and the bad."


def clip_name(line):
    key = f"q{GEN_VERSION}|{MODE}|{line['design']}|{line['text']}"
    return 'q' + hashlib.sha1(key.encode()).hexdigest()[:12] + '.ogg'


def speakable(line):
    """The text as the model should read it: the quest title as its own sentence, one ellipsis
    character, no music notes, paragraph breaks as a pause."""
    text = f"{line['title']}. {line['body']}" if line.get('title') else line['text']
    text = re.sub(r'[♪*_]', '', text).replace('...', '…')
    return re.sub(r'\s*\n\s*\n\s*', ' … ', text).replace('\n', ' ').strip()


def cap(text):
    return int(12 * (4 + len(text) * 0.12))  # 12 codec frames a second: generous, but stops a take that never ends


def plausible(audio, sr, text):
    """Speech runs at roughly 10-20 characters a second; far outside that, the take went wrong
    (cut short, or rambling on past the end)."""
    secs = len(audio) / sr
    return len(text) / 30 < secs < len(text) / 6 + 2.5 and secs < cap(text) / 12 - 0.5


def main():
    lines = json.load(sys.stdin)
    os.makedirs(OUT, exist_ok=True)
    todo = [l for l in lines if not os.path.exists(os.path.join(OUT, clip_name(l)))]
    print(f'{len(lines)} lines, {len(todo)} to render ({MODE} mode)', flush=True)
    if todo:
        render(todo)
    manifest = {l['id']: {'f': clip_name(l), 't': l['text']} for l in lines}
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, separators=(',', ':'), ensure_ascii=False)
    used = {v['f'] for v in manifest.values()}
    stale = [f for f in os.listdir(OUT) if f.endswith('.ogg') and f not in used]
    for f in stale:
        os.unlink(os.path.join(OUT, f))
    size = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f'manifest: {len(manifest)} clips, {size / 1e6:.1f} MB, removed {len(stale)} stale', flush=True)


def render(todo):
    import numpy as np
    import soundfile as sf
    import torch
    # faster-qwen3-tts replays each generation step as a captured GPU graph (HIP graphs on AMD):
    # about 1.7x the speed of plain qwen-tts here. fp32: bf16 is much slower on RDNA2 cards.
    from faster_qwen3_tts import FasterQwen3TTS
    load = lambda name: FasterQwen3TTS.from_pretrained(name, dtype=torch.float32)
    t0 = time.time()

    if MODE == 'clone':
        # one reference clip per speaker, made once from their description and kept
        os.makedirs(REFS, exist_ok=True)
        ref_of = lambda design: os.path.join(REFS, hashlib.sha1(design.encode()).hexdigest()[:12] + '.wav')
        missing = sorted({l['design'] for l in todo if not os.path.exists(ref_of(l['design']))})
        if missing:
            design = load('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign')
            for n, d in enumerate(missing):
                wavs, sr = design.generate_voice_design(text=REF_SENTENCE, instruct=d, language='English', max_new_tokens=cap(REF_SENTENCE))
                sf.write(ref_of(d), np.asarray(wavs[0], dtype=np.float32), sr)
                print(f'  voices designed: {n + 1}/{len(missing)}', flush=True)
            del design; gc.collect(); torch.cuda.empty_cache()
        model = load('Qwen/Qwen3-TTS-12Hz-1.7B-Base')
        def generate(line, text):
            return model.generate_voice_clone(text=text, language='English', ref_audio=ref_of(line['design']), ref_text=REF_SENTENCE, max_new_tokens=cap(text))
    else:
        model = load('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign')
        def generate(line, text):
            return model.generate_voice_design(text=text, instruct=line['design'], language='English', max_new_tokens=cap(text))

    t1, speech = time.time(), 0.0
    for n, l in enumerate(todo):
        text = speakable(l)
        for attempt in range(3):
            wavs, sr = generate(l, text)
            w = np.asarray(wavs[0], dtype=np.float32)
            if plausible(w, sr, text): break
            print(f'  retrying {l["id"]} ({len(w) / sr:.1f}s for {len(text)} characters)', flush=True)
        write(l, w, sr)
        speech += len(w) / sr
        el = time.time() - t1
        print(f'  [{n + 1}/{len(todo)}] {l["id"]}: {len(w) / sr:.1f}s  (so far {speech:.0f}s of speech in {el:.0f}s, {el / max(speech, 1):.1f}s per second)', flush=True)


def write(line, audio, sr):
    import numpy as np
    import soundfile as sf
    # trim the silence the model leaves at either end (keeping a breath), then a common loudness and Opus
    loud = np.where(np.abs(audio) > 0.01)[0]
    if len(loud): audio = audio[max(0, loud[0] - int(sr * 0.08)): loud[-1] + int(sr * 0.25)]
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        sf.write(tmp.name, audio, sr)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp.name, '-af', 'loudnorm=I=-19:TP=-1.5:LRA=11,afade=t=in:d=0.02', '-ac', '1', '-ar', '48000',
                    '-c:a', 'libopus', '-b:a', '40k', os.path.join(OUT, clip_name(line))], check=True)
    os.unlink(tmp.name)


if __name__ == '__main__':
    main()
