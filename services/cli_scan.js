#!/usr/bin/env node
/**
 * CLI Business Card Scanner Runner
 * Autonomous execution interface for Bandhu & Antigravity Suite
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const path = require('path');
const fs = require('fs');
const ocrService = require('./ocrService');
const vcardService = require('./vcardService');

async function main() {
    const args = process.argv.slice(2);
    if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
        console.log(`Usage: node cli_scan.js <front_image_path> [back_image_path] [options]
Options:
  --lang <languages>     OCR languages (default: 'eng', e.g. 'eng+hin+guj+pan')
  --vcf <outputPath>     Export vCard (.vcf) file
  --json <outputPath>    Export full JSON output to file
`);
        process.exit(0);
    }

    let frontPath = null;
    let backPath = null;
    let languages = 'eng';
    let vcfOut = null;
    let jsonOut = null;

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--lang' && args[i + 1]) {
            languages = args[++i];
        } else if (args[i] === '--vcf' && args[i + 1]) {
            vcfOut = args[++i];
        } else if (args[i] === '--json' && args[i + 1]) {
            jsonOut = args[++i];
        } else if (!frontPath) {
            frontPath = args[i];
        } else if (!backPath) {
            backPath = args[i];
        }
    }

    if (!frontPath || !fs.existsSync(frontPath)) {
        console.error(JSON.stringify({
            success: false,
            error: `Front card image not found: ${frontPath}`
        }));
        process.exit(1);
    }

    const inputs = [frontPath];
    if (backPath && fs.existsSync(backPath)) {
        inputs.push(backPath);
    }

    const startTime = Date.now();
    try {
        const result = await ocrService.processImageOCR(inputs, languages);
        const durationMs = Date.now() - startTime;

        const primaryContact = result.contact;
        const vcardString = primaryContact ? vcardService.generateVCard(primaryContact) : '';

        if (vcfOut && vcardString) {
            fs.writeFileSync(path.resolve(vcfOut), vcardString, 'utf8');
        }

        const outputData = {
            success: true,
            executionTimeMs: durationMs,
            totalCards: result.count || (primaryContact ? 1 : 0),
            contact: primaryContact,
            cards: result.cards || [primaryContact],
            vCardSnippet: vcardString ? vcardString.split('\n').slice(0, 8).join('\n') : null,
            vcfSavedTo: vcfOut ? path.resolve(vcfOut) : null
        };

        if (jsonOut) {
            fs.writeFileSync(path.resolve(jsonOut), JSON.stringify(outputData, null, 2), 'utf8');
        }

        console.log(JSON.stringify(outputData, null, 2));
    } catch (err) {
        console.error(JSON.stringify({
            success: false,
            error: err.message,
            executionTimeMs: Date.now() - startTime
        }));
        process.exit(1);
    }
}

main();
