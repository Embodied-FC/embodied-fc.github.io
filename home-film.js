(() => {
  const trigger = document.getElementById("film-open");
  const dialog = document.getElementById("film-dialog");
  const player = document.getElementById("film-player");
  const message = document.getElementById("film-message");

  trigger.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !dialog.showModal) return;
    event.preventDefault();
    dialog.showModal();
    message.hidden = true;
    if (!player.hasAttribute("src") || player.error) player.src = trigger.href;
    player.play().catch(() => {
      if (player.error && dialog.open) message.hidden = false;
    });
  });
  player.addEventListener("error", () => { message.hidden = false; });
  dialog.addEventListener("close", () => { player.pause(); });
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
})();
