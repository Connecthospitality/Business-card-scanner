// UX UPGRADE: Show sticky save dock with contact preview
function showStickyDock(contactData) {
  const dock = document.getElementById('sticky-save-dock');
  if (!dock) return;
  document.getElementById('dock-name').textContent = contactData.name || 'Contact';
  const meta = [contactData.company, contactData.phone].filter(Boolean).join(' \u2022 ');
  document.getElementById('dock-meta').textContent = meta || contactData.email || 'Scanned Contact';
  // Store for dock action handlers
  window._dockContact = contactData;
  dock.style.display = 'flex';
  // Add bottom padding to main so dock doesn't overlap content
  document.querySelector('main')?.style.setProperty('padding-bottom', '90px');
}

function hideStickyDock() {
  const dock = document.getElementById('sticky-save-dock');
  if (dock) dock.style.display = 'none';
  document.querySelector('main')?.style.removeProperty('padding-bottom');
}

window.dockCopyPhone = function() {
  const phone = window._dockContact?.phone;
  if (phone) { navigator.clipboard.writeText(phone); showToast('\ud83d\udcf1 Phone number copied!'); }
};
window.dockCopyEmail = function() {
  const email = window._dockContact?.email;
  if (email) { navigator.clipboard.writeText(email); showToast('\ud83d\udce7 Email copied!'); }
};
window.dockShareVcard = function() {
  // Trigger existing vCard download if available
  const vcardBtn = document.querySelector('[data-action="download-vcard"], .btn-vcard, #download-vcard-btn, [onclick*="vcard"], [onclick*="vCard"]');
  if (vcardBtn) { vcardBtn.click(); }
  else { showToast('vCard: Use the Save button to export', 'info'); }
};
window.dockSaveContact = function() {
  // Trigger existing save contact flow
  const saveBtn = document.querySelector('#save-contact-btn, [onclick*="saveContact"], .btn-save-contact');
  if (saveBtn) { saveBtn.click(); }
  else { showToast('Saving contact...', 'info'); }
  hideStickyDock();
};

// UX UPGRADE: Goal Gradient — batch queue starts at 8% momentum
function initBatchProgressWithMomentum() {
  const bar = document.getElementById('queue-progress-bar');
  if (bar) {
    bar.style.width = '8%';
  }
}

// UX UPGRADE: Free Scan Banner (show once per session, hide after first scan attempt)
function initFreeScanBanner() {
  const isLoggedIn = document.getElementById('user-auth-btn')?.classList.contains('logged-in') ||
                     document.querySelector('.user-signed-in') !== null ||
                     (window.currentUser && window.currentUser.role !== 'guest');
  const alreadyScanned = sessionStorage.getItem('ez_has_scanned');
  if (!isLoggedIn && !alreadyScanned) {
    const cameraTab = document.getElementById('camera-tab');
    if (cameraTab) {
      const banner = document.createElement('div');
      banner.id = 'free-scan-banner';
      banner.innerHTML = `
        <span class="banner-icon">\ud83c\udf81</span>
        <div class="banner-text">
          <strong>Try 1 Free AI Scan — No Login Required!</strong>
          <span>Align your business card in the frame and tap the shutter. AI auto-extracts name, phone, email & company.</span>
        </div>
      `;
      cameraTab.insertAdjacentElement('afterbegin', banner);
    }
  }
}

// Call on page load
document.addEventListener('DOMContentLoaded', function() {
  initFreeScanBanner();
});

document.addEventListener('DOMContentLoaded', () => {
    // Check and restore user auth session immediately
    checkUserSession();

    // Global Elements & State
    const cameraController = new CameraController('camera-video', 'camera-canvas', 'camera-fallback-msg', 'camera-guide');
    let currentScannedImage = null;
    let cropperInstance = null;
    let frontImageBase64 = null;
    let backImageBase64 = null;
    let currentCropSide = 'front'; // 'front' | 'back'

    // Universal HTML Escape Helper
    function escapeHtml(str) {
        return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // Toast Notification Helper
    function showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        
        let icon = 'fa-info-circle';
        if (type === 'success') icon = 'fa-circle-check';
        if (type === 'error') icon = 'fa-circle-exclamation';

        toast.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${message}</span>`;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }, 3500);
    }

    // Loading Overlay Helper
    function showLoading(title = 'Processing...', desc = 'Please wait') {
        document.getElementById('loading-title').innerText = title;
        document.getElementById('loading-desc').innerText = desc;
        document.getElementById('loading-overlay').style.display = 'flex';
    }

    function hideLoading() {
        document.getElementById('loading-overlay').style.display = 'none';
    }

    // 1. Tab Navigation (Instant & Non-Blocking)
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    function switchActiveTab(targetTab) {
        if (!targetTab) return;
        tabBtns.forEach(b => {
            if (b.getAttribute('data-tab') === targetTab) {
                b.classList.add('active');
            } else {
                b.classList.remove('active');
            }
        });
        tabContents.forEach(c => c.classList.remove('active'));
        const targetEl = document.getElementById(targetTab);
        if (targetEl) targetEl.classList.add('active');

        if (targetTab === 'camera-tab') {
            cameraController.startCamera().catch(err => console.warn(err));
        } else {
            cameraController.stopCamera();
        }

        if (targetTab === 'contacts-tab') {
            loadSavedContacts();
        }
    }

    tabBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const targetTab = btn.getAttribute('data-tab');
            switchActiveTab(targetTab);
        });
    });

    // Insecure HTTP Mobile Camera Detection
    const httpAlert = document.getElementById('http-camera-alert');
    const switchHttpsBtn = document.getElementById('switch-to-https-btn');
    if (httpAlert && location.protocol === 'http:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
        httpAlert.style.display = 'flex';
        if (switchHttpsBtn) {
            switchHttpsBtn.href = `https://${location.hostname}:3443${location.pathname}${location.search}`;
        }
    }

    // Auto-start camera asynchronously on load without blocking
    cameraController.startCamera().catch(err => console.warn(err));

    // Camera Action Buttons
    document.getElementById('switch-camera-btn').addEventListener('click', () => {
        cameraController.toggleCamera();
    });

    const torchBtn = document.getElementById('torch-btn');
    if (torchBtn) {
        torchBtn.addEventListener('click', async () => {
            const isTorchOn = await cameraController.toggleTorch();
            if (isTorchOn) {
                torchBtn.classList.add('btn-primary');
                showToast('Flashlight ON', 'info');
            } else {
                torchBtn.classList.remove('btn-primary');
                showToast('Flashlight OFF', 'info');
            }
        });
    }

    function captureCardSide(side = 'front') {
        currentCropSide = side;
        if (!cameraController.isLive) {
            const nativeInput = document.getElementById('native-camera-direct-input') || document.getElementById('native-camera-file');
            if (nativeInput) nativeInput.click();
            return;
        }

        try {
            const imageDataBase64 = cameraController.captureSnapshot();
            if (!imageDataBase64) {
                const nativeInput = document.getElementById('native-camera-direct-input') || document.getElementById('native-camera-file');
                if (nativeInput) nativeInput.click();
                return;
            }

            openCropModal(imageDataBase64);
        } catch (err) {
            showToast(err.message || 'Error capturing camera snapshot', 'error');
        }
    }

    const captureFrontBtn = document.getElementById('capture-front-btn');
    if (captureFrontBtn) {
        captureFrontBtn.addEventListener('click', () => captureCardSide('front'));
    }

    const captureBackBtn = document.getElementById('capture-back-btn');
    if (captureBackBtn) {
        captureBackBtn.addEventListener('click', () => captureCardSide('back'));
    }

    const clearDualShotsBtn = document.getElementById('clear-dual-shots-btn');
    if (clearDualShotsBtn) {
        clearDualShotsBtn.addEventListener('click', () => {
            frontImageBase64 = null;
            backImageBase64 = null;
            document.getElementById('thumb-front-container').style.display = 'none';
            document.getElementById('thumb-back-container').style.display = 'none';
            document.getElementById('dual-shot-tray').style.display = 'none';
            showToast('Cleared dual-shot staging tray', 'info');
        });
    }

    const scanDualBtn = document.getElementById('scan-dual-btn');
    if (scanDualBtn) {
        scanDualBtn.addEventListener('click', async () => {
            if (!frontImageBase64 && !backImageBase64) {
                showToast('Please capture at least the Front side of the card.', 'error');
                return;
            }
            await executeAiDualScan(frontImageBase64, backImageBase64);
        });
    }

    // Tapping camera box on mobile directly launches phone camera / text scanner
    const fallbackBox = document.getElementById('camera-fallback-msg');
    if (fallbackBox) {
        fallbackBox.addEventListener('click', (e) => {
            if (e.target.tagName !== 'LABEL' && e.target.tagName !== 'INPUT') {
                const nativeInput = document.getElementById('native-scanner-input');
                if (nativeInput) nativeInput.click();
            }
        });
    }

    // Native Camera & File Inputs Handler -> Opens Crop & Adjustment Modal
    const fileInputIds = ['native-camera-direct-input', 'native-gallery-input', 'native-scanner-input', 'native-camera-input', 'native-camera-file', 'file-input'];
    fileInputIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('change', (e) => {
                if (e.target.files && e.target.files.length > 0) {
                    handleBulkFileUpload(e.target.files);
                }
            });
        }
    });

    // Direct click binders for mobile buttons (ensures iOS Safari & Android Chrome launch file pickers reliably)
    const bindDirectInputTrigger = (btnId, inputId) => {
        const btn = document.getElementById(btnId);
        const input = document.getElementById(inputId);
        if (btn && input) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                input.click();
            });
        }
    };

    bindDirectInputTrigger('hero-open-camera-btn', 'native-camera-direct-input');
    bindDirectInputTrigger('hero-open-gallery-btn', 'native-gallery-input');
    bindDirectInputTrigger('shutter-gallery-btn', 'native-camera-file');
    bindDirectInputTrigger('upload-browse-btn', 'file-input');

    // Hide mobile bottom dock when ANY dialog modal is open so buttons are never blocked
    document.querySelectorAll('dialog').forEach(dlg => {
        const checkModals = () => {
            const anyOpen = Array.from(document.querySelectorAll('dialog')).some(d => d.open);
            if (anyOpen) {
                document.body.classList.add('modal-open');
            } else {
                document.body.classList.remove('modal-open');
            }
        };

        const observer = new MutationObserver(checkModals);
        observer.observe(dlg, { attributes: true, attributeFilter: ['open'] });
        dlg.addEventListener('close', checkModals);
    });

    // Drag & Drop Upload Zone
    const dropZone = document.getElementById('drop-zone');
    if (dropZone) {
        ['dragenter', 'dragover'].forEach(eventName => {
            dropZone.addEventListener(eventName, (e) => {
                e.preventDefault();
                dropZone.classList.add('dragover');
            }, false);
        });

        ['dragleave', 'drop'].forEach(eventName => {
            dropZone.addEventListener(eventName, (e) => {
                e.preventDefault();
                dropZone.classList.remove('dragover');
            }, false);
        });

        dropZone.addEventListener('drop', (e) => {
            const dt = e.dataTransfer;
            const files = dt.files;
            if (files && files.length > 0) {
                handleBulkFileUpload(files);
            }
        });
    }
    // ----------------------------------------------------
    // SMART FRONT + BACK SHEET PAIRING ALGORITHM
    // ----------------------------------------------------
    function pairUploadedFiles(files) {
        const pairs = [];
        const used = new Set();

        // 1. First, search for matching Front & Back pairs (e.g. "1 Front.jpg" & "1 Back.jpg")
        for (let i = 0; i < files.length; i++) {
            if (used.has(i)) continue;
            const fileA = files[i];
            const nameA = fileA.name.toLowerCase();

            if (nameA.includes('front') || nameA.includes('back')) {
                const targetOpposite = nameA.includes('front') ? 'back' : 'front';
                const baseName = nameA.replace(/front|back/gi, '').trim();

                let matchedIdx = -1;
                for (let j = 0; j < files.length; j++) {
                    if (i === j || used.has(j)) continue;
                    const nameB = files[j].name.toLowerCase();
                    if (nameB.includes(targetOpposite) && nameB.replace(/front|back/gi, '').trim() === baseName) {
                        matchedIdx = j;
                        break;
                    }
                }

                if (matchedIdx !== -1) {
                    const frontFile = nameA.includes('front') ? fileA : files[matchedIdx];
                    const backFile = nameA.includes('front') ? files[matchedIdx] : fileA;
                    pairs.push({
                        type: 'paired',
                        displayName: `${frontFile.name} + ${backFile.name}`,
                        front: frontFile,
                        back: backFile
                    });
                    used.add(i);
                    used.add(matchedIdx);
                }
            }
        }

        // 2. If exactly 2 images were uploaded and not already paired, treat them as Front + Back pair!
        if (files.length === 2 && used.size === 0) {
            pairs.push({
                type: 'paired',
                displayName: `${files[0].name} (Front) + ${files[1].name} (Back)`,
                front: files[0],
                back: files[1]
            });
            used.add(0);
            used.add(1);
        }

        // 3. Any remaining files are processed as single sheets
        for (let i = 0; i < files.length; i++) {
            if (!used.has(i)) {
                pairs.push({
                    type: 'single',
                    displayName: files[i].name,
                    front: files[i],
                    back: null
                });
                used.add(i);
            }
        }

        return pairs;
    }

    // ----------------------------------------------------
    // CLIENT-SIDE IMAGE COMPRESSION & BATCH QUEUE
    // ----------------------------------------------------
    async function compressImage(file, maxDim = 1600, quality = 0.82) {
        return new Promise((resolve) => {
            if (!file || !file.type || !file.type.startsWith('image/')) return resolve(file);
            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                URL.revokeObjectURL(url);
                let w = img.width;
                let h = img.height;
                if (w > maxDim || h > maxDim) {
                    if (w > h) {
                        h = Math.round((h * maxDim) / w);
                        w = maxDim;
                    } else {
                        w = Math.round((w * maxDim) / h);
                        h = maxDim;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                canvas.toBlob((blob) => {
                    if (blob && blob.size < file.size) {
                        const compressedFile = new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' });
                        resolve(compressedFile);
                    } else {
                        resolve(file);
                    }
                }, 'image/jpeg', quality);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve(file);
            };
            img.src = url;
        });
    }

    async function handleBulkFileUpload(fileList) {
        initBatchProgressWithMomentum();
        const files = Array.from(fileList).filter(f => f.type.startsWith('image/'));
        if (files.length === 0) return;

        if (files.length === 1) {
            const reader = new FileReader();
            reader.onload = (event) => openCropModal(event.target.result);
            reader.readAsDataURL(files[0]);
            return;
        }

        const itemsToProcess = pairUploadedFiles(files);

        // Visual Queue Elements
        const queueContainer = document.getElementById('batch-queue-container');
        const queueCounter = document.getElementById('queue-counter-text');
        const queueProgressBar = document.getElementById('queue-progress-bar');
        const queueStatus = document.getElementById('queue-current-status');
        const queueList = document.getElementById('batch-queue-list');
        const queueSaveBtn = document.getElementById('queue-save-all-btn');
        const queueSaveNum = document.getElementById('queue-save-num');
        const queueClearBtn = document.getElementById('queue-clear-btn');

        if (queueContainer) queueContainer.style.display = 'block';
        if (queueList) queueList.innerHTML = '';
        if (queueProgressBar) queueProgressBar.style.width = '0%';
        if (queueCounter) queueCounter.innerText = `Processed 0 of ${itemsToProcess.length} cards/sheets`;
        if (queueSaveBtn) queueSaveBtn.disabled = true;

        const batchResults = [];
        const selectedLang = document.getElementById('lang-select') ? document.getElementById('lang-select').value : 'eng';
        const token = localStorage.getItem('authToken');

        // Populate initial queue rows
        const rowEls = [];
        itemsToProcess.forEach((item, idx) => {
            const rowEl = document.createElement('div');
            rowEl.className = 'queue-item-row';
            const frontUrl = URL.createObjectURL(item.front);
            rowEl.innerHTML = `
                <img src="${frontUrl}" class="queue-item-thumb" alt="Card ${idx+1}">
                <div class="queue-item-info">
                    <div class="queue-item-name">${escapeHtml(item.displayName)}</div>
                    <div class="queue-item-meta"><span class="queue-substatus">⏳ Queued</span></div>
                </div>
                <div class="queue-item-status">
                    <span class="badge badge-secondary"><i class="fa-solid fa-clock"></i> Wait</span>
                </div>
            `;
            if (queueList) queueList.appendChild(rowEl);
            rowEls.push(rowEl);
        });

        if (queueClearBtn) {
            queueClearBtn.onclick = () => {
                if (queueContainer) queueContainer.style.display = 'none';
                if (queueList) queueList.innerHTML = '';
            };
        }

        // Process sequentially with fast client-side image compression
        for (let i = 0; i < itemsToProcess.length; i++) {
            const item = itemsToProcess[i];
            const rowEl = rowEls[i];
            const percent = Math.round(((i) / itemsToProcess.length) * 100);

            if (queueProgressBar) queueProgressBar.style.width = `${percent}%`;
            if (queueCounter) queueCounter.innerText = `Processing ${i + 1} of ${itemsToProcess.length} (${percent}%)`;
            if (queueStatus) queueStatus.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-accent"></i> Scanning & extracting "${escapeHtml(item.displayName)}"...`;

            if (rowEl) {
                rowEl.className = 'queue-item-row processing';
                const statusBadge = rowEl.querySelector('.queue-item-status');
                if (statusBadge) statusBadge.innerHTML = `<span class="badge badge-accent"><i class="fa-solid fa-spinner fa-spin"></i> OCR</span>`;
            }

            try {
                // Pre-compress images for speed
                const compressedFront = await compressImage(item.front);
                const compressedBack = item.back ? await compressImage(item.back) : null;

                const formData = new FormData();
                formData.append('image', compressedFront);
                if (compressedBack) {
                    formData.append('backImage', compressedBack);
                }
                formData.append('language', selectedLang);

                const res = await fetch('/api/scan-file', {
                    method: 'POST',
                    headers: token ? { 'Authorization': token } : {},
                    body: formData
                });

                const data = await res.json();
                const sheetCards = (data.cards && data.cards.length) ? data.cards : (data.contact ? [data.contact] : []);

                if (data.success && sheetCards.length > 0) {
                    sheetCards.forEach(c => batchResults.push(c));
                    if (rowEl) {
                        rowEl.className = 'queue-item-row done';
                        const infoEl = rowEl.querySelector('.queue-item-meta');
                        const statusBadge = rowEl.querySelector('.queue-item-status');
                        const cardNames = sheetCards.map(c => c.name || c.company || 'Card').join(', ');
                        if (infoEl) infoEl.innerHTML = `<span style="color:#10b981; font-weight:600;">Extracted: ${escapeHtml(cardNames)}</span>`;
                        if (statusBadge) statusBadge.innerHTML = `<span class="badge badge-success"><i class="fa-solid fa-check"></i> ${sheetCards.length}</span>`;
                    }
                } else {
                    if (rowEl) {
                        const infoEl = rowEl.querySelector('.queue-item-meta');
                        const statusBadge = rowEl.querySelector('.queue-item-status');
                        if (infoEl) infoEl.innerHTML = `<span class="text-danger">No text detected</span>`;
                        if (statusBadge) statusBadge.innerHTML = `<span class="badge badge-danger">Empty</span>`;
                    }
                }
            } catch (err) {
                if (rowEl) {
                    const infoEl = rowEl.querySelector('.queue-item-meta');
                    const statusBadge = rowEl.querySelector('.queue-item-status');
                    if (infoEl) infoEl.innerHTML = `<span class="text-danger">Scan error</span>`;
                    if (statusBadge) statusBadge.innerHTML = `<span class="badge badge-danger">Error</span>`;
                }
            }
        }

        // Finalize queue state
        if (queueProgressBar) queueProgressBar.style.width = '100%';
        if (queueCounter) queueCounter.innerText = `Complete: Extracted ${batchResults.length} contacts from ${itemsToProcess.length} items`;
        if (queueStatus) queueStatus.innerHTML = `<span style="color:var(--success-color); font-weight:600;"><i class="fa-solid fa-circle-check"></i> Batch Scan Completed!</span>`;

        if (batchResults.length > 0 && queueSaveBtn) {
            queueSaveBtn.disabled = false;
            if (queueSaveNum) queueSaveNum.innerText = batchResults.length;

            queueSaveBtn.onclick = async () => {
                let savedCount = 0;
                const activeToken = localStorage.getItem('authToken');
                for (const contact of batchResults) {
                    try {
                        if (currentUser && currentUser.id) contact.userId = currentUser.id;
                        saveToPhoneStorage(contact);
                        await fetch('/api/contacts', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', ...(activeToken ? { 'Authorization': activeToken } : {}) },
                            body: JSON.stringify(contact)
                        });
                        savedCount++;
                    } catch (e) {}
                }
                showToast(`Saved all ${savedCount} batch contacts to CRM!`, 'success');
                queueSaveBtn.disabled = true;
                loadSavedContacts();
            };
        }
    }

    // ----------------------------------------------------
    // CROPPER & ENHANCEMENT MODAL CONTROLLER
    // ----------------------------------------------------
    const cropModal = document.getElementById('crop-modal');
    const cropImageTarget = document.getElementById('crop-image-target');
    const cropModalCloseBtn = document.getElementById('crop-modal-close-btn');
    const cropSkipBtn = document.getElementById('crop-skip-btn');
    const cropSideIndicator = document.getElementById('crop-side-indicator');
    let currentCropRawImage = null;

    function openCropModal(imageSrc) {
        if (!imageSrc) {
            showToast('No image data received for cropping', 'error');
            return;
        }

        currentCropRawImage = imageSrc;

        if (cropperInstance) {
            try { cropperInstance.destroy(); } catch (e) {}
            cropperInstance = null;
        }

        if (cropSideIndicator) {
            cropSideIndicator.textContent = (currentCropSide === 'back') ? 'Back Side' : 'Front Side';
        }

        const loader = document.getElementById('cropper-loading-overlay');
        if (loader) loader.style.display = 'flex';

        if (!cropModal.open) {
            cropModal.showModal();
        }

        // Preload image object to ensure dimensions are fully decoded before Cropper initializes
        const preloader = new Image();
        preloader.onload = () => {
            cropImageTarget.src = preloader.src;

            requestAnimationFrame(() => {
                setTimeout(() => {
                    if (cropperInstance) {
                        try { cropperInstance.destroy(); } catch (e) {}
                    }

                    try {
                        cropperInstance = new Cropper(cropImageTarget, {
                            viewMode: 1,
                            dragMode: 'crop',
                            initialAspectRatio: NaN,
                            autoCropArea: 0.95,
                            restore: false,
                            responsive: true,
                            checkOrientation: true,
                            guides: true,
                            center: true,
                            highlight: true,
                            cropBoxMovable: true,
                            cropBoxResizable: true,
                            toggleDragModeOnDblclick: false,
                            ready() {
                                if (loader) loader.style.display = 'none';
                            }
                        });
                    } catch (cropperErr) {
                        console.warn('Cropper.js initialization error:', cropperErr);
                    }

                    // Failsafe: hide loader after 600ms regardless
                    setTimeout(() => {
                        if (loader) loader.style.display = 'none';
                    }, 600);
                }, 50);
            });
        };

        preloader.onerror = () => {
            if (loader) loader.style.display = 'none';
            showToast('Image decode issue. Scanning directly...', 'warning');
            if (cropModal.open) cropModal.close();
            processScannedCardImage(imageSrc);
        };

        preloader.src = imageSrc;
    }

    cropModalCloseBtn.addEventListener('click', () => {
        if (cropperInstance) {
            try { cropperInstance.destroy(); } catch (e) {}
            cropperInstance = null;
        }
        if (cropModal.open) cropModal.close();
    });

    document.getElementById('crop-rotate-left').addEventListener('click', () => {
        if (cropperInstance) cropperInstance.rotate(-90);
    });

    document.getElementById('crop-rotate-right').addEventListener('click', () => {
        if (cropperInstance) cropperInstance.rotate(90);
    });

    document.getElementById('crop-reset').addEventListener('click', () => {
        if (cropperInstance) cropperInstance.reset();
    });

    // Centralized Staging & Scan Processor (Used by both Crop & Scan AND Direct Scan)
    async function processScannedCardImage(imageResultBase64) {
        if (!imageResultBase64) {
            showToast('No image captured to process', 'error');
            return;
        }

        currentScannedImage = imageResultBase64;

        if (cropperInstance) {
            try { cropperInstance.destroy(); } catch (e) {}
            cropperInstance = null;
        }
        if (cropModal.open) {
            cropModal.close();
        }

        const tray = document.getElementById('dual-shot-tray');
        if (tray) tray.style.display = 'block';

        if (currentCropSide === 'front') {
            frontImageBase64 = imageResultBase64;
            const thumbFront = document.getElementById('thumb-front');
            const thumbFrontContainer = document.getElementById('thumb-front-container');
            if (thumbFront && thumbFrontContainer) {
                thumbFront.src = imageResultBase64;
                thumbFrontContainer.style.display = 'block';
            }

            // If back is already captured, merge both immediately; else scan front directly
            if (backImageBase64) {
                showToast('Front & Back ready! Merging both sides with AI...', 'info');
                await executeAiDualScan(frontImageBase64, backImageBase64);
            } else {
                await executeAiDualScan(frontImageBase64, null);
            }
        } else if (currentCropSide === 'back') {
            backImageBase64 = imageResultBase64;
            const thumbBack = document.getElementById('thumb-back');
            const thumbBackContainer = document.getElementById('thumb-back-container');
            if (thumbBack && thumbBackContainer) {
                thumbBack.src = imageResultBase64;
                thumbBackContainer.style.display = 'block';
            }

            showToast('Back side captured! Merging front & back sides with AI...', 'info');
            await executeAiDualScan(frontImageBase64, backImageBase64);
        }
    }

    // Direct Scan Button Handler (Bypass crop instantly)
    if (cropSkipBtn) {
        cropSkipBtn.addEventListener('click', async () => {
            const rawImg = currentCropRawImage || cropImageTarget.src;
            if (rawImg) {
                await processScannedCardImage(rawImg);
            } else {
                showToast('No image available to scan', 'error');
            }
        });
    }

    // Process Cropped Image Button Handler
    document.getElementById('crop-process-btn').addEventListener('click', async () => {
        if (!cropperInstance) {
            // If Cropper is not active, fallback directly to raw image
            if (currentCropRawImage) {
                await processScannedCardImage(currentCropRawImage);
            }
            return;
        }

        // Get high-res cropped canvas
        let croppedCanvas = null;
        try {
            croppedCanvas = cropperInstance.getCroppedCanvas({
                maxWidth: 2400,
                maxHeight: 2400,
                imageSmoothingEnabled: true,
                imageSmoothingQuality: 'high'
            });
        } catch (cropErr) {
            console.warn('Cropped canvas generation failed:', cropErr);
        }

        if (!croppedCanvas) {
            // Fallback to raw uncropped image
            if (currentCropRawImage) {
                await processScannedCardImage(currentCropRawImage);
            } else {
                showToast('Invalid crop area selected', 'error');
            }
            return;
        }

        const croppedBase64 = croppedCanvas.toDataURL('image/jpeg', 0.95);
        await processScannedCardImage(croppedBase64);
    });

    async function executeAiDualScan(frontImg, backImg) {
        showLoading('Scanning Business Card(s)...', 'Analyzing typography, layout, back details & handwritten remarks');

        try {
            const selectedLang = document.getElementById('lang-select') ? document.getElementById('lang-select').value : 'eng+hin+guj+pan';
            const payload = {
                image: frontImg || backImg,
                backImage: (frontImg && backImg) ? backImg : null,
                language: selectedLang
            };

            const response = await fetch('/api/scan-base64', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const data = await response.json();
            hideLoading();

            if (data.success) {
                if (data.cards && data.cards.length > 1) {
                    openMultiCardModal(data.cards);
                } else {
                    openContactModal(data.contact, frontImg || backImg);
                }
            } else {
                showToast(data.error || 'Failed to scan card image', 'error');
            }
        } catch (err) {
            hideLoading();
            showToast('Error scanning card image', 'error');
        }
    }

    // ----------------------------------------------------
    // CLICKABLE WEBSITE LINKS HELPER
    // ----------------------------------------------------
    function renderClickableWebsites(websiteStr) {
        if (!websiteStr) return '';
        const parts = websiteStr.split(/[\s/|]+/).map(p => p.trim()).filter(p => p.length > 3 && p.includes('.'));
        if (parts.length === 0) return escapeHtml(websiteStr);

        return parts.map(part => {
            const url = part.startsWith('http') ? part : 'https://' + part;
            return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="color:var(--accent-color); font-weight:600; text-decoration:underline;" title="Open ${escapeHtml(part)}"><i class="fa-solid fa-arrow-up-right-from-square text-sm"></i> ${escapeHtml(part)}</a>`;
        }).join(' / ');
    }

    // ----------------------------------------------------
    // MULTI-CARD 1-PHOTO SCAN RESULT MODAL CONTROLLER
    // ----------------------------------------------------
    const multiCardModal = document.getElementById('multi-card-modal');
    const multiCardModalCloseBtn = document.getElementById('multi-card-modal-close-btn');

    function openMultiCardModal(cards) {
        if (!multiCardModal) return;
        const countBadge = document.getElementById('multi-card-count-badge');
        const listEl = document.getElementById('multi-card-list');
        const saveAllBtn = document.getElementById('multi-card-save-all-btn');
        const exportCsvBtn = document.getElementById('multi-card-export-csv-btn');

        if (countBadge) countBadge.innerText = `${cards.length} Cards`;
        listEl.innerHTML = cards.map((c, index) => `
            <div class="bulk-item-card">
                <div class="contact-avatar" style="width:42px; height:42px; font-size:0.9rem;">#${index+1}</div>
                <div class="bulk-info">
                    <h4>${escapeHtml(c.name || 'Unnamed Contact')} ${c.title ? `<span class="badge ms-1">${escapeHtml(c.title)}</span>` : ''}</h4>
                    <p>
                        ${c.company ? `<strong>${escapeHtml(c.company)}</strong> &bull; ` : ''}
                        ${c.phone ? `📞 ${escapeHtml(c.phone)} &bull; ` : ''}
                        ${c.email ? `✉️ ${escapeHtml(c.email)} &bull; ` : ''}
                        ${c.website ? `🌐 ${renderClickableWebsites(c.website)}` : ''}
                    </p>
                    ${c.address ? `<p class="text-sm text-muted mt-1"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(c.address)}</p>` : ''}
                </div>
            </div>
        `).join('');

        multiCardModal.showModal();

        if (multiCardModalCloseBtn) multiCardModalCloseBtn.onclick = () => multiCardModal.close();

        if (saveAllBtn) {
            saveAllBtn.onclick = async () => {
                let savedCount = 0;
                for (const contact of cards) {
                    try {
                        await fetch('/api/contacts', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(contact)
                        });
                        savedCount++;
                    } catch (e) {}
                }
                showToast(`Successfully saved all ${savedCount} contacts!`, 'success');
                multiCardModal.close();
                loadSavedContacts();
            };
        }

        if (exportCsvBtn) {
            exportCsvBtn.onclick = () => {
                window.location.href = '/api/contacts/export/csv';
            };
        }
    }

    // ----------------------------------------------------
    // URL SCANNER INITIALIZATION
    // ----------------------------------------------------
    new UrlScanner('url-input', 'url-scan-btn', 
        (contact, sourceUrl) => {
            showToast('Successfully scanned URL!', 'success');
            openContactModal(contact, null);
        },
        (errorMsg) => {
            showToast(errorMsg, 'error');
        }
    );

    // ----------------------------------------------------
    // CONTACT EDIT & VERIFICATION MODAL
    // ----------------------------------------------------
    const contactModal = document.getElementById('contact-modal');
    const modalCloseBtn = document.getElementById('modal-close-btn');

    function openContactModal(contact, imageSrc) {
        document.getElementById('contact-id').value = contact.id || '';
        document.getElementById('field-name').value = contact.name || '';
        document.getElementById('field-title').value = contact.title || '';
        document.getElementById('field-company').value = contact.company || '';
        document.getElementById('field-phone').value = contact.phone || '';
        document.getElementById('field-workphone').value = contact.workPhone || '';
        if (document.getElementById('field-whatsapp')) document.getElementById('field-whatsapp').value = contact.whatsapp || '';
        document.getElementById('field-email').value = contact.email || '';
        document.getElementById('field-website').value = contact.website || '';
        document.getElementById('field-address').value = contact.address || '';
        if (document.getElementById('field-handwritten-notes')) document.getElementById('field-handwritten-notes').value = contact.handwrittenNotes || '';
        if (document.getElementById('field-backside-details')) document.getElementById('field-backside-details').value = contact.backSideDetails || '';
        if (document.getElementById('field-stage')) document.getElementById('field-stage').value = contact.stage || 'Lead';
        if (document.getElementById('field-rating')) document.getElementById('field-rating').value = contact.rating || 'Warm';
        if (document.getElementById('field-tag')) document.getElementById('field-tag').value = contact.tag || 'Client';
        if (document.getElementById('field-next-followup')) document.getElementById('field-next-followup').value = contact.nextFollowUp || '';
        if (document.getElementById('field-note')) document.getElementById('field-note').value = contact.note || contact.notes || '';
        if (document.getElementById('field-linkedin')) document.getElementById('field-linkedin').value = contact.linkedin || '';

        // Populate 1-Tap Quick Action Buttons Row
        const waNum = (contact.whatsapp || contact.phone || '').replace(/[^0-9]/g, '');
        const phoneNum = (contact.phone || contact.workPhone || '').replace(/[^0-9+]/g, '');
        const emailAddr = (contact.email || '').trim();
        const webAddr = (contact.website || '').trim();
        const addrText = (contact.address || '').trim();

        const btnWa = document.getElementById('action-whatsapp-btn');
        if (btnWa) {
            if (waNum) {
                btnWa.href = `https://wa.me/${waNum}?text=${encodeURIComponent('Hello ' + (contact.name || 'there') + ', nice connecting with you!')}`;
                btnWa.style.display = 'flex';
            } else {
                btnWa.style.display = 'none';
            }
        }

        const btnCall = document.getElementById('action-call-btn');
        if (btnCall) {
            if (phoneNum) {
                btnCall.href = `tel:${phoneNum}`;
                btnCall.style.display = 'flex';
            } else {
                btnCall.style.display = 'none';
            }
        }

        const btnEmail = document.getElementById('action-email-btn');
        if (btnEmail) {
            if (emailAddr) {
                btnEmail.href = `mailto:${emailAddr}`;
                btnEmail.style.display = 'flex';
            } else {
                btnEmail.style.display = 'none';
            }
        }

        const btnWeb = document.getElementById('action-website-btn');
        if (btnWeb) {
            if (webAddr) {
                btnWeb.href = webAddr.startsWith('http') ? webAddr : `https://${webAddr}`;
                btnWeb.style.display = 'flex';
            } else {
                btnWeb.style.display = 'none';
            }
        }

        const btnMaps = document.getElementById('action-maps-btn');
        if (btnMaps) {
            if (addrText) {
                btnMaps.href = `https://maps.google.com/?q=${encodeURIComponent(addrText)}`;
                btnMaps.style.display = 'flex';
            } else {
                btnMaps.style.display = 'none';
            }
        }

        const imgPreview = document.getElementById('scanned-image-preview');
        const rawTextDiv = document.getElementById('scanned-text-raw');
        if (imageSrc) {
            imgPreview.src = imageSrc;
            imgPreview.style.display = 'block';
            if (rawTextDiv) rawTextDiv.style.display = 'none';
        } else if (contact.rawText) {
            imgPreview.style.display = 'none';
            rawTextDiv.innerText = contact.rawText;
            rawTextDiv.style.display = 'block';
        } else {
            imgPreview.style.display = 'none';
            if (rawTextDiv) rawTextDiv.style.display = 'none';
        }

        contactModal.showModal();
        showStickyDock(contact);
    }

    modalCloseBtn.addEventListener('click', () => contactModal.close());

    // Copy Handwritten Remarks Button
    const copyNotesBtn = document.getElementById('copy-handwritten-btn');
    if (copyNotesBtn) {
        copyNotesBtn.addEventListener('click', () => {
            const notes = document.getElementById('field-handwritten-notes').value;
            if (notes) {
                navigator.clipboard.writeText(notes);
                showToast('Handwritten remarks copied to clipboard!', 'success');
            } else {
                showToast('No handwritten remarks to copy', 'info');
            }
        });
    }

    // (Settings drawer handlers initialized below with preferences support)

    // Dual-Shot Side Switcher
    const sidePillFront = document.getElementById('side-pill-front');
    const sidePillBack = document.getElementById('side-pill-back');

    function selectCardSide(side) {
        currentCropSide = side;
        if (side === 'front') {
            if (sidePillFront) sidePillFront.classList.add('active');
            if (sidePillBack) sidePillBack.classList.remove('active');
            if (captureFrontBtn) captureFrontBtn.style.display = 'flex';
            if (captureBackBtn) captureBackBtn.style.display = 'none';
        } else {
            if (sidePillBack) sidePillBack.classList.add('active');
            if (sidePillFront) sidePillFront.classList.remove('active');
            if (captureBackBtn) captureBackBtn.style.display = 'flex';
            if (captureFrontBtn) captureFrontBtn.style.display = 'none';
        }
    }

    if (sidePillFront) sidePillFront.addEventListener('click', () => selectCardSide('front'));
    if (sidePillBack) sidePillBack.addEventListener('click', () => selectCardSide('back'));

    // ----------------------------------------------------
    // DUPLICATE DETECTION & SMART MERGE CONTROLLER
    // ----------------------------------------------------
    const duplicateModal = document.getElementById('duplicate-merge-modal');
    const duplicateModalCloseBtn = document.getElementById('duplicate-modal-close-btn');
    const btnDiscardDuplicate = document.getElementById('btn-discard-duplicate');
    const btnKeepBoth = document.getElementById('btn-keep-both');
    const btnConfirmMerge = document.getElementById('btn-confirm-merge');

    if (duplicateModalCloseBtn && duplicateModal) {
        duplicateModalCloseBtn.addEventListener('click', () => duplicateModal.close());
    }

    if (btnDiscardDuplicate && duplicateModal) {
        btnDiscardDuplicate.addEventListener('click', () => {
            duplicateModal.close();
            if (contactModal) contactModal.close();
            showToast('Discarded duplicate scanned card', 'info');
        });
    }

    function renderDuplicateDiff(existing, scanned) {
        const existingDetails = document.getElementById('dup-existing-details');
        const newDetails = document.getElementById('dup-new-details');
        const existingStage = document.getElementById('dup-existing-stage');
        const matchAlert = document.getElementById('dup-match-reason-alert');
        const matchText = document.getElementById('dup-match-reason-text');

        if (matchAlert && matchText) {
            if (existing.matchReason) {
                matchText.innerHTML = `<strong>Match Reason:</strong> ${escapeHtml(existing.matchReason)}`;
                matchAlert.style.display = 'flex';
            } else {
                matchAlert.style.display = 'none';
            }
        }

        if (existingStage) existingStage.innerText = existing.stage || 'Lead';

        const fields = [
            { label: 'Name', key: 'name' },
            { label: 'Job Title', key: 'title' },
            { label: 'Company', key: 'company' },
            { label: 'Mobile', key: 'phone' },
            { label: 'Work Phone', key: 'workPhone' },
            { label: 'WhatsApp', key: 'whatsapp' },
            { label: 'Email', key: 'email' },
            { label: 'Address', key: 'address' },
            { label: 'Handwritten Notes', key: 'handwrittenNotes' },
            { label: 'Backside Info', key: 'backSideDetails' },
            { label: 'Notes', key: 'note' }
        ];

        if (existingDetails) {
            existingDetails.innerHTML = fields.map(f => `
                <div class="diff-row">
                    <span class="diff-row-label">${f.label}</span>
                    <span class="diff-row-value">${escapeHtml(existing[f.key] || '—')}</span>
                </div>
            `).join('');
        }

        if (newDetails) {
            newDetails.innerHTML = fields.map(f => {
                const hasNewValue = scanned[f.key] && scanned[f.key] !== existing[f.key];
                return `
                    <div class="diff-row ${hasNewValue ? 'highlight-new' : ''}">
                        <span class="diff-row-label">${f.label} ${hasNewValue ? '<i class="fa-solid fa-sparkles text-accent"></i>' : ''}</span>
                        <span class="diff-row-value">${escapeHtml(scanned[f.key] || '—')}</span>
                    </div>
                `;
            }).join('');
        }

        // Sync modal checkbox with user setting
        const autoMergeToggle = document.getElementById('dup-setting-auto-merge-toggle');
        if (autoMergeToggle) {
            autoMergeToggle.checked = localStorage.getItem('crm_pref_duplicate_action') === 'auto_merge';
            autoMergeToggle.onchange = () => {
                localStorage.setItem('crm_pref_duplicate_action', autoMergeToggle.checked ? 'auto_merge' : 'popup_ask');
                showToast(autoMergeToggle.checked ? 'Future duplicates will auto-merge silently' : 'Future duplicates will prompt in pop-up', 'info');
            };
        }
    }

    function openDuplicateModal(existingContact, scannedData, onMerge, onKeepBoth) {
        if (!duplicateModal) return;
        renderDuplicateDiff(existingContact, scannedData);
        duplicateModal.showModal();

        if (btnConfirmMerge) {
            btnConfirmMerge.onclick = async () => {
                duplicateModal.close();
                await onMerge();
            };
        }

        if (btnKeepBoth) {
            btnKeepBoth.onclick = async () => {
                duplicateModal.close();
                await onKeepBoth();
            };
        }
    }

    // Settings Drawer Controllers
    const settingsDrawer = document.getElementById('settings-drawer-modal');
    const settingsMenuBtn = document.getElementById('settings-menu-btn');
    const mobileDockSettingsBtn = document.getElementById('mobile-dock-settings-btn');
    const settingsDrawerCloseBtn = document.getElementById('settings-drawer-close-btn');
    const prefDuplicateAction = document.getElementById('pref-duplicate-action');
    const prefMatchByName = document.getElementById('pref-match-by-name');
    const prefWebhookUrl = document.getElementById('pref-webhook-url');
    const btnSaveSettings = document.getElementById('btn-save-settings');
    const btnOpenGeminiKeyModal = document.getElementById('btn-open-gemini-key-modal');
    const btnOpenQrFromSettings = document.getElementById('btn-open-qr-from-settings');

    function loadSettingsUI() {
        if (prefDuplicateAction) {
            prefDuplicateAction.value = localStorage.getItem('crm_pref_duplicate_action') || 'popup_ask';
        }
        if (prefMatchByName) {
            prefMatchByName.checked = localStorage.getItem('crm_pref_match_by_name') !== 'false';
        }
        if (prefWebhookUrl) {
            const currentVal = localStorage.getItem('crm_pref_webhook_url');
            prefWebhookUrl.value = (currentVal !== null) ? currentVal : 'https://script.google.com/macros/s/AKfycbz0QpdNtaxvvr1EJ5pG2EDeAFGSYgeRqOp0zTvS9Ck0VM_nJ8IqwImDOo7OSepyYJcb/exec';
        }
        loadWhatsAppStatus();
    }

    async function loadWhatsAppStatus() {
        const statusEl = document.getElementById('wa-bot-status');
        const imgEl = document.getElementById('wa-bot-qr-img');
        const logoutBtn = document.getElementById('btn-logout-wa');
        if (!statusEl) return;

        try {
            statusEl.innerText = 'Checking WhatsApp Bot status...';
            const res = await fetch('/api/whatsapp/status');
            const data = await res.json();
            
            if (data.success && data.status) {
                if (data.status.ready) {
                    statusEl.innerHTML = '<span class="text-success"><i class="fa-solid fa-check-circle"></i> Connected & Ready!</span>';
                    imgEl.style.display = 'none';
                    if (logoutBtn) logoutBtn.style.display = 'block';
                } else if (data.status.qr) {
                    statusEl.innerText = 'Scan this QR with your WhatsApp to pair.';
                    imgEl.src = data.status.qr;
                    imgEl.style.display = 'block';
                    if (logoutBtn) logoutBtn.style.display = 'none';
                } else {
                    statusEl.innerText = 'Starting up... Click refresh in a moment.';
                    imgEl.style.display = 'none';
                    if (logoutBtn) logoutBtn.style.display = 'none';
                }
            } else {
                statusEl.innerText = 'Bot offline or initializing.';
                imgEl.style.display = 'none';
                if (logoutBtn) logoutBtn.style.display = 'none';
            }
        } catch (e) {
            statusEl.innerText = 'Error checking WhatsApp status.';
            imgEl.style.display = 'none';
            if (logoutBtn) logoutBtn.style.display = 'none';
        }
    }

    const btnRefreshWaQr = document.getElementById('btn-refresh-wa-qr');
    if (btnRefreshWaQr) btnRefreshWaQr.addEventListener('click', loadWhatsAppStatus);

    const btnLogoutWa = document.getElementById('btn-logout-wa');
    if (btnLogoutWa) {
        btnLogoutWa.addEventListener('click', async () => {
            if (confirm('Unlink this WhatsApp number?')) {
                await fetch('/api/whatsapp/logout', { method: 'POST' });
                showToast('WhatsApp unlinked!', 'info');
                loadWhatsAppStatus();
            }
        });
    }

    if (settingsMenuBtn && settingsDrawer) {
        settingsMenuBtn.addEventListener('click', () => {
            loadSettingsUI();
            settingsDrawer.showModal();
        });
    }
    if (mobileDockSettingsBtn && settingsDrawer) {
        mobileDockSettingsBtn.addEventListener('click', () => {
            loadSettingsUI();
            settingsDrawer.showModal();
        });
    }
    if (settingsDrawerCloseBtn && settingsDrawer) {
        settingsDrawerCloseBtn.addEventListener('click', () => settingsDrawer.close());
    }
    if (btnSaveSettings && settingsDrawer) {
        btnSaveSettings.addEventListener('click', () => {
            if (prefDuplicateAction) localStorage.setItem('crm_pref_duplicate_action', prefDuplicateAction.value);
            if (prefMatchByName) localStorage.setItem('crm_pref_match_by_name', prefMatchByName.checked ? 'true' : 'false');
            if (prefWebhookUrl) localStorage.setItem('crm_pref_webhook_url', prefWebhookUrl.value.trim());
            showToast('Preferences saved successfully!', 'success');
            settingsDrawer.close();
        });
    }
    if (btnOpenGeminiKeyModal) {
        btnOpenGeminiKeyModal.addEventListener('click', () => {
            if (settingsDrawer) settingsDrawer.close();
            const aiModal = document.getElementById('ai-key-modal');
            if (aiModal) aiModal.showModal();
        });
    }
    if (btnOpenQrFromSettings) {
        btnOpenQrFromSettings.addEventListener('click', () => {
            if (settingsDrawer) settingsDrawer.close();
            const qrBtn = document.getElementById('qr-modal-btn');
            if (qrBtn) qrBtn.click();
        });
    }

    // Save Contact Event
    document.getElementById('save-contact-btn').addEventListener('click', async () => {
        const token = localStorage.getItem('authToken');
        const contactData = {
            id: document.getElementById('contact-id').value,
            userId: currentUser ? currentUser.id : undefined,
            name: document.getElementById('field-name').value,
            title: document.getElementById('field-title').value,
            company: document.getElementById('field-company').value,
            phone: document.getElementById('field-phone').value,
            workPhone: document.getElementById('field-workphone').value,
            whatsapp: document.getElementById('field-whatsapp') ? document.getElementById('field-whatsapp').value : '',
            email: document.getElementById('field-email').value,
            website: document.getElementById('field-website').value,
            address: document.getElementById('field-address').value,
            handwrittenNotes: document.getElementById('field-handwritten-notes') ? document.getElementById('field-handwritten-notes').value : '',
            backSideDetails: document.getElementById('field-backside-details') ? document.getElementById('field-backside-details').value : '',
            stage: document.getElementById('field-stage') ? document.getElementById('field-stage').value : 'Lead',
            rating: document.getElementById('field-rating') ? document.getElementById('field-rating').value : 'Warm',
            tag: document.getElementById('field-tag') ? document.getElementById('field-tag').value : 'Client',
            nextFollowUp: document.getElementById('field-next-followup') ? document.getElementById('field-next-followup').value : '',
            note: document.getElementById('field-note') ? document.getElementById('field-note').value : '',
            linkedin: document.getElementById('field-linkedin') ? document.getElementById('field-linkedin').value : ''
        };

        const isEditingExisting = Boolean(contactData.id && contactData.id.trim());
        const defaultWebhook = 'https://script.google.com/macros/s/AKfycbz0QpdNtaxvvr1EJ5pG2EDeAFGSYgeRqOp0zTvS9Ck0VM_nJ8IqwImDOo7OSepyYJcb/exec';

        const saveDirectly = async () => {
            try {
                saveToPhoneStorage(contactData);
                const response = await fetch('/api/contacts', {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'X-Webhook-Url': localStorage.getItem('crm_pref_webhook_url') || defaultWebhook,
                        ...(token ? { 'Authorization': token } : {})
                    },
                    body: JSON.stringify(contactData)
                });

                const data = await response.json();
                if (data.success) {
                    showToast('Contact saved to CRM & database!', 'success');
                } else {
                    showToast('Saved to phone memory', 'info');
                }
                contactModal.close();
                loadSavedContacts();
            } catch (err) {
                saveToPhoneStorage(contactData);
                showToast('Saved to phone internal memory (offline)', 'info');
                contactModal.close();
                loadSavedContacts();
            }
        };

        const userPrefAction = localStorage.getItem('crm_pref_duplicate_action') || 'popup_ask';
        const userPrefMatchByName = localStorage.getItem('crm_pref_match_by_name') !== 'false';

        // If newly scanned card, check for duplicate phone, work phone, email, or full name
        if (!isEditingExisting && userPrefAction !== 'always_separate') {
            try {
                const checkRes = await fetch('/api/contacts/check-duplicate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': token } : {}) },
                    body: JSON.stringify(contactData)
                });
                const checkData = await checkRes.json();
                if (checkData.success && checkData.isDuplicate && checkData.duplicates.length > 0) {
                    const existing = checkData.duplicates[0];

                    // If user preference is explicitly auto_merge:
                    if (userPrefAction === 'auto_merge') {
                        try {
                            const mergeRes = await fetch('/api/contacts/merge', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': token } : {}) },
                                body: JSON.stringify({ existingId: existing.id, contactData })
                            });
                            const mergeData = await mergeRes.json();
                            if (mergeData.success) {
                                saveToPhoneStorage(mergeData.contact);
                                showToast(`Auto-merged with existing record for ${mergeData.contact.name}!`, 'success');
                            }
                        } catch (e) {
                            showToast('Merged into offline contacts', 'info');
                        }
                        contactModal.close();
                        loadSavedContacts();
                        return;
                    }

                    // Default behavior: ALWAYS ASK BEFORE MERGING in the pop up!
                    openDuplicateModal(
                        existing,
                        contactData,
                        async () => {
                            // On Smart Merge
                            try {
                                const mergeRes = await fetch('/api/contacts/merge', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': token } : {}) },
                                    body: JSON.stringify({ existingId: existing.id, contactData })
                                });
                                const mergeData = await mergeRes.json();
                                if (mergeData.success) {
                                    saveToPhoneStorage(mergeData.contact);
                                    showToast(`Merged & updated record for ${mergeData.contact.name}!`, 'success');
                                } else {
                                    showToast('Merged locally in phone memory', 'info');
                                }
                            } catch (e) {
                                showToast('Merged into offline contacts', 'info');
                            }
                            contactModal.close();
                            loadSavedContacts();
                        },
                        async () => {
                            // On Keep Both
                            await saveDirectly();
                        }
                    );
                    return;
                }
            } catch (err) {
                console.warn('Duplicate check warning:', err);
            }
        }

        await saveDirectly();
    });

    // Download vCard Event
    document.getElementById('download-vcard-btn').addEventListener('click', async () => {
        const contactData = {
            name: document.getElementById('field-name').value,
            title: document.getElementById('field-title').value,
            company: document.getElementById('field-company').value,
            phone: document.getElementById('field-phone').value,
            workPhone: document.getElementById('field-workphone').value,
            whatsapp: document.getElementById('field-whatsapp') ? document.getElementById('field-whatsapp').value : '',
            email: document.getElementById('field-email').value,
            website: document.getElementById('field-website').value,
            address: document.getElementById('field-address').value,
            handwrittenNotes: document.getElementById('field-handwritten-notes') ? document.getElementById('field-handwritten-notes').value : '',
            backSideDetails: document.getElementById('field-backside-details') ? document.getElementById('field-backside-details').value : '',
            note: document.getElementById('field-note') ? document.getElementById('field-note').value : '',
            linkedin: document.getElementById('field-linkedin').value,
            twitter: document.getElementById('field-twitter') ? document.getElementById('field-twitter').value : ''
        };

        try {
            const response = await fetch('/api/vcard', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(contactData)
            });

            if (response.ok) {
                const blob = await response.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${(contactData.name || 'contact').replace(/[^a-zA-Z0-9]/g, '_')}.vcf`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.URL.revokeObjectURL(url);
                showToast('vCard downloaded successfully!', 'success');
            } else {
                showToast('Failed to generate vCard', 'error');
            }
        } catch (err) {
            showToast('Error downloading vCard', 'error');
        }
    });

    // Mobile Phone Internal Storage Engine (100% Offline Local Device Storage)
    function saveToPhoneStorage(contact) {
        try {
            if (currentUser && currentUser.id && !contact.userId) {
                contact.userId = currentUser.id;
            }
            let phoneContacts = JSON.parse(localStorage.getItem('phone_local_contacts') || '[]');
            const idx = phoneContacts.findIndex(c => c.id === contact.id);
            if (idx >= 0) {
                phoneContacts[idx] = contact;
            } else {
                phoneContacts.unshift(contact);
            }
            localStorage.setItem('phone_local_contacts', JSON.stringify(phoneContacts));
        } catch (e) {}
    }

    function getPhoneStorageContacts() {
        try {
            let phoneContacts = JSON.parse(localStorage.getItem('phone_local_contacts') || '[]');
            if (currentUser) {
                const role = currentUser.role || 'user';
                if (role === 'user') {
                    return phoneContacts.filter(c => c.userId === currentUser.id || !c.userId);
                }
            }
            return phoneContacts;
        } catch (e) {
            return [];
        }
    }

    // Saved Contacts View State & Bulk Selection Engine
    let currentViewMode = 'grid'; // 'grid', 'list', 'table'
    let selectedContactIds = new Set();

    function updateBulkToolbarState(totalCurrentCount) {
        const count = selectedContactIds.size;
        const countBadge = document.getElementById('selected-count-badge');
        const bulkSelectedNum = document.getElementById('bulk-selected-num');
        const deleteCount = document.getElementById('bulk-delete-count');
        const bulkDeleteBtn = document.getElementById('btn-bulk-delete');
        const selectAllChk = document.getElementById('select-all-contacts');
        const bulkToolbar = document.getElementById('bulk-actions-toolbar');

        if (countBadge) countBadge.innerText = `${count} Selected`;
        if (bulkSelectedNum) bulkSelectedNum.innerText = count;
        if (deleteCount) deleteCount.innerText = count;
        if (bulkDeleteBtn) bulkDeleteBtn.disabled = (count === 0);
        if (selectAllChk) selectAllChk.checked = (count > 0 && count === totalCurrentCount);
        const tableSelectAllHeader = document.getElementById('table-select-all-header');
        if (tableSelectAllHeader) tableSelectAllHeader.checked = (count > 0 && count === totalCurrentCount);

        if (bulkToolbar) {
            if (count > 0) {
                bulkToolbar.style.display = 'flex';
            } else {
                bulkToolbar.style.display = 'none';
            }
        }
    }

    // ----------------------------------------------------
    // ADVANCED OMNI-SEARCH & PARAMETER FILTER ENGINE
    // ----------------------------------------------------
    let currentSearchScope = 'all'; // 'all', 'phone', 'name', 'company', 'title', 'email', 'address', 'notes', 'tags'

    function normalizeDigits(str) {
        return (str || '').replace(/[^0-9]/g, '');
    }

    function matchPhoneQuery(phoneField, query, queryDigits) {
        if (!phoneField) return false;
        const phoneLower = String(phoneField).toLowerCase();
        if (phoneLower.includes(query.toLowerCase())) return true;

        if (queryDigits && queryDigits.length >= 3) {
            const fieldDigits = normalizeDigits(phoneField);
            if (fieldDigits.includes(queryDigits)) return true;

            // Remove country code 91 or leading 0 for flexible local match
            const cleanField = fieldDigits.replace(/^91/, '').replace(/^0/, '');
            const cleanQuery = queryDigits.replace(/^91/, '').replace(/^0/, '');
            if (cleanField.length >= 4 && cleanQuery.length >= 4) {
                if (cleanField.includes(cleanQuery) || cleanQuery.includes(cleanField)) return true;
            }
        }
        return false;
    }

    function contactMatchesQuery(c, query, scope = 'all') {
        if (!query || !query.trim()) return true;

        const q = query.trim().toLowerCase();
        const qDigits = normalizeDigits(q);
        const tokens = q.split(/\s+/).filter(Boolean);

        const checkField = (val) => {
            if (!val) return false;
            const str = String(val).toLowerCase();
            return tokens.every(token => str.includes(token));
        };

        const checkPhoneList = () => {
            const phones = [c.phone, c.workPhone, c.whatsapp, c.mobile, c.fax].filter(Boolean);
            return phones.some(p => matchPhoneQuery(p, q, qDigits));
        };

        switch (scope) {
            case 'phone':
                return checkPhoneList();

            case 'name':
                return checkField(c.name);

            case 'company':
                return checkField(c.company);

            case 'title':
                return checkField(c.title);

            case 'email':
                return checkField(c.email) || checkField(c.secondaryEmail);

            case 'address':
                return checkField(c.address) || checkField(c.city) || checkField(c.state) || checkField(c.pincode);

            case 'notes':
                return checkField(c.note) || checkField(c.notes) || checkField(c.handwrittenNotes) || checkField(c.backSideDetails);

            case 'tags':
                return checkField(c.tag) || checkField(c.stage) || checkField(c.rating);

            case 'all':
            default: {
                // If query has digits (e.g. phone number search), check phone list first
                if (qDigits.length >= 3 && checkPhoneList()) {
                    return true;
                }

                // Check combined text across all contact parameters
                const aggregateText = [
                    c.name,
                    c.company,
                    c.title,
                    c.phone,
                    c.workPhone,
                    c.whatsapp,
                    c.email,
                    c.secondaryEmail,
                    c.website,
                    c.address,
                    c.city,
                    c.state,
                    c.note,
                    c.notes,
                    c.handwrittenNotes,
                    c.backSideDetails,
                    c.tag,
                    c.stage,
                    c.rating,
                    c.linkedin,
                    c.twitter,
                    c.rawText
                ].filter(Boolean).join(' ').toLowerCase();

                const allTokensMatch = tokens.every(token => {
                    const tokenDigits = normalizeDigits(token);
                    if (tokenDigits.length >= 4 && checkPhoneList()) return true;
                    return aggregateText.includes(token);
                });

                return allTokensMatch || checkPhoneList();
            }
        }
    }

    // Saved Contacts Functions (Hierarchical Access Control + Mobile Local Device Storage)
    async function loadSavedContacts(filterQuery = '') {
        const grid = document.getElementById('contacts-grid');
        grid.innerHTML = '<div class="text-muted"><i class="fa-solid fa-spinner fa-spin"></i> Loading saved contacts...</div>';

        let contacts = [];
        let dataObj = null;

        try {
            const token = localStorage.getItem('authToken');
            const userFilterVal = document.getElementById('user-filter') ? document.getElementById('user-filter').value : '';

            let url = '/api/contacts';
            if (userFilterVal) url += `?filterUserId=${encodeURIComponent(userFilterVal)}`;

            const response = await fetch(url, {
                headers: token ? { 'Authorization': token } : {}
            });
            dataObj = await response.json();

            if (dataObj && dataObj.success && dataObj.contacts) {
                contacts = dataObj.contacts;
                // Sync to phone local storage
                contacts.forEach(c => saveToPhoneStorage(c));
            } else {
                contacts = getPhoneStorageContacts();
            }
        } catch (err) {
            // Server offline -> Fallback to Phone Internal Storage!
            contacts = getPhoneStorageContacts();
        }

        if (!contacts || !contacts.length) {
            if (document.getElementById('crm-count-all')) document.getElementById('crm-count-all').innerText = '0';
            if (document.getElementById('crm-count-hot')) document.getElementById('crm-count-hot').innerText = '0';
            if (document.getElementById('crm-count-meetings')) document.getElementById('crm-count-meetings').innerText = '0';
            if (document.getElementById('crm-count-proposals')) document.getElementById('crm-count-proposals').innerText = '0';
            if (document.getElementById('crm-count-closed')) document.getElementById('crm-count-closed').innerText = '0';

            if (document.getElementById('kpi-total-contacts')) document.getElementById('kpi-total-contacts').innerText = '0';
            if (document.getElementById('kpi-hot-ratio')) document.getElementById('kpi-hot-ratio').innerText = '0%';
            if (document.getElementById('kpi-active-deals')) document.getElementById('kpi-active-deals').innerText = '0';
            if (document.getElementById('kpi-win-rate')) document.getElementById('kpi-win-rate').innerText = '0%';

            grid.innerHTML = '<div class="text-muted card col-12 text-center py-4"><i class="fa-solid fa-folder-open" style="font-size:2rem;"></i><p class="mt-2">No saved business card contacts found yet.</p></div>';
            return;
        }

        // Update CRM Stage Counts & Executive Analytics KPIs
        const allContacts = [...contacts];
        const total = allContacts.length || 1;
        const countAll = allContacts.length;
        const countHot = allContacts.filter(c => c.rating === 'Hot' || c.stage === 'Hot').length;
        const countMeetings = allContacts.filter(c => c.stage === 'Meeting Scheduled').length;
        const countProposals = allContacts.filter(c => c.stage === 'Proposal Sent').length;
        const countClosed = allContacts.filter(c => c.stage === 'Closed Won').length;

        const hotRatio = Math.round((countHot / total) * 100);
        const winRate = Math.round((countClosed / total) * 100);
        const activeDeals = countMeetings + countProposals;

        if (document.getElementById('crm-count-all')) document.getElementById('crm-count-all').innerText = countAll;
        if (document.getElementById('crm-count-hot')) document.getElementById('crm-count-hot').innerText = countHot;
        if (document.getElementById('crm-count-meetings')) document.getElementById('crm-count-meetings').innerText = countMeetings;
        if (document.getElementById('crm-count-proposals')) document.getElementById('crm-count-proposals').innerText = countProposals;
        if (document.getElementById('crm-count-closed')) document.getElementById('crm-count-closed').innerText = countClosed;

        if (document.getElementById('kpi-total-contacts')) document.getElementById('kpi-total-contacts').innerText = countAll;
        if (document.getElementById('kpi-hot-ratio')) document.getElementById('kpi-hot-ratio').innerText = `${hotRatio}%`;
        if (document.getElementById('kpi-active-deals')) document.getElementById('kpi-active-deals').innerText = activeDeals;
        if (document.getElementById('kpi-win-rate')) document.getElementById('kpi-win-rate').innerText = `${winRate}%`;

        // 1. Stage filter
        const activeStagePill = document.querySelector('.crm-stage-pill.active');
        if (activeStagePill) {
            const activeStage = activeStagePill.getAttribute('data-stage');
            if (activeStage && activeStage !== 'ALL') {
                if (activeStage === 'Hot') {
                    contacts = contacts.filter(c => c.rating === 'Hot' || c.stage === 'Hot');
                } else {
                    contacts = contacts.filter(c => c.stage === activeStage);
                }
            }
        }

        // 2. Company filter dropdown
        const compFilterVal = document.getElementById('company-filter')?.value;
        if (compFilterVal) {
            contacts = contacts.filter(c => c.company === compFilterVal);
        }

        // 3. Tag filter dropdown
        const tagFilterVal = document.getElementById('tag-filter')?.value;
        if (tagFilterVal) {
            contacts = contacts.filter(c => c.tag === tagFilterVal);
        }

        // 4. Rating filter dropdown
        const ratingFilterVal = document.getElementById('rating-filter')?.value;
        if (ratingFilterVal) {
            contacts = contacts.filter(c => c.rating === ratingFilterVal || (ratingFilterVal === 'Hot' && c.stage === 'Hot'));
        }

        // 5. Omni-Search Query Filter
        const queryToUse = (typeof filterQuery === 'string' && filterQuery.length > 0) ? filterQuery : (document.getElementById('contact-search')?.value || '');
        if (queryToUse) {
            contacts = contacts.filter(c => contactMatchesQuery(c, queryToUse, currentSearchScope));
        }

        // Update match badge
        const matchBadge = document.getElementById('search-match-count-badge');
        if (matchBadge) matchBadge.innerText = `${contacts.length} Found`;

        if (!contacts.length) {
            grid.innerHTML = `
                <div class="text-muted card col-12 text-center py-4">
                    <i class="fa-solid fa-magnifying-glass" style="font-size:2rem; color:var(--accent-color); margin-bottom:10px;"></i>
                    <p class="font-bold text-white mb-1">No contacts matching your search query.</p>
                    <p class="text-xs text-muted mb-3">Try searching with a different parameter, phone number, or scope.</p>
                    <button id="search-empty-reset-btn" class="btn btn-sm btn-secondary mx-auto" type="button">
                        <i class="fa-solid fa-rotate-left"></i> Reset Search & Filters
                    </button>
                </div>
            `;
            const emptyReset = document.getElementById('search-empty-reset-btn');
            if (emptyReset) {
                emptyReset.addEventListener('click', () => {
                    document.getElementById('btn-reset-all-filters')?.click();
                });
            }
            return;
        }

        // Multi-View Switcher Engine (Grid Tiles, Compact List, Data Table)
        if (currentViewMode === 'grid') {
            grid.className = 'contacts-grid';
            grid.innerHTML = contacts.map(c => {
                const initials = (c.name || 'C').split(' ').map(n => n[0]).join('').substr(0,2).toUpperCase();
                const phoneDigits = (c.phone || c.workPhone || '').replace(/[^0-9+]/g, '');
                const stage = c.stage || 'Lead';
                const rating = c.rating || 'Warm';
                const isChecked = selectedContactIds.has(c.id) ? 'checked' : '';

                const waGreeting = encodeURIComponent(`Hi ${c.name || 'there'}, great connecting with you! Saved your business card via EZ Scanner.`);
                const waUrl = phoneDigits ? `https://wa.me/${phoneDigits.replace(/\+/g, '')}?text=${waGreeting}` : '';

                return `
                    <div class="contact-card">
                        <div class="contact-card-header">
                            <div class="contact-header-left">
                                <input type="checkbox" class="contact-checkbox" data-id="${c.id}" ${isChecked}>
                                <div class="contact-avatar">${initials}</div>
                                <div class="contact-info">
                                    <h3>
                                        ${escapeHtml(c.name || 'Unnamed Contact')}
                                        ${c.tag ? `<span class="badge badge-accent ms-1">${escapeHtml(c.tag)}</span>` : ''}
                                    </h3>
                                    <div class="contact-subline">
                                        ${c.title ? `<span class="contact-title">${escapeHtml(c.title)}</span>` : ''}
                                        ${c.title && c.company ? `<span class="subline-dot">•</span>` : ''}
                                        ${c.company ? `<span class="contact-company">${escapeHtml(c.company)}</span>` : ''}
                                    </div>
                                </div>
                            </div>
                            <div class="contact-card-actions">
                                <select class="inline-stage-select" data-id="${c.id}" title="Pipeline Stage">
                                    <option value="Lead" ${stage==='Lead'?'selected':''}>📥 Lead</option>
                                    <option value="Hot" ${stage==='Hot'||rating==='Hot'?'selected':''}>🔥 Hot</option>
                                    <option value="Contacted" ${stage==='Contacted'?'selected':''}>📞 Contacted</option>
                                    <option value="Meeting Scheduled" ${stage==='Meeting Scheduled'?'selected':''}>🤝 Meeting</option>
                                    <option value="Proposal Sent" ${stage==='Proposal Sent'?'selected':''}>📜 Proposal</option>
                                    <option value="Closed Won" ${stage==='Closed Won'?'selected':''}>🏆 Closed</option>
                                </select>
                                <button class="btn btn-secondary btn-icon edit-contact" data-id="${c.id}" title="Edit Contact">
                                    <i class="fa-solid fa-pen-to-square text-accent"></i>
                                </button>
                                <button class="btn btn-secondary btn-icon download-single-vcard" data-id="${c.id}" title="Download vCard">
                                    <i class="fa-solid fa-address-card"></i>
                                </button>
                                <button class="btn btn-secondary btn-icon delete-contact" data-id="${c.id}" title="Delete Contact">
                                    <i class="fa-solid fa-trash text-danger"></i>
                                </button>
                            </div>
                        </div>

                        <div class="contact-meta-row">
                            ${c.phone ? `<a href="tel:${phoneDigits}" class="meta-pill"><i class="fa-solid fa-phone"></i> <span>${escapeHtml(c.phone)}</span></a>` : ''}
                            ${c.email ? `<a href="mailto:${escapeHtml(c.email)}" class="meta-pill"><i class="fa-solid fa-envelope"></i> <span>${escapeHtml(c.email)}</span></a>` : ''}
                            ${c.address ? `<div class="meta-pill meta-address" title="${escapeHtml(c.address)}"><i class="fa-solid fa-location-dot"></i> <span>${escapeHtml(c.address)}</span></div>` : ''}
                            ${c.nextFollowUp ? `<div class="meta-pill text-warning"><i class="fa-solid fa-bell"></i> <span>${escapeHtml(c.nextFollowUp)}</span></div>` : ''}
                        </div>

                        <!-- 1-TAP INTERACTIVE QUICK ACTIONS -->
                        <div class="action-buttons-row">
                            ${phoneDigits ? `<a href="tel:${phoneDigits}" class="btn-action btn-action-phone" title="Call ${phoneDigits}"><i class="fa-solid fa-phone"></i> Call</a>` : ''}
                            ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener" class="btn-action action-pill-whatsapp" title="WhatsApp Chat"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>` : ''}
                            ${c.email ? `<a href="mailto:${escapeHtml(c.email)}" class="btn-action btn-action-email" title="Send Email"><i class="fa-solid fa-envelope"></i> Email</a>` : ''}
                            ${c.address ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}" target="_blank" rel="noopener" class="btn-action btn-action-maps" title="Google Maps"><i class="fa-solid fa-map-location-dot"></i> Maps</a>` : ''}
                        </div>
                    </div>
                `;
            }).join('');
        } else if (currentViewMode === 'list') {
            grid.className = 'contacts-list-view';
            grid.innerHTML = `
                <div class="contacts-list-container">
                    ${contacts.map(c => {
                        const initials = (c.name || 'C').split(' ').map(n => n[0]).join('').substr(0,2).toUpperCase();
                        const phoneDigits = (c.phone || c.workPhone || '').replace(/[^0-9+]/g, '');
                        const stage = c.stage || 'Lead';
                        const isChecked = selectedContactIds.has(c.id) ? 'checked' : '';
                        const waGreeting = encodeURIComponent(`Hi ${c.name || 'there'}, great connecting with you! Saved your business card via EZ Scanner.`);
                        const waUrl = phoneDigits ? `https://wa.me/${phoneDigits.replace(/\+/g, '')}?text=${waGreeting}` : '';

                        return `
                            <div class="contact-list-item">
                                <div class="contact-list-left">
                                    <input type="checkbox" class="contact-checkbox" data-id="${c.id}" ${isChecked}>
                                    <div class="contact-avatar" style="width:34px; height:34px; font-size:0.8rem;">${initials}</div>
                                    <div class="contact-list-info">
                                        <h4>${escapeHtml(c.name || 'Unnamed Contact')} ${c.company ? `<span class="text-muted font-normal text-xs">(${escapeHtml(c.company)})</span>` : ''}</h4>
                                        <p>${escapeHtml(c.title || 'Lead')} • ${c.phone || c.email || 'No Phone/Email'}</p>
                                    </div>
                                </div>
                                <div class="contact-list-actions">
                                    <select class="inline-stage-select text-xs" data-id="${c.id}">
                                        <option value="Lead" ${stage==='Lead'?'selected':''}>📥 Lead</option>
                                        <option value="Hot" ${stage==='Hot'?'selected':''}>🔥 Hot</option>
                                        <option value="Meeting Scheduled" ${stage==='Meeting Scheduled'?'selected':''}>🤝 Meeting</option>
                                        <option value="Proposal Sent" ${stage==='Proposal Sent'?'selected':''}>📜 Proposal</option>
                                        <option value="Closed Won" ${stage==='Closed Won'?'selected':''}>🏆 Closed</option>
                                    </select>
                                    ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-secondary btn-icon action-pill-whatsapp" title="WhatsApp Chat"><i class="fa-brands fa-whatsapp"></i></a>` : ''}
                                    <button class="btn btn-secondary btn-icon edit-contact" data-id="${c.id}" title="Edit Contact"><i class="fa-solid fa-pen-to-square text-accent"></i></button>
                                    <button class="btn btn-secondary btn-icon download-single-vcard" data-id="${c.id}" title="vCard"><i class="fa-solid fa-address-card"></i></button>
                                    <button class="btn btn-secondary btn-icon delete-contact" data-id="${c.id}" title="Delete"><i class="fa-solid fa-trash text-danger"></i></button>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        } else if (currentViewMode === 'table') {
            grid.className = 'contacts-table-view';
            grid.innerHTML = `
                <div class="contacts-table-container">
                    <table class="crm-data-table">
                        <thead>
                            <tr>
                                <th style="width:36px;"><input type="checkbox" id="table-select-all-header" class="custom-checkbox"></th>
                                <th>Name & Title</th>
                                <th>Company</th>
                                <th>Stage</th>
                                <th>Phone</th>
                                <th>Email</th>
                                <th>Address / City</th>
                                <th style="text-align:right;">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${contacts.map(c => {
                                const stage = c.stage || 'Lead';
                                const isChecked = selectedContactIds.has(c.id) ? 'checked' : '';
                                const phoneDigits = (c.phone || c.workPhone || '').replace(/[^0-9+]/g, '');
                                const waGreeting = encodeURIComponent(`Hi ${c.name || 'there'}, great connecting with you! Saved your business card via EZ Scanner.`);
                                const waUrl = phoneDigits ? `https://wa.me/${phoneDigits.replace(/\+/g, '')}?text=${waGreeting}` : '';

                                return `
                                    <tr>
                                        <td><input type="checkbox" class="contact-checkbox" data-id="${c.id}" ${isChecked}></td>
                                        <td>
                                            <strong>${escapeHtml(c.name || 'Unnamed Contact')}</strong>
                                            ${c.title ? `<div class="text-xs text-muted">${escapeHtml(c.title)}</div>` : ''}
                                        </td>
                                        <td>${escapeHtml(c.company || '—')}</td>
                                        <td>
                                            <select class="inline-stage-select text-xs" data-id="${c.id}">
                                                <option value="Lead" ${stage==='Lead'?'selected':''}>📥 Lead</option>
                                                <option value="Hot" ${stage==='Hot'?'selected':''}>🔥 Hot</option>
                                                <option value="Meeting Scheduled" ${stage==='Meeting Scheduled'?'selected':''}>🤝 Meeting</option>
                                                <option value="Proposal Sent" ${stage==='Proposal Sent'?'selected':''}>📜 Proposal</option>
                                                <option value="Closed Won" ${stage==='Closed Won'?'selected':''}>🏆 Closed</option>
                                            </select>
                                        </td>
                                        <td>${c.phone ? `<a href="tel:${escapeHtml(c.phone)}" style="color:var(--text-color);">${escapeHtml(c.phone)}</a>` : '—'}</td>
                                        <td>${c.email ? `<a href="mailto:${escapeHtml(c.email)}" style="color:var(--accent-color);">${escapeHtml(c.email)}</a>` : '—'}</td>
                                        <td>${escapeHtml(c.address || '—')}</td>
                                        <td style="text-align:right;">
                                            <div class="d-inline-flex gap-1">
                                                ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-secondary btn-icon btn-sm action-pill-whatsapp" title="WhatsApp Chat"><i class="fa-brands fa-whatsapp"></i></a>` : ''}
                                                <button class="btn btn-secondary btn-icon btn-sm edit-contact" data-id="${c.id}" title="Edit"><i class="fa-solid fa-pen-to-square text-accent"></i></button>
                                                <button class="btn btn-secondary btn-icon btn-sm download-single-vcard" data-id="${c.id}" title="vCard"><i class="fa-solid fa-address-card"></i></button>
                                                <button class="btn btn-secondary btn-icon btn-sm delete-contact" data-id="${c.id}" title="Delete"><i class="fa-solid fa-trash text-danger"></i></button>
                                            </div>
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `;
        }

        // Attach Checkbox Change Listeners
        document.querySelectorAll('.contact-checkbox').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const id = chk.getAttribute('data-id');
                if (chk.checked) {
                    selectedContactIds.add(id);
                } else {
                    selectedContactIds.delete(id);
                }
                updateBulkToolbarState(contacts.length);
            });
        });

        // Table View Header Select All
        const tableSelectAll = document.getElementById('table-select-all-header');
        if (tableSelectAll) {
            tableSelectAll.addEventListener('change', () => {
                const checkboxes = document.querySelectorAll('.contact-checkbox');
                checkboxes.forEach(chk => {
                    chk.checked = tableSelectAll.checked;
                    const id = chk.getAttribute('data-id');
                    if (tableSelectAll.checked) {
                        selectedContactIds.add(id);
                    } else {
                        selectedContactIds.delete(id);
                    }
                });
                updateBulkToolbarState(contacts.length);
            });
        }

        // Attach Inline Quick Stage Converter Handler
        document.querySelectorAll('.inline-stage-select').forEach(sel => {
            sel.addEventListener('change', async (e) => {
                e.stopPropagation();
                const id = sel.getAttribute('data-id');
                const newStage = sel.value;
                const target = allContacts.find(c => c.id === id);
                if (target) {
                    target.stage = newStage;
                    if (newStage === 'Hot') target.rating = 'Hot';
                    saveToPhoneStorage(target);
                    const token = localStorage.getItem('authToken');
                    try {
                        await fetch('/api/contacts', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': token } : {}) },
                            body: JSON.stringify(target)
                        });
                    } catch (err) {}
                    showToast(`Updated ${target.name || 'Lead'} stage to ${newStage}!`, 'success');
                    loadSavedContacts();
                }
            });
        });

        // Update KPI Analytics Dashboard Widgets
        const totalContactsEl = document.getElementById('kpi-total-contacts');
        const totalCompaniesEl = document.getElementById('kpi-total-companies');
        if (totalContactsEl) totalContactsEl.innerText = contacts.length;
        if (totalCompaniesEl) {
            const uniqueComps = new Set(contacts.map(c => c.company).filter(Boolean)).size;
            totalCompaniesEl.innerText = uniqueComps;
        }

        // Populate Company Filter Dropdown
        const compSelect = document.getElementById('company-filter');
        if (compSelect && compSelect.options.length <= 1) {
            const comps = Array.from(new Set(contacts.map(c => c.company).filter(Boolean))).sort();
            comps.forEach(comp => {
                const opt = document.createElement('option');
                opt.value = comp;
                opt.innerText = comp;
                compSelect.appendChild(opt);
            });
        }

        document.querySelectorAll('.edit-contact').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-id');
                const target = contacts.find(c => c.id === id);
                if (target) openContactModal(target, null);
            });
        });

        document.querySelectorAll('.contact-card').forEach(card => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('a') || e.target.closest('button')) return;
                const editBtn = card.querySelector('.edit-contact');
                if (editBtn) {
                    const id = editBtn.getAttribute('data-id');
                    const target = contacts.find(c => c.id === id);
                    if (target) openContactModal(target, null);
                }
            });
        });

        document.querySelectorAll('.download-single-vcard').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-id');
                const target = contacts.find(c => c.id === id);
                if (target) downloadVCardForContact(target);
            });
        });

        document.querySelectorAll('.delete-contact').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.getAttribute('data-id');
                if (confirm('Are you sure you want to delete this contact?')) {
                    const token = localStorage.getItem('authToken');
                    try {
                        await fetch(`/api/contacts/${id}`, {
                            method: 'DELETE',
                            headers: token ? { 'Authorization': token } : {}
                        });
                    } catch (e) {}
                    // Delete from phone local storage too
                    let phoneContacts = getPhoneStorageContacts().filter(c => c.id !== id);
                    localStorage.setItem('phone_local_contacts', JSON.stringify(phoneContacts));

                    showToast('Contact deleted', 'info');
                    loadSavedContacts(document.getElementById('contact-search').value);
                }
            });
        });
    }

    // Search & Multi-View Filters
    const searchInput = document.getElementById('contact-search');
    const searchBtn = document.getElementById('btn-execute-search');
    const clearSearchBtn = document.getElementById('btn-clear-search');
    const toggleParamsBtn = document.getElementById('btn-toggle-search-params');
    const paramsDrawer = document.getElementById('search-parameters-drawer');
    const tagFilterSelect = document.getElementById('tag-filter');
    const ratingFilterSelect = document.getElementById('rating-filter');
    const resetAllFiltersBtn = document.getElementById('btn-reset-all-filters');
    const paramBtnLabel = document.getElementById('param-btn-label');

    function updateClearButtonState() {
        if (clearSearchBtn) {
            clearSearchBtn.style.display = searchInput && searchInput.value.trim() ? 'flex' : 'none';
        }
    }

    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            updateClearButtonState();
            loadSavedContacts(e.target.value);
        });

        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                loadSavedContacts(searchInput.value);
            }
        });
    }

    if (searchBtn) {
        searchBtn.addEventListener('click', () => {
            loadSavedContacts(searchInput ? searchInput.value : '');
        });
    }

    if (clearSearchBtn) {
        clearSearchBtn.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            updateClearButtonState();
            loadSavedContacts('');
            if (searchInput) searchInput.focus();
        });
    }

    if (toggleParamsBtn && paramsDrawer) {
        toggleParamsBtn.addEventListener('click', () => {
            const isHidden = paramsDrawer.style.display === 'none';
            paramsDrawer.style.display = isHidden ? 'flex' : 'none';
            if (isHidden) {
                toggleParamsBtn.classList.add('active');
            } else {
                toggleParamsBtn.classList.remove('active');
            }
        });
    }

    // Parameter Scope Pills (All, Phone, Name, Company, Title, Email, Address, Notes, Tags)
    document.querySelectorAll('.param-scope-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            document.querySelectorAll('.param-scope-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            currentSearchScope = pill.getAttribute('data-scope') || 'all';

            const scopeLabels = {
                all: 'All',
                phone: 'Phone',
                name: 'Name',
                company: 'Company',
                title: 'Title',
                email: 'Email',
                address: 'Address',
                notes: 'Notes',
                tags: 'Tags'
            };
            if (paramBtnLabel) paramBtnLabel.innerText = scopeLabels[currentSearchScope] || 'All';

            loadSavedContacts(searchInput ? searchInput.value : '');
        });
    });

    if (tagFilterSelect) {
        tagFilterSelect.addEventListener('change', () => {
            loadSavedContacts(searchInput ? searchInput.value : '');
        });
    }

    if (ratingFilterSelect) {
        ratingFilterSelect.addEventListener('change', () => {
            loadSavedContacts(searchInput ? searchInput.value : '');
        });
    }

    if (resetAllFiltersBtn) {
        resetAllFiltersBtn.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            updateClearButtonState();
            currentSearchScope = 'all';
            document.querySelectorAll('.param-scope-pill').forEach(p => {
                if (p.getAttribute('data-scope') === 'all') p.classList.add('active');
                else p.classList.remove('active');
            });
            if (paramBtnLabel) paramBtnLabel.innerText = 'All';
            if (tagFilterSelect) tagFilterSelect.value = '';
            if (ratingFilterSelect) ratingFilterSelect.value = '';
            const compSelect = document.getElementById('company-filter');
            if (compSelect) compSelect.value = '';

            // Reset stage active pill to ALL
            document.querySelectorAll('.crm-stage-pill').forEach(p => {
                if (p.getAttribute('data-stage') === 'ALL') p.classList.add('active');
                else p.classList.remove('active');
            });

            loadSavedContacts('');
            showToast('Search & filters reset', 'info');
        });
    }

    // View Mode Switcher Listeners (Grid Tiles, Compact List, Data Table)
    const btnGrid = document.getElementById('view-mode-grid');
    const btnList = document.getElementById('view-mode-list');
    const btnTable = document.getElementById('view-mode-table');

    if (btnGrid) {
        btnGrid.addEventListener('click', () => {
            currentViewMode = 'grid';
            btnGrid.classList.add('active');
            if (btnList) btnList.classList.remove('active');
            if (btnTable) btnTable.classList.remove('active');
            loadSavedContacts();
        });
    }

    if (btnList) {
        btnList.addEventListener('click', () => {
            currentViewMode = 'list';
            btnList.classList.add('active');
            if (btnGrid) btnGrid.classList.remove('active');
            if (btnTable) btnTable.classList.remove('active');
            loadSavedContacts();
        });
    }

    if (btnTable) {
        btnTable.addEventListener('click', () => {
            currentViewMode = 'table';
            btnTable.classList.add('active');
            if (btnGrid) btnGrid.classList.remove('active');
            if (btnList) btnList.classList.remove('active');
            loadSavedContacts();
        });
    }

    // Select All / Deselect All Handler
    const selectAllBtn = document.getElementById('select-all-contacts');
    if (selectAllBtn) {
        selectAllBtn.addEventListener('change', () => {
            const checkboxes = document.querySelectorAll('.contact-checkbox');
            checkboxes.forEach(chk => {
                chk.checked = selectAllBtn.checked;
                const id = chk.getAttribute('data-id');
                if (selectAllBtn.checked) {
                    selectedContactIds.add(id);
                } else {
                    selectedContactIds.delete(id);
                }
            });
            updateBulkToolbarState(checkboxes.length);
        });
    }

    // Bulk Delete Handler
    const bulkDeleteBtn = document.getElementById('btn-bulk-delete');
    if (bulkDeleteBtn) {
        bulkDeleteBtn.addEventListener('click', async () => {
            const count = selectedContactIds.size;
            if (count === 0) return;
            if (!confirm(`Are you sure you want to delete ${count} selected contacts?`)) return;

            const token = localStorage.getItem('authToken');
            let deleted = 0;
            for (const id of Array.from(selectedContactIds)) {
                try {
                    await fetch(`/api/contacts/${id}`, {
                        method: 'DELETE',
                        headers: token ? { 'Authorization': token } : {}
                    });
                    deleted++;
                } catch (e) {}
            }

            // Remove from phone local storage
            let phoneContacts = getPhoneStorageContacts().filter(c => !selectedContactIds.has(c.id));
            localStorage.setItem('phone_local_contacts', JSON.stringify(phoneContacts));

            selectedContactIds.clear();
            showToast(`Successfully deleted ${deleted} selected contacts!`, 'info');
            loadSavedContacts();
        });
    }

    // Bulk Move Stage Handler
    const bulkStageSelect = document.getElementById('bulk-stage-select');
    if (bulkStageSelect) {
        bulkStageSelect.addEventListener('change', async () => {
            const newStage = bulkStageSelect.value;
            if (!newStage || selectedContactIds.size === 0) return;

            const token = localStorage.getItem('authToken');
            let updated = 0;
            let phoneContacts = getPhoneStorageContacts();

            for (const id of Array.from(selectedContactIds)) {
                const target = phoneContacts.find(c => c.id === id);
                if (target) {
                    target.stage = newStage;
                    if (newStage === 'Hot') target.rating = 'Hot';
                    try {
                        await fetch('/api/contacts', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': token } : {}) },
                            body: JSON.stringify(target)
                        });
                        updated++;
                    } catch (e) {}
                }
            }

            localStorage.setItem('phone_local_contacts', JSON.stringify(phoneContacts));
            showToast(`Moved ${updated} contacts to stage: ${newStage}!`, 'success');
            bulkStageSelect.value = '';
            loadSavedContacts();
        });
    }

    // Company Filter Listener
    const compFilterEl = document.getElementById('company-filter');
    if (compFilterEl) {
        compFilterEl.addEventListener('change', () => {
            loadSavedContacts(document.getElementById('contact-search')?.value || '');
        });
    }

    // Bulk Export vCard Handler
    const bulkExportVcardBtn = document.getElementById('bulk-export-vcard-btn');
    if (bulkExportVcardBtn) {
        bulkExportVcardBtn.addEventListener('click', async () => {
            if (selectedContactIds.size === 0) {
                showToast('Please select at least 1 contact to export', 'info');
                return;
            }
            const phoneContacts = getPhoneStorageContacts();
            const selected = phoneContacts.filter(c => selectedContactIds.has(c.id));
            if (selected.length === 0) return;

            showToast(`Exporting ${selected.length} vCard(s)...`, 'info');
            for (const contact of selected) {
                await downloadVCardForContact(contact);
            }
            showToast(`Exported ${selected.length} contact(s) to vCard!`, 'success');
        });
    }

    // ----------------------------------------------------
    // USER AUTHENTICATION & ADMIN CONTROL PANEL CONTROLLERS
    // ----------------------------------------------------
    let currentUser = null;

    async function checkUserSession() {
        // Check for URL query param auto-login (e.g. ?role=superadmin, ?role=admin, ?role=user)
        try {
            const urlParams = new URLSearchParams(window.location.search);
            const autoRole = (urlParams.get('login') || urlParams.get('role') || urlParams.get('as') || '').toLowerCase();
            if (autoRole) {
                let email = '', pass = '', org = '';
                if (autoRole === 'superadmin' || autoRole === 'super') {
                    email = 'superadmin'; pass = 'superadmin123'; org = 'GLOBAL';
                } else if (autoRole === 'admin') {
                    email = 'admin'; pass = 'admin@123'; org = 'EZCARDS';
                } else if (autoRole === 'user' || autoRole === 'testuser' || autoRole === 'test') {
                    email = 'test user'; pass = '123456'; org = 'EZCARDS';
                }
                if (email && pass) {
                    const res = await fetch('/api/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ email, password: pass, orgCode: org })
                    });
                    const data = await res.json();
                    if (data.success && data.token) {
                        localStorage.setItem('authToken', data.token);
                        currentUser = data.user;
                        updateAuthUI(data.user);
                        showToast(`Logged in as ${data.user.name} (${data.user.role.toUpperCase()})`, 'success');
                        loadSavedContacts();
                        const cleanUrl = window.location.pathname;
                        window.history.replaceState({}, document.title, cleanUrl);
                        return;
                    }
                }
            }
        } catch (autoErr) {
            console.warn('Auto-login check error:', autoErr);
        }

        const token = localStorage.getItem('authToken');
        if (!token) return updateAuthUI(null);

        try {
            const res = await fetch('/api/auth/me', {
                headers: { 'Authorization': token }
            });
            const data = await res.json();
            if (data.success && data.user) {
                currentUser = data.user;
                updateAuthUI(data.user);
            } else {
                localStorage.removeItem('authToken');
                updateAuthUI(null);
            }
        } catch (e) {
            updateAuthUI(null);
        }
    }

    function updateAuthUI(user) {
        const authBtnText = document.getElementById('user-auth-btn-text');
        const drawerAuthBtnText = document.getElementById('drawer-user-auth-btn-text');
        const navAuthLabel = document.getElementById('nav-auth-label');
        const mobileDockText = document.getElementById('mobile-dock-login-text');
        const drawerUserName = document.getElementById('drawer-user-name');
        const drawerUserRole = document.getElementById('drawer-user-role');
        const adminBtn = document.getElementById('admin-panel-btn');
        const navAdminTabBtn = document.getElementById('nav-admin-tab-btn');
        const kpiUsersCard = document.getElementById('kpi-users-card');
        const userFilter = document.getElementById('user-filter');

        if (user) {
            const shortName = `${user.name.split(' ')[0]} (${user.role.toUpperCase()})`;
            if (authBtnText) authBtnText.innerText = shortName;
            if (drawerAuthBtnText) drawerAuthBtnText.innerText = 'Sign Out';
            if (navAuthLabel) navAuthLabel.innerText = shortName;
            if (mobileDockText) mobileDockText.innerText = user.name.split(' ')[0];
            if (drawerUserName) drawerUserName.innerText = user.name;
            if (drawerUserRole) drawerUserRole.innerText = `${user.role.toUpperCase()} • ${user.orgCode || 'GLOBAL'}`;

            if (['admin', 'superadmin'].includes(user.role)) {
                if (adminBtn) adminBtn.style.display = 'inline-flex';
                if (navAdminTabBtn) navAdminTabBtn.style.display = 'inline-flex';
                if (kpiUsersCard) kpiUsersCard.style.display = 'flex';
                if (userFilter) userFilter.style.display = 'inline-block';
                populateUserFilterDropdown();
                loadAdminSystemStats();
            } else {
                if (adminBtn) adminBtn.style.display = 'none';
                if (navAdminTabBtn) navAdminTabBtn.style.display = 'none';
                if (kpiUsersCard) kpiUsersCard.style.display = 'none';
                if (userFilter) userFilter.style.display = 'none';
            }
        } else {
            if (authBtnText) authBtnText.innerText = 'Sign In';
            if (drawerAuthBtnText) drawerAuthBtnText.innerText = 'Sign In';
            if (navAuthLabel) navAuthLabel.innerText = 'Sign In';
            if (mobileDockText) mobileDockText.innerText = 'Sign In';
            if (drawerUserName) drawerUserName.innerText = 'Guest User';
            if (drawerUserRole) drawerUserRole.innerText = 'Offline Storage';

            if (adminBtn) adminBtn.style.display = 'none';
            if (navAdminTabBtn) navAdminTabBtn.style.display = 'none';
            if (kpiUsersCard) kpiUsersCard.style.display = 'none';
            if (userFilter) userFilter.style.display = 'none';
        }
    }

    async function populateUserFilterDropdown() {
        const userFilter = document.getElementById('user-filter');
        if (!userFilter) return;

        const token = localStorage.getItem('authToken');
        try {
            const res = await fetch('/api/admin/users', {
                headers: { 'Authorization': token }
            });
            const data = await res.json();
            if (data.success && data.users) {
                userFilter.innerHTML = '<option value="">All Assigned Users</option>' + data.users.map(u => `
                    <option value="${u.id}">${escapeHtml(u.name)} (${u.role})</option>
                `).join('');

                userFilter.onchange = () => {
                    loadSavedContacts(document.getElementById('contact-search').value);
                };
            }
        } catch (e) {}
    }

    // Auth Modal Triggers
    const authModal = document.getElementById('auth-modal');
    const userAuthBtn = document.getElementById('user-auth-btn');
    const drawerUserAuthBtn = document.getElementById('drawer-user-auth-btn');
    const navAuthTabBtn = document.getElementById('nav-auth-tab-btn');
    const mobileDockLoginBtn = document.getElementById('mobile-dock-login-btn');
    const authModalCloseBtn = document.getElementById('auth-modal-close-btn');
    const tabLoginBtn = document.getElementById('tab-login-btn');
    const tabRegisterBtn = document.getElementById('tab-register-btn');
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');

    function triggerAuthModalOrSignout() {
        if (currentUser) {
            if (confirm(`Logged in as ${currentUser.name} (${currentUser.email}) [Role: ${currentUser.role}]. Do you want to Sign Out?`)) {
                const token = localStorage.getItem('authToken');
                fetch('/api/auth/logout', { method: 'POST', body: JSON.stringify({ token }) });
                localStorage.removeItem('authToken');
                currentUser = null;
                updateAuthUI(null);
                showToast('Signed out successfully', 'info');
                loadSavedContacts();
            }
        } else {
            authModal.showModal();
        }
    }

    if (userAuthBtn) userAuthBtn.addEventListener('click', triggerAuthModalOrSignout);
    if (drawerUserAuthBtn) drawerUserAuthBtn.addEventListener('click', triggerAuthModalOrSignout);
    if (navAuthTabBtn) navAuthTabBtn.addEventListener('click', triggerAuthModalOrSignout);
    if (mobileDockLoginBtn) mobileDockLoginBtn.addEventListener('click', triggerAuthModalOrSignout);

    if (authModalCloseBtn) authModalCloseBtn.onclick = () => authModal.close();

    tabLoginBtn.onclick = () => {
        tabLoginBtn.className = 'btn btn-primary flex-1';
        tabRegisterBtn.className = 'btn btn-secondary flex-1';
        loginForm.style.display = 'block';
        registerForm.style.display = 'none';
    };

    tabRegisterBtn.onclick = () => {
        tabLoginBtn.className = 'btn btn-secondary flex-1';
        tabRegisterBtn.className = 'btn btn-primary flex-1';
        loginForm.style.display = 'none';
        registerForm.style.display = 'block';
    };

    // Quick 1-Tap Login Buttons
    document.querySelectorAll('.quick-login-btn').forEach(btn => {
        btn.onclick = () => {
            const email = btn.getAttribute('data-email');
            const pass = btn.getAttribute('data-pass');
            const org = btn.getAttribute('data-org') || '';
            const orgInput = document.getElementById('login-org-code');
            if (orgInput) orgInput.value = org === 'GLOBAL' ? '' : org;
            document.getElementById('login-email').value = email;
            document.getElementById('login-password').value = pass;
            if (typeof loginForm.requestSubmit === 'function') {
                loginForm.requestSubmit();
            } else {
                loginForm.dispatchEvent(new Event('submit', { cancelable: true }));
            }
        };
    });

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;
        const orgInput = document.getElementById('login-org-code');
        const orgCode = orgInput ? orgInput.value.trim() : '';

        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password, orgCode })
            });
            const data = await res.json();
            if (data.success) {
                localStorage.setItem('authToken', data.token);
                currentUser = data.user;
                updateAuthUI(data.user);
                authModal.close();
                showToast(`Welcome back, ${data.user.name}! (${data.user.role.toUpperCase()} • ${data.user.orgCode || 'GLOBAL'})`, 'success');
                loadSavedContacts();
            } else {
                showToast(data.error || 'Login failed', 'error');
            }
        } catch (err) {
            showToast('Error logging in', 'error');
        }
    });

    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('reg-name').value;
        const email = document.getElementById('reg-email').value;
        const mobileInput = document.getElementById('reg-mobile');
        const mobile = mobileInput ? mobileInput.value : '';
        const password = document.getElementById('reg-password').value;

        try {
            const res = await fetch('/api/auth/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, email, mobile, password })
            });
            const data = await res.json();
            if (data.success) {
                localStorage.setItem('authToken', data.token);
                currentUser = data.user;
                updateAuthUI(data.user);
                authModal.close();
                showToast(`Account created! Welcome ${data.user.name}`, 'success');
                loadSavedContacts();
            } else {
                showToast(data.error || 'Registration failed', 'error');
            }
        } catch (err) {
            showToast('Error creating account', 'error');
        }
    });

    // Admin Panel Modal Trigger & Controllers
    const adminModal = document.getElementById('admin-modal');
    const adminBtn = document.getElementById('admin-panel-btn');
    const navAdminTabBtn = document.getElementById('nav-admin-tab-btn');
    const adminModalCloseBtn = document.getElementById('admin-modal-close-btn');

    const openAdminModal = async () => {
        if (!currentUser || !['admin', 'superadmin'].includes(currentUser.role)) {
            showToast('Admin or SuperAdmin privileges required', 'error');
            authModal.showModal();
            return;
        }
        await loadAdminUsersList();
        adminModal.showModal();
    };

    if (adminBtn) adminBtn.addEventListener('click', openAdminModal);
    if (navAdminTabBtn) navAdminTabBtn.addEventListener('click', openAdminModal);

    if (adminModalCloseBtn) adminModalCloseBtn.onclick = () => adminModal.close();

    // Create User / Admin Form in Admin Panel
    const adminCreateUserForm = document.getElementById('admin-create-user-form');
    if (adminCreateUserForm) {
        adminCreateUserForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const token = localStorage.getItem('authToken');
            const name = document.getElementById('admin-new-name').value;
            const email = document.getElementById('admin-new-email').value;
            const mobileInput = document.getElementById('admin-new-mobile');
            const mobile = mobileInput ? mobileInput.value : '';
            const password = document.getElementById('admin-new-pass').value;
            const role = document.getElementById('admin-new-role').value;

            try {
                const res = await fetch('/api/admin/users/create', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': token },
                    body: JSON.stringify({ name, email, mobile, password, role })
                });
                const data = await res.json();
                if (data.success) {
                    showToast(`Created account for ${data.user.name} (${data.user.role})`, 'success');
                    adminCreateUserForm.reset();
                    loadAdminUsersList();
                } else {
                    showToast(data.error || 'Failed to create user', 'error');
                }
            } catch (err) {
                showToast('Error creating user account', 'error');
            }
        });
    }

    async function loadAdminUsersList() {
        const token = localStorage.getItem('authToken');
        const tbody = document.getElementById('admin-users-list');
        const superadminTools = document.getElementById('superadmin-data-tools');
        if (!tbody) return;

        try {
            const res = await fetch('/api/admin/users', {
                headers: { 'Authorization': token }
            });
            const data = await res.json();
            if (data.success && data.users) {
                const allUsersList = data.allUsers || data.users;
                const adminsList = allUsersList.filter(u => ['admin', 'superadmin'].includes(u.role));

                if (currentUser && currentUser.role === 'superadmin') {
                    if (superadminTools) superadminTools.style.display = 'block';

                    // Populate Merge & Purge Dropdowns
                    const mergeSrc = document.getElementById('merge-source-user');
                    const mergeDst = document.getElementById('merge-target-user');
                    const purgeSel = document.getElementById('purge-user-select');

                    const userOptionsHTML = allUsersList.map(u => `<option value="${u.id}">${escapeHtml(u.name)} (${u.email}) [${u.role}]</option>`).join('');
                    if (mergeSrc) mergeSrc.innerHTML = userOptionsHTML;
                    if (mergeDst) mergeDst.innerHTML = userOptionsHTML;
                    if (purgeSel) purgeSel.innerHTML = userOptionsHTML;
                } else {
                    if (superadminTools) superadminTools.style.display = 'none';
                }

                tbody.innerHTML = data.users.map(u => {
                    const isSuper = currentUser && currentUser.role === 'superadmin';
                    const adminOptions = adminsList.map(a => `<option value="${a.id}" ${u.adminId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');

                    return `
                        <tr>
                            <td><strong>${escapeHtml(u.name)}</strong></td>
                            <td>
                                <div>${escapeHtml(u.email)}</div>
                                ${u.mobile ? `<div class="text-xs text-muted">📞 ${escapeHtml(u.mobile)}</div>` : ''}
                            </td>
                            <td>
                                ${isSuper && u.id !== 'usr_superadmin' ? `
                                    <select class="form-control form-control-sm user-role-select" data-id="${u.id}">
                                        <option value="user" ${u.role === 'user' ? 'selected' : ''}>User</option>
                                        <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
                                        <option value="superadmin" ${u.role === 'superadmin' ? 'selected' : ''}>SuperAdmin</option>
                                    </select>
                                ` : `<span class="badge ${u.role === 'superadmin' ? 'badge-accent' : (u.role === 'admin' ? 'badge-primary' : '')}">${u.role}</span>`}
                            </td>
                            <td>
                                ${isSuper && u.role === 'user' ? `
                                    <select class="form-control form-control-sm user-admin-select" data-id="${u.id}">
                                        ${adminOptions}
                                    </select>
                                ` : (u.adminId ? escapeHtml((allUsersList.find(a => a.id === u.adminId) || {}).name || u.adminId) : '<em>None</em>')}
                            </td>
                            <td><span class="badge ${u.status === 'active' ? 'badge-success' : 'badge-danger'}">${u.status}</span></td>
                            <td>
                                ${u.id !== 'usr_superadmin' ? `
                                    <button class="btn btn-secondary btn-sm toggle-user-status" data-id="${u.id}" title="Toggle Active/Deactive">
                                        <i class="fa-solid fa-power-off"></i> ${u.status === 'active' ? 'Deactivate' : 'Activate'}
                                    </button>
                                    ${isSuper ? `
                                        <button class="btn btn-secondary btn-sm delete-user-btn text-danger" data-id="${u.id}" title="Delete User">
                                            <i class="fa-solid fa-trash"></i>
                                        </button>
                                    ` : ''}
                                ` : '<em>Root SuperAdmin</em>'}
                            </td>
                        </tr>
                    `;
                }).join('');

                // Toggle User Status
                document.querySelectorAll('.toggle-user-status').forEach(btn => {
                    btn.onclick = async () => {
                        const userId = btn.getAttribute('data-id');
                        const targetUser = data.users.find(u => u.id === userId);
                        const nextStatus = targetUser.status === 'active' ? 'suspended' : 'active';
                        await fetch('/api/admin/users/update-mapping', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', 'Authorization': token },
                            body: JSON.stringify({ userId, status: nextStatus })
                        });
                        showToast('User status updated', 'info');
                        loadAdminUsersList();
                    };
                });

                // Role Update
                document.querySelectorAll('.user-role-select').forEach(sel => {
                    sel.onchange = async () => {
                        const userId = sel.getAttribute('data-id');
                        const role = sel.value;
                        await fetch('/api/admin/users/update-mapping', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', 'Authorization': token },
                            body: JSON.stringify({ userId, role })
                        });
                        showToast('User role updated', 'success');
                        loadAdminUsersList();
                    };
                });

                // Admin Mapping Update
                document.querySelectorAll('.user-admin-select').forEach(sel => {
                    sel.onchange = async () => {
                        const userId = sel.getAttribute('data-id');
                        const adminId = sel.value;
                        await fetch('/api/admin/users/update-mapping', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', 'Authorization': token },
                            body: JSON.stringify({ userId, adminId })
                        });
                        showToast('User assigned to Admin successfully', 'success');
                        loadAdminUsersList();
                    };
                });

                // Delete User Account
                document.querySelectorAll('.delete-user-btn').forEach(btn => {
                    btn.onclick = async () => {
                        const userId = btn.getAttribute('data-id');
                        if (confirm('Are you sure you want to delete this user account? Their saved contacts will remain in the database unless purged.')) {
                            await fetch('/api/admin/users/delete', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', 'Authorization': token },
                                body: JSON.stringify({ userId })
                            });
                            showToast('User account deleted', 'info');
                            loadAdminUsersList();
                        }
                    };
                });
            }
        } catch (e) {
            tbody.innerHTML = '<tr><td colspan="6">Error loading user list</td></tr>';
        }
    }

    // SuperAdmin Data Merge Handler
    const btnMergeData = document.getElementById('btn-merge-data');
    if (btnMergeData) {
        btnMergeData.onclick = async () => {
            const token = localStorage.getItem('authToken');
            const sourceUserId = document.getElementById('merge-source-user').value;
            const targetUserId = document.getElementById('merge-target-user').value;

            if (sourceUserId === targetUserId) {
                return showToast('Source and Target users must be different', 'error');
            }

            if (confirm('Are you sure you want to merge all contacts from the source user into the target user account?')) {
                try {
                    const res = await fetch('/api/admin/data/merge', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': token },
                        body: JSON.stringify({ sourceUserId, targetUserId })
                    });
                    const data = await res.json();
                    if (data.success) {
                        showToast(`Successfully merged ${data.mergedCount} contacts!`, 'success');
                        loadSavedContacts();
                    } else {
                        showToast(data.error || 'Failed to merge data', 'error');
                    }
                } catch (e) {
                    showToast('Error merging user data', 'error');
                }
            }
        };
    }

    // SuperAdmin Data Purge Handler
    const btnPurgeData = document.getElementById('btn-purge-data');
    if (btnPurgeData) {
        btnPurgeData.onclick = async () => {
            const token = localStorage.getItem('authToken');
            const userId = document.getElementById('purge-user-select').value;

            if (confirm('⚠️ CAUTION: Are you sure you want to PURGE all contacts for this user? This action CANNOT be undone!')) {
                try {
                    const res = await fetch('/api/admin/data/purge', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': token },
                        body: JSON.stringify({ userId })
                    });
                    const data = await res.json();
                    if (data.success) {
                        showToast(`Purged ${data.purgedCount} contacts for this user!`, 'info');
                        loadSavedContacts();
                    } else {
                        showToast(data.error || 'Failed to purge data', 'error');
                    }
                } catch (e) {
                    showToast('Error purging user data', 'error');
                }
            }
        };
    }

    async function loadAdminSystemStats() {
        try {
            const res = await fetch('/api/admin/system-stats');
            const data = await res.json();
            if (data.success && data.stats) {
                const kpiUsers = document.getElementById('kpi-total-users');
                const kpiAi = document.getElementById('kpi-ai-status');
                if (kpiUsers) kpiUsers.innerText = data.stats.totalUsers;
                if (kpiAi) kpiAi.innerText = data.stats.aiStatus.includes('Gemini') ? 'Gemini AI' : 'Local';
            }
        } catch (e) {}
    }

    checkUserSession();

    // Export CSV Event
    document.getElementById('export-csv-btn').addEventListener('click', () => {
        window.location.href = '/api/contacts/export/csv';
    });

    async function downloadVCardForContact(contact) {
        const response = await fetch('/api/vcard', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(contact)
        });
        if (response.ok) {
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${(contact.name || 'contact').replace(/[^a-zA-Z0-9]/g, '_')}.vcf`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.URL.revokeObjectURL(url);
        }
    }

    // Gemini AI Key Modal Setup
    const aiKeyModal = document.getElementById('ai-key-modal');
    const aiKeyBtn = document.getElementById('ai-key-btn');
    const aiKeyModalCloseBtn = document.getElementById('ai-key-modal-close-btn');

    async function checkAiKeyStatus() {
        try {
            const res = await fetch('/api/key');
            const data = await res.json();
            const btnText = document.getElementById('ai-key-btn-text');
            const statusMsg = document.getElementById('ai-key-status-msg');

            if (data.hasKey) {
                if (btnText) btnText.innerHTML = '🤖 AI Active';
                if (aiKeyBtn) aiKeyBtn.classList.add('btn-success');
                if (statusMsg) statusMsg.innerHTML = `<span style="color:var(--success-color);"><i class="fa-solid fa-circle-check"></i> Gemini Pro API Key Active: ${data.maskedKey}</span>`;
            } else {
                if (btnText) btnText.innerHTML = 'Gemini AI';
                if (aiKeyBtn) aiKeyBtn.classList.remove('btn-success');
                if (statusMsg) statusMsg.innerHTML = `<span class="text-muted">No API Key configured. Local AI Matcher active.</span>`;
            }
        } catch (e) {}
    }

    if (aiKeyBtn && aiKeyModal) {
        aiKeyBtn.addEventListener('click', () => {
            checkAiKeyStatus();
            aiKeyModal.showModal();
        });

        if (aiKeyModalCloseBtn) aiKeyModalCloseBtn.addEventListener('click', () => aiKeyModal.close());

        document.getElementById('save-gemini-key-btn').addEventListener('click', async () => {
            const keyInput = document.getElementById('input-gemini-key').value;
            if (!keyInput) {
                showToast('Please enter your Gemini API Key', 'error');
                return;
            }

            try {
                const res = await fetch('/api/key', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ apiKey: keyInput })
                });

                const data = await res.json();
                if (data.success) {
                    showToast('Gemini API Key saved successfully!', 'success');
                    aiKeyModal.close();
                    checkAiKeyStatus();
                } else {
                    showToast(data.error || 'Failed to save API Key', 'error');
                }
            } catch (err) {
                showToast('Error saving Gemini API Key', 'error');
            }
        });
    }

    async function checkLicenseAndOwnershipStatus() {
        try {
            const res = await fetch('/api/license');
            const data = await res.json();
            if (data.success && data.license) {
                const lic = data.license;
                const footerDays = document.getElementById('footer-days-left');
                if (footerDays) {
                    footerDays.innerText = lic.isExpired ? '🔒 Trial Expired' : `Valid: ${lic.daysRemaining} days remaining`;
                }

                if (lic.isExpired) {
                    const lockModal = document.getElementById('license-expired-modal');
                    const expOwnerName = document.getElementById('exp-owner-name');
                    const expOwnerDate = document.getElementById('exp-owner-date');
                    const expOwnerEmail = document.getElementById('exp-owner-email');
                    
                    if (expOwnerName) expOwnerName.innerText = lic.ownerName;
                    if (expOwnerDate) expOwnerDate.innerText = lic.expiryDate;
                    if (expOwnerEmail) expOwnerEmail.innerText = lic.ownerEmail;
                    
                    if (lockModal) lockModal.showModal();
                }
            }
        } catch (e) {}
    }

    // Pro Tips Modal Setup
    const proTipsModal = document.getElementById('pro-tips-modal');
    const proTipsBtn = document.getElementById('pro-tips-btn');
    const proTipsCloseBtn = document.getElementById('pro-tips-modal-close-btn');

    if (proTipsBtn && proTipsModal) {
        proTipsBtn.addEventListener('click', () => proTipsModal.showModal());
        if (proTipsCloseBtn) proTipsCloseBtn.addEventListener('click', () => proTipsModal.close());
    }

    // CRM Pipeline Stage Pill Filter Listeners
    document.querySelectorAll('.crm-stage-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            document.querySelectorAll('.crm-stage-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            loadSavedContacts();
        });
    });

    checkAiKeyStatus();
    checkLicenseAndOwnershipStatus();

    // Share Modal Setup
    const shareModal = document.getElementById('share-modal');
    const shareBtn = document.getElementById('share-btn');
    const shareModalCloseBtn = document.getElementById('share-modal-close-btn');

    if (shareBtn && shareModal) {
        shareBtn.addEventListener('click', async () => {
            try {
                const res = await fetch('/api/info');
                const info = await res.json();
                const shareUrl = info.accessUrl || window.location.href;
                document.getElementById('share-link-text').innerText = shareUrl;

                if (navigator.share) {
                    try {
                        await navigator.share({
                            title: 'EZ Business Card Scanner',
                            text: 'Scan business cards & save contacts directly on your phone:',
                            url: shareUrl
                        });
                        return;
                    } catch (e) {}
                }
                shareModal.showModal();
            } catch (e) {
                shareModal.showModal();
            }
        });

        if (shareModalCloseBtn) shareModalCloseBtn.addEventListener('click', () => shareModal.close());

        document.getElementById('copy-share-link-btn').addEventListener('click', () => {
            const text = document.getElementById('share-link-text').innerText;
            navigator.clipboard.writeText(text);
            showToast('Share link copied to clipboard!', 'info');
        });

        document.getElementById('whatsapp-share-btn').addEventListener('click', () => {
            const text = document.getElementById('share-link-text').innerText;
            const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent('Scan business cards & save contacts directly on your phone: ' + text)}`;
            window.open(waUrl, '_blank');
        });
    }

    // Mobile QR Modal Setup
    const qrModal = document.getElementById('qr-modal');
    const qrModalBtn = document.getElementById('qr-modal-btn');
    const qrModalCloseBtn = document.getElementById('qr-modal-close-btn');
    const ipSelect = document.getElementById('ip-select');

    async function loadQrCode(selectedUrl = '') {
        try {
            const url = selectedUrl ? `/api/info?targetUrl=${encodeURIComponent(selectedUrl)}` : '/api/info';
            const res = await fetch(url);
            const info = await res.json();
            if (info.success) {
                const qrImg = document.getElementById('qr-code-img');
                const lanText = document.getElementById('lan-url-text');
                if (qrImg && info.qrDataUrl) qrImg.src = info.qrDataUrl;
                if (lanText) lanText.innerText = info.accessUrl;

                if (ipSelect && info.allIps && info.allIps.length > 0) {
                    ipSelect.innerHTML = info.allIps.map(item => {
                        const isSelected = item.url === info.accessUrl ? 'selected' : '';
                        return `<option value="${escapeHtml(item.url)}" ${isSelected}>${escapeHtml(item.name || item.url)}</option>`;
                    }).join('');
                }

                const hintEl = document.getElementById('qr-network-hint');
                if (hintEl) {
                    if (info.accessUrl.includes('trycloudflare.com')) {
                        hintEl.innerHTML = '<i class="fa-solid fa-cloud-bolt text-success"></i> <strong>Instant Cloud HTTPS:</strong> Accessible anywhere on mobile data (4G/5G) or Wi-Fi with full live camera support.';
                    } else if (info.accessUrl.startsWith('https:')) {
                        hintEl.innerHTML = '<i class="fa-solid fa-shield-halved text-warning"></i> <strong>Local Wi-Fi HTTPS:</strong> Connect to same Wi-Fi. (Tap "Advanced &rarr; Proceed" on phone if prompted).';
                    } else {
                        hintEl.innerHTML = '<i class="fa-solid fa-wifi text-info"></i> <strong>Local Wi-Fi HTTP:</strong> Connect to same Wi-Fi. (Mobile camera requires HTTPS).';
                    }
                }
            }
        } catch (e) {
            console.error('Error loading pairing QR code:', e);
            showToast('Could not load network info', 'error');
        }
    }

    if (qrModalBtn && qrModal) {
        qrModalBtn.addEventListener('click', () => {
            qrModal.showModal();
            loadQrCode().catch(err => console.error(err));
        });
    }

    if (ipSelect) {
        ipSelect.addEventListener('change', (e) => {
            loadQrCode(e.target.value);
        });
    }

    if (qrModalCloseBtn && qrModal) {
        qrModalCloseBtn.addEventListener('click', () => qrModal.close());
    }

    document.getElementById('copy-url-btn').addEventListener('click', () => {
        const text = document.getElementById('lan-url-text').innerText;
        navigator.clipboard.writeText(text);
        showToast('Local LAN URL copied to clipboard!', 'success');
    });

    // Theme Toggle
    const themeBtn = document.getElementById('theme-toggle-btn');
    themeBtn.addEventListener('click', () => {
        const current = document.body.getAttribute('data-theme');
        const next = current === 'light' ? 'dark' : 'light';
        document.body.setAttribute('data-theme', next);
        themeBtn.innerHTML = next === 'light' ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
        localStorage.setItem('theme', next);
    });

    // Load saved theme preference
    const savedTheme = localStorage.getItem('theme') || 'dark';
    document.body.setAttribute('data-theme', savedTheme);
    themeBtn.innerHTML = savedTheme === 'light' ? '<i class="fa-sun"></i>' : '<i class="fa-moon"></i>';

    function escapeHtml(str) {
        return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // PWA Mobile App Installation Prompt Handler
    let deferredPrompt;
    const installPwaBtn = document.getElementById('install-pwa-btn');

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        if (installPwaBtn) installPwaBtn.style.display = 'inline-flex';
    });

    if (installPwaBtn) {
        installPwaBtn.addEventListener('click', async () => {
            if (deferredPrompt) {
                deferredPrompt.prompt();
                const { outcome } = await deferredPrompt.userChoice;
                if (outcome === 'accepted') {
                    installPwaBtn.style.display = 'none';
                    showToast('Mobile App installed successfully!', 'success');
                }
                deferredPrompt = null;
            }
        });
    }

    // Register PWA Service Worker for Mobile Installation & Force Fresh Cache Update
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js').then((reg) => {
                console.log('PWA Service Worker registered:', reg.scope);
                reg.update(); // Force immediate check for updated sw.js
            }).catch((err) => {
                console.log('Service Worker registration failed:', err);
            });
        });

        // If a new service worker takes over, log update
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            console.log('New Service Worker controller activated. Cache up-to-date.');
        });
    }

    // ----------------------------------------------------
    // IN-APP TRIAL REVIEW & VISUAL COMMENT MODE CONTROLLER
    // ----------------------------------------------------
    let trialReviewActive = false;
    let trialNotes = JSON.parse(localStorage.getItem('trial_review_notes') || '[]');
    let currentTargetedElement = null;

    const trialReviewToggleBtn = document.getElementById('trial-review-toggle-btn');
    const trialReviewBar = document.getElementById('trial-review-bar');
    const reviewCloseModeBtn = document.getElementById('review-close-mode-btn');
    const reviewViewNotesBtn = document.getElementById('review-view-notes-btn');
    const reviewNotesCount = document.getElementById('review-notes-count');
    const trialReviewModal = document.getElementById('trial-review-modal');
    const trialReviewModalClose = document.getElementById('trial-review-modal-close');
    const trialReviewList = document.getElementById('trial-review-list');
    const trialReviewCopyBtn = document.getElementById('trial-review-copy-btn');
    const trialReviewClearBtn = document.getElementById('trial-review-clear-btn');
    const trialCommentPromptModal = document.getElementById('trial-comment-prompt-modal');
    const trialPromptModalClose = document.getElementById('trial-prompt-modal-close');
    const trialPromptCancelBtn = document.getElementById('trial-prompt-cancel-btn');
    const trialPromptSaveBtn = document.getElementById('trial-prompt-save-btn');
    const trialPromptElementName = document.getElementById('trial-prompt-element-name');
    const trialPromptCategory = document.getElementById('trial-prompt-category');
    const trialPromptComment = document.getElementById('trial-prompt-comment');

    function updateNotesCountBadge() {
        if (reviewNotesCount) reviewNotesCount.textContent = trialNotes.length;
    }
    updateNotesCountBadge();

    function toggleTrialReviewMode(forceState) {
        trialReviewActive = (typeof forceState === 'boolean') ? forceState : !trialReviewActive;
        if (trialReviewActive) {
            document.body.classList.add('trial-review-active');
            if (trialReviewBar) trialReviewBar.style.display = 'block';
            showToast('Review Mode ON: Tap any element to comment or highlight!', 'info');
        } else {
            document.body.classList.remove('trial-review-active');
            if (trialReviewBar) trialReviewBar.style.display = 'none';
            document.querySelectorAll('.review-hover-highlight').forEach(el => el.classList.remove('review-hover-highlight'));
            showToast('Review Mode exited', 'info');
        }
    }

    if (trialReviewToggleBtn) {
        trialReviewToggleBtn.addEventListener('click', () => toggleTrialReviewMode());
    }
    if (reviewCloseModeBtn) {
        reviewCloseModeBtn.addEventListener('click', () => toggleTrialReviewMode(false));
    }

    // Element Hover & Click Interceptor in Review Mode
    document.addEventListener('mouseover', (e) => {
        if (!trialReviewActive) return;
        const target = e.target.closest('button, input, select, dialog, .card, header, .side-pill, .modal-content, .brand, .tool-btn-group');
        if (!target || target.closest('#trial-review-bar') || target.closest('#trial-review-modal') || target.closest('#trial-comment-prompt-modal')) return;

        document.querySelectorAll('.review-hover-highlight').forEach(el => {
            if (el !== target) el.classList.remove('review-hover-highlight');
        });
        target.classList.add('review-hover-highlight');
    }, true);

    document.addEventListener('click', (e) => {
        if (!trialReviewActive) return;
        const target = e.target.closest('button, input, select, dialog, .card, header, .side-pill, .modal-content, .brand, .tool-btn-group, h1, h2, p, label');
        if (!target) return;
        if (target.closest('#trial-review-bar') || target.closest('#trial-review-modal') || target.closest('#trial-comment-prompt-modal')) return;

        // Prevent normal element action when commenting
        e.preventDefault();
        e.stopPropagation();

        currentTargetedElement = target;
        target.classList.add('review-pinned-highlight');

        // Extract friendly element descriptor
        const tagName = target.tagName.toLowerCase();
        const textPreview = (target.innerText || target.value || target.getAttribute('title') || target.id || '').trim().substring(0, 35);
        const descriptor = `${tagName.toUpperCase()}: ${textPreview ? `"${textPreview}"` : `#${target.id || target.className}`}`;

        if (trialPromptElementName) {
            trialPromptElementName.textContent = descriptor;
        }
        if (trialPromptComment) {
            trialPromptComment.value = '';
        }
        if (trialCommentPromptModal) {
            trialCommentPromptModal.showModal();
        }
    }, true);

    // Prompt Modal Handlers
    const closeCommentPrompt = () => {
        if (trialCommentPromptModal) trialCommentPromptModal.close();
    };
    if (trialPromptModalClose) trialPromptModalClose.addEventListener('click', closeCommentPrompt);
    if (trialPromptCancelBtn) trialPromptCancelBtn.addEventListener('click', closeCommentPrompt);

    if (trialPromptSaveBtn) {
        trialPromptSaveBtn.addEventListener('click', () => {
            const comment = trialPromptComment.value.trim();
            if (!comment) return;

            const category = trialPromptCategory ? trialPromptCategory.value : 'Layout';
            const descriptor = trialPromptElementName ? trialPromptElementName.textContent : 'Element';
            const isMobile = window.innerWidth <= 768;

            const newNote = {
                id: Date.now(),
                index: trialNotes.length + 1,
                element: descriptor,
                category: category,
                comment: comment,
                screen: isMobile ? 'Mobile Screen' : 'Desktop Screen',
                timestamp: new Date().toLocaleTimeString()
            };

            trialNotes.push(newNote);
            localStorage.setItem('trial_review_notes', JSON.stringify(trialNotes));
            updateNotesCountBadge();
            closeCommentPrompt();
            showToast(`Note #${newNote.index} recorded!`, 'success');
        });
    }

    // View Notes Modal Handler
    if (reviewViewNotesBtn) {
        reviewViewNotesBtn.addEventListener('click', () => {
            renderTrialNotesList();
            if (trialReviewModal) trialReviewModal.showModal();
        });
    }

    if (trialReviewModalClose) {
        trialReviewModalClose.addEventListener('click', () => {
            if (trialReviewModal) trialReviewModal.close();
        });
    }

    function renderTrialNotesList() {
        if (!trialReviewList) return;
        if (trialNotes.length === 0) {
            trialReviewList.innerHTML = '<p class="text-center text-muted text-sm py-4">No review notes recorded yet. Tap any element while Review Mode is ON to add one!</p>';
            return;
        }

        trialReviewList.innerHTML = trialNotes.map(n => {
            let catClass = 'cat-layout';
            if (n.category === 'Bug') catClass = 'cat-bug';
            if (n.category === 'Text') catClass = 'cat-text';
            if (n.category === 'Feature') catClass = 'cat-feature';

            return `
                <div class="trial-note-item">
                    <div class="trial-note-header">
                        <span class="trial-note-category ${catClass}">${n.category}</span>
                        <span class="text-xs text-muted">#${n.index} • ${n.screen}</span>
                    </div>
                    <div class="text-xs font-mono text-muted mb-1">${escapeHtml(n.element)}</div>
                    <p class="text-sm font-semibold mb-0" style="color: #f8fafc;">${escapeHtml(n.comment)}</p>
                </div>
            `;
        }).join('');
    }

    if (trialReviewClearBtn) {
        trialReviewClearBtn.addEventListener('click', () => {
            if (trialNotes.length === 0) return;
            if (confirm('Clear all review notes?')) {
                trialNotes = [];
                localStorage.removeItem('trial_review_notes');
                updateNotesCountBadge();
                document.querySelectorAll('.review-pinned-highlight').forEach(el => el.classList.remove('review-pinned-highlight'));
                renderTrialNotesList();
            }
        });
    }

    if (trialReviewCopyBtn) {
        trialReviewCopyBtn.addEventListener('click', () => {
            if (trialNotes.length === 0) {
                showToast('No notes to copy yet', 'info');
                return;
            }

            let report = `### 📋 Business Card Scanner — Trial Review Notes\n\n`;
            trialNotes.forEach(n => {
                report += `**#${n.index} [${n.category.toUpperCase()}] on ${n.element} (${n.screen}):**\n`;
                report += `> ${n.comment}\n\n`;
            });
            report += `*Bandu, please apply these updates screen-by-screen.*`;

            navigator.clipboard.writeText(report).then(() => {
                showToast('Checklist copied to clipboard! Paste it in the chat.', 'success');
            });
        });
    }
});
