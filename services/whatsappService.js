const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const ocrService = require('./ocrService');
const vcardService = require('./vcardService');
const storageService = require('./storageService');
const QRCode = require('qrcode');

let qrCodeDataUrl = null;
let clientReady = false;

const client = new Client({
    authStrategy: new LocalAuth({ dataPath: './data/whatsapp-auth' }),
    puppeteer: {
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    }
});

client.on('qr', async (qr) => {
    console.log('[WhatsApp Bot] New QR Code generated. Scan to link.');
    clientReady = false;
    try {
        qrCodeDataUrl = await QRCode.toDataURL(qr);
    } catch (err) {
        console.error('Failed to generate QR data URL:', err);
    }
});

client.on('ready', () => {
    console.log('[WhatsApp Bot] Client is ready and connected!');
    clientReady = true;
    qrCodeDataUrl = null;
});

client.on('disconnected', (reason) => {
    console.log('[WhatsApp Bot] Client was disconnected:', reason);
    clientReady = false;
});

client.on('message', async msg => {
    // Only process images
    if (msg.hasMedia) {
        try {
            const media = await msg.downloadMedia();
            if (media && media.mimetype && media.mimetype.startsWith('image/')) {
                // Reply acknowledging receipt
                await msg.reply('📸 Processing your business card... Please wait a few seconds.');
                
                const buffer = Buffer.from(media.data, 'base64');
                
                // Process with Gemini OCR
                const ocrResult = await ocrService.processImageOCR([buffer], 'eng');
                
                if (ocrResult && ocrResult.contact) {
                    const contact = ocrResult.contact;
                    
                    // Auto-tag lead source
                    contact.stage = 'Lead';
                    contact.notes = (contact.notes || '') + ' | Scanned via WhatsApp Bot';
                    
                    // Save to backend database
                    const savedContact = storageService.saveContact(contact, null);
                    
                    // Generate VCF string
                    const vcardString = vcardService.generateVCard(savedContact);
                    
                    // Generate VCF file attachment for WhatsApp
                    const vcfBase64 = Buffer.from(vcardString).toString('base64');
                    const fileName = `${(savedContact.name || 'Contact').replace(/[^a-zA-Z0-9]/g, '_')}.vcf`;
                    
                    const vcfMedia = new MessageMedia('text/vcard', vcfBase64, fileName);
                    
                    // Construct summary reply
                    let summary = `✅ *Scan Complete!*\n\n`;
                    summary += `👤 *Name:* ${savedContact.name || 'N/A'}\n`;
                    if (savedContact.company) summary += `🏢 *Company:* ${savedContact.company}\n`;
                    if (savedContact.phone) summary += `📱 *Phone:* ${savedContact.phone}\n`;
                    if (savedContact.email) summary += `✉️ *Email:* ${savedContact.email}\n`;
                    summary += `\nTap the VCF file below to save to your contacts.`;
                    
                    // Send summary text
                    await client.sendMessage(msg.from, summary);
                    // Send VCF attachment
                    await client.sendMessage(msg.from, vcfMedia);
                    
                } else {
                    await msg.reply('⚠️ Sorry, I could not extract any contact information from that image.');
                }
            }
        } catch (error) {
            console.error('[WhatsApp Bot] Error processing message:', error);
            await msg.reply('❌ An error occurred while processing the card. Please try again.');
        }
    } else {
        if (msg.body.toLowerCase() === 'ping') {
            msg.reply('pong! Send me a picture of a business card and I will scan it for you.');
        }
    }
});

// Start the client in the background without blocking the main server
setTimeout(() => {
    client.initialize().catch(err => {
        console.error('[WhatsApp Bot] Notice: WhatsApp bot delayed/skipped:', err.message);
    });
}, 3000);

module.exports = {
    getStatus: () => ({
        ready: clientReady,
        qr: qrCodeDataUrl
    }),
    logout: async () => {
        if (client) {
            clientReady = false;
            qrCodeDataUrl = null;
            await client.logout();
            await client.initialize(); // Reinitialize to get new QR
        }
    }
};
