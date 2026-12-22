import {
  calculateDueDate,
  calculateNubAngle,
  estimateGender,
} from './predictor.js';
import { analyzeScanImageData } from './scanAnalyzer.js';

async function ensureTemporal() {
  if (typeof Temporal === 'undefined') {
    const mod = await import('https://esm.sh/temporal-polyfill');
    globalThis.Temporal = mod.Temporal;
  }
}

function formatPlainDate(plainDate, style = 'long') {
  return plainDate.toLocaleString(undefined, { dateStyle: style });
}

/**
 * Keeps aria-invalid and aria-describedby error links in sync with :user-invalid
 * (with fallback for browsers lacking :user-invalid) and announces errors politely.
 */
function setupAccessibleValidation(form) {
  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const dirtyState = new WeakMap();
  const flagged = new WeakSet();
  const announced = new WeakSet();

  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.className = 'visually-hidden';
  document.body.append(announcer);

  let announceTimer;
  let announcedField;

  const linkError = (el, shown) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const announceError = (el) => {
    const errorEl = document.getElementById(el.dataset.error);
    if (!errorEl) return;
    const labelEl = el.labels?.[0];
    const labelText = labelEl ? `${labelEl.textContent.replace('*', '').trim()}: ` : '';
    const errorText = errorEl.textContent.replace(/\s+/g, ' ').trim();
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = setTimeout(() => {
      announcer.textContent = `${labelText}${errorText}`;
    }, 450);
  };

  const isFieldInvalid = (el) => {
    if (supportsUserInvalid) {
      return el.matches(':user-invalid');
    }
    return el.classList.contains('user-invalid-fallback');
  };

  const syncAria = (el, announce = false) => {
    if (!el.matches?.('input, select, textarea')) return;
    const invalid = isFieldInvalid(el);
    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  const updateFallbackState = (el) => {
    if (supportsUserInvalid || !el.checkValidity) return;
    const isValid = el.validity.valid;
    el.classList.toggle('user-invalid-fallback', !isValid);
    el.classList.toggle('user-valid-fallback', isValid);
  };

  form.querySelectorAll('input, select, textarea').forEach((el) => {
    el.setAttribute('aria-invalid', 'false');
  });

  form.addEventListener(
    'blur',
    (e) => {
      const el = e.target;
      if (!supportsUserInvalid && el.checkValidity) {
        const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
        state.hasBlurred = true;
        dirtyState.set(el, state);
        if (state.hasInteracted) updateFallbackState(el);
      }
      syncAria(el, true);
    },
    true
  );

  form.addEventListener('input', (e) => {
    const el = e.target;
    if (!supportsUserInvalid && el.checkValidity) {
      const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
      state.hasInteracted = true;
      dirtyState.set(el, state);
      if (state.hasBlurred) updateFallbackState(el);
    }
    if (el.hasAttribute('aria-invalid')) syncAria(el);
  });

  form.addEventListener(
    'change',
    (e) => {
      const el = e.target;
      if (!supportsUserInvalid && el.checkValidity) {
        dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
        updateFallbackState(el);
      }
      syncAria(el, true);
    },
    true
  );

  form.addEventListener(
    'invalid',
    (e) => {
      const el = e.target;
      if (!supportsUserInvalid) {
        dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
        updateFallbackState(el);
      }
      announced.add(el);
      syncAria(el);
    },
    true
  );

  return {
    revalidateAll: () => {
      form.querySelectorAll('input, select').forEach((el) => {
        if (!el.checkValidity()) {
          if (!supportsUserInvalid) {
            dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
            updateFallbackState(el);
          }
          syncAria(el);
        }
      });
    },
  };
}

/**
 * Generates an illustrative 12-week ultrasound-style sample image so users can
 * immediately test the Nub Angle measurement tool without uploading a file.
 */
function createSampleUltrasoundDataUrl() {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 440;
  const ctx = c.getContext('2d');

  // Dark ultrasound background with subtle radial sector
  ctx.fillStyle = '#0d1014';
  ctx.fillRect(0, 0, 640, 440);

  const sectorGrad = ctx.createRadialGradient(320, 40, 30, 320, 220, 360);
  sectorGrad.addColorStop(0, '#2a313a');
  sectorGrad.addColorStop(0.6, '#1a2027');
  sectorGrad.addColorStop(1, '#0d1014');

  ctx.beginPath();
  ctx.moveTo(320, 20);
  ctx.arc(320, 20, 390, 0.22 * Math.PI, 0.78 * Math.PI);
  ctx.closePath();
  ctx.fillStyle = sectorGrad;
  ctx.fill();

  // Amniotic sac
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(320, 235, 195, 135, -0.08, 0, Math.PI * 2);
  ctx.fillStyle = '#11151b';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(220, 230, 240, 0.28)';
  ctx.stroke();

  // Baby silhouette (head left, curved spine along bottom, nub on right)
  ctx.fillStyle = 'rgba(218, 226, 235, 0.78)';
  // Head
  ctx.beginPath();
  ctx.ellipse(225, 215, 56, 48, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Torso & curved lower spine
  ctx.beginPath();
  ctx.moveTo(265, 205);
  ctx.quadraticCurveTo(335, 195, 395, 242);
  ctx.quadraticCurveTo(405, 268, 382, 282);
  ctx.quadraticCurveTo(320, 275, 262, 248);
  ctx.closePath();
  ctx.fill();

  // Subtle bright spine line
  ctx.beginPath();
  ctx.moveTo(275, 246);
  ctx.quadraticCurveTo(330, 268, 385, 273);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Genital nub (tilted ~35 deg upward for demonstration)
  ctx.beginPath();
  ctx.moveTo(392, 252);
  ctx.lineTo(424, 232);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.lineWidth = 5;
  ctx.stroke();

  // Little limb hints
  ctx.fillStyle = 'rgba(205, 215, 225, 0.65)';
  ctx.beginPath();
  ctx.ellipse(295, 192, 24, 10, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(402, 278, 26, 11, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Ultrasound HUD text
  ctx.fillStyle = 'rgba(220, 230, 240, 0.72)';
  ctx.font = '13px monospace';
  ctx.fillText('SAMPLE 12W 2D  |  CRL 58mm', 28, 32);
  ctx.fillText('MI 0.8   TIS 0.2', 490, 32);

  return c.toDataURL('image/png');
}

function initApp() {
  const form = document.getElementById('prediction-form');
  const validator = setupAccessibleValidation(form);

  // Method switching
  const methodRadios = form.querySelectorAll('input[name="calcMethod"]');
  const panels = {
    lmp: document.getElementById('panel-lmp'),
    scan: document.getElementById('panel-scan'),
    conception: document.getElementById('panel-conception'),
  };
  const requiredByMethod = {
    lmp: ['lmp-date'],
    scan: ['ultrasound-date', 'scan-weeks'],
    conception: ['conception-date'],
  };

  function syncMethodPanels(activeMethod) {
    for (const [key, panel] of Object.entries(panels)) {
      const isActive = key === activeMethod;
      panel.hidden = !isActive;
      for (const id of requiredByMethod[key]) {
        const el = document.getElementById(id);
        if (el) el.required = isActive;
      }
    }
  }

  methodRadios.forEach((radio) => {
    radio.addEventListener('change', () => syncMethodPanels(radio.value));
  });

  // Pre-fill sensible default LMP date (12 weeks ago) so users can explore quickly
  const today = Temporal.Now.plainDateISO();
  const lmpInput = document.getElementById('lmp-date');
  const ultrasoundInput = document.getElementById('ultrasound-date');
  const conceptionInput = document.getElementById('conception-date');
  lmpInput.max = today.toString();
  ultrasoundInput.max = today.toString();
  conceptionInput.max = today.toString();

  // Scan canvas state
  const uploadZone = document.getElementById('upload-zone');
  const scanFileInput = document.getElementById('scan-file');
  const scanStage = document.getElementById('scan-stage');
  const canvas = document.getElementById('scan-canvas');
  const ctx = canvas.getContext('2d');
  const angleReadout = document.getElementById('angle-readout');
  const zoomSlider = document.getElementById('scan-zoom');
  const zoomValue = document.getElementById('zoom-value');
  const modeAutoBtn = document.getElementById('mode-auto-btn');
  const modeNubBtn = document.getElementById('mode-nub-btn');
  const modePanBtn = document.getElementById('mode-pan-btn');
  const flipBtn = document.getElementById('flip-scan-btn');
  const clearPointsBtn = document.getElementById('clear-points-btn');
  const changeScanBtn = document.getElementById('change-scan-btn');
  const loadSampleBtn = document.getElementById('load-sample-nub');
  const nubAngleInput = document.getElementById('nub-angle-input');
  const nubDirectionSelect = document.getElementById('nub-direction');
  const scanStageSelect = document.getElementById('scan-stage-select');
  const scanProbeSelect = document.getElementById('scan-probe');
  const ramziSideSelect = document.getElementById('ramzi-side');

  const scanState = {
    image: null,
    mode: 'auto', // 'auto' | 'nub' | 'pan'
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    flipped: false,
    points: [], // up to 4 points in image-normalized canvas coords
    autoResult: null,
    isDragging: false,
    dragStart: { x: 0, y: 0 },
  };

  function getCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }

  function screenToWorld(cx, cy) {
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    let wx = (cx - centerX - scanState.offsetX) / scanState.zoom + centerX;
    const wy = (cy - centerY - scanState.offsetY) / scanState.zoom + centerY;
    if (scanState.flipped) {
      wx = canvas.width - wx;
    }
    return { x: wx, y: wy };
  }

  function worldToScreen(wx, wy) {
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const fx = scanState.flipped ? canvas.width - wx : wx;
    return {
      x: (fx - centerX) * scanState.zoom + centerX + scanState.offsetX,
      y: (wy - centerY) * scanState.zoom + centerY + scanState.offsetY,
    };
  }

  function drawScan() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#121519';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (!scanState.image) return;

    const img = scanState.image;
    const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const drawX = (canvas.width - drawW) / 2;
    const drawY = (canvas.height - drawH) / 2;

    ctx.save();
    ctx.translate(canvas.width / 2 + scanState.offsetX, canvas.height / 2 + scanState.offsetY);
    ctx.scale(scanState.flipped ? -scanState.zoom : scanState.zoom, scanState.zoom);
    ctx.translate(-canvas.width / 2, -canvas.height / 2);
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.restore();

    // Draw auto-detected overlay when in auto mode (and no manual points placed)
    if (scanState.mode === 'auto' && scanState.autoResult?.ok && scanState.points.length === 0) {
      const res = scanState.autoResult;
      if (res.mode === 'early') {
        ctx.save();
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(canvas.width / 2, 24);
        ctx.lineTo(canvas.width / 2, canvas.height - 24);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = 'rgba(17, 21, 27, 0.8)';
        ctx.fillRect(16, 16, 130, 28);
        ctx.fillRect(canvas.width - 146, 16, 130, 28);
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(`Screen Left: ${res.leftPct}%`, 24, 34);
        ctx.fillText(`Screen Right: ${res.rightPct}%`, canvas.width - 138, 34);
        ctx.restore();
      } else if (res.fetalAxis && res.caudalRegion) {
        const ax = res.fetalAxis;
        const cr = res.caudalRegion;
        const centerScreen = worldToScreen(
          drawX + ax.cx * drawW,
          drawY + ax.cy * drawH
        );
        const rad = (ax.angleDeg * Math.PI) / 180;
        const halfLen = (ax.spanNorm * Math.max(drawW, drawH) * scanState.zoom) * 0.45;
        const dx = Math.cos(rad) * halfLen * (scanState.flipped ? -1 : 1);
        const dy = Math.sin(rad) * halfLen;

        ctx.save();
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(centerScreen.x - dx, centerScreen.y - dy);
        ctx.lineTo(centerScreen.x + dx, centerScreen.y + dy);
        ctx.strokeStyle = 'rgba(110, 231, 183, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        const caudalScreen = worldToScreen(
          drawX + cr.x * drawW,
          drawY + cr.y * drawH
        );
        const radiusPx = Math.max(22, cr.radiusNorm * Math.max(drawW, drawH) * scanState.zoom);
        ctx.beginPath();
        ctx.arc(caudalScreen.x, caudalScreen.y, radiusPx, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = 'rgba(17, 21, 27, 0.82)';
        ctx.fillRect(caudalScreen.x - 48, caudalScreen.y - radiusPx - 24, 96, 20);
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('Auto Nub Zone', caudalScreen.x - 40, caudalScreen.y - radiusPx - 10);
        ctx.restore();
      }
    }

    // Draw manual measurement lines & points in screen space
    const pts = scanState.points.map((p) => worldToScreen(p.x, p.y));

    if (pts.length >= 2) {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([7, 5]);
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.strokeStyle = '#6ee7b7';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }

    if (pts.length >= 4) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[2].x, pts[2].y);
      ctx.lineTo(pts[3].x, pts[3].y);
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }

    pts.forEach((pt, idx) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = idx < 2 ? '#10b981' : '#ec4899';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(String(idx + 1), pt.x + 9, pt.y - 7);
      ctx.restore();
    });
  }

  function updateAngleReadout() {
    const count = scanState.points.length;
    if (count === 0) {
      angleReadout.innerHTML =
        'Click 4 points on the scan: <strong>1–2</strong> along the lower spine, then <strong>3–4</strong> along the genital nub.';
    } else if (count === 1) {
      angleReadout.innerHTML = 'Point 1 placed. Click <strong>Point 2</strong> further along the lower spine.';
    } else if (count === 2) {
      angleReadout.innerHTML =
        'Spine line set. Now click <strong>Points 3 &amp; 4</strong> along the genital nub.';
    } else if (count === 3) {
      angleReadout.innerHTML = 'Point 3 placed. Click <strong>Point 4</strong> at the tip of the nub.';
    } else if (count === 4) {
      const [p1, p2, p3, p4] = scanState.points;
      const angle = calculateNubAngle(p1, p2, p3, p4);
      if (angle !== null) {
        nubAngleInput.value = String(angle);
        let lean = 'Borderline (13°–29°)';
        if (angle >= 30) {
          lean = 'Upward tilt — Boy lean';
          nubDirectionSelect.value = 'up';
        } else if (angle <= 12) {
          lean = 'Parallel to spine — Girl lean';
          nubDirectionSelect.value = 'parallel';
        } else {
          nubDirectionSelect.value = 'unsure';
        }
        angleReadout.innerHTML = `Measured Nub Angle: <strong>${angle}°</strong> (${lean}). Applied to form.`;
      }
    }
  }

  function runAutoAnalysis() {
    if (!scanState.image) return;
    const offscreen = document.createElement('canvas');
    offscreen.width = 320;
    offscreen.height = 220;
    const octx = offscreen.getContext('2d');
    const img = scanState.image;
    const scale = Math.min(offscreen.width / img.width, offscreen.height / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dx = (offscreen.width - dw) / 2;
    const dy = (offscreen.height - dh) / 2;

    octx.fillStyle = '#0d1014';
    octx.fillRect(0, 0, offscreen.width, offscreen.height);
    if (scanState.flipped) {
      octx.translate(offscreen.width, 0);
      octx.scale(-1, 1);
    }
    octx.drawImage(img, dx, dy, dw, dh);

    const imageData = octx.getImageData(0, 0, offscreen.width, offscreen.height);
    const res = analyzeScanImageData(imageData, {
      scanAge: scanStageSelect.value,
      scanProbe: scanProbeSelect.value,
    });
    scanState.autoResult = res;

    if (res.ok) {
      if (res.mode === 'early') {
        ramziSideSelect.value = res.ramziSide;
        nubAngleInput.value = '';
        nubDirectionSelect.value = 'unsure';
      } else {
        nubAngleInput.value = String(res.estimatedAngle);
        nubDirectionSelect.value = res.nubDirection;
      }
    }
    angleReadout.textContent = res.summary;
    drawScan();
  }

  function setScanMode(mode) {
    scanState.mode = mode;
    modeAutoBtn.setAttribute('aria-pressed', String(mode === 'auto'));
    modeNubBtn.setAttribute('aria-pressed', String(mode === 'nub'));
    modePanBtn.setAttribute('aria-pressed', String(mode === 'pan'));
    canvas.classList.toggle('is-panning', mode === 'pan');
    if (mode === 'auto') {
      scanState.points = [];
      runAutoAnalysis();
    } else if (mode === 'nub') {
      updateAngleReadout();
      drawScan();
    } else {
      angleReadout.textContent = 'Drag on the scan to pan while zoomed in.';
      drawScan();
    }
  }

  function loadImageFromSrc(src) {
    const img = new Image();
    img.onload = () => {
      scanState.image = img;
      scanState.zoom = 1;
      scanState.offsetX = 0;
      scanState.offsetY = 0;
      scanState.flipped = false;
      scanState.points = [];
      zoomSlider.value = '1';
      zoomValue.textContent = '1.0×';
      flipBtn.setAttribute('aria-pressed', 'false');
      uploadZone.hidden = true;
      scanStage.hidden = false;
      setScanMode('auto');
    };
    img.src = src;
  }

  function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => loadImageFromSrc(e.target.result);
    reader.readAsDataURL(file);
  }

  scanFileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) handleFile(e.target.files[0]);
  });

  uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZone.classList.add('is-dragover');
  });

  uploadZone.addEventListener('dragleave', () => {
    uploadZone.classList.remove('is-dragover');
  });

  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.[0]) handleFile(e.dataTransfer.files[0]);
  });

  loadSampleBtn.addEventListener('click', () => {
    loadImageFromSrc(createSampleUltrasoundDataUrl());
  });

  changeScanBtn.addEventListener('click', () => {
    scanFileInput.value = '';
    scanStage.hidden = true;
    uploadZone.hidden = false;
  });

  modeAutoBtn.addEventListener('click', () => setScanMode('auto'));
  modeNubBtn.addEventListener('click', () => setScanMode('nub'));
  modePanBtn.addEventListener('click', () => setScanMode('pan'));

  scanStageSelect.addEventListener('change', () => {
    if (scanState.image && scanState.mode === 'auto') runAutoAnalysis();
  });

  scanProbeSelect.addEventListener('change', () => {
    if (scanState.image && scanState.mode === 'auto') runAutoAnalysis();
  });

  flipBtn.addEventListener('click', () => {
    scanState.flipped = !scanState.flipped;
    flipBtn.setAttribute('aria-pressed', String(scanState.flipped));
    if (scanState.mode === 'auto') {
      runAutoAnalysis();
    } else {
      drawScan();
    }
  });

  clearPointsBtn.addEventListener('click', () => {
    scanState.points = [];
    nubAngleInput.value = '';
    if (scanState.mode === 'auto') {
      runAutoAnalysis();
    } else {
      updateAngleReadout();
      drawScan();
    }
  });

  zoomSlider.addEventListener('input', () => {
    scanState.zoom = Number(zoomSlider.value);
    zoomValue.textContent = `${scanState.zoom.toFixed(1)}×`;
    drawScan();
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!scanState.image) return;
    const coords = getCanvasCoords(e.clientX, e.clientY);

    if (scanState.mode === 'pan') {
      scanState.isDragging = true;
      scanState.dragStart = { x: coords.x - scanState.offsetX, y: coords.y - scanState.offsetY };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    if (scanState.mode !== 'nub') return;

    const worldPt = screenToWorld(coords.x, coords.y);
    if (scanState.points.length >= 4) {
      scanState.points = [worldPt];
    } else {
      scanState.points.push(worldPt);
    }
    updateAngleReadout();
    drawScan();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!scanState.isDragging || scanState.mode !== 'pan') return;
    const coords = getCanvasCoords(e.clientX, e.clientY);
    scanState.offsetX = coords.x - scanState.dragStart.x;
    scanState.offsetY = coords.y - scanState.dragStart.y;
    drawScan();
  });

  canvas.addEventListener('pointerup', () => {
    scanState.isDragging = false;
  });

  // Form submission & results rendering
  const resultsSection = document.getElementById('results-section');
  const genderCard = document.getElementById('gender-result-card');
  const genderEmoji = document.getElementById('gender-emoji');
  const genderText = document.getElementById('gender-text');
  const genderConfidence = document.getElementById('gender-confidence');
  const genderMeterFill = document.getElementById('gender-meter-fill');
  const genderClues = document.getElementById('gender-clues');

  const eddDisplay = document.getElementById('edd-display');
  const eddWindow = document.getElementById('edd-window');
  const currentGa = document.getElementById('current-ga');
  const currentTrimester = document.getElementById('current-trimester');
  const daysRemaining = document.getElementById('days-remaining');
  const progressBar = document.getElementById('pregnancy-progress');
  const progressPct = document.getElementById('progress-pct');
  const milestoneList = document.getElementById('milestone-list');
  const copySummaryBtn = document.getElementById('copy-summary-btn');

  let lastSummaryText = '';

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    if (!form.checkValidity()) {
      validator.revalidateAll();
      const firstInvalid = form.querySelector(':invalid');
      firstInvalid?.focus();
      return;
    }

    const data = new FormData(form);
    const method = data.get('calcMethod');

    const due = calculateDueDate({
      method,
      lmpDate: data.get('lmpDate'),
      cycleLength: data.get('cycleLength') || 28,
      ultrasoundDate: data.get('ultrasoundDate'),
      scanWeeks: data.get('scanWeeks') || 12,
      scanDays: data.get('scanDays') || 0,
      conceptionDate: data.get('conceptionDate'),
      conceptionOffsetDays: data.get('conceptionType') || 266,
      today: Temporal.Now.plainDateISO(),
    });

    const gender = estimateGender({
      scanAge: data.get('scanAge'),
      nubAngle: data.get('nubAngle'),
      nubDirection: data.get('nubDirection'),
      skullShape: data.get('skullShape'),
      ramziSide: data.get('ramziSide'),
      scanProbe: data.get('scanProbe'),
    });

    // Render Gender Card
    genderCard.classList.remove('is-boy', 'is-girl', 'is-neutral');
    genderCard.classList.add(`is-${gender.outcome}`);
    genderEmoji.textContent = gender.emoji;
    genderText.textContent = gender.label;
    genderConfidence.textContent = gender.confidenceText;
    genderMeterFill.style.width = `${gender.meterPct}%`;

    genderClues.innerHTML = '';
    gender.clues.forEach((clue) => {
      const li = document.createElement('li');
      li.textContent = clue;
      genderClues.appendChild(li);
    });

    // Render Due Date Card
    eddDisplay.textContent = formatPlainDate(due.edd, 'full');
    eddWindow.textContent = `Likely delivery window (38–41 weeks): ${formatPlainDate(
      due.likelyWindowStart,
      'medium'
    )} – ${formatPlainDate(due.likelyWindowEnd, 'medium')}`;

    currentGa.textContent = `${due.gaWeeks}w ${due.gaRemDays}d`;
    currentTrimester.textContent = due.trimester;
    daysRemaining.textContent =
      due.daysRemaining >= 0 ? `${due.daysRemaining} days` : `${Math.abs(due.daysRemaining)}d past EDD`;

    progressBar.value = due.progressDays;
    progressBar.textContent = `${due.progressPct}%`;
    progressPct.textContent = `${due.progressPct}%`;

    milestoneList.innerHTML = '';
    due.milestones.forEach((m) => {
      const li = document.createElement('li');
      li.className = `milestone-item${m.reached ? ' is-reached' : ''}`;
      const labelSpan = document.createElement('span');
      labelSpan.textContent = `${m.reached ? '✓ ' : ''}${m.label}`;
      const dateSpan = document.createElement('strong');
      dateSpan.textContent = formatPlainDate(m.date, 'medium');
      li.append(labelSpan, dateSpan);
      milestoneList.appendChild(li);
    });

    lastSummaryText = [
      `LittleBloom Prediction Summary`,
      `Estimated Delivery Date: ${formatPlainDate(due.edd, 'long')}`,
      `Likely Window (38–41w): ${formatPlainDate(due.likelyWindowStart, 'medium')} – ${formatPlainDate(
        due.likelyWindowEnd,
        'medium'
      )}`,
      `Current Gestational Age: ${due.gaWeeks}w ${due.gaRemDays}d (${due.trimester})`,
      `Scan-Based Gender Guess: ${gender.label} — ${gender.confidenceText}`,
    ].join('\n');

    resultsSection.hidden = false;
    resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    resultsSection.focus({ preventScroll: true });
  });

  copySummaryBtn.addEventListener('click', async () => {
    if (!lastSummaryText) return;
    try {
      await navigator.clipboard.writeText(lastSummaryText);
      const original = copySummaryBtn.textContent;
      copySummaryBtn.textContent = '✓ Copied!';
      setTimeout(() => {
        copySummaryBtn.textContent = original;
      }, 2000);
    } catch {
      copySummaryBtn.textContent = 'Copy failed';
    }
  });
}

ensureTemporal().then(initApp);
