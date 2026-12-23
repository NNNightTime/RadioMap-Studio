from pathlib import Path

import numpy as np

from app import create_app, raster


def make_client(tmp_path: Path):
    app = create_app({"lunar": str(tmp_path / "missing-lunar"), "seer": str(tmp_path / "missing-seer")})
    app.config.update(TESTING=True)
    return app.test_client()


def test_health_reports_local_service(tmp_path):
    response = make_client(tmp_path).get("/api/health")
    assert response.status_code == 200
    assert response.get_json() == {"status": "ok", "version": "0.2.0", "datasets": 0}


def test_catalog_is_json_without_optional_datasets(tmp_path):
    response = make_client(tmp_path).get("/api/catalog")
    assert response.status_code == 200
    assert response.get_json() == []
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["Cache-Control"] == "no-store"


def test_cross_site_api_request_is_rejected(tmp_path):
    response = make_client(tmp_path).get("/api/health", headers={"Sec-Fetch-Site": "cross-site"})
    assert response.status_code == 403


def test_raster_preserves_float32_bytes_and_metadata():
    values = np.arange(16, dtype=np.float32).reshape(4, 4)
    response = raster(values, Tx=2, Ty=1)
    assert response.status_code == 200
    assert response.headers["X-Tx"] == "2"
    assert response.headers["X-Ty"] == "1"
    assert np.frombuffer(response.get_data(), dtype="<f4").reshape(4, 4).tolist() == values.tolist()
