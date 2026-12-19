(() => {
  if (!navigator.clipboard?.writeText) return;

  function enableCopy(buttonId, textId, statusId) {
    const button = document.getElementById(buttonId);
    if (!button) return;
    const source = document.getElementById(textId);
    const status = document.getElementById(statusId);

    button.hidden = false;
    button.addEventListener("click", async () => {
      status.textContent = "";
      try {
        await navigator.clipboard.writeText(source.textContent.trim());
        status.textContent = "Copied";
      } catch {
        status.textContent = "Select the text to copy it manually.";
      }
    });
  }

  enableCopy("copy-prompt", "workflow-prompt", "copy-status");
  enableCopy("copy-skill", "skill-command", "skill-copy-status");
})();
