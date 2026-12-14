import { defineConfig } from '@playwright/test';

// Isolado do produto: build próprio em qa-espacial/.dist e porta 8445 (o e2e principal usa 8444 e dist/).
const SOFTWARE_GL = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.js/,
  outputDir: '.resultados/test-results',
  timeout: 60_000,
  reporter: [['list'], ['json', { outputFile: '.resultados/playwright.json' }]],
  use: { baseURL: 'https://localhost:8445', ignoreHTTPSErrors: true, screenshot: 'only-on-failure' },
  webServer: {
    cwd: '..',
    command: 'npx vite build --logLevel warn --outDir qa-espacial/.dist --emptyOutDir && npx vite preview --port 8445 --strictPort --outDir qa-espacial/.dist',
    url: 'https://localhost:8445', ignoreHTTPSErrors: true, reuseExistingServer: false, timeout: 120_000,
    env: { ...process.env, GLASS_MOUSE_FALSO: '1' }, // segunda trava: os testes já interceptam /controle/ e nunca chegam ao mouse
  },
  projects: [
    { name: 'iphone', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, launchOptions: SOFTWARE_GL } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, launchOptions: SOFTWARE_GL } },
  ],
});
