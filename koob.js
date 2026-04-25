// ═══════════════════════════════════════════════════════════════════
// 1. CONSTANTS & HELPERS
// ═══════════════════════════════════════════════════════════════════
const BREAKPOINTS    = [0, 0.25, 0.50, 0.75, 1.0];
const CROSSFADE_ZONE = 0.025;
const LERP           = 0.12;
const SEEK_THRESHOLD = 1 / 120;

function getTotalScroll() {
  return document.body.scrollHeight - window.innerHeight - window.innerHeight;
}
const isPortrait = () => window.matchMedia('(max-width: 768px) and (orientation: portrait)').matches;

// ═══════════════════════════════════════════════════════════════════
// 2. DOM REFS
// ═══════════════════════════════════════════════════════════════════
const videos           = [1,2,3,4].map(i => document.querySelector(`#video-bg-${i}`));
const crossfadeOverlay = document.querySelector('#crossfade-overlay');
const flashWhite       = document.querySelector('#flash-white');
const spillFlash       = document.querySelector('#spill-flash');
const scrollHint       = document.querySelector('#scroll-hint');
const loadScreen       = document.querySelector('#s00-load');
const ritualPct        = document.querySelector('#ritual-pct');

// Elements that need specific progress band visibility (like existing koob.js)
const rwPressure       = document.querySelector('#rw-pressure');
const rwHeat           = document.querySelector('#rw-heat');
const rwSeven          = document.querySelector('#rw-seven');

// ═══════════════════════════════════════════════════════════════════
// 3. STATE
// ═══════════════════════════════════════════════════════════════════
let rawProgress    = 0;
let smoothProgress = 0;
let lastProgress   = -1;
let lastTimestamp  = 0;
let lastActiveIdx  = -1;
const lastVideoTime = [0, 0, 0, 0];
let loadDismissed  = false;

// ═══════════════════════════════════════════════════════════════════
// 4. VIDEO INIT (SEQUENTIAL PRELOAD)
// ═══════════════════════════════════════════════════════════════════
const landscapeSrcs = ['Video1.mp4', 'Video2.mp4', 'Video3.mp4', 'Video4.mp4'];
const portraitSrcs  = ['Video1-portrait.mp4', 'Video2-portrait.mp4', 'Video3-portrait.mp4', 'Video4-portrait.mp4'];

function setupVideo(v, src) {
  if (!v) return Promise.resolve();
  return new Promise(resolve => {
    v.muted      = true;
    v.playsInline = true;
    v.preload    = 'auto';
    v.pause();
    v.src        = src;
    v.load();
    v.addEventListener('canplay', resolve, { once: true });
    v.addEventListener('loadeddata', () => { v.currentTime = 0.001; }, { once: true });
    // Resolve after 5s regardless
    setTimeout(resolve, 5000);
  });
}

// ReadyState Guard + Pending Seek
videos.forEach(v => {
  if (!v) return;
  v.addEventListener('canplay', () => {
    if (v._pendingSeek !== undefined) {
      v.currentTime = v._pendingSeek;
      delete v._pendingSeek;
    }
  });
});

async function initVideos() {
  const srcs = isPortrait() ? portraitSrcs : landscapeSrcs;
  
  // Video1 first
  await setupVideo(videos[0], srcs[0]);

  // Then load 2, 3, 4 in parallel
  Promise.all([
    setupVideo(videos[1], srcs[1]),
    setupVideo(videos[2], srcs[2]),
    setupVideo(videos[3], srcs[3])
  ]);
}

// ═══════════════════════════════════════════════════════════════════
// 5. SCROLL CAPTURE
// ═══════════════════════════════════════════════════════════════════
function dismissLoadScreen() {
  if (loadDismissed || !loadScreen) return;
  loadDismissed = true;
  loadScreen.classList.add('dismissing');
  setTimeout(() => {
    loadScreen.style.opacity = '0';
    loadScreen.style.transition = 'opacity 0.6s ease 0.3s';
    setTimeout(() => { loadScreen.style.display = 'none'; }, 1000);
  }, 100);
}

window.addEventListener('scroll', () => {
  const TOTAL = getTotalScroll();
  const raw   = Math.max(0, window.scrollY - window.innerHeight);
  rawProgress = Math.max(0, Math.min(raw / TOTAL, 1));

  if (!loadDismissed && window.scrollY > 5) {
    dismissLoadScreen();
  }
}, { passive: true });

window.addEventListener('click', dismissLoadScreen, { once: true });
window.addEventListener('touchstart', dismissLoadScreen, { passive: true, once: true });
window.addEventListener('wheel', (e) => {
  if (e.deltaY > 0) dismissLoadScreen();
}, { passive: true });

// Handle early scroll on load
window.addEventListener('load', () => {
  if (window.scrollY > 10 && loadScreen) {
    loadScreen.style.opacity = '0';
    loadScreen.style.display = 'none';
    loadDismissed = true;
  }
});

// ═══════════════════════════════════════════════════════════════════
// 6. rAF LOOP
// ═══════════════════════════════════════════════════════════════════
function tick(ts) {
  requestAnimationFrame(tick);

  const delta = Math.min(ts - lastTimestamp, 50);
  lastTimestamp = ts;
  
  const alpha = 1 - Math.pow(1 - LERP, delta / 16.67);
  smoothProgress += (rawProgress - smoothProgress) * alpha;

  if (Math.abs(smoothProgress - lastProgress) < 0.0002) return;
  lastProgress = smoothProgress;

  const p = smoothProgress;

  updateVideos(p);
  updateCrossfade(p);
  updateUI(p);
  tickTextAnimations(p);
}
requestAnimationFrame(tick);

// ═══════════════════════════════════════════════════════════════════
// 7. UPDATE PIPELINE
// ═══════════════════════════════════════════════════════════════════
function updateVideos(progress) {
  const idx = progress < 0.25 ? 0
            : progress < 0.50 ? 1
            : progress < 0.75 ? 2
            : 3;

  const segStart    = BREAKPOINTS[idx];
  const segEnd      = BREAKPOINTS[idx + 1];
  const segProgress = (progress - segStart) / (segEnd - segStart);

  // Visibility & Opacity culling
  if (idx !== lastActiveIdx) {
    videos.forEach((v, i) => {
      if (v) {
        v.style.opacity = i === idx ? '1' : '0';
        v.style.visibility = i === idx ? 'visible' : 'hidden';
      }
    });
    lastActiveIdx = idx;
  }

  // Seek
  const v = videos[idx];
  if (!v) return;
  const dur = v.duration;
  if (!dur || isNaN(dur)) return;

  const targetTime = Math.min(segProgress, 0.9999) * dur;

  if (Math.abs(targetTime - lastVideoTime[idx]) < SEEK_THRESHOLD) return;

  lastVideoTime[idx] = targetTime;
  
  if (v.readyState < 2) {
    v._pendingSeek = targetTime;
    return;
  }
  v.currentTime = targetTime;
}

function updateCrossfade(progress) {
  let crossOpacity = 0;
  [0.25, 0.50, 0.75].forEach(bp => {
    const dist = Math.abs(progress - bp);
    if (dist < CROSSFADE_ZONE) {
      crossOpacity = Math.max(crossOpacity, 1 - dist / CROSSFADE_ZONE);
    }
  });
  if (crossfadeOverlay) crossfadeOverlay.style.opacity = crossOpacity;

  if (flashWhite) {
    const dw = Math.abs(progress - 0.50);
    flashWhite.style.opacity = dw < 0.008
      ? Math.max(0, 0.85 - (dw / 0.008) * 0.85) : 0;
  }

  if (spillFlash) {
    const ds = Math.abs(progress - 0.82);
    spillFlash.style.opacity = Math.max(0, 0.9 - ds * 30);
  }
}

function updateUI(p) {
  if (scrollHint) {
    scrollHint.style.opacity = Math.max(0, 1 - p * 40);
  }

  // Ritual Counter (S02)
  if (p >= 0.25 && p < 0.50 && ritualPct) {
    const seg = (p - 0.25) / 0.25;
    ritualPct.textContent = String(Math.round(seg * 100)).padStart(2, '0');
  }

  // Word Visibility
  if (rwPressure) rwPressure.classList.toggle('visible', p >= 0.28 && p < 0.34);
  if (rwHeat)     rwHeat.classList.toggle('visible', p >= 0.34 && p < 0.40);
  if (rwSeven)    rwSeven.classList.toggle('visible', p >= 0.40 && p < 0.48);
}

// ═══════════════════════════════════════════════════════════════════
// 8. VISIBILITY + RESIZE
// ═══════════════════════════════════════════════════════════════════
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    lastProgress = -1;
    lastTimestamp = performance.now();
  }
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const TOTAL = getTotalScroll();
    const raw   = Math.max(0, window.scrollY - window.innerHeight);
    rawProgress = Math.max(0, Math.min(raw / TOTAL, 1));
    lastProgress = -1;
  }, 150);
});

// ═══════════════════════════════════════════════════════════════════
// 9. TEXT ANIMATION ENGINE (Preserved)
// ═══════════════════════════════════════════════════════════════════
const textAnimations = [];

function registerTextAnim(el, opts) {
  if (!el) return;
  textAnimations.push({ el, opts, state: 'idle' });
}

function tickTextAnimations(progress) {
  textAnimations.forEach(item => {
    const { el, opts } = item;
    const { triggerAt, exitAt = triggerAt + 0.12, type } = opts;
    const inside = progress >= triggerAt && progress < exitAt;

    if (inside && item.state !== 'in') {
      item.state = 'in';
      animateIn(el, type);
    } else if (!inside && item.state === 'in') {
      item.state = 'out';
      animateOut(el, type);
    }
  });
}

function animateIn(el, type) {
  el.style.transition = 'none';
  switch (type) {
    case 'slice-up':
      el.querySelectorAll('.line-inner').forEach((ln, i) => {
        ln.style.transform = 'translateY(110%)';
        ln.style.opacity   = '0';
        setTimeout(() => {
          ln.style.transition = `transform 0.75s cubic-bezier(0.16,1,0.3,1) ${i * 0.09}s,
                                  opacity 0.4s ease ${i * 0.09}s`;
          ln.style.transform = 'translateY(0)';
          ln.style.opacity   = '1';
        }, 16);
      });
      break;

    case 'slice-right':
      el.querySelectorAll('.line-inner').forEach((ln, i) => {
        ln.style.transform = 'translateX(-48px)';
        ln.style.opacity   = '0';
        setTimeout(() => {
          ln.style.transition = `transform 0.8s cubic-bezier(0.16,1,0.3,1) ${i * 0.1}s,
                                  opacity 0.5s ease ${i * 0.1}s`;
          ln.style.transform = 'translateX(0)';
          ln.style.opacity   = '1';
        }, 16);
      });
      break;

    case 'slice-left':
      el.querySelectorAll('.line-inner').forEach((ln, i) => {
        ln.style.transform = 'translateX(48px)';
        ln.style.opacity   = '0';
        setTimeout(() => {
          ln.style.transition = `transform 0.8s cubic-bezier(0.16,1,0.3,1) ${i * 0.1}s,
                                  opacity 0.5s ease ${i * 0.1}s`;
          ln.style.transform = 'translateX(0)';
          ln.style.opacity   = '1';
        }, 16);
      });
      break;

    case 'char-rain':
      el.querySelectorAll('.char').forEach((ch) => {
        const delay = Math.random() * 0.35;
        ch.style.transform = 'translateY(-60px) rotate(-8deg)';
        ch.style.opacity   = '0';
        setTimeout(() => {
          ch.style.transition = `transform 0.6s cubic-bezier(0.34,1.56,0.64,1) ${delay}s,
                                  opacity 0.3s ease ${delay}s`;
          ch.style.transform = 'translateY(0) rotate(0deg)';
          ch.style.opacity   = '1';
        }, 16);
      });
      break;

    case 'scramble':
      const glyphs = '!<>-_\\/[]{}—=+*^?#@$%&';
      el.querySelectorAll('.char').forEach((ch, i) => {
        const final = ch.dataset.char;
        let frame   = 0;
        const total = 8 + Math.floor(Math.random() * 8);
        const interval = setInterval(() => {
          ch.textContent = frame >= total
            ? final
            : glyphs[Math.floor(Math.random() * glyphs.length)];
          ch.style.opacity = frame >= total ? '1' : String(0.3 + Math.random() * 0.7);
          frame++;
          if (frame > total + 2) clearInterval(interval);
        }, 40 + i * 15);
      });
      break;

    case 'word-blur-in':
      el.querySelectorAll('.word').forEach((w, i) => {
        w.style.opacity = '0';
        w.style.filter  = 'blur(12px)';
        w.style.transform = 'translateY(6px)';
        setTimeout(() => {
          w.style.transition = `all 0.9s cubic-bezier(0.16,1,0.3,1) ${i * 0.08}s`;
          w.style.opacity   = '1';
          w.style.filter    = 'blur(0)';
          w.style.transform = 'translateY(0)';
        }, 16);
      });
      break;

    case 'card-rise':
      el.style.transform = 'translateY(40px)';
      el.style.opacity   = '0';
      setTimeout(() => {
        el.style.transition = 'transform 0.85s cubic-bezier(0.16,1,0.3,1), opacity 0.6s ease';
        el.style.transform  = 'translateY(0)';
        el.style.opacity    = '1';
      }, 16);
      break;

    case 'line-draw':
      el.style.transform = 'scaleX(0)';
      el.style.transformOrigin = 'left';
      setTimeout(() => {
        el.style.transition = 'transform 0.9s cubic-bezier(0.16,1,0.3,1)';
        el.style.transform  = 'scaleX(1)';
      }, 16);
      break;

    case 'fade':
      el.style.opacity = '0';
      setTimeout(() => {
        el.style.transition = 'opacity 0.7s ease';
        el.style.opacity    = '1';
      }, 16);
      break;
  }
}

function animateOut(el, type) {
  if (type === 'card-rise') {
    el.style.transition = 'transform 0.4s ease, opacity 0.35s ease';
    el.style.transform  = 'translateY(-20px)';
    el.style.opacity    = '0';
  } else {
    el.style.transition = 'opacity 0.35s ease';
    el.style.opacity    = '0';
  }
}

function prepareLines(el) {
  if (!el) return;
  const html = el.innerHTML;
  el.innerHTML = html.split('<br>').map(line =>
    `<span class="line"><span class="line-inner">${line.trim()}</span></span>`
  ).join('');
}

function prepareChars(el) {
  if (!el) return;
  const text = el.textContent;
  el.innerHTML = [...text].map(ch =>
    `<span class="char" data-char="${ch === ' ' ? '&nbsp;' : ch}">${ch === ' ' ? '&nbsp;' : ch}</span>`
  ).join('');
}

function prepareWords(el) {
  if (!el) return;
  const words = el.textContent.split(' ');
  el.innerHTML = words.map(w => `<span class="word">${w}</span>`).join(' ');
}

// ═══════════════════════════════════════════════════════════════════
// 10. CURSOR (Preserved)
// ═══════════════════════════════════════════════════════════════════
const dot  = document.querySelector('#cursor-dot');
const ring = document.querySelector('#cursor-ring');

if (dot && ring) {
  document.addEventListener('mousemove', e => {
    dot.style.left  = e.clientX + 'px';
    dot.style.top   = e.clientY + 'px';
    requestAnimationFrame(() => {
      ring.style.left = e.clientX + 'px';
      ring.style.top  = e.clientY + 'px';
    });
  });

  document.addEventListener('mousedown', () => {
    dot.style.transform  = 'translate(-50%,-50%) scale(0.5)';
    ring.style.transform = 'translate(-50%,-50%) scale(0.8)';
  });
  document.addEventListener('mouseup', () => {
    dot.style.transform  = '';
    ring.style.transform = '';
  });
}

// ═══════════════════════════════════════════════════════════════════
// 11. FILM GRAIN (Preserved)
// ═══════════════════════════════════════════════════════════════════
const grainCanvas  = document.querySelector('#grain-canvas');
if (grainCanvas) {
  const grainCtx = grainCanvas.getContext('2d');

  function drawGrain() {
    grainCanvas.width  = window.innerWidth;
    grainCanvas.height = window.innerHeight;
    const img = grainCtx.createImageData(grainCanvas.width, grainCanvas.height);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i+1] = img.data[i+2] = v;
      img.data[i+3] = 255;
    }
    grainCtx.putImageData(img, 0, 0);
    requestAnimationFrame(drawGrain);
  }
  
  drawGrain();
}

// ═══════════════════════════════════════════════════════════════════
// 12. DOMContentLoaded INIT
// ═══════════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  initVideos();

  // S01 Hero tagline
  registerTextAnim(document.querySelector('#hero-tagline'), {
    triggerAt: 0.04, exitAt: 0.22, type: 'slice-up'
  });

  // S03 Brew
  prepareChars(document.querySelector('#brew-year'));
  prepareWords(document.querySelector('#brew-body'));
  prepareWords(document.querySelector('#brew-sub'));

  registerTextAnim(document.querySelector('#brew-label'), { triggerAt: 0.52, exitAt: 0.73, type: 'fade' });
  registerTextAnim(document.querySelector('#brew-year'), { triggerAt: 0.52, exitAt: 0.73, type: 'scramble' });
  registerTextAnim(document.querySelector('#brew-body'), { triggerAt: 0.54, exitAt: 0.72, type: 'word-blur-in' });
  registerTextAnim(document.querySelector('#brew-sub'),  { triggerAt: 0.56, exitAt: 0.72, type: 'word-blur-in' });

  // S04 Menu
  const m1 = document.querySelector('#menu-1');
  const m2 = document.querySelector('#menu-2');
  const m3 = document.querySelector('#menu-3');

  if (m1) prepareLines(m1.querySelector('.menu-name'));
  if (m2) prepareLines(m2.querySelector('.menu-name'));
  if (m3) prepareLines(m3.querySelector('.menu-name'));

  registerTextAnim(m1, { triggerAt: 0.76, exitAt: 0.95, type: 'slice-right' });
  registerTextAnim(m2, { triggerAt: 0.78, exitAt: 0.95, type: 'slice-right' });
  registerTextAnim(m3, { triggerAt: 0.80, exitAt: 0.95, type: 'slice-right' });

  // S05 Spill
  prepareChars(document.querySelector('#spill-word'));
  registerTextAnim(document.querySelector('#spill-word'), { triggerAt: 0.82, exitAt: 0.98, type: 'char-rain' });

  // S06 Puddle
  prepareLines(document.querySelector('#puddle-editorial'));
  registerTextAnim(document.querySelector('#puddle-editorial'), { triggerAt: 0.90, exitAt: 1.0, type: 'slice-up' });
  registerTextAnim(document.querySelector('#puddle-card'), { triggerAt: 0.92, exitAt: 1.0, type: 'card-rise' });
});