require('dotenv').config();
const { logger, scanLimiter, sanitizeFileName } = require('./services/securityService');

// Global Crash Prevention & Auto-Recovery Handlers
process.on('uncaughtException', (err) => {
    logger.error('⚠️ [Server Safeguard] Uncaught Exception caught (server kept running):', err);
});

process.on('unhandledRejection', (reason, promise) => {
    logger.error('⚠️ [Server Safeguard] Unhandled Rejection caught (server kept running):', reason);
});

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const QRCode = require('qrcode');

const http = require('http');
const https = require('https');
const urlService = require('./services/urlService');
const vcardService = require('./services/vcardService');
const storageService = require('./services/storageService');
const authService = require('./services/authService');
const sslService = require('./services/sslService');
const geminiAiService = require('./services/geminiAiService');
const crmService = require('./services/crmService');

// Heavy / optional services lazy-loaded so the server starts on constrained hosts
let ocrServiceModule = null;
function getOcrService() {
    if (!ocrServiceModule) {
        try { ocrServiceModule = require('./services/ocrService'); } catch (e) { console.error('OCR service unavailable:', e.message); }
    }
    return ocrServiceModule;
}
let whatsappServiceModule = null;
function getWhatsappService() {
    if (!whatsappServiceModule) {
        try { whatsappServiceModule = require('./services/whatsappService'); } catch (e) { console.error('WhatsApp service unavailable:', e.message); }
    }
    return whatsappServiceModule;
}
const validityMiddleware = require('./middleware/validityMiddleware');

const app = express();
const PORT = process.env.PORT || 3000;
const HTTPS_PORT = process.env.HTTPS_PORT || 3443;

// Session & Auth Middleware
function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization || req.headers.Authorization;
    const token = authHeader || req.query.token;

    if (token) {
        const user = authService.verifySession(token);
        if (user) req.user = user;
    }
    next();
}

// Ensure upload directory exists
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// Storage setup for multer
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, `card_${Date.now()}_${file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`)
});
const upload = multer({
    storage,
    limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(authMiddleware);
app.use(validityMiddleware);
app.use(express.static(path.join(__dirname, 'public')));

// ----------------------------------------------------
// AUTHENTICATION ENDPOINTS
// ----------------------------------------------------
app.post('/api/auth/register', (req, res) => {
    try {
        const { name, email, mobile, password, orgCode } = req.body;
        if (!name || !email || !password) {
            return res.status(400).json({ success: false, error: 'Name, email, and password are required.' });
        }
        const result = authService.registerUser({ name, email, mobile, password, orgCode });
        res.json({ success: true, ...result });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { email, password, orgCode } = req.body;
        if (!email || !password) {
            return res.status(400).json({ success: false, error: 'Email and password are required.' });
        }
        const result = authService.loginUser({ email, password, orgCode });
        res.json({ success: true, ...result });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/auth/logout', (req, res) => {
    const token = req.headers.authorization || req.headers.Authorization || req.body.token;
    authService.logoutSession(token);
    res.json({ success: true, message: 'Logged out successfully.' });
});

app.get('/api/auth/me', (req, res) => {
    if (!req.user) {
        return res.json({ success: false, user: null });
    }
    res.json({ success: true, user: req.user });
});

// ----------------------------------------------------
// ORGANIZATION & ADMIN CONTROL PANEL ENDPOINTS
// ----------------------------------------------------
app.get('/api/admin/organizations', (req, res) => {
    if (!req.user || !['admin', 'superadmin'].includes(req.user.role)) {
        return res.status(403).json({ success: false, error: 'Access denied. Admin or SuperAdmin role required.' });
    }
    const orgs = authService.getAllOrganizations();
    if (req.user.role === 'admin') {
        const myOrg = orgs.filter(o => o.id === req.user.orgId || o.code === req.user.orgCode);
        return res.json({ success: true, organizations: myOrg });
    }
    res.json({ success: true, organizations: orgs });
});

app.post('/api/admin/organizations/create', (req, res) => {
    if (!req.user || req.user.role !== 'superadmin') {
        return res.status(403).json({ success: false, error: 'Access denied. SuperAdmin role required.' });
    }
    try {
        const { name, code } = req.body;
        const org = authService.createOrganization({ name, code });
        res.json({ success: true, organization: org });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.get('/api/admin/users', (req, res) => {
    if (!req.user || !['admin', 'superadmin'].includes(req.user.role)) {
        return res.status(403).json({ success: false, error: 'Access denied. Admin or SuperAdmin role required.' });
    }
    const allUsers = authService.getAllUsers().map(({ passwordHash, ...u }) => u);
    
    let filteredUsers = allUsers;
    if (req.user.role === 'admin') {
        filteredUsers = allUsers.filter(u => u.orgId === req.user.orgId || u.orgCode === req.user.orgCode || u.adminId === req.user.id || u.id === req.user.id);
    }
    
    res.json({ success: true, users: filteredUsers, allUsers: req.user.role === 'superadmin' ? allUsers : filteredUsers });
});

app.post('/api/admin/users/create', (req, res) => {
    if (!req.user || !['admin', 'superadmin'].includes(req.user.role)) {
        return res.status(403).json({ success: false, error: 'Access denied. Admin or SuperAdmin role required.' });
    }
    try {
        const { name, email, password, role, adminId, orgCode, orgId } = req.body;
        if (!name || !email || !password) {
            return res.status(400).json({ success: false, error: 'Name, email, and password are required.' });
        }
        
        let assignedRole = role || 'user';
        if (req.user.role !== 'superadmin' && assignedRole === 'superadmin') {
            assignedRole = 'user';
        }
        
        let assignedAdminId = adminId || (req.user.role === 'admin' ? req.user.id : 'usr_admin_neemaya');
        let assignedOrgCode = orgCode || (req.user.role === 'admin' ? req.user.orgCode : 'NEEMAYA');
        let assignedOrgId = orgId || (req.user.role === 'admin' ? req.user.orgId : 'org_neemaya');

        const result = authService.registerUser({
            name,
            email,
            password,
            role: assignedRole,
            adminId: assignedAdminId,
            orgCode: assignedOrgCode,
            orgId: assignedOrgId
        });
        res.json({ success: true, user: result.user });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/admin/users/update-mapping', (req, res) => {
    if (!req.user || !['admin', 'superadmin'].includes(req.user.role)) {
        return res.status(403).json({ success: false, error: 'Access denied. Admin or SuperAdmin role required.' });
    }
    try {
        const { userId, role, adminId, status } = req.body;
        const updated = authService.updateUserMapping({ userId, role, adminId, status });
        res.json({ success: true, user: updated });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/admin/users/delete', (req, res) => {
    if (!req.user || req.user.role !== 'superadmin') {
        return res.status(403).json({ success: false, error: 'Access denied. SuperAdmin role required.' });
    }
    try {
        const result = authService.deleteUserAccount(req.body.userId);
        res.json(result);
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/admin/data/merge', (req, res) => {
    if (!req.user || !['admin', 'superadmin'].includes(req.user.role)) {
        return res.status(403).json({ success: false, error: 'Access denied. Admin or SuperAdmin role required.' });
    }
    try {
        const { sourceUserId, targetUserId } = req.body;
        if (!sourceUserId || !targetUserId) {
            return res.status(400).json({ success: false, error: 'Source and target user IDs are required.' });
        }
        const result = authService.mergeUserData(sourceUserId, targetUserId);
        res.json(result);
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/admin/data/purge', (req, res) => {
    if (!req.user || !['admin', 'superadmin'].includes(req.user.role)) {
        return res.status(403).json({ success: false, error: 'Access denied. Admin or SuperAdmin role required.' });
    }
    try {
        const { userId } = req.body;
        if (!userId) {
            return res.status(400).json({ success: false, error: 'User ID is required.' });
        }
        const result = authService.purgeUserData(userId);
        res.json(result);
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// ----------------------------------------------------
// INTELLECTUAL PROPERTY & TIME-LOCK LICENSE SAFEGUARD
// ----------------------------------------------------
function checkLicenseValidity() {
    const expiryStr = process.env.APP_EXPIRY_DATE || '2026-09-30';
    const expiryDate = new Date(expiryStr);
    const currentDate = new Date();
    
    const isExpired = currentDate > expiryDate;
    const diffTime = expiryDate - currentDate;
    const daysRemaining = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

    return {
        ownerName: process.env.APP_OWNER_NAME || 'Chandrakant Sathwara',
        ownerEmail: process.env.APP_OWNER_EMAIL || 'chandrakantsathwara@gmail.com',
        ownerPhone: process.env.APP_OWNER_PHONE || '+91-9876543210',
        licenseType: process.env.APP_LICENSE_TYPE || 'PILOT_TRIAL',
        expiryDate: expiryStr,
        isExpired: isExpired,
        daysRemaining: daysRemaining
    };
}

app.get('/api/license', (req, res) => {
    const status = checkLicenseValidity();
    res.json({ success: true, license: status });
});

// Middleware to block scanning endpoints if trial has expired
app.use(['/api/scan-file', '/api/scan-base64', '/api/scan-url'], (req, res, next) => {
    const license = checkLicenseValidity();
    if (license.isExpired) {
        return res.status(403).json({
            success: false,
            error: `🔒 PILOT EVALUATION PERIOD EXPIRED (${license.expiryDate}). Please contact owner ${license.ownerName} (${license.ownerEmail}) to renew license.`
        });
    }
    next();
});

/**
 * Filter & prioritize local Wi-Fi / Ethernet IPv4 addresses over VPN/virtual adapters
 */
function getLocalIpAddresses() {
    const interfaces = os.networkInterfaces();
    const list = [];
    const virtualKeywords = ['tailscale', 'vethernet', 'virtual', 'vbox', 'vmware', 'zerotier', 'wsl', 'loopback', 'hyper-v'];

    for (const name of Object.keys(interfaces)) {
        const lowerName = name.toLowerCase();
        const isVirtual = virtualKeywords.some(kw => lowerName.includes(kw));
        
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                list.push({
                    name,
                    address: iface.address,
                    isVirtual
                });
            }
        }
    }

    // Sort non-virtual physical adapters (Wi-Fi, Ethernet) first
    list.sort((a, b) => (a.isVirtual === b.isVirtual ? 0 : a.isVirtual ? 1 : -1));

    const ips = list.map(item => ({ name: item.name, address: item.address }));
    if (ips.length === 0) ips.push({ name: 'Loopback', address: '127.0.0.1' });

    return ips;
}

// 1. Get System LAN IP & Pairing QR Code Endpoint
app.get('/api/info', async (req, res) => {
    try {
        const ipList = getLocalIpAddresses();
        const reqIp = req.query.ip;

        // Check for active Cloudflare HTTPS Tunnel
        let tunnelUrl = null;
        const tunnelPath = path.join(__dirname, '.tunnel_url');
        if (fs.existsSync(tunnelPath)) {
            try {
                tunnelUrl = fs.readFileSync(tunnelPath, 'utf8').trim();
            } catch (e) {}
        }

        const optionsList = [];
        if (tunnelUrl) {
            optionsList.push({
                name: '⚡ Instant Cloud HTTPS (100% Reliable & Live Camera)',
                address: 'tunnel',
                url: tunnelUrl
            });
        }

        ipList.forEach(item => {
            optionsList.push({
                name: `🔒 Secure Mobile HTTPS (${item.name}) - ${item.address}:${HTTPS_PORT}`,
                address: item.address,
                isHttps: true,
                url: `https://${item.address}:${HTTPS_PORT}`
            });
            optionsList.push({
                name: `🌐 Standard HTTP (${item.name}) - ${item.address}:${PORT}`,
                address: item.address,
                isHttps: false,
                url: `http://${item.address}:${PORT}`
            });
        });

        let selectedOption = optionsList[0];
        const reqTargetUrl = req.query.targetUrl;
        if (reqTargetUrl) {
            const found = optionsList.find(o => o.url === reqTargetUrl);
            if (found) selectedOption = found;
        } else if (reqIp) {
            const found = optionsList.find(o => o.address === reqIp);
            if (found) selectedOption = found;
        }

        const fallbackAddress = (ipList && ipList.length > 0) ? ipList[0].address : '127.0.0.1';
        const accessUrl = selectedOption ? selectedOption.url : `http://${fallbackAddress}:${PORT}`;
        const qrDataUrl = await QRCode.toDataURL(accessUrl, { width: 340, margin: 2 });

        res.json({
            success: true,
            port: PORT,
            selectedIp: selectedOption ? selectedOption.address : fallbackAddress,
            allIps: optionsList,
            accessUrl,
            qrDataUrl
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.use('/api/scan-file', scanLimiter);
app.use('/api/scan-base64', scanLimiter);

// 2. Scan Uploaded Image File Endpoint (Supports Single & Front+Back Dual Upload)
app.post('/api/scan-file', upload.any(), async (req, res) => {
    try {
        const uploadedFiles = req.files || (req.file ? [req.file] : []);
        if (uploadedFiles.length === 0) {
            return res.status(400).json({ success: false, error: 'No image file uploaded.' });
        }

        // Sanitize file paths to prevent path traversal
        const safeUploadedFiles = uploadedFiles.filter(f => {
            if (!f || !f.path) return false;
            const safeName = sanitizeFileName(path.basename(f.path));
            return f.path.includes(safeName); // basic validation
        });

        if (safeUploadedFiles.length === 0) {
            return res.status(400).json({ success: false, error: 'Invalid file names detected.' });
        }

        const fileBuffers = safeUploadedFiles.map(f => fs.readFileSync(f.path));
        const lang = req.body.language || req.query.language || 'eng';
        const ocrResult = await getOcrService().processImageOCR(fileBuffers, lang);

        // Cleanup temp uploaded files
        safeUploadedFiles.forEach(f => {
            if (f.path && fs.existsSync(f.path)) {
                fs.unlink(f.path, () => {});
            }
        });

        logger.info(`File scan processed ${safeUploadedFiles.length} file(s), language: ${lang}`);
        res.json({
            success: true,
            contact: ocrResult.contact,
            cards: ocrResult.cards || (ocrResult.contact ? [ocrResult.contact] : []),
            count: ocrResult.count || 1
        });
    } catch (err) {
        logger.error('File scan error:', err);
        // Cleanup on error
        const uploadedFiles = req.files || (req.file ? [req.file] : []);
        uploadedFiles.forEach(f => {
            if (f.path && fs.existsSync(f.path)) {
                fs.unlink(f.path, () => {});
            }
        });
        res.status(500).json({ success: false, error: err.message });
    }
});

app.use('/api/scan-base64', scanLimiter);

// 3. Scan Base64 Camera Snapshot Endpoint (Supports Single & Front+Back Dual Snapshot)
app.post('/api/scan-base64', async (req, res) => {
    try {
        logger.info('Base64 scan request received');
        const { image, backImage, images, language } = req.body;

        let imageList = [];
        if (Array.isArray(images) && images.length > 0) {
            imageList = images;
        } else if (image) {
            imageList.push(image);
            if (backImage) imageList.push(backImage);
        }

        if (imageList.length === 0) {
            return res.status(400).json({ success: false, error: 'No base64 image data provided.' });
        }

        const buffers = imageList.map(img => {
            const base64Data = img.replace(/^data:image\/\w+;base64,/, '');
            return Buffer.from(base64Data, 'base64');
        });

        const lang = language || req.query.language || 'eng';
        const ocrResult = await getOcrService().processImageOCR(buffers, lang);

        logger.info(`Base64 scan processed ${imageList.length} image(s), language: ${lang}`);
        res.json({
            success: true,
            contact: ocrResult.contact,
            cards: ocrResult.cards || (ocrResult.contact ? [ocrResult.contact] : []),
            count: ocrResult.count || 1
        });
    } catch (err) {
        logger.error('Base64 scan error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 4. Scan URL Link Endpoint (Image URL or Web Page URL)
app.use('/api/scan-url', scanLimiter);
app.post('/api/scan-url', async (req, res) => {
    try {
        logger.info('URL scan request received');
        const { url } = req.body;
        if (!url) {
            return res.status(400).json({ success: false, error: 'URL is required.' });
        }

        const result = await urlService.processUrlLink(url);
        logger.info(`URL scan processed: ${url}`);
        res.json({
            success: true,
            type: result.type,
            sourceUrl: result.sourceUrl,
            contact: result.contact
        });
    } catch (err) {
        logger.error('URL scan error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 5. Generate & Download vCard Endpoint (Single & Batch)
app.post('/api/vcard', (req, res) => {
    try {
        const body = req.body;
        if (Array.isArray(body) || (body && Array.isArray(body.contacts))) {
            const list = Array.isArray(body) ? body : body.contacts;
            const vcardString = vcardService.generateBatchVCard(list);
            const fileName = `batch_contacts_${Date.now()}.vcf`;
            res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
            return res.send(vcardString);
        }

        const contact = body;
        if (!contact || (!contact.name && !contact.phone && !contact.email)) {
            return res.status(400).json({ success: false, error: 'Invalid contact details provided.' });
        }

        const vcardString = vcardService.generateVCard(contact);
        const fileName = (contact.name || 'contact').replace(/[^a-zA-Z0-9]/g, '_') + '.vcf';

        res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.send(vcardString);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/vcard/batch', (req, res) => {
    try {
        const contacts = Array.isArray(req.body) ? req.body : (req.body.contacts || []);
        if (contacts.length === 0) {
            return res.status(400).json({ success: false, error: 'No contacts provided for batch export.' });
        }
        const vcardString = vcardService.generateBatchVCard(contacts);
        const fileName = `batch_contacts_${Date.now()}.vcf`;
        res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.send(vcardString);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 6. Saved Contacts Management Endpoints (Hierarchical Access Control)
app.get('/api/contacts', (req, res) => {
    try {
        const filterUserId = req.query.filterUserId || null;
        const contacts = storageService.getAllContacts(req.user || null, filterUserId);
        res.json({ success: true, contacts });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ----------------------------------------------------
// IN-APP TRIAL REVIEW & SUGGESTION CAPTURE ENDPOINT
// ----------------------------------------------------
app.post('/api/reviews', (req, res) => {
    try {
        const { element, category, comment, screenshot, screen, url, selector, telemetry, name, email } = req.body;
        
        // Extract sender identity from authenticated session or client form
        const authorName = (req.user && req.user.name) ? req.user.name : (name || 'Guest Tester');
        const authorEmail = (req.user && req.user.email) ? req.user.email : (email || '');
        const authorRole = (req.user && req.user.role) ? req.user.role : 'tester';
        
        const reviewData = {
            id: `rev-${Date.now()}`,
            appId: 'business-card-scanner',
            appName: 'AI Business Card Scanner',
            user: {
                name: authorName,
                email: authorEmail,
                role: authorRole
            },
            author: `${authorName} (${authorRole})`,
            element: element || 'General Screen',
            selector: selector || null,
            category: category || 'Feedback',
            comment: comment || '',
            screenshot: screenshot || null,
            screen: screen || (req.headers['user-agent']?.includes('Mobile') ? 'Mobile' : 'Desktop'),
            port: PORT,
            url: url || req.headers.referer || `http://localhost:${PORT}`,
            ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1',
            telemetry: telemetry || {
                userAgent: req.headers['user-agent'] || 'Unknown',
                viewport: screen || 'Unknown'
            },
            status: 'OPEN',
            createdAt: new Date().toISOString()
        };

        // 1. Save to local data/reviews.json
        const localReviewsFile = path.join(__dirname, 'data', 'reviews.json');
        let localReviews = [];
        try {
            if (fs.existsSync(localReviewsFile)) {
                localReviews = JSON.parse(fs.readFileSync(localReviewsFile, 'utf-8'));
            }
        } catch (e) { localReviews = []; }
        localReviews.unshift(reviewData);
        fs.writeFileSync(localReviewsFile, JSON.stringify(localReviews, null, 2), 'utf-8');

        // 2. Direct Sync to Antigravity Control Centre config/review_feedbacks.json
        const sharedReviewsPath = path.join(__dirname, '..', 'app-dashboard', 'config', 'review_feedbacks.json');
        try {
            if (fs.existsSync(sharedReviewsPath)) {
                const sharedList = JSON.parse(fs.readFileSync(sharedReviewsPath, 'utf-8'));
                sharedList.unshift(reviewData);
                fs.writeFileSync(sharedReviewsPath, JSON.stringify(sharedList, null, 2), 'utf-8');
                console.log(`✅ [REVIEW SYNC] Review from "${authorName}" written to app-dashboard review_feedbacks.json`);
            }
        } catch (syncErr) {
            console.warn(`⚠️ [REVIEW SYNC] Shared sync notice:`, syncErr.message);
        }

        res.json({
            success: true,
            message: 'Feedback received and recorded in Antigravity Control Center!',
            review: reviewData
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * Auto-Sync Lead to Ezcards Platform & EspoCRM
 */
async function syncLeadToEzcardsAndEspo(contact, webhookUrl = '') {
    const ezcardsUrl = process.env.EZCARDS_API_URL || 'http://127.0.0.1:8000';
    let webhookResult = null;

    // Fire external Zapier/Make Webhook if provided
    if (webhookUrl && webhookUrl.startsWith('http')) {
        try {
            await fetch(webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ event: 'new_contact_scanned', contact })
            });
            console.log(`✅ [Webhook Sync] Contact "${contact.name}" pushed to ${webhookUrl}`);
            webhookResult = 'SUCCESS';
        } catch (webErr) {
            console.warn(`⚠️ [Webhook Sync] Failed to push to webhook:`, webErr.message);
            webhookResult = 'FAILED';
        }
    }

    try {
        const nameParts = (contact.name || '').trim().split(/\s+/);
        const firstName = nameParts[0] || 'Scanned';
        const lastName = nameParts.slice(1).join(' ') || (nameParts[0] ? '' : 'Contact');

        const payload = {
            first_name: firstName,
            last_name: lastName,
            company_name: contact.company || '',
            job_title: contact.title || '',
            email: contact.email || contact.secondaryEmail || '',
            phone: contact.phone || contact.workPhone || contact.whatsapp || '',
            website: contact.website || '',
            address: contact.address || [contact.city, contact.state, contact.pincode, contact.country].filter(Boolean).join(', '),
            notes: [contact.notes, contact.handwrittenNotes, contact.backSideDetails].filter(Boolean).join(' | '),
            lead_source: 'AI_CARD_SCANNER_PRO',
            utm_source: 'business_card_scanner_app',
            utm_campaign: 'in_person_scan'
        };

        const response = await fetch(`${ezcardsUrl}/api/v1/ezcards/v1/ocr-scan`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        console.log(`✅ [Ezcards Sync] Contact "${contact.name}" synced! Ezcards ID: ${result?.data?.id}, CRM: ${result?.data?.crm_sync_status}`);
        return { success: true, result, webhookResult };
    } catch (err) {
        console.warn(`⚠️ [Ezcards Sync] Notice: Could not sync "${contact.name}" to Ezcards:`, err.message);
        return { success: false, error: err.message, webhookResult };
    }
}

app.post('/api/contacts/check-duplicate', (req, res) => {
    try {
        const duplicates = storageService.findDuplicates(req.body, req.user || null);
        res.json({
            success: true,
            isDuplicate: duplicates.length > 0,
            count: duplicates.length,
            duplicates
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 8. CRM Dispatch Endpoint - Send scanned contact to configured CRMs
app.post('/api/crm/dispatch', async (req, res) => {
    try {
        const { contact, crmOptions } = req.body;
        if (!contact) {
            return res.status(400).json({ success: false, error: 'Contact data is required.' });
        }

        logger.info(`CRM dispatch request for contact: ${contact.name || 'Unknown'}`);

        const { results, errors } = await crmService.dispatch(contact, crmOptions);

        // Log results
        if (Object.keys(results).length > 0) {
            logger.info(`CRM dispatch successful for: ${Object.keys(results).join(', ')}`);
        }
        if (Object.keys(errors).length > 0) {
            logger.warn(`CRM dispatch had errors: ${Object.keys(errors).join(', ')}`);
        }

        res.json({
            success: Object.keys(errors).length === 0,
            results,
            errors,
            message: Object.keys(errors).length === 0
                ? 'Contact dispatched successfully to all selected CRMs'
                : 'Contact dispatched with some errors'
        });
    } catch (err) {
        logger.error('CRM dispatch error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 9. Test CRM Configuration Endpoint
app.get('/api/crm/test', async (req, res) => {
    try {
        const testContact = {
            name: 'Test User',
            email: 'test@example.com',
            phone: '+1234567890',
            company: 'Test Company',
            title: 'Test Position'
        };

        const { results, errors } = await crmService.dispatch(testContact);

        res.json({
            success: Object.keys(errors).length === 0,
            results,
            errors,
            message: Object.keys(errors).length === 0
                ? 'CRM configuration test successful'
                : 'CRM configuration test completed with errors'
        });
    } catch (err) {
        logger.error('CRM test error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/contacts/merge', async (req, res) => {
    try {
        const { existingId, contactData } = req.body;
        if (!existingId || !contactData) {
            return res.status(400).json({ success: false, error: 'existingId and contactData are required.' });
        }
        const webhookUrl = req.headers['x-webhook-url'] || '';
        const merged = storageService.mergeContacts(existingId, contactData, req.user || null);
        const syncResult = await syncLeadToEzcardsAndEspo(merged, webhookUrl);
        res.json({ 
            success: true, 
            contact: merged,
            ezcardsSynced: syncResult.success,
            crmStatus: syncResult.result?.data?.crm_sync_status || 'PENDING',
            webhookResult: syncResult.webhookResult
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/contacts', async (req, res) => {
    try {
        const webhookUrl = req.headers['x-webhook-url'] || '';
        const saved = storageService.saveContact(req.body, req.user || null);
        
        // Auto-sync to Ezcards & EspoCRM
        const syncResult = await syncLeadToEzcardsAndEspo(saved, webhookUrl);

        res.json({ 
            success: true, 
            contact: saved,
            ezcardsSynced: syncResult.success,
            crmStatus: syncResult.result?.data?.crm_sync_status || 'PENDING',
            webhookResult: syncResult.webhookResult
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Endpoint to sync all saved contacts to Ezcards & EspoCRM
app.post('/api/contacts/sync-all-ezcards', async (req, res) => {
    try {
        const webhookUrl = req.headers['x-webhook-url'] || '';
        const contacts = storageService.getAllContacts(req.user || null);
        let syncedCount = 0;
        let webhookCount = 0;
        for (const c of contacts) {
            const resSync = await syncLeadToEzcardsAndEspo(c, webhookUrl);
            if (resSync.success) syncedCount++;
            if (resSync.webhookResult === 'SUCCESS') webhookCount++;
        }
        res.json({ success: true, total: contacts.length, synced: syncedCount, webhooksFired: webhookCount });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.delete('/api/contacts/:id', (req, res) => {
    try {
        const result = storageService.deleteContact(req.params.id, req.user || null);
        res.json(result);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// --- WhatsApp Bot Endpoints ---
app.get('/api/whatsapp/status', (req, res) => {
    try {
        res.json({ success: true, status: getWhatsappService().getStatus() });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/whatsapp/logout', async (req, res) => {
    try {
        await getWhatsappService().logout();
        res.json({ success: true, message: 'Logged out successfully' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/contacts/export/csv', (req, res) => {
    try {
        const filterUserId = req.query.filterUserId || null;
        const csv = storageService.exportContactsCSV(req.user || null, filterUserId);
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="scanned_contacts.csv"');
        res.send(csv);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
app.get('/api/key', (req, res) => {
    const key = process.env.GEMINI_API_KEY || '';
    res.json({
        hasKey: !!key,
        maskedKey: key ? (key.slice(0, 6) + '...' + key.slice(-4)) : ''
    });
});

app.post('/api/key', (req, res) => {
    try {
        const { apiKey } = req.body;
        if (!apiKey) {
            return res.status(400).json({ success: false, error: 'API Key is required.' });
        }

        const trimmedKey = apiKey.trim();
        process.env.GEMINI_API_KEY = trimmedKey;

        const envPath = path.join(__dirname, '.env');
        let envContent = '';
        if (fs.existsSync(envPath)) {
            envContent = fs.readFileSync(envPath, 'utf8');
        }

        if (envContent.includes('GEMINI_API_KEY=')) {
            envContent = envContent.replace(/GEMINI_API_KEY=.*/g, `GEMINI_API_KEY=${trimmedKey}`);
        } else {
            envContent += `\nGEMINI_API_KEY=${trimmedKey}\n`;
        }

        fs.writeFileSync(envPath, envContent.trim() + '\n', 'utf8');

        res.json({
            success: true,
            hasKey: true,
            maskedKey: trimmedKey.slice(0, 6) + '...' + trimmedKey.slice(-4)
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Fallback to index.html
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Dual HTTP & Secure Mobile HTTPS Servers
const ipList = getLocalIpAddresses();

// 1. HTTP Server
http.createServer(app).listen(PORT, '0.0.0.0', () => {
    console.log(`\n======================================================`);
    console.log(`  🎴 Business Card Scanner App Hosted & Ready!`);
    console.log(`------------------------------------------------------`);
    console.log(`  🌐 Desktop HTTP:     http://localhost:${PORT}`);
    ipList.forEach(item => {
        console.log(`  🌐 LAN HTTP (${item.name}): http://${item.address}:${PORT}`);
    });
});

// 2. Secure Mobile HTTPS Server (For Physical Phone Camera permissions over Wi-Fi)
(async () => {
    try {
        const sslCreds = await sslService.getOrGenerateCert();
        if (sslCreds) {
            https.createServer({ key: sslCreds.key, cert: sslCreds.cert }, app).listen(HTTPS_PORT, '0.0.0.0', () => {
                console.log(`------------------------------------------------------`);
                console.log(`  🔒 Secure Mobile HTTPS (Physical Camera Enabled):`);
                console.log(`  🔒 HTTPS Local:      https://localhost:${HTTPS_PORT}`);
                ipList.forEach(item => {
                    console.log(`  🔒 LAN HTTPS (${item.name}): https://${item.address}:${HTTPS_PORT}`);
                });
                console.log(`======================================================\n`);
            });
        }
    } catch (sslErr) {
        console.warn(`⚠️ [SSL Startup] Notice: Could not start HTTPS listener:`, sslErr.message);
    }
})();
