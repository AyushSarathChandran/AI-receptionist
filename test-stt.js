const speech = require('@google-cloud/speech');
const fs = require('fs');

const env = fs.readFileSync('.env.local', 'utf-8');
const keyMatch = env.match(/GOOGLE_APPLICATION_CREDENTIALS=\"?([^\n\"]+)\"?/);
if (keyMatch) {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = keyMatch[1].trim().replace(/\r/g, '');
}

console.log("Using credentials:", process.env.GOOGLE_APPLICATION_CREDENTIALS);

async function testSTT() {
  const client = new speech.SpeechClient();
  console.log("Client created.");
  
  try {
    // Just an empty tiny buffer to test auth
    const audioBytes = Buffer.from([]).toString('base64');
    const request = {
      audio: { content: audioBytes },
      config: {
        encoding: 'LINEAR16',
        sampleRateHertz: 16000,
        languageCode: 'en-US',
      },
    };
    
    console.log("Sending request...");
    const [response] = await client.recognize(request);
    console.log("Success! STT is authenticated and working.");
  } catch (err) {
    console.error("STT Error details:", err);
  }
}

testSTT();
