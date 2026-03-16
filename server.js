const express = require("express");
const cors = require("cors");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const fetch = require("node-fetch");
const PDFDocument = require("pdfkit");

const {
  initDb,
  createUser,
  findUserByUsername,
  findUserById,
  saveConversation,
  getConversationsForUser,
  getAllConversations,
} = require("./db");

const app = express();

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";

app.use(express.json());
app.use(cors());
app.use("/static", express.static(path.join(__dirname, "static")));

const EMERGENCY_KEYWORDS = [
  "chest pain",
  "severe chest",
  "difficulty breathing",
  "can't breathe",
  "cant breathe",
  "short of breath",
  "severe bleeding",
  "unconscious",
  "not waking",
  "stroke",
  "face drooping",
  "sudden weakness",
];

const MUSCULOSKELETAL_KEYWORDS = [
  "back pain",
  "lower back pain",
  "neck pain",
  "joint pain",
  "knee pain",
  "shoulder pain",
  "muscle pain",
  "body pain",
  "body ache",
  "sprain",
  "strain",
];

const MENSTRUAL_KEYWORDS = [
  "period pain",
  "menstrual pain",
  "menstrual cramps",
  "cramps during period",
  "heavy period",
  "heavy bleeding during period",
];

const CHRONIC_CONDITION_KEYWORDS = [
  "diabetes",
  "sugar patient",
  "high sugar",
  "high blood pressure",
  "bp high",
  "hypertension",
];

function containsAny(text, phrases) {
  return phrases.some((p) => text.includes(p));
}

function triageMessage(message) {
  const text = (message || "").toString().trim().toLowerCase();

  if (!text) {
    return {
      reply:
        'I didn’t catch that. Please describe your main symptom (for example: "I have a fever and cough").',
      risk_level: "low",
      category: "general",
      recommendation:
        "Rephrase your symptom in a short sentence so I can give basic guidance.",
    };
  }

  if (containsAny(text, EMERGENCY_KEYWORDS)) {
    return {
      reply:
        "Your description may suggest a **possible medical emergency**.\n" +
        "If you have severe chest pain, trouble breathing, signs of stroke, or heavy bleeding:\n" +
        "- Call your local emergency number immediately, or\n" +
        "- Go to the nearest emergency department now.\n\n" +
        "Do **not** wait for online advice.",
      risk_level: "emergency",
      category: "emergency",
      recommendation: "Seek in-person emergency medical care immediately.",
      medications:
        "Do not delay emergency care while trying home medicines. Only take medicines that an emergency doctor or paramedic gives you.",
    };
  }

  const hasFever =
    text.includes("fever") ||
    text.includes("temperature") ||
    text.includes("high temp");
  const hasCough = text.includes("cough");
  const hasBreath =
    text.includes("shortness of breath") ||
    text.includes("hard to breathe") ||
    text.includes("breathing fast");

  if (hasFever && hasCough) {
    let risk;
    let rec;
    let meds;
    if (hasBreath) {
      risk = "high";
      rec =
        "You have fever, cough, and breathing difficulty. This could be a serious infection like pneumonia.\n" +
        "Arrange an urgent in-person assessment **today** (local clinic, urgent care, or hospital). " +
        "If breathing is rapidly getting worse, treat it as an emergency.";
      meds =
        "- For fever, paracetamol/acetaminophen according to the package instructions may help.\n" +
        "- Avoid strong cough syrups or sedating medicines without medical advice, especially if you have breathing difficulty.\n" +
        "- Do **not** start antibiotics on your own without seeing a doctor.";
    } else {
      risk = "moderate";
      rec =
        "Fever with cough is often due to a viral infection (like a cold or flu).\n" +
        "- Rest, drink plenty of fluids, and consider paracetamol/acetaminophen following package instructions.\n" +
        "- Watch for warning signs: trouble breathing, chest pain, confusion, or fever lasting more than 3 days.\n" +
        "If any warning signs appear, see a doctor urgently.";
      meds =
        "- Paracetamol/acetaminophen for fever and body ache, taken as per the dose on the pack.\n" +
        "- Simple throat lozenges or honey (if not allergic and not for small children) may soothe cough.\n" +
        "- Avoid using multiple cold-and-flu combination tablets together, and avoid aspirin in children.";
    }

    return {
      reply:
        "Based on what you described (fever and cough), this may be a respiratory infection.\n\n" +
        rec,
      risk_level: risk,
      category: "respiratory",
      recommendation: rec,
      medications: meds,
    };
  }

  if (hasFever && !hasCough) {
    return {
      reply:
        "You mentioned fever. Many common infections can cause this.\n" +
        "- Stay hydrated and rest.\n" +
        "- You can use paracetamol/acetaminophen according to the package or doctor’s advice.\n" +
        "- If fever is very high (> 39°C), lasts more than 3 days, or you feel extremely unwell, " +
        "you should see a doctor for an examination.",
      risk_level: "moderate",
      category: "fever",
      recommendation:
        "Monitor fever closely and arrange a clinic visit if it is persistent, very high, or you feel very unwell.",
      medications:
        "- Paracetamol/acetaminophen as per the package or doctor’s advice to reduce fever.\n" +
        "- Avoid ibuprofen or other anti-inflammatory medicines if you have kidney disease, stomach ulcers, or are in late pregnancy (always ask a doctor or pharmacist first).",
    };
  }

  const hasVomit =
    text.includes("vomit") || text.includes("vomiting") || text.includes("threw up");
  const hasDiarrhea =
    text.includes("diarrhea") ||
    text.includes("loose stools") ||
    text.includes("loose motion");
  const hasPain =
    text.includes("stomach pain") ||
    text.includes("abdominal pain") ||
    text.includes("tummy pain");

  if (hasVomit || hasDiarrhea || hasPain) {
    let risk;
    let rec;
    let meds;
    if (text.includes("blood") || text.includes("bloody")) {
      risk = "high";
      rec =
        "Blood in vomit or stool can be serious.\n" +
        "You should seek urgent in-person medical care today. " +
        "If you feel faint, very weak, or the bleeding is heavy, treat it as an emergency.";
      meds =
        "- Do not take anti-diarrhoeal medicines without medical advice if there is blood in stool or vomit.\n" +
        "- Focus on oral rehydration solution (ORS) if you can drink safely while you arrange urgent care.";
    } else {
      risk = "moderate";
      rec =
        "This may be a viral stomach infection (gastroenteritis).\n" +
        "- Take small, frequent sips of water or oral rehydration solution.\n" +
        "- Avoid heavy, oily, or spicy food.\n" +
        "- If you can’t keep fluids down, feel very weak, or symptoms last more than 2–3 days, see a doctor.";
      meds =
        "- Oral rehydration solution (ORS) sachets prepared as instructed to prevent dehydration.\n" +
        "- Avoid taking multiple over-the-counter anti-diarrhoeal medicines together.\n" +
        "- For abdominal cramps, your doctor may recommend specific antispasmodic medicines—avoid self-prescribing them.";
    }

    return {
      reply: "Your symptoms sound like a stomach or digestive problem.\n\n" + rec,
      risk_level: risk,
      category: "digestive",
        recommendation: rec,
        medications: meds,
    };
  }

  if (
    text.includes("headache") ||
    text.includes("head ache") ||
    text.includes("migraine")
  ) {
    let risk;
    let rec;
    let meds;
    if (text.includes("worst headache") || (text.includes("sudden") && text.includes("headache"))) {
      risk = "high";
      rec =
        "A sudden, very severe headache (the worst of your life) can be serious.\n" +
        "You should seek urgent in-person medical care, especially if it is associated with neck stiffness, " +
        "confusion, fever, or changes in vision.";
      meds =
        "- Do not take very large doses of painkillers while you are arranging urgent care.\n" +
        "- Simple paracetamol may be used if you have no allergies and have been told it is safe for you, but emergency evaluation is more important.";
    } else {
      risk = "moderate";
      rec =
        "Most headaches are not dangerous and can be due to tension, stress, or mild infection.\n" +
        "- Rest in a quiet, dark room.\n" +
        "- Stay hydrated and consider simple pain relief like paracetamol/acetaminophen if you can take it safely.\n" +
        "- If headache is very severe, persistent, or accompanied by fever, confusion, weakness, or vision changes, see a doctor.";
      meds =
        "- Paracetamol/acetaminophen as directed on the pack can help many mild to moderate headaches.\n" +
        "- Some people use ibuprofen or other anti-inflammatory medicines, but these are not suitable for everyone (e.g. certain stomach, kidney, pregnancy conditions). Speak to a doctor or pharmacist if unsure.\n" +
        "- Avoid overusing painkillers on many days in a row, as this itself can cause “medication overuse” headaches.";
    }

    return {
      reply: "You mentioned headache. I can give some general guidance.\n\n" + rec,
      risk_level: risk,
      category: "neurology",
        recommendation: rec,
        medications: meds,
    };
  }

  if (
    text.includes("rash") ||
    text.includes("red spots") ||
    text.includes("itchy skin")
  ) {
    return {
      reply:
        "Skin rashes can have many causes (allergy, infection, irritation).\n" +
        "- Avoid scratching and any known triggers (new soaps, creams, foods).\n" +
        "- If the rash spreads quickly, is very painful, or is associated with fever or trouble breathing, seek urgent care.\n" +
        "Otherwise, plan a routine clinic visit for a proper examination.",
      risk_level: "moderate",
      category: "dermatology",
      recommendation:
        "Avoid triggers, monitor the rash, and arrange a clinic visit if it worsens or is associated with systemic symptoms.",
      medications:
        "- A simple moisturising cream or emollient can soothe dry, irritated skin.\n" +
        "- Mild antihistamine tablets or syrups are sometimes used for itchy allergic rashes, but check with a doctor or pharmacist first, especially for children or if you take other medicines.\n" +
        "- Avoid applying strong steroid creams without medical supervision.",
    };
  }

  if (containsAny(text, MUSCULOSKELETAL_KEYWORDS)) {
    let risk = "low";
    let rec =
      "Many types of muscle and joint pain are due to minor strain or overuse.\n" +
      "- Rest the affected area and avoid heavy lifting.\n" +
      "- Consider simple pain relief or a warm/cold pack if you can use them safely.\n" +
      "- If there is severe pain, visible deformity, inability to move the limb, or history of major injury/fall, you should seek urgent medical assessment.";
    let meds =
      "- Paracetamol/acetaminophen as per the pack instructions may help with pain.\n" +
      "- Some people use ibuprofen or other anti-inflammatory tablets or gels; these may not be safe for everyone (e.g. stomach, kidney, or heart problems), so check with a doctor or pharmacist first.\n" +
      "- Avoid taking multiple different painkillers that contain paracetamol at the same time.";

    if (text.includes("injury") || text.includes("fell") || text.includes("fracture")) {
      risk = "moderate";
      rec =
        "Because you mentioned an injury with pain, there may be a sprain, strain, or even a fracture.\n" +
        "If you cannot put weight on the limb, the joint looks deformed, or pain is severe, please see a doctor or emergency department today.";
      meds +=
        "\n- Until you are assessed, simple paracetamol may be used if safe for you. Stronger pain relief should be guided by a doctor.";
    }

    return {
      reply:
        "Your description suggests a musculoskeletal (muscle or joint) problem.\n\n" +
        rec,
      risk_level: risk,
      category: "musculoskeletal",
        recommendation: rec,
        medications: meds,
    };
  }

  if (containsAny(text, MENSTRUAL_KEYWORDS)) {
    let risk = "moderate";
    let rec =
      "Period cramps and some increase in bleeding can be common for many people.\n" +
      "- Use local heat (warm pack) on the lower abdomen if comfortable.\n" +
      "- Consider simple pain relief such as ibuprofen or paracetamol if you can take them safely.\n" +
      "- Rest and stay hydrated.\n" +
      "If bleeding is very heavy (soaking pads every 1–2 hours), you feel dizzy or faint, or pain is much worse than usual, you should see a doctor urgently.";
    let meds =
      "- Many people use ibuprofen or other anti-inflammatory painkillers for period cramps, but these are not suitable for everyone (e.g. certain stomach, kidney, or bleeding conditions). Check with a doctor or pharmacist if unsure.\n" +
      "- Paracetamol/acetaminophen is another option for pain relief when used at recommended doses.";

    if (text.includes("pregnant") || text.includes("late period")) {
      risk = "high";
      rec =
        "Severe pain or heavy bleeding in early pregnancy can be serious.\n" +
        "You should seek urgent in-person medical care to rule out complications such as ectopic pregnancy or miscarriage.";
      meds =
        "- Do not take painkillers or other medicines in pregnancy without checking with a doctor.\n" +
        "- Getting urgent in-person care is more important than taking tablets at home.";
    }

    return {
      reply:
        "You mentioned menstrual/period-related symptoms. I can offer some general guidance.\n\n" +
        rec,
      risk_level: risk,
      category: "gynaecology",
      recommendation: rec,
      medications: meds,
    };
  }

  if (containsAny(text, CHRONIC_CONDITION_KEYWORDS)) {
    const rec =
      "Chronic conditions such as diabetes and high blood pressure need regular follow-up with a doctor.\n" +
      "- Take your prescribed medicines regularly and do not stop them suddenly without advice.\n" +
      "- Monitor your blood sugar or blood pressure as your doctor recommended.\n" +
      "- Maintain a healthy diet, regular physical activity (as advised), and avoid tobacco.\n" +
      "If you have very high readings, chest pain, breathlessness, or sudden weakness, seek urgent care.";

    return {
      reply:
        "You mentioned a chronic condition like diabetes or high blood pressure.\n\n" +
        rec,
      risk_level: "moderate",
      category: "chronic_conditions",
      recommendation: rec,
      medications:
        "- Continue taking your regular prescribed medicines exactly as directed by your doctor.\n" +
        "- Do not change the dose or add extra tablets (for example, extra blood pressure or sugar tablets) without medical advice.\n" +
        "- If you miss doses frequently or your readings are often high or low, book a review with your doctor.",
    };
  }

  return {
    reply:
      "I’ve noted your symptoms. I can only provide very general guidance and **not** a diagnosis.\n" +
      "If your symptoms are new, severe, or worrying, it is safest to see a healthcare professional in person.\n" +
      "You can tell me more details (how long, how severe, any other illnesses or medicines) for more tailored general advice.",
    risk_level: "low",
    category: "general",
    recommendation:
      "If you are worried or symptoms persist, arrange a non-emergency clinic visit for further evaluation.",
    medications:
      "There is no single medication that is safe and correct for all symptoms. For new or unclear problems, speak with a doctor or pharmacist before starting any medicine.",
  };
}

function formatTriageReply(result) {
  const riskText = (result.risk_level || "").charAt(0).toUpperCase() +
    (result.risk_level || "").slice(1);
  const medsSection = result.medications
    ? `**Medication guidance (check with a doctor or pharmacist first):**\n${result.medications}\n\n`
    : "";

  return (
    `**Risk level:** ${riskText}\n` +
    `**Category:** ${result.category}\n\n` +
    `${result.reply}\n\n` +
    medsSection +
    `**Next steps:** ${result.recommendation}\n\n` +
    "_This is general information only and is **not** a substitute for professional medical advice or emergency care._"
  );
}

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({ error: "Missing token" });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = { id: payload.id, username: payload.username };
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function doctorOrAdminMiddleware(req, res, next) {
  authMiddleware(req, res, async () => {
    try {
      const user = await findUserById(req.user.id);
      if (!user || (user.role !== "doctor" && user.role !== "admin")) {
        return res.status(403).json({ error: "Doctor/admin role required" });
      }
      req.user.role = user.role;
      next();
    } catch (err) {
      console.error("Role check error", err);
      return res.status(500).json({ error: "Failed to check role" });
    }
  });
}

async function getLlmSuggestion(message, baseResult) {
  if (!OPENAI_API_KEY) {
    return null;
  }

  try {
    const prompt =
      "You are a cautious medical information assistant. The system already produced a basic triage result for a patient message.\n" +
      "You must not give any diagnosis or prescribe medicines by brand name. Offer only general, high-level advice.\n" +
      "If the message sounds like an emergency, remind them to go to emergency services immediately.\n\n" +
      `Patient message: "${message}"\n` +
      `Risk level: ${baseResult.risk_level}\n` +
      `Category: ${baseResult.category}\n` +
      `System recommendation: ${baseResult.recommendation}\n\n` +
      "In 3–5 short sentences, add one more gentle, educational suggestion or warning that complements this recommendation, in plain English.";

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: "You provide cautious, generic medical information only." },
          { role: "user", content: prompt },
        ],
        max_tokens: 220,
        temperature: 0.3,
      }),
    });

    if (!response.ok) {
      console.error("LLM API error status:", response.status);
      return null;
    }

    const json = await response.json();
    const text =
      json.choices &&
      json.choices[0] &&
      json.choices[0].message &&
      json.choices[0].message.content;
    return text || null;
  } catch (err) {
    console.error("LLM suggestion error", err);
    return null;
  }
}

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "templates", "index.html"));
});

app.get("/doctor", (req, res) => {
  res.sendFile(path.join(__dirname, "templates", "doctor.html"));
});

app.post("/api/register", async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required" });
    }

    const existing = await findUserByUsername(username);
    if (existing) {
      return res.status(409).json({ error: "Username already exists" });
    }

    const hash = await bcrypt.hash(password, 10);
    const user = await createUser(username, hash);

    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
      expiresIn: "7d",
    });

    res.json({ token, username: user.username });
  } catch (err) {
    console.error("Register error", err);
    res.status(500).json({ error: "Failed to register" });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required" });
    }

    const user = await findUserByUsername(username);
    if (!user) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
      expiresIn: "7d",
    });

    res.json({ token, username: user.username });
  } catch (err) {
    console.error("Login error", err);
    res.status(500).json({ error: "Failed to login" });
  }
});

app.get("/api/me", authMiddleware, async (req, res) => {
  try {
    const user = await findUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    res.json({ id: user.id, username: user.username, role: user.role || "patient" });
  } catch (err) {
    console.error("Me error", err);
    res.status(500).json({ error: "Failed to load user" });
  }
});

app.post("/api/chat", async (req, res) => {
  try {
    const message = (req.body && req.body.message) || "";
    const token = (req.headers.authorization || "").startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : null;

    let userId = null;
    if (token) {
      try {
        const payload = jwt.verify(token, JWT_SECRET);
        userId = payload.id;
      } catch {
        // ignore invalid token for chat; treat as anonymous
      }
    }

    const result = triageMessage(message);
    const llmSuggestion = await getLlmSuggestion(message, result);
    const replyText =
      formatTriageReply(result) +
      (llmSuggestion
        ? "\n**AI-based additional suggestion (experimental):**\n" + llmSuggestion
        : "");

    try {
      await saveConversation({
        userId,
        message,
        reply: replyText,
        riskLevel: result.risk_level,
        category: result.category,
      });
    } catch (err) {
      console.error("Failed to save conversation", err);
    }

    res.json({
      reply: replyText,
      risk_level: result.risk_level,
      category: result.category,
    });
  } catch (err) {
    console.error("Chat error", err);
    res.status(500).json({ error: "Failed to process message" });
  }
});

app.get("/api/history", authMiddleware, async (req, res) => {
  try {
    const history = await getConversationsForUser(req.user.id, 50);
    res.json({ items: history });
  } catch (err) {
    console.error("History error", err);
    res.status(500).json({ error: "Failed to load history" });
  }
});

app.get("/api/admin/conversations", doctorOrAdminMiddleware, async (req, res) => {
  try {
    const items = await getAllConversations(500);
    res.json({ items });
  } catch (err) {
    console.error("Admin conversations error", err);
    res.status(500).json({ error: "Failed to load conversations" });
  }
});

app.get("/api/admin/history/export/csv", doctorOrAdminMiddleware, async (req, res) => {
  try {
    const items = await getAllConversations(1000);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=\"health_chat_history.csv\"");

    const header = "id,created_at,risk_level,category,message,reply\n";
    const rows = items
      .map((row) => {
        const esc = (val) =>
          '"' +
          String(val || "")
            .replace(/"/g, '""')
            .replace(/\r?\n/g, " ")
            .trim() +
          '"';
        return [
          row.id,
          esc(row.created_at),
          esc(row.risk_level),
          esc(row.category),
          esc(row.message),
          esc(row.reply),
        ].join(",");
      })
      .join("\n");

    res.send(header + rows);
  } catch (err) {
    console.error("CSV export error", err);
    res.status(500).json({ error: "Failed to export CSV" });
  }
});

app.get("/api/admin/history/export/pdf", doctorOrAdminMiddleware, async (req, res) => {
  try {
    const items = await getAllConversations(300);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "attachment; filename=\"health_chat_history.pdf\"");

    const doc = new PDFDocument({ margin: 40 });
    doc.pipe(res);

    doc.fontSize(16).text("HealthCare Chatbot - Conversation History", { underline: true });
    doc.moveDown();

    items.forEach((row) => {
      doc
        .fontSize(10)
        .text(`ID: ${row.id} | Date: ${row.created_at || ""}`)
        .moveDown(0.2);
      doc.text(`Risk: ${row.risk_level || ""} | Category: ${row.category || ""}`);
      doc.moveDown(0.2);
      doc.text(`Message: ${row.message || ""}`);
      doc.moveDown(0.2);
      doc.text(`Reply: ${row.reply || ""}`);
      doc.moveDown();
      doc.moveDown(0.4);
    });

    doc.end();
  } catch (err) {
    console.error("PDF export error", err);
    res.status(500).json({ error: "Failed to export PDF" });
  }
});

const PORT = process.env.PORT || 5000;
initDb();

// Seed a default admin user for demo purposes (username: admin, password: admin123)
(async function seedAdmin() {
  try {
    const existing = await findUserByUsername("admin");
    if (!existing) {
      const hash = await bcrypt.hash("admin123", 10);
      await createUser("admin", hash, "admin");
      console.log('Seeded default admin user: username="admin", password="admin123"');
    }
  } catch (err) {
    console.error("Failed to seed admin user", err);
  }
})();

app.listen(PORT, () => {
  console.log(`HealthCare Chatbot Node.js server listening on http://localhost:${PORT}`);
});

