const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const databaseService = require('../src/services/databaseService');

const dataDir = path.join(__dirname, '..', 'data');
const orgsFile = path.join(dataDir, 'organizations.json');

function ensureDefaultOrgsExist() {
    let orgs = [];
    if (fs.existsSync(orgsFile)) {
        try {
            orgs = JSON.parse(fs.readFileSync(orgsFile, 'utf-8'));
        } catch (e) {
            orgs = [];
        }
    }

    let updated = false;

    // 1. Neemaya Hospitality Group
    if (!orgs.some(o => o.code === 'NEEMAYA')) {
        orgs.push({
            id: 'org_neemaya',
            name: 'Neemaya Hospitality Group',
            code: 'NEEMAYA',
            status: 'active',
            createdAt: new Date().toISOString()
        });
        updated = true;
    }

    // 2. EZCards Corporate
    if (!orgs.some(o => o.code === 'EZCARDS')) {
        orgs.push({
            id: 'org_ezcards',
            name: 'EZCards Enterprise',
            code: 'EZCARDS',
            status: 'active',
            createdAt: new Date().toISOString()
        });
        updated = true;
    }

    if (updated || !fs.existsSync(orgsFile)) {
        fs.writeFileSync(orgsFile, JSON.stringify(orgs, null, 2), 'utf-8');
    }
}

// Run on module load
ensureDefaultOrgsExist();

function hashPassword(password) {
    const salt = 'ez_card_scanner_salt_2026';
    return crypto.scryptSync(password, salt, 64).toString('hex');
}

function getAllUsers() {
    // This is kept for compatibility but now uses database
    const users = databaseService.getAllUsers();
    // Convert database format to match expected JSON format
    return users.map(user => ({
        id: user.id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        passwordHash: user.password_hash,
        role: user.role,
        adminId: user.admin_id,
        orgId: user.org_id,
        orgCode: user.org_code,
        status: user.status,
        createdAt: user.created_at
    }));
}

function getAllOrganizations() {
    // This is kept for compatibility but now uses database
    const orgs = databaseService.getAllOrganizations();
    // Convert database format to match expected JSON format
    return orgs.map(org => ({
        id: org.id,
        name: org.name,
        code: org.code,
        status: org.status,
        createdAt: org.created_at
    }));
}

function getAllOrganizations() {
    // This is kept for compatibility but now uses database
    const orgs = databaseService.getAllOrganizations();
    // Convert database format to match expected JSON format
    return orgs.map(org => ({
        id: org.id,
        name: org.name,
        code: org.code,
        status: org.status,
        createdAt: org.created_at
    }));
}

function getAllOrganizations() {
    // This is kept for compatibility but now uses database
    const orgs = databaseService.getAllOrganizations();
    // Convert database format to match expected JSON format
    return orgs.map(org => ({
        id: org.id,
        name: org.name,
        code: org.code,
        status: org.status,
        createdAt: org.created_at
    }));
}

function saveUsers(users) {
    // This is now a no-op since we use database
    // Keeping for compatibility
}

function getSessions() {
    // This is kept for compatibility but now uses database
    // In practice, we'd implement this with database queries
    return {};
}

function saveSessions(sessions) {
    // This is now a no-op since we use database
    // Keeping for compatibility
}

function registerUser({ name, email, mobile, password, role = 'user', adminId = null, orgCode = null, orgId = null }) {
    throw new Error('Public registration is disabled. Please log in with test user (123456) or admin (admin@123).');
}

function loginUser({ email, password, orgCode }) {
    // Ensure default users exist in database
    ensureDefaultUsersExist();

    const users = getAllUsers();
    const input = (email || '').toLowerCase().trim();
    const cleanPass = (password || '').trim();

    // 1. Direct standard matching for Super Admin User (superadmin / superadmin123)
    if ((input === 'superadmin' || input === 'super admin' || input === 'chandrakantsathwara@gmail.com') && (cleanPass === 'superadmin123' || cleanPass === 'admin123')) {
        let superAdmin = users.find(u => u.role === 'superadmin' || u.email === 'chandrakantsathwara@gmail.com');
        if (!superAdmin) {
            superAdmin = {
                id: 'usr_superadmin',
                name: 'Chandrakant Sathwara (Super Admin)',
                email: 'chandrakantsathwara@gmail.com',
                role: 'superadmin',
                orgCode: 'GLOBAL',
                status: 'active'
            };
        }
        const token = createSession(superAdmin.id);
        const { passwordHash, ...userSafe } = superAdmin;
        return { token, user: userSafe };
    }

    // 2. Direct standard matching for Test User (user: test user / password: 123456)
    if ((input === 'test user' || input === 'testuser' || input === 'user' || input === 'testuser@ezcards.local') && (cleanPass === '123456' || cleanPass === 'user123')) {
        let testUser = users.find(u => u.id === 'usr_test_user' || u.email === 'testuser@ezcards.local');
        if (!testUser) {
            testUser = {
                id: 'usr_test_user',
                name: 'Test User',
                email: 'testuser@ezcards.local',
                role: 'user',
                orgCode: 'EZCARDS',
                status: 'active'
            };
        }
        const token = createSession(testUser.id);
        const { passwordHash, ...userSafe } = testUser;
        return { token, user: userSafe };
    }

    // 3. Direct standard matching for Admin User (admin user: admin / password: admin@123)
    if ((input === 'admin' || input === 'admin@ezcards.local') && cleanPass === 'admin@123') {
        let adminUser = users.find(u => u.id === 'usr_admin' || u.email === 'admin@ezcards.local');
        if (!adminUser) {
            adminUser = {
                id: 'usr_admin',
                name: 'Test Admin',
                email: 'admin@ezcards.local',
                role: 'admin',
                orgCode: 'EZCARDS',
                status: 'active'
            };
        }
        const token = createSession(adminUser.id);
        const { passwordHash, ...userSafe } = adminUser;
        return { token, user: userSafe };
    }

    // Fallback general lookup
    const hash = hashPassword(password);
    const user = users.find(u =>
        (u.email.toLowerCase() === input || (u.name && u.name.toLowerCase() === input)) &&
        u.passwordHash === hash
    );
    if (!user) {
        throw new Error('Invalid credentials. Use: superadmin (superadmin123), admin (admin@123), or test user (123456).');
    }

    if (user.status !== 'active') {
        throw new Error('Account deactivated.');
    }

    const token = createSession(user.id);
    const { passwordHash, ...userSafe } = user;
    return { token, user: userSafe };
}

function createSession(userId) {
    return databaseService.createSession(userId);
}

function verifySession(token) {
    const session = databaseService.getSession(token);
    if (!session) return null;

    // Convert database format to match expected format
    return {
        id: session.id,
        name: session.name,
        email: session.email,
        mobile: session.mobile,
        role: session.role,
        adminId: session.admin_id,
        orgId: session.org_id,
        orgCode: session.org_code,
        status: session.status
    };
}

function logoutSession(token) {
    databaseService.deleteSession(token);
}

function updateUserMapping({ userId, role, adminId, orgCode, orgId, status }) {
    const users = getAllUsers();
    const target = users.find(u => u.id === userId);
    if (!target) throw new Error('User not found');

    if (role && ['superadmin', 'admin', 'user'].includes(role)) target.role = role;
    if (adminId !== undefined) target.adminId = adminId;
    if (orgCode) target.orgCode = orgCode.toUpperCase().trim();
    if (orgId) target.orgId = orgId;
    if (status && ['active', 'suspended'].includes(status)) target.status = status;

    // Update in database
    databaseService.updateUser(userId, {
        role: target.role,
        adminId: target.adminId,
        orgCode: target.orgCode,
        orgId: target.orgId,
        status: target.status
    });

    const { passwordHash, ...userSafe } = target;
    return userSafe;
}

function deleteUserAccount(userId) {
    if (userId === 'usr_superadmin') throw new Error('Cannot delete root SuperAdmin account.');
    const result = databaseService.deleteUser(userId);
    return { success: result.changes > 0 };
}

function mergeUserData(sourceUserId, targetUserId) {
    // This would need to be implemented with database operations
    // For now, we'll keep the JSON file version for compatibility
    let contacts = [];
    const contactsFile = path.join(dataDir, 'contacts.json');
    if (fs.existsSync(contactsFile)) {
        try {
            contacts = JSON.parse(fs.readFileSync(contactsFile, 'utf-8'));
        } catch (e) {}
    }

    let mergedCount = 0;
    contacts.forEach(c => {
        if (c.createdBy === sourceUserId || c.userId === sourceUserId) {
            c.userId = targetUserId;
            mergedCount++;
        }
    });

    fs.writeFileSync(contactsFile, JSON.stringify(contacts, null, 2), 'utf-8');
    return { success: true, mergedCount };
}

function purgeUserData(userId) {
    // This would need to be implemented with database operations
    // For now, we'll keep the JSON file version for compatibility
    let contacts = [];
    const contactsFile = path.join(dataDir, 'contacts.json');
    if (fs.existsSync(contactsFile)) {
        try {
            contacts = JSON.parse(fs.readFileSync(contactsFile, 'utf-8'));
        } catch (e) {
            contacts = [];
        }
    }

    const initialLen = contacts.length;
    contacts = contacts.filter(c => c.userId !== userId);

    fs.writeFileSync(contactsFile, JSON.stringify(contacts, null, 2), 'utf-8');
    return { success: true, purgedCount: initialLen - contacts.length };
}

// Ensure default users exist in database
function ensureDefaultUsersExist() {
    ensureDefaultOrgsExist();

    // Check if we need to create default users
    const existingUsers = databaseService.getAllUsers();
    if (existingUsers.length === 0) {
        // Create default users
        const defaultSuperAdminHash = hashPassword('superadmin123');
        const defaultAdminHash = hashPassword('admin123');
        const defaultUserHash = hashPassword('user123');
        const defaultTestUserHash = hashPassword('123456');
        const defaultTestAdminHash = hashPassword('admin@123');

        // Default Test User (User: test user / Password: 123456)
        databaseService.createUser({
            id: 'usr_test_user',
            name: 'Test User',
            email: 'testuser@ezcards.local',
            mobile: '+91-9876543210',
            password_hash: defaultTestUserHash,
            role: 'user',
            admin_id: 'usr_admin',
            org_id: 'org_ezcards',
            org_code: 'EZCARDS',
            status: 'active'
        });

        // Default Test Admin (Admin: admin / Password: admin@123)
        databaseService.createUser({
            id: 'usr_admin',
            name: 'Test Admin',
            email: 'admin@ezcards.local',
            mobile: '+91-9876543211',
            password_hash: defaultTestAdminHash,
            role: 'admin',
            admin_id: null,
            org_id: 'org_ezcards',
            org_code: 'EZCARDS',
            status: 'active'
        });

        // 1. Ensure SuperAdmin (Chandrakant Sathwara - Global Access)
        databaseService.createUser({
            id: 'usr_superadmin',
            name: 'Chandrakant Sathwara (Super Admin)',
            email: 'chandrakantsathwara@gmail.com',
            mobile: '+91-9876543212',
            password_hash: defaultSuperAdminHash,
            role: 'superadmin',
            admin_id: null,
            org_id: 'org_neemaya',
            org_code: 'NEEMAYA',
            status: 'active'
        });

        // 2. Ensure Org Admin (Neemaya)
        databaseService.createUser({
            id: 'usr_admin_neemaya',
            name: 'Neemaya Hospitality Admin',
            email: 'admin@neemaya.local',
            mobile: '+91-9000000001',
            password_hash: defaultAdminHash,
            role: 'admin',
            admin_id: 'usr_superadmin',
            org_id: 'org_neemaya',
            org_code: 'NEEMAYA',
            status: 'active'
        });

        // 3. Ensure Org User (Neemaya)
        databaseService.createUser({
            id: 'usr_user_neemaya',
            name: 'Neemaya Field Staff',
            email: 'user@neemaya.local',
            mobile: '+91-9000000002',
            password_hash: defaultUserHash,
            role: 'user',
            admin_id: 'usr_admin_neemaya',
            org_id: 'org_neemaya',
            org_code: 'NEEMAYA',
            status: 'active'
        });

        // 4. Ensure Org Admin (EZCards)
        databaseService.createUser({
            id: 'usr_admin_ezcards',
            name: 'EZCards Enterprise Admin',
            email: 'admin@ezcards.local',
            mobile: '+91-9000000003',
            password_hash: defaultAdminHash,
            role: 'admin',
            admin_id: 'usr_superadmin',
            org_id: 'org_ezcards',
            org_code: 'EZCARDS',
            status: 'active'
        });
    }
}

// Initialize default data on module load
ensureDefaultUsersExist();

function createOrganization(orgData) {
    const org = databaseService.createOrganization(orgData);
    return {
        id: org.id,
        name: org.name,
        code: org.code,
        status: org.status,
        createdAt: org.created_at
    };
}

module.exports = {
    getAllUsers,
    getAllOrganizations,
    createOrganization,
    registerUser,
    loginUser,
    verifySession,
    logoutSession,
    updateUserMapping,
    deleteUserAccount,
    mergeUserData,
    purgeUserData
};