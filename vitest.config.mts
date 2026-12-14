import { playwright } from '@vitest/browser-playwright';
import commonjs from 'vite-plugin-commonjs';
import { defineConfig } from 'vitest/config';
import cjsInterop from './test/vitest/cjs_interop_plugin.mts';

export default defineConfig({
    // `src/` is CommonJS, and Vite only converts CommonJS inside `node_modules`
    plugins: [cjsInterop(), commonjs()],
    // Keep in sync with `esbuildConfig` in esbuild-config.js
    define: {
        global: 'window',
        'define.amd': 'false',
        'process.env.NODE_DEBUG': 'false'
    },
    resolve: {
        alias: {
            regl: '@plotly/regl',
            stream: 'stream-browserify'
        }
    },
    test: {
        include: ['test/vitest/**/*.test.{js,ts}'],
        // Make Plotly throw when it writes an invalid attribute or style value through d3
        setupFiles: ['test/strict-d3.js'],
        restoreMocks: true,
        browser: {
            enabled: true,
            // Set to `false` to show the Vitest UI
            headless: true,
            provider: playwright({
                launchOptions: {
                    args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-sandbox', '--touch-events']
                }
            }),
            instances: [{ browser: 'chromium' }],
            viewport: { width: 1035, height: 800 }
        }
    }
});
