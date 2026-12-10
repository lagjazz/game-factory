"""Asset Manifest Registry with RAW -> PROCESSING -> REVIEW -> APPROVED lifecycle & license_tier gate."""
from __future__ import annotations

import json
import time
from pathlib import Path


class AssetRegistry:
    def __init__(self, manifest_path: Path):
        self.manifest_path = manifest_path
        self.manifest_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.manifest_path.exists():
            self._write({"schema_version": "1.0", "assets": {}})

    def _read(self) -> dict:
        return json.loads(self.manifest_path.read_text(encoding="utf-8"))

    def _write(self, data: dict) -> None:
        tmp = self.manifest_path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.manifest_path)

    def upsert(self, asset_id: str, record: dict) -> dict:
        data = self._read()
        record = {**data["assets"].get(asset_id, {}), **record, "asset_id": asset_id, "updated_at": int(time.time())}
        data["assets"][asset_id] = record
        self._write(data)
        return record

    def audit_release_licenses(self) -> list[dict]:
        """Return any assets that violate commercial_safe release policy."""
        data = self._read()
        violations = []
        for aid, rec in data["assets"].items():
            if rec.get("status") == "DEPRECATED":
                continue
            tier = rec.get("license_tier", "requires_review")
            if tier != "commercial_safe":
                violations.append({"asset_id": aid, "license_tier": tier, "status": rec.get("status")})
        return violations
