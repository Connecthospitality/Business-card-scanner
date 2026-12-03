/**
 * 🎯 Next-Gen In-App Screen Reviewer & Dual Verification SDK
 * Features:
 *  - 3-Mode Screenshot Snipper: 🔲 Rectangle Box, 📺 Full Screen, ✍️ Free-Form Lasso
 *  - Interactive Annotation & Markup Canvas (Pen, Highlighter, Arrow, Focus Box)
 *  - Remarks & Speech-to-Text Voice Dictation (Web Speech API)
 *  - 1-Click visual pin & element inspector
 *  - Automated telemetry (XPath, CSS selector, DOM text, viewport, console errors)
 *  - Two-sided verification: "Ready to Verify" queue with [✅ Verify Fixed] and [❌ Still Broken]
 *  - Live 2-way synchronization with Shiva Control Center (/api/reviews)
 */
(function () {
  if (window.__TrialReviewerLoaded) return;
  window.__TrialReviewerLoaded = true;

  // Determine App Identity dynamically
  function detectAppId() {
    if (window.__SIVA_APP_ID) return window.__SIVA_APP_ID;
    const port = String(window.location.port || '');
    const path = window.location.pathname.toLowerCase();
    
    const portMap = {
      '3000': 'business-card-scanner',
      '5173': 'nutrition-diary',
      '5174': 'hotel-srms',
      '5175': 'business-card-scanner',
      '5176': 'secure-vault',
      '5177': 'hotel-guest-reviews',
      '5180': 'omni-media-vault',
      '5190': 'neemaya-mara-ai',
      '4000': 'app-dashboard'
    };
    if (port && portMap[port]) return portMap[port];

    if (path.includes('nutrition')) return 'nutrition-diary';
    if (path.includes('srms') || path.includes('hotel')) return 'hotel-srms';
    if (path.includes('scanner') || path.includes('card')) return 'business-card-scanner';
    if (path.includes('vault')) return 'secure-vault';
    if (path.includes('mara')) return 'neemaya-mara-ai';

    return 'app-' + (port || path.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 15) || 'web');
  }

  const currentAppId = detectAppId();
  const appKey = 'trial_review_' + currentAppId;
  const dashboardHost = window.location.hostname || 'localhost';
  const apiBase = `http://${dashboardHost}:4000/api/reviews`;

  let isActive = false;
  let isSnipping = false;
  let notes = JSON.parse(localStorage.getItem(appKey) || '[]');
  let targetedElement = null;
  let activeTab = 'verify'; // 'open' | 'verify' | 'done'
  let capturedConsoleErrors = [];

  // Capture unhandled console errors for automatic bug diagnostics
  window.addEventListener('error', (e) => {
    capturedConsoleErrors.push({
      message: e.message || 'Unknown error',
      filename: e.filename || '',
      lineno: e.lineno || 0,
      time: new Date().toLocaleTimeString()
    });
    if (capturedConsoleErrors.length > 5) capturedConsoleErrors.shift();
  });

  // 1. Inject Comprehensive Styles
  const css = `
    .tr-toggle-fab {
      position: fixed;
      bottom: 24px;
      right: 24px;
      z-index: 999990;
      background: linear-gradient(135deg, #3b82f6, #6366f1);
      color: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      font-weight: 700;
      padding: 10px 18px;
      border-radius: 9999px;
      border: 2px solid rgba(255, 255, 255, 0.4);
      box-shadow: 0 12px 30px rgba(0,0,0,0.6), 0 0 20px rgba(99, 102, 241, 0.5);
      cursor: grab;
      display: flex;
      align-items: center;
      gap: 9px;
      transition: transform 0.2s, box-shadow 0.2s;
      user-select: none;
      touch-action: none;
    }
    .tr-toggle-fab:active { cursor: grabbing; }
    .tr-toggle-fab:hover {
      transform: translateY(-2px) scale(1.04);
      box-shadow: 0 16px 36px rgba(0,0,0,0.7), 0 0 25px rgba(99, 102, 241, 0.7);
    }
    .tr-badge-count {
      background: #ef4444;
      color: #fff;
      font-size: 10px;
      font-weight: 800;
      padding: 2px 7px;
      border-radius: 9999px;
      margin-left: 2px;
      border: 1px solid rgba(255,255,255,0.6);
    }
    .tr-badge-verify-pulse {
      background: #10b981;
      animation: trPulse 1.8s infinite;
    }
    @keyframes trPulse {
      0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.7); }
      70% { transform: scale(1.1); box-shadow: 0 0 0 8px rgba(16, 185, 129, 0); }
      100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
    }
    .tr-top-bar {
      position: fixed;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 999995;
      background: #090d16;
      border: 1px solid rgba(99, 102, 241, 0.5);
      box-shadow: 0 15px 35px rgba(0,0,0,0.8), 0 0 20px rgba(99, 102, 241, 0.3);
      border-radius: 9999px;
      padding: 6px 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #f8fafc;
      font-size: 12px;
      display: flex;
      align-items: center;
      gap: 10px;
      animation: trSlideDown 0.25s ease-out;
      white-space: nowrap;
    }
    @keyframes trSlideDown {
      from { opacity: 0; transform: translate(-50%, -20px); }
      to { opacity: 1; transform: translate(-50%, 0); }
    }
    .tr-snip-btn {
      background: #1e293b;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 6px;
      color: #f1f5f9;
      padding: 4px 9px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: all 0.15s;
    }
    .tr-snip-btn:hover {
      background: #334155;
      color: #fff;
      border-color: #818cf8;
      transform: translateY(-1px);
    }
    .tr-snip-btn:active {
      transform: translateY(0);
    }
    .tr-snip-btn.btn-box:hover { border-color: #60a5fa; color: #93c5fd; }
    .tr-snip-btn.btn-full:hover { border-color: #34d399; color: #6ee7b7; }
    .tr-snip-btn.btn-free:hover { border-color: #f43f5e; color: #fda4af; }
    body.tr-mode-active * { cursor: crosshair !important; }
    .tr-hover-box {
      outline: 2px dashed #6366f1 !important;
      outline-offset: 3px !important;
      background-color: rgba(99, 102, 241, 0.08) !important;
    }
    .tr-pinned-box {
      outline: 2px solid #ef4444 !important;
      outline-offset: 3px !important;
      background-color: rgba(239, 68, 68, 0.1) !important;
    }
    .tr-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(4, 7, 15, 0.85);
      backdrop-filter: blur(8px);
      z-index: 999998;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .tr-modal-box {
      background: #0f172a;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 20px;
      box-shadow: 0 30px 60px rgba(0,0,0,0.85), 0 0 30px rgba(99, 102, 241, 0.2);
      width: 100%;
      max-width: 480px;
      padding: 20px;
      color: #f8fafc;
      box-sizing: border-box;
      max-height: 88vh;
      display: flex;
      flex-direction: column;
    }
    .tr-modal-box.tr-modal-large {
      max-width: 900px;
      width: 95vw;
      max-height: 92vh;
    }
    .tr-modal-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 12px;
      margin-bottom: 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }
    .tr-modal-header h3 {
      margin: 0;
      font-size: 15px;
      font-weight: 800;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .tr-modal-body {
      flex: 1 1 auto;
      overflow-y: auto;
      min-height: 0;
    }
    .tr-btn-close {
      background: transparent;
      border: none;
      color: #94a3b8;
      font-size: 20px;
      cursor: pointer;
      line-height: 1;
    }
    .tr-btn-close:hover { color: #fff; }
    .tr-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 12px;
    }
    .tr-chip-btn {
      background: #1e293b;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 9999px;
      padding: 5px 12px;
      font-size: 11px;
      font-weight: 600;
      color: #cbd5e1;
      cursor: pointer;
      transition: all 0.15s;
    }
    .tr-chip-btn:hover { background: #334155; }
    .tr-chip-btn.active {
      background: #6366f1;
      border-color: #818cf8;
      color: #ffffff;
      box-shadow: 0 0 10px rgba(99, 102, 241, 0.5);
    }
    .tr-textarea {
      width: 100%;
      background: #020617;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 12px;
      color: #f8fafc;
      font-size: 13px;
      padding: 10px 12px;
      box-sizing: border-box;
      outline: none;
      resize: vertical;
      min-height: 80px;
      font-family: inherit;
    }
    .tr-textarea:focus { border-color: #6366f1; }
    .tr-btn-voice {
      background: #1e293b;
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 8px;
      color: #f8fafc;
      padding: 5px 10px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: all 0.2s;
    }
    .tr-btn-voice:hover { background: #334155; }
    .tr-btn-voice.recording {
      background: #ef4444;
      border-color: #f87171;
      animation: trVoicePulse 1.2s infinite;
    }
    @keyframes trVoicePulse {
      0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.6); }
      70% { box-shadow: 0 0 0 8px rgba(239, 68, 68, 0); }
      100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
    }
    .tr-modal-footer {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      padding-top: 14px;
      margin-top: 12px;
      border-top: 1px solid rgba(255, 255, 255, 0.1);
    }
    .tr-btn-primary {
      background: linear-gradient(135deg, #4f46e5, #6366f1);
      border: none;
      color: #ffffff;
      padding: 8px 16px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 15px rgba(99, 102, 241, 0.4);
      transition: opacity 0.2s, transform 0.15s;
    }
    .tr-btn-primary:hover { opacity: 0.95; transform: translateY(-1px); }
    .tr-btn-secondary {
      background: #1e293b;
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #cbd5e1;
      padding: 8px 14px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .tr-btn-secondary:hover { background: #334155; color: #fff; }
    .tr-tabs {
      display: flex;
      gap: 8px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      margin-bottom: 12px;
      padding-bottom: 8px;
    }
    .tr-tab-btn {
      background: transparent;
      border: none;
      color: #94a3b8;
      font-size: 12px;
      font-weight: 700;
      padding: 6px 12px;
      border-radius: 8px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 6px;
      transition: all 0.15s;
    }
    .tr-tab-btn.active {
      background: #1e293b;
      color: #fff;
    }
    .tr-tab-badge {
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 9999px;
      background: rgba(255,255,255,0.1);
    }
    .tr-card {
      background: #020617;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      padding: 12px;
      margin-bottom: 10px;
      transition: border-color 0.2s;
    }
    .tr-card-verify {
      border: 1px solid rgba(59, 130, 246, 0.5);
      background: #060e24;
      box-shadow: 0 4px 15px rgba(59, 130, 246, 0.15);
    }
    .tr-card-done {
      border: 1px solid rgba(16, 185, 129, 0.3);
      background: #021a12;
    }
    .tr-btn-verify {
      background: #10b981;
      border: none;
      color: #fff;
      padding: 5px 10px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    .tr-btn-reopen {
      background: #ef4444;
      border: none;
      color: #fff;
      padding: 5px 10px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    /* Snipper Overlay Styles */
    .tr-snip-instruction {
      position: fixed;
      top: 24px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 1000000;
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid #6366f1;
      color: #fff;
      padding: 8px 20px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 700;
      box-shadow: 0 10px 25px rgba(0,0,0,0.8);
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    /* Markup Editor Styles */
    .tr-markup-layout {
      display: flex;
      gap: 16px;
      height: 60vh;
      min-height: 400px;
      overflow: hidden;
    }
    @media (max-width: 768px) {
      .tr-markup-layout {
        flex-direction: column;
        height: auto;
        max-height: none;
        overflow-y: auto;
      }
    }
    .tr-markup-canvas-box {
      flex: 1 1 58%;
      background: #020617;
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 14px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .tr-markup-toolbar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      background: #0d1527;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      flex-wrap: wrap;
    }
    .tr-tool-btn {
      background: #1e293b;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 6px;
      color: #cbd5e1;
      padding: 5px 9px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 4px;
      transition: all 0.15s;
    }
    .tr-tool-btn:hover { background: #334155; color: #fff; }
    .tr-tool-btn.active {
      background: #4f46e5;
      border-color: #818cf8;
      color: #fff;
      box-shadow: 0 0 10px rgba(99, 102, 241, 0.5);
    }
    .tr-markup-stage {
      flex: 1;
      overflow: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 12px;
      background: radial-gradient(#1e293b 1px, transparent 1px);
      background-size: 16px 16px;
      background-color: #050914;
    }
    .tr-markup-stage canvas {
      border: 1px solid rgba(255, 255, 255, 0.25);
      border-radius: 8px;
      box-shadow: 0 8px 25px rgba(0, 0, 0, 0.7);
      cursor: crosshair;
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .tr-markup-form {
      flex: 1 1 42%;
      display: flex;
      flex-direction: column;
      gap: 12px;
      overflow-y: auto;
      padding-right: 4px;
    }
    .tr-quick-pill {
      background: #1e293b;
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #94a3b8;
      border-radius: 6px;
      padding: 3px 8px;
      font-size: 10px;
      cursor: pointer;
      transition: all 0.15s;
    }
    .tr-quick-pill:hover { background: #334155; color: #fff; }
  `;

  const styleEl = document.createElement('style');
  styleEl.id = 'trial-reviewer-styles-v2';
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  // 2. Inject Floating Action Button (FAB)
  const fab = document.createElement('div');
  fab.className = 'tr-toggle-fab';
  fab.id = 'tr-toggle-fab';
  fab.title = 'Drag to reposition • Tap to review screen, take screenshots or verify fixes';
  fab.innerHTML = `
    <span style="opacity:0.5;font-size:11px;">⠿</span>
    <span>💬</span>
    <span>Review & Verify</span>
    <span class="tr-badge-count" id="tr-badge-count" style="display:none;">0</span>
  `;
  document.body.appendChild(fab);

  // Restore saved position
  try {
    const savedPos = JSON.parse(localStorage.getItem('tr_fab_pos_v2') || 'null');
    if (savedPos && typeof savedPos.x === 'number' && typeof savedPos.y === 'number') {
      fab.style.left = `${Math.min(Math.max(savedPos.x, 10), window.innerWidth - 180)}px`;
      fab.style.top = `${Math.min(Math.max(savedPos.y, 10), window.innerHeight - 60)}px`;
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
    }
  } catch (e) {}

  // 3. Inject Mode Control Top Bar with 3-Mode Screenshot Snipper
  const topBar = document.createElement('div');
  topBar.className = 'tr-top-bar';
  topBar.id = 'tr-top-bar';
  topBar.style.display = 'none';
  topBar.innerHTML = `
    <span style="background:rgba(99,102,241,0.25);color:#818cf8;border:1px solid rgba(99,102,241,0.4);font-size:11px;font-weight:800;padding:2px 8px;border-radius:12px;">🎯 REVIEW MODE</span>

    <!-- 3-Mode Screenshot Tools -->
    <div style="display:flex;align-items:center;gap:4px;background:#030712;padding:2px 6px;border-radius:9999px;border:1px solid rgba(255,255,255,0.12);">
      <span style="font-size:10px;color:#cbd5e1;font-weight:700;margin-right:2px;margin-left:4px;display:inline-flex;align-items:center;gap:4px;"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:inline-block;vertical-align:middle;flex-shrink:0;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.5));"><rect x="2" y="2" width="16" height="16" rx="4" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.8"/><rect x="3.8" y="3.8" width="3" height="2.2" rx="0.6" fill="#e11d48"/><rect x="8" y="3.8" width="3" height="2.2" rx="0.6" fill="#e11d48"/><rect x="12.2" y="3.8" width="3" height="2.2" rx="0.6" fill="#e11d48"/><rect x="3.8" y="7.5" width="2.2" height="3" rx="0.6" fill="#e11d48"/><rect x="3.8" y="11.8" width="2.2" height="3" rx="0.6" fill="#e11d48"/><path d="M 7.5 12.8 L 14 9.5 L 14.5 10.8 L 9 13.8 Z" fill="#94a3b8"/><path d="M 9.8 7.2 L 14.5 12.8 L 13.5 13.8 L 8.8 8.5 Z" fill="#64748b"/><circle cx="13.2" cy="11" r="1.1" fill="#f8fafc" stroke="#475569" stroke-width="0.6"/><circle cx="16" cy="15.8" r="2.8" stroke="#0284c7" stroke-width="2" fill="none"/><circle cx="18.5" cy="12" r="2.8" stroke="#0284c7" stroke-width="2" fill="none"/></svg> <span>SNIP:</span></span>
      <button id="tr-snip-box" class="tr-snip-btn btn-box" title="Drag a rectangle box to capture and annotate an area">🔲 Box</button>
      <button id="tr-snip-full" class="tr-snip-btn btn-full" title="Capture entire screen and annotate">📺 Full</button>
      <button id="tr-snip-free" class="tr-snip-btn btn-free" title="Draw a free-form lasso outline around any bug">✍️ Freeform</button>
    </div>

    <span style="color:#cbd5e1;font-size:11px;opacity:0.8;">or tap element</span>
    <button id="tr-open-hub-btn" style="background:#1e293b;border:1px solid rgba(255,255,255,0.2);color:#fff;border-radius:8px;padding:4px 10px;font-size:11px;font-weight:700;cursor:pointer;">
      📋 View Concerns & Status
    </button>
    <button id="tr-exit-mode-btn" class="tr-btn-close" title="Exit Review Mode">&times;</button>
  `;
  document.body.appendChild(topBar);

  // 4. Modal Backdrop Container
  const modalBackdrop = document.createElement('div');
  modalBackdrop.className = 'tr-modal-backdrop';
  modalBackdrop.id = 'tr-modal-backdrop';
  modalBackdrop.style.display = 'none';
  document.body.appendChild(modalBackdrop);

  // 5. Sync review notes with Shiva Control Center Backend
  async function fetchServerReviews() {
    try {
      const res = await fetch(`${apiBase}?appId=${encodeURIComponent(currentAppId)}`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.reviews) {
        const serverMap = new Map();
        data.reviews.forEach(r => serverMap.set(String(r.id || r.index), r));

        notes = notes.map(local => {
          const matched = serverMap.get(String(local.serverId || local.id || local.index));
          if (matched) {
            return {
              ...local,
              serverId: matched.id,
              status: matched.status || local.status,
              summary: matched.summary || local.summary,
              fixedAt: matched.fixedAt || local.fixedAt,
              resolveNote: matched.resolveNote || local.resolveNote
            };
          }
          return local;
        });

        data.reviews.forEach(srv => {
          const exists = notes.some(n => String(n.serverId || n.id || n.index) === String(srv.id || srv.index));
          if (!exists) {
            notes.push({
              id: srv.id,
              serverId: srv.id,
              index: srv.index || notes.length + 1,
              element: srv.element || 'General',
              category: srv.category || 'Bug',
              comment: srv.comment || '',
              screen: srv.screen || 'Desktop',
              status: srv.status || 'OPEN',
              summary: srv.summary || null,
              screenshot: srv.screenshot || null,
              time: new Date(srv.createdAt || Date.now()).toLocaleTimeString()
            });
          }
        });

        localStorage.setItem(appKey, JSON.stringify(notes));
        updateBadge();
      }
    } catch (e) {}
  }

  function updateBadge() {
    const badge = document.getElementById('tr-badge-count');
    if (!badge) return;

    const readyToVerify = notes.filter(n => ['RESOLVED', 'FIXED', 'DONE'].includes((n.status || '').toUpperCase())).length;
    const openCount = notes.filter(n => ['OPEN', 'REOPENED'].includes((n.status || 'OPEN').toUpperCase())).length;

    if (readyToVerify > 0) {
      badge.style.display = 'inline-block';
      badge.textContent = `🔵 ${readyToVerify} to verify`;
      badge.className = 'tr-badge-count tr-badge-verify-pulse';
    } else if (openCount > 0) {
      badge.style.display = 'inline-block';
      badge.textContent = `${openCount} open`;
      badge.className = 'tr-badge-count';
      badge.style.background = '#f59e0b';
    } else if (notes.length > 0) {
      badge.style.display = 'inline-block';
      badge.textContent = `✓ All Done`;
      badge.className = 'tr-badge-count';
      badge.style.background = '#10b981';
    } else {
      badge.style.display = 'none';
    }
  }

  // 6. FAB Dragging & Mode Toggle
  let isDragging = false;
  let hasMoved = false;
  let startX, startY, origX, origY;

  function onPointerDown(e) {
    isDragging = true;
    hasMoved = false;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    startX = clientX;
    startY = clientY;
    const rect = fab.getBoundingClientRect();
    origX = rect.left;
    origY = rect.top;
  }

  function onPointerMove(e) {
    if (!isDragging) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const dx = clientX - startX;
    const dy = clientY - startY;

    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      hasMoved = true;
      e.preventDefault();
      fab.style.left = `${Math.max(10, Math.min(window.innerWidth - 180, origX + dx))}px`;
      fab.style.top = `${Math.max(10, Math.min(window.innerHeight - 60, origY + dy))}px`;
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
    }
  }

  function onPointerUp() {
    if (!isDragging) return;
    isDragging = false;
    if (hasMoved) {
      const rect = fab.getBoundingClientRect();
      localStorage.setItem('tr_fab_pos_v2', JSON.stringify({ x: rect.left, y: rect.top }));
    } else {
      toggleReviewMode(true);
    }
  }

  fab.addEventListener('mousedown', onPointerDown);
  window.addEventListener('mousemove', onPointerMove, { passive: false });
  window.addEventListener('mouseup', onPointerUp);

  fab.addEventListener('touchstart', onPointerDown, { passive: true });
  window.addEventListener('touchmove', onPointerMove, { passive: false });
  window.addEventListener('touchend', onPointerUp);

  function toggleReviewMode(active) {
    isActive = active;
    document.body.classList.toggle('tr-mode-active', active);
    topBar.style.display = active ? 'flex' : 'none';
    fab.style.display = active ? 'none' : 'flex';
    if (active) fetchServerReviews();
  }

  document.getElementById('tr-exit-mode-btn').onclick = () => toggleReviewMode(false);
  document.getElementById('tr-open-hub-btn').onclick = openConcernsHub;

  // Wire Snipper Buttons
  document.getElementById('tr-snip-box').onclick = () => startSnipping('box');
  document.getElementById('tr-snip-full').onclick = () => startSnipping('full');
  document.getElementById('tr-snip-free').onclick = () => startSnipping('free');

  // 7. Dynamic html2canvas Loader
  function ensureHtml2Canvas(callback) {
    if (window.html2canvas) return callback(window.html2canvas);

    const script = document.createElement('script');
    script.id = 'tr-html2canvas-script';
    // Try local port 4000 first, fallback to CDN
    script.src = `http://${dashboardHost}:4000/html2canvas.min.js`;
    script.onload = () => {
      if (window.html2canvas) callback(window.html2canvas);
    };
    script.onerror = () => {
      const cdnScript = document.createElement('script');
      cdnScript.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
      cdnScript.onload = () => {
        if (window.html2canvas) callback(window.html2canvas);
      };
      cdnScript.onerror = () => {
        alert('Could not load screenshot engine (html2canvas). Please ensure port 4000 or internet is available.');
      };
      document.head.appendChild(cdnScript);
    };
    document.head.appendChild(script);
  }

  // 8. 3-Mode Snipper Core Engine
  function startSnipping(mode) {
    if (isSnipping) return;
    isSnipping = true;

    // Temporarily hide UI elements so they don't appear in screenshot
    topBar.style.display = 'none';
    fab.style.display = 'none';
    document.querySelectorAll('.tr-hover-box, .tr-pinned-box').forEach(el => {
      el.classList.remove('tr-hover-box', 'tr-pinned-box');
    });

    const scrollX = window.pageXOffset || window.scrollX || 0;
    const scrollY = window.pageYOffset || window.scrollY || 0;

    if (mode === 'full') {
      ensureHtml2Canvas(h2c => {
        h2c(document.documentElement, {
          useCORS: true,
          logging: false,
          allowTaint: true,
          scrollX: scrollX,
          scrollY: scrollY,
          x: scrollX,
          y: scrollY,
          width: window.innerWidth,
          height: window.innerHeight,
          scale: 1
        }).then(canvas => {
          isSnipping = false;
          topBar.style.display = 'flex';
          openMarkupAndRemarksModal(canvas, 'Full Screen Viewport', 'Full Screen');
        }).catch(err => {
          isSnipping = false;
          topBar.style.display = 'flex';
          alert('Full screen capture error: ' + err.message);
        });
      });
      return;
    }

    // Full-Screen Snipping Overlay Canvas
    const overlay = document.createElement('canvas');
    overlay.id = 'tr-snipper-canvas';
    overlay.style.position = 'fixed';
    overlay.style.top = '0';
    overlay.style.left = '0';
    overlay.style.width = '100vw';
    overlay.style.height = '100vh';
    overlay.style.zIndex = '999999';
    overlay.style.cursor = 'crosshair';

    const dpr = window.devicePixelRatio || 1;
    overlay.width = window.innerWidth * dpr;
    overlay.height = window.innerHeight * dpr;
    const ctx = overlay.getContext('2d');
    ctx.scale(dpr, dpr);

    const instruction = document.createElement('div');
    instruction.className = 'tr-snip-instruction';
    instruction.innerHTML = mode === 'box'
      ? '<span>🔲 Drag rectangle box around area • Release to snip • Press ESC to cancel</span>'
      : '<span>✍️ Draw free-form lasso outline around bug • Release to capture • Press ESC to cancel</span>';

    document.body.appendChild(overlay);
    document.body.appendChild(instruction);

    let drawing = false;
    let sX = 0, sY = 0, curX = 0, curY = 0;
    let lassoPoints = [];

    function renderBase() {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
    }
    renderBase();

    function cleanup() {
      isSnipping = false;
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (instruction.parentNode) instruction.parentNode.removeChild(instruction);
      topBar.style.display = 'flex';
      window.removeEventListener('keydown', onKeyDown);
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') cleanup();
    }
    window.addEventListener('keydown', onKeyDown);

    overlay.onmousedown = (e) => {
      drawing = true;
      sX = e.clientX;
      sY = e.clientY;
      curX = sX;
      curY = sY;
      lassoPoints = [{ x: sX, y: sY }];
    };

    overlay.onmousemove = (e) => {
      if (!drawing) return;
      curX = e.clientX;
      curY = e.clientY;

      if (mode === 'box') {
        renderBase();
        const minX = Math.min(sX, curX);
        const minY = Math.min(sY, curY);
        const w = Math.abs(curX - sX);
        const h = Math.abs(curY - sY);

        ctx.clearRect(minX, minY, w, h);

        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 6]);
        ctx.strokeRect(minX, minY, w, h);
        ctx.setLineDash([]);

        // Dimensions badge
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillRect(minX, Math.max(minY - 24, 4), 95, 20);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '11px sans-serif';
        ctx.fillText(`${Math.round(w)} × ${Math.round(h)} px`, minX + 6, Math.max(minY - 10, 18));
      } else if (mode === 'free') {
        lassoPoints.push({ x: curX, y: curY });
        renderBase();

        // Draw lasso path
        ctx.beginPath();
        ctx.moveTo(lassoPoints[0].x, lassoPoints[0].y);
        for (let i = 1; i < lassoPoints.length; i++) {
          ctx.lineTo(lassoPoints[i].x, lassoPoints[i].y);
        }
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    };

    overlay.onmouseup = () => {
      if (!drawing) return;
      drawing = false;

      const scrollXNow = window.pageXOffset || window.scrollX || 0;
      const scrollYNow = window.pageYOffset || window.scrollY || 0;

      if (mode === 'box') {
        const minX = Math.min(sX, curX);
        const minY = Math.min(sY, curY);
        const w = Math.abs(curX - sX);
        const h = Math.abs(curY - sY);

        if (w < 15 || h < 15) {
          cleanup();
          return;
        }

        cleanup();
        ensureHtml2Canvas(h2c => {
          // EXACT 1:1 Viewport Crop directly from cursor click point
          h2c(document.documentElement, {
            useCORS: true,
            logging: false,
            allowTaint: true,
            scrollX: scrollXNow,
            scrollY: scrollYNow,
            x: minX + scrollXNow,
            y: minY + scrollYNow,
            width: w,
            height: h,
            scale: 1
          }).then(cropCanvas => {
            // Draw Red rectangle border on snipped area (Pic 2 requirement)
            const cCtx = cropCanvas.getContext('2d');
            cCtx.strokeStyle = '#ef4444';
            cCtx.lineWidth = 3;
            cCtx.strokeRect(1.5, 1.5, w - 3, h - 3);

            openMarkupAndRemarksModal(cropCanvas, `Rectangle (${Math.round(w)}×${Math.round(h)})`, 'Rectangle');
          });
        });
      } else if (mode === 'free') {
        if (lassoPoints.length < 5) {
          cleanup();
          return;
        }

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        lassoPoints.forEach(p => {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        });

        const pad = 8;
        minX = Math.max(0, minX - pad);
        minY = Math.max(0, minY - pad);
        maxX = Math.min(window.innerWidth, maxX + pad);
        maxY = Math.min(window.innerHeight, maxY + pad);
        const w = maxX - minX;
        const h = maxY - minY;

        if (w < 15 || h < 15) {
          cleanup();
          return;
        }

        cleanup();
        ensureHtml2Canvas(h2c => {
          h2c(document.documentElement, {
            useCORS: true,
            logging: false,
            allowTaint: true,
            scrollX: scrollXNow,
            scrollY: scrollYNow,
            x: minX + scrollXNow,
            y: minY + scrollYNow,
            width: w,
            height: h,
            scale: 1
          }).then(rectCanvas => {
            const lassoCanvas = document.createElement('canvas');
            lassoCanvas.width = w;
            lassoCanvas.height = h;
            const lCtx = lassoCanvas.getContext('2d');

            lCtx.beginPath();
            lCtx.moveTo(lassoPoints[0].x - minX, lassoPoints[0].y - minY);
            for (let i = 1; i < lassoPoints.length; i++) {
              lCtx.lineTo(lassoPoints[i].x - minX, lassoPoints[i].y - minY);
            }
            lCtx.closePath();
            lCtx.save();
            lCtx.clip();
            lCtx.drawImage(rectCanvas, 0, 0);
            lCtx.restore();

            // Red contour border on free-form snipped area
            lCtx.strokeStyle = '#ef4444';
            lCtx.lineWidth = 3;
            lCtx.stroke();

            openMarkupAndRemarksModal(lassoCanvas, `Free-Form Lasso (${Math.round(w)}×${Math.round(h)})`, 'Freeform');
          });
        });
      }
    };
  }

  function openMarkupAndRemarksModal(sourceCanvas, descriptor, snipMode) {
    let activeTool = 'pen'; // 'pen' | 'highlighter' | 'arrow' | 'box'
    let selectedCategory = 'Bug';
    let isRecording = false;
    let recognition = null;

    modalBackdrop.innerHTML = `
      <div class="tr-modal-box tr-modal-large">
        <div class="tr-modal-header">
          <h3>
            <span style="display:inline-flex;align-items:center;gap:6px;"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:inline-block;vertical-align:middle;flex-shrink:0;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.5));"><rect x="2" y="2" width="16" height="16" rx="4" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.8"/><rect x="3.8" y="3.8" width="3" height="2.2" rx="0.6" fill="#e11d48"/><rect x="8" y="3.8" width="3" height="2.2" rx="0.6" fill="#e11d48"/><rect x="12.2" y="3.8" width="3" height="2.2" rx="0.6" fill="#e11d48"/><rect x="3.8" y="7.5" width="2.2" height="3" rx="0.6" fill="#e11d48"/><rect x="3.8" y="11.8" width="2.2" height="3" rx="0.6" fill="#e11d48"/><path d="M 7.5 12.8 L 14 9.5 L 14.5 10.8 L 9 13.8 Z" fill="#94a3b8"/><path d="M 9.8 7.2 L 14.5 12.8 L 13.5 13.8 L 8.8 8.5 Z" fill="#64748b"/><circle cx="13.2" cy="11" r="1.1" fill="#f8fafc" stroke="#475569" stroke-width="0.6"/><circle cx="16" cy="15.8" r="2.8" stroke="#0284c7" stroke-width="2" fill="none"/><circle cx="18.5" cy="12" r="2.8" stroke="#0284c7" stroke-width="2" fill="none"/></svg> <span>Screenshot Markup & Remarks</span></span>
            <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:9999px;background:rgba(99,102,241,0.25);color:#a5b4fc;border:1px solid rgba(99,102,241,0.4);">
              ${escapeHtml(snipMode)} Snip
            </span>
          </h3>
          <button class="tr-btn-close" id="tr-close-markup">&times;</button>
        </div>

        <div class="tr-modal-body">
          <div class="tr-markup-layout">
            <!-- Left Column: Visual Markup Canvas -->
            <div class="tr-markup-canvas-box">
              <div class="tr-markup-toolbar">
                <span style="font-size:10px;font-weight:800;color:#94a3b8;margin-right:4px;">TOOLS:</span>
                <button type="button" class="tr-tool-btn active" data-tool="pen" id="tool-pen">✏️ Red Pen</button>
                <button type="button" class="tr-tool-btn" data-tool="highlighter" id="tool-highlighter">🟡 Highlighter</button>
                <button type="button" class="tr-tool-btn" data-tool="arrow" id="tool-arrow">➡️ Arrow</button>
                <button type="button" class="tr-tool-btn" data-tool="box" id="tool-box">🔲 Focus Box</button>
                <button type="button" class="tr-tool-btn" id="tool-reset" style="margin-left:auto;color:#f87171;">↺ Clear Markup</button>
              </div>
              <div class="tr-markup-stage" id="tr-stage-container">
                <canvas id="tr-annot-canvas"></canvas>
              </div>
            </div>

            <!-- Right Column: Remarks Form -->
            <div class="tr-markup-form">
              <div>
                <label style="font-size:11px;color:#94a3b8;font-weight:700;display:block;margin-bottom:4px;">Target Area:</label>
                <div style="font-family:monospace;font-size:11px;color:#38bdf8;background:#020617;padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.08);">
                  ${escapeHtml(descriptor)}
                </div>
              </div>

              <div>
                <label style="font-size:11px;color:#cbd5e1;font-weight:700;display:block;margin-bottom:6px;">Issue Category:</label>
                <div class="tr-chips" id="tr-markup-cat-chips" style="margin-bottom:0;">
                  <button type="button" class="tr-chip-btn active" data-cat="Bug">🐛 Bug</button>
                  <button type="button" class="tr-chip-btn" data-cat="Layout">🎨 Layout</button>
                  <button type="button" class="tr-chip-btn" data-cat="Text">✏️ Text</button>
                  <button type="button" class="tr-chip-btn" data-cat="Feature">💡 Improvement</button>
                </div>
              </div>

              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <label style="font-size:11px;color:#cbd5e1;font-weight:700;">Remarks / Describe the issue:</label>
                  <button type="button" class="tr-btn-voice" id="tr-markup-voice-btn" title="Speak to dictate feedback">
                    🎙️ <span id="tr-markup-voice-label">Voice Dictate</span>
                  </button>
                </div>
                <textarea class="tr-textarea" id="tr-markup-text" rows="4" placeholder="e.g. Button is overlapping with text on mobile viewport..."></textarea>
              </div>

              <!-- Quick Phrase Tags -->
              <div>
                <span style="font-size:10px;color:#64748b;font-weight:700;display:block;margin-bottom:4px;">Quick remarks:</span>
                <div style="display:flex;flex-wrap:wrap;gap:4px;">
                  <button type="button" class="tr-quick-pill" data-phrase="Alignment is broken here.">Misaligned</button>
                  <button type="button" class="tr-quick-pill" data-phrase="Button click does not work.">Not Clicking</button>
                  <button type="button" class="tr-quick-pill" data-phrase="Text is cut off or unreadable.">Text Truncated</button>
                  <button type="button" class="tr-quick-pill" data-phrase="Spacing and padding look wrong.">Spacing Issue</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="tr-modal-footer">
          <button type="button" class="tr-btn-secondary" id="tr-cancel-markup">Cancel</button>
          <button type="button" class="tr-btn-primary" id="tr-submit-markup">
            🚀 Submit Concern with Screenshot
          </button>
        </div>
      </div>
    `;
    modalBackdrop.style.display = 'flex';

    // Canvas Setup
    const canvas = document.getElementById('tr-annot-canvas');
    canvas.width = sourceCanvas.width;
    canvas.height = sourceCanvas.height;
    const ctx = canvas.getContext('2d');

    // Draw base screenshot
    function resetCanvas() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(sourceCanvas, 0, 0);
    }
    resetCanvas();

    // History for Undo
    let historyStack = [];
    function saveState() {
      if (historyStack.length > 10) historyStack.shift();
      historyStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    }
    saveState();

    // Tool Switcher
    const toolBtns = modalBackdrop.querySelectorAll('.tr-tool-btn[data-tool]');
    toolBtns.forEach(btn => {
      btn.onclick = () => {
        toolBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeTool = btn.dataset.tool;
      };
    });

    document.getElementById('tool-reset').onclick = () => {
      resetCanvas();
      historyStack = [];
      saveState();
    };

    // Canvas Drawing Logic
    let isDrawing = false;
    let startX = 0, startY = 0;
    let snapshotBeforeStroke = null;

    function getCanvasCoords(e) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY
      };
    }

    function drawArrow(fromX, fromY, toX, toY) {
      const headlen = 16;
      const dx = toX - fromX;
      const dy = toY - fromY;
      const angle = Math.atan2(dy, dx);

      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(toX, toY);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(toX, toY);
      ctx.lineTo(toX - headlen * Math.cos(angle - Math.PI / 6), toY - headlen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(toX - headlen * Math.cos(angle + Math.PI / 6), toY - headlen * Math.sin(angle + Math.PI / 6));
      ctx.fillStyle = '#ef4444';
      ctx.fill();
    }

    function onDrawStart(e) {
      e.preventDefault();
      isDrawing = true;
      const pos = getCanvasCoords(e);
      startX = pos.x;
      startY = pos.y;
      snapshotBeforeStroke = ctx.getImageData(0, 0, canvas.width, canvas.height);

      if (activeTool === 'pen') {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
      } else if (activeTool === 'highlighter') {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.4)';
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
      }
    }

    function onDrawMove(e) {
      if (!isDrawing) return;
      e.preventDefault();
      const pos = getCanvasCoords(e);

      if (activeTool === 'pen' || activeTool === 'highlighter') {
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
      } else if (activeTool === 'arrow') {
        ctx.putImageData(snapshotBeforeStroke, 0, 0);
        drawArrow(startX, startY, pos.x, pos.y);
      } else if (activeTool === 'box') {
        ctx.putImageData(snapshotBeforeStroke, 0, 0);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        ctx.strokeRect(startX, startY, pos.x - startX, pos.y - startY);
      }
    }

    function onDrawEnd() {
      if (!isDrawing) return;
      isDrawing = false;
      saveState();
    }

    canvas.addEventListener('mousedown', onDrawStart);
    canvas.addEventListener('mousemove', onDrawMove);
    canvas.addEventListener('mouseup', onDrawEnd);
    canvas.addEventListener('touchstart', onDrawStart, { passive: false });
    canvas.addEventListener('touchmove', onDrawMove, { passive: false });
    canvas.addEventListener('touchend', onDrawEnd);

    // Remarks & Category Chips
    const catChips = modalBackdrop.querySelectorAll('#tr-markup-cat-chips .tr-chip-btn');
    catChips.forEach(btn => {
      btn.onclick = () => {
        catChips.forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        selectedCategory = btn.dataset.cat;
      };
    });

    const textArea = document.getElementById('tr-markup-text');

    // Quick Phrases
    modalBackdrop.querySelectorAll('.tr-quick-pill').forEach(pill => {
      pill.onclick = () => {
        const phrase = pill.dataset.phrase;
        textArea.value = (textArea.value ? textArea.value + ' ' : '') + phrase;
        textArea.focus();
      };
    });

    // Voice Dictation
    const voiceBtn = document.getElementById('tr-markup-voice-btn');
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (SpeechRec) {
      recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        isRecording = true;
        voiceBtn.classList.add('recording');
        document.getElementById('tr-markup-voice-label').textContent = 'Listening...';
      };

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        textArea.value = (textArea.value ? textArea.value + ' ' : '') + transcript;
      };

      recognition.onend = () => {
        isRecording = false;
        voiceBtn.classList.remove('recording');
        document.getElementById('tr-markup-voice-label').textContent = 'Voice Dictate';
      };

      voiceBtn.onclick = () => {
        if (!isRecording) recognition.start();
        else recognition.stop();
      };
    } else {
      voiceBtn.style.display = 'none';
    }

    const closeModal = () => {
      modalBackdrop.style.display = 'none';
      modalBackdrop.innerHTML = '';
      if (recognition && isRecording) recognition.stop();
    };

    document.getElementById('tr-close-markup').onclick = closeModal;
    document.getElementById('tr-cancel-markup').onclick = closeModal;

    // Submit Action
    document.getElementById('tr-submit-markup').onclick = async () => {
      const text = textArea.value.trim() || 'Visual screenshot concern noted.';
      const isMobile = window.innerWidth <= 768;
      const localId = `note-${Date.now()}`;
      const screenshotDataUrl = canvas.toDataURL('image/png');

      const telemetry = {
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        device: isMobile ? 'Mobile' : 'Desktop',
        url: window.location.href,
        title: document.title,
        userAgent: navigator.userAgent,
        recentErrors: capturedConsoleErrors
      };

      const note = {
        id: localId,
        index: notes.length + 1,
        element: `📸 ${descriptor}`,
        category: selectedCategory,
        comment: text,
        screen: isMobile ? 'Mobile' : 'Desktop',
        status: 'OPEN',
        screenshot: screenshotDataUrl,
        telemetry,
        time: new Date().toLocaleTimeString()
      };

      notes.unshift(note);
      localStorage.setItem(appKey, JSON.stringify(notes));
      updateBadge();

      try {
        const res = await fetch(apiBase, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appId: currentAppId,
            appName: document.title || currentAppId,
            element: `📸 ${descriptor}`,
            category: selectedCategory,
            comment: text,
            screenshot: screenshotDataUrl,
            screen: isMobile ? 'Mobile' : 'Desktop',
            port: window.location.port || 4000,
            url: window.location.href,
            telemetry
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.review) {
            note.serverId = data.review.id;
            localStorage.setItem(appKey, JSON.stringify(notes));
          }
        }
      } catch (e) {}

      closeModal();
      openConcernsHub();
    };
  }

  // 10. Element Highlighting & Point-and-Click Pinning
  document.addEventListener('mouseover', (e) => {
    if (!isActive || isSnipping) return;
    const target = e.target.closest('button, input, select, textarea, a, h1, h2, h3, h4, p, label, .card, header, nav, section, div');
    if (!target || target.closest('#tr-top-bar') || target.closest('#tr-toggle-fab') || target.closest('.tr-modal-backdrop') || target.closest('#tr-snipper-canvas')) return;

    document.querySelectorAll('.tr-hover-box').forEach(el => el.classList.remove('tr-hover-box'));
    target.classList.add('tr-hover-box');
  }, true);

  document.addEventListener('click', (e) => {
    if (!isActive || isSnipping) return;
    const target = e.target.closest('button, input, select, textarea, a, h1, h2, h3, h4, p, label, .card, header, nav, section, div');
    if (!target) return;
    if (target.closest('#tr-top-bar') || target.closest('#tr-toggle-fab') || target.closest('.tr-modal-backdrop') || target.closest('#tr-snipper-canvas')) return;

    e.preventDefault();
    e.stopPropagation();

    targetedElement = target;
    target.classList.add('tr-pinned-box');

    const tagName = target.tagName.toLowerCase();
    const text = (target.innerText || target.value || target.getAttribute('title') || target.getAttribute('aria-label') || target.id || '').trim().substring(0, 40);
    const descriptor = `${tagName.toUpperCase()}: ${text ? `"${text}"` : `#${target.id || target.className.split(' ')[0] || 'element'}`}`;

    openReportModal(descriptor, target);
  }, true);

  // 11. Point-and-Click Reporting Modal
  function openReportModal(descriptor, elementNode) {
    let selectedCategory = 'Bug';
    let isRecording = false;
    let recognition = null;

    modalBackdrop.innerHTML = `
      <div class="tr-modal-box">
        <div class="tr-modal-header">
          <h3>📝 Report Concern or Suggestion</h3>
          <button class="tr-btn-close" id="tr-close-report">&times;</button>
        </div>
        <div class="tr-modal-body">
          <div style="font-size:11px;color:#94a3b8;margin-bottom:8px;">Target:</div>
          <div style="font-family:monospace;font-size:12px;color:#38bdf8;background:#020617;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.08);margin-bottom:12px;">
            ${escapeHtml(descriptor)}
          </div>

          <div style="font-size:11px;color:#cbd5e1;font-weight:700;margin-bottom:6px;">What kind of issue is this?</div>
          <div class="tr-chips" id="tr-category-chips">
            <button type="button" class="tr-chip-btn active" data-cat="Bug">🐛 Broken / Bug</button>
            <button type="button" class="tr-chip-btn" data-cat="Layout">🎨 Layout / Alignment</button>
            <button type="button" class="tr-chip-btn" data-cat="Text">✏️ Text / Label</button>
            <button type="button" class="tr-chip-btn" data-cat="Feature">💡 Improvement</button>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <label style="font-size:11px;color:#cbd5e1;font-weight:700;">Explain simply what is wrong:</label>
            <div style="display:flex;gap:6px;">
              <button type="button" class="tr-btn-voice" id="tr-voice-btn" title="Speak to dictate feedback">
                🎙️ <span id="tr-voice-label">Voice Dictate</span>
              </button>
              <label class="tr-btn-voice" style="cursor:pointer;" title="Click to attach image or press Ctrl+V inside the box">
                📎 <span>Attach / Paste</span>
                <input type="file" id="tr-image-input" accept="image/*" style="display:none;" />
              </label>
            </div>
          </div>
          <textarea class="tr-textarea" id="tr-report-text" placeholder="e.g. When I click this button nothing happens, or press Ctrl+V to paste a screenshot..."></textarea>
          <div id="tr-screenshot-preview" style="display:none;margin-top:8px;padding:6px;background:#020617;border:1px solid rgba(255,255,255,0.15);border-radius:8px;align-items:center;gap:8px;">
            <img id="tr-screenshot-img" alt="Attached screenshot preview" style="width:48px;height:48px;object-fit:cover;border-radius:6px;" />
            <div style="flex:1;font-size:11px;color:#cbd5e1;">📷 Screenshot attached</div>
            <button type="button" id="tr-remove-screenshot" style="background:transparent;border:none;color:#f87171;font-size:11px;cursor:pointer;">Remove</button>
          </div>
        </div>
        <div class="tr-modal-footer">
          <button type="button" class="tr-btn-secondary" id="tr-cancel-report">Cancel</button>
          <button type="button" class="tr-btn-primary" id="tr-submit-report">
            🚀 Submit Concern
          </button>
        </div>
      </div>
    `;
    modalBackdrop.style.display = 'flex';

    let attachedScreenshot = null;
    const previewBox = document.getElementById('tr-screenshot-preview');
    const previewImg = document.getElementById('tr-screenshot-img');

    const setScreenshot = (dataUrl) => {
      attachedScreenshot = dataUrl;
      if (dataUrl) {
        previewImg.src = dataUrl;
        previewBox.style.display = 'flex';
      } else {
        previewBox.style.display = 'none';
      }
    };

    document.getElementById('tr-remove-screenshot').onclick = () => setScreenshot(null);

    const textArea = document.getElementById('tr-report-text');
    textArea.addEventListener('paste', (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          const reader = new FileReader();
          reader.onload = (uploadEvent) => setScreenshot(uploadEvent.target.result);
          reader.readAsDataURL(file);
          break;
        }
      }
    });

    document.getElementById('tr-image-input').onchange = (e) => {
      const file = e.target.files?.[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = (uploadEvent) => setScreenshot(uploadEvent.target.result);
        reader.readAsDataURL(file);
      }
    };

    const chips = modalBackdrop.querySelectorAll('.tr-chip-btn');
    chips.forEach(btn => {
      btn.onclick = () => {
        chips.forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        selectedCategory = btn.dataset.cat;
      };
    });

    const voiceBtn = document.getElementById('tr-voice-btn');
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (SpeechRec) {
      recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        isRecording = true;
        voiceBtn.classList.add('recording');
        document.getElementById('tr-voice-label').textContent = 'Listening...';
      };

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        textArea.value = (textArea.value ? textArea.value + ' ' : '') + transcript;
      };

      recognition.onend = () => {
        isRecording = false;
        voiceBtn.classList.remove('recording');
        document.getElementById('tr-voice-label').textContent = 'Voice Dictate';
      };

      voiceBtn.onclick = () => {
        if (!isRecording) recognition.start();
        else recognition.stop();
      };
    } else {
      voiceBtn.style.display = 'none';
    }

    const close = () => {
      modalBackdrop.style.display = 'none';
      modalBackdrop.innerHTML = '';
      if (recognition && isRecording) recognition.stop();
    };

    document.getElementById('tr-close-report').onclick = close;
    document.getElementById('tr-cancel-report').onclick = close;

    document.getElementById('tr-submit-report').onclick = async () => {
      const text = textArea.value.trim();
      if (!text) {
        textArea.focus();
        textArea.style.borderColor = '#ef4444';
        return;
      }

      const isMobile = window.innerWidth <= 768;
      const localId = `note-${Date.now()}`;

      const telemetry = {
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        device: isMobile ? 'Mobile' : 'Desktop',
        url: window.location.href,
        title: document.title,
        userAgent: navigator.userAgent,
        recentErrors: capturedConsoleErrors
      };

      const note = {
        id: localId,
        index: notes.length + 1,
        element: descriptor,
        category: selectedCategory,
        comment: text,
        screen: isMobile ? 'Mobile' : 'Desktop',
        status: 'OPEN',
        screenshot: attachedScreenshot,
        telemetry,
        time: new Date().toLocaleTimeString()
      };

      notes.unshift(note);
      localStorage.setItem(appKey, JSON.stringify(notes));
      updateBadge();

      try {
        const res = await fetch(apiBase, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appId: currentAppId,
            appName: document.title || currentAppId,
            element: descriptor,
            category: selectedCategory,
            comment: text,
            screenshot: attachedScreenshot,
            screen: isMobile ? 'Mobile' : 'Desktop',
            port: window.location.port || 4000,
            url: window.location.href,
            telemetry
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.review) {
            note.serverId = data.review.id;
            localStorage.setItem(appKey, JSON.stringify(notes));
          }
        }
      } catch (e) {}

      close();
      openConcernsHub();
    };
  }

  // 12. Two-Sided "Review & Verification Center" Drawer
  function openConcernsHub() {
    fetchServerReviews();

    const renderHubContent = () => {
      const readyToVerifyList = notes.filter(n => ['RESOLVED', 'FIXED', 'DONE'].includes((n.status || '').toUpperCase()));
      const openList = notes.filter(n => ['OPEN', 'REOPENED'].includes((n.status || 'OPEN').toUpperCase()));
      const doneList = notes.filter(n => (n.status || '').toUpperCase() === 'VERIFIED');

      let currentList = openList;
      if (activeTab === 'verify') currentList = readyToVerifyList;
      if (activeTab === 'done') currentList = doneList;

      return `
        <div class="tr-modal-box" style="max-width:520px;">
          <div class="tr-modal-header">
            <h3>📋 Issues & Verification Center</h3>
            <button class="tr-btn-close" id="tr-close-hub">&times;</button>
          </div>

          <!-- Status Tabs -->
          <div class="tr-tabs">
            <button type="button" class="tr-tab-btn ${activeTab === 'verify' ? 'active' : ''}" id="tr-tab-verify">
              🔵 Ready to Verify <span class="tr-tab-badge" style="background:#2563eb;color:#fff;">${readyToVerifyList.length}</span>
            </button>
            <button type="button" class="tr-tab-btn ${activeTab === 'open' ? 'active' : ''}" id="tr-tab-open">
              🟡 Open <span class="tr-tab-badge">${openList.length}</span>
            </button>
            <button type="button" class="tr-tab-btn ${activeTab === 'done' ? 'active' : ''}" id="tr-tab-done">
              🟢 Verified <span class="tr-tab-badge">${doneList.length}</span>
            </button>
          </div>

          <!-- Body List -->
          <div class="tr-modal-body" id="tr-hub-body">
            ${currentList.length === 0 ? `
              <div style="text-align:center;padding:30px 10px;color:#94a3b8;font-size:12px;">
                ${activeTab === 'verify' ? '🎉 No pending fixes waiting for verification!' : ''}
                ${activeTab === 'open' ? '✨ No open issues logged for this app.' : ''}
                ${activeTab === 'done' ? 'No closed/verified issues yet.' : ''}
              </div>
            ` : currentList.map(n => {
              const isReady = ['RESOLVED', 'FIXED', 'DONE'].includes((n.status || '').toUpperCase());
              const isVerified = (n.status || '').toUpperCase() === 'VERIFIED';
              const isReopened = (n.status || '').toUpperCase() === 'REOPENED';

              return `
                <div class="tr-card ${isReady ? 'tr-card-verify' : isVerified ? 'tr-card-done' : ''}" id="tr-card-${n.id}">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <div style="display:flex;align-items:center;gap:6px;">
                      <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:4px;background:rgba(99,102,241,0.2);color:#a5b4fc;">
                        ${n.category}
                      </span>
                      <span style="font-size:11px;color:#94a3b8;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(n.element)}</span>
                    </div>
                    <span style="font-size:10px;color:#64748b;">${n.time || ''}</span>
                  </div>

                  <div style="font-size:13px;font-weight:600;color:#f8fafc;margin-bottom:8px;line-height:1.4;">
                    ${escapeHtml(n.comment)}
                  </div>

                  ${n.screenshot ? `
                    <div style="margin-bottom:8px;">
                      <img src="${n.screenshot}" alt="Issue screenshot thumbnail" style="max-height:90px;max-width:100%;border-radius:6px;border:1px solid rgba(255,255,255,0.15);cursor:pointer;" onclick="window.open('${n.screenshot}')" title="Click to view full screenshot" />
                    </div>
                  ` : ''}

                  ${n.summary ? `
                    <div style="background:#090f1d;border:1px solid rgba(59,130,246,0.3);padding:6px 10px;border-radius:8px;font-size:11px;color:#93c5fd;margin-bottom:8px;">
                      <strong>Fix:</strong> ${escapeHtml(n.summary)}
                    </div>
                  ` : ''}

                  <!-- Action / Verification Row -->
                  <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid rgba(255,255,255,0.08);padding-top:8px;margin-top:6px;">
                    <div>
                      ${isReady ? `
                        <span style="font-size:10px;font-weight:800;color:#60a5fa;">🔵 Ready for Your Verification</span>
                      ` : isVerified ? `
                        <span style="font-size:10px;font-weight:800;color:#34d399;">✅ Verified Fixed</span>
                      ` : isReopened ? `
                        <span style="font-size:10px;font-weight:800;color:#f87171;">🔴 Reopened</span>
                      ` : `
                        <span style="font-size:10px;color:#f59e0b;">🟡 Open / Investigating</span>
                      `}
                    </div>

                    <div style="display:flex;gap:6px;">
                      ${isReady ? `
                        <button type="button" class="tr-btn-verify" onclick="window.__trVerifyNote('${n.id}')">
                          ✅ Confirm Fixed
                        </button>
                        <button type="button" class="tr-btn-reopen" onclick="window.__trReopenNote('${n.id}')">
                          ❌ Still Broken
                        </button>
                      ` : !isVerified ? `
                        <button type="button" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#cbd5e1;padding:4px 8px;border-radius:6px;font-size:10px;cursor:pointer;" onclick="window.__trQuickResolve('${n.id}')">
                          Mark Resolved
                        </button>
                      ` : `
                        <button type="button" style="background:transparent;border:none;color:#64748b;font-size:10px;cursor:pointer;" onclick="window.__trReopenNote('${n.id}')">
                          ↺ Reopen
                        </button>
                      `}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <!-- Footer -->
          <div class="tr-modal-footer" style="justify-content:space-between;">
            <button type="button" class="tr-btn-secondary" id="tr-export-notes" style="font-size:11px;">
              📋 Copy Checklist
            </button>
            <button type="button" class="tr-btn-primary" id="tr-hub-add-btn">
              ➕ Report New Concern
            </button>
          </div>
        </div>
      `;
    };

    modalBackdrop.innerHTML = renderHubContent();
    modalBackdrop.style.display = 'flex';

    function wireTabHandlers() {
      document.getElementById('tr-close-hub').onclick = () => {
        modalBackdrop.style.display = 'none';
        modalBackdrop.innerHTML = '';
      };
      document.getElementById('tr-tab-verify').onclick = () => { activeTab = 'verify'; modalBackdrop.innerHTML = renderHubContent(); wireTabHandlers(); };
      document.getElementById('tr-tab-open').onclick = () => { activeTab = 'open'; modalBackdrop.innerHTML = renderHubContent(); wireTabHandlers(); };
      document.getElementById('tr-tab-done').onclick = () => { activeTab = 'done'; modalBackdrop.innerHTML = renderHubContent(); wireTabHandlers(); };

      document.getElementById('tr-hub-add-btn').onclick = () => {
        modalBackdrop.style.display = 'none';
        toggleReviewMode(true);
      };

      document.getElementById('tr-export-notes').onclick = () => {
        let report = `### 📋 Review & Verification Checklist — ${document.title} (${currentAppId})\n\n`;
        notes.forEach(n => {
          report += `- [${n.status === 'VERIFIED' ? 'x' : ' '}] **[${(n.status || 'OPEN').toUpperCase()}]** ${n.element}: ${n.comment}\n`;
        });
        navigator.clipboard.writeText(report).then(() => {
          const btn = document.getElementById('tr-export-notes');
          btn.textContent = '✅ Copied!';
          setTimeout(() => { btn.textContent = '📋 Copy Checklist'; }, 2000);
        });
      };
    }
    wireTabHandlers();
  }

  // Window handlers for action buttons inside the hub
  window.__trVerifyNote = async function (id) {
    const note = notes.find(n => n.id === id || n.serverId === id);
    if (!note) return;
    note.status = 'VERIFIED';
    localStorage.setItem(appKey, JSON.stringify(notes));
    updateBadge();

    const targetId = note.serverId || note.id;
    try {
      await fetch(`${apiBase}/${encodeURIComponent(targetId)}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ verifiedBy: 'user', feedback: 'Verified by user on screen' })
      });
    } catch (e) {}

    openConcernsHub();
  };

  window.__trReopenNote = async function (id) {
    const note = notes.find(n => n.id === id || n.serverId === id);
    if (!note) return;
    const reason = prompt('What is still not working properly?', 'Issue still persists after fix.');
    if (!reason) return;

    note.status = 'REOPENED';
    note.reopenReason = reason;
    localStorage.setItem(appKey, JSON.stringify(notes));
    updateBadge();

    const targetId = note.serverId || note.id;
    try {
      await fetch(`${apiBase}/${encodeURIComponent(targetId)}/reopen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, reopenedBy: 'user' })
      });
    } catch (e) {}

    openConcernsHub();
  };

  window.__trQuickResolve = async function (id) {
    const note = notes.find(n => n.id === id || n.serverId === id);
    if (!note) return;
    note.status = 'RESOLVED';
    localStorage.setItem(appKey, JSON.stringify(notes));
    updateBadge();

    const targetId = note.serverId || note.id;
    try {
      await fetch(`${apiBase}/${encodeURIComponent(targetId)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolvedBy: 'user' })
      });
    } catch (e) {}

    openConcernsHub();
  };

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }

  // Initial check
  fetchServerReviews();
  updateBadge();
})();
