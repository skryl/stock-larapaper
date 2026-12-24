"""Build two independent LaraPaper import ZIPs, using only the Python standard library."""
import json
from pathlib import Path
from textwrap import indent
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
LAYOUTS = ("shared", "full", "half_horizontal", "half_vertical", "quadrant")


def archive(name, files):
    target = ROOT / "dist" / name
    target.parent.mkdir(exist_ok=True)
    with ZipFile(target, "w") as out:
        for path, data in sorted(files.items()):
            entry = ZipInfo(path)  # Fixed timestamp and permissions for reviewable rebuilds.
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            out.writestr(entry, data, compress_type=ZIP_DEFLATED)
    print(target.relative_to(ROOT))


def main():
    shared = {f"src/{name}.liquid": (ROOT / "src" / f"{name}.liquid").read_bytes()
              for name in LAYOUTS}
    shared["PROVENANCE.md"] = (ROOT / "PROVENANCE.md").read_bytes()
    code = (ROOT / "src/transform.js").read_bytes()
    if len(code) > 200_000:
        raise ValueError("Transform exceeds LaraPaper 0.52.1 import limit")
    archive("stock-price-js.zip", {
        **shared,
        "src/settings.yml": (ROOT / "src/settings.yml").read_bytes(),
        "src/transform.js": code,
    })

    # The importer calls json_decode on a YAML string. Never include code, polling
    # settings or any of the transform recipe's configuration in the mock ZIP.
    payload = (ROOT / "tests/fixtures/mock.json").read_text(encoding="utf-8")
    if json.loads(payload)["demo"] is not True:
        raise ValueError("Preview must be labelled as mock data")
    settings = ("name: Stock Prices (MOCK DATA)\nstrategy: static\n"
                "refresh_interval: 15\nstatic_data: |-\n" + indent(payload, "  "))
    archive("stock-price-mock.zip", {**shared, "src/settings.yml": settings})


if __name__ == "__main__":
    main()
