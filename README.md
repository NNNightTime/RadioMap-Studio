# RadioMap Studio

[![quality](https://github.com/NNNightTime/RadioMap-Studio/actions/workflows/quality.yml/badge.svg)](https://github.com/NNNightTime/RadioMap-Studio/actions/workflows/quality.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

RadioMap Studio is a small browser workbench for exploring radio-map inputs, selecting a transmitter and frequency, running a model, and inspecting the output. The layout follows the workflow in the project sketch.
## What is included

- A responsive Chinese web interface with dataset, sample, band and model controls
- Input terrain or building map with TX marker and scale bar
- Prediction, reference and absolute-error views
- Masked RMSE, valid-pixel count and inference-time cards when validation targets are available
- CSV and PNG export
- In-session run history
- Standalone synthetic urban and terrain demos that work without downloading a dataset or a GPU
- Local ONNX inference when compatible RadioUNet and PMNet graphs are supplied locally

The repository deliberately excludes competition datasets, PyTorch checkpoints, ONNX graphs and user-local configuration. Generate compatible local graphs with `export_models.py` or place them in the ignored `weights/` directory. This keeps the public repository small and avoids redistributing data or checkpoints without their source license.

## Quick start

Python 3.9+ is recommended.

    python -m venv .venv
    # Windows
    .venv\\Scripts\\activate
    # macOS/Linux
    # source .venv/bin/activate
    pip install -r requirements.txt
    python app.py

Open http://127.0.0.1:8765. On Windows, `start.bat` also starts the local server. Directly opening `index.html` provides the synthetic demos, while the API-backed datasets require the local server.

## Optional local datasets

The app reads paths from `local.json`. Paths are relative to this repository.

### LunarRM

Point `lunar` at a directory containing the public challenge layout and both `*_tx_heights.csv` files. The app exposes validation and training splits when their index files exist. It loads heightmaps, TX positions and official bit-packed masks without copying the large arrays into memory.

The locally exported ONNX models expect the normalized four-channel scene used by the local export. RadioUNet uses normalized height, TX one-hot and a band plane. PMNet + K2 additionally uses normalized TX AGL / 4.

The API response supplies the original map in float32 bytes and the browser renders it. A GPU is optional because ONNX Runtime CPU is used.

### RadioMapSeer and SpectrumNet

The adapters are optional. Set `seer` to a dataset root containing `png/buildings_complete` and `png/antennas`. Set `spectrum` and `spectrum_m_per_px` for a SpectrumNet root containing `tx_info.txt` and `*_bdtr.npz` files. These adapters provide physical-demo models and do not claim benchmark accuracy.

## Models

- **RadioUNet** is the local two-stage convolutional checkpoint for LunarRM.
- **PMNet + K2** is the local height-conditioned model for LunarRM.
- **Single-edge diffraction** and **free-space** are transparent demo physics baselines. Their output is an estimate for exploration, not a challenge score.

`export_models.py` documents the conversion path from the local PyTorch checkpoints to ONNX. It checks both frequency inputs against PyTorch before writing each graph.

## Data and privacy

The server accepts API requests only from `localhost` and `127.0.0.1`, rejects cross-site API requests, and sets `nosniff` plus no-store headers. No request is sent to a remote inference service. The browser's run history is held in memory and is cleared when the page is closed.

## Project structure

    app.py            Flask API and dataset adapters
    index.html        workbench shell
    static/           UI, maps and icon assets
    export_models.py  reproducible local ONNX export
    requirements.txt  minimal runtime dependencies
    start.bat         Windows launcher
    local.json        local-only dataset paths
    weights/          ignored local model artifacts

## License

The application code is MIT licensed. Dataset and model licenses remain with their respective sources. Do not redistribute datasets or checkpoints unless their source license permits it.

