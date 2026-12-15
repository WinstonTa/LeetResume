import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  manifest: {
    name: 'LeetResume',
    description: 'Captures your accepted LeetCode solutions and your thought process, and syncs them to GitHub.',
    // MAIN-world content scripts need Chrome 111+.
    minimum_chrome_version: '111',
    // Least privilege for now: GitHub access is added with the sync increment.
    permissions: ['storage'],
  },
});
