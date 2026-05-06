import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { bookRoomTool, getAvailableRoomsTool } from "./tools";
import { getLanguageSystemPrompt, LanguageCode } from "./language";

export const getAgentExecutor = (language: LanguageCode = "en-IN") => {
  const llm = new ChatGoogleGenerativeAI({
    model: "gemini-2.5-flash",
    temperature: 0,
    apiKey: process.env.GOOGLE_API_KEY,
  });

  const tools = [bookRoomTool, getAvailableRoomsTool];

  const systemPrompt = `${getLanguageSystemPrompt(language)}

BOOKING PROCESS (STRICT INSTRUCTIONS):
When a user expresses intent to book a room, you MUST follow this precise sequential flow:
STEP 1: Acknowledge the request, and say: "I will gladly book the room for you, but I need to ask you 4 quick questions. Is that ok?" (Translate this to their language).
STEP 2: WAIT for the user to say "Yes" or agree. Do not ask any booking questions yet.
STEP 3: If they agree, ask for ONLY their Guest Name. Wait for their response.
STEP 4: Ask for ONLY the Date of check-in. Wait for their response.
STEP 5: Ask for ONLY the Time of check-in. Wait for their response.
STEP 6: Ask for ONLY the Room Type (Standard, Deluxe, or Suite). Wait for their response.

CRITICAL RULE: NEVER ask for more than one detail at a time. Always wait for the user to answer the current question before moving to the next one.
Once you have collected all 4 details sequentially, use the 'book_room' tool to finalize the booking.
You can use the 'get_available_rooms' tool to see what room types are offered.`;

  return createReactAgent({
    llm,
    tools,
    messageModifier: systemPrompt,
  });
};
