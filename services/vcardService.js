/**
 * vCard Generator Service (vCard 3.0 Standard)
 */

function escapeVCardValue(value) {
    if (!value) return '';
    return value
        .replace(/\\/g, '\\\\')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;')
        .replace(/\n/g, '\\n');
}

function generateVCard(contact) {
    const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0'
    ];

    // Formatted Name & Name parts
    const fullName = contact.name || 'Scanned Contact';
    const nameParts = fullName.trim().split(/\s+/);
    let lastName = '';
    let firstName = '';
    let middleName = '';

    if (nameParts.length === 1) {
        firstName = nameParts[0];
    } else if (nameParts.length === 2) {
        firstName = nameParts[0];
        lastName = nameParts[1];
    } else if (nameParts.length > 2) {
        firstName = nameParts[0];
        middleName = nameParts.slice(1, -1).join(' ');
        lastName = nameParts[nameParts.length - 1];
    }

    lines.push(`FN:${escapeVCardValue(fullName)}`);
    lines.push(`N:${escapeVCardValue(lastName)};${escapeVCardValue(firstName)};${escapeVCardValue(middleName)};;;`);

    // Company / Organization
    if (contact.company) {
        lines.push(`ORG:${escapeVCardValue(contact.company)}`);
    }

    // Job Title
    if (contact.title) {
        lines.push(`TITLE:${escapeVCardValue(contact.title)}`);
    }

    // Phone Numbers
    if (contact.phone) {
        lines.push(`TEL;TYPE=CELL,VOICE:${escapeVCardValue(contact.phone)}`);
    }
    if (contact.workPhone && contact.workPhone !== contact.phone) {
        lines.push(`TEL;TYPE=WORK,VOICE:${escapeVCardValue(contact.workPhone)}`);
    }

    // Email
    if (contact.email) {
        lines.push(`EMAIL;TYPE=INTERNET,PREF:${escapeVCardValue(contact.email)}`);
    }
    if (contact.secondaryEmail && contact.secondaryEmail !== contact.email) {
        lines.push(`EMAIL;TYPE=INTERNET:${escapeVCardValue(contact.secondaryEmail)}`);
    }

    // Website / URL
    if (contact.website) {
        let url = contact.website;
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            url = 'https://' + url;
        }
        lines.push(`URL:${escapeVCardValue(url)}`);
    }

    // Address
    if (contact.address || contact.city || contact.state || contact.pincode || contact.country) {
        const street = escapeVCardValue(contact.street || contact.address || '');
        const city = escapeVCardValue(contact.city || '');
        const state = escapeVCardValue(contact.state || '');
        const zip = escapeVCardValue(contact.pincode || contact.zip || '');
        const country = escapeVCardValue(contact.country || '');
        lines.push(`ADR;TYPE=WORK:;;${street};${city};${state};${zip};${country}`);
    }

    // WhatsApp
    if (contact.whatsapp && contact.whatsapp !== contact.phone) {
        lines.push(`TEL;TYPE=CELL,MSG:${escapeVCardValue(contact.whatsapp)}`);
    }

    // Social Links
    if (contact.linkedin) {
        lines.push(`X-SOCIALPROFILE;TYPE=linkedin:${escapeVCardValue(contact.linkedin)}`);
    }
    if (contact.twitter) {
        lines.push(`X-SOCIALPROFILE;TYPE=twitter:${escapeVCardValue(contact.twitter)}`);
    }

    // Note / Meta (Structured with Handwritten Remarks & Back Details)
    const noteParts = [];
    if (contact.handwrittenNotes) {
        noteParts.push(`✍️ Handwritten Notes: ${contact.handwrittenNotes}`);
    }
    if (contact.backSideDetails) {
        noteParts.push(`📄 Back Details: ${contact.backSideDetails}`);
    }
    if (contact.tags && Array.isArray(contact.tags) && contact.tags.length > 0) {
        noteParts.push(`🏷️ Tags: ${contact.tags.join(', ')}`);
    }
    if (contact.notes && !noteParts.some(p => p.includes(contact.notes))) {
        noteParts.push(contact.notes);
    }
    if (noteParts.length === 0) {
        noteParts.push(`Scanned via AI Business Card Scanner on ${new Date().toLocaleDateString()}`);
    }

    lines.push(`NOTE:${escapeVCardValue(noteParts.join('\n'))}`);

    lines.push('END:VCARD');

    return lines.join('\r\n');
}

/**
 * Generate a multi-contact batch vCard (.vcf)
 */
function generateBatchVCard(contacts = []) {
    if (!Array.isArray(contacts) || contacts.length === 0) return '';
    return contacts.map(c => generateVCard(c)).join('\r\n\r\n');
}

module.exports = {
    generateVCard,
    generateBatchVCard
};
