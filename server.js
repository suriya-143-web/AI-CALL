import express from "express";
import fs from "fs";
import twilio from "twilio";
import { GoogleGenAI } from "@google/genai";

const app = express();
app.use(express.urlencoded({ extended: true }), express.json(), express.static("public"));
app.get("/", (req, res) => res.sendFile(process.cwd() + "/index.html"));
const { ADMIN_KEY, GEMINI_API_KEY, TWILIO_AUTH_TOKEN } = process.env;
if (!ADMIN_KEY || !GEMINI_API_KEY || !TWILIO_AUTH_TOKEN) throw new Error("ADMIN_KEY, GEMINI_API_KEY, TWILIO_AUTH_TOKEN தேவை");
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

let data = { current: false, water: false, time: "சாயங்காலம்", people: [] };
try { data = JSON.parse(fs.readFileSync("data.json", "utf8")); } catch {}

const last10 = n => String(n || "").replace(/\D/g, "").slice(-10);
const status = () => `${data.current ? "கரண்ட் இருக்கு" : "கரண்ட் இல்ல"}. ` +
  (data.water ? "தண்ணி வருது." : `தண்ணி இப்போ வராது. ${data.time} வரும்.`);

// App-க்கான API (password தேவை)
const auth = (req, res, next) => req.get("x-admin-key") === ADMIN_KEY ? next() : res.sendStatus(401);
app.get("/api/data", auth, (req, res) => res.json(data));
app.post("/api/data", auth, (req, res) => {
  const { current, water, time, people } = req.body;
  data = {
    current: !!current, water: !!water,
    time: String(time || "சாயங்காலம்").slice(0, 100),
    people: (Array.isArray(people) ? people : []).filter(p => last10(p.phone).length === 10)
  };
  fs.writeFileSync("data.json", JSON.stringify(data));
  res.json(data);
});

// Twilio கால்
const hook = twilio.webhook({ protocol: "https" });
const voice = { language: "ta-IN", voice: "Google.ta-IN-Standard-A" };

function reply(res, text) {
  const r = new twilio.twiml.VoiceResponse();
  const g = r.gather({ input: "speech", language: "ta-IN", action: "/voice/ask", speechTimeout: "auto" });
  g.say(voice, text);
  r.say(voice, "சரிங்க, நன்றி.");
  res.type("text/xml").send(r.toString());
}

// பட்டியல்ல இருக்கிறவங்களுக்கு மட்டும்
function allowed(req, res, next) {
  if (data.people.some(p => last10(p.phone) === last10(req.body.From))) return next();
  const r = new twilio.twiml.VoiceResponse();
  r.reject();
  res.type("text/xml").send(r.toString());
}

app.post("/voice/incoming", hook, allowed, (req, res) =>
  reply(res, `வணக்கம். ${status()} வேற ஏதாவது கேட்கணுமா?`));

app.post("/voice/ask", hook, allowed, async (req, res) => {
  const q = req.body.SpeechResult || "";
  let answer = status();
  try {
    const out = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: q,
      config: {
        systemInstruction: `நீ தண்ணி விடுறவரோட போன் உதவியாளர். பேச்சுத் தமிழ்ல 1-2 வாக்கியத்தில் பதில் சொல். இன்றைய நிலவரம்: ${status()} இதில் இல்லாத தகவலை கற்பனை செய்யாதே; தெரியலன்னா தெரியலன்னு சொல். Emoji, குறியீடுகள் வேண்டாம்.`,
        abortSignal: AbortSignal.timeout(8000)
      }
    });
    if (out.text) answer = out.text.trim();
  } catch (e) { console.error(e.message); }
  reply(res, answer);
});

app.listen(process.env.PORT || 3000);
