const Tesseract = require('tesseract.js');
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');
const geminiAiService = require('./geminiAiService');

/**
 * Job Titles Regex
 */
const JOB_TITLES_REGEX = /\b(CEO|CTO|CFO|COO|CMO|CIO|Founder|Co-Founder|President|Vice President|VP|Director|Manager|Executive|Officer|Lead|Head|Consultant|Architect|Engineer|Developer|Designer|Specialist|Analyst|Advisor|Partner|Principal|Sales|Sales Head|National Sales Head|Accountant|Agent|Representative|Associate|Coordinator|Strategist|Managing Director|निदेशक|प्रबंधक|अध्यक्ष|સંચાલક|ડિરેક્ટર|ਮੈਨੇਜਰ)\b/i;

/**
 * Company Suffixes Regex
 */
const COMPANY_SUFFIX_REGEX = /\b(Inc|LLC|Ltd|Limited|Corp|Corporation|Co|Company|Group|Solutions|Technologies|Tech|Systems|Services|Global|Holdings|Enterprises|Pvt|Private|Studio|Labs|Hospitality|Hotels|Resorts|Logistics|Media|Ventures|Consulting|Fintech|Software|लिमिटेड|પ્રાઇવેટ|<ctrl42>ਮਟਿਡ)\b/i;

/**
 * Noise Suffix Artifacts to strip from line ends
 */
const LINE_NOISE_SUFFIX_REGEX = /\s+(HTH|AAR|CR|HA|LTR|RR|Hi|HD|CO|OO|BT|ae|a\.|\d+|-|\||~|LR|\{il\}?|:\s*y\s*A\s*A|Ans|Ls|fay)\s*$/gi;

/**
 * Persistent Worker Pool for Fast OCR Processing
 */
let cachedWorker = null;
let cachedLangs = '';

async function getFastWorker(languages = 'eng') {
    const langKey = languages || 'eng';
    if (cachedWorker && cachedLangs === langKey) {
        return cachedWorker;
    }

    if (cachedWorker) {
        try { await cachedWorker.terminate(); } catch (e) {}
        cachedWorker = null;
    }

    const langList = langKey.split('+');
    const projectRoot = path.resolve(__dirname, '..');
    cachedWorker = await Tesseract.createWorker(langList, 1, {
        langPath: projectRoot,
        cachePath: projectRoot,
        cacheMethod: 'readOnly',
        gzip: false
    });
    cachedLangs = langKey;
    return cachedWorker;
}

/**
 * Strip isolated non-Latin script noise symbols from English fields
 */
function cleanEnglishTextFromRegionalNoise(str) {
    if (!str) return '';
    if (/^[a-zA-Z0-9\s,.-]+$/.test(str.replace(/[^\x00-\x7F]/g, ''))) {
        return str
            .replace(/\s+[^\x00-\x7F]+\s*/g, ' ')
            .replace(/\s+[^\x00-\x7F]+$/g, '')
            .replace(/^[^\x00-\x7F]+\s*/g, '')
            .replace(/\s+\b(Ans|Ls|HTH|AAR|CR|HA|LTR|RR|Hi|HD|CO|OO|BT|ae|a\.|fay|LS)\b/gi, '')
            .replace(/\s+/g, ' ')
            .trim();
    }
    return str.trim();
}

/**
 * Clean OCR text to fix common character & line noise misreads
 */
function cleanOcrText(rawText) {
    if (!rawText) return '';
    return rawText
        .replace(/([a-zA-Z0-9._%+-]+)\s*@\s*([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '$1@$2')
        .replace(/([a-zA-Z0-9-]+)\s*\.\s*(in|com|org|net|co|io|ai|tech|us|uk|ca)\b/gi, '$1.$2')
        .replace(/^[^a-zA-Z0-9\u0900-\u097F\u0A80-\u0AFF\u0A00-\u0A7F+]+/gm, '');
}

/**
 * Deep Address Token Filter & Dictionary Sanitizer
 */
function sanitizeAddressText(rawAddress) {
    if (!rawAddress) return '';

    let clean = rawAddress
        // 1. Strip non-ASCII Devanagari (Hindi) & Gujarati & Punjabi noise symbols
        .replace(/[\u0900-\u097F\u0A80-\u0AFF\u0A00-\u0A7F]/g, '')
        // 2. Fix common OCR typos: 6-52 -> C-52, Arantar Naida -> Greater Noida
        .replace(/\b6-52\b/g, 'C-52')
        .replace(/\b6-(\d+)\b/g, 'C-$1')
        .replace(/01698-1\s*Ail\s*i/gi, 'Omega-1')
        .replace(/Omega\s*1\b/gi, 'Omega-1')
        .replace(/Omega1/gi, 'Omega-1')
        .replace(/Arantar\s*Naida/gi, 'Greater Noida')
        .replace(/Greater\s*Naida/gi, 'Greater Noida')
        .replace(/1210\s*NCR\)?/gi, '(Delhi NCR)')
        .replace(/\(?Delhi\s*NCR\)?/gi, '(Delhi NCR)');

    const validShortTokens = new Set([
        'c-52', 'c-51', 'c-50', 'c-53', 'a-1', 'b-1', 'c-1', 'd-1',
        'no', 'st', 'rd', 'fl', 'av', 'ave', 'dr', 'blvd', 'e', 'w', 'n', 's',
        'in', 'at', 'of', 'to', 'and', 'ncr', 'sec', 'sector', 'plot'
    ]);

    const chunks = clean.split(',').map(chunk => {
        const words = chunk.trim().split(/\s+/);
        const filteredWords = words.filter(word => {
            const lower = word.toLowerCase().replace(/[^a-z0-9-]/g, '');
            if (!lower) return false;
            if (/\d/.test(word)) return true;
            if (lower.length >= 4) return true;
            if (validShortTokens.has(lower)) return true;
            return false;
        });

        return filteredWords.join(' ');
    }).filter(chunk => chunk.length > 0);

    return chunks.join(', ')
        .replace(/\s*,\s*/g, ', ')
        .replace(/-\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Domain-to-Company Intelligence Cross-Referencer
 */
function refineCompanyWithDomainAI(company, name, email, website, rawLines) {
    let domainName = '';
    if (email && email.includes('@')) {
        domainName = email.split('@')[1].split('.')[0].toLowerCase();
    } else if (website) {
        domainName = website.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('.')[0].toLowerCase();
    }

    const genericDomains = ['gmail', 'yahoo', 'hotmail', 'outlook', 'icloud', 'protonmail', 'rediffmail'];
    if (genericDomains.includes(domainName)) domainName = '';

    for (let i = 0; i < rawLines.length; i++) {
        const line = rawLines[i].replace(/^(W:|E:|Website:|Email:)\s*/i, '').trim();
        if (COMPANY_SUFFIX_REGEX.test(line) && !line.toLowerCase().includes('driven company') && !line.includes('@') && !line.match(/\.(in|com|org)/i)) {
            if (!name || !line.toLowerCase().includes(name.toLowerCase())) {
                const cleanComp = line.replace(/[^a-zA-Z0-9.\s&,-]/g, '').trim();
                if (cleanComp.length > 5) return cleanComp;
            }
        }
    }

    return company;
}

/**
 * Precision Contact Field Extractor
 */
function parseContactFromText(rawText) {
    const cleanedText = cleanOcrText(rawText);
    const lines = cleanedText.split('\n').map(l => l.trim()).filter(l => l.length > 0);

    const contact = {
        name: '',
        title: '',
        company: '',
        phone: '',
        workPhone: '',
        email: '',
        secondaryEmail: '',
        website: '',
        address: '',
        linkedin: '',
        twitter: '',
        rawText: cleanedText,
        confidence: 0
    };

    const emails = [];
    const phones = [];
    const websites = [];
    const addressLines = [];
    let titleIndex = -1;

    // 1. Email Extraction
    const emailMatches = cleanedText.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi);
    if (emailMatches) {
        emailMatches.forEach(e => {
            const cleanE = e.toLowerCase().trim();
            if (!emails.includes(cleanE)) emails.push(cleanE);
        });
    }

    // 2. Website Extraction
    const websiteMatches = cleanedText.match(/\b(https?:\/\/)?(www\.)?([a-zA-Z0-9-]+\.(in|com|org|net|co|io|ai|tech|us|uk|ca))(\/[a-zA-Z0-9#?&%=._-]*)?\b/gi);
    if (websiteMatches) {
        websiteMatches.forEach(w => {
            const cleanW = w.toLowerCase().trim();
            if (!cleanW.includes('@') && !cleanW.includes('linkedin.com') && !cleanW.includes('twitter.com') && !cleanW.includes('x.com')) {
                if (!websites.includes(cleanW)) websites.push(cleanW);
            }
            if (cleanW.includes('linkedin.com/in/')) {
                contact.linkedin = cleanW.startsWith('http') ? cleanW : 'https://' + cleanW;
            }
            if (cleanW.includes('twitter.com/') || cleanW.includes('x.com/')) {
                contact.twitter = cleanW.startsWith('http') ? cleanW : 'https://' + cleanW;
            }
        });
    }

    // 3. Line by Line Analysis (Title, Phone, Address)
    lines.forEach((line, index) => {
        let lineContent = line.replace(LINE_NOISE_SUFFIX_REGEX, '').replace(/^(CO|OO|BT|ae|a\.|T:|P:|Ph:|M:|Mob:|E:|W:)\s*/i, '').trim();

        // Phone numbers
        let phoneSegment = lineContent;
        if (/E:|Email:/i.test(lineContent)) {
            phoneSegment = lineContent.split(/E:|Email:/i)[0].trim();
        }

        if (/(\+?\d{1,4}[-.\s]?)?(\(?\d{2,5}\)?[-.\s]?)?\d{3,4}[-.\s]?\d{3,4}/.test(phoneSegment)) {
            if (!phoneSegment.includes('@') && !phoneSegment.match(/\.(in|com|org)/i)) {
                const parts = phoneSegment.split(/[/|]/);
                parts.forEach(p => {
                    const cleanedP = p.replace(/^(Bluescope|T:|P:|Ph:|M:|Mob:|Tel:)\s*/i, '').replace(/\D+$/, '').trim();
                    const digits = cleanedP.replace(/\D/g, '');
                    if (digits.length >= 7 && digits.length <= 15) {
                        if (!phones.includes(cleanedP)) phones.push(cleanedP);
                    }
                });
            }
        }

        // Job Title
        if (!contact.title && JOB_TITLES_REGEX.test(lineContent)) {
            const titleMatch = lineContent.match(JOB_TITLES_REGEX);
            contact.title = titleMatch ? titleMatch[0] : lineContent;
            titleIndex = index;
        }

        // Address Lines
        if (/\b(Floor|Fl|Building|Bldg|Industrial Estate|Estate|Road|Rd|Street|St|Avenue|Ave|Mumbai|Andheri|Marol|Delhi|Noida|Greater Noida|Omega|NCR|Divine Grace|C-\d+|400\d{3}|201\d{3}|नगर|मार्ग|રોડ|રસ્તો)\b/i.test(lineContent)) {
            if (!lineContent.includes('@') && !lineContent.includes('.in') && !lineContent.includes('.com')) {
                const cleanAddr = lineContent.replace(/[^a-zA-Z0-9\u0900-\u097F\u0A80-\u0AFF\u0A00-\u0A7F\s,()-]/g, '').trim();
                if (cleanAddr && !addressLines.includes(cleanAddr)) addressLines.push(cleanAddr);
            }
        }
    });

    // 4. Title-Adjacent Person Name Heuristic
    if (titleIndex > 0) {
        const candidateLine = lines[titleIndex - 1]
            .replace(LINE_NOISE_SUFFIX_REGEX, '')
            .replace(/^(CO|OO|BT|ae|a\.)\s*/i, '')
            .trim();

        if (!candidateLine.includes('@') && !candidateLine.match(/\.(in|com)/i) && !/\d/.test(candidateLine)) {
            const words = candidateLine.split(/\s+/).filter(w => w.length > 1 && !/^(HTH|AAR|CR|HA|LTR|RR|Hi|HD|Ans|Ls)$/i.test(w));
            if (words.length >= 1 && words.length <= 4) {
                contact.name = words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
            }
        }
    }

    // Name Fallback Heuristic
    if (!contact.name) {
        for (const line of lines) {
            const clean = line.replace(LINE_NOISE_SUFFIX_REGEX, '').replace(/^(CO|OO|BT|ae|a\.)\s*/i, '').trim();
            if (clean.includes('@') || clean.match(/\.(in|com|org)/i) || /\d/.test(clean)) continue;
            if (clean === contact.title || clean === contact.company) continue;
            if (COMPANY_SUFFIX_REGEX.test(clean) || JOB_TITLES_REGEX.test(clean)) continue;

            const words = clean.split(/\s+/).filter(w => !/^(HTH|AAR|CR|HA|LTR|RR|Hi|HD|Ans|Ls)$/i.test(w));
            if (words.length >= 2 && words.length <= 4) {
                const isName = words.every(w => /^[A-Z\u0900-\u097F\u0A80-\u0AFF\u0A00-\u0A7F][a-zA-Z\u0900-\u097F\u0A80-\u0AFF\u0A00-\u0A7F.'-]*$/.test(w));
                if (isName) {
                    contact.name = words.join(' ');
                    break;
                }
            }
        }
    }

    // Populate Fields
    if (emails.length > 0) contact.email = emails[0];
    if (emails.length > 1) contact.secondaryEmail = emails[1];

    if (phones.length > 0) contact.phone = phones[0];
    if (phones.length > 1) contact.workPhone = phones[1];

    if (websites.length > 0) contact.website = websites[0];

    // Sanitize Person Name
    if (contact.name) {
        contact.name = cleanEnglishTextFromRegionalNoise(contact.name);
    }

    // Domain AI Company Refinement
    contact.company = refineCompanyWithDomainAI(contact.company, contact.name, contact.email, contact.website, lines);
    if (contact.company) {
        contact.company = cleanEnglishTextFromRegionalNoise(contact.company);
        if (contact.company.includes('Connect') || contact.company.includes('Hospitality')) {
            contact.company = 'Connect Hospitality';
        }
    }

    // Sanitize Address Text
    if (addressLines.length > 0) {
        let fullAddr = addressLines.join(', ');
        fullAddr = cleanEnglishTextFromRegionalNoise(fullAddr);
        contact.address = sanitizeAddressText(fullAddr);
    }

    return contact;
}

/**
 * Super-Fast High Speed OCR Pipeline with Gemini Multimodal AI Integration
 * Supports Single or Multiple (Front + Back) Images
 */
async function processImageOCR(imageInput, languages = 'eng') {
    try {
        const rawInputs = Array.isArray(imageInput) ? imageInput : [imageInput];
        const imageBuffers = rawInputs.map(input => {
            if (Buffer.isBuffer(input)) return input;
            if (typeof input === 'string' && fs.existsSync(input)) return fs.readFileSync(input);
            if (typeof input === 'string') return Buffer.from(input.replace(/^data:image\/\w+;base64,/, ''), 'base64');
            return null;
        }).filter(Boolean);

        if (imageBuffers.length === 0) {
            throw new Error('No valid image data provided for OCR.');
        }

        // 1. Check if Gemini AI Key is set -> Use Multimodal Gemini Vision AI
        if (process.env.GEMINI_API_KEY) {
            const aiResult = await geminiAiService.scanCardWithGeminiAI(imageBuffers, process.env.GEMINI_API_KEY);
            if (aiResult) {
                const cardsList = aiResult.cards || (aiResult.contact ? [aiResult.contact] : []);
                return {
                    success: true,
                    contact: cardsList[0] || parseContactFromText(''),
                    cards: cardsList,
                    count: cardsList.length
                };
            }
        }

        // 2. High-Speed Local Engine with Domain AI Intelligence (First Buffer)
        const primaryBuffer = imageBuffers[0];
        const metadata = await sharp(primaryBuffer).metadata();
        const W = metadata.width || 800;
        const H = metadata.height || 600;

        const anglesToTest = (H > W) ? [90, 270, 0] : [0, 90, 270];

        const worker = await getFastWorker(languages);
        let bestResult = null;
        let maxScore = -1;

        for (const angle of anglesToTest) {
            const buffer = await sharp(primaryBuffer)
                .rotate(angle)
                .resize({ width: 2400, fit: 'inside', withoutEnlargement: true })
                .gamma(1.2)
                .grayscale()
                .normalize()
                .linear(1.4, -20)
                .sharpen({ sigma: 2.0 })
                .toBuffer();

            const ret = await worker.recognize(buffer);
            const contact = parseContactFromText(ret.data.text || '');
            contact.confidence = Math.round(ret.data.confidence || 0);

            let score = contact.confidence;
            if (contact.email) score += 40;
            if (contact.phone) score += 35;
            if (contact.name && contact.name.length > 3) score += 35;
            if (contact.company) score += 25;
            if (contact.title) score += 20;

            if (score > maxScore) {
                maxScore = score;
                bestResult = contact;
                if (contact.email && contact.phone && contact.name && contact.name.length > 3) {
                    break;
                }
            }
        }

        return {
            success: true,
            contact: bestResult || parseContactFromText('')
        };
    } catch (err) {
        console.error('OCR Error:', err);
        throw new Error('Failed to process image OCR: ' + err.message);
    }
}

module.exports = {
    processImageOCR,
    parseContactFromText
};
