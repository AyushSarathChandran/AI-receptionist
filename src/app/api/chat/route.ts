import { NextRequest } from "next/server";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { createBooking, listRooms } from "@/lib/bookings";
import { getLanguageSystemPrompt, normalizeLanguage } from "@/lib/language";

export const runtime = "nodejs";

type ClientMessage = { role: "user" | "agent"; content: string };

type ConversationMemory = {
  lastRoom?: string;
  lastDate?: string;
  lastLanguage?: string;
  lastUserIntent?: string;
  recentMessages?: ClientMessage[];
};

type BookingDraft = {
  should_book?: boolean;
  guest_name?: string;
  user?: string;
  room_id?: string;
  room_type?: string;
  date?: string;
  time?: string;
};

const encoder = new TextEncoder();

const extractText = (content: unknown) => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) return String(part.text);
        return "";
      })
      .join("");
  }
  return "";
};

const parseJsonObject = (text: string): BookingDraft => {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return {};
  try {
    return JSON.parse(match[0]) as BookingDraft;
  } catch {
    return {};
  }
};

const toMessages = (history: ClientMessage[]) =>
  history.slice(-8).map((msg) => (msg.role === "user" ? new HumanMessage(msg.content) : new AIMessage(msg.content)));

async function extractBookingDraft(history: ClientMessage[], latestMessage: string, memory: ConversationMemory): Promise<BookingDraft> {
  const llm = new ChatGoogleGenerativeAI({
    model: "gemini-2.5-flash-lite",
    temperature: 0,
    apiKey: process.env.GOOGLE_API_KEY,
  });

  const transcript = [...(memory.recentMessages || []), ...history.slice(-8), { role: "user", content: latestMessage }]
    .map((msg) => `${msg.role}: ${msg.content}`)
    .join("\n");

  const result = await llm.invoke([
    new SystemMessage(`Extract a hotel booking only when the user has clearly supplied enough details and the latest user message clearly confirms the booking.
Return only JSON with these keys:
{
  "should_book": boolean,
  "guest_name": string,
  "room_id": string,
  "room_type": "Standard" | "Deluxe" | "Suite" | "",
  "date": string,
  "time": string
}
Use room ids standard-101, deluxe-201, suite-301 when the user gives a room type.
Set should_book false unless guest_name, room_id or room_type, date, and time are available.
Set should_book false if the latest user message is only providing details and has not clearly agreed to confirm.
Confirmation words can include yes, confirm, okay, proceed, haan, theek hai, ठीक है, हाँ, ശരി, അതെ.
Use this lightweight memory when the latest turn is partial: ${JSON.stringify(memory)}`),
    new HumanMessage(transcript),
  ]);

  return parseJsonObject(extractText(result.content));
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const message = String(body.message || "").trim();
  const history = (Array.isArray(body.chat_history) ? body.chat_history : []) as ClientMessage[];
  const language = normalizeLanguage(body.language || "en-IN");
  const memory = (body.memory && typeof body.memory === "object" ? body.memory : {}) as ConversationMemory;

  if (!message) {
    return new Response("No message provided", { status: 400 });
  }

  console.log("[Chat] Request context", {
    language,
    memory,
    historyCount: history.length,
  });

  const bookingDraft = await extractBookingDraft(history, message, memory);
  console.log("[Chat] Booking draft", bookingDraft);
  const bookingResult =
    bookingDraft.should_book && bookingDraft.date && (bookingDraft.room_id || bookingDraft.room_type)
      ? createBooking({
          guest_name: bookingDraft.guest_name || bookingDraft.user,
          user: bookingDraft.user || bookingDraft.guest_name,
          room_id: bookingDraft.room_id,
          room_type: bookingDraft.room_type,
          date: bookingDraft.date,
          time: bookingDraft.time,
        })
      : null;

  const bookingContext = bookingResult
    ? bookingResult.success
      ? `Booking validation result: CONFIRMED. Booking JSON: ${JSON.stringify(bookingResult.booking)}`
      : `Booking validation result: FAILED. Reason: ${bookingResult.message}`
    : "Booking validation result: no complete booking to confirm yet.";

  const llm = new ChatGoogleGenerativeAI({
    model: "gemini-2.5-flash",
    temperature: 0.2,
    apiKey: process.env.GOOGLE_API_KEY,
    streaming: true,
  });

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const messages = [
          new SystemMessage(`${getLanguageSystemPrompt(language)}
Available rooms: ${JSON.stringify(listRooms())}
Short-term memory: ${JSON.stringify(memory)}
Memory usage rules:
- Use lastRoom and lastDate to understand partial follow-up answers.
- Use lastUserIntent to continue the current flow naturally.
- Use recentMessages only for immediate context.
- If room and date are known but confirmation is missing, ask for confirmation instead of booking.
- Keep the response in ${language} exactly.
- Do not mix languages. Use only the current language, except unavoidable room ids or names.
- IMPORTANT: Respond ONLY in ${language === 'ml-IN' ? 'natural Malayalam' : language === 'hi-IN' ? 'natural spoken Hindi' : 'English'}.
${bookingContext}`),
          ...toMessages(history),
          new HumanMessage(message),
        ];

        let fullResponse = "";
        const responseStream = await llm.stream(messages);
        for await (const chunk of responseStream) {
          fullResponse += extractText(chunk.content);
        }
        
        let needsRegeneration = false;
        let strictPrompt = "";
        
        const englishLetterCount = (fullResponse.match(/[a-zA-Z]/g) || []).length;
        if (language === "ml-IN" && englishLetterCount > fullResponse.length * 0.4) {
           needsRegeneration = true;
           strictPrompt = "CRITICAL: You MUST write your response in Malayalam script ONLY. DO NOT use English letters.";
        } else if (language === "hi-IN" && englishLetterCount > fullResponse.length * 0.4) {
           needsRegeneration = true;
           strictPrompt = "CRITICAL: You MUST write your response in Devanagari Hindi script ONLY. DO NOT use English letters.";
        }
        
        if (needsRegeneration) {
           messages.push(new AIMessage(fullResponse));
           messages.push(new HumanMessage(strictPrompt));
           
           const retryStream = await llm.stream(messages);
           let retryResponse = "";
           for await (const chunk of retryStream) {
              const text = extractText(chunk.content);
              retryResponse += text;
              if (text) controller.enqueue(encoder.encode(text));
           }
           if (!retryResponse.trim()) throw new Error("Empty retry LLM response");
        } else {
           if (!fullResponse.trim()) throw new Error("Empty LLM response");
           controller.enqueue(encoder.encode(fullResponse));
        }
      } catch (error) {
        console.error("Streaming chat error:", error);
        const fallbackMsg = language === "ml-IN" ? "ക്ഷമിക്കണം, എനിക്ക് മനസ്സിലായില്ല. വീണ്ടും പറയാമോ?" : language === "hi-IN" ? "माफ कीजिए, मैं समझ नहीं पाया। क्या आप फिर से कह सकते हैं?" : "Sorry, I didn’t understand that. Could you repeat?";
        controller.enqueue(encoder.encode(fallbackMsg));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
