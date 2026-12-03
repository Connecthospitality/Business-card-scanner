const fs = require('fs');
const path = require('path');
const authService = require('./authService');

const dataDir = path.join(__dirname, '..', 'data');
const contactsFile = path.join(dataDir, 'contacts.json');

if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

if (!fs.existsSync(contactsFile)) {
    fs.writeFileSync(contactsFile, JSON.stringify([], null, 2), 'utf-8');
}

/**
 * Access Control Hierarchy Rules:
 * - User: Sees ONLY contacts where userId === currentUser.id
 * - Admin: Sees contacts where userId === currentUser.id OR userId is a User mapped to this Admin
 * - SuperAdmin: Sees ALL contacts system-wide
 */
function getAllContacts(currentUser = null, selectedFilterUserId = null) {
    try {
        const raw = fs.readFileSync(contactsFile, 'utf-8');
        let contacts = JSON.parse(raw);

        if (!currentUser) return contacts;

        const role = currentUser.role || 'user';
        const userOrgId = currentUser.orgId;
        const userOrgCode = currentUser.orgCode ? currentUser.orgCode.toUpperCase() : null;

        // 1. SuperAdmin: Full access across all organizations & users
        if (role === 'superadmin') {
            if (selectedFilterUserId) {
                contacts = contacts.filter(c => c.userId === selectedFilterUserId);
            }
            return contacts;
        }

        // 2. Admin: Full access within their own Organization
        if (role === 'admin') {
            const allUsers = authService.getAllUsers();
            const myOrgUserIds = new Set(
                allUsers
                    .filter(u => u.orgId === userOrgId || (userOrgCode && u.orgCode === userOrgCode) || u.adminId === currentUser.id)
                    .map(u => u.id)
            );
            myOrgUserIds.add(currentUser.id);

            contacts = contacts.filter(c => 
                (c.orgId && c.orgId === userOrgId) ||
                (c.orgCode && userOrgCode && c.orgCode.toUpperCase() === userOrgCode) ||
                myOrgUserIds.has(c.userId)
            );

            if (selectedFilterUserId && myOrgUserIds.has(selectedFilterUserId)) {
                contacts = contacts.filter(c => c.userId === selectedFilterUserId);
            }
            return contacts;
        }

        // 3. Regular User: Isolated to own contacts or organization contacts
        return contacts.filter(c => 
            c.userId === currentUser.id ||
            (c.orgId && c.orgId === userOrgId) ||
            (!c.userId && currentUser.id.includes('admin'))
        );
    } catch (err) {
        return [];
    }
}

function normalizePhone10(str) {
    if (!str) return '';
    const digits = String(str).replace(/[^0-9]/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function cleanName(str) {
    if (!str) return '';
    return str
        .toLowerCase()
        .replace(/\b(mr|mrs|ms|dr|er|prof|shri|smt|ca|advocate)\.?\s+/gi, '')
        .replace(/[^a-z0-9\s]/gi, '')
        .trim();
}

function findDuplicates(contactData, currentUser = null) {
    const contacts = getAllContacts(currentUser);
    const newPhone = normalizePhone10(contactData.phone || contactData.workPhone || contactData.whatsapp);
    const newWorkPhone = normalizePhone10(contactData.workPhone);
    const newEmail = (contactData.email || '').trim().toLowerCase();
    const rawName = (contactData.name || '').trim().toLowerCase();
    const cleanNewName = cleanName(contactData.name);
    const newComp = (contactData.company || '').trim().toLowerCase();

    const matches = [];

    for (const c of contacts) {
        if (contactData.id && c.id === contactData.id) continue;

        let matchReason = '';

        // 1. Phone match
        if (newPhone && newPhone.length >= 7) {
            const cPhone = normalizePhone10(c.phone);
            const cWork = normalizePhone10(c.workPhone);
            const cWa = normalizePhone10(c.whatsapp);
            if (cPhone === newPhone || cWork === newPhone || cWa === newPhone) {
                matchReason = `Phone Number Match (${contactData.phone || contactData.workPhone || contactData.whatsapp})`;
            }
        }

        // 2. Work phone match
        if (!matchReason && newWorkPhone && newWorkPhone.length >= 7) {
            const cWork = normalizePhone10(c.workPhone);
            const cPhone = normalizePhone10(c.phone);
            if (cWork === newWorkPhone || cPhone === newWorkPhone) {
                matchReason = `Work Phone Match (${contactData.workPhone})`;
            }
        }

        // 3. Email match
        if (!matchReason && newEmail && newEmail.length >= 5) {
            const cEmail = (c.email || '').trim().toLowerCase();
            const cSecEmail = (c.secondaryEmail || '').trim().toLowerCase();
            if (cEmail === newEmail || cSecEmail === newEmail) {
                matchReason = `Email Address Match (${contactData.email})`;
            }
        }

        // 4. Exact Name Match (even without company)
        if (!matchReason && cleanNewName && cleanNewName.length >= 4 && cleanNewName !== 'unnamed contact') {
            const cleanCName = cleanName(c.name);
            if (cleanCName === cleanNewName) {
                matchReason = `Full Name Match ("${c.name}")`;
            }
        }

        // 5. Name + Company Match
        if (!matchReason && rawName && newComp && rawName !== 'unnamed contact') {
            const cName = (c.name || '').trim().toLowerCase();
            const cComp = (c.company || '').trim().toLowerCase();
            if (cName === rawName && cComp === newComp) {
                matchReason = `Name & Company Match ("${c.name}" at "${c.company}")`;
            }
        }

        if (matchReason) {
            matches.push({
                ...c,
                matchReason
            });
        }
    }

    return matches;
}

function mergeContacts(existingId, newContactData, currentUser = null) {
    const contacts = getAllContacts(null);
    const existingIndex = contacts.findIndex(c => c.id === existingId);
    if (existingIndex < 0) {
        return saveContact(newContactData, currentUser);
    }

    const target = { ...contacts[existingIndex] };

    // Fill in or update empty fields
    if (!target.name || target.name === 'Unnamed Contact') target.name = newContactData.name || target.name;
    if (newContactData.title) target.title = newContactData.title;
    if (newContactData.company && (!target.company || target.company === '')) target.company = newContactData.company;
    if (newContactData.phone && !target.phone) target.phone = newContactData.phone;
    if (newContactData.workPhone && !target.workPhone) target.workPhone = newContactData.workPhone;
    if (newContactData.whatsapp && !target.whatsapp) target.whatsapp = newContactData.whatsapp;
    if (newContactData.email && !target.email) target.email = newContactData.email;
    if (newContactData.secondaryEmail && !target.secondaryEmail) target.secondaryEmail = newContactData.secondaryEmail;
    if (newContactData.website && !target.website) target.website = newContactData.website;
    if (newContactData.address && (!target.address || target.address.length < (newContactData.address || '').length)) {
        target.address = newContactData.address;
    }

    // Merge notes & handwritten remarks with timestamp
    const dateStamp = new Date().toLocaleDateString('en-GB');
    if (newContactData.handwrittenNotes) {
        target.handwrittenNotes = target.handwrittenNotes 
            ? `${target.handwrittenNotes}\n[Added ${dateStamp}]: ${newContactData.handwrittenNotes}`
            : newContactData.handwrittenNotes;
    }

    if (newContactData.backSideDetails) {
        target.backSideDetails = target.backSideDetails
            ? `${target.backSideDetails}\n[Backside ${dateStamp}]: ${newContactData.backSideDetails}`
            : newContactData.backSideDetails;
    }

    if (newContactData.note) {
        target.note = target.note 
            ? `${target.note}\n[Note ${dateStamp}]: ${newContactData.note}`
            : newContactData.note;
    }

    target.updatedAt = new Date().toISOString();
    contacts[existingIndex] = target;
    fs.writeFileSync(contactsFile, JSON.stringify(contacts, null, 2), 'utf-8');
    return target;
}

function saveContact(contactData, currentUser = null) {
    const contacts = getAllContacts(null);
    const userId = contactData.userId || (currentUser ? currentUser.id : 'usr_admin');
    const orgId = contactData.orgId || (currentUser ? currentUser.orgId : 'org_neemaya');
    const orgCode = contactData.orgCode || (currentUser ? currentUser.orgCode : 'NEEMAYA');

    const newContact = {
        id: contactData.id || `card_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        userId: userId,
        orgId: orgId,
        orgCode: orgCode,
        name: contactData.name || 'Unnamed Contact',
        title: contactData.title || '',
        company: contactData.company || '',
        phone: contactData.phone || '',
        workPhone: contactData.workPhone || '',
        whatsapp: contactData.whatsapp || '',
        email: contactData.email || '',
        secondaryEmail: contactData.secondaryEmail || '',
        website: contactData.website || '',
        address: contactData.address || '',
        handwrittenNotes: contactData.handwrittenNotes || '',
        backSideDetails: contactData.backSideDetails || '',
        tag: contactData.tag || 'Client',
        stage: contactData.stage || 'Lead',
        rating: contactData.rating || 'Warm',
        nextFollowUp: contactData.nextFollowUp || '',
        linkedin: contactData.linkedin || '',
        twitter: contactData.twitter || '',
        instagram: contactData.instagram || '',
        facebook: contactData.facebook || '',
        youtube: contactData.youtube || '',
        note: contactData.note || '',
        createdAt: contactData.createdAt || new Date().toISOString()
    };

    const existingIndex = contacts.findIndex(c => c.id === newContact.id);
    if (existingIndex >= 0) {
        contacts[existingIndex] = newContact;
    } else {
        contacts.unshift(newContact);
    }

    fs.writeFileSync(contactsFile, JSON.stringify(contacts, null, 2), 'utf-8');
    return newContact;
}

function deleteContact(id, currentUser = null) {
    let contacts = getAllContacts(null);
    const target = contacts.find(c => c.id === id);

    if (!target) return { success: false, error: 'Contact not found' };

    if (currentUser) {
        const role = currentUser.role || 'user';
        if (role === 'user' && target.userId !== currentUser.id) {
            return { success: false, error: 'Unauthorized to delete this contact' };
        }
        if (role === 'admin') {
            const allUsers = authService.getAllUsers();
            const mySubUserIds = new Set([currentUser.id, ...allUsers.filter(u => u.adminId === currentUser.id).map(u => u.id)]);
            if (!mySubUserIds.has(target.userId)) {
                return { success: false, error: 'Unauthorized to delete this contact' };
            }
        }
    }

    contacts = contacts.filter(c => c.id !== id);
    fs.writeFileSync(contactsFile, JSON.stringify(contacts, null, 2), 'utf-8');
    return { success: true };
}

function exportContactsCSV(currentUser = null, selectedFilterUserId = null) {
    const contacts = getAllContacts(currentUser, selectedFilterUserId);
    if (contacts.length === 0) return '';

    const headers = ['ID', 'User ID', 'Name', 'Title', 'Company', 'Phone', 'Work Phone', 'Email', 'Website', 'Address', 'Tag', 'Created At'];
    const rows = contacts.map(c => [
        `"${c.id}"`,
        `"${c.userId || ''}"`,
        `"${(c.name || '').replace(/"/g, '""')}"`,
        `"${(c.title || '').replace(/"/g, '""')}"`,
        `"${(c.company || '').replace(/"/g, '""')}"`,
        `"${(c.phone || '').replace(/"/g, '""')}"`,
        `"${(c.workPhone || '').replace(/"/g, '""')}"`,
        `"${(c.email || '').replace(/"/g, '""')}"`,
        `"${(c.website || '').replace(/"/g, '""')}"`,
        `"${(c.address || '').replace(/"/g, '""')}"`,
        `"${(c.tag || 'General').replace(/"/g, '""')}"`,
        `"${c.createdAt}"`
    ]);

    return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}

function getSystemStats() {
    const contacts = getAllContacts(null);
    const uniqueCompanies = new Set(contacts.map(c => c.company).filter(Boolean)).size;
    const uniqueEmails = new Set(contacts.map(c => c.email).filter(Boolean)).size;

    return {
        totalContacts: contacts.length,
        totalCompanies: uniqueCompanies,
        totalEmails: uniqueEmails,
        storageSizeKB: Math.round((fs.existsSync(contactsFile) ? fs.statSync(contactsFile).size : 0) / 1024)
    };
}

module.exports = {
    getAllContacts,
    saveContact,
    findDuplicates,
    mergeContacts,
    deleteContact,
    exportContactsCSV,
    getSystemStats
};
