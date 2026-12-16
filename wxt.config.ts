import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  manifest: {
    name: 'LeetResume',
    description: 'Captures your accepted LeetCode solutions and your thought process, and syncs them to GitHub.',
    // MAIN-world content scripts need Chrome 111+.
    minimum_chrome_version: '111',
    // storage: queue, settings, status. alarms: retry and drain timers for the GitHub sync.
    // No host permissions: the GitHub API is called with CORS, and LeetCode access happens
    // through content scripts that are matched to leetcode.com only.
    permissions: ['storage', 'alarms'],
    // Asked for only when the user clicks "Sign in with GitHub": GitHub's sign-in
    // endpoints do not allow CORS, unlike its API.
    optional_host_permissions: ['https://github.com/login/*'],
    action: { default_title: 'LeetResume' },
  },
});
