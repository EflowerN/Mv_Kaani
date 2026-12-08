import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Pad maskable/apple icons with the icon's own background instead of white
const background = '#13161b';

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background } },
  },
  images: ['public/favicon.svg'],
});
