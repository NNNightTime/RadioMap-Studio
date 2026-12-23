"""Local-only radio map service. All request paths are resolved from a fixed catalog."""
import argparse
import csv
import json
import math
import threading
import time
from functools import lru_cache
from pathlib import Path

import numpy as np
from flask import Flask, Response, abort, jsonify, request, send_from_directory
from PIL import Image

ROOT = Path(__file__).resolve().parent
WEIGHTS = ROOT / "weights"
LOCK = threading.Lock()
NETS = {"radiounet": "RadioUNet", "pmnet": "PMNet + K2"}
BANDS = {"415": 415, "58": 5775}


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def array(path):
    return np.load(path, mmap_mode="r", allow_pickle=False)


class Lunar:
    def __init__(self, root, split):
        self.root, self.split = root, split
        self.rows = read_csv(root / f"{split}_index.csv")
        self.names = [r["sample_id"] for r in self.rows]
        self.hm = array(root / f"{split}_hm.npy")
        self.meta = json.loads((root / "metadata.json").read_text(encoding="utf-8-sig"))
        heights = root / f"{split}_tx_heights.csv"
        self.agl = {r["sample_id"]: float(r["tx_agl_m"]) for r in read_csv(heights)} if heights.exists() else {}
        self.label = "LunarRM · " + {"val": "验证集", "train": "训练集", "test": "测试集"}[split]
        self.models = [k for k in NETS if (WEIGHTS / (k + ".onnx")).exists()
                       and (k != "pmnet" or self.agl.keys() >= set(self.names))]
        self.bands = list(BANDS.values())
        self.initial = self.names.index("01197_00") if "01197_00" in self.names else 0

    def scene(self, i):
        r = self.rows[i]
        h = np.asarray(self.hm[int(r["hm_row"])], dtype=np.float32)
        return h, int(r["tx_col"]), int(r["tx_row"]), self.meta["resolution_m_per_px"]

    def reference(self, i, band):
        pl = self.root / f"{self.split}_pl{band}.npy"
        mask = self.root / f"{self.split}_mask{band}.npy"
        if not (pl.exists() and mask.exists()):
            return None
        values = array(pl)[i].astype(np.float32)
        valid = np.unpackbits(array(mask)[i]).reshape(values.shape).astype(bool)
        return np.where(valid, values, np.nan)

    def infer(self, i, band, model):
        h, x, y, _ = self.scene(i)
        lo, hi = self.meta["heightmap_range_m"]
        tx = np.zeros_like(h)
        tx[y, x] = 1
        channels = [np.clip((h - lo) / (hi - lo), 0, 1), tx, np.full_like(h, band == "58")]
        if model == "pmnet":
            channels.append(np.full_like(h, self.agl[self.names[i]] / 4))
        tensor = np.stack(channels)[None]
        with LOCK:
            net = session(model)
            start = time.perf_counter()
            pred = net.run(None, {"scene": tensor})[0][0, 0]
            ms = (time.perf_counter() - start) * 1000
        a, b = self.meta["pathloss_range_db"]
        return pred * (b - a) + a, ms


@lru_cache(maxsize=2)
def session(model):
    import onnxruntime as ort
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    return ort.InferenceSession(str(WEIGHTS / (model + ".onnx")), sess_options=opts,
                                providers=["CPUExecutionProvider"])


class Seer:
    label, bands, models, initial = "RadioMapSeer", [5900], [], 0

    def __init__(self, root):
        self.base = root / "png"
        self.names = sorted(p.stem for p in (self.base / "antennas").glob("*_*.png")
                            if (self.base / "buildings_complete" / (p.stem.split("_")[0] + ".png")).is_file())

    def scene(self, i):
        name = self.names[i]
        with Image.open(self.base / "buildings_complete" / (name.split("_")[0] + ".png")) as f:
            buildings = np.asarray(f.convert("L")) > 0
        with Image.open(self.base / "antennas" / (name + ".png")) as f:
            tx = np.asarray(f.convert("L"))
        if buildings.shape != tx.shape or not tx.any():
            raise ValueError("建筑图与发射机图不匹配")
        y, x = np.unravel_index(tx.argmax(), tx.shape)
        return buildings.astype(np.float32) * 15, int(x), int(y), 1


class Spectrum:
    label, bands, models, initial = "SpectrumNet · 单站", [150, 1500, 1700, 3500, 22000], [], 0

    def __init__(self, root, spacing):
        self.spacing = float(spacing)
        if not math.isfinite(self.spacing) or self.spacing <= 0:
            raise ValueError("Invalid spectrum_m_per_px")
        self.items = {}
        with (root / "tx_info.txt").open(encoding="utf-8-sig") as f:
            for line in f:
                if line.strip():
                    name, raw = line.strip().split(maxsplit=1)
                    stations = json.loads(raw)
                    if len(stations) == 1:
                        self.items[name] = stations[0]
        self.files = {p.stem[:-5]: p for p in root.rglob("*_bdtr.npz") if p.stem[:-5] in self.items}
        self.names = sorted(self.files)

    def scene(self, i):
        name = self.names[i]
        with np.load(self.files[name], allow_pickle=False) as sample:
            h = sample["terrain_yx"].astype(np.float32)
            if "inBldg_zyx" in sample:
                h += (sample["inBldg_zyx"][0] > 0) * 15
        tx = self.items[name]
        return h - h.min(), int(float(tx["x"])), int(float(tx["y"])), self.spacing


def discover(config):
    catalog = {}
    lunar = ROOT / config.get("lunar", "data/LunarRM")
    for split in ("val", "train", "test"):
        if (lunar / f"{split}_index.csv").exists():
            catalog["lunar_" + split] = Lunar(lunar, split)
    seer = Seer(ROOT / config.get("seer", "data/RadioMapSeer"))
    if seer.names:
        catalog["seer"] = seer
    spectrum = ROOT / config.get("spectrum", "data/SpectrumNet")
    if (spectrum / "tx_info.txt").exists() and "spectrum_m_per_px" in config:
        spec = Spectrum(spectrum, config["spectrum_m_per_px"])
        if spec.names:
            catalog["spectrum"] = spec
    return {key: ds for key, ds in catalog.items() if ds.names}


def raster(values, **headers):
    data = np.ascontiguousarray(values, dtype="<f4")
    if data.ndim != 2 or data.shape[0] != data.shape[1] or data.shape[0] > 2048:
        abort(422)
    return Response(data.tobytes(), mimetype="application/octet-stream",
                    headers={"X-" + k: str(v) for k, v in headers.items()})


def create_app(config=None):
    app = Flask(__name__)
    app.config["APP_VERSION"] = "0.2.0"
    if config is None:
        path = ROOT / "local.json"
        config = json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else {}
    catalog = discover(config)

    @app.before_request
    def local():
        if request.host.split(":")[0] not in {"localhost", "127.0.0.1"}:
            abort(400)
        if request.headers.get("Sec-Fetch-Site") == "cross-site" and request.path.startswith("/api/"):
            abort(403)

    @app.after_request
    def headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/")
    def index():
        return send_from_directory(ROOT, "index.html")

    @app.get("/api/health")
    def health():
        """Return a small liveness payload for local launchers and CI smoke tests."""
        return jsonify({
            "status": "ok",
            "version": app.config["APP_VERSION"],
            "datasets": len(catalog),
        })

    @app.get("/api/catalog")
    def catalog_view():
        return jsonify([dict(id=k, label=ds.label, names=ds.names, bands=ds.bands, initial=ds.initial,
                             models={m: NETS[m] for m in ds.models}) for k, ds in catalog.items()])

    @app.get("/api/<kind>/<dataset>/<int:i>")
    def query(kind, dataset, i):
        ds = catalog.get(dataset)
        if ds is None or i >= len(ds.names):
            abort(404)
        if kind == "scene":
            h, x, y, scale = ds.scene(i)
            if not (0 <= x < h.shape[1] and 0 <= y < h.shape[0] and np.isfinite(h).all()):
                abort(422)
            return raster(h, Tx=x, Ty=y, Scale=scale)
        band = request.args.get("band")
        if not isinstance(ds, Lunar) or band not in BANDS:
            abort(400)
        if kind == "reference":
            target = ds.reference(i, band)
            return ("", 204) if target is None else raster(target)
        model = request.args.get("model")
        if kind != "predict" or model not in ds.models:
            abort(400)
        pred, ms = ds.infer(i, band, model)
        if not np.isfinite(pred).all():
            abort(500)
        return raster(pred, Ms=ms)

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--demo", action="store_true", help="Ignore local datasets")
    args = parser.parse_args()
    create_app({"lunar": "data/disabled", "seer": "data/disabled"} if args.demo else None).run(
        host="127.0.0.1", port=args.port, debug=False)
