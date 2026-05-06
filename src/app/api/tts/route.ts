import { NextRequest, NextResponse } from "next/server";
import textToSpeech from "@google-cloud/text-to-speech";
import { googleTtsVoices, normalizeLanguage } from "@/lib/language";

export const runtime = "nodejs";

const ttsClient = new textToSpeech.TextToSpeechClient({ fallback: true });

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const text = String(body.text || "").trim();
    const language = normalizeLanguage(body.language || "en-IN");
    const voiceName = googleTtsVoices[language];

    if (!text) {
      console.error("[TTS] Missing text payload");
      return NextResponse.json({ error: "No text provided" }, { status: 400 });
    }

    console.log("[TTS] Request", {
      languageCode: language,
      voiceName,
      audioEncoding: "MP3",
      textLength: text.length,
    });

    const [ttsResponse] = await ttsClient.synthesizeSpeech({
      input: { text },
      voice: {
        languageCode: language,
        name: voiceName,
      },
      audioConfig: {
        audioEncoding: "MP3",
        speakingRate: language === "ml-IN" ? 0.92 : 1,
        pitch: 0,
      },
    });

    const audioContent = ttsResponse.audioContent;
    const audioBase64 = Buffer.isBuffer(audioContent)
      ? audioContent.toString("base64")
      : typeof audioContent === "string"
        ? audioContent
        : audioContent
          ? Buffer.from(audioContent as Uint8Array).toString("base64")
          : "";

    console.log("[TTS] Response", {
      hasAudioContent: Boolean(audioContent),
      audioContentType: typeof audioContent,
      base64Length: audioBase64.length,
      responseKeys: Object.keys(ttsResponse),
    });

    if (!audioBase64) {
      console.error("[TTS] Empty audioContent", ttsResponse);
      return NextResponse.json({ error: "TTS returned empty audioContent" }, { status: 502 });
    }

    return NextResponse.json({
      audioBase64,
      mimeType: "audio/mpeg",
      languageCode: language,
      voiceName,
    });
  } catch (error: any) {
    console.error("[TTS] Failed", error);
    return NextResponse.json({ error: error?.message || "TTS failed" }, { status: 500 });
  }
}
