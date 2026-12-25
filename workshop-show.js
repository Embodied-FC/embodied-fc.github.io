(() => {
  const frame = document.getElementById('workshop-frame');
  let observer;

  const observeContent = () => {
    observer?.disconnect();
    const content = frame.contentDocument?.querySelector('main');
    if (!content) return;

    const resizeFrame = () => {
      const border = frame.offsetHeight - frame.clientHeight;
      const height = Math.ceil(content.getBoundingClientRect().height) + border;
      frame.style.height = `${height}px`;
    };

    observer = new ResizeObserver(resizeFrame);
    observer.observe(content, { box: 'border-box' });
    resizeFrame();
  };

  frame.addEventListener('load', observeContent);
  if (frame.contentDocument?.readyState === 'complete') observeContent();
})();
