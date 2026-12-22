const path = require("path");
const express = require("express");
const mysql = require("mysql2/promise");

const { DB_HOST, DB_PORT = "3306", DB_NAME, DB_USER, DB_PASSWORD, DOCTOR_SERVICE_URL } = process.env;

const MAX_ID = 2147483647; // largest value of a MySQL INT
const MAX_NAME_LENGTH = 255;
// Letters in any script, then letters, combining marks, spaces and . ' -
const NAME_PATTERN = /^\p{L}[\p{L}\p{M} .'-]*$/u;
// Bookings are allowed from the day after today, in this time zone.
const CLINIC_TIMEZONE = process.env.CLINIC_TIMEZONE || "Asia/Kolkata";
const DB_UNAVAILABLE_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "PROTOCOL_CONNECTION_LOST",
  "ER_CON_COUNT_ERROR",
]);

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

// Opens a connection, runs the callback, and always releases the connection.
async function withConnection(callback) {
  const connection = await pool.getConnection();
  try {
    return await callback(connection);
  } finally {
    connection.release();
  }
}

// Passes errors from async routes to the error handler on any Express version.
const route = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

// Returns "YYYY-MM-DD HH:MM:SS" for MySQL, or null if the slot is invalid.
function parseSlot(slot) {
  if (typeof slot !== "string") return null;
  const match = slot.trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?(\.\d+)?Z?$/);
  if (!match) return null;
  const value = `${match[1]}T${match[2]}${match[3] || ":00"}`;
  const date = new Date(`${value}Z`);
  // rejects impossible dates such as 2026-02-30
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value)) return null;
  return value.replace("T", " ");
}

// Today's date as "YYYY-MM-DD" in the clinic's time zone.
function todayInClinic() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function validateBooking(body) {
  const { doctorId, patientName, slot } = body || {};

  if (!Number.isInteger(doctorId) || doctorId < 1 || doctorId > MAX_ID) {
    return { error: "doctorId must be a positive integer" };
  }
  if (typeof patientName !== "string" || !patientName.trim()) {
    return { error: "patientName is required" };
  }
  if (patientName.trim().length > MAX_NAME_LENGTH) {
    return { error: `patientName must be at most ${MAX_NAME_LENGTH} characters` };
  }
  if (!NAME_PATTERN.test(patientName.trim())) {
    return { error: "patientName may contain only letters, spaces, . ' and -" };
  }
  const slotValue = parseSlot(slot);
  if (!slotValue) {
    return { error: "slot must look like 2026-12-22T10:30" };
  }
  // "YYYY-MM-DD" strings compare correctly as text
  if (slotValue.slice(0, 10) <= todayInClinic()) {
    return { error: "slot must be on a future date (tomorrow or later)" };
  }
  return { doctorId, patientName: patientName.trim(), slotValue };
}

// Returns the doctor's fee. Throws an error with .status 404 or 503.
async function fetchDoctorFee(doctorId) {
  let response;
  try {
    response = await fetch(`${DOCTOR_SERVICE_URL}/doctors/${doctorId}`, {
      signal: AbortSignal.timeout(3000),
    });
  } catch (error) {
    console.error("doctor-service request failed:", error.message);
    throw Object.assign(new Error("doctor-service unavailable"), { status: 503 });
  }

  if (response.status === 404) {
    throw Object.assign(new Error("doctor not found"), { status: 404 });
  }
  if (!response.ok) {
    console.error("doctor-service returned", response.status);
    throw Object.assign(new Error("doctor-service unavailable"), { status: 503 });
  }

  let doctor;
  try {
    doctor = await response.json();
  } catch (error) {
    console.error("doctor-service returned invalid JSON");
    throw Object.assign(new Error("doctor-service unavailable"), { status: 503 });
  }

  const fee = Number(doctor && doctor.fee);
  if (!Number.isFinite(fee) || fee <= 0) {
    console.error("doctor-service returned an invalid fee");
    throw Object.assign(new Error("doctor-service unavailable"), { status: 503 });
  }
  return fee;
}

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.get("/ready", async (req, res) => {
  try {
    await withConnection((connection) => connection.query({ sql: "SELECT 1", timeout: 3000 }));
    res.json({ status: "ready" });
  } catch (error) {
    console.error("not ready:", error.message);
    res.status(503).json({ status: "not ready" });
  }
});

app.get(
  "/appointments",
  route(async (req, res) => {
    const rows = await withConnection(async (connection) => {
      const [result] = await connection.query("SELECT * FROM appointments ORDER BY id");
      return result;
    });
    res.json(rows.map((row) => ({ ...row, fee: Number(row.fee) })));
  })
);

app.post(
  "/appointments",
  route(async (req, res) => {
    const input = validateBooking(req.body);
    if (input.error) {
      return res.status(400).json({ error: input.error });
    }
    const { doctorId, patientName, slotValue } = input;

    const fee = await fetchDoctorFee(doctorId);

    try {
      const insertId = await withConnection(async (connection) => {
        const [result] = await connection.execute(
          "INSERT INTO appointments (doctor_id, patient_name, slot, fee) VALUES (?, ?, ?, ?)",
          [doctorId, patientName, slotValue, fee]
        );
        return result.insertId;
      });
      res.status(201).json({ id: insertId, doctorId, patientName, slot: slotValue, fee });
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") {
        return res.status(409).json({ error: "slot already booked" });
      }
      throw error;
    }
  })
);

app.use((error, req, res, next) => {
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "invalid JSON" });
  }
  if (error.status === 404 || error.status === 503) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error(error);
  if (DB_UNAVAILABLE_CODES.has(error.code)) {
    return res.status(503).json({ error: "database unavailable" });
  }
  res.status(500).json({ error: "internal server error" });
});

const server = app.listen(3000, () => console.log("appointment-service listening on 3000"));

// Close the server and the connection pool when Kubernetes or Docker stops the container.
function shutdown() {
  server.close(async () => {
    try {
      await pool.end();
    } finally {
      process.exit(0);
    }
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);