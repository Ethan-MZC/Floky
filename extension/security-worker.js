// A native action handler grants activeTab for this click. The built-in
// openPanelOnActionClick shortcut can open a panel without granting tab access.
chrome.action.onClicked.addListener(tab => {
  chrome.sidePanel.open({windowId:tab.windowId}).catch(() => {});
});
