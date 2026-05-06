/**
 * bookingHelpers.ts
 * All local (no-LLM) parsing + intent helpers for the booking flow.
 */

export type LanguageCode = "ml-IN" | "hi-IN" | "en-IN";

// ─── Number Normalizer ───────────────────────────────────────────────────────

/** Converts spoken/written numbers across EN, HI, ML into digits. */
export const normalizeNumbers = (text: string): string => {
  let t = text.toLowerCase().trim();

  const numMap: Record<string, string> = {
    // English
    "zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5",
    "six": "6", "seven": "7", "eight": "8", "nine": "9", "ten": "10",
    "eleven": "11", "twelve": "12", "thirteen": "13", "fourteen": "14", "fifteen": "15",
    "sixteen": "16", "seventeen": "17", "eighteen": "18", "nineteen": "19",
    "twenty": "20", "thirty": "30", "forty": "40", "fifty": "50",
    "sixty": "60", "seventy": "70", "eighty": "80", "ninety": "90",
    // Hindi (Transliterated)
    "ek": "1", "do": "2", "teen": "3", "chaar": "4", "paanch": "5",
    "chhah": "6", "saat": "7", "aath": "8", "nau": "9", "das": "10",
    "bees": "20", "tees": "30", "chalis": "40", "pachas": "50",
    // Hindi (Devanagari)
    "एक": "1", "दो": "2", "तीन": "3", "चार": "4", "पाँच": "5",
    "छह": "6", "सात": "7", "आठ": "8", "नौ": "9", "दस": "10",
    "बीस": "20", "तीस": "30", "चालीस": "40", "पचास": "50",
    // Malayalam
    "ഒന്ന്": "1", "രണ്ട്": "2", "മൂന്ന്": "3", "നാല്": "4", "അഞ്ച്": "5",
    "ആറ്": "6", "ഏഴ്": "7", "എട്ട്": "8", "ഒമ്പത്": "9", "പത്ത്": "10",
    "ഇരുപത്": "20", "മുപ്പത്": "30", "നാൽപ്പത്": "40", "അമ്പത്": "50",
    "അറുപത്": "60", "എഴുപത്": "70", "എൺപത്": "80", "തൊണ്ണൂറ്": "90",
    "പതിനൊന്ന്": "11", "പന്ത്രണ്ട്": "12", "പതിമൂന്ന്": "13", "പതിനാല്": "14", "പതിനഞ്ച്": "15"
  };

  // Malayalam compound mapping pass
  const mlCompound: Record<string, number> = {
    "ഇരുപത്തി": 20, "മുപ്പത്തി": 30, "നാൽപ്പത്തി": 40, "അമ്പത്തി": 50
  };
  for (const [prefix, val] of Object.entries(mlCompound)) {
    for (let i = 1; i <= 9; i++) {
        const units = Object.keys(numMap).find(k => numMap[k] === String(i));
        if (units && units.length > 0) {
            t = t.replace(new RegExp(`${prefix}${units}`, "g"), String(val + i));
        }
    }
  }

  // Replace multi-word numbers like "twenty one"
  const multiWord = [
    ["twenty", 20], ["thirty", 30], ["forty", 40], ["fifty", 50],
    ["sixty", 60], ["seventy", 70], ["eighty", 80], ["ninety", 90]
  ] as const;

  for (const [word, val] of multiWord) {
    for (let i = 1; i <= 9; i++) {
      const units = Object.keys(numMap).find(k => numMap[k] === String(i));
      if (units) {
        t = t.replace(new RegExp(`\\b${word}\\s+${units}\\b`, "g"), String(val + i));
      }
    }
  }

  // Replace single words
  for (const [word, digit] of Object.entries(numMap)) {
    t = t.replace(new RegExp(`\\b${word}\\b`, "g"), digit);
  }

  return t;
};

// ─── Positive / Negative intent ───────────────────────────────────────────────

const POSITIVE_WORDS = [
  // English
  "yes", "yeah", "yep", "yup", "confirm", "confirmed", "okay", "ok",
  "done", "sure", "proceed", "go ahead", "alright", "right",
  // Hindi (transliterated + Devanagari)
  "haan", "haan ji", "ha", "theek hai", "theek", "bilkul", "zaroor",
  "हाँ", "हां", "ठीक है", "ठीक", "बिल्कुल",
  // Malayalam (romanised + script)
  "athe", "shari", "sheri", "athu", "okay athe",
  "അതെ", "ശരി", "ശെരി",
];

const NEGATIVE_WORDS = [
  // English
  "no", "nope", "cancel", "stop", "abort", "don't", "dont",
  // Hindi
  "nahi", "na", "mat", "band karo", "रद्द", "नहीं", "ना",
  // Malayalam
  "venda", "vendaa", "aavashyamilla", "thada",
  "വേണ്ട", "ഇല്ല",
];

/** Returns 'positive' | 'negative' | null */
export const confirmIntent = (text: string): "positive" | "negative" | null => {
  const t = text.toLowerCase().trim();

  // Check negative first (more specific words)
  for (const word of NEGATIVE_WORDS) {
    if (t === word || t.startsWith(word + " ") || t.endsWith(" " + word) || t.includes(" " + word + " ")) {
      return "negative";
    }
  }

  // Then positive
  for (const word of POSITIVE_WORDS) {
    if (t === word || t.startsWith(word + " ") || t.endsWith(" " + word) || t.includes(" " + word + " ")) {
      return "positive";
    }
  }

  // Regex fallback for positive
  if (/\b(yes|confirm|okay|ok|sure|haan|ha\b|theek|athe|shari|sheri|bilkul|zaroor)\b/i.test(t)) return "positive";
  // Regex fallback for negative
  if (/\b(no|cancel|nahi|venda|vendaa|nope|stop)\b/i.test(t)) return "negative";

  return null;
};

// ─── Date extractor ──────────────────────────────────────────────────────────

const monthMap: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
  // Hindi months (Devanagari)
  "जनवरी": 1, "फरवरी": 2, "मार्च": 3, "अप्रैल": 4, "मई": 5,
  "जून": 6, "जुलाई": 7, "अगस्त": 8, "सितंबर": 9, "अक्टूबर": 10,
  "नवंबर": 11, "दिसंबर": 12,
  // Malayalam months
  "ജനുവരി": 1, "ഫെബ്രുവരി": 2, "മാർച്ച്": 3, "ഏപ്രിൽ": 4, "മേയ്": 5,
  "ജൂൺ": 6, "ജൂലൈ": 7, "ഓഗസ്റ്റ്": 8, "സെപ്റ്റംബർ": 9, "ഒക്ടോബർ": 10,
  "നവംബർ": 11, "ഡിസംബർ": 12,
};

function pad(n: number) { return String(n).padStart(2, "0"); }

function fmt(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const extractDate = (text: string): string | null => {
  const normalized = normalizeNumbers(text).toLowerCase();
  const n = normalized.replace(/(\d+)(st|nd|rd|th)/g, "$1"); // Remove suffixes from digits (30th -> 30)


  // Relative words
  if (/\b(today|aaj|आज|ഇന്ന്)\b/i.test(n)) return fmt(new Date());

  if (/\b(tomorrow|kal|कल|നാളെ|next day|agle din)\b/i.test(n)) {
    const d = new Date(); d.setDate(d.getDate() + 1); return fmt(d);
  }

  if (/\b(parso|परसों|\u0d2e\u0d31\u0d4d\u0d28\u0d3e\u0d7e)\b/i.test(n)) {
    const d = new Date(); d.setDate(d.getDate() + 2); return fmt(d);
  }

  if (/\b(day after tomorrow)\b/i.test(n)) {
    const d = new Date(); d.setDate(d.getDate() + 2); return fmt(d);
  }

  // ISO format
  const iso = n.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return iso[0];

  // DD/MM or DD-MM with optional year
  const dmy = n.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
  if (dmy) {
    const day = parseInt(dmy[1]), month = parseInt(dmy[2]);
    const year = dmy[3] ? (dmy[3].length === 2 ? 2000 + parseInt(dmy[3]) : parseInt(dmy[3])) : new Date().getFullYear();
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad(month)}-${pad(day)}`;
    }
  }

  // "3rd May", "May 3", "3 May 2025" etc.
  // Build regex from month names
  const monthPattern = Object.keys(monthMap).join("|");
  const monthRegex = new RegExp(
    `\\b(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthPattern})|(${monthPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?)(?:\\s+(\\d{4}))?\\b`,
    "i"
  );
  const mMatch = n.match(monthRegex);
  if (mMatch) {
    const day = parseInt(mMatch[1] || mMatch[4]);
    const monthStr = (mMatch[2] || mMatch[3]).toLowerCase();
    const month = monthMap[monthStr];
    const year = mMatch[5] ? parseInt(mMatch[5]) : new Date().getFullYear();
    if (month && day >= 1 && day <= 31) {
      return `${year}-${pad(month)}-${pad(day)}`;
    }
  }

  return null;
};

// ─── Time extractor ──────────────────────────────────────────────────────────

/** Normalizes spoken transcript tokens to something parseable */
const normalizeForTime = (text: string): string => {
  let t = normalizeNumbers(text).toLowerCase().trim();


  // Devanagari time tokens
  t = t.replace(/सुबह|सुब\.?/g, "morning");
  t = t.replace(/शाम/g, "evening");
  t = t.replace(/रात/g, "night");
  t = t.replace(/दोपहर/g, "afternoon");
  t = t.replace(/बजे/g, "pm");

  // Malayalam time tokens
  t = t.replace(/\u0d30ാവിലെ|\u0d30ാവില്‍/g, "morning");
  t = t.replace(/\u0d09ച്ചക്ക്|\u0d15ാലത്ത്/g, "afternoon");
  t = t.replace(/\u0d35ൈകുന്നേരം|\u0d38ായാഹ്നം/g, "evening");
  t = t.replace(/\u0d30ാത്രി|\u0d07രവ്/g, "night");

  // Redundant "5 pm evening" → "5 pm"
  t = t.replace(/(\d+(?::\d{2})?\s*(?:am|pm))\s+(?:morning|evening|afternoon|night)/g, "$1");

  // "o clock" → ":00"
  t = t.replace(/(\d+)\s+o'?\s*clock/g, "$1:00");

  // "in the evening/morning" → period marker
  t = t.replace(/in the evening|in evenings?/g, "pm");
  t = t.replace(/in the morning|in mornings?/g, "am");
  t = t.replace(/in the afternoon|in afternoons?/g, "pm");
  t = t.replace(/at night/g, "pm");

  return t.trim();
};

export const extractTime = (text: string): string | null => {
  const raw = normalizeForTime(text);

  // 1. HH:MM am/pm
  const explicit = raw.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)\b/i);
  if (explicit) {
    return `${parseInt(explicit[1])}:${explicit[2]} ${explicit[3].toUpperCase()}`;
  }

  // 2. 24-hour HH:MM
  const h24 = raw.match(/\b([01]?\d|2[0-3]):(\d{2})\b/);
  if (h24) {
    const h = parseInt(h24[1]), m = h24[2];
    if (h === 0) return `12:${m} AM`;
    if (h < 12) return `${h}:${m} AM`;
    if (h === 12) return `12:${m} PM`;
    return `${h - 12}:${m} PM`;
  }

  // 3. Number + am/pm
  const withPeriod = raw.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (withPeriod) {
    return `${parseInt(withPeriod[1])} ${withPeriod[2].toUpperCase()}`;
  }

  // 4. Context word + number
  const isMorning = /\b(morning|subah|am)\b/.test(raw);
  const isAfternoon = /\b(afternoon|dopahar)\b/.test(raw);
  const isEvening = /\b(evening|shaam|pm)\b/.test(raw);
  const isNight = /\b(night|raat)\b/.test(raw);

  const numMatch = raw.match(/\b(\d{1,2})\b/);
  if (numMatch) {
    const h = parseInt(numMatch[1]);
    if (isMorning) return `${h} AM`;
    if (isAfternoon) return `${h} PM`;
    if (isEvening || isNight) return `${h} PM`;
    // Default: bias towards PM for hotel check-in
    if (h >= 1 && h <= 11) return `${h} PM`;
    if (h === 12) return `12 PM`;
  }

  // 5. Pure context fallbacks
  if (isMorning) return "9 AM";
  if (isAfternoon) return "2 PM";
  if (isEvening) return "6 PM";
  if (isNight) return "9 PM";

  return null;
};

// ─── Malayalam Specialized Parsers ───────────────────────────────────────────

export const extractDateMalayalam = (text: string): string | null => {
  let n = text.toLowerCase().trim();
  console.log("Malayalam input (date parsing):", n);
  
  // Basic relative
  if (/\b(ഇന്ന്|innu)\b/i.test(n)) return fmt(new Date());
  if (/\b(നാളെ|naale)\b/i.test(n)) {
    const d = new Date(); d.setDate(d.getDate() + 1); return fmt(d);
  }
  if (/\b(മറ്റന്നാൾ|mattannaal|മറ്റന്നാളില്)\b/i.test(n)) {
    const d = new Date(); d.setDate(d.getDate() + 2); return fmt(d);
  }

  // Remove suffix "ാം" (30-ാം -> 30)
  n = n.replace(/(\d+)\s*ാം/g, "$1");
  n = n.replace(/(\d+)\s*തീയതി/g, "$1");

  // Run general extractor
  let result = extractDate(n);
  
  // FALLBACK: If no date found but a number 1-31 exists, treat it as the date for the current/next month
  if (!result) {
    const numOnly = normalizeNumbers(n).match(/\b([1-9]|[12][0-9]|3[01])\b/);
    if (numOnly) {
      const day = parseInt(numOnly[1]);
      const now = new Date();
      let year = now.getFullYear();
      let month = now.getMonth() + 1;
      
      // If the day has already passed this month, assume next month
      if (day < now.getDate()) {
        month++;
        if (month > 12) { month = 1; year++; }
      }
      result = `${year}-${pad(month)}-${pad(day)}`;
      console.log("Malayalam date fallback used:", result);
    }
  }

  console.log("Extracted date (ML):", result);
  return result;
};

export const extractTimeMalayalam = (text: string): string | null => {
  let n = normalizeNumbers(text).toLowerCase();
  
  // Indicators
  const isMorning = /\b(രാവിലെ|raavile|പുലർച്ചെ)\b/i.test(n);
  const isAfternoon = /\b(ഉച്ചക്ക്|uchakk|ഉച്ചയ്ക്ക്)\b/i.test(n);
  const isEvening = /\b(വൈകിട്ട്|vaikitt|വൈകുന്നേരം|സന്ധ്യക്ക്)\b/i.test(n);
  const isNight = /\b(രാത്രി|raathri)\b/i.test(n);

  // Remove "മണിക്ക്" (at X o'clock)
  n = n.replace(/മണിക്ക്|മണി/g, "");

  const numMatch = n.match(/\b(\d{1,2})\b/);
  if (numMatch) {
    const h = parseInt(numMatch[1]);
    if (isMorning) return `${h} AM`;
    if (isAfternoon || isEvening || isNight) return `${h} PM`;
    // Bias towards afternoon for check-in if no indicator
    if (h >= 1 && h <= 11) return `${h} PM`;
    if (h === 12) return `12 PM`;
  }

  return extractTime(n);
};

// ─── Combined extractor ───────────────────────────────────────────────────────

export interface DateTimeResult {
  date: string | null;
  time: string | null;
}

/** Independently extracts date AND time from a single utterance. */
export const extractDateTime = (text: string, language: LanguageCode = "en-IN"): DateTimeResult => {
  if (language === "ml-IN") {
    return {
      date: extractDateMalayalam(text),
      time: extractTimeMalayalam(text),
    };
  }
  return {
    date: extractDate(text),
    time: extractTime(text),
  };
};

// ─── Fallback prompts ────────────────────────────────────────────────────────

export const fallbackPrompt = (language: LanguageCode): string => {
  if (language === "ml-IN") return "ക്ഷമിക്കണം, വീണ്ടും പറയാമോ?";
  if (language === "hi-IN") return "माफ कीजिए, मैं समझ नहीं पाया।";
  return "Sorry, I didn't catch that. Could you repeat?";
};

// ─── Ask-name prompts ────────────────────────────────────────────────────────

export const askNamePrompt = (language: LanguageCode): string => {
  if (language === "ml-IN") return "എന്ത് പേരിൽ ബുക്ക് ചെയ്യണം?";
  if (language === "hi-IN") return "बुकिंग किस नाम से करें?";
  return "Can I have the name for the booking?";
};
