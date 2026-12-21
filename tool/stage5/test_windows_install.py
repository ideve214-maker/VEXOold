"""Exercise the production install rule in a compiler-free CMake project."""
from pathlib import Path
import os
import shutil
import subprocess
import tempfile
import unittest

RULE = Path(__file__).resolve().parents[2] / 'windows/stage5/install_olm.cmake'
DLL = 'vexo_olm_bridge.dll'


class WindowsInstall(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        shutil.copy(RULE, self.root)
        (self.root / 'CMakeLists.txt').write_text(
            'cmake_minimum_required(VERSION 3.14)\nproject(fixture NONE)\n'
            'set(INSTALL_BUNDLE_LIB_DIR bin)\n'
            'set(CMAKE_VS_PLATFORM_NAME "${TEST_ARCH}")\n'
            'include(install_olm.cmake)\n')

    def configure(self, arch, strict=True):
        return subprocess.run(
            ['cmake', '-S', '.', '-B', 'build', '-DTEST_ARCH=' + arch],
            cwd=self.root, env=dict(os.environ, VEXO_VERIFY_OLM=str(int(strict))),
            capture_output=True, text=True)

    def test_selection(self):
        for arch in ('x64', 'ARM64'):
            folder = self.root / 'native' / arch.lower()
            folder.mkdir(parents=True)
            (folder / DLL).write_text(arch)
        for arch in ('x64', 'ARM64'):
            result = self.configure(arch)
            self.assertEqual(result.returncode, 0, result.stderr)
            subprocess.run(['cmake', '--install', 'build', '--component', 'Runtime',
                            '--prefix', str(self.root / arch)], cwd=self.root, check=True)
            self.assertEqual((self.root / arch / 'bin' / DLL).read_text(), arch)

    def test_missing(self):
        (self.root / 'native').mkdir()
        (self.root / 'native' / DLL).write_text('legacy')
        self.assertIn('Missing', self.configure('x64').stderr)
        self.assertEqual(self.configure('x64', strict=False).returncode, 0)
        self.assertIn('Unsupported Windows target', self.configure('Win32').stderr)


if __name__ == '__main__':
    unittest.main()
