const fs = require('fs');
const path = require('path');
const selfsigned = require('selfsigned');

const certDir = path.join(__dirname, '..', 'certs');
const certFile = path.join(certDir, 'cert.pem');
const keyFile = path.join(certDir, 'key.pem');

async function getOrGenerateCert() {
    try {
        if (!fs.existsSync(certDir)) {
            fs.mkdirSync(certDir, { recursive: true });
        }

        if (fs.existsSync(certFile) && fs.existsSync(keyFile)) {
            return {
                cert: fs.readFileSync(certFile, 'utf8'),
                key: fs.readFileSync(keyFile, 'utf8')
            };
        }

        console.log('🔒 [SSL Service] Generating self-signed SSL certificate for mobile HTTPS camera...');
        const pems = await selfsigned.generate([
            { name: 'commonName', value: 'EZ-Card-Scanner-Local' },
            { name: 'organizationName', value: 'EZ Card Scanner' }
        ], {
            days: 3650,
            algorithm: 'sha256',
            keySize: 2048
        });

        fs.writeFileSync(certFile, pems.cert, 'utf8');
        fs.writeFileSync(keyFile, pems.private, 'utf8');
        console.log('✅ [SSL Service] SSL Certificate generated successfully in /certs folder.');

        return {
            cert: pems.cert,
            key: pems.private
        };
    } catch (err) {
        console.error('❌ [SSL Service] Failed to generate/load SSL certificate:', err);
        return null;
    }
}

module.exports = {
    getOrGenerateCert
};
