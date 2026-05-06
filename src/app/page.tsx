"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Mic, Square } from "lucide-react";
import { confirmIntent, extractDate, extractTime, extractDateTime, fallbackPrompt, askNamePrompt } from "@/lib/bookingHelpers";

type Message = { role: "user" | "agent"; content: string };
type Booking = {
  booking_id: number;
  room_id: string;
  date: string;
  user: string;
  timestamp: string;
};

type ConversationMemory = {
  lastRoom: string;
  lastDate: string;
  lastLanguage: LanguageCode;
  lastUserIntent: string;
  recentMessages: Message[];
};

type BookingState = {
  step: "ASK_ROOM" | "ASK_DATE" | "ASK_TIME" | "ASK_PEOPLE" | "ASK_NAME" | "CONFIRM" | null;
  room: string | null;
  date: string | null;
  time: string | null;
  people: number | null;
  roomsNeeded: number | null;
  bookingId: string | null;
  cost: number | null;
  name: string | null;
};

type DetailedBooking = {
  bookingId: string;
  room: string;
  name: string;
  date: string;
  time: string;
  people: number;
  roomsNeeded: number;
  cost: number;
};

const languageLabels = {
  "ml-IN": "Malayalam",
  "hi-IN": "Hindi",
  "en-IN": "English",
} as const;

type LanguageCode = keyof typeof languageLabels;

const getSpeechRecognition = () => {
  if (typeof window === "undefined") return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
};

type LanguageDetection = {
  language: LanguageCode;
  confidence: number;
  scores: Record<LanguageCode, number>;
};

type LanguageDecision = {
  language: LanguageCode;
  switched: boolean;
  acknowledgement: string;
};

const detectLanguageFromText = (text: string): LanguageDetection => {
  const normalized = text.toLowerCase();
  const malayalamChars = [...text].filter((char) => char >= "\u0d00" && char <= "\u0d7f").length;
  const devanagariChars = [...text].filter((char) => char >= "\u0900" && char <= "\u097f").length;
  const englishChars = [...normalized].filter((char) => char >= "a" && char <= "z").length;

  const counts: Record<LanguageCode, number> = {
    "ml-IN": malayalamChars,
    "hi-IN": devanagariChars,
    "en-IN": englishChars,
  };

  // Malayalam boost (unchanged)
  if (counts["ml-IN"] > 0) counts["ml-IN"] += 24;

  const hindiHints = ["hai", "haan", "nahi", "mujhe", "kamra", "namaste", "kripya", "dhanyavaad", "theek", "chahiye"];
  const malayalamHints = ["ente", "enikku", "njan", "njaan", "namaskaram", "venam", "sahayam", "sheri", "nanni"];
  const englishHints = ["hello", "book", "please", "thanks", "help", "available", "confirm", "alright", "sure", "want", "need", "room", "time", "date", "people"];

  const hindiHintCount = hindiHints.filter((hint) => normalized.includes(hint)).length;
  const malayalamHintCount = malayalamHints.filter((hint) => normalized.includes(hint)).length;
  const englishHintCount = englishHints.filter((hint) => normalized.includes(hint)).length;

  counts["ml-IN"] += malayalamHintCount * 5;
  counts["en-IN"] += englishHintCount * 4;

  // Hindi: only score if Devanagari chars present OR 2+ strong Hindi keywords.
  // Pure Latin-script text with <2 Hindi keywords defaults to English.
  if (devanagariChars > 0 || hindiHintCount >= 2) {
    if (devanagariChars > 0) counts["hi-IN"] += 24;
    counts["hi-IN"] += hindiHintCount * 5;
  } else {
    counts["hi-IN"] = 0; // force English default for Latin-only input
  }

  // Extra English anchor: if text is purely Latin script, give English a strong floor
  if (malayalamChars === 0 && devanagariChars === 0 && englishChars > 0) {
    counts["en-IN"] += 10;
  }

  const entries = Object.entries(counts) as [LanguageCode, number][];
  const [language, topScore] = entries.sort((a, b) => b[1] - a[1])[0];
  const total = Object.values(counts).reduce((sum, score) => sum + score, 0) || 1;

  return {
    language,
    confidence: topScore / total,
    scores: counts,
  };
};

const languageSwitchAcknowledgement: Record<LanguageCode, string> = {
  "ml-IN": "ശരി, ഇനി മലയാളത്തിൽ സംസാരിക്കാം.",
  "hi-IN": "ठीक है, अब हिंदी में बात करेंगे",
  "en-IN": "Alright, switching to English.",
};

const inferIntent = (text: string) => {
  const normalized = text.toLowerCase();
  if (/(confirm|yes|okay|ok|sure|book it|proceed|haan|ha|theek|ठीक|हाँ|ശരി|അതെ)/i.test(text)) return "confirm_booking";
  if (/(book|booking|room|kamra|कमरा|बुक|റൂം|ബുക്ക്)/i.test(text)) return "booking";
  if (/(available|availability|free|खाली|ലഭ്യ)/i.test(text)) return "availability";
  return "conversation";
};

const extractMemoryHints = (text: string) => {
  const roomMatch = text.match(/\b(?:room\s*)?([0-9]{3}|standard|deluxe|suite|स्टैंडर्ड|डीलक्स|सूट|സ്റ്റാൻഡേർഡ്|ഡീലക്സ്|സ്യൂട്ട്)\b/i);
  const dateMatch = text.match(/\b(today|tomorrow|tonight|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}[/-][0-9]{1,2}(?:[/-][0-9]{2,4})?|आज|कल|ഇന്ന്|നാളെ)\b/i);
  return {
    room: roomMatch?.[1] || "",
    date: dateMatch?.[1] || "",
    intent: inferIntent(text),
  };
};

const detectIntent = (text: string) => {
  const normalized = text.toLowerCase();
  if (/(what rooms|types of rooms|what rooms do you have|room options|कौन से कमरे|किस तरह के कमरे|എന്തെല്ലാം റൂമുകൾ)/i.test(normalized)) return "ROOM_INFO";
  if (/(book|room\b|reserve|booking|कमरा|कमरे|बुक|बुकिंग|room chahiye|book karna|kamra|kamre|റൂം|ബുക്ക്|room venam|book cheyyanam|reserve cheyyanam|venam|thaamasikkanam)/i.test(normalized)) return "BOOK_ROOM";
  return "GENERAL";
};

const detectLanguageSwitch = (text: string): LanguageCode | null => {
  const normalized = text.toLowerCase();
  if (/(switch to english|english please|english mein bolo|english parayu)/i.test(normalized)) return "en-IN";
  if (/(switch to hindi|hindi please|hindi mein bolo|hindi parayu)/i.test(normalized)) return "hi-IN";
  if (/(switch to malayalam|malayalam please|malayalam mein bolo|malayalathil parayu)/i.test(normalized)) return "ml-IN";
  return null;
};

const extractRoom = (text: string) => {
  const n = text.toLowerCase();
  // Suite — English + Hindi + Malayalam
  if (/\b(suite|स्यूट|सूट|syoot|syut|സ്യൂട്ട്)\b/i.test(n)) return "Suite";
  // Double — English + Hindi + Malayalam
  if (/\b(double|डबल|डबल रूम|dabal|ഡബിൾ|ഡബിൾ റൂം)\b/i.test(n)) return "Double";
  // Single — English + Hindi + Malayalam
  if (/\b(single|सिंगल|सिंगल रूम|singal|സിംഗിൾ|സിംഗിൾ റൂം)\b/i.test(n)) return "Single";
  return null;
};



// Normalize STT transcript before processing (fix Devanagari time tokens, cleanup redundancy)
const normalizeTranscript = (text: string): string => {
  let t = text.toLowerCase().trim();

  // Convert spoken number words to digits for time parsing
  const spokenNums: Record<string, string> = {
    'one':'1','two':'2','three':'3','four':'4','five':'5',
    'six':'6','seven':'7','eight':'8','nine':'9','ten':'10',
    'eleven':'11','twelve':'12',
  };
  for (const [word, digit] of Object.entries(spokenNums)) {
    t = t.replace(new RegExp(`\\b${word}\\b`, 'g'), digit);
  }

  // Devanagari/Hindi tokens that STT sometimes emits for English time words
  t = t.replace(/\u0938\u0941\u092c\u0939|\u0938\u0941\u092c\.?/g, 'morning');   // सुबह
  t = t.replace(/\u0936\u093e\u092e/g, 'evening');                                // शाम
  t = t.replace(/\u0930\u093e\u0924/g, 'night');                                  // रात
  t = t.replace(/\u0926\u094b\u092a\u0939\u0930/g, 'afternoon');                  // दोपहर
  t = t.replace(/\u092c\u091c\u0947/g, 'pm');                                     // बजे

  // Redundant suffixes like "5 pm evening" → "5 pm", "5 am morning" → "5 am"
  t = t.replace(/(\d+(?::\d{2})?\s*(?:am|pm))\s+(?:morning|evening|afternoon|night)/g, '$1');

  // "o clock" / "o'clock" → bare number (let context determine am/pm)
  t = t.replace(/(\d+)\s+o'?\s*clock/g, '$1:00');

  // "in the evening/morning/afternoon/night" → period marker
  t = t.replace(/in the evening/g, 'pm');
  t = t.replace(/in the morning/g, 'am');
  t = t.replace(/in the afternoon/g, 'pm');
  t = t.replace(/at night/g, 'pm');

  return t.trim();
};

const getTimePeriod = (timeStr: string): string => {
  const match = timeStr.match(/(\d+):?(\d*)\s*(AM|PM)/i);
  if (!match) return "";
  const h = parseInt(match[1]);
  const period = match[3].toUpperCase();
  if (period === "AM") return "Morning";
  if (period === "PM") {
    if (h === 12 || h < 6) return "Afternoon";
    return "Evening/Night";
  }
  return "";
};



const normalizeSpokenNumber = (text: string): number | null => {
  const n = text.toLowerCase().trim();

  // ── Digit pass (handles Arabic numerals incl. Devanagari) ──────────────
  const devanagariMap: Record<string, string> = { '०':'0','१':'1','२':'2','३':'3','४':'4','५':'5','६':'6','७':'7','८':'8','९':'9' };
  const devanagariNorm = n.replace(/[०-९]/g, c => devanagariMap[c] || c);
  const digitMatch = devanagariNorm.match(/\b([1-9][0-9]*)\b/);
  if (digitMatch) return parseInt(digitMatch[1], 10);

  // ── Word-number lookup table (English + fuzzy variants + Hindi + Malayalam) ──
  const wordMap: Record<string, number> = {
    // English ones
    one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9,
    ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15,
    sixteen:16, seventeen:17, eighteen:18, nineteen:19,
    twenty:20, thirty:30, forty:40, fifty:50, sixty:60, seventy:70, eighty:80, ninety:90,
    // Common mis-hearings / STT typos
    tweny:20, twinty:20, "twenty-one":21, "twenty-two":22, "twenty-three":23,
    trenty:20, twent:20, thurti:30, fourty:40, fiftey:50,
    // Hindi (Devanagari)
    'एक':1,'दो':2,'तीन':3,'चार':4,'पाँच':5,'छह':6,'सात':7,'आठ':8,'नौ':9,
    'दस':10,'ग्यारह':11,'बारह':12,'तेरह':13,'चौदह':14,'पंद्रह':15,
    'सोलह':16,'सत्रह':17,'अठारह':18,'उन्नीस':19,
    'बीस':20,'तीस':30,'चालीस':40,'पचास':50,'साठ':60,'सत्तर':70,'अस्सी':80,'नब्बे':90,
    // Hindi (transliterated)
    ek:1,do:2,teen:3,chaar:4,paanch:5,chhah:6,saat:7,aath:8,nau:9,
    das:10,gyarah:11,barah:12,terah:13,chaudah:14,pandrah:15,
    solah:16,satrah:17,atharah:18,unnees:19,
    bees:20,tees:30,chalis:40,pachas:50,saath:60,sattar:70,assi:80,nabbe:90,
    // Malayalam (Unicode)
    'ഒന്ന്':1,'രണ്ട്':2,'മൂന്ന്':3,'നാല്':4,'അഞ്ച്':5,'ആറ്':6,'ഏഴ്':7,'എട്ട്':8,'ഒമ്പത്':9,
    'പത്ത്':10,'പതിനൊന്ന്':11,'പന്ത്രണ്ട്':12,'പതിമൂന്ന്':13,'പതിനാല്':14,'പതിനഞ്ച്':15,
    'ഇരുപത്':20,'മുപ്പത്':30,'നാൽപ്പത്':40,'അമ്പത്':50,
    'അറുപത്':60,'എഴുപത്':70,'എൺപത്':80,'തൊണ്ണൂറ്':90,
  };

  // Direct lookup
  if (wordMap[n] !== undefined) return wordMap[n];

  // Compound: "twenty two", "twenty-two", "बीस दो"
  const tens: Record<string, number> = {
    twenty:20,tweny:20,thirty:30,fourty:40,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90,
    'बीस':20,'तीस':30,'चालीस':40,'पचास':50,bees:20,tees:30,chalis:40,pachas:50,
    'ഇരുപത്':20,'മുപ്പത്':30,'നാൽപ്പത്':40,'അമ്പത്':50,
  };
  const ones: Record<string, number> = {
    one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,
    'एक':1,'दो':2,'तीन':3,'चार':4,'पाँच':5,ek:1,do:2,teen:3,chaar:4,paanch:5,
    'ഒന്ന്':1,'രണ്ട്':2,'മൂന്ന്':3,'നാല്':4,'അഞ്ച്':5,
  };

  for (const [tw, tv] of Object.entries(tens)) {
    if (n.startsWith(tw)) {
      const rest = n.slice(tw.length).replace(/^[\s\-]+/, '');
      if (!rest) return tv;
      const ov = ones[rest] ?? wordMap[rest];
      if (ov !== undefined) return tv + ov;
      const dm = rest.match(/^([1-9])$/);
      if (dm) return tv + parseInt(dm[1]);
    }
  }

  return null;
};

const extractPeople = (text: string): number | null => {
  return normalizeSpokenNumber(text);
};

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [lastUserText, setLastUserText] = useState("");
  const [partialAgentText, setPartialAgentText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [allDetailedBookings, setAllDetailedBookings] = useState<DetailedBooking[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [currentLanguage, setCurrentLanguage] = useState<LanguageCode>("en-IN");
  const [recordingError, setRecordingError] = useState("");
  const [waveformLevel, setWaveformLevel] = useState(0);

  // Persistence for detailed bookings
  useEffect(() => {
    const saved = localStorage.getItem("detailed_bookings_v2");
    if (saved) {
      try {
        setAllDetailedBookings(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to load bookings", e);
      }
    }
  }, []);

  useEffect(() => {
    if (allDetailedBookings.length > 0) {
      localStorage.setItem("detailed_bookings_v2", JSON.stringify(allDetailedBookings));
    }
  }, [allDetailedBookings]);

  const toggleExpanded = (id: string) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // ── Client-side CSV export ────────────────────────────────────────────────
  const exportToCSV = () => {
    if (allDetailedBookings.length === 0) {
      console.warn("No bookings to export");
      return;
    }
    
    const headers = ["Booking ID", "Name", "Room Type", "Rooms", "People", "Date", "Time", "Total Cost (INR)"];
    const rows = allDetailedBookings.map(b => [
      b.bookingId,
      `"${b.name.replace(/"/g, '""')}"`,
      b.room,
      b.roomsNeeded,
      b.people,
      b.date,
      b.time,
      b.cost,
    ]);

    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    // Add BOM for Excel UTF-8 support
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement("a");
    link.href = url;
    link.download = "bookings_history.csv";
    link.style.display = 'none';
    
    document.body.appendChild(link);
    link.click();
    
    // Clean up
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 200);
  };

  // ── Per-booking bill download ─────────────────────────────────────────────
  const downloadBill = (booking: DetailedBooking) => {
    const now = new Date().toLocaleString("en-IN");
    const bill = [
      "======================================",
      "         HOTEL BOOKING RECEIPT        ",
      "======================================",
      "",
      `  Booking ID : ${booking.bookingId}`,
      `  Name       : ${booking.name}`,
      "",
      "--------------------------------------",
      `  Room Type  : ${booking.room}`,
      `  Rooms      : ${booking.roomsNeeded}`,
      `  People     : ${booking.people}`,
      "",
      `  Date       : ${booking.date}`,
      `  Time       : ${booking.time}`,
      "--------------------------------------",
      "",
      `  TOTAL COST : \u20B9${booking.cost}`,
      "",
      "======================================",
      `  Generated  : ${now}`,
      "  Thank you for choosing our hotel!   ",
      "======================================",
    ].join("\n");
    const blob = new Blob([bill], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bill_${booking.bookingId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const messagesRef = useRef<Message[]>([]);
  const memoryRef = useRef<ConversationMemory>({
    lastRoom: "",
    lastDate: "",
    lastLanguage: "en-IN",
    lastUserIntent: "",
    recentMessages: [],
  });
  const recognitionRef = useRef<any>(null);
  const isListeningRef = useRef(false);
  const conversationActiveRef = useRef(false);
  const isSpeakingStateRef = useRef(false);
  const currentLanguageRef = useRef<LanguageCode>("en-IN");
  const detectionHistoryRef = useRef<LanguageCode[]>([]);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const speakingQueueRef = useRef<string[]>([]);
  const isAudioQueueActiveRef = useRef(false);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const finishActiveAudioRef = useRef<(() => void) | null>(null);
  const pendingPlaybackRef = useRef<(() => void) | null>(null);
  const playbackUnlockedRef = useRef(false);
  const resumeListeningAfterSpeechRef = useRef<() => void>(() => {});
  const audioContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);
  const bookingStateRef = useRef<BookingState>({ step: null, room: null, date: null, time: null, people: null, roomsNeeded: null, bookingId: null, cost: null, name: null });
  const askedDateCountRef = useRef(0);
  
  const previousLanguageRef = useRef<LanguageCode>("en-IN");
  const lastDetectedLanguageRef = useRef<LanguageCode | null>(null);
  const consecutiveLanguageCountRef = useRef(0);
  const languageLockedRef = useRef(false);
  const languageConfidenceCountRef = useRef(0);
  const isFirstInteractionRef = useRef(true);
  const hasWelcomedRef = useRef(false);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    currentLanguageRef.current = currentLanguage;
    // Lock STT language only if not already locked or if explicitly switched
    if (recognitionRef.current && !languageLockedRef.current) {
      recognitionRef.current.lang = currentLanguage;
    }
  }, [currentLanguage]);

  const setSpeakingState = useCallback((speaking: boolean) => {
    isSpeakingStateRef.current = speaking;
    setIsSpeaking(speaking);
  }, []);

  const updateCurrentLanguageFromInput = useCallback((text: string, sttLanguage?: string): LanguageDecision => {
    const textDetected = detectLanguageFromText(text);
    const normalizedSttLanguage = sttLanguage?.startsWith("ml")
      ? "ml-IN"
      : sttLanguage?.startsWith("hi")
        ? "hi-IN"
        : sttLanguage?.startsWith("en")
          ? "en-IN"
          : null;
    const detected = normalizedSttLanguage
      ? { ...textDetected, language: normalizedSttLanguage as LanguageCode, confidence: Math.max(textDetected.confidence, 0.82) }
      : textDetected;
    const previousLanguage = currentLanguageRef.current;
    const nextHistory = [...detectionHistoryRef.current, detected.language].slice(-3);
    detectionHistoryRef.current = nextHistory;

    const lastTwoConsistent =
      nextHistory.length >= 2 &&
      nextHistory[nextHistory.length - 1] === detected.language &&
      nextHistory[nextHistory.length - 2] === detected.language;
    const shouldSwitch =
      detected.language !== previousLanguage &&
      (detected.confidence >= 0.72 || (detected.confidence >= 0.6 && lastTwoConsistent));

    console.log("[LanguageDetection]", {
      text,
      sttLanguage,
      detectedLanguage: detected.language,
      confidence: Number(detected.confidence.toFixed(2)),
      currentLanguage: previousLanguage,
      history: nextHistory,
      scores: detected.scores,
      shouldSwitch,
    });

    if (shouldSwitch) {
      currentLanguageRef.current = detected.language;
      setCurrentLanguage(detected.language);
      memoryRef.current.lastLanguage = detected.language;
      console.log("[LanguageDetection] currentLanguage updated", detected.language);
      if (recognitionRef.current) recognitionRef.current.lang = detected.language;
      return {
        language: detected.language,
        switched: true,
        acknowledgement: languageSwitchAcknowledgement[detected.language],
      };
    }

    return {
      language: previousLanguage,
      switched: false,
      acknowledgement: "",
    };
  }, []);

  const updateMemoryFromTurn = useCallback((userText: string, language: LanguageCode) => {
    const hints = extractMemoryHints(userText);
    const userMessage: Message = { role: "user", content: userText };
    const nextMemory: ConversationMemory = {
      ...memoryRef.current,
      lastRoom: hints.room || memoryRef.current.lastRoom,
      lastDate: hints.date || memoryRef.current.lastDate,
      lastLanguage: language,
      lastUserIntent: hints.intent,
      recentMessages: [...memoryRef.current.recentMessages, userMessage].slice(-5),
    };

    memoryRef.current = nextMemory;
    console.log("[Memory] Updated from user turn", nextMemory);
    return nextMemory;
  }, []);

  const addAgentMessageToMemory = useCallback((agentText: string) => {
    const agentMessage: Message = { role: "agent", content: agentText };
    memoryRef.current = {
      ...memoryRef.current,
      recentMessages: [...memoryRef.current.recentMessages, agentMessage].slice(-5),
    };
    console.log("[Memory] Added agent turn", memoryRef.current);
  }, []);

  const fetchBookings = useCallback(async () => {
    try {
      const res = await fetch("/api/bookings");
      if (res.ok) {
        const data = await res.json();
        setBookings(data);
        
        // Map database bookings to DetailedBooking if not already in session/localStorage
        // This ensures the export button is active even for past bookings
        setAllDetailedBookings(prev => {
          const existingIds = new Set(prev.map(b => String(b.bookingId)));
          const newDetails: DetailedBooking[] = data
            .filter((b: any) => !existingIds.has(String(b.booking_id)))
            .map((b: any) => ({
              bookingId: String(b.booking_id),
              room: b.room_id || "Single",
              name: b.user || "Guest",
              date: b.date || "N/A",
              time: "N/A", // API doesn't store time separately yet
              people: 1,
              roomsNeeded: 1,
              cost: 0,
            }));
          
          if (newDetails.length === 0) return prev;
          return [...prev, ...newDetails];
        });
      }
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  useEffect(() => {
    const retryPendingPlayback = () => {
      playbackUnlockedRef.current = true;
      if (!pendingPlaybackRef.current) return;
      const retry = pendingPlaybackRef.current;
      pendingPlaybackRef.current = null;
      retry();
    };

    window.addEventListener("click", retryPendingPlayback);
    window.addEventListener("keydown", retryPendingPlayback);

    return () => {
      window.removeEventListener("click", retryPendingPlayback);
      window.removeEventListener("keydown", retryPendingPlayback);
    };
  }, []);

  const stopWaveform = () => {
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    audioContextRef.current?.close();
    audioContextRef.current = null;
    setWaveformLevel(0);
  };

  const stopRecognitionForSpeech = useCallback(() => {
    clearSilenceTimer();
    setInterimText("");
    isListeningRef.current = false;
    setIsListening(false);
    try {
      recognitionRef.current?.abort?.();
    } catch (error) {
      console.error("[STT] Failed to abort recognition before TTS", error);
      try {
        recognitionRef.current?.stop?.();
      } catch (stopError) {
        console.error("[STT] Failed to stop recognition before TTS", stopError);
      }
    }
  }, []);

  const startWaveform = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      streamRef.current = stream;
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const audioContext = new AudioContextClass();
      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);
      const gain = audioContext.createGain();
      const analyser = audioContext.createAnalyser();
      gain.gain.value = 2.5;
      analyser.fftSize = 256;
      source.connect(gain);
      gain.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const draw = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, value) => sum + value, 0) / data.length;
        setWaveformLevel(Math.min(1, avg / 70));
        animationRef.current = requestAnimationFrame(draw);
      };
      draw();
    } catch (error) {
      console.error(error);
      setRecordingError("Microphone access was denied. Allow microphone permission for localhost:3000, then try again.");
    }
  };

  const base64ToBlob = (base64: string, mimeType: string) => {
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new Blob([bytes], { type: mimeType });
  };

  const playGoogleTtsAudio = useCallback(async (text: string) => {
    setSpeakingState(true);
    stopRecognitionForSpeech();
    stopWaveform();

    console.log("[Playback] Requesting Google TTS", {
      language: currentLanguageRef.current,
      textLength: text.length,
    });

    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language: currentLanguageRef.current }),
    });

    const data = await res.json();
    console.log("[Playback] TTS API response", {
      ok: res.ok,
      status: res.status,
      hasAudioBase64: Boolean(data.audioBase64),
      base64Length: data.audioBase64?.length || 0,
      languageCode: data.languageCode,
      voiceName: data.voiceName,
      error: data.error,
    });

    if (!res.ok || !data.audioBase64) {
      throw new Error(data.error || "TTS API returned no audioBase64");
    }

    const blob = base64ToBlob(data.audioBase64, data.mimeType || "audio/mpeg");
    const audioUrl = URL.createObjectURL(blob);
    const audio = new Audio(audioUrl);
    activeAudioRef.current = audio;

    try {
      await audio.play();
      console.log("[Playback] audio.play() succeeded", { bytes: blob.size });
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          URL.revokeObjectURL(audioUrl);
          finishActiveAudioRef.current = null;
          resolve();
        };
        finishActiveAudioRef.current = finish;
        audio.onended = finish;
        audio.onerror = () => {
          if (settled) return;
          settled = true;
          console.error("[Playback] HTMLAudioElement error", audio.error);
          URL.revokeObjectURL(audioUrl);
          finishActiveAudioRef.current = null;
          reject(audio.error || new Error("Audio element playback failed"));
        };
      });
    } catch (error) {
      console.error("[Playback] audio.play() failed", error);
      pendingPlaybackRef.current = () => {
        setSpeakingState(true);
        stopRecognitionForSpeech();
        stopWaveform();
        audio
          .play()
          .then(() => console.log("[Playback] retry after interaction succeeded"))
          .catch((retryError) => console.error("[Playback] retry after interaction failed", retryError));
      };
      throw error;
    }
  }, [setSpeakingState, stopRecognitionForSpeech]);

  const speakNext = useCallback(async () => {
    if (isAudioQueueActiveRef.current) return;
    if (speakingQueueRef.current.length === 0) {
      if (isSpeakingStateRef.current) {
        setSpeakingState(false);
        resumeListeningAfterSpeechRef.current();
      }
      return;
    }
    const text = speakingQueueRef.current.shift();
    if (!text) return;

    isAudioQueueActiveRef.current = true;
    try {
      await playGoogleTtsAudio(text);
    } catch (error) {
      console.error("[Playback] Google TTS playback failed", error);
    } finally {
      isAudioQueueActiveRef.current = false;
      speakNext();
    }
  }, [playGoogleTtsAudio, setSpeakingState]);

  const queueSpeech = useCallback(
    (text: string, force = false) => {
      const cleanText = text.trim();
      if (!cleanText) return;
      if (force) {
        activeAudioRef.current?.pause();
        finishActiveAudioRef.current?.();
        activeAudioRef.current = null;
        speakingQueueRef.current = [];
      }
      speakingQueueRef.current.push(cleanText);
      speakNext();
    },
    [speakNext],
  );

  const streamAgentResponse = useCallback(
    async (userText: string, responseLanguage = currentLanguageRef.current, memory = memoryRef.current, languageAcknowledgement = "") => {
      setIsLoading(true);
      setPartialAgentText(languageAcknowledgement);
      if (languageAcknowledgement) queueSpeech(languageAcknowledgement);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: userText,
            chat_history: messagesRef.current.slice(-8),
            language: responseLanguage,
            memory,
          }),
        });

        if (!res.ok || !res.body) throw new Error(await res.text());

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let fullText = languageAcknowledgement ? `${languageAcknowledgement} ` : "";
        let speakBuffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          fullText += chunk;
          speakBuffer += chunk;
          setPartialAgentText(fullText);

          const sentenceMatch = speakBuffer.match(/^([\s\S]*?[.!?।。]|[\s\S]*?\n)/);
          if (sentenceMatch?.[1]) {
            queueSpeech(sentenceMatch[1]);
            speakBuffer = speakBuffer.slice(sentenceMatch[1].length);
          } else if (speakBuffer.length > 80) {
            queueSpeech(speakBuffer);
            speakBuffer = "";
          }
        }

        if (speakBuffer.trim()) queueSpeech(speakBuffer, false);
        if (fullText.trim()) {
          const nextMessages: Message[] = [
            { role: "user", content: userText },
            { role: "agent", content: fullText.trim() },
          ];
          setMessages((prev) => [...prev, ...nextMessages].slice(-8));
          addAgentMessageToMemory(fullText.trim());
        }
        await fetchBookings();
      } catch (error) {
        console.error(error);
        const fallback = currentLanguageRef.current === "ml-IN" ? "ക്ഷമിക്കണം, എനിക്ക് മനസ്സിലായില്ല. വീണ്ടും പറയാമോ?" : currentLanguageRef.current === "hi-IN" ? "माफ कीजिए, मैं समझ नहीं पाया। क्या आप फिर से कह सकते हैं?" : "Sorry, I didn’t understand that. Could you repeat?";
        setPartialAgentText(fallback);
        queueSpeech(fallback);
      } finally {
        setIsLoading(false);
      }
    },
    [addAgentMessageToMemory, fetchBookings, queueSpeech],
  );

  const clearSilenceTimer = () => {
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    silenceTimerRef.current = null;
  };

  const resetSilenceRetry = useCallback(() => {
    clearSilenceTimer();
    silenceTimerRef.current = setTimeout(() => {
      if (!isListeningRef.current || isSpeakingStateRef.current || isLoading) return;
      if (retryCountRef.current < 1) {
        retryCountRef.current += 1;
        const retryText = currentLanguageRef.current === "ml-IN" ? "കുറച്ച് വ്യക്തമായി വീണ്ടും പറയാമോ?" : currentLanguageRef.current === "hi-IN" ? "कृपया थोड़ा साफ़ बोलिए।" : "Please say that a little more clearly.";
        setPartialAgentText(retryText);
        queueSpeech(retryText);
      }
    }, 6500);
  }, [isLoading, queueSpeech]);

  const handleBookingResponse = async (text: string, language: LanguageCode, acknowledgement: string = "") => {
    setIsLoading(false);
    const state = bookingStateRef.current;
    const buildPrompt = (base: string) => acknowledgement ? `${acknowledgement} ${base}` : base;
    const say = (msg: string) => { setPartialAgentText(msg); queueSpeech(msg); setMessages(p => [...p, { role: "user", content: text }, { role: "agent", content: msg }]); };

    const intent = detectIntent(text);

    if (intent === "ROOM_INFO") {
      const info = language === "ml-IN" ? "ഞങ്ങൾക്ക് സിംഗിൾ, ഡബിൾ, സ്യൂട്ട് എന്നീ മൂന്ന് തരത്തിലുള്ള റൂമുകൾ ഉണ്ട്." : language === "hi-IN" ? "हमारे पास तीन प्रकार के कमरे हैं: सिंगल, डबल और सूट।" : "We have three types of rooms: Single (2 people ₹1000), Double (4 people ₹1800), and Suite (6 people ₹3000).";
      say(buildPrompt(info)); return;
    }

    if (state.step === "CONFIRM") {
      if (!state.room || !state.date || !state.time || !state.people || !state.cost || !state.bookingId) {
        state.step = !state.room ? "ASK_ROOM" : !state.date ? "ASK_DATE" : !state.time ? "ASK_TIME" : "ASK_PEOPLE";
        const missing = language === "ml-IN" ? "ക്ഷമിക്കണം, ചില വിവരങ്ങൾ കൂടി ആവശ്യമാണ്." : language === "hi-IN" ? "माफ कीजिए, कुछ जानकारी अभी भी चाहिए।" : "Sorry, I still need a few more details.";
        say(buildPrompt(missing)); return;
      }

      // ── Change room branch ────────────────────────────────────────────────
      if (/(change room|different room|other room|change the room|kamra badlo|kamra badlna|alag kamra|റൂം മാറ്റണം|മറ്റൊരു റൂം|room change)/i.test(text.toLowerCase())) {
        state.room = null;
        state.roomsNeeded = null;
        state.cost = null;
        state.bookingId = null;
        state.step = "ASK_ROOM";
        const q = language === "ml-IN"
          ? "ശരി, ഏത് തരം റൂം ആണ് വേണ്ടത്? സിംഗിൾ, ഡബിൾ അല്ലെങ്കിൽ സ്യൂട്ട്?"
          : language === "hi-IN"
          ? "ठीक है, आपको कौन सा रूम चाहिए? सिंगल, डबल या सूट?"
          : "Sure! Which room type would you like instead? Single, Double, or Suite?";
        say(buildPrompt(q)); return;
      }

      const ci = confirmIntent(text);
      if (ci === "positive") {
        try {
          const guestName = state.name || "Guest";
          await fetch("/api/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: guestName, room_id: state.room, date: state.date, time: state.time }) });
          const newBooking: DetailedBooking = { 
            bookingId: state.bookingId!, 
            room: state.room!, 
            roomsNeeded: state.roomsNeeded!, 
            name: guestName, 
            date: state.date!, 
            time: state.time!, 
            people: state.people!, 
            cost: state.cost! 
          };
          setAllDetailedBookings(prev => [newBooking, ...prev]);
          const ok = language === "ml-IN" ? `${guestName} ജി, നിങ്ങളുടെ റൂം വിജയകരമായി ബുക്ക് ചെയ്തു!` : language === "hi-IN" ? `${guestName} जी, आपका कमरा सफलतापूर्वक बुक हो गया है!` : `${guestName}, your room has been successfully booked!`;
          say(buildPrompt(ok));
          bookingStateRef.current = { step: null, room: null, date: null, time: null, people: null, roomsNeeded: null, bookingId: null, cost: null, name: null };
          fetchBookings();
        } catch {
          const fail = language === "ml-IN" ? "ക്ഷമിക്കണം, ബുക്കിംഗ് പരാജയപ്പെട്ടു." : language === "hi-IN" ? "माफ कीजिए, बुकिंग विफल रही।" : "Sorry, the booking failed.";
          say(buildPrompt(fail));
          bookingStateRef.current = { step: null, room: null, date: null, time: null, people: null, roomsNeeded: null, bookingId: null, cost: null, name: null };
        }
      } else if (ci === "negative") {
        const cancel = language === "ml-IN" ? "ബുക്കിംഗ് റദ്ദാക്കി." : language === "hi-IN" ? "बुकिंग रद्द कर दी गई।" : "Booking cancelled.";
        say(buildPrompt(cancel));
        bookingStateRef.current = { step: null, room: null, date: null, time: null, people: null, roomsNeeded: null, bookingId: null, cost: null, name: null };
      } else {
        // Unclear — ask again
        const reask = language === "ml-IN" ? "ബുക്കിംഗ് സ്ഥിരീകരിക്കണോ? 'അതെ' അല്ലെങ്കിൽ 'വേണ്ട' എന്ന് പറയുക." : language === "hi-IN" ? "क्या आप बुकिंग की पुष्टि करना चाहते हैं? 'हाँ' या 'नहीं' कहें।" : "Do you want to confirm the booking? Please say yes or no.";
        say(buildPrompt(reask));
      }
      return;
    }

    if (state.step === "ASK_ROOM" || state.step === null) {
      const room = extractRoom(text);
      if (room) {
        state.room = room;
        // Check if we already have date/time from the first utterance
        const dt = extractDateTime(text, language);
        if (dt.date) {
            console.log("Extracted date (early):", dt.date);
            state.date = dt.date;
        }
        if (dt.time) state.time = dt.time;

        if (state.date && state.time) {
          state.step = "ASK_PEOPLE";
          const q = language === "ml-IN" ? "എത്ര പേർ താമസിക്കും?" : language === "hi-IN" ? "कितने लोग रहेंगे?" : "Got the room, date and time! How many people will be staying?";
          say(buildPrompt(q));
        } else if (state.date) {
          state.step = "ASK_TIME";
          const q = language === "ml-IN" ? "ഏത് സമയത്താണ് വേണ്ടത്?" : language === "hi-IN" ? "किस समय चाहिए?" : "Got the room and date! What time do you prefer?";
          say(buildPrompt(q));
        } else {
          state.step = "ASK_DATE";
          const q = language === "ml-IN" ? "ഏത് ദിവസത്തേക്കാണ്?" : language === "hi-IN" ? "किस तारीख के लिए बुक करना है?" : "Got it! What date should I book it for?";
          say(buildPrompt(q));
        }
      } else {
        const q = language === "ml-IN" ? "ഏത് തരം റൂം ആണ് വേണ്ടത്? സിംഗിൾ, ഡബിൾ അല്ലെങ്കിൽ സ്യൂട്ട്?" : language === "hi-IN" ? "आपको किस प्रकार का रूम चाहिए? सिंगल, डबल या सूट?" : "Which room type do you need? Single, Double, or Suite?";
        say(buildPrompt(q));
      }
      return;
    }

    if (state.step === "ASK_DATE") {
      const dt = extractDateTime(text, language);
      console.log("Malayalam input:", text);
      console.log("Extracted date:", dt.date);
      
      if (dt.date) {
        state.date = dt.date;
        console.log("Stored date:", state.date);
        if (dt.time) state.time = dt.time;
        askedDateCountRef.current = 0; // reset on success

        if (state.time) {
          state.step = "ASK_PEOPLE";
          const q = language === "ml-IN" ? "എത്ര പേർ താമസിക്കും?" : language === "hi-IN" ? "कितने लोग रहेंगे?" : "How many people will be staying?";
          say(buildPrompt(q));
        } else {
          state.step = "ASK_TIME";
          const q = language === "ml-IN" ? "ഏത് സമയത്താണ് വേണ്ടത്?" : language === "hi-IN" ? "किस समय चाहिए?" : "What time do you prefer?";
          say(buildPrompt(q));
        }
      } else if (dt.time && !state.time) {
        state.time = dt.time;
        const q = language === "ml-IN" ? "ഏത് ദിവസത്തേക്കാണ്?" : language === "hi-IN" ? "किस तारीख के लिए?" : "Got the time! Which date should I book for?";
        say(buildPrompt(q));
      } else {
        askedDateCountRef.current += 1;
        // Hard stop safety: if stuck in loop, assume tomorrow if today passed or just move forward
        if (askedDateCountRef.current > 2) {
            console.log("Hard stop safety triggered for date.");
            if (!state.date) {
                const d = new Date(); d.setDate(d.getDate() + 1);
                state.date = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
            }
            state.step = "ASK_TIME";
            const q = language === "ml-IN" ? "ശരി, ഏത് സമയത്താണ് റൂം വേണ്ടത്?" : "Okay, what time do you need the room?";
            say(buildPrompt(q));
        } else {
            const q = language === "ml-IN" ? "ദയവായി തിയ്യതി പറയുക (ഉദാ: നാളെ, ഒക്ടോബർ 30)." : language === "hi-IN" ? "कृपया तारीख बताएं (जैसे कल, 30 अक्टूबर)।" : "Please tell me the date (e.g. tomorrow, October 30).";
            say(buildPrompt(q));
        }
      }
      return;
    }

    if (state.step === "ASK_TIME") {
      const dt = extractDateTime(text, language);
      const time = dt.time || extractTime(text);
      if (time) {
        state.time = time;
        state.step = "ASK_PEOPLE";
        const q = language === "ml-IN" ? "എത്ര പേർ താമസിക്കും?" : language === "hi-IN" ? "कितने लोग रहेंगे?" : "How many people will be staying?";
        say(buildPrompt(q));
      } else {
        const q = language === "ml-IN" ? "ദയവായി സമയം പറയുക (ഉദാ: 5 PM, രാവിലെ)." : language === "hi-IN" ? "किस समय चाहिए? जैसे शाम 5 बजे।" : "What time would you like? (e.g. 5 PM, morning)";
        say(buildPrompt(q));
      }
      return;
    }

    if (state.step === "ASK_PEOPLE") {
      const people = extractPeople(text);
      if (people) {
        state.people = people;
        let roomType = "Single";
        if (/suite/i.test(state.room!)) roomType = "Suite";
        else if (/double/i.test(state.room!)) roomType = "Double";
        const capacity = roomType === "Suite" ? 6 : roomType === "Double" ? 4 : 2;
        const basePrice = roomType === "Suite" ? 3000 : roomType === "Double" ? 1800 : 1000;
        const roomsNeeded = Math.ceil(people / capacity);
        let rec = "";
        if (roomsNeeded > 1) {
          if (roomType === "Double" && people === 6)
            rec = language === "ml-IN" ? `${people} പേർക്ക് 2 ഡബിൾ റൂമുകളോ 1 സ്യൂട്ടോ നല്ലതാണ്. ` : language === "hi-IN" ? `${people} लोगों के लिए 2 डबल रूम या 1 सूट की सलाह देता हूँ। ` : `For ${people} people, I recommend 2 double rooms or 1 suite. `;
          else
            rec = language === "ml-IN" ? `${people} പേർക്ക് ${roomsNeeded} ${roomType} റൂമുകൾ വേണ്ടിവരും. ` : language === "hi-IN" ? `${people} लोगों के लिए ${roomsNeeded} ${roomType} रूम चाहिए होगा। ` : `For ${people} people, you'll need ${roomsNeeded} ${roomType} rooms. `;
        }
        state.room = roomType;
        state.roomsNeeded = roomsNeeded;
        state.cost = basePrice * roomsNeeded;
        state.bookingId = "BK" + Math.floor(1000 + Math.random() * 9000);
        
        state.step = "ASK_NAME";
        const nameQ = (rec ? rec + " " : "") + askNamePrompt(language);
        say(buildPrompt(nameQ));
      } else {
        const q = language === "ml-IN" ? "എത്ര പേർ താമസിക്കും? ദയവായി ഒരു സംഖ്യ പറയുക." : language === "hi-IN" ? "कितने लोग रहेंगे? कृपया एक संख्या बताएं।" : "How many people will be staying? Please say a number.";
        say(buildPrompt(q));
      }
      return;
    }

    if (state.step === "ASK_NAME") {
      const trimmed = text.trim();
      if (trimmed.length > 0) {
        state.name = trimmed;
        state.step = "CONFIRM";
        const summary = language === "ml-IN"
          ? `ശരി ${state.name}! ബുക്കിംഗ് വിവരങ്ങൾ:\nബുക്കിംഗ് ഐഡി: ${state.bookingId}\nറൂം: ${state.room}\nമുറികൾ: ${state.roomsNeeded}\nതിയ്യതി: ${state.date}\nസമയം: ${state.time}\nആളുകൾ: ${state.people}\nആകെ തുക: ₹${state.cost}\nസ്ഥിരീകരിക്കണോ?`
          : language === "hi-IN"
          ? `ठीक है ${state.name} जी! बुकिंग विवरण:\nबुकिंग आईडी: ${state.bookingId}\nरूम: ${state.room}\nकमरे: ${state.roomsNeeded}\nतारीख: ${state.date}\nसमय: ${state.time}\nलोग: ${state.people}\nकुल कीमत: ₹${state.cost}\nक्या आप पुष्टि करना चाहते हैं?`
          : `Thank you, ${state.name}! Here's your booking summary:\nBooking ID: ${state.bookingId}\nRoom Type: ${state.room}\nRooms: ${state.roomsNeeded}\nDate: ${state.date}\nTime: ${state.time}\nPeople: ${state.people}\nTotal Cost: ₹${state.cost}\nDo you want to confirm?`;
        say(buildPrompt(summary));
      } else {
        say(buildPrompt(askNamePrompt(language)));
      }
      return;
    }
  };

  const startConversation = useCallback(async () => {
    setRecordingError("");
    playbackUnlockedRef.current = true;
    pendingPlaybackRef.current?.();
    pendingPlaybackRef.current = null;
    
    if (!hasWelcomedRef.current) {
        hasWelcomedRef.current = true;
        const lang = currentLanguageRef.current;
        const welcomeMessage = "Hi! I can help you book rooms. You can speak in English, Hindi, or Malayalam. Once we start, I will continue in the same language. Say 'switch to Hindi' anytime to change.";
        setPartialAgentText(welcomeMessage);
        queueSpeech(welcomeMessage);
        setMessages((prev) => [...prev, { role: "agent", content: welcomeMessage }]);
    }

    await startWaveform();
    activeAudioRef.current?.pause();
    finishActiveAudioRef.current?.();
    activeAudioRef.current = null;
    speakingQueueRef.current = [];
    isAudioQueueActiveRef.current = false;
    conversationActiveRef.current = true;
    setSpeakingState(false);

    if (!streamRef.current) {
        setRecordingError("Could not access microphone.");
        return;
    }
    
    const stream = streamRef.current;
    const audioTrack = stream.getAudioTracks()[0];
    const sampleRate = audioTrack.getSettings().sampleRate || 48000;

    const mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
    let audioChunks: Blob[] = [];

    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.onstop = async () => {
      const blob = new Blob(audioChunks, { type: "audio/webm" });
      audioChunks = [];
      
      if (!conversationActiveRef.current) return;

      if (blob.size < 1000 || isSpeakingStateRef.current) {
         if (conversationActiveRef.current) {
             setTimeout(() => {
                 try { mediaRecorder.start(); } catch (e) {}
             }, 50);
         }
         return;
      }

      setIsLoading(true);
      setInterimText("Processing audio...");
      
      try {
        const formData = new FormData();
        formData.append("audio", blob, "audio.webm");
        formData.append("sampleRate", sampleRate.toString());
        // Pass language hint to backend if locked
        if (languageLockedRef.current) {
            formData.append("language", currentLanguageRef.current);
        }
        
        const sttRes = await fetch("/api/stt", { method: "POST", body: formData });
        const sttData = await sttRes.json();
        
        if (sttData.error) throw new Error(sttData.error);
        
        if (!sttData.transcript || sttData.confidence < 0.4) {
           console.log("[STT] Low confidence or no transcript. Falling back.", sttData);
           resetSilenceRetry();
           setIsLoading(false);
           setInterimText("");
           if (conversationActiveRef.current) mediaRecorder.start();
           return;
        }
        const transcript = sttData.transcript;
        const normalizedTranscript = transcript.toLowerCase();
        
        // === MANUAL LANGUAGE SWITCH (highest priority — bypasses lock) ===
        const langSwitch = detectLanguageSwitch(transcript);
        if (langSwitch) {
            if (currentLanguageRef.current !== langSwitch) {
                previousLanguageRef.current = currentLanguageRef.current;
                currentLanguageRef.current = langSwitch;
                setCurrentLanguage(langSwitch);
                memoryRef.current.lastLanguage = langSwitch;
            }
            // Lock to the manually chosen language immediately
            languageLockedRef.current = true;
            languageConfidenceCountRef.current = 3;
            lastDetectedLanguageRef.current = langSwitch;
            consecutiveLanguageCountRef.current = 0;

            const acknowledgement = langSwitch === "en-IN" ? "Alright, switching to English." 
                                  : langSwitch === "hi-IN" ? "ठीक है, अब हिंदी में बात करेंगे।" 
                                  : "ശരി, ഇനി മലയാളത്തിൽ സംസാരിക്കാം.";
            setPartialAgentText(acknowledgement);
            queueSpeech(acknowledgement);
            setMessages((prev) => [...prev, { role: "user", content: transcript }, { role: "agent", content: acknowledgement }]);
            setIsLoading(false);
            setInterimText("");
            return;
        }

        // === AUTOMATIC LANGUAGE DETECTION (respects lock) ===
        let rawDetectedLang: LanguageCode;
        const devanagariCount = [...transcript].filter(c => c >= "\u0900" && c <= "\u097f").length;
        const malayalamCount = [...transcript].filter(c => c >= "\u0d00" && c <= "\u0d7f").length;
        const hindiKeywords = ["mujhe", "chahiye", "kamra", "karna", "hai", "haan", "nahi", "theek"];
        const hindiKeywordCount = hindiKeywords.filter(k => normalizedTranscript.includes(k)).length;

        if (malayalamCount > 0) rawDetectedLang = "ml-IN";
        else if (devanagariCount > 0 || hindiKeywordCount >= 2) rawDetectedLang = "hi-IN";
        else rawDetectedLang = sttData.language?.startsWith("ml") ? "ml-IN" 
              : sttData.language?.startsWith("hi") ? "hi-IN" 
              : "en-IN";

        let hasSwitched = false;
        let detectedLang: LanguageCode;

        if (isFirstInteractionRef.current) {
            // === FIRST TURN: immediate detect + lock, no counting needed ===
            isFirstInteractionRef.current = false;
            if (rawDetectedLang !== currentLanguageRef.current) {
                hasSwitched = true;
                previousLanguageRef.current = currentLanguageRef.current;
                currentLanguageRef.current = rawDetectedLang;
                setCurrentLanguage(rawDetectedLang);
                memoryRef.current.lastLanguage = rawDetectedLang;
            }
            languageLockedRef.current = true;
            languageConfidenceCountRef.current = 3;
            lastDetectedLanguageRef.current = rawDetectedLang;
            detectedLang = currentLanguageRef.current;
            console.log("[Language] First interaction — immediate lock to", detectedLang);
        } else if (languageLockedRef.current) {
            // === LOCKED: always use current language, ignore detection ===
            detectedLang = currentLanguageRef.current;
        } else {
            // === UNLOCKED: confidence counting ===
            if (rawDetectedLang === lastDetectedLanguageRef.current) {
                languageConfidenceCountRef.current += 1;
            } else {
                languageConfidenceCountRef.current = 1;
                lastDetectedLanguageRef.current = rawDetectedLang;
            }

            const count = languageConfidenceCountRef.current;

            if (count >= 2 && rawDetectedLang !== currentLanguageRef.current) {
                hasSwitched = true;
                previousLanguageRef.current = currentLanguageRef.current;
                currentLanguageRef.current = rawDetectedLang;
                setCurrentLanguage(rawDetectedLang);
                memoryRef.current.lastLanguage = rawDetectedLang;
            }

            if (count >= 3) {
                languageLockedRef.current = true;
                console.log("[Language] LOCKED to", currentLanguageRef.current);
            }

            detectedLang = currentLanguageRef.current;
        }

        console.log("Detected:", rawDetectedLang);
        console.log("Current:", detectedLang);
        console.log(`[STT Output] ${transcript} (${detectedLang}, conf: ${sttData.confidence}, switched: ${hasSwitched})`);
        
        setLastUserText(transcript);
        setInterimText("");
        
        const acknowledgement = hasSwitched ? (languageSwitchAcknowledgement[detectedLang] || "") : "";
        
        if (bookingStateRef.current.step !== null) {
          handleBookingResponse(transcript, detectedLang, acknowledgement);
        } else {
          const intent = detectIntent(transcript);
          if (intent === "BOOK_ROOM") {
            bookingStateRef.current = { step: "ASK_ROOM", room: null, date: null, time: null, people: null, roomsNeeded: null, bookingId: null, cost: null, name: null };
            handleBookingResponse(transcript, detectedLang, acknowledgement);
            return;
          } else {
            const memory = updateMemoryFromTurn(transcript, detectedLang);
            streamAgentResponse(transcript, detectedLang, memory, acknowledgement);
          }
        }

      } catch (err) {
        console.error("STT Pipeline Error:", err);
        setIsLoading(false);
        setInterimText("");
        if (conversationActiveRef.current) mediaRecorder.start();
      }
    };

    isListeningRef.current = true;
    setIsListening(true);
    resetSilenceRetry();
    mediaRecorder.start();

    // VAD
    const audioContext = audioContextRef.current!;
    const analyser = audioContext.createAnalyser();
    analyser.minDecibels = -70;
    const source = audioContext.createMediaStreamSource(stream);
    source.connect(analyser);
    
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    let silenceStart = performance.now();
    let hasSpoken = false;

    const checkSilence = () => {
      if (!conversationActiveRef.current) return;
      if (mediaRecorder.state !== "recording") {
         requestAnimationFrame(checkSilence);
         return;
      }

      analyser.getByteFrequencyData(dataArray);
      const average = dataArray.reduce((sum, val) => sum + val, 0) / dataArray.length;

      if (average > 10 && !isSpeakingStateRef.current) {
         silenceStart = performance.now();
         hasSpoken = true;
         // Barge in
         if (activeAudioRef.current && !activeAudioRef.current.paused) {
            activeAudioRef.current.pause();
            activeAudioRef.current.currentTime = 0;
            finishActiveAudioRef.current?.();
         }
      } else {
         if (hasSpoken && performance.now() - silenceStart > 1200) {
            mediaRecorder.stop();
            hasSpoken = false; 
         }
      }
      requestAnimationFrame(checkSilence);
    };
    
    requestAnimationFrame(checkSilence);

  }, [resetSilenceRetry, streamAgentResponse, updateMemoryFromTurn, queueSpeech]);

  const stopConversation = useCallback(() => {
    conversationActiveRef.current = false;
    isListeningRef.current = false;
    setIsListening(false);
    clearSilenceTimer();
    try {
      recognitionRef.current?.abort?.();
    } catch {
      recognitionRef.current?.stop?.();
    }
    recognitionRef.current = null;
    activeAudioRef.current?.pause();
    finishActiveAudioRef.current?.();
    activeAudioRef.current = null;
    speakingQueueRef.current = [];
    isAudioQueueActiveRef.current = false;
    setSpeakingState(false);
    stopWaveform();
  }, [setSpeakingState]);

  useEffect(() => {
    resumeListeningAfterSpeechRef.current = () => {
      if (!conversationActiveRef.current) return;
      startConversation();
    };
  }, [startConversation]);

  const recentMessages = [
    lastUserText ? { role: "user" as const, content: lastUserText } : null,
    partialAgentText ? { role: "agent" as const, content: partialAgentText } : null,
  ].filter(Boolean) as Message[];

  return (
    <div className="flex h-screen bg-slate-950 text-slate-100">
      <main className="flex flex-1 flex-col items-center justify-between bg-[radial-gradient(circle_at_center,rgba(34,197,94,0.14),transparent_34%),linear-gradient(180deg,#0f172a,#020617)] px-8 py-6">
        <header className="flex w-full items-center justify-between border-b border-emerald-500/20 pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">AI Hotel Receptionist</h1>
            <p className="mt-1 text-sm text-emerald-300/80">Auto language voice booking desk</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-md border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-sm font-medium text-emerald-200 shadow-[0_0_22px_rgba(34,197,94,0.12)]">
              {languageLabels[currentLanguage]}
            </div>
            <button
              onClick={exportToCSV}
              disabled={allDetailedBookings.length === 0}
              className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-emerald-400/20 bg-slate-900/80 text-emerald-300 shadow-sm hover:bg-emerald-500/10 disabled:opacity-30 disabled:cursor-not-allowed"
              title={allDetailedBookings.length === 0 ? "No bookings to export" : "Export all bookings as CSV"}
            >
              <Download size={18} />
            </button>
          </div>
        </header>

        <section className="flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-8">
          <div className="flex h-28 items-center gap-2" aria-hidden="true">
            {Array.from({ length: 24 }).map((_, index) => {
              const height = 18 + Math.sin(index * 0.8) * 8 + waveformLevel * (index % 3 === 0 ? 92 : 64);
              return (
                <span
                  key={index}
                  className={`w-2 rounded-full transition-all duration-150 ${isListening ? "bg-emerald-400 shadow-[0_0_18px_rgba(34,197,94,0.85)]" : "bg-slate-700"}`}
                  style={{ height: `${Math.max(12, height)}px` }}
                />
              );
            })}
          </div>

          <div className="min-h-44 w-full space-y-4 text-center">
            {recentMessages.length === 0 && (
              <div className="text-slate-400">
                <p className="text-xl font-medium text-slate-200">Press the microphone and start speaking.</p>
                <p className="mt-2 text-sm">Language is detected automatically.</p>
              </div>
            )}
            {recentMessages.map((message, index) => (
              <p
                key={`${message.role}-${index}`}
                className={message.role === "user" ? "text-lg text-slate-400" : "text-2xl font-semibold leading-relaxed text-white"}
              >
                {message.content}
              </p>
            ))}
            {interimText && <p className="text-base text-emerald-300/70">{interimText}</p>}
            {recordingError && <p className="rounded-md border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-200">{recordingError}</p>}
          </div>

        </section>

        <footer className="flex items-center gap-5 pb-5">
          {isListening && (
            <button
              onClick={stopConversation}
              className="flex h-14 w-14 items-center justify-center rounded-full border border-red-400/30 bg-red-500/10 text-red-300 shadow-sm hover:bg-red-500/20"
              title="Stop"
            >
              <Square size={24} />
            </button>
          )}
          <button
            onClick={isListening ? stopConversation : startConversation}
            disabled={isLoading && !isListening}
            className={`flex h-24 w-24 items-center justify-center rounded-full text-white shadow-xl transition ${
              isListening ? "bg-emerald-500 ring-8 ring-emerald-400/20 shadow-[0_0_42px_rgba(34,197,94,0.55)]" : "bg-emerald-500 ring-8 ring-emerald-400/15 hover:bg-emerald-400 shadow-[0_0_34px_rgba(34,197,94,0.36)]"
            } disabled:opacity-50`}
            title={isListening ? "Stop listening" : "Start listening"}
          >
            {isListening ? <Square size={42} /> : <Mic size={42} />}
          </button>
        </footer>
      </main>

      <aside className="w-[340px] border-l border-emerald-500/20 bg-slate-950 p-6 shadow-sm">
        <h2 className="border-b border-emerald-500/20 pb-3 text-lg font-bold text-white">Confirmed Bookings</h2>
        <div id="confirmed-bookings" className="mt-5 space-y-4 overflow-y-auto h-[calc(100vh-180px)] pr-2">
          {allDetailedBookings.length === 0 ? (
            <p className="mt-10 text-center text-sm text-slate-500">Bookings will appear here.</p>
          ) : (
            allDetailedBookings.map((booking) => (
              <div key={booking.bookingId} className="w-full overflow-hidden rounded-xl border border-emerald-500/20 bg-slate-900/60 shadow-[0_0_20px_rgba(34,197,94,0.1)] backdrop-blur-sm text-left">
                {/* Header — always visible */}
                <div className="p-4 pb-2">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-medium text-emerald-400 tracking-wide uppercase text-[10px]">Confirmed</h3>
                    <span className="text-[9px] text-slate-500 font-mono">{booking.bookingId}</span>
                  </div>
                  <div className="flex items-center gap-2.5 mb-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-xs shrink-0">
                      {booking.name.charAt(0)}
                    </div>
                    <div>
                      <p className="font-semibold text-sm text-white">{booking.room} Room</p>
                      <p className="text-[10px] text-slate-400">{booking.name}</p>
                    </div>
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-300">
                    <div className="flex justify-between">
                      <span className="text-slate-400">📅 Date</span>
                      <span className="font-medium text-white">{booking.date}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">⏰ Time</span>
                      <span className="font-medium text-white">
                        {booking.time} ({getTimePeriod(booking.time)})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Expand/Collapse button */}
                <button
                  onClick={() => toggleExpanded(booking.bookingId)}
                  className="w-full flex items-center justify-center gap-1 py-2 border-t border-slate-800 text-[10px] font-medium text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/5 transition-colors"
                >
                  {expandedIds[booking.bookingId] ? <>▲ Hide</> : <>▼ Details</>}
                </button>

                {/* Expanded details */}
                {expandedIds[booking.bookingId] && (
                  <div className="px-4 pb-4 pt-2 border-t border-slate-800 space-y-2 text-xs text-slate-300">
                    <div className="flex justify-between">
                      <span className="text-slate-400">👥 People</span>
                      <span className="font-medium text-white">{booking.people}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">🏨 Rooms</span>
                      <span className="font-medium text-white">{booking.roomsNeeded}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">💰 Total Cost</span>
                      <span className="font-semibold text-white">₹{booking.cost}</span>
                    </div>
                    <button
                      onClick={() => downloadBill(booking)}
                      className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 py-2 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 transition-colors"
                    >
                      <Download size={12} />
                      Download Bill
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
