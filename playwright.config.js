import { defineConfig, devices } from '@playwright/test';

// WebGL por software: o caminho de GPU do Chromium headless perdeu o contexto da cena na inicialização
// nesta máquina (intermitente); os testes verificam comportamento, não desempenho.
const SOFTWARE_GL = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };

export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.js/,
  timeout: 90_000,
  // porta própria: uma página espelho.html aberta no uso real (8443) disputaria a transmissão do teste
  use: { baseURL: 'https://localhost:8444', ignoreHTTPSErrors: true, screenshot: 'only-on-failure' },
  webServer: {
    command: 'npx vite build && npx vite preview --port 8444', url: 'https://localhost:8444', ignoreHTTPSErrors: true, reuseExistingServer: false, timeout: 120_000,
    env: { ...process.env, GLASS_MOUSE_FALSO: '1' }, // controle do PC nos testes nunca mexe no mouse real
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, launchOptions: SOFTWARE_GL } },
    { name: 'iphone', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, launchOptions: SOFTWARE_GL } },
    // motor WebKit (mesmo do Safari) emulando iPhone — aproximação possível no Windows, não substitui o aparelho
    { name: 'webkit-iphone', use: { ...devices['iPhone 15'] } },
  ],
});
