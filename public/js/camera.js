/**
 * WebRTC Camera Controller with Flashlight/Torch & Native Mobile Camera Fallback
 * Optimized for Mobile LAN, iOS Safari, Android Chrome, and Desktop Webcams
 */
class CameraController {
    constructor(videoElementId, canvasElementId, fallbackElementId, guideElementId) {
        this.video = document.getElementById(videoElementId);
        this.canvas = document.getElementById(canvasElementId);
        this.fallback = document.getElementById(fallbackElementId);
        this.guide = document.getElementById(guideElementId);
        this.stream = null;
        this.track = null;
        this.facingMode = 'environment';
        this.isLive = false;
        this.torchOn = false;
    }

    /**
     * Check if WebRTC live video is supported in current context
     * Mobile browsers require HTTPS or localhost for navigator.mediaDevices
     */
    isWebRtcSupported() {
        const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        if (!isLocal && !window.isSecureContext) {
            return false;
        }
        return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }

    async startCamera() {
        // If not in secure context or WebRTC not available, show native camera fallback immediately
        if (!this.isWebRtcSupported()) {
            console.log('ℹ️ WebRTC stream requires HTTPS on mobile LAN. Showing native high-res camera capture.');
            this.showFallback();
            return false;
        }

        this.stopCamera();

        const constraints = {
            video: {
                facingMode: { ideal: this.facingMode },
                width: { ideal: 1920 },
                height: { ideal: 1080 }
            },
            audio: false
        };

        try {
            // Strict 3-second timeout so camera never blocks the UI or freezes tabs
            const streamPromise = navigator.mediaDevices.getUserMedia(constraints);
            const timeoutPromise = new Promise((_, reject) => 
                setTimeout(() => reject(new Error('Camera init timeout')), 3000)
            );

            this.stream = await Promise.race([streamPromise, timeoutPromise]);
            this.track = this.stream.getVideoTracks()[0];
            
            if (this.video) {
                this.video.srcObject = this.stream;
                this.video.style.display = 'block';
            }
            if (this.guide) this.guide.style.display = 'flex';
            if (this.fallback) this.fallback.style.display = 'none';
            
            const rightActions = document.querySelector('.shutter-actions-right');
            if (rightActions) rightActions.style.display = 'flex';

            this.isLive = true;
            return true;
        } catch (err) {
            console.warn('WebRTC stream unavailable, activating native photo capture:', err.message);
            this.showFallback();
            return false;
        }
    }

    stopCamera() {
        if (this.stream) {
            try {
                this.stream.getTracks().forEach(track => track.stop());
            } catch (e) {}
            this.stream = null;
            this.track = null;
        }
        if (this.video) {
            this.video.srcObject = null;
        }
        this.isLive = false;
        this.torchOn = false;
    }

    async toggleCamera() {
        this.facingMode = (this.facingMode === 'environment') ? 'user' : 'environment';
        await this.startCamera();
    }

    async toggleTorch() {
        if (!this.track) return false;
        try {
            const capabilities = this.track.getCapabilities ? this.track.getCapabilities() : {};
            if (capabilities.torch) {
                this.torchOn = !this.torchOn;
                await this.track.applyConstraints({
                    advanced: [{ torch: this.torchOn }]
                });
                return this.torchOn;
            }
        } catch (e) {
            console.warn('Torch constraint error:', e);
        }
        return false;
    }

    showFallback() {
        this.isLive = false;
        if (this.video) this.video.style.display = 'none';
        if (this.guide) this.guide.style.display = 'none';
        if (this.fallback) this.fallback.style.display = 'flex';
        
        // Show native shutter bar so user can still snap photos or pick gallery
        const nativeBar = document.querySelector('.native-shutter-bar');
        if (nativeBar) nativeBar.style.display = 'flex';
        const rightActions = document.querySelector('.shutter-actions-right');
        if (rightActions) rightActions.style.display = 'none';
    }

    captureSnapshot() {
        if (!this.isLive || !this.video || !this.video.videoWidth) {
            return null;
        }

        const width = this.video.videoWidth;
        const height = this.video.videoHeight;

        this.canvas.width = width;
        this.canvas.height = height;

        const ctx = this.canvas.getContext('2d');
        ctx.drawImage(this.video, 0, 0, width, height);

        return this.canvas.toDataURL('image/jpeg', 0.95);
    }
}

window.CameraController = CameraController;
