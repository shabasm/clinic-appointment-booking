const path = require("path");
const express = require("express");
const mysql = require("mysql2/promise");

const { DB_HOST, DB_PORT = "3306", DB_NAME, DB_USER, DB_PASSWORD, DOCTOR_SERVICE_URL } = process.env;

const pool = mysql.createPool({
  host: DB_HOST,
  port: Number(DB_PORT),
  database: DB_NAME,
  user: DB_USER,
  password: DB_PASSWORD,
  connectTimeout: 3000,
  dateStrings: true,
});

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

// Returns "YYYY-MM-DD HH:MM:SS" for MySQL, or null if the slot is invalid
function parseSlot(slot) {
  if (typeof slot !== "string") return null;
  const match = slot.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?(\.\d+)?Z?$/);
  if (!match) return null;
  const value = `${match[1]}T${match[2]}${match[3] || ":00"}`;
  const date = new Date(value + "Z");
  // rejects impossible dates such as 2026-02-30
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value)) return null;
  return value.replace("T", " ");
}

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.get("/ready", async (req, res) => {
  try {
    await pool.query({ sql: "SELECT 1", timeout: 3000 });
    res.json({ status: "ready" });
  } catch {
    res.status(503).json({ status: "not ready" });
  }
});

app.get("/appointments", async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM appointments ORDER BY id");
  res.json(rows.map((row) => ({ ...row, fee: Number(row.fee) })));
});

app.post("/appointments", async (req, res) => {
  const { doctorId, patientName, slot } = req.body || {};
  const slotValue = parseSlot(slot);

  if (!Number.isInteger(doctorId) || doctorId < 1 || doctorId > 2147483647) {
    return res.status(400).json({ error: "doctorId must be a positive integer" });
  }
  if (typeof patientName !== "string" || !patientName.trim() || patientName.length > 255) {
    return res.status(400).json({ error: "patientName is required (max 255 characters)" });
  }
  if (!slotValue) {
    return res.status(400).json({ error: "slot must look like 2026-12-22T10:30" });
  }

  let doctor;
  try {
    const response = await fetch(`${DOCTOR_SERVICE_URL}/doctors/${doctorId}`, {
      signal: AbortSignal.timeout(3000),
    });
    if (response.status === 404) {
      return res.status(404).json({ error: "doctor not found" });
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    doctor = await response.json();
  } catch {
    return res.status(503).json({ error: "doctor-service unavailable" });
  }

  const fee = Number(doctor.fee);
  try {
    const [result] = await pool.execute(
      "INSERT INTO appointments (doctor_id, patient_name, slot, fee) VALUES (?, ?, ?, ?)",
      [doctorId, patientName.trim(), slotValue, fee]
    );
    res.status(201).json({
      id: result.insertId,
      doctorId,
      patientName: patientName.trim(),
      slot: slotValue,
      fee,
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "slot already booked" });
    }
    throw error;
  }
});

app.use((error, req, res, next) => {
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "invalid JSON" });
  }
  console.error(error);
  res.status(503).json({ error: "service unavailable" });
});

app.listen(3000, () => console.log("appointment-service listening on 3000"));