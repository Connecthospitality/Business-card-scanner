require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');

/**
 * Multimodal Google Gemini Vision AI Business Card OCR Service
 * Supports:
 * - Single Card (Front only)
 * - Dual-Shot (Front + Back side images in one call)
 * - Multi-Card Sheet Photos (Album pages / multiple cards)
 * - Handwritten remarks, pen annotations & scribbles
 */
async function scanCardWithGeminiAI(imageInput, apiKey = process.env.GEMINI_API_KEY) {
    if (!apiKey) return null;

    try {
        const ai = new GoogleGenAI({ apiKey });

        // Normalize input into an array of image buffers
        const rawBuffers = Array.isArray(imageInput) ? imageInput : [imageInput];
        const validBuffers = rawBuffers.filter(Boolean);
        if (validBuffers.length === 0) return null;

        const imageParts = validBuffers.map((buf) => {
            const base64Data = Buffer.isBuffer(buf) ? buf.toString('base64') : Buffer.from(buf).toString('base64');
            return {
                inlineData: {
                    mimeType: 'image/jpeg',
                    data: base64Data
                }
            };
        });

        const prompt = `Analyze the provided business card image(s) with extreme precision.
The image(s) may contain:
1. FRONT side of a business card (and optionally BACK side in the second image).
2. MULTIPLE business cards laid out on an album sheet, desk, or scanner bed.
3. If TWO images are provided representing FRONT and BACK of cards:
   - Correlate each card's front side with its corresponding flipped back side.
   - Extract exactly ONE unified contact entry per physical card. Never create duplicate entries.
4. HANDWRITING & PEN/PENCIL REMARKS:
   - Thoroughly inspect all margins, blank areas, corners, and backside for handwritten annotations, ink pens, pencil remarks, stall/booth locations (e.g., "Hall 3 Stall 42"), meeting timestamps, or scribbled phone numbers.
   - If printed text is struck through and corrected by hand, capture the correction in "handwrittenNotes".
5. REGIONAL INDIAN SCRIPTS & MULTILINGUAL CARDS:
   - Comprehensively parse cards in English, Hindi (हिन्दी), Gujarati (ગુજરાતી), Tamil (தமிழ்), Telugu (తెలుగు), Marathi (मराठी), Punjabi (ਪੰਜਾਬੀ), Bengali (বাংলা), Kannada (ಕನ್ನಡ), and Malayalam (മലയാളം).
   - For names or companies printed in regional script, transcribe the original script AND include standard Romanized/English transliteration (e.g., "सुरेश जैन (Suresh Jain)") so it is immediately searchable.

Return a valid JSON object matching this structure:
{
  "cards": [
    {
      "name": "Person Full Name (include English transliteration if regional)",
      "title": "Job Title or Designation",
      "company": "Full Legal Company / Organization Name",
      "phone": "Primary Mobile Phone Number (with Country Code if present)",
      "workPhone": "Work/Office Landline Phone Number",
      "whatsapp": "WhatsApp Number if specified or same as mobile",
      "email": "Primary Email Address",
      "secondaryEmail": "Secondary / Alternate Email Address",
      "website": "Website URL (e.g. example.com / company.in)",
      "address": "Full Physical Office / Business Address",
      "city": "City name",
      "state": "State name",
      "pincode": "Postal / PIN / ZIP code",
      "country": "Country",
      "linkedin": "LinkedIn Profile URL or Handle",
      "twitter": "Twitter / X Handle",
      "handwrittenNotes": "Verbatim transcription of all handwritten pen/pencil notes, booth annotations, scribbled numbers, or meeting remarks",
      "backSideDetails": "Summary of back-side information such as products, services, bank details, branch offices",
      "notes": "Consolidated summary of notes, including handwritten remarks and card taglines",
      "tags": ["Array", "of", "relevant", "keywords", "e.g.", "Client", "VIP", "Expo"]
    }
  ]
}`;

        const modelsToTry = ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.7-flash'];

        for (const modelName of modelsToTry) {
            try {
                const response = await ai.models.generateContent({
                    model: modelName,
                    contents: [
                        {
                            role: 'user',
                            parts: [
                                ...imageParts,
                                { text: prompt }
                            ]
                        }
                    ],
                    config: {
                        responseMimeType: 'application/json'
                    }
                });

                if (response && response.text) {
                    let cleanedText = response.text.trim();
                    if (cleanedText.startsWith('```')) {
                        cleanedText = cleanedText.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
                    }
                    const parsed = JSON.parse(cleanedText);
                    const cards = parsed.cards || (parsed.name ? [parsed] : []);
                    if (cards.length > 0) {
                        console.log(`✅ [Gemini Vision AI] Scanned ${cards.length} card(s) from ${validBuffers.length} image(s) using model ${modelName}!`);
                        return {
                            success: true,
                            model: modelName,
                            count: cards.length,
                            cards: cards,
                            contact: cards[0] // fallback for single card consumers
                        };
                    }
                }
            } catch (err) {
                console.warn(`Gemini model ${modelName} notice:`, err.message);
            }
        }
    } catch (err) {
        console.warn('Gemini AI Vision scan error (falling back to local engine):', err.message);
    }
    return null;
}

module.exports = {
    scanCardWithGeminiAI
};
