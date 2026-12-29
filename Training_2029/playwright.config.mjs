import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

// End-to-end tests run against the Flask app (app.py) — the same server Posit Connect runs — with
// an admin key and a throwaway settings folder, so publishing a configuration can be tested.
// PYTHON picks the interpreter (default python3; it needs Flask: pip install -r requirements.txt).
// Software WebGL (SwiftShader) is enough to exercise the 3D player headlessly.
process.env.TRAINER_E2E_DATA ??= path.join(os.tmpdir(), `watts-trainer-e2e-${Date.now()}`);

export default defineConfig({
  testDir: 'tests/e2e',
  // Software WebGL can take minutes to compile and draw on shared CI runners.
  // The measured video startup and timing limits are asserted separately.
  timeout: 300_000,
  retries: 0,
  workers: 1, // the configuration tests publish to the shared server
  use: {
    baseURL: 'http://127.0.0.1:4173/',
    viewport: { width: 1280, height: 800 },
    launchOptions: { executablePath: process.env.CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: `${process.env.PYTHON || 'python3'} app.py`,
    env: { PORT: '4173', WATTS_TRAINER_ADMIN_KEY: 'e2e-admin-key', WATTS_TRAINER_DATA_DIR: process.env.TRAINER_E2E_DATA },
    url: 'http://127.0.0.1:4173/healthz',
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
