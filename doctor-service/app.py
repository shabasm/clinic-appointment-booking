import os

import unicodedata

import psycopg
from flask import Flask, jsonify, request
from psycopg.rows import dict_row
from werkzeug.exceptions import HTTPException

app = Flask(__name__)

MAX_TEXT_LENGTH = 255
MAX_ID = 2147483647  # largest value of a Postgres integer
MIN_FEE = 0.01
MAX_FEE = 99999999


def open_connection():
    """Open a new database connection from environment variables."""
    return psycopg.connect(
        host=os.environ["DB_HOST"],
        port=os.environ.get("DB_PORT", "5432"),
        dbname=os.environ["DB_NAME"],
        user=os.environ["DB_USER"],
        password=os.environ["DB_PASSWORD"],
        connect_timeout=3,
        row_factory=dict_row,
    )


def run_query(sql, params=None, fetch="all"):
    """Open a connection, run one query, commit or roll back, and always close.

    fetch: "all" returns a list of rows, "one" returns a row or None.
    """
    conn = None
    try:
        conn = open_connection()
        cur = conn.execute(sql, params)
        result = cur.fetchone() if fetch == "one" else cur.fetchall()
        conn.commit()
        return result
    except psycopg.Error:
        if conn is not None:
            try:
                conn.rollback()
            except psycopg.Error:
                pass  # connection is already broken
        raise
    finally:
        if conn is not None:
            conn.close()


def to_json(doctor):
    doctor["fee"] = float(doctor["fee"])
    return doctor

ALLOWED_PUNCTUATION = set(" .'-")


def is_letter(ch):
    # letters in any script, plus combining marks used in Indian scripts
    return ch.isalpha() or unicodedata.category(ch).startswith("M")

def clean_text(value, field):
    """Return (stripped text, None) or (None, error message)."""
    if not isinstance(value, str):
        return None, f"{field} must be text"
    value = value.strip()
    if not value:
        return None, f"{field} is required"
    if len(value) > MAX_TEXT_LENGTH:
        return None, f"{field} must be at most {MAX_TEXT_LENGTH} characters"
    if "\x00" in value:
        return None, f"{field} contains an invalid character"
    if not value[0].isalpha() or any(
        not (is_letter(ch) or ch in ALLOWED_PUNCTUATION) for ch in value
    ):
        return None, f"{field} may contain only letters, spaces, . ' and -"
    return value, None


@app.errorhandler(psycopg.OperationalError)
def database_unavailable(error):
    app.logger.error("Database unavailable: %s", error)
    return jsonify(error="database unavailable"), 503


@app.errorhandler(psycopg.Error)
def database_error(error):
    app.logger.error("Database error: %s", error)
    return jsonify(error="database error"), 500


@app.errorhandler(Exception)
def unexpected_error(error):
    if isinstance(error, HTTPException):
        return error  # keep Flask's normal 404, 405 and similar responses
    app.logger.exception("Unexpected error")
    return jsonify(error="internal server error"), 500


@app.get("/health")
def health():
    return jsonify(status="ok")


@app.get("/ready")
def ready():
    try:
        run_query("SELECT 1", fetch="one")
    except (psycopg.Error, KeyError) as error:
        app.logger.warning("Not ready: %s", error)
        return jsonify(status="not ready"), 503
    return jsonify(status="ready")


@app.post("/doctors")
def add_doctor():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="JSON object required"), 400

    name, error = clean_text(data.get("name"), "name")
    if error:
        return jsonify(error=error), 400

    specialty, error = clean_text(data.get("specialty"), "specialty")
    if error:
        return jsonify(error=error), 400

    fee = data.get("fee")
    # bool is a subclass of int, so reject it explicitly
    if isinstance(fee, bool) or not isinstance(fee, (int, float)):
        return jsonify(error="fee must be a number"), 400
    if not MIN_FEE <= fee <= MAX_FEE:  # also rejects NaN
        return jsonify(error=f"fee must be between {MIN_FEE} and {MAX_FEE}"), 400
    fee = round(fee, 2)

    doctor = run_query(
        "INSERT INTO doctors (name, specialty, fee) VALUES (%s, %s, %s) "
        "RETURNING id, name, specialty, fee",
        (name, specialty, fee),
        fetch="one",
    )
    return jsonify(to_json(doctor)), 201


@app.get("/doctors")
def list_doctors():
    doctors = run_query("SELECT id, name, specialty, fee FROM doctors ORDER BY id")
    return jsonify([to_json(d) for d in doctors])


@app.get("/doctors/<int:doctor_id>")
def get_doctor(doctor_id):
    if doctor_id < 1 or doctor_id > MAX_ID:
        return jsonify(error="doctor not found"), 404

    doctor = run_query(
        "SELECT id, name, specialty, fee FROM doctors WHERE id = %s",
        (doctor_id,),
        fetch="one",
    )
    if doctor is None:
        return jsonify(error="doctor not found"), 404
    return jsonify(to_json(doctor))


@app.get("/")
def home():
    return app.send_static_file("index.html")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8000)