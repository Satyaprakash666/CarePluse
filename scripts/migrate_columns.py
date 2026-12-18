"""
Database migration script to add missing columns to carepluse_db MySQL tables.
"""
from backend.app import create_app
from backend.models import db
from sqlalchemy import text

app = create_app()

with app.app_context():
    # 1. Add verified_at to otp_verifications if not present
    try:
        db.session.execute(text("ALTER TABLE otp_verifications ADD COLUMN verified_at DATETIME NULL DEFAULT NULL AFTER created_at"))
        print("✅ Added verified_at to otp_verifications")
    except Exception as e:
        if "Duplicate column" in str(e) or "1060" in str(e):
            print("ℹ️ otp_verifications.verified_at already exists")
        else:
            raise e

    # 2. Add is_archived to medical_history if not present
    try:
        db.session.execute(text("ALTER TABLE medical_history ADD COLUMN is_archived TINYINT(1) NOT NULL DEFAULT 0 AFTER is_ai_generated"))
        print("✅ Added is_archived to medical_history")
    except Exception as e:
        if "Duplicate column" in str(e) or "1060" in str(e):
            print("ℹ️ medical_history.is_archived already exists")
        else:
            raise e

    # 3. Add status and details to audit_logs if not present
    try:
        db.session.execute(text("ALTER TABLE audit_logs ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS' AFTER ip_address"))
        print("✅ Added status to audit_logs")
    except Exception as e:
        if "Duplicate column" in str(e) or "1060" in str(e):
            print("ℹ️ audit_logs.status already exists")
        else:
            raise e

    try:
        db.session.execute(text("ALTER TABLE audit_logs ADD COLUMN details TEXT NULL AFTER status"))
        print("✅ Added details to audit_logs")
    except Exception as e:
        if "Duplicate column" in str(e) or "1060" in str(e):
            print("ℹ️ audit_logs.details already exists")
        else:
            raise e

    db.session.commit()
    print("🎉 All migrations applied successfully!")
