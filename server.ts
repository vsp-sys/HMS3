import express from "express";
import path from "path";
import nodemailer from "nodemailer";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

// Lazy initialization of Gemini client to prevent crash when GEMINI_API_KEY is missing/stale on startup
let aiInstance: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  if (!aiInstance) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY environment variable is required but missing. Configure it in Settings > Secrets.");
    }
    aiInstance = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
  }
  return aiInstance;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Enable JSON request body parsing
  app.use(express.json());

  // Google AI Translation Endpoint
  app.post("/api/translate", async (req, res) => {
    const { texts, targetLanguage } = req.body;

    if (!texts || !Array.isArray(texts) || texts.length === 0 || !targetLanguage) {
      return res.status(400).json({
        success: false,
        error: "Required parameters 'texts' (non-empty array) or 'targetLanguage' (string) are missing."
      });
    }

    try {
      const ai = getGeminiClient();
      const prompt = `You are a high-fidelity expert machine translation engine. Translate the following list of English strings into ${targetLanguage}, specialized for a clinical Medical Portal (Hospital Management System).
      
CRITICAL INSTRUCTIONS:
1. Do not translate variables (e.g. #CONF-..., codes, numbers), raw HTML elements or class names, or specific branding words unless clinically relevant (keep "MedCore" as is).
2. Retain exactly the same capitalization, punctuation, trailing / leading whitespace properties.
3. Align translations contextually with medical workflow terminology (e.g., triage, prescriptions, vitals, floor, inpatient).
4. Return the result strictly as a JSON array of strings matching the order and number of elements of the input array.
5. Do NOT include markdown blocks like \`\`\`json, do not provide any trailing comments, preamble, or footer text. Return ONLY the raw valid JSON.

Input JSON string array: ${JSON.stringify(texts)}`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json"
        }
      });

      let jsonText = response.text || "[]";
      // Clear out possible markdown markers returned despite strict instructions
      jsonText = jsonText.trim();
      if (jsonText.startsWith("```")) {
        jsonText = jsonText.replace(/^```(?:json)?\n?|```$/g, "").trim();
      }

      const translated = JSON.parse(jsonText);
      return res.json({
        success: true,
        translations: translated
      });
    } catch (err: any) {
      console.error("[Ai Translation Error] Server failed translation:", err);
      return res.status(500).json({
        success: false,
        error: `AI Translation pipeline failed: ${err.message || 'Key configuration missing or rate-limited.'}`
      });
    }
  });

  // API router FIRST
  app.post("/api/send-otp", async (req, res) => {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({ 
        success: false, 
        error: "Required parameter 'email' or 'otp' is missing." 
      });
    }

    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;
    const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
    const smtpPort = Number(process.env.SMTP_PORT || 465);

    // If SMTP is not configured, reply with error instruction
    if (!smtpUser || !smtpPass || smtpUser.includes("your-email") || smtpPass.includes("your-gmail-app-password")) {
      console.warn(`[OTP SMTP Warning] Cannot send real email to ${email}. SMTP_USER or SMTP_PASS environment variable is missing or empty. Generated OTP code is: ${otp}`);
      return res.status(400).json({
        success: false,
        error: "SMTP Server not configured. Please define SMTP_USER ('your-email@gmail.com') and SMTP_PASS ('your-gmail-app-password') in the Secrets panel."
      });
    }

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      const mailOptions = {
        from: `"MedCore HMS Auth" <${smtpUser}>`,
        to: email,
        subject: "🔒 MedCore Clinical Portal - Verification Access Code",
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff;">
            <div style="border-bottom: 2px solid #4f46e5; padding-bottom: 12px; margin-bottom: 20px;">
              <h2 style="color: #1e1b4b; margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">MedCore Clinical Node</h2>
              <span style="color: #6366f1; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px;">High-Security Multi-Tenant Gate</span>
            </div>
            <p style="color: #475569; font-size: 14px; line-height: 1.5; margin-bottom: 16px;">
              A request was initiated on the MedCore HMS secure portal on your healthcare email identity. Use the following access verification OTP to complete authorization:
            </p>
            <div style="text-align: center; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px; margin: 20px 0;">
              <span style="display: block; font-size: 10px; font-weight: 850; color: #64748b; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 4px;">Dynamic Single-Use Access Code</span>
              <strong style="font-family: Menlo, Monaco, Consolas, 'Courier New', monospace; font-size: 32px; font-weight: 900; color: #10b981; letter-spacing: 6px; display: inline-block;">${otp}</strong>
            </div>
            <p style="color: #64748b; font-size: 11px; line-height: 1.4; text-align: center; margin: 0;">
              This temporary authorization code expires in 10 minutes. If you did not initiate this request, change your credentials immediately.
            </p>
          </div>
        `,
      };

      await transporter.sendMail(mailOptions);
      console.log(`[OTP SMTP Success] Real-time secure authentication code transmitted successfully to ${email}`);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("[OTP SMTP Error] Node Mailer failed to transmit message:", err);
      return res.status(500).json({ 
        success: false, 
        error: `SMTP Transfer Issue: ${err.message || 'Check App Secrets configuration'}` 
      });
    }
  });

  // Vite middleware setup to handle static/SPA routing
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*all", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[MedCore Express Engine] Full-stack portal operating securely on http://localhost:${PORT}`);
  });
}

startServer();
