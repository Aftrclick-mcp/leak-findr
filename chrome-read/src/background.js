// Opens the side panel when the toolbar button is clicked. Nothing else: reads run in the panel, not in this worker.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
