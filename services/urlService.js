const axios = require('axios');
const cheerio = require('cheerio');
const ocrService = require('./ocrService');

/**
 * Scan a URL link (either a direct card image URL or a digital card / website profile link)
 */
async function processUrlLink(inputUrl) {
    let urlStr = inputUrl.trim();
    if (!urlStr.startsWith('http://') && !urlStr.startsWith('https://')) {
        urlStr = 'https://' + urlStr;
    }

    try {
        // Fetch HEAD or GET request to check content type
        const headRes = await axios.get(urlStr, {
            responseType: 'arraybuffer',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            },
            timeout: 10000
        });

        const contentType = headRes.headers['content-type'] || '';

        // Case 1: Direct Image URL
        if (contentType.startsWith('image/')) {
            const buffer = Buffer.from(headRes.data);
            const ocrResult = await ocrService.processImageOCR(buffer);
            return {
                type: 'image',
                sourceUrl: urlStr,
                contact: ocrResult.contact
            };
        }

        // Case 2: HTML Page / Digital Business Card / Website Profile
        const html = headRes.data.toString('utf-8');
        const $ = cheerio.load(html);

        const contact = {
            name: '',
            title: '',
            company: '',
            email: '',
            phone: '',
            website: urlStr,
            address: '',
            linkedin: '',
            twitter: '',
            note: `Scanned from web URL: ${urlStr}`
        };

        // Extract JSON-LD microdata if present
        $('script[type="application/ld+json"]').each((_, el) => {
            try {
                const data = JSON.parse($(el).html());
                const item = Array.isArray(data) ? data[0] : data;
                if (item && (item['@type'] === 'Person' || item['@type'] === 'Organization')) {
                    if (item.name) contact.name = item.name;
                    if (item.jobTitle) contact.title = item.jobTitle;
                    if (item.worksFor && item.worksFor.name) contact.company = item.worksFor.name;
                    if (item.email) contact.email = item.email;
                    if (item.telephone) contact.phone = item.telephone;
                    if (item.address) {
                        if (typeof item.address === 'string') contact.address = item.address;
                        else if (item.address.streetAddress) contact.address = `${item.address.streetAddress}, ${item.address.addressLocality || ''}`;
                    }
                }
            } catch (e) {
                // ignore invalid json-ld
            }
        });

        // OpenGraph & Meta Tags
        const ogTitle = $('meta[property="og:title"]').attr('content') || $('title').text();
        const ogDescription = $('meta[property="og:description"]').attr('content') || $('meta[name="description"]').attr('content') || '';
        const ogSiteName = $('meta[property="og:site_name"]').attr('content') || '';

        if (!contact.name && ogTitle) {
            contact.name = ogTitle.split('|')[0].split('-')[0].trim();
        }
        if (!contact.company && ogSiteName) {
            contact.company = ogSiteName;
        }

        // Search mailto: and tel: links
        $('a[href^="mailto:"]').each((_, el) => {
            if (!contact.email) {
                contact.email = $(el).attr('href').replace('mailto:', '').split('?')[0].trim();
            }
        });

        $('a[href^="tel:"]').each((_, el) => {
            if (!contact.phone) {
                contact.phone = $(el).attr('href').replace('tel:', '').trim();
            }
        });

        // Search Social Links
        $('a[href*="linkedin.com/in/"]').each((_, el) => {
            if (!contact.linkedin) contact.linkedin = $(el).attr('href');
        });
        $('a[href*="twitter.com/"], a[href*="x.com/"]').each((_, el) => {
            if (!contact.twitter) contact.twitter = $(el).attr('href');
        });

        // Body Text Parser Fallback if fields missing
        const bodyText = $('body').text();
        const parsedBody = ocrService.parseContactFromText(bodyText);

        if (!contact.email && parsedBody.email) contact.email = parsedBody.email;
        if (!contact.phone && parsedBody.phone) contact.phone = parsedBody.phone;
        if (!contact.title && parsedBody.title) contact.title = parsedBody.title;
        if (!contact.company && parsedBody.company) contact.company = parsedBody.company;

        return {
            type: 'webpage',
            sourceUrl: urlStr,
            contact
        };
    } catch (err) {
        console.error('URL Processing Error:', err);
        throw new Error('Failed to process URL link: ' + (err.message || 'Invalid or inaccessible URL'));
    }
}

module.exports = {
    processUrlLink
};
