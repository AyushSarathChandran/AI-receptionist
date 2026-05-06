import { NextRequest, NextResponse } from "next/server";
import speech from "@google-cloud/speech";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const audioBlob = formData.get("audio") as Blob;
    const sampleRateHertz = parseInt(formData.get("sampleRate") as string, 10) || 48000;

    if (!audioBlob) return NextResponse.json({ error: "No audio" }, { status: 400 });

    const buffer = Buffer.from(await audioBlob.arrayBuffer());
    const audioBytes = buffer.toString("base64");

    const speechClient = new speech.SpeechClient({ fallback: true });
    const languages = ["ml-IN", "hi-IN", "en-IN"];

    // Parallel STT passes
    const sttPromises = languages.map(async (lang) => {
      try {
        const [response] = await speechClient.recognize({
          audio: { content: audioBytes },
          config: {
            encoding: "WEBM_OPUS",
            sampleRateHertz,
            languageCode: lang,
            model: "latest_short",
            enableAutomaticPunctuation: true,
          },
        });
        
        const result = response.results?.[0];
        if (!result || !result.alternatives || result.alternatives.length === 0) {
          return { language: lang, transcript: "", confidence: 0 };
        }
        
        const alt = result.alternatives[0];
        return {
          language: lang,
          transcript: alt.transcript || "",
          confidence: alt.confidence || 0,
        };
      } catch (err) {
        console.error(`STT error for ${lang}:`, err);
        return { language: lang, transcript: "", confidence: 0 };
      }
    });

    const results = await Promise.all(sttPromises);
    console.log("[STT Multi-pass Results]:", results);

    const validResults = results.filter(r => r.transcript.trim() !== "");
    
    if (validResults.length === 0) {
      return NextResponse.json({ transcript: "", language: "", confidence: 0, results });
    }

    // Sort by confidence, prioritize longer transcripts if confidence is close
    validResults.sort((a, b) => {
      if (Math.abs(b.confidence - a.confidence) < 0.05) {
        return b.transcript.length - a.transcript.length;
      }
      return b.confidence - a.confidence;
    });
    
    const best = validResults[0];
    
    return NextResponse.json({
       transcript: best.transcript,
       language: best.language,
       confidence: best.confidence,
       results
    });

  } catch (error: any) {
    console.error("STT Route Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
