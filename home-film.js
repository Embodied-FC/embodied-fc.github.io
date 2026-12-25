(() => {
  const trigger = document.getElementById("film-open");
  const dialog = document.getElementById("film-dialog");
  const player = document.getElementById("film-player");
  const message = document.getElementById("film-message");

  if (typeof dialog.showModal !== "function") return;

  const direct = document.getElementById("film-direct");
  // Local static servers may ignore byte ranges, making Chrome seek back to 0.
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
  let loading;
  const outside = (event) => {
    const bounds = dialog.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom;
  };
  let backdropPress = false;
  trigger.setAttribute("aria-haspopup", "dialog");

  trigger.addEventListener("click", async (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    message.hidden = true;
    direct.href = trigger.href;
    dialog.showModal();
    if (local) {
      const request = loading = new AbortController();
      try {
        const response = await fetch(trigger.href, {signal: request.signal});
        if (!response.ok) throw Error("Film unavailable");
        const file = await response.blob();
        if (request.signal.aborted) return;
        player.src = URL.createObjectURL(file);
      } catch {
        if (!request.signal.aborted) message.hidden = false;
        return;
      }
    } else if (player.src !== trigger.href || player.error) {
      player.src = trigger.href;
    }
    player.play().catch(() => {
      if (player.error && dialog.open) message.hidden = false;
    });
  });
  player.addEventListener("error", () => { message.hidden = false; });
  dialog.addEventListener("close", () => {
    loading?.abort();
    player.pause();
    if (player.src.startsWith("blob:")) {
      URL.revokeObjectURL(player.src);
      player.removeAttribute("src");
      player.load();
    }
    trigger.focus({preventScroll: true});
  });
  dialog.addEventListener("pointerdown", (event) => {
    backdropPress = event.target === dialog && outside(event);
  });
  dialog.addEventListener("click", (event) => {
    if (backdropPress && event.target === dialog && outside(event)) dialog.close();
    backdropPress = false;
  });
})();
