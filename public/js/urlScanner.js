/**
 * URL Link Scanner Handler
 */
class UrlScanner {
    constructor(inputElementId, buttonElementId, onScanSuccess, onScanError) {
        this.input = document.getElementById(inputElementId);
        this.button = document.getElementById(buttonElementId);
        this.onSuccess = onScanSuccess;
        this.onError = onScanError;

        if (this.button) {
            this.button.addEventListener('click', () => this.handleScan());
        }
        if (this.input) {
            this.input.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') this.handleScan();
            });
        }
    }

    async handleScan() {
        const url = this.input.value.trim();
        if (!url) {
            if (this.onError) this.onError('Please enter a valid URL.');
            return;
        }

        try {
            const response = await fetch('/api/scan-url', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url })
            });

            const data = await response.json();
            if (data.success) {
                if (this.onSuccess) this.onSuccess(data.contact, url);
            } else {
                if (this.onError) this.onError(data.error || 'Failed to scan URL');
            }
        } catch (err) {
            if (this.onError) this.onError('Network or connection error while scanning URL');
        }
    }
}

window.UrlScanner = UrlScanner;
