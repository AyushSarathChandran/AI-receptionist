const textToSpeech = require('@google-cloud/text-to-speech');
const dotenv = require('dotenv');
const fs = require('fs');

const env = fs.readFileSync('.env.local', 'utf-8');
const keyMatch = env.match(/GOOGLE_APPLICATION_CREDENTIALS=\"?([^\n\"]+)\"?/);
if (keyMatch) {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = keyMatch[1].trim().replace(/\r/g, '');
}

async function testTTS() {
  try {
    const client = new textToSpeech.TextToSpeechClient();
    const request = {
      input: { text: 'നമസ്കാരം, ഞാൻ സഹായിക്കാം' }, // "Hello, I can help"
      voice: { languageCode: 'ml-IN', name: 'ml-IN-Standard-A' },
      audioConfig: { audioEncoding: 'MP3' },
    };
    
    console.log("Testing Google Cloud TTS for Malayalam...");
    const [response] = await client.synthesizeSpeech(request);
    console.log("TTS Success! Audio length:", response.audioContent.length);
  } catch (error) {
    console.error("TTS Failed:", error.message);
  }
}

testTTS();
