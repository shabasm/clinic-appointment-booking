CREATE TABLE IF NOT EXISTS appointments (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    doctor_id    INT NOT NULL,
    patient_name VARCHAR(255) NOT NULL,
    slot         DATETIME NOT NULL,
    fee          DECIMAL(10, 2) NOT NULL,
    created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_doctor_slot (doctor_id, slot)
);