const fs = require('fs');
const path = require('path');

const localValidityFile = path.join(__dirname, '..', 'data', 'app_validity.json');
const sharedValidityFile = path.join(__dirname, '..', '..', 'app-dashboard', 'config', 'app_validity.json');

function getValidity() {
    try {
        if (fs.existsSync(localValidityFile)) {
            return JSON.parse(fs.readFileSync(localValidityFile, 'utf-8'));
        }
    } catch (e) {}

    try {
        if (fs.existsSync(sharedValidityFile)) {
            const all = JSON.parse(fs.readFileSync(sharedValidityFile, 'utf-8'));
            if (all['business-card-scanner']) return all['business-card-scanner'];
        }
    } catch (e) {}

    return {
        enabled: false,
        status: 'unlimited',
        expiresAt: null,
        lockMessage: 'The pilot testing period for this demo has concluded.'
    };
}

function validityMiddleware(req, res, next) {
    const validity = getValidity();

    // If validity control is not active, allow request
    if (!validity || validity.enabled === false || validity.status === 'unlimited') {
        return next();
    }

    // Determine if expired or locked
    const now = Date.now();
    let isExpired = false;
    if (validity.status === 'locked') {
        isExpired = true;
    } else if (validity.expiresAt) {
        if (new Date(validity.expiresAt).getTime() <= now) {
            isExpired = true;
        }
    }

    if (!isExpired) {
        return next();
    }

    // 👑 SuperAdmin Bypass Check
    // If request has SuperAdmin auth token, allow through!
    if (req.user && req.user.role === 'superadmin') {
        return next();
    }
    // If request has query param ?role=superadmin, allow through to load and auto-login
    if (req.query.role === 'superadmin' || req.query.login === 'superadmin' || req.query.as === 'superadmin') {
        return next();
    }

    // Whitelist static asset files (css, js, images) needed by lock screen or auth
    const p = req.path;
    if (p.startsWith('/css/') || p.startsWith('/js/') || p.endsWith('.png') || p.endsWith('.svg') || p.endsWith('.ico') || p.endsWith('.woff2') || p.startsWith('/manifest.json')) {
        return next();
    }

    // Whitelist auth endpoints so SuperAdmin can log in
    if (p.startsWith('/api/auth/')) {
        return next();
    }

    // Whitelist reviews endpoint so testers can still submit feedback or ask for extension!
    if (p === '/api/reviews') {
        return next();
    }

    // For API calls, return 403 Forbidden with clear trial expired payload
    if (p.startsWith('/api/')) {
        return res.status(403).json({
            success: false,
            error: 'PILOT_EXPIRED',
            message: validity.lockMessage || 'The pilot testing period for this demo has concluded. Please contact the administrator.',
            expiresAt: validity.expiresAt,
            contactEmail: validity.contactEmail || 'chandrakantsathwara@gmail.com'
        });
    }

    // For Page Requests (HTML), render the high-end Lock Screen
    res.status(403).send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Pilot Testing Access Expired — EZ Business Card Scanner</title>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
    <style>
        :root {
            --bg: #0b0f19;
            --card-bg: #131b2e;
            --border: #23304b;
            --text-primary: #f8fafc;
            --text-muted: #94a3b8;
            --accent: #a855f7;
            --amber: #f59e0b;
            --rose: #f43f5e;
        }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            background-color: var(--bg);
            color: var(--text-primary);
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
        }
        .lock-container {
            max-width: 480px;
            width: 100%;
            background: var(--card-bg);
            border: 1px solid rgba(244, 63, 94, 0.4);
            box-shadow: 0 20px 40px rgba(0,0,0,0.6), 0 0 30px rgba(244, 63, 94, 0.15);
            border-radius: 24px;
            padding: 36px 28px;
            text-align: center;
            position: relative;
            overflow: hidden;
        }
        .lock-badge {
            width: 72px;
            height: 72px;
            margin: 0 auto 20px auto;
            border-radius: 20px;
            background: rgba(244, 63, 94, 0.12);
            border: 1px solid rgba(244, 63, 94, 0.3);
            display: flex;
            align-items: center;
            justify-content: center;
            color: var(--rose);
            font-size: 30px;
        }
        h1 {
            font-size: 20px;
            font-weight: 800;
            margin-bottom: 12px;
            color: #fff;
        }
        .desc {
            font-size: 13px;
            color: var(--text-muted);
            line-height: 1.6;
            margin-bottom: 24px;
        }
        .info-pill {
            background: rgba(15, 23, 42, 0.7);
            border: 1px solid var(--border);
            border-radius: 14px;
            padding: 14px;
            font-size: 12px;
            text-align: left;
            margin-bottom: 24px;
        }
        .info-row {
            display: flex;
            justify-content: space-between;
            margin-bottom: 6px;
        }
        .info-row:last-child { margin-bottom: 0; }
        .info-row span:first-child { color: var(--text-muted); }
        .info-row span:last-child { font-weight: 700; color: #fff; }
        .btn-group {
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            padding: 12px 20px;
            border-radius: 12px;
            font-size: 13px;
            font-weight: 700;
            text-decoration: none;
            cursor: pointer;
            transition: all 0.2s;
            border: none;
        }
        .btn-primary {
            background: linear-gradient(135deg, #a855f7, #6366f1);
            color: #fff;
        }
        .btn-primary:hover { opacity: 0.95; transform: translateY(-1px); }
        .btn-outline {
            background: transparent;
            color: var(--text-muted);
            border: 1px solid var(--border);
        }
        .btn-outline:hover { color: #fff; border-color: rgba(255,255,255,0.3); }
        .admin-link {
            font-size: 11px;
            color: #64748b;
            margin-top: 20px;
            display: inline-block;
            text-decoration: none;
        }
        .admin-link:hover { color: var(--accent); }
    </style>
</head>
<body>
    <div class="lock-container">
        <div class="lock-badge">
            <i class="fa-solid fa-lock"></i>
        </div>
        <h1>Pilot Testing Session Expired</h1>
        <p class="desc">${validity.lockMessage || 'The pilot testing period for this demo has concluded. Please contact the administrator to extend validity or provision enterprise access.'}</p>
        
        <div class="info-pill">
            <div class="info-row">
                <span>Application:</span>
                <span>EZ Business Card Scanner</span>
            </div>
            <div class="info-row">
                <span>Validity Status:</span>
                <span style="color: var(--rose);">🔒 Expired / Locked</span>
            </div>
            <div class="info-row">
                <span>Session Note:</span>
                <span>${validity.clientNote || 'External Pilot Access'}</span>
            </div>
        </div>

        <div class="btn-group">
            <a href="mailto:${validity.contactEmail || 'chandrakantsathwara@gmail.com'}?subject=EZ%20Card%20Scanner%20Pilot%20Extension%20Request" class="btn btn-primary">
                <i class="fa-solid fa-envelope"></i> Request Validity Extension
            </a>
            <a href="/?role=superadmin" class="btn btn-outline">
                👑 SuperAdmin Bypass
            </a>
        </div>

        <a href="https://antigravityappcontrol.duckdns.org" target="_blank" class="admin-link">
            ⚡ Managed via Antigravity Control Center
        </a>

        <!-- USER RIGHTS & PROPRIETARY NOTICE (Shiva's Blessings) -->
        <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--border); font-size: 11px; color: #94a3b8; line-height: 1.5; text-align: center;">
            <div style="font-weight: 700; color: #cbd5e1; margin-bottom: 4px; letter-spacing: 0.5px;">
                🕉️ User Rights & Proprietary Notice — <span style="color: #60a5fa;">Shiva's Blessings</span>
            </div>
            <p style="margin: 0; font-size: 10px; color: #64748b; line-height: 1.4;">
                All intellectual property, system architecture, and software rights are held under <strong>Shiva's Blessings</strong>. This trial deployment is strictly for evaluation under granted validity.
            </p>
            <div style="margin-top: 5px; font-size: 9px; color: #475569; font-family: monospace;">
                © 2026 Shiva's Blessings • All Rights Reserved
            </div>
        </div>
    </div>
</body>
</html>
    `);
}

module.exports = validityMiddleware;
