#!/bin/sh
# One-time setup for `npm run voices` (tools/gen-voices-qwen.py): a Python environment with PyTorch
# for AMD GPUs (ROCm 7.0) and Qwen3-TTS (faster-qwen3-tts), in tools/.tts/qwen-venv (git-ignored). The models (about
# 4.5 GB each) download from Hugging Face on first use. Needs uv and ffmpeg. For an NVIDIA GPU, use
# the matching CUDA index instead of the ROCm one.
set -e
cd "$(dirname "$0")/.tts" 2>/dev/null || { mkdir -p "$(dirname "$0")/.tts"; cd "$(dirname "$0")/.tts"; }
INDEX=https://download.pytorch.org/whl/rocm7.0
uv venv -q --python 3.12 qwen-venv
printf 'torch==2.10.0+rocm7.0\ntorchaudio==2.10.0+rocm7.0\n' > qwen-pins.txt
VIRTUAL_ENV=$PWD/qwen-venv uv pip install -q torch==2.10.0+rocm7.0 torchaudio==2.10.0+rocm7.0 --index-url $INDEX
# faster-qwen3-tts (captured GPU graphs; about 1.7x faster than plain qwen-tts). transformers 5.15.1: newer
# releases break the Qwen3-TTS audio tokenizer.
VIRTUAL_ENV=$PWD/qwen-venv uv pip install -q faster-qwen3-tts 'transformers==5.15.1' numpy soundfile -c qwen-pins.txt --extra-index-url $INDEX --index-strategy unsafe-best-match
qwen-venv/bin/python -c "import torch, faster_qwen3_tts; print('ready:', torch.__version__, 'GPU' if torch.cuda.is_available() else 'no GPU found (it will be very slow)')"
