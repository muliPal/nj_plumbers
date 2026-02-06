document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.footer-video').forEach(video => {
    try {
      video.muted = true;
      video.setAttribute('muted', '');
      // try to play; browsers may still block, but this helps in many cases
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          // ignore play rejection
        });
      }
    } catch (e) {
      // ignore
    }
  });
});
