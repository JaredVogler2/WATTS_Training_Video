import { defineConfig } from '@playwright/test';

// End-to-end tests run against the static site served by Python's built-in server (no Flask
// needed). Software WebGL (SwiftShader) is enough to exercise the 3D player headlessly.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4173/',
    viewport: { width: 1280, height: 800 },
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'python3 -m http.server 4173 --bind 127.0.0.1 --directory static',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: true,
    stdout: 'ignore',
    stderr: 'ignore',
  },
});
