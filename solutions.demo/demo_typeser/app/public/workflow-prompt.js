(() => {
  const button = document.getElementById("copy-prompt");
  const prompt = document.getElementById("workflow-prompt");
  const status = document.getElementById("copy-status");
  if (!navigator.clipboard?.writeText) return;

  button.hidden = false;
  button.addEventListener("click", async () => {
    status.textContent = "";
    try {
      await navigator.clipboard.writeText(prompt.textContent.trim());
      status.textContent = "Copied";
    } catch {
      status.textContent = "Select the text to copy it manually.";
    }
  });
})();
