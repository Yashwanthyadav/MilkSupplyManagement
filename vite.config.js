import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
    build: {
        rollupOptions: {
            input: {
                dashboard: resolve(projectRoot, 'pages/index.html'),
                login: resolve(projectRoot, 'pages/login.html'),
                delivery: resolve(projectRoot, 'pages/delivery.html'),
                ownerDeliveries: resolve(
                    projectRoot,
                    'pages/owner-deliveries.html'
                )
            }
        }
    }
});
