/// <reference types="node" />
// Load the selected TypeSer application and its Vite settings for development or build.
import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import {createTypeSerViteConfig} from './src/tooling/vite-config.ts';

export default defineConfig(({mode}) => createTypeSerViteConfig({
    projectRoot:fileURLToPath(new URL('./',import.meta.url)),mode,
}));
