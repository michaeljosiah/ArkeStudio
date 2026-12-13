const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("aceTrial", {
  generate: options => ipcRenderer.invoke("ace:generate", options),
  cancel: () => ipcRenderer.send("ace:cancel"),
});
