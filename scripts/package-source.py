"""Create the matching AMO source upload from the current working tree (Python 3.9+)."""

import json
from pathlib import Path
import zipfile


ROOT_FILES = (
    "package.json", "package-lock.json", "vite.config.mts", "tsconfig.json",
    "eslint.config.js", ".htmlvalidate.json", ".stylelintrc", ".gitignore", ".nvmrc", "README.md",
    "README-REVIEWERS.md", "PRIVACY.md", "CHANGELOG.md", "LICENSE",
    "docs/AMO_REVIEWER_NOTES.md",
)
SOURCE_DIRECTORIES = ("src", "scripts", "test")
EXCLUDED_PARTS = {".git", "node_modules", ".codex", ".agents", ".claude", "__pycache__", ".pytest_cache"}


def package_source(root, output):
    root, output = Path(root), Path(output)
    package = json.loads((root / "package.json").read_text(encoding="utf-8"))
    manifest = json.loads((root / "src/manifest.json").read_text(encoding="utf-8"))
    lock = json.loads((root / "package-lock.json").read_text(encoding="utf-8"))
    versions = {package["version"], manifest["version"], lock["version"], lock["packages"][""]["version"]}
    if len(versions) != 1:
        raise ValueError("package.json, manifest.json, and package-lock.json must have the same version")

    files = set(ROOT_FILES)
    for name in ROOT_FILES:
        if not (root / name).is_file() or (root / name).is_symlink():
            raise FileNotFoundError("Required source file missing or symlinked: " + name)
    for name in SOURCE_DIRECTORIES:
        directory = root / name
        if not directory.is_dir():
            raise FileNotFoundError("Required source directory missing: " + name)
        for path in directory.rglob("*"):
            relative = path.relative_to(root)
            if (not path.is_file() or path.is_symlink()
                    or any(part in EXCLUDED_PARTS for part in relative.parts)
                    or path.name == ".DS_Store" or path.name.startswith(".env")
                    or path.suffix in {".pyc", ".pyo"}):
                continue
            files.add(relative.as_posix())

    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name in sorted(files):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, (root / name).read_bytes(),
                             compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    return output


if __name__ == "__main__":
    project = Path(__file__).resolve().parents[1]
    version = json.loads((project / "package.json").read_text(encoding="utf-8"))["version"]
    artifact = package_source(project, project / "web-ext-artifacts" / ("phoenixbox-" + version + "-source.zip"))
    print(artifact)
