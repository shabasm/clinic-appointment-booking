import os

import psycopg
from psycopg.rows import dict_row
from flask import Flask, jsonify, request

app = Flask(__name__)


def get_connection():
    return psycopg.connect(
        host=os.environ["DB_HOST"],
        port=os.environ.get("DB_PORT", "5432"),
        dbname=os.environ["DB_NAME"],
        user=os.environ["DB_USER"],
        password=os.environ["DB_PASSWORD"],
        connect_timeout=3,
        row_factory=dict_row,
    )


def to_json(doctor):
    doctor["fee"] = float(doctor["fee"])
    return doctor


@app.errorhandler(psycopg.OperationalError)
def database_unavailable(error):
    return jsonify(error="database unavailable"), 503


@app.get("/health")
def health():
    return jsonify(status="ok")


@app.get("/ready")
def ready():
    try:
        with get_connection() as conn:
            conn.execute("SELECT 1")
    except psycopg.Error:
        return jsonify(status="not ready"), 503
    return jsonify(status="ready")


@app.post("/doctors")
def add_doctor():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="JSON object required"), 400

    name = data.get("name")
    specialty = data.get("specialty")
    fee = data.get("fee")

    if not isinstance(name, str) or not name.strip():
        return jsonify(error="name is required"), 400
    if not isinstance(specialty, str) or not specialty.strip():
        return jsonify(error="specialty is required"), 400
    if type(fee) not in (int, float) or not 0.01 <= fee <= 99999999:
        return jsonify(error="fee must be a number from 0.01 to 99999999"), 400

    with get_connection() as conn:
        doctor = conn.execute(
            "INSERT INTO doctors (name, specialty, fee) VALUES (%s, %s, %s) "
            "RETURNING id, name, specialty, fee",
            (name.strip(), specialty.strip(), fee),
        ).fetchone()

    return jsonify(to_json(doctor)), 201


@app.get("/doctors")
def list_doctors():
    with get_connection() as conn:
        doctors = conn.execute(
            "SELECT id, name, specialty, fee FROM doctors ORDER BY id"
        ).fetchall()
    return jsonify([to_json(d) for d in doctors])


@app.get("/doctors/<int:doctor_id>")
def get_doctor(doctor_id):
    with get_connection() as conn:
        doctor = conn.execute(
            "SELECT id, name, specialty, fee FROM doctors WHERE id = %s",
            (doctor_id,),
        ).fetchone()
    if doctor is None:
        return jsonify(error="doctor not found"), 404
    return jsonify(to_json(doctor))

@app.get("/")
def home():
    return app.send_static_file("index.html")

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8000)