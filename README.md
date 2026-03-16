# HealthCare Symptom Guide Chatbot

Many people do not get immediate guidance for minor health issues, and hospitals are often overloaded with non‑urgent visits.  
This project is a **simple web‑based healthcare chatbot** that gives **basic, rule‑based symptom guidance** before a patient visits a doctor.

> ⚠️ **Important disclaimer**  
> This project is for learning and demonstration only.  
> It is **not** a medical device and must **not** be used as a substitute for professional medical advice, diagnosis, or emergency care.

---

## Features

- **Chat‑like interface** where users describe their main symptom in natural language.
- **Rule‑based triage engine** that:
  - Recognises some patterns such as fever + cough, stomach issues, headache, rash.
  - Also covers musculoskeletal pain, menstrual issues, and chronic conditions like diabetes / high blood pressure.
  - Flags **possible emergencies** (e.g. severe chest pain, severe breathing difficulty, stroke‑like symptoms).
  - Returns a **risk level** (`low`, `moderate`, `high`, `emergency`).
  - Suggests whether home care might be enough or when to see a doctor.
- **Modern UI** built with plain HTML/CSS/JavaScript (no framework), optimised for desktop and mobile.
- **Node.js backend API** (`/api/chat`) that the frontend calls with the user message.
- **Optional login & history**:
  - Users can register/login.
  - Authenticated users have their conversations stored in a local SQLite database.
  - Users can view their recent chat history.

---

## Tech stack

- **Backend**: Node.js, Express  
- **Database**: SQLite (file `healthchat.db` created automatically)
- **Frontend**: HTML, CSS, vanilla JavaScript

---

## Project structure

- `server.js` – Node.js/Express application (routes for the UI and `/api/chat`).
- `db.js` – SQLite database helper (users and conversations tables).
- `templates/index.html` – Main chat page.
- `static/style.css` – Styles for the UI.
- `static/app.js` – Frontend logic for sending messages and displaying replies.
- `package.json` – Node.js dependencies and scripts.

---

## Getting started

### 1. Install Node.js dependencies

In `PowerShell`:

```powershell
cd "d:\Health Care ChatBot"
npm install
```

This installs `express`, `cors`, `sqlite3`, `bcryptjs`, `jsonwebtoken`, and `nodemon` as defined in `package.json`.

### 2. Run the Node.js development server

```powershell
npm run dev
```

or, to run without `nodemon`:

```powershell
npm start
```

The app will be available at `http://127.0.0.1:5000/` (same as the Python version).  
The frontend (`templates/index.html`, `static/app.js`, `static/style.css`) is shared between both backends.

---

## How it works (high level)

1. The user types a message like: “I have a fever and cough”.
2. The frontend (`static/app.js`) sends this text to the backend via `POST /api/chat`.
3. The backend passes the text to `triageMessage(...)` in `server.js`.
4. The rule-based triage engine:
   - Looks for keywords and simple patterns (e.g. “fever”, “cough”, “vomiting”, “rash”, “chest pain”).
   - Returns a `TriageResult` with:
     - `risk_level`
     - `category` (e.g. respiratory, digestive, general)
     - suggested next steps.
5. The backend formats this into a readable reply and sends JSON back to the frontend.
6. The chat UI shows the reply with a coloured **risk chip** (low / moderate / high / emergency).

If the user is logged in, each question/answer pair is also stored in the local SQLite database and can be fetched back via the “View my history” button.

---

## Limitations and extensions

Current limitations:

- Uses **simple rules**, not real AI or clinical guidelines.
- Does **not** keep long‑term medical history.
- Does **not** integrate with hospital or clinic systems.

Possible extensions for a more advanced project:

- Replace the rule engine with a **machine‑learning model** trained on symptom datasets.
- Add **user accounts** and store past conversations securely.
- Add **multi‑language support**.
- Integrate with a **doctor dashboard** where doctors can review triage results.

---

## Safety note

- Always show a clear disclaimer in the UI that this is **not** emergency or diagnostic care.
- For any severe or rapidly worsening symptoms, users should be directed to **emergency services** or **in‑person medical care** immediately.

