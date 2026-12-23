import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest
import zipfile

package_source = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/package-source.py"))["package_source"]


class SourcePackageTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        for name in ("vite.config.mts", "tsconfig.json", "eslint.config.js", ".htmlvalidate.json", ".stylelintrc",
                     ".gitignore", ".nvmrc", "README.md", "README-REVIEWERS.md", "PRIVACY.md",
                     "CHANGELOG.md", "LICENSE", "docs/AMO_REVIEWER_NOTES.md",
                     "scripts/build-extension.mjs", "test/new-untracked.test.js"):
            self.write(name, "source fixture\n")
        self.write("package.json", json.dumps({"version": "3.1.1"}))
        self.write("src/manifest.json", json.dumps({"version": "3.1.1"}))
        self.write("package-lock.json", json.dumps({"version": "3.1.1", "packages": {"": {"version": "3.1.1"}}}))
        self.write("src/runtime.js", "current working tree contents\n")

    def write(self, name, contents):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(contents)

    def test_packages_current_sources_without_git_or_private_build_files(self):
        for name in (".env", ".git/config", ".codex/private.md", "node_modules/private.js",
                     "dist/old.js", "src/.env", "scripts/__pycache__/private.pyc",
                     "docs/superpowers/private.md"):
            self.write(name, "must not be packaged")
        output = self.root / "source.zip"
        package_source(self.root, output)
        with zipfile.ZipFile(output) as archive:
            self.assertEqual(archive.read("src/runtime.js"), b"current working tree contents\n")
            self.assertIn("test/new-untracked.test.js", archive.namelist())
            self.assertIn("docs/AMO_REVIEWER_NOTES.md", archive.namelist())
            self.assertIn("package-lock.json", archive.namelist())
            self.assertEqual(archive.read(".stylelintrc"), (self.root / ".stylelintrc").read_bytes())
            self.assertFalse(any("private" in name or name.endswith(".env") for name in archive.namelist()))

    def test_archives_are_deterministic(self):
        first, second = self.root / "one.zip", self.root / "two.zip"
        package_source(self.root, first)
        package_source(self.root, second)
        self.assertEqual(hashlib.sha256(first.read_bytes()).digest(), hashlib.sha256(second.read_bytes()).digest())

    def test_rejects_mismatched_release_versions(self):
        self.write("src/manifest.json", json.dumps({"version": "3.1.0"}))
        output = self.root / "source.zip"
        with self.assertRaises(ValueError):
            package_source(self.root, output)
        self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
