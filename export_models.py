"""Export trusted local PyTorch models. The application only loads the ONNX graphs."""
import argparse
import importlib.util
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
from torch import nn

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "weights"


def module(path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def restore(net, path):
    state = torch.load(path, map_location="cpu", weights_only=True)
    net.load_state_dict(state["model"])
    return net.eval()


class RadioUNet(nn.Module):
    def __init__(self, base):
        super().__init__()
        model = module(base / "RadioUNet/modules.py").RadioWNet(inputs=3, phase="secondU")
        self.model = restore(model, base / "runs/both-50-50/radiownet_both_masked_secondU_best.pt")

    def forward(self, x):
        return self.model(x)[1]


class PMNet(nn.Module):
    def __init__(self, base):
        super().__init__()
        runs = base / "runs/RadioLunaDiff/radiolunadiff"
        k2 = module(base / "k2net/diff_modules.py").K2_UNet(inputs=5, k2_bin=True)
        pm = module(base / "pmnet/models/pmnet_v3.py").PMNet(
            n_blocks=[3, 3, 27, 3], atrous_rates=[6, 12, 18],
            multi_grids=[1, 2, 4], output_stride=8, in_ch=6)
        self.k2 = restore(k2, runs / "k2/best.pt")
        self.pmnet = restore(pm, runs / "pmnet/best.pt")

    def forward(self, x):
        h = x[:, :1]
        smooth = nn.functional.avg_pool2d(h, 9, 1, 4, count_include_pad=False)
        features = torch.cat((h, (h - smooth + 0.5).clamp(0, 1), x[:, 1:]), 1)
        k2 = self.k2(features).sigmoid()
        return self.pmnet(torch.cat((features, k2), 1)).clamp(0, 1)


@torch.no_grad()
def export(name, model, channels):
    model.eval()
    x = torch.zeros(1, channels, 256, 256)
    x[:, 0] = torch.rand(256, 256) * 0.1
    x[:, 1, 120, 150] = 1
    if channels == 4:
        x[:, 3] = 0.72
    path = OUT / (name + ".tmp.onnx")
    torch.onnx.export(model, x, str(path), opset_version=17,
                      input_names=["scene"], output_names=["prediction"])
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    for band in (0, 1):
        x[:, 2] = band
        expected = model(x).numpy()
        got = session.run(None, {"scene": x.numpy()})[0]
        assert np.isfinite(got).all()
        np.testing.assert_allclose(got, expected, rtol=1e-4, atol=2e-5)
        print(name, band, "max |ONNX - torch|:", np.max(np.abs(got - expected)))
    del session
    path.replace(OUT / (name + ".onnx"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=("radiounet", "pmnet", "both"), default="both")
    args = parser.parse_args()
    cfg = json.loads((ROOT / "local.json").read_text(encoding="utf-8-sig"))
    torch.set_num_threads(4)
    torch.manual_seed(42)
    OUT.mkdir(exist_ok=True)
    if args.model != "pmnet":
        export("radiounet", RadioUNet(ROOT / cfg["baseline"]), 3)
    if args.model != "radiounet":
        export("pmnet", PMNet(ROOT / cfg["lunar_tx"]), 4)
