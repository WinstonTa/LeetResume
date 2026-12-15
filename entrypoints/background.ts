export default defineBackground(() => {
  // Placeholder: the sync queue (GitHub Git Data API) lands here in a later increment.
  console.log('LeetResume background ready', { id: browser.runtime.id });
});
